package com.tgc.sky.ui;

import android.app.Activity;
import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayDeque;
import java.util.Iterator;

final class NetHealth {
    static final int MODE_AUTO = 0;
    static final int MODE_ON = 1;
    static final int MODE_OFF = 2;

    private static final long WINDOW_MS = 60_000L;
    private static final long LOSS_TIMEOUT_MS = 2_000L;
    private static final long TICK_MS = 500L;
    private static final long MIN_SHOW_MS = 10_000L;
    private static final String STACK_TAG = "sky_overlay_stack";
    private static final int GREEN = 0xff4ade80;
    private static final int YELLOW = 0xfffacc15;
    private static final int RED = 0xfff87171;
    private static final int MUTED = 0xffcccccc;

    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static final ArrayDeque<Probe> PROBES = new ArrayDeque<>();
    private static Activity foreground;
    private static TextView view;
    private static Typeface cachedTypeface;
    private static ConnectivityManager.NetworkCallback networkCallback;
    private static boolean networkRegistered;
    private static int mode = MODE_AUTO;
    private static long activeSession;
    private static boolean connected;
    private static boolean roomFailed;
    private static boolean systemOffline;
    private static boolean hasRtt;
    private static int lastRttMs;
    private static boolean autoShown;
    private static long holdUntil;
    private static boolean ticking;
    private static boolean relayoutPending;

    private static final Runnable TICK = new Runnable() {
        @Override public void run() {
            ticking = false;
            refresh();
            if (shouldTick() && foreground != null && !foreground.isFinishing()) scheduleTick();
        }
    };

    private static final class Probe {
        final long sessionId;
        final long seq;
        final long sentAt;
        boolean done;
        boolean lost;

        Probe(long sessionId, long seq, long sentAt) {
            this.sessionId = sessionId;
            this.seq = seq;
            this.sentAt = sentAt;
        }
    }

    static Typeface typeface(Activity activity) {
        if (cachedTypeface != null) return cachedTypeface;
        try {
            int font = activity.getResources().getIdentifier("lato_regular", "font", activity.getPackageName());
            if (font != 0) {
                Typeface face = activity.getResources().getFont(font);
                if (face != null) {
                    cachedTypeface = face;
                    return face;
                }
            }
        } catch (RuntimeException ignored) {}
        return Typeface.DEFAULT;
    }

    static LinearLayout overlayStack(Activity activity) {
        ViewGroup decor = (ViewGroup) activity.getWindow().getDecorView();
        View existing = decor.findViewWithTag(STACK_TAG);
        if (existing instanceof LinearLayout) return (LinearLayout) existing;
        LinearLayout stack = new LinearLayout(activity);
        stack.setTag(STACK_TAG);
        stack.setOrientation(LinearLayout.VERTICAL);
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(-2, -2, Gravity.LEFT | Gravity.TOP);
        params.topMargin = topMargin(activity, decor);
        decor.addView(stack, params);
        return stack;
    }

    static int topMargin(Activity activity, ViewGroup decor) {
        float dp = activity.getResources().getDisplayMetrics().density;
        int pad = Math.round(10 * dp);
        return Math.max(9 * pad, Math.round(decor.getHeight() * .23f));
    }

    static void resume(Activity activity) {
        UI.post(() -> {
            if (foreground != activity) {
                removeView();
                foreground = activity;
            }
            registerNetwork(activity);
            refresh();
            if (shouldTick()) scheduleTick();
        });
    }

    static void pause(Activity activity) {
        UI.post(() -> {
            if (foreground != activity) return;
            unregisterNetwork(activity);
            removeView();
            foreground = null;
        });
    }

    static void setMode(Activity activity, int nextMode) {
        UI.post(() -> {
            foreground = activity;
            mode = nextMode;
            autoShown = false;
            holdUntil = 0L;
            registerNetwork(activity);
            refresh();
            if (shouldTick()) scheduleTick();
        });
    }

    static void onLyricsChanged() {
        UI.post(NetHealth::syncLayout);
    }

    static void onConnected(long sessionId) {
        UI.post(() -> {
            activeSession = sessionId;
            connected = true;
            roomFailed = false;
            hasRtt = false;
            refresh();
            if (shouldTick()) scheduleTick();
        });
    }

    static void onProbeSent(long sessionId, long seq, long sentAt) {
        UI.post(() -> {
            if (activeSession != sessionId) return;
            PROBES.addLast(new Probe(sessionId, seq, sentAt));
            refresh();
            if (shouldTick()) scheduleTick();
        });
    }

    static void onProbeAck(long sessionId, long seq, long now) {
        UI.post(() -> {
            for (Probe p : PROBES) {
                if (p.sessionId == sessionId && p.seq == seq) {
                    if (!p.done) {
                        p.done = true;
                        p.lost = false;
                        lastRttMs = (int) Math.max(0L, now - p.sentAt);
                        hasRtt = true;
                    }
                    break;
                }
            }
            refresh();
        });
    }

    static void onDisconnected(long sessionId, boolean failed) {
        UI.post(() -> {
            Iterator<Probe> it = PROBES.iterator();
            while (it.hasNext()) {
                Probe p = it.next();
                if (p.sessionId == sessionId && !p.done) {
                    if (failed) {
                        p.done = true;
                        p.lost = true;
                    } else {
                        it.remove();
                    }
                }
            }
            if (activeSession == sessionId) {
                activeSession = 0L;
                connected = false;
            }
            // A replaced session may fail after its successor connected; that says nothing about the live one.
            if (failed && !connected) {
                roomFailed = true;
                hasRtt = false;
            }
            refresh();
            if (shouldTick()) scheduleTick();
        });
    }

    private static boolean shouldTick() {
        return connected || !PROBES.isEmpty() || (mode == MODE_AUTO && autoShown);
    }

    private static void scheduleTick() {
        if (ticking) return;
        ticking = true;
        UI.postDelayed(TICK, TICK_MS);
    }

    private static boolean queryOffline(Context context) {
        try {
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network active = cm.getActiveNetwork();
            if (active == null) return true;
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            return caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private static void registerNetwork(Activity activity) {
        Context app = activity.getApplicationContext();
        systemOffline = queryOffline(app);
        if (networkRegistered) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) app.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network network) {
                    UI.post(() -> {
                        systemOffline = queryOffline(app);
                        refresh();
                    });
                }

                @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                    UI.post(() -> {
                        systemOffline = caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
                        refresh();
                    });
                }

                @Override public void onLost(Network network) {
                    UI.post(() -> {
                        Network active = cm.getActiveNetwork();
                        systemOffline = (active == null || active.equals(network)) || queryOffline(app);
                        refresh();
                    });
                }

                @Override public void onUnavailable() {
                    UI.post(() -> {
                        systemOffline = true;
                        refresh();
                    });
                }
            };
            cm.registerDefaultNetworkCallback(cb);
            networkCallback = cb;
            networkRegistered = true;
        } catch (RuntimeException ignored) {}
    }

    private static void unregisterNetwork(Activity activity) {
        if (!networkRegistered || networkCallback == null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) activity.getApplicationContext()
                    .getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) cm.unregisterNetworkCallback(networkCallback);
        } catch (RuntimeException ignored) {}
        networkCallback = null;
        networkRegistered = false;
    }

    private static void refresh() {
        long now = SystemClock.elapsedRealtime();
        while (!PROBES.isEmpty() && now - PROBES.peekFirst().sentAt > WINDOW_MS) {
            PROBES.removeFirst();
        }
        int completed = 0;
        int lost = 0;
        long oldestPendingAge = -1L;
        for (Probe p : PROBES) {
            if (!p.done && now - p.sentAt >= LOSS_TIMEOUT_MS) {
                p.done = true;
                p.lost = true;
            }
            if (p.done) {
                completed++;
                if (p.lost) lost++;
            } else {
                long age = now - p.sentAt;
                if (age > oldestPendingAge) oldestPendingAge = age;
            }
        }
        int lossPct = completed == 0 ? 0 : (lost == 0 ? 0 : Math.max(1, Math.round(lost * 100.0f / completed)));
        int latencyMs = hasRtt ? lastRttMs : -1;
        if (connected && oldestPendingAge > 750L) {
            latencyMs = Math.max(latencyMs, (int) oldestPendingAge);
        }
        boolean offline = systemOffline || (!connected && roomFailed);
        boolean unhealthy = offline || (connected && (latencyMs > 750 || lossPct > 0));
        boolean visible;
        if (mode == MODE_ON) {
            autoShown = false;
            holdUntil = 0L;
            visible = true;
        } else if (mode == MODE_OFF) {
            autoShown = false;
            holdUntil = 0L;
            visible = false;
        } else {
            if (unhealthy) {
                if (!autoShown && foreground != null && !foreground.isFinishing()) {
                    autoShown = true;
                    holdUntil = now + MIN_SHOW_MS;
                }
                visible = true;
            } else if (autoShown && now < holdUntil) {
                visible = true;
            } else {
                autoShown = false;
                holdUntil = 0L;
                visible = false;
            }
        }
        if (foreground == null || foreground.isFinishing()) return;
        if (!visible) {
            if (view != null) view.setVisibility(View.GONE);
            return;
        }
        ensureView(foreground);
        if (view == null) return;
        syncLayout();
        view.setText(offline ? formatOffline(systemOffline) : formatStatus(latencyMs, lossPct));
        view.setVisibility(View.VISIBLE);
        if (shouldTick()) scheduleTick();
    }

    private static CharSequence formatOffline(boolean sysOffline) {
        SpannableStringBuilder sb = new SpannableStringBuilder();
        sb.append("延迟: ");
        int latStart = sb.length();
        sb.append(sysOffline ? "离线" : "断开");
        sb.setSpan(new ForegroundColorSpan(RED), latStart, sb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);

        sb.append("   丢包: ");
        int lossStart = sb.length();
        sb.append("100%");
        sb.setSpan(new ForegroundColorSpan(RED), lossStart, sb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return sb;
    }

    private static CharSequence formatStatus(int latencyMs, int lossPct) {
        SpannableStringBuilder sb = new SpannableStringBuilder();
        sb.append("延迟: ");
        int latStart = sb.length();
        String latText = latencyMs < 0 ? "--ms" : latencyMs + "ms";
        sb.append(latText);
        int latColor = latencyMs < 0 ? MUTED : (latencyMs < 500 ? GREEN : (latencyMs <= 750 ? YELLOW : RED));
        sb.setSpan(new ForegroundColorSpan(latColor), latStart, sb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);

        sb.append("   丢包: ");
        int lossStart = sb.length();
        sb.append(String.valueOf(lossPct)).append('%');
        int lossColor = lossPct == 0 ? GREEN : (lossPct <= 3 ? YELLOW : RED);
        sb.setSpan(new ForegroundColorSpan(lossColor), lossStart, sb.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return sb;
    }

    private static void ensureView(Activity activity) {
        if (view != null) return;
        ViewGroup decor = (ViewGroup) activity.getWindow().getDecorView();
        float dp = activity.getResources().getDisplayMetrics().density;
        int pad = Math.round(10 * dp);
        float r = 12 * dp;
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0x880d1422);
        bg.setCornerRadii(new float[]{0, 0, r, r, r, r, 0, 0});
        view = new TextView(activity);
        view.setTypeface(typeface(activity));
        view.setBackground(bg);
        view.setTextColor(0xffffffff);
        view.setTextSize(14);
        view.setMaxLines(2);
        view.setPadding(pad, pad, 2 * pad, pad);
        if (decor.getWidth() > 0) view.setMaxWidth(Math.round(decor.getWidth() * .42f));
        LinearLayout stack = overlayStack(activity);
        stack.addView(view, new LinearLayout.LayoutParams(-2, -2));
    }

    private static void syncLayout() {
        if (foreground == null) return;
        ViewGroup decor = (ViewGroup) foreground.getWindow().getDecorView();
        if (decor.getWidth() == 0 || decor.getHeight() == 0) {
            if (!relayoutPending) {
                relayoutPending = true;
                decor.post(() -> {
                    relayoutPending = false;
                    syncLayout();
                });
            }
            return;
        }
        View existing = decor.findViewWithTag(STACK_TAG);
        if (existing instanceof LinearLayout) {
            LinearLayout stack = (LinearLayout) existing;
            FrameLayout.LayoutParams sp = (FrameLayout.LayoutParams) stack.getLayoutParams();
            int wantTop = topMargin(foreground, decor);
            if (sp.topMargin != wantTop) {
                sp.topMargin = wantTop;
                stack.setLayoutParams(sp);
            }
            int maxWidth = Math.round(decor.getWidth() * .42f);
            if (stack.getChildCount() > 0 && stack.getChildAt(0) != view && stack.getChildAt(0) instanceof TextView) {
                ((TextView) stack.getChildAt(0)).setMaxWidth(maxWidth);
            }
            if (view != null) {
                view.setMaxWidth(maxWidth);
                LinearLayout.LayoutParams vp = (LinearLayout.LayoutParams) view.getLayoutParams();
                boolean lyricsVisible = stack.getChildCount() > 1 && stack.getChildAt(0) != view
                        && stack.getChildAt(0).getVisibility() == View.VISIBLE;
                int wantGap = lyricsVisible ? Math.round(6 * foreground.getResources().getDisplayMetrics().density) : 0;
                if (vp.topMargin != wantGap) {
                    vp.topMargin = wantGap;
                    view.setLayoutParams(vp);
                }
            }
        }
    }

    private static void removeView() {
        if (view != null && view.getParent() instanceof ViewGroup) {
            ((ViewGroup) view.getParent()).removeView(view);
        }
        view = null;
    }
}
