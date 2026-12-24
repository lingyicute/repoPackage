package com.tgc.sky.ui;

import android.net.LocalServerSocket;
import android.net.LocalSocket;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;
import com.tgc.sky.BuildConfig;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

// One process-local IPC connection per native Host. Never relay to a URL
// supplied in a handoff, a redirect or a room packet.
public final class RoomHttp extends WebSocketListener {
    private static final int LIMIT = 256 * 1024;
    private static final AtomicLong NEXT_SESSION = new AtomicLong(1);
    private static final ScheduledExecutorService PROBES = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "room-probe");
        t.setDaemon(true);
        return t;
    });
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(5, TimeUnit.SECONDS).readTimeout(10, TimeUnit.SECONDS)
        .pingInterval(6, TimeUnit.SECONDS).build();
    private static LocalServerSocket listener;
    private final LocalSocket socket;
    private final long sessionId = NEXT_SESSION.getAndIncrement();
    private long nextSeq = 1;
    private ScheduledFuture<?> probeTask;
    private WebSocket activeWs;
    private volatile boolean joinSent;
    private volatile boolean stopped;

    private RoomHttp(LocalSocket socket) { this.socket = socket; }

    public static synchronized void start() {
        if (listener != null) return;
        try {
            String name = String.format(Locale.US, "r%010d", Process.myPid());
            listener = new LocalServerSocket(name);
            new Thread(RoomHttp::accept, "room-local").start();
        } catch (IOException e) { Log.e("RoomHttp", "Local bind failed", e); }
    }

    private static void accept() {
        for (;;) {
            LocalSocket client = null;
            try {
                client = listener.accept();
                if (client.getPeerCredentials().getPid() == Process.myPid()) {
                    new Thread(new RoomHttp(client)::upload, "room-up").start();
                    client = null;
                }
            } catch (IOException e) {
                if (client == null) {
                    synchronized (RoomHttp.class) {
                        try { listener.close(); } catch (IOException ignored) {}
                        listener = null;
                    }
                    return;
                }
            } finally {
                if (client != null) try { client.close(); } catch (IOException ignored) {}
            }
        }
    }

    private void stop() { stop(false); }

    private synchronized void stop(boolean failed) {
        if (stopped) return;
        stopped = true;
        if (probeTask != null) {
            probeTask.cancel(false);
            probeTask = null;
        }
        activeWs = null;
        NetHealth.onDisconnected(sessionId, failed);
        try { socket.shutdownInput(); } catch (IOException ignored) {}
        try { socket.shutdownOutput(); } catch (IOException ignored) {}
        try { socket.close(); } catch (IOException ignored) {}
    }

    private synchronized void sendProbe() {
        if (stopped || !joinSent || activeWs == null) return;
        long seq = nextSeq++;
        long sentAt = SystemClock.elapsedRealtime();
        NetHealth.onProbeSent(sessionId, seq, sentAt);
        if (!activeWs.send("p:" + seq)) stop(true);
    }

    private static void append(DataInputStream in, ByteArrayOutputStream batch) throws IOException {
        int n = in.readUnsignedByte() | (in.readUnsignedByte() << 8);
        if (n < 6 || n > 0x2120) throw new IOException("Invalid record");
        byte[] packet = new byte[n];
        in.readFully(packet);
        batch.write(n);
        batch.write(n >> 8);
        batch.write(packet);
    }

    private void upload() {
        WebSocket ws = null;
        try {
            DataInputStream in = new DataInputStream(socket.getInputStream());
            ByteArrayOutputStream batch = new ByteArrayOutputStream();
            append(in, batch); // The native CONNECT event triggers JoinGame locally.
            Request request = new Request.Builder()
                .url("wss://" + BuildConfig.SKY_SERVER_HOSTNAME + ":443/room/ws").build();
            ws = CLIENT.newWebSocket(request, this);
            // OkHttp queues sends during Upgrade, preserving JoinGame as its own message.
            while (!stopped) {
                if (ws.queueSize() + batch.size() > LIMIT || !ws.send(ByteString.of(batch.toByteArray()))) { stop(true); return; }
                joinSent = true;
                batch.reset();
                append(in, batch);
                for (int i = 1; i < 4096 && batch.size() <= LIMIT - 0x2122 && in.available() >= 2; i++)
                    append(in, batch);
            }
        } catch (IOException | RuntimeException ignored) {
            // Close IPC rather than replaying an ambiguous batch.
        } finally {
            stop();
            if (ws != null) ws.cancel();
        }
    }

    @Override public void onOpen(WebSocket ws, Response response) {
        synchronized (this) {
            if (stopped) return;
            activeWs = ws;
            probeTask = PROBES.scheduleAtFixedRate(this::sendProbe, 300, 1000, TimeUnit.MILLISECONDS);
            // Posted under the lock so it cannot arrive after stop()'s disconnect.
            NetHealth.onConnected(sessionId);
        }
    }

    @Override public void onMessage(WebSocket ws, ByteString message) {
        if (stopped) return;
        try {
            if (message.size() > LIMIT) throw new IOException("Oversize batch");
            byte[] batch = message.toByteArray();
            int records = 0;
            for (int i = 0; i < batch.length;) {
                if (++records > 4096 || i + 2 > batch.length) throw new IOException("Bad header");
                int n = (batch[i] & 255) | ((batch[i + 1] & 255) << 8);
                if (n < 3 || n > 0x2103 || i + 2 + n > batch.length || batch[i + 2] == 0 ||
                    ((batch[i + 3] & 255) | ((batch[i + 4] & 255) << 8)) != n - 3)
                    throw new IOException("Bad frame");
                i += 2 + n;
            }
            socket.getOutputStream().write(batch.length == 0 ? new byte[2] : batch);
        } catch (IOException | RuntimeException ignored) { stop(true); }
    }

    @Override public void onMessage(WebSocket ws, String text) {
        if (stopped) return;
        if (text != null && text.startsWith("p:")) {
            try {
                long seq = Long.parseLong(text.substring(2));
                if (seq > 0) {
                    NetHealth.onProbeAck(sessionId, seq, SystemClock.elapsedRealtime());
                    return;
                }
            } catch (NumberFormatException ignored) {}
        }
        stop(true);
    }

    @Override public void onClosing(WebSocket ws, int code, String reason) { stop(); }
    @Override public void onClosed(WebSocket ws, int code, String reason) { stop(); }
    @Override public void onFailure(WebSocket ws, Throwable error, Response response) { stop(true); }
}
