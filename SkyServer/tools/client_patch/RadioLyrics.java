package com.tgc.sky.ui;

import android.app.Activity;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class RadioLyrics {
    private static final Pattern TIME = Pattern.compile("\\[(\\d{1,3}):([0-5]\\d)(?:[.:](\\d{1,3}))?\\]");
    private static final Pattern OFFSET = Pattern.compile("(?i)\\[offset:([+-]?\\d{1,7})\\]");
    private final TreeMap<Integer,String> lines = new TreeMap<>();
    private final int offset;
    private TextView view;
    private String shown = "";

    RadioLyrics(String lrc) {
        Matcher adjustment = OFFSET.matcher(lrc);
        offset = adjustment.find() ? Integer.parseInt(adjustment.group(1)) : 0;
        for (String line : lrc.split("[\\r\\n]+")) {
            Matcher m = TIME.matcher(line);
            if (!m.find()) continue;
            String text = m.replaceAll("").replace("\ufeff", "").trim();
            if (text.length() > 256) text = text.substring(0, 256);
            m.reset();
            while (m.find()) {
                String fraction = m.group(3);
                int ms = fraction == null ? 0 : Integer.parseInt((fraction + "00").substring(0, 3));
                lines.put(Integer.parseInt(m.group(1)) * 60000 + Integer.parseInt(m.group(2)) * 1000 + ms, text);
            }
        }
    }

    void update(Activity activity, int position) {
        Map.Entry<Integer,String> entry = lines.floorEntry(position + offset);
        String text = entry == null ? "" : entry.getValue();
        if (shown.equals(text)) return;
        shown = text;
        if (view == null) {
            float dp = activity.getResources().getDisplayMetrics().density;
            int pad = Math.round(10 * dp);
            float r = 12 * dp;
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(0x880d1422);
            bg.setCornerRadii(new float[]{0,0,r,r,r,r,0,0});
            view = new TextView(activity);
            view.setBackground(bg);
            view.setTextColor(0xffffffff);
            view.setTextSize(14);
            view.setMaxLines(3);
            view.setPadding(pad, pad, 2 * pad, pad);
            ViewGroup decor = (ViewGroup) activity.getWindow().getDecorView();
            view.setMaxWidth(Math.round(decor.getWidth() * .42f));
            FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(-2, -2, Gravity.LEFT | Gravity.TOP);
            params.topMargin = Math.max(9 * pad, Math.round(decor.getHeight() * .23f));
            decor.addView(view, params);
        }
        view.setText(text);
        view.setVisibility(text.isEmpty() ? View.GONE : View.VISIBLE);
    }

    void remove() {
        if (view != null && view.getParent() instanceof ViewGroup) ((ViewGroup)view.getParent()).removeView(view);
        view = null;
        shown = "";
    }
}
