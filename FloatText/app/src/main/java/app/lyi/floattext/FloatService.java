package app.lyi.floattext;

import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.Icon;
import android.hardware.display.DisplayManager;
import android.hardware.input.InputManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Display;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Foreground service that owns one overlay window per text.
 * Re-syncs on: prefs change, rotation / fold / unfold (display change), foreground-app change.
 */
public class FloatService extends Service implements SharedPreferences.OnSharedPreferenceChangeListener {
    static final String TOGGLE = "app.lyi.floattext.TOGGLE", STOP = "app.lyi.floattext.STOP";
    static volatile boolean running;
    static volatile Runnable stateListener;

    private final Handler h = new Handler(Looper.getMainLooper());
    private final Map<String, TextView> views = new HashMap<>();
    private WindowManager wm;
    private DisplayManager dm;
    private String fg = "";
    private long lastQuery;
    private boolean screenOn = true;
    private boolean foregroundReady;
    private int W, H, slot;
    private float density = 1f;

    private boolean syncPending;
    private final Runnable syncTask = () -> {
        syncPending = false;
        sync();
    };
    private final Runnable poll = new Runnable() {
        @Override
        public void run() {
            if (!running || !screenOn || !Store.wlOn(FloatService.this) || Store.edit(FloatService.this)) return;
            String next = foreground();
            boolean refresh = !fg.equals(next) || (!foregroundReady && !syncPending);
            foregroundReady = true;
            if (refresh) {
                fg = next;
                sync();
            }
            h.postDelayed(this, 1000);
        }
    };
    private final DisplayManager.DisplayListener dl = new DisplayManager.DisplayListener() {
        @Override public void onDisplayAdded(int id) {}
        @Override public void onDisplayRemoved(int id) {}
        @Override public void onDisplayChanged(int id) {
            if (id == Display.DEFAULT_DISPLAY) schedule();
        }
    };
    private final BroadcastReceiver rx = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            screenOn = Intent.ACTION_SCREEN_ON.equals(i.getAction());
            if (screenOn) schedule();
            else if (Store.wlOn(c) && !Store.edit(c)) clearViews();
            updatePoll();
        }
    };

    private void notifyState() {
        Runnable l = stateListener;
        if (l != null) h.post(l);
    }

    private void updatePoll() {
        h.removeCallbacks(poll);
        // Keep the incremental query cursor, but wait for a fresh result before showing texts.
        foregroundReady = false;
        if (running && screenOn && Store.wlOn(this) && !Store.edit(this)) {
            if (Store.wl(this).isEmpty()) {
                fg = forgetForeground();
                return;
            }
            h.post(poll);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        wm = getSystemService(WindowManager.class);
        dm = getSystemService(DisplayManager.class);
        PowerManager pm = getSystemService(PowerManager.class);
        screenOn = pm == null || pm.isInteractive();
        createChannel();
        Store.sp(this).registerOnSharedPreferenceChangeListener(this);
        if (dm != null) dm.registerDisplayListener(dl, h);
        IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_SCREEN_OFF);
        registerReceiver(rx, f);
        updatePoll();
        schedule();
        notifyState();
    }

    @Override
    public int onStartCommand(Intent i, int flags, int startId) {
        String a = i == null ? null : i.getAction();
        if (STOP.equals(a)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (TOGGLE.equals(a)) Store.setEdit(this, !Store.edit(this));
        return startFg() ? START_STICKY : START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public void onDestroy() {
        running = false;
        h.removeCallbacksAndMessages(null);
        notifyState();
        Store.sp(this).unregisterOnSharedPreferenceChangeListener(this);
        if (dm != null) dm.unregisterDisplayListener(dl);
        try {
            unregisterReceiver(rx);
        } catch (Exception ignored) {
        }
        clearViews();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (running) {
            createChannel(); // Refreshes the name after a language change.
            startFg();
            schedule();
        }
    }

    @Override
    public void onSharedPreferenceChanged(SharedPreferences p, String key) {
        if ("edit".equals(key)) startFg();
        if ("edit".equals(key) || "wlOn".equals(key) || "wl".equals(key)) {
            updatePoll();
        }
        schedule();
    }

    private void schedule() {
        // Keep the first deadline even during continuous display changes.
        if (!syncPending) syncPending = h.postDelayed(syncTask, 80);
    }

    // ---- overlay sync ----

    private void clearViews() {
        for (TextView v : views.values()) {
            try {
                wm.removeView(v);
            } catch (Exception ignored) {
            }
        }
        views.clear();
    }

    private void sync() {
        if (!Settings.canDrawOverlays(this)) {
            stopSelf();
            return;
        }
        boolean edit = Store.edit(this);
        boolean wlOn = Store.wlOn(this);
        if (!edit && wlOn && foregroundReady && !hasUsage(this)) fg = forgetForeground();
        boolean allowed = edit || !wlOn || (foregroundReady && !fg.isEmpty() && Store.wl(this).contains(fg));
        if (!allowed) {
            clearViews();
            return;
        }

        DisplayMetrics m = Store.real(this);
        W = m.widthPixels;
        H = m.heightPixels;
        density = m.density;
        slot = Store.slot(m);
        boolean land = Store.land(m), large = Store.large(m);
        List<Store.Item> items = Store.items(this);
        Set<String> keep = new HashSet<>();
        Map<String, TextView> pending = new LinkedHashMap<>();
        int visIdx = 0;
        for (int i = 0; i < items.size(); i++) {
            Store.Item it = items.get(i);
            if (it.text.isEmpty() || !it.fits(land, large)) continue;
            keep.add(it.id);
            TextView v = prepare(it, visIdx++, edit);
            if (v != null) pending.put(it.id, v);
        }
        for (Iterator<Map.Entry<String, TextView>> e = views.entrySet().iterator(); e.hasNext(); ) {
            Map.Entry<String, TextView> en = e.next();
            if (keep.contains(en.getKey())) continue;
            try {
                wm.removeView(en.getValue());
            } catch (Exception ignored) {
            }
            e.remove();
        }
        if (!edit && Build.VERSION.SDK_INT >= 31 && !pending.isEmpty()) limitObscuringOpacity(pending);
        for (Map.Entry<String, TextView> entry : pending.entrySet()) {
            String id = entry.getKey();
            TextView v = entry.getValue();
            try {
                if (views.containsKey(id)) {
                    wm.updateViewLayout(v, v.getLayoutParams());
                } else {
                    wm.addView(v, v.getLayoutParams());
                    views.put(id, v);
                }
            } catch (Exception ignored) {
            }
        }
    }

    @android.annotation.TargetApi(31)
    private void limitObscuringOpacity(Map<String, TextView> pending) {
        float limit = getSystemService(InputManager.class).getMaximumObscuringOpacityForTouch();
        Map<TextView, Rect> bounds = new HashMap<>();
        for (TextView v : pending.values()) {
            WindowManager.LayoutParams lp = (WindowManager.LayoutParams) v.getLayoutParams();
            bounds.put(v, new Rect(lp.x, lp.y, lp.x + v.getMeasuredWidth(), lp.y + v.getMeasuredHeight()));
        }
        for (TextView v : pending.values()) {
            Rect rect = bounds.get(v);
            int count = 1;
            for (Rect other : bounds.values()) {
                if (other != rect && Rect.intersects(rect, other)) count++;
            }
            // Android combines window alpha as 1 - product(1 - alpha). Allow for rounding.
            WindowManager.LayoutParams lp = (WindowManager.LayoutParams) v.getLayoutParams();
            lp.alpha = count == 1 ? limit
                    : (float) (1 - Math.pow(1 - Math.max(0, limit - 0.001), 1.0 / count));
        }
    }

    private int dp(int v) {
        return Math.round(v * density);
    }

    private TextView prepare(Store.Item it, int idx, boolean edit) {
        TextView tv = views.get(it.id);
        boolean add = tv == null;
        if (add) tv = new TextView(this);
        if (edit && tv.getTag() instanceof Drag drag && drag.down) {
            // A pending sync (e.g. another item's save) must not rewind an active drag.
            if (drag.width == W && drag.height == H && drag.slotAtDown == slot) return null;
            drag.down = false;
        }

        tv.setMaxWidth(W);
        tv.setText(it.text);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, it.size);
        tv.setTypeface(null, it.bold ? Typeface.BOLD : Typeface.NORMAL);
        tv.setTextColor((Math.round(255f * it.alpha / 100f) << 24) | (it.color & 0xFFFFFF));
        tv.setShadowLayer(4f, 0f, 1f, 0xAA000000);
        int pad = dp(4);
        tv.setPadding(pad, pad, pad, pad);
        if (edit) {
            GradientDrawable g = new GradientDrawable();
            g.setColor(0x66000000);
            g.setCornerRadius(dp(6));
            g.setStroke(dp(1), 0xFFFFFFFF, dp(4), dp(3));
            tv.setBackground(g);
            if (!(tv.getTag() instanceof Drag)) {
                Drag d = new Drag(it.id);
                tv.setTag(d);
                tv.setOnTouchListener(d);
            }
        } else {
            tv.setBackground(null);
            tv.setTag(null);
            tv.setOnTouchListener(null);
        }

        WindowManager.LayoutParams lp = add
                ? new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                0, PixelFormat.TRANSLUCENT)
                : (WindowManager.LayoutParams) tv.getLayoutParams();
        if (edit) lp.alpha = 1f;
        // Locked: NOT_TOUCHABLE => taps pass through to the app below. Edit: touchable so it can be dragged.
        lp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                | (edit ? 0 : WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
        // LEFT (not START): coordinates are absolute screen pixels, must not mirror under RTL locales.
        lp.gravity = Gravity.TOP | Gravity.LEFT;
        // Android 11+ otherwise offsets the origin by a navigation bar on the left edge.
        if (Build.VERSION.SDK_INT >= 30) lp.setFitInsetsTypes(0);
        if (Build.VERSION.SDK_INT >= 28) {
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }

        // WindowManager wraps WRAP_CONTENT windows at its preferred dialog width, so pass the
        // measured size explicitly to keep the window identical to the bounds used below.
        tv.requestLayout(); // A fixed-size TextView may otherwise reuse a stale measurement.
        tv.measure(0, 0);
        lp.width = tv.getMeasuredWidth();
        lp.height = tv.getMeasuredHeight();
        float[] p = it.posFor(slot, idx);
        lp.x = clamp(Math.round(p[0] * W), 0, W - tv.getMeasuredWidth());
        lp.y = clamp(Math.round(p[1] * H), 0, H - tv.getMeasuredHeight());
        if (add) tv.setLayoutParams(lp);
        return tv;
    }

    private static int clamp(int v, int lo, int hi) {
        return Math.max(lo, Math.min(v, Math.max(lo, hi)));
    }

    private final class Drag implements View.OnTouchListener {
        private final String id;
        private float dx, dy;
        private int sx, sy, width, height, slotAtDown, pointerId;
        private boolean down;

        Drag(String id) {
            this.id = id;
        }

        private void move(View v, WindowManager.LayoutParams lp, MotionEvent e) {
            int i = e.findPointerIndex(pointerId);
            if (i < 0) return;
            // Before Android 10 only index zero has raw coordinates. Apply the local offset.
            float rawX = Build.VERSION.SDK_INT >= 29 ? e.getRawX(i) : e.getRawX() + (e.getX(i) - e.getX());
            float rawY = Build.VERSION.SDK_INT >= 29 ? e.getRawY(i) : e.getRawY() + (e.getY(i) - e.getY());
            int x = clamp(sx + Math.round(rawX - dx), 0, W - v.getWidth());
            int y = clamp(sy + Math.round(rawY - dy), 0, H - v.getHeight());
            place(v, lp, x, y);
        }

        private void place(View v, WindowManager.LayoutParams lp, int x, int y) {
            if (lp.x == x && lp.y == y) return;
            lp.x = x;
            lp.y = y;
            try {
                wm.updateViewLayout(v, lp);
            } catch (Exception ignored) {
            }
        }

        @Override
        public boolean onTouch(View v, MotionEvent e) {
            WindowManager.LayoutParams lp = (WindowManager.LayoutParams) v.getLayoutParams();
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    down = true;
                    pointerId = e.getPointerId(0);
                    width = W;
                    height = H;
                    slotAtDown = slot;
                    sx = lp.x;
                    sy = lp.y;
                    dx = e.getRawX();
                    dy = e.getRawY();
                    break;
                case MotionEvent.ACTION_MOVE:
                    if (down) move(v, lp, e);
                    break;
                case MotionEvent.ACTION_CANCEL:
                case MotionEvent.ACTION_POINTER_UP:
                case MotionEvent.ACTION_UP:
                    if (!down) break;
                    boolean cancel = e.getActionMasked() == MotionEvent.ACTION_CANCEL;
                    if (!cancel && e.getPointerId(e.getActionIndex()) != pointerId) break;
                    down = false;
                    // Palm rejection can arrive as a cancelled pointer-up. A new drag may
                    // start before the scheduled sync, so restore the origin immediately.
                    if (cancel || (Build.VERSION.SDK_INT >= 33 && (e.getFlags() & MotionEvent.FLAG_CANCELED) != 0)) {
                        place(v, lp, sx, sy);
                        schedule();
                        break;
                    }
                    move(v, lp, e);
                    if (width > 0 && height > 0 && (lp.x != sx || lp.y != sy)) {
                        // A display change may still be waiting for the delayed sync.
                        DisplayMetrics m = Store.real(FloatService.this);
                        if (width == m.widthPixels && height == m.heightPixels && slotAtDown == Store.slot(m)) {
                            Store.savePos(FloatService.this, id, slotAtDown, lp.x / (float) width, lp.y / (float) height);
                        }
                    }
                    schedule();
                    break;
                default:
                    break;
            }
            return true;
        }
    }

    // ---- foreground app detection (for the whitelist) ----

    private String forgetForeground() {
        lastQuery = 0;
        return "";
    }

    @SuppressWarnings("deprecation")
    private String foreground() {
        UsageStatsManager u = getSystemService(UsageStatsManager.class);
        if (u == null || !hasUsage(this)) return forgetForeground();
        long now = System.currentTimeMillis();
        long start = Math.max(lastQuery, now - 86400000L);
        if (start >= now) start = now - 86400000L;
        try {
            UsageEvents ev = u.queryEvents(start, now);
            if (ev == null) return forgetForeground();
            // Only an uninterrupted incremental query can reuse the previous package.
            String r = start == lastQuery ? fg : "";
            lastQuery = now - 3000;
            UsageEvents.Event e = new UsageEvents.Event();
            while (ev.getNextEvent(e)) {
                if (e.getEventType() == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    r = e.getPackageName();
                } else if (e.getEventType() == UsageEvents.Event.MOVE_TO_BACKGROUND
                        && r != null && r.equals(e.getPackageName())) {
                    r = "";
                }
            }
            return r == null ? "" : r;
        } catch (RuntimeException unavailable) {
            // Event data can also fail to unmarshal during iteration.
            return forgetForeground();
        }
    }

    @SuppressWarnings("deprecation")
    static boolean hasUsage(Context c) {
        try {
            AppOpsManager a = c.getSystemService(AppOpsManager.class);
            if (a == null) return false;
            int mode = Build.VERSION.SDK_INT >= 29
                    ? a.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName())
                    : a.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    // ---- notification ----

    private void createChannel() {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel("fg", getString(R.string.channel), NotificationManager.IMPORTANCE_LOW));
    }

    private boolean startFg() {
        Notification n = notif();
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(1, n);
            }
            return true;
        } catch (IllegalStateException | SecurityException denied) {
            stopSelf();
            return false;
        }
    }

    private Notification notif() {
        Intent openIntent = new Intent(this, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open = PendingIntent.getActivity(this, 0, openIntent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(this, "fg")
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(getString(R.string.app_name))
                .setContentText(getString(Store.edit(this) ? R.string.notif_edit : R.string.notif_lock))
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(act(TOGGLE, R.string.notif_toggle, 1))
                .addAction(act(STOP, R.string.notif_stop, 2))
                .build();
    }

    private Notification.Action act(String action, int label, int rc) {
        PendingIntent pi = PendingIntent.getService(this, rc, new Intent(this, FloatService.class).setAction(action),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stat),
                getString(label), pi).build();
    }
}
