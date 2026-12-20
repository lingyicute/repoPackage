package uk.li92.skyupdater;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.zip.*;

final class Updates {
    static final String INFO = "https://skyupdater.92li.uk/info";
    private static final String PREFIX = "https://ghproxy.io/https://github.com/lingyicute/TODO9/releases/download/";
    private static final long MAX_APK = 0xffffffffL;
    private static final int BUFFER = 256 * 1024;
    final long latest;
    final String hash;
    final String[] parts;
    final Map<Long, String[]> patches = new HashMap<>();

    private static void require(boolean ok) throws IOException {
        if (!ok) throw new IOException();
    }

    private static long timestamp(String s) throws IOException {
        require(s.matches("[1-9][0-9]{9}"));
        return Long.parseLong(s);
    }

    static long installed(File apk) throws IOException {
        try (ZipFile zip = new ZipFile(apk)) {
            ZipEntry entry = zip.getEntry("lyi_buildtime");
            require(entry != null && entry.getSize() == 10);
            byte[] bytes = new byte[10];
            try (DataInputStream in = new DataInputStream(zip.getInputStream(entry))) {
                in.readFully(bytes);
                require(in.read() == -1);
            }
            return timestamp(new String(bytes, StandardCharsets.US_ASCII));
        }
    }

    Updates(String text) throws IOException {
        String[] rows = text.trim().split("\\r?\\n");
        String[] head = rows[0].trim().split("\\s+");
        require(head.length >= 4 && head[1].matches("[1-9][0-9]?"));
        latest = timestamp(head[0]);
        require(head.length == Integer.parseInt(head[1]) + 3);
        hash = head[head.length - 1];
        require(hash.matches("[0-9a-f]{64}"));
        parts = Arrays.copyOfRange(head, 2, head.length - 1);
        for (String url : parts) require(url.startsWith(PREFIX));
        for (int i = 1; i < rows.length; i++) {
            String[] row = rows[i].trim().split("\\s+");
            require(row.length == 3 && row[1].startsWith(PREFIX) && row[2].matches("[0-9a-f]{64}"));
            long from = timestamp(row[0]);
            require(from < latest && patches.put(from, row) == null);
        }
    }

    interface Progress { void show(int part, int count, int value, boolean fallback); }
    interface Transfer { void get(String url, OutputStream out, long limit, java.util.function.IntConsumer progress) throws IOException; }

    static Updates fetch() throws IOException {
        ByteArrayOutputStream info = new ByteArrayOutputStream();
        download(INFO, info, 1024 * 1024, ignored -> {});
        return new Updates(info.toString("UTF-8"));
    }

    static void download(String url, OutputStream out, long limit, java.util.function.IntConsumer progress) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestProperty("Accept-Encoding", "identity");
        conn.setUseCaches(false);
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(60000);
        try {
            require(conn.getResponseCode() == 200);
            long length = conn.getContentLengthLong();
            require(length <= limit);
            try (InputStream in = conn.getInputStream()) {
                byte[] buf = new byte[BUFFER];
                int last = -1;
                long total = 0;
                for (int n; (n = in.read(buf)) != -1;) {
                    require(!Thread.currentThread().isInterrupted() && (total += n) <= limit);
                    out.write(buf, 0, n);
                    if (length > 0) {
                        int step = (int) (total * 1000 / length);
                        if (last != step) progress.accept(last = step);
                    }
                }
                require(total > 0 && (length < 0 || total == length));
            }
        } finally { conn.disconnect(); }
    }

    private static MessageDigest digest() {
        try { return MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
    }

    private static void verify(MessageDigest md, String expected) throws IOException {
        StringBuilder actual = new StringBuilder();
        for (byte b : md.digest()) actual.append(String.format(Locale.ROOT, "%02x", b & 255));
        require(expected.contentEquals(actual));
    }

    // librsync delta integers are unsigned, big-endian, 1/2/4/8 bytes wide.
    private static long number(DataInputStream in, int width) throws IOException {
        long result = 0;
        for (int i = 0; i < (1 << width); i++) {
            result = (result << 8) | in.readUnsignedByte();
            require(result <= MAX_APK);
        }
        return result;
    }

    static void apply(File old, File patch, OutputStream dest) throws IOException {
        try (RandomAccessFile base = new RandomAccessFile(old, "r");
             InputStream file = new FileInputStream(patch);
             DataInputStream in = new DataInputStream(new BufferedInputStream(new GZIPInputStream(file, BUFFER), BUFFER))) {
            require(in.readInt() == 0x72730236);
            byte[] buf = new byte[BUFFER];
            long written = 0;
            for (int op; (op = in.readUnsignedByte()) != 0;) {
                require(op <= 0x54);
                boolean copy = op >= 0x45;
                long size;
                if (copy) {
                    int code = op - 0x45;
                    long offset = number(in, code / 4);
                    size = number(in, code % 4);
                    require(offset + size <= base.length());
                    base.seek(offset);
                } else {
                    size = op <= 64 ? op : number(in, op - 65);
                }
                require(size > 0 && (written += size) <= MAX_APK);
                while (size > 0) {
                    require(!Thread.currentThread().isInterrupted());
                    int n = (int) Math.min(buf.length, size);
                    if (copy) base.readFully(buf, 0, n); else in.readFully(buf, 0, n);
                    dest.write(buf, 0, n);
                    size -= n;
                }
            }
            require(in.read() == -1);
        }
    }

    private void check(File file, MessageDigest md) throws IOException {
        verify(md, hash);
        require(installed(file) == latest);
    }

    boolean reusable(File apk) throws IOException {
        if (!apk.isFile()) return false;
        try {
            if (installed(apk) != latest) return false;
            MessageDigest md = digest();
            byte[] buffer = new byte[BUFFER];
            try (InputStream in = new FileInputStream(apk)) {
                for (int n; (n = in.read(buffer)) != -1;) {
                    require(!Thread.currentThread().isInterrupted());
                    md.update(buffer, 0, n);
                }
            }
            verify(md, hash);
            return true;
        } catch (IOException failure) {
            if (Thread.currentThread().isInterrupted()) throw failure;
            return false;
        }
    }

    void prepare(File base, long from, File apk, Transfer transfer, Progress progress) throws IOException {
        File patch = new File(apk.getParentFile(), "update.gz");
        String[] row = patches.get(from);
        boolean success = false;
        try {
            if (row != null && base != null) {
                try {
                    progress.show(-1, 1, -1, false);
                    MessageDigest md = digest();
                    try (OutputStream out = new DigestOutputStream(new FileOutputStream(patch), md)) {
                        transfer.get(row[1], out, Integer.MAX_VALUE, v -> progress.show(-1, 1, v, false));
                    }
                    verify(md, row[2]);
                    progress.show(0, 1, -1, false);
                    try (OutputStream out = new DigestOutputStream(new BufferedOutputStream(new FileOutputStream(apk), BUFFER), md)) {
                        apply(base, patch, out);
                    }
                    check(apk, md);
                    success = true;
                    return;
                } catch (IOException e) {
                    if (Thread.currentThread().isInterrupted()) throw e;
                } finally { patch.delete(); }
            }
            MessageDigest md = digest();
            try (FileOutputStream file = new FileOutputStream(apk);
                 OutputStream out = new DigestOutputStream(file, md)) {
                for (int i = 0; i < parts.length; i++) {
                    int part = i + 1;
                    progress.show(part, parts.length, -1, row != null);
                    transfer.get(parts[i], out, MAX_APK - file.getChannel().position(),
                        v -> progress.show(part, parts.length, v, row != null));
                }
            }
            check(apk, md);
            success = true;
        } finally { if (!success) apk.delete(); }
    }
}
