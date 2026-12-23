package com.tgc.sky.ui;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.io.File;
import java.io.FileInputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONObject;

// Main looper owns the player, the overlay and all transitions. Neither IO
// worker waits for the other: a slow download must not hide a stop command.
public final class Radio {
    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static final ExecutorService CONTROL = Executors.newSingleThreadExecutor();
    private static final ExecutorService MEDIA = Executors.newSingleThreadExecutor();
    private static String key;
    private static Activity foreground;
    private static Radio active;
    private static native boolean duck(float amount);
    private static ValueAnimator fade;
    private static float gainReduction;

    private final Activity activity;
    private final String credential;
    private String id = "", state = "idle";
    private Future<?> download;
    private boolean polling;
    private MediaPlayer player;
    private RadioLyrics lyrics;
    private long start, lastContact = SystemClock.elapsedRealtime();
    private final Runnable tick = this::tick;
    private final Runnable poll = this::poll;

    public static void login(String ticket) {
        if (ticket == null || !ticket.matches("[0-9a-f]{64}")) return;
        UI.post(() -> {
            key = RadioIO.key(ticket);
            restart();
        });
    }

    public static void resume(Activity activity) {
        foreground = activity;
        NetHealth.resume(activity);
        restart();
    }

    public static void pause(Activity activity) {
        NetHealth.pause(activity);
        if (foreground != activity) return;
        foreground = null;
        restart();
    }

    private static void restart() {
        if (active != null) {
            active.close();
            active = null;
        }
        if (foreground != null && key != null) {
            active = new Radio(foreground, key);
            UI.post(active.poll);
        }
    }

    private Radio(Activity activity, String credential) {
        this.activity = activity;
        this.credential = credential;
    }

    private void poll() {
        if (active != this || polling) return;
        polling = true;
        String song = id, report = state;
        CONTROL.execute(() -> {
            long sent = SystemClock.elapsedRealtime();
            try {
                JSONObject reply = RadioIO.poll(credential, song, report);
                long received = SystemClock.elapsedRealtime();
                UI.post(() -> receive(reply, (sent + received) / 2, report));
            } catch (Exception error) {
                UI.post(() -> {
                    if (active != this) return;
                    if (!id.isEmpty() && SystemClock.elapsedRealtime() - lastContact > 15000 && !state.equals("done")) finish("failed");
                    polling = false;
                    UI.postDelayed(poll, 1500);
                });
            }
        });
    }

    // Do not start a second poll while a reply is pending. The response path
    // checks whether the state changed in flight and sends that report next.
    private void report(String next) {
        state = next;
        if (!polling) {
            UI.removeCallbacks(poll);
            UI.post(poll);
        }
    }

    private void receive(JSONObject reply, long midpoint, String sentState) {
        if (active != this) return;
        polling = false;
        lastContact = SystemClock.elapsedRealtime();
        String cmd = reply.optString("cmd"), next = reply.optString("id");
        if ("idle".equals(cmd)) {
            if (!id.isEmpty()) finish("idle");
            id = "";
        } else if ("download".equals(cmd) && !next.equals(id)) {
            finish("loading");
            id = next;
            fetch(next, reply.optString("url"), reply.optString("lrc"));
        } else if ("play".equals(cmd) && next.equals(id) && state.equals("ready")) {
            // Use a monotonic deadline and half-RTT correction, not device wall time.
            start = midpoint + (reply.optLong("at") - reply.optLong("now"));
            state = "scheduled";
            tick();
        }
        boolean changed = !state.equals(sentState) && !id.isEmpty();
        UI.postDelayed(poll, changed ? 0 : state.equals("ready") ? 200 : id.isEmpty() ? 2000 : 800);
    }

    private void fetch(String song, String link, String lrc) {
        download = MEDIA.submit(() -> {
            File tmp = null;
            try {
                tmp = File.createTempFile("radio-", ".audio", activity.getCacheDir());
                RadioIO.download(link, tmp);
                RadioLyrics parsed = new RadioLyrics(lrc);
                File complete = tmp;
                UI.post(() -> prepare(song, complete, parsed));
            } catch (Exception error) {
                if (tmp != null) tmp.delete();
                UI.post(() -> { if (active == this && song.equals(id)) finish("failed"); });
            }
        });
    }

    private void prepare(String song, File file, RadioLyrics parsed) {
        try (FileInputStream in = new FileInputStream(file)) {
            if (active != this || !song.equals(id) || !state.equals("loading")) return;
            System.loadLibrary("radio_gain");
            if (!duck(gainReduction)) throw new IllegalStateException("missing mixer");
            lyrics = parsed;
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            player.setOnPreparedListener(p -> {
                if (p != player) return;
                try {
                    int duration = p.getDuration();
                    if (duration <= 0 || duration >= 3600000) finish("failed");
                    else report("ready");
                } catch (IllegalStateException error) { finish("failed"); }
            });
            player.setOnCompletionListener(p -> { if (p == player) finish("done"); });
            player.setOnErrorListener((p, what, extra) -> {
                if (p == player) finish("failed");
                return true;
            });
            player.setDataSource(in.getFD()); // MediaPlayer duplicates the FD.
            player.prepareAsync();
        } catch (Exception | LinkageError error) {
            if (active == this && song.equals(id)) finish("failed");
        } finally { file.delete(); }
    }

    private void tick() {
        if (active != this || player == null) return;
        try {
            long late = SystemClock.elapsedRealtime() - start;
            if (state.equals("scheduled")) {
                if (late < -800) {
                    UI.postDelayed(tick, -late - 800);
                    return;
                }
                fadeTo(1, Math.max(1, -late));
                state = "starting";
            }
            if (state.equals("starting")) {
                if (late < 0) {
                    UI.postDelayed(tick, -late);
                    return;
                }
                if (late >= player.getDuration()) { finish("done"); return; }
                if (late > 80) player.seekTo((int)late);
                player.start();
                state = "playing";
            }
            lyrics.update(activity, player.getCurrentPosition());
            UI.postDelayed(tick, 80);
        } catch (RuntimeException error) { finish("failed"); }
    }

    private static void fadeTo(float target, long duration) {
        if (fade != null) fade.cancel();
        fade = ValueAnimator.ofFloat(gainReduction, target);
        fade.setDuration(duration);
        fade.addUpdateListener(a -> {
            gainReduction = (float)a.getAnimatedValue();
            duck(gainReduction);
        });
        fade.start();
    }

    private void finish(String result) {
        UI.removeCallbacks(tick);
        if (download != null) download.cancel(true);
        download = null;
        if (player != null) player.release();
        player = null;
        if (lyrics != null) lyrics.remove();
        lyrics = null;
        if (state.equals("starting") || state.equals("playing")) fadeTo(0, 900);
        if (result.equals("done") || result.equals("failed")) report(result);
        else state = result;
    }

    private void close() {
        UI.removeCallbacks(poll);
        String song = id;
        String terminal = state.equals("done") ? "done" : "failed";
        finish("idle");
        if (!song.isEmpty()) CONTROL.execute(() -> {
            try { RadioIO.poll(credential, song, terminal); } catch (Exception ignored) {}
        });
        if (fade != null) {
            fade.cancel();
            gainReduction = 0;
            duck(0);
        }
    }
}
