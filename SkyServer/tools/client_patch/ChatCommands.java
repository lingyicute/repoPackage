package com.tgc.sky.ui;

import com.tgc.sky.GameActivity;
import java.util.HashSet;

/** Java-side '/' chat command router. Native bootloader only executes pre-validated internal actions. */
public final class ChatCommands {
    private static final HashSet<String> MAPS = new HashSet<>();

    static {
        for (String row : TeleportMaps.ROWS) {
            int first = row.indexOf('\t');
            int second = row.indexOf('\t', first + 1);
            if (first >= 0 && second > first + 1) {
                MAPS.add(row.substring(first + 1, second));
            }
        }
    }

    public static void submit(GameActivity game, String text, boolean callback) {
        if (callback || text == null || text.isEmpty()) {
            game.onKeyboardCompleteNative(text, callback, callback);
            return;
        }
        if (text.charAt(0) == '\u0001') {
            close(game);
            return;
        }
        if (text.charAt(0) != '/') {
            game.onKeyboardCompleteNative(text, false, false);
            return;
        }
        if ("/tp".equals(text)) {
            if (!game.isFinishing()) new TeleportPicker(game, false).show();
            return;
        }
        if ("/dr".equals(text)) {
            if (!game.isFinishing()) new TeleportPicker(game, true).show();
            return;
        }
        if ("/health on".equals(text)) {
            NetHealth.setMode(game, NetHealth.MODE_ON);
            close(game);
            return;
        }
        if ("/health off".equals(text)) {
            NetHealth.setMode(game, NetHealth.MODE_OFF);
            close(game);
            return;
        }
        if ("/health auto".equals(text)) {
            NetHealth.setMode(game, NetHealth.MODE_AUTO);
            close(game);
            return;
        }
        if (text.startsWith("/tp ")) {
            String[] parts = text.split(" ", -1);
            if (parts.length == 3 && MAPS.contains(parts[1]) && validEntrance(parts[2])) {
                game.onKeyboardCompleteNative("\u0001tp " + parts[1] + " " + parts[2], false, false);
            } else {
                close(game);
            }
            return;
        }
        if (text.startsWith("/dr ")) {
            String slot = text.substring(4);
            if ("0".equals(slot) || "1".equals(slot) || "2".equals(slot) || "3".equals(slot) || "8".equals(slot)) {
                game.onKeyboardCompleteNative("\u0001dr " + slot, false, false);
            } else {
                close(game);
            }
            return;
        }
        close(game);
    }

    private static boolean validEntrance(String entrance) {
        int n = entrance.length();
        if (n == 0 || n > 64) return false;
        for (int i = 0; i < n; i++) {
            char c = entrance.charAt(i);
            boolean ok = c == '_' || (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
            if (!ok) return false;
        }
        return true;
    }

    private static void close(GameActivity game) {
        if (!game.isFinishing()) game.onKeyboardCompleteNative("", false, true);
    }
}
