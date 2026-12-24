package app.lyi.floattext;

import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.display.DisplayManager;
import android.util.DisplayMetrics;
import android.view.Display;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** Persistence (SharedPreferences + JSON) and screen-class helpers. */
final class Store {
    private Store() {}

    /** orient: 0 both, 1 portrait, 2 landscape. screen: 0 any, 1 small, 2 large. */
    static final class Item {
        final String id;
        String text = "";
        int size = 22, color = 0xFFFFFFFF, alpha = 100, orient, screen;
        boolean bold;
        /** Position fractions (x, y) for 4 slots: slot = (large ? 2 : 0) + (landscape ? 1 : 0). -1 = unset. */
        float[] pos = {-1, -1, -1, -1, -1, -1, -1, -1};

        Item() {
            this(null);
        }

        private Item(String id) {
            this.id = id == null || id.isEmpty() ? UUID.randomUUID().toString() : id;
        }

        boolean fits(boolean land, boolean large) {
            return (orient == 0 || (orient == 2) == land) && (screen == 0 || (screen == 2) == large);
        }

        float[] posFor(int slot, int index) {
            for (int s : new int[]{slot, slot ^ 2, slot ^ 1, slot ^ 3}) {
                if (pos[s * 2] >= 0) return new float[]{pos[s * 2], pos[s * 2 + 1]};
            }
            return new float[]{0.08f, 0.12f + 0.07f * index};
        }

        JSONObject json() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id).put("text", text).put("size", size).put("color", color)
                        .put("alpha", alpha).put("orient", orient).put("screen", screen).put("bold", bold);
                JSONArray a = new JSONArray();
                for (float f : pos) a.put((double) f);
                o.put("pos", a);
            } catch (Exception ignored) {
            }
            return o;
        }

        static Item of(JSONObject o) {
            Item it = new Item(o.isNull("id") ? null : o.optString("id", null));
            it.text = o.optString("text", "");
            it.size = Math.max(8, Math.min(72, o.optInt("size", 22)));
            it.color = o.optInt("color", 0xFFFFFFFF);
            it.alpha = Math.max(20, Math.min(100, o.optInt("alpha", 100)));
            it.orient = Math.max(0, Math.min(2, o.optInt("orient", 0)));
            it.screen = Math.max(0, Math.min(2, o.optInt("screen", 0)));
            it.bold = o.optBoolean("bold", false);
            JSONArray a = o.optJSONArray("pos");
            if (a != null) {
                for (int i = 0; i + 1 < Math.min(it.pos.length, a.length()); i += 2) {
                    double x = a.optDouble(i, -1), y = a.optDouble(i + 1, -1);
                    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) {
                        it.pos[i] = (float) x;
                        it.pos[i + 1] = (float) y;
                    }
                }
            }
            return it;
        }

        Item copy() {
            return of(json());
        }
    }

    static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences("floattext", Context.MODE_PRIVATE);
    }

    static List<Item> items(Context c) {
        List<Item> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(sp(c).getString("items", "[]"));
            Set<String> ids = new HashSet<>();
            boolean repaired = false;
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o == null) continue;
                Item it = Item.of(o);
                if (!ids.add(it.id)) {
                    o.remove("id");
                    it = Item.of(o);
                    ids.add(it.id);
                }
                if (!it.id.equals(o.opt("id"))) {
                    o.put("id", it.id);
                    repaired = true;
                }
                l.add(it);
            }
            // The activity and service read independently. Keep their IDs in sync.
            if (repaired) sp(c).edit().putString("items", a.toString()).apply();
        } catch (Exception ignored) {
        }
        return l;
    }

    static void save(Context c, List<Item> l) {
        JSONArray a = new JSONArray();
        for (Item it : l) a.put(it.json());
        sp(c).edit().putString("items", a.toString()).apply();
    }

    static void upsert(Context c, Item n) {
        List<Item> l = items(c);
        boolean found = false;
        for (int i = 0; i < l.size(); i++) {
            if (l.get(i).id.equals(n.id)) {
                // The edit dialog works on a snapshot; keep positions dragged in the meantime.
                n.pos = l.get(i).pos;
                l.set(i, n);
                found = true;
            }
        }
        if (!found) l.add(n);
        save(c, l);
    }

    static void remove(Context c, String id) {
        List<Item> l = items(c);
        for (int i = l.size() - 1; i >= 0; i--) if (l.get(i).id.equals(id)) l.remove(i);
        save(c, l);
    }

    static void savePos(Context c, String id, int slot, float x, float y) {
        List<Item> l = items(c);
        for (Item it : l) {
            if (it.id.equals(id)) {
                it.pos[slot * 2] = x;
                it.pos[slot * 2 + 1] = y;
            }
        }
        save(c, l);
    }

    static boolean edit(Context c) {
        return sp(c).getBoolean("edit", false);
    }

    static void setEdit(Context c, boolean v) {
        sp(c).edit().putBoolean("edit", v).apply();
    }

    static boolean wlOn(Context c) {
        return sp(c).getBoolean("wlOn", false);
    }

    static void setWlOn(Context c, boolean v) {
        sp(c).edit().putBoolean("wlOn", v).apply();
    }

    static Set<String> wl(Context c) {
        return new HashSet<>(sp(c).getStringSet("wl", new HashSet<>()));
    }

    static void setWl(Context c, Set<String> s) {
        sp(c).edit().putStringSet("wl", new HashSet<>(s)).apply();
    }

    // ---- settings file (import / export) ----

    /** Texts and whitelist. Edit / Locked is a momentary state and stays on the device. */
    static final class Config {
        private final List<Item> items = new ArrayList<>();
        private final Set<String> wl = new HashSet<>();
        private boolean wlOn;
    }

    static String exportConfig(Context c) throws JSONException {
        JSONArray items = new JSONArray();
        for (Item it : items(c)) items.put(it.json());
        return new JSONObject().put("app", "floattext").put("version", 1).put("items", items)
                .put("wlOn", wlOn(c)).put("wl", new JSONArray(wl(c))).toString(2);
    }

    /** Reads the whole file before anything is applied: a bad file changes nothing. */
    static Config parseConfig(String json) throws JSONException {
        JSONObject o = new JSONObject(json);
        if (!"floattext".equals(o.opt("app")) || !Integer.valueOf(1).equals(o.opt("version"))) {
            throw new JSONException("Not a FloatText settings file");
        }
        Config cfg = new Config();
        JSONArray items = o.getJSONArray("items");
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            if (!(item.opt("text") instanceof String)) throw new JSONException("Invalid text");
            cfg.items.add(Item.of(item));
        }
        JSONArray wl = o.getJSONArray("wl");
        for (int i = 0; i < wl.length(); i++) {
            if (!(wl.get(i) instanceof String)) throw new JSONException("Invalid package");
            cfg.wl.add((String) wl.get(i));
        }
        cfg.wlOn = o.getBoolean("wlOn");
        return cfg;
    }

    /** Replaces texts and whitelist in one edit, so the service never sees half of a file. */
    static void applyConfig(Context c, Config cfg) {
        JSONArray a = new JSONArray();
        for (Item it : cfg.items) a.put(it.json());
        sp(c).edit().putString("items", a.toString()).putBoolean("wlOn", cfg.wlOn)
                .putStringSet("wl", cfg.wl).apply();
    }

    // ---- screen class (orientation x small/large) ----

    @SuppressWarnings("deprecation")
    static DisplayMetrics real(Context c) {
        DisplayMetrics m = new DisplayMetrics();
        DisplayManager dm = (DisplayManager) c.getSystemService(Context.DISPLAY_SERVICE);
        Display d = dm != null ? dm.getDisplay(Display.DEFAULT_DISPLAY) : null;
        if (d != null) d.getRealMetrics(m);
        else m.setTo(c.getResources().getDisplayMetrics());
        return m;
    }

    static boolean land(DisplayMetrics m) {
        return m.widthPixels > m.heightPixels;
    }

    /** Shortest side >= 600dp: tablet or unfolded foldable inner screen. */
    static boolean large(DisplayMetrics m) {
        return Math.min(m.widthPixels, m.heightPixels) / m.density >= 600f;
    }

    static int slot(DisplayMetrics m) {
        return (large(m) ? 2 : 0) + (land(m) ? 1 : 0);
    }
}
