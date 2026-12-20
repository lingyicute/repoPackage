package uk.li92.skyupdater;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowManager;
import androidx.core.content.FileProvider;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import uk.li92.skyupdater.databinding.ActivityMainBinding;

public final class MainActivity extends Activity {
    private static final String GAME = "com.tgc.sky.android";
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private ActivityMainBinding ui;
    private File apk;
    private boolean waiting, installing;
    private volatile boolean closed;
    private java.util.concurrent.Future<?> job;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        ui = ActivityMainBinding.inflate(getLayoutInflater());
        setContentView(ui.getRoot());
        apk = new File(getFilesDir(), "Download/Sky.apk");
        check();
    }

    private void idle(int message, int button, Runnable click) {
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        ui.status.setText(message);
        ui.progress.setVisibility(View.INVISIBLE);
        ui.action.setText(button);
        ui.action.setEnabled(true);
        ui.action.setOnClickListener(v -> click.run());
    }

    private void busy(int message) {
        ui.status.setText(message);
        ui.action.setEnabled(false);
        ui.progress.setVisibility(View.VISIBLE);
        ui.progress.setIndeterminate(true);
    }

    private void post(Runnable task) {
        runOnUiThread(() -> { if (!closed) task.run(); });
    }

    private void failed() {
        post(() -> idle(R.string.failed, R.string.retry, this::check));
    }

    private String date(long seconds) {
        return new SimpleDateFormat("yyyy年M月d日 HH:mm:ss", Locale.CHINA).format(new Date(seconds * 1000));
    }

    private void check() {
        busy(R.string.checking);
        job = WORK.submit(() -> {
            try {
                File base = null;
                long version = 0;
                try {
                    base = new File(getPackageManager().getApplicationInfo(GAME, 0).sourceDir);
                    version = Updates.installed(base);
                } catch (PackageManager.NameNotFoundException | IOException ignored) { }
                Updates info = Updates.fetch();
                File source = base;
                long from = version;
                boolean cached = from < info.latest && info.reusable(apk) && isGame();
                if (!cached) apk.delete();
                post(() -> {
                    String local = from > 0 ? date(from) : getString(source == null ? R.string.missing : R.string.unknown);
                    ui.versions.setText(getString(R.string.versions, local, date(info.latest)));
                    if (from >= info.latest) idle(R.string.current, R.string.check, this::check);
                    else if (cached) idle(R.string.ready, R.string.install, this::install);
                    else idle(info.patches.containsKey(from) ? R.string.available : R.string.full,
                        source == null ? R.string.start : R.string.update, () -> prepare(info, source, from));
                });
            } catch (IOException | RuntimeException e) { failed(); }
        });
    }

    private void prepare(Updates info, File source, long from) {
        busy(R.string.checking);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        job = WORK.submit(() -> {
            try {
                apk.getParentFile().mkdirs();
                info.prepare(source, from, apk, Updates::download, (part, count, value, fallback) -> post(() -> {
                    if (value < 0) {
                        ui.progress.setIndeterminate(true);
                        if (part <= 0) ui.status.setText(part == 0 ? R.string.apply : R.string.delta);
                        else ui.status.setText(getString(fallback ? R.string.fallback : R.string.part, part, count));
                    } else {
                        ui.progress.setIndeterminate(false);
                        ui.progress.setProgress(value);
                    }
                }));
                if (!isGame()) {
                    apk.delete();
                    throw new IOException();
                }
                post(this::install);
            } catch (IOException | RuntimeException e) { failed(); }
        });
    }

    private boolean isGame() {
        PackageInfo archive = getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
        return archive != null && GAME.equals(archive.packageName);
    }

    private void install() {
        idle(R.string.ready, R.string.install, this::install);
        try {
            if (!getPackageManager().canRequestPackageInstalls()) {
                ui.status.setText(R.string.permission);
                waiting = true;
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
                return;
            }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apk);
            installing = true;
            startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (RuntimeException e) {
            installing = waiting = false;
            ui.status.setText(R.string.unsupported);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        if (waiting) {
            waiting = false;
            if (getPackageManager().canRequestPackageInstalls()) install();
        } else if (installing) {
            installing = false;
            job = WORK.submit(() -> {
                try {
                    File base = new File(getPackageManager().getApplicationInfo(GAME, 0).sourceDir);
                    if (Updates.installed(base) >= Updates.installed(apk)) {
                        apk.delete();
                        post(this::check);
                    }
                } catch (PackageManager.NameNotFoundException | IOException ignored) { }
            });
        }
    }

    @Override protected void onDestroy() {
        closed = true;
        if (job != null) job.cancel(true);
        super.onDestroy();
    }
}
