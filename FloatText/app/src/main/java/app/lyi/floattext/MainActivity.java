package app.lyi.floattext;

import android.Manifest;
import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.CompoundButton;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.IntConsumer;

/** Single-screen Material You UI, built in code to keep the APK tiny (no AndroidX, no layout XML). */
public class MainActivity extends Activity {
    private static final int[] SWATCHES = {0xFFFFFFFF, 0xFF000000, 0xFFF44336, 0xFFFF9800, 0xFFFFEB3B,
            0xFF4CAF50, 0xFF00BCD4, 0xFF2196F3, 0xFF9C27B0, 0xFFE91E63};

    private LinearLayout root;
    private LinearLayout modeSeg;
    private Switch masterSwitch;
    private CompoundButton.OnCheckedChangeListener masterListener;
    private boolean started;
    private boolean selfEdit;
    private boolean pickingApps;
    private boolean notifMissing;
    private static final int ENABLE_OVERLAY = 2, EXPORT_SETTINGS = 3, IMPORT_SETTINGS = 4;
    private static final int MAX_SETTINGS_BYTES = 4 << 20;

    @Override
    protected void onCreate(Bundle s) {
        super.onCreate(s);
        ScrollView sv = new ScrollView(this);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(16), dp(16), dp(16), dp(16));
        sv.addView(root);
        setContentView(sv);
        sv.setOnApplyWindowInsetsListener((v, in) -> {
            int p = dp(16);
            if (Build.VERSION.SDK_INT >= 30) {
                applyInsets30(root, in, p);
            } else {
                root.setPadding(p + in.getSystemWindowInsetLeft(), p + in.getSystemWindowInsetTop(),
                        p + in.getSystemWindowInsetRight(), p + in.getSystemWindowInsetBottom());
            }
            return in;
        });
        boolean light = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                != Configuration.UI_MODE_NIGHT_YES;
        applySystemBarAppearance(light);
    }

    @TargetApi(30)
    private static void applyInsets30(View target, WindowInsets in, int p) {
        Insets ins = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
        target.setPadding(p + ins.left, p + ins.top, p + ins.right, p + ins.bottom);
    }

    @SuppressWarnings("deprecation")
    private void applySystemBarAppearance(boolean light) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController ic = getWindow().getInsetsController();
            if (ic != null) {
                int m = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ic.setSystemBarsAppearance(light ? m : 0, m);
            }
        } else if (light) {
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility(decor.getSystemUiVisibility() | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    /** Mode can also be switched from the notification: keep the UI in sync without rebuilding the screen. */
    private final SharedPreferences.OnSharedPreferenceChangeListener prefListener = (p, k) -> {
        if ("edit".equals(k) && !selfEdit && modeSeg != null && started && !isFinishing() && !isDestroyed()) {
            paintSeg(modeSeg, Store.edit(this) ? 0 : 1);
        }
    };

    private final Runnable serviceStateListener = () -> {
        if (!started || isFinishing() || isDestroyed() || masterSwitch == null) return;
        if (masterSwitch.isChecked() != FloatService.running) {
            masterSwitch.setOnCheckedChangeListener(null);
            masterSwitch.setChecked(FloatService.running);
            masterSwitch.setOnCheckedChangeListener(masterListener);
        }
    };

    @Override
    protected void onStart() {
        super.onStart();
        started = true;
        Store.sp(this).registerOnSharedPreferenceChangeListener(prefListener);
        FloatService.stateListener = serviceStateListener;
    }

    @Override
    protected void onStop() {
        started = false;
        FloatService.stateListener = null;
        Store.sp(this).unregisterOnSharedPreferenceChangeListener(prefListener);
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        render();
    }

    /** The service can be stopped from the notification shade; refresh state when we regain focus. */
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && root != null) {
            serviceStateListener.run();
            if (modeSeg != null) paintSeg(modeSeg, Store.edit(this) ? 0 : 1);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        render();
    }

    // ------------------------------------------------------------------ screen

    private void render() {
        root.removeAllViews();
        boolean canDraw = Settings.canDrawOverlays(this);
        boolean usage = FloatService.hasUsage(this);
        boolean notif = Build.VERSION.SDK_INT < 33
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        // Android drops the service notification posted without permission, so post it again.
        if (notif && notifMissing && FloatService.running) startOverlays();
        notifMissing = !notif;

        TextView title = text(getString(R.string.app_name), 34, R.color.md_on_surface, true);
        title.setPadding(dp(4), dp(8), 0, 0);
        root.addView(title);
        TextView sub = text(getString(R.string.subtitle), 14, R.color.md_on_surface_variant, false);
        sub.setPadding(dp(4), 0, 0, dp(16));
        root.addView(sub);

        // master switch
        LinearLayout master = card();
        masterListener = (b, on) -> {
            if (on) {
                if (!Settings.canDrawOverlays(this)) {
                    Toast.makeText(this, R.string.need_overlay, Toast.LENGTH_SHORT).show();
                    openOverlaySettings(ENABLE_OVERLAY);
                    root.post(this::render);
                    return;
                }
                startOverlays();
            } else {
                stopService(new Intent(this, FloatService.class));
            }
        };
        masterSwitch = addSwitchRow(master, R.string.sw_title, R.string.sw_desc, FloatService.running, masterListener);

        // permissions
        if (!canDraw || !usage || !notif) {
            LinearLayout pc = card();
            pc.addView(text(getString(R.string.perm_title), 18, R.color.md_on_surface, true));
            if (!canDraw) pc.addView(permRow(R.string.perm_overlay, R.string.perm_overlay_d, this::openOverlaySettings));
            if (!usage) pc.addView(permRow(R.string.perm_usage, R.string.perm_usage_d,
                    () -> startSafe(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))));
            if (!notif) pc.addView(permRow(R.string.perm_notif, R.string.perm_notif_d, this::requestNotifPerm));
        }

        // mode
        LinearLayout mc = card();
        mc.addView(text(getString(R.string.mode_title), 18, R.color.md_on_surface, true));
        mc.addView(gap(10));
        modeSeg = seg(new int[]{R.string.mode_edit, R.string.mode_lock}, Store.edit(this) ? 0 : 1, i -> {
            selfEdit = true;
            Store.setEdit(this, i == 0);
            selfEdit = false;
        });
        mc.addView(modeSeg);
        mc.addView(gap(10));
        mc.addView(text(getString(R.string.mode_hint), 13, R.color.md_on_surface_variant, false));
        DisplayMetrics m = Store.real(this);
        TextView now = text(getString(R.string.mode_now,
                getString(Store.land(m) ? R.string.o_l : R.string.o_p),
                getString(Store.large(m) ? R.string.s_large : R.string.s_small)), 13, R.color.md_primary, true);
        now.setPadding(0, dp(8), 0, 0);
        mc.addView(now);
        TextView tip = text(getString(R.string.mode_tip), 12, R.color.md_on_surface_variant, false);
        tip.setPadding(0, dp(4), 0, 0);
        mc.addView(tip);

        // whitelist
        LinearLayout wc = card();
        addSwitchRow(wc, R.string.wl_title, R.string.wl_desc, Store.wlOn(this), (b, on) -> {
            Store.setWlOn(this, on);
            root.post(this::render);
        });
        if (Store.wlOn(this)) {
            wc.addView(gap(10));
            LinearLayout r = new LinearLayout(this);
            r.setGravity(Gravity.CENTER_VERTICAL);
            int apps = Store.wl(this).size();
            TextView cnt = text(getResources().getQuantityString(R.plurals.wl_count, apps, apps), 14,
                    R.color.md_on_surface, false);
            r.addView(cnt, new LinearLayout.LayoutParams(0, -2, 1));
            r.addView(btn(getString(R.string.wl_choose), 1, v -> pickApps()));
            wc.addView(r);
            if (!usage) {
                TextView w = text(getString(R.string.wl_warn), 12, R.color.md_primary, false);
                w.setPadding(0, dp(8), 0, 0);
                wc.addView(w);
            }
            TextView note = text(getString(R.string.wl_note), 12, R.color.md_on_surface_variant, false);
            note.setPadding(0, dp(6), 0, 0);
            wc.addView(note);
        }

        // texts
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(dp(4), dp(8), 0, dp(8));
        head.addView(text(getString(R.string.texts_title), 22, R.color.md_on_surface, true),
                new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(btn(getString(R.string.add), 0, v -> editDialog(new Store.Item(), true)));
        root.addView(head);

        List<Store.Item> items = Store.items(this);
        if (items.isEmpty()) {
            TextView e = text(getString(R.string.empty), 14, R.color.md_on_surface_variant, false);
            e.setPadding(dp(4), dp(8), 0, 0);
            root.addView(e);
        }
        for (Store.Item it : items) itemCard(it);

        LinearLayout files = new LinearLayout(this);
        files.addView(btn(getString(R.string.cfg_import), 2, v -> pickImport()),
                new LinearLayout.LayoutParams(0, -2, 1));
        files.addView(new View(this), new LinearLayout.LayoutParams(dp(8), 1));
        files.addView(btn(getString(R.string.cfg_export), 2, v -> pickExport()),
                new LinearLayout.LayoutParams(0, -2, 1));
        root.addView(files);
    }

    private void itemCard(Store.Item it) {
        LinearLayout c = card();
        TextView t = text(it.text, 18, R.color.md_on_surface, true);
        t.setMaxLines(2);
        t.setEllipsize(TextUtils.TruncateAt.END);
        c.addView(t);
        String[] o = {getString(R.string.o_both), getString(R.string.o_p), getString(R.string.o_l)};
        String[] sc = {getString(R.string.s_all), getString(R.string.s_small), getString(R.string.s_large)};
        TextView meta = text(getString(R.string.meta, o[it.orient], sc[it.screen], it.size), 13,
                R.color.md_on_surface_variant, false);
        meta.setPadding(0, dp(2), 0, dp(10));
        c.addView(meta);
        LinearLayout row = new LinearLayout(this);
        row.addView(btn(getString(R.string.edit), 1, v -> editDialog(it, false)));
        View sp = new View(this);
        row.addView(sp, new LinearLayout.LayoutParams(dp(8), 1));
        row.addView(btn(getString(R.string.delete), 2, v -> new AlertDialog.Builder(this)
                .setMessage(R.string.delete_q)
                .setPositiveButton(R.string.delete, (d, w) -> {
                    Store.remove(this, it.id);
                    render();
                })
                .setNegativeButton(R.string.cancel, null).show()));
        c.addView(row);
    }

    // ------------------------------------------------------------ dialogs

    private void editDialog(Store.Item src, boolean isNew) {
        Store.Item w = src.copy();
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(8), dp(20), dp(4));

        EditText et = new EditText(this);
        et.setHint(R.string.hint_text);
        et.setText(w.text);
        if (!isNew) et.setSelection(et.getText().length());
        et.setMaxLines(4);
        et.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        box.addView(et);

        TextView sl = label(getString(R.string.size, w.size));
        box.addView(sl);
        SeekBar sb = new SeekBar(this);
        sb.setMax(64);
        sb.setProgress(w.size - 8);
        sb.setOnSeekBarChangeListener(new SB() {
            @Override void on(int v) {
                w.size = v + 8;
                sl.setText(getString(R.string.size, w.size));
            }
        });
        box.addView(sb);

        TextView ol = label(getString(R.string.opacity, w.alpha));
        box.addView(ol);
        SeekBar ob = new SeekBar(this);
        ob.setMax(80);
        ob.setProgress(w.alpha - 20);
        ob.setOnSeekBarChangeListener(new SB() {
            @Override void on(int v) {
                w.alpha = v + 20;
                ol.setText(getString(R.string.opacity, w.alpha));
            }
        });
        box.addView(ob);

        // colour swatches
        HorizontalScrollView hs = new HorizontalScrollView(this);
        hs.setHorizontalScrollBarEnabled(false);
        LinearLayout sw = new LinearLayout(this);
        View[] dots = new View[SWATCHES.length];
        for (int i = 0; i < dots.length; i++) {
            final int col = SWATCHES[i];
            View d = new View(this);
            dots[i] = d;
            d.setOnClickListener(v -> {
                w.color = col;
                paintDots(dots, col);
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(36), dp(36));
            lp.setMargins(dp(2), dp(10), dp(6), dp(6));
            sw.addView(d, lp);
        }
        paintDots(dots, w.color);
        hs.addView(sw);
        box.addView(hs);

        CheckBox bold = new CheckBox(this);
        bold.setText(R.string.bold);
        bold.setChecked(w.bold);
        bold.setOnCheckedChangeListener((b, on) -> w.bold = on);
        box.addView(bold);

        box.addView(label(getString(R.string.orient_lbl)));
        box.addView(seg(new int[]{R.string.o_both, R.string.o_p, R.string.o_l}, w.orient, i -> w.orient = i));
        box.addView(gap(6));
        box.addView(label(getString(R.string.screen_lbl)));
        box.addView(seg(new int[]{R.string.s_all, R.string.s_small, R.string.s_large}, w.screen, i -> w.screen = i));
        TextView tip = text(getString(R.string.screen_tip), 12, R.color.md_on_surface_variant, false);
        tip.setPadding(0, dp(6), 0, dp(8));
        box.addView(tip);

        ScrollView sv = new ScrollView(this);
        sv.addView(box);
        AlertDialog dlg = new AlertDialog.Builder(this)
                .setTitle(isNew ? R.string.dlg_new : R.string.dlg_edit)
                .setView(sv)
                .setPositiveButton(R.string.save, null)
                .setNegativeButton(R.string.cancel, null)
                .create();
        if (dlg.getWindow() != null) {
            int soft = isNew ? WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE
                    : WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN;
            dlg.getWindow().setSoftInputMode(soft | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
        dlg.show();
        if (isNew) et.requestFocus();
        dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            w.text = et.getText().toString().trim();
            if (w.text.isEmpty()) {
                Toast.makeText(this, R.string.empty_text, Toast.LENGTH_SHORT).show();
                return;
            }
            Store.upsert(this, w);
            dlg.dismiss();
            render();
        });
    }

    private void paintDots(View[] dots, int sel) {
        for (int i = 0; i < dots.length; i++) {
            GradientDrawable g = new GradientDrawable();
            g.setShape(GradientDrawable.OVAL);
            g.setColor(SWATCHES[i]);
            boolean on = SWATCHES[i] == sel;
            g.setStroke(dp(on ? 3 : 1), getColor(on ? R.color.md_primary : R.color.md_outline));
            dots[i].setBackground(g);
        }
    }

    private void pickApps() {
        if (pickingApps) return;
        pickingApps = true;
        new Thread(() -> {
            List<String[]> apps = new ArrayList<>();
            Set<String> seen = new HashSet<>();
            PackageManager pm = getPackageManager();
            // Home apps need not have a launcher icon of their own.
            for (String category : new String[]{Intent.CATEGORY_LAUNCHER, Intent.CATEGORY_HOME}) {
                Intent q = new Intent(Intent.ACTION_MAIN).addCategory(category);
                List<ResolveInfo> matches;
                try {
                    matches = pm.queryIntentActivities(q, 0);
                } catch (RuntimeException unavailable) {
                    continue;
                }
                for (ResolveInfo ri : matches) {
                    String pkg = ri.activityInfo.packageName;
                    if (!seen.add(pkg)) continue;
                    String label = pkg;
                    try {
                        CharSequence name = ri.loadLabel(pm);
                        if (!TextUtils.isEmpty(name)) label = name.toString();
                    } catch (RuntimeException unavailable) {
                        // The app may have disappeared since the query.
                    }
                    apps.add(new String[]{label, pkg});
                }
            }
            Collator col = Collator.getInstance();
            col.setStrength(Collator.PRIMARY);
            Collections.sort(apps, (a, b) -> col.compare(a[0], b[0]));
            runOnUiThread(() -> {
                pickingApps = false;
                if (isFinishing() || isDestroyed()) return;
                Set<String> sel = Store.wl(this);
                // Keep saved entries removable even after uninstall or loss of launcher visibility.
                for (String pkg : sel) {
                    if (!seen.contains(pkg)) apps.add(new String[]{pkg, pkg});
                }
                String[] names = new String[apps.size()];
                boolean[] on = new boolean[apps.size()];
                for (int i = 0; i < names.length; i++) {
                    names[i] = apps.get(i)[0];
                    on[i] = sel.contains(apps.get(i)[1]);
                }
                new AlertDialog.Builder(this)
                        .setTitle(R.string.wl_title)
                        .setMultiChoiceItems(names, on, (d, i, c) -> {
                            if (c) sel.add(apps.get(i)[1]);
                            else sel.remove(apps.get(i)[1]);
                        })
                        .setPositiveButton(R.string.ok, (d, i) -> {
                            Store.setWl(this, sel);
                            render();
                        })
                        .setNegativeButton(R.string.cancel, null)
                        .show();
            });
        }).start();
    }

    // ------------------------------------------------------------ settings file

    private void pickExport() {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json").putExtra(Intent.EXTRA_TITLE, "floattext.json");
        try {
            startActivityForResult(i, EXPORT_SETTINGS);
        } catch (ActivityNotFoundException unavailable) {
            toast(R.string.cfg_export_failed);
        }
    }

    private void pickImport() {
        // Providers disagree on the MIME type of .json files; the content is validated instead.
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        try {
            startActivityForResult(i, IMPORT_SETTINGS);
        } catch (ActivityNotFoundException unavailable) {
            toast(R.string.cfg_import_failed);
        }
    }

    private void exportTo(Uri uri) {
        final byte[] data;
        try {
            data = Store.exportConfig(this).getBytes(StandardCharsets.UTF_8);
        } catch (JSONException e) {
            toast(R.string.cfg_export_failed);
            return;
        }
        new Thread(() -> {
            boolean ok = false;
            // "wt" truncates: a plain "w" can leave the tail of a longer file behind.
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                if (out != null) {
                    out.write(data);
                    ok = true;
                }
            } catch (IOException | RuntimeException ignored) {
            }
            int msg = ok ? R.string.cfg_exported : R.string.cfg_export_failed;
            runOnUiThread(() -> toast(msg));
        }).start();
    }

    private void importFrom(Uri uri) {
        new Thread(() -> {
            Store.Config cfg = null;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in != null) {
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    for (int n; bytes.size() <= MAX_SETTINGS_BYTES && (n = in.read(buf)) != -1; ) {
                        bytes.write(buf, 0, n);
                    }
                    if (bytes.size() <= MAX_SETTINGS_BYTES) {
                        cfg = Store.parseConfig(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
                    }
                }
            } catch (IOException | JSONException | RuntimeException | StackOverflowError ignored) {
                // StackOverflowError: org.json recurses on deeply nested input.
            }
            Store.Config result = cfg;
            runOnUiThread(() -> confirmImport(result));
        }).start();
    }

    private void confirmImport(Store.Config cfg) {
        if (isFinishing() || isDestroyed()) return;
        if (cfg == null) {
            toast(R.string.cfg_import_failed);
            return;
        }
        new AlertDialog.Builder(this)
                .setMessage(R.string.cfg_import_q)
                .setPositiveButton(R.string.cfg_import, (d, w) -> {
                    Store.applyConfig(this, cfg);
                    render();
                    toast(R.string.cfg_imported);
                })
                .setNegativeButton(R.string.cancel, null)
                .show();
    }

    private void toast(int msg) {
        Toast.makeText(getApplicationContext(), msg, Toast.LENGTH_SHORT).show();
    }

    private void startSafe(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException ignored) {
        }
    }

    private void startOverlays() {
        try {
            startForegroundService(new Intent(this, FloatService.class));
        } catch (IllegalStateException | SecurityException denied) {
            // The activity may have lost foreground eligibility since the permission check.
            serviceStateListener.run();
        }
    }

    private void openOverlaySettings() {
        openOverlaySettings(-1);
    }

    private void openOverlaySettings(int requestCode) {
        Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()));
        try {
            startActivityForResult(i, requestCode);
        } catch (ActivityNotFoundException ignored) {
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        // Overlay settings do not return a reliable result code.
        if (requestCode == ENABLE_OVERLAY && !FloatService.running && Settings.canDrawOverlays(this)) {
            startOverlays();
        }
        if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
        if (requestCode == EXPORT_SETTINGS) exportTo(data.getData());
        else if (requestCode == IMPORT_SETTINGS) importFrom(data.getData());
    }

    private void requestNotifPerm() {
        if (Build.VERSION.SDK_INT < 33) return;
        SharedPreferences sp = Store.sp(this);
        if (sp.getBoolean("notifAsked", false)
                && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            startSafe(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
            return;
        }
        sp.edit().putBoolean("notifAsked", true).apply();
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (root != null && !isFinishing() && !isDestroyed()) render();
    }

    // ------------------------------------------------------------ view helpers

    private abstract static class SB implements SeekBar.OnSeekBarChangeListener {
        abstract void on(int v);

        @Override public void onProgressChanged(SeekBar s, int v, boolean user) { on(v); }
        @Override public void onStartTrackingTouch(SeekBar s) {}
        @Override public void onStopTrackingTouch(SeekBar s) {}
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(getColor(color));
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private TextView label(String s) {
        TextView t = text(s, 13, R.color.md_on_surface_variant, true);
        t.setPadding(0, dp(12), 0, 0);
        return t;
    }

    private View gap(int h) {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(1, dp(h)));
        return v;
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(20), dp(18), dp(20), dp(18));
        c.setBackground(pill(getColor(R.color.md_surface_container), 0, 28));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(12);
        root.addView(c, lp);
        return c;
    }

    private GradientDrawable pill(int fill, int stroke, int radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(radiusDp));
        g.setColor(fill);
        if (stroke != 0) g.setStroke(dp(1), stroke);
        return g;
    }

    private void styleBtn(Button b, int fill, int stroke, int textColor) {
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33808080), pill(fill, stroke, 100),
                pill(0xFFFFFFFF, 0, 100)));
        b.setTextColor(getColor(textColor));
    }

    /** style: 0 filled, 1 tonal, 2 outlined. */
    private Button btn(String label, int style, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setStateListAnimator(null);
        b.setMinHeight(0);
        b.setMinimumHeight(dp(40));
        b.setPadding(dp(20), 0, dp(20), 0);
        if (style == 0) styleBtn(b, getColor(R.color.md_primary), 0, R.color.md_on_primary);
        else if (style == 1) styleBtn(b, getColor(R.color.md_primary_container), 0, R.color.md_on_primary_container);
        else styleBtn(b, 0, getColor(R.color.md_outline), R.color.md_primary);
        b.setOnClickListener(l);
        return b;
    }

    private LinearLayout seg(int[] labels, int sel, IntConsumer cb) {
        LinearLayout row = new LinearLayout(this);
        for (int i = 0; i < labels.length; i++) {
            Button b = new Button(this);
            b.setText(labels[i]);
            b.setAllCaps(false);
            b.setTextSize(13);
            b.setSingleLine();
            b.setStateListAnimator(null);
            b.setMinHeight(0);
            b.setMinimumHeight(dp(38));
            b.setMinWidth(0);
            b.setMinimumWidth(0);
            b.setPadding(dp(4), 0, dp(4), 0);
            final int k = i;
            b.setOnClickListener(v -> {
                paintSeg(row, k);
                cb.accept(k);
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
            lp.setMargins(dp(2), 0, dp(2), 0);
            row.addView(b, lp);
        }
        paintSeg(row, sel);
        return row;
    }

    private void paintSeg(LinearLayout row, int sel) {
        for (int i = 0; i < row.getChildCount(); i++) {
            Button b = (Button) row.getChildAt(i);
            if (i == sel) styleBtn(b, getColor(R.color.md_primary_container), getColor(R.color.md_primary_container),
                    R.color.md_on_primary_container);
            else styleBtn(b, 0, getColor(R.color.md_outline), R.color.md_on_surface_variant);
        }
    }

    private Switch addSwitchRow(LinearLayout parent, int title, int desc, boolean checked,
                                CompoundButton.OnCheckedChangeListener l) {
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.addView(text(getString(title), 18, R.color.md_on_surface, true));
        col.addView(text(getString(desc), 13, R.color.md_on_surface_variant, false));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
        lp.rightMargin = dp(12);
        r.addView(col, lp);
        Switch s = new Switch(this);
        s.setChecked(checked);
        s.setOnCheckedChangeListener(l);
        r.addView(s);
        r.setOnClickListener(v -> s.toggle());
        parent.addView(r);
        return s;
    }

    private View permRow(int title, int desc, Runnable grant) {
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setPadding(0, dp(10), 0, 0);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.addView(text(getString(title), 15, R.color.md_on_surface, true));
        col.addView(text(getString(desc), 12, R.color.md_on_surface_variant, false));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
        lp.rightMargin = dp(8);
        r.addView(col, lp);
        r.addView(btn(getString(R.string.perm_grant), 1, v -> grant.run()));
        return r;
    }
}
