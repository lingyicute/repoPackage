package com.tgc.sky.ui;

import com.tgc.sky.BuildConfig;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class RadioIO {
    static String key(String ticket) {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-256").digest(
                    ("radio:" + ticket).getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder();
            for (byte b : bytes) out.append(Integer.toHexString(256 + (b & 255)).substring(1));
            return out.toString();
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private static HttpsURLConnection open(URL url) throws IOException {
        if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null) throw new IOException();
        HttpsURLConnection c = (HttpsURLConnection) url.openConnection();
        c.setConnectTimeout(6000);
        c.setReadTimeout(12000);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("Accept-Encoding", "identity");
        return c;
    }

    private static void copy(HttpsURLConnection c, OutputStream out, int limit) throws IOException {
        long length = c.getContentLengthLong();
        if (length > limit) throw new IOException("too large");
        try (InputStream in = c.getInputStream()) {
            byte[] buffer = new byte[32768];
            int count = 0, n;
            while ((n = in.read(buffer)) != -1) {
                count += n;
                if (count > limit || Thread.currentThread().isInterrupted()) throw new IOException();
                out.write(buffer, 0, n);
            }
            if (count == 0 || (length >= 0 && length != count)) throw new IOException("incomplete");
        }
    }

    static JSONObject poll(String key, String id, String state) throws Exception {
        URL endpoint = new URL("https", BuildConfig.SKY_SERVER_HOSTNAME, "/radio/poll");
        HttpsURLConnection c = open(endpoint);
        try {
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("X-Radio-Key", key);
            byte[] body = new JSONObject().put("id", id).put("state", state).toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = c.getOutputStream()) { out.write(body); }
            if (c.getResponseCode() != 200) throw new IOException();
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            copy(c, data, 128 * 1024);
            return new JSONObject(data.toString("UTF-8"));
        } finally { c.disconnect(); }
    }

    // Always open a distinct request for media. Never forward the polling key.
    static void download(String link, File file) throws IOException {
        URL url = new URL(link);
        for (int i = 0; i <= 4; ++i) {
            HttpsURLConnection c = open(url);
            try {
                int code = c.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    url = new URL(url, c.getHeaderField("Location"));
                    continue;
                }
                if (code != 200) throw new IOException();
                try (FileOutputStream out = new FileOutputStream(file)) { copy(c, out, 64 * 1024 * 1024); }
                return;
            } finally { c.disconnect(); }
        }
        throw new IOException("redirect limit");
    }
}
