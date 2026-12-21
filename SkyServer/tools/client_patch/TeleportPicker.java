package com.tgc.sky.ui;

import android.app.AlertDialog;
import android.content.DialogInterface;
import android.graphics.Typeface;
import android.view.View;
import android.view.ViewGroup;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import com.tgc.sky.GameActivity;
import java.util.ArrayList;
import java.util.Locale;

/** Called on the editor's UI thread. Only catalog selections become commands. */
public final class TeleportPicker implements TextWatcher {
    private static final String[] CLOSETS = {"服装 · 鞋子", "斗篷", "发型 · 头饰", "面具 · 配饰", "背饰 · 道具"};
    private static final int[] SLOTS = {0, 1, 2, 3, 8};
    private final GameActivity game;
    private final boolean dress;
    private final Typeface face;
    private final AlertDialog dialog;
    private final EditText search;
    private final ListView list;
    private final ArrayAdapter<String> labels;
    private final ArrayList<String[]> maps = new ArrayList<>();
    private final ArrayList<Integer> visible = new ArrayList<>();
    private String[] selected;
    private String mapQuery = "";
    private int mapPosition;
    private boolean completed;

    public static void submit(GameActivity game, String text, boolean callback) {
        boolean dress = "/dr".equals(text);
        if (callback || (!dress && !"/tp".equals(text))) {
            game.onKeyboardCompleteNative(text, callback, callback);
            return;
        }
        if (!game.isFinishing()) new TeleportPicker(game, dress).show();
    }

    private TeleportPicker(GameActivity activity, boolean wardrobe) {
        dress = wardrobe;
        game = activity;
        // Generated columns: Chinese name, level ID, default 0, named entrances...
        if (!dress) for (String row : TeleportMaps.ROWS) maps.add(row.split("\t"));
        AlertDialog.Builder builder = new AlertDialog.Builder(game, AlertDialog.THEME_DEVICE_DEFAULT_DARK);
        LinearLayout content = new LinearLayout(builder.getContext());
        content.setOrientation(LinearLayout.VERTICAL);
        int pad = Math.round(16 * game.getResources().getDisplayMetrics().density);
        content.setPadding(pad, 0, pad, 0);
        search = new EditText(content.getContext());
        search.setSingleLine();
        search.setHint("搜索地图中文名或英文名");
        if (dress) search.setVisibility(View.GONE);
        content.addView(search, -1, -2);
        list = new ListView(content.getContext());
        int font = game.getResources().getIdentifier("lato_regular", "font", game.getPackageName());
        face = font == 0 ? Typeface.DEFAULT : game.getResources().getFont(font);
        search.setTypeface(face);
        labels = new ArrayAdapter<String>(content.getContext(), android.R.layout.simple_list_item_1) {
            @Override public View getView(int pos, View row, ViewGroup parent) {
                TextView item = (TextView) super.getView(pos, row, parent);
                item.setTypeface(face);
                return item;
            }
        };
        list.setAdapter(labels);
        content.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
        TextView empty = new TextView(content.getContext());
        empty.setTypeface(face);
        empty.setText("没有匹配项，试试其他关键词");
        empty.setPadding(pad, pad, pad, pad);
        content.addView(empty, -1, -2);
        list.setEmptyView(empty);
        dialog = builder.setTitle(dress ? "选择衣柜" : "选择地图").setView(content)
                .setNegativeButton("取消", null).setNeutralButton("返回地图", null).create();
        dialog.setOnCancelListener(d -> finish(null));
        dialog.setOnDismissListener(d -> finish(null));
        dialog.setOnKeyListener((d, key, event) -> {
            if (key != KeyEvent.KEYCODE_BACK || selected == null) return false;
            if (event.getAction() == KeyEvent.ACTION_UP) back();
            return true;
        });
        list.setOnItemClickListener((parent, view, position, id) -> choose(visible.get(position)));
        search.addTextChangedListener(this);
    }

    private void show() {
        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN
                | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        dialog.show();
        dialog.getButton(DialogInterface.BUTTON_NEGATIVE).setTypeface(face);
        dialog.getButton(DialogInterface.BUTTON_NEUTRAL).setTypeface(face);
        int titleId = game.getResources().getIdentifier("alertTitle", "id", "android");
        View title = dialog.findViewById(titleId);
        if (title instanceof TextView) ((TextView) title).setTypeface(face);
        dialog.getButton(DialogInterface.BUTTON_NEUTRAL).setOnClickListener(v -> back());
        if (dress) {
            dialog.getButton(DialogInterface.BUTTON_NEUTRAL).setVisibility(View.GONE);
            for (int slot : SLOTS) visible.add(slot);
            labels.addAll(CLOSETS);
        } else filter("");
    }

    private void choose(int index) {
        if (dress) {
            finish("/dr " + index);
            dialog.dismiss();
            return;
        }
        if (selected != null) {
            finish("/tp " + selected[1] + " " + selected[index]);
            dialog.dismiss();
            return;
        }
        mapQuery = search.getText().toString();
        mapPosition = list.getFirstVisiblePosition();
        selected = maps.get(index);
        dialog.setTitle(selected[0] + " · 选择入口");
        search.setHint("搜索入口名");
        search.setText("");
    }

    private void back() {
        selected = null;
        dialog.setTitle("选择地图");
        search.setHint("搜索地图中文名或英文名");
        search.setText(mapQuery);
        search.setSelection(mapQuery.length());
        list.setSelection(mapPosition);
    }

    private void finish(String command) {
        if (completed) return;
        completed = true;
        if (!game.isFinishing()) game.onKeyboardCompleteNative(command == null ? "" : command, false, command == null);
    }

    private void filter(String text) {
        String query = text.trim().toLowerCase(Locale.ROOT);
        visible.clear();
        labels.setNotifyOnChange(false);
        labels.clear();
        int count = selected == null ? maps.size() : selected.length;
        for (int i = selected == null ? 0 : 2; i < count; ++i) {
            String label = selected == null ? maps.get(i)[0] + "   ·   " + maps.get(i)[1]
                    : i == 2 ? "默认入口   ·   0" : selected[i];
            if (label.toLowerCase(Locale.ROOT).contains(query)) {
                labels.add(label);
                visible.add(i);
            }
        }
        labels.notifyDataSetChanged();
        list.setSelection(0);
        dialog.getButton(DialogInterface.BUTTON_NEUTRAL).setVisibility(selected == null ? android.view.View.GONE : android.view.View.VISIBLE);
    }

    @Override public void afterTextChanged(Editable text) { filter(text.toString()); }
    @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
    @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
}
