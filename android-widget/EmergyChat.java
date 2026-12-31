package app.emergenthealth;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.app.RemoteInput;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Emergy as an Android conversation: one MessagingStyle notification that the
 * system may float as a bubble, fed by pushes and by the daily nudges.
 *
 * Everything here runs without the Capacitor bridge, because most of it
 * happens while the app is closed.
 */
final class EmergyChat {

    static final String CHANNEL_ID = "emergy_chat_v1";
    static final String SHORTCUT_ID = "emergy_chat";
    static final int NOTIFICATION_ID = 920001;
    private static final int BUBBLE_REQUEST = 920015;
    private static final int OPEN_REQUEST = 920016;
    private static final int REPLY_REQUEST = 920017;
    static final String REPLY_KEY = "emergy_reply";
    static final String EXTRA_BUBBLE = "emergy_in_bubble";

    private static final String PREFS = "emergy_chat";
    private static final String ENABLED = "enabled";
    private static final String THREAD = "thread";
    private static final String PENDING = "pending";
    private static final int KEEP = 8;
    private static final long THREAD_TTL_MS = 12 * 60 * 60_000L;
    private static final String GREETING = "I'm here whenever you want to talk.";

    /** True while the compact chat is on screen. */
    static volatile boolean chatVisible = false;
    /** Refreshes the compact chat when something new lands. */
    static volatile Runnable onNewMessage = null;

    private static String cachedBase;

    private EmergyChat() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean bubblesSupported() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;
    }

    /**
     * Samsung overlays its full-colour launcher icon on a separate avatar or
     * large icon. Emergy is the launcher icon too, so give the system no second
     * picture: one notification, one Emergy.
     */
    static boolean singleIcon() {
        return "samsung".equalsIgnoreCase(Build.MANUFACTURER);
    }

    /** Whether Emergy's messages arrive as a conversation. On unless switched off. */
    static boolean enabled(Context ctx) {
        return prefs(ctx).getBoolean(ENABLED, true);
    }

    static void setEnabled(Context ctx, boolean on) {
        prefs(ctx).edit().putBoolean(ENABLED, on).apply();
        if (on) prepare(ctx);
        else EmergyChatReceiver.cancelNudges(ctx);
    }

    /** Channel and shortcut exist before the first message, so Android lists the bubble setting. */
    static void prepare(Context ctx) {
        try {
            createChannel(ctx);
            if (bubblesSupported()) pushShortcut(ctx);
        } catch (Exception ignored) {}
    }

    // ── Where the server is ────────────────────────────────────────────────

    /** The address fixed into this APK. The session cookie goes nowhere else. */
    static synchronized String baseUrl(Context ctx) {
        if (cachedBase != null) return cachedBase;
        try (InputStream in = ctx.getAssets().open("capacitor.config.json")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            JSONObject server = new JSONObject(out.toString("UTF-8")).optJSONObject("server");
            String url = server == null ? "" : server.optString("url", "");
            cachedBase = url.replaceAll("/+$", "");
        } catch (Exception e) {
            return "";
        }
        return cachedBase;
    }

    static boolean safePath(String path) {
        return path != null && path.length() > 1 && path.charAt(0) == '/' && path.charAt(1) != '/'
            && path.indexOf('\\') < 0;
    }

    static Intent appIntent(Context ctx, String dest) {
        Intent open = new Intent(ctx, MainActivity.class);
        open.setAction(Intent.ACTION_MAIN);
        open.addCategory(Intent.CATEGORY_LAUNCHER);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("eh_dest", safePath(dest) ? dest : "/dashboard/chat");
        return open;
    }

    // ── The thread shown in the notification ───────────────────────────────

    private static JSONArray thread(Context ctx) {
        try {
            JSONArray all = new JSONArray(prefs(ctx).getString(THREAD, "[]"));
            JSONArray kept = new JSONArray();
            long cutoff = System.currentTimeMillis() - THREAD_TTL_MS;
            for (int i = 0; i < all.length(); i++) {
                JSONObject m = all.getJSONObject(i);
                if (m.optLong("at") >= cutoff) kept.put(m);
            }
            return kept;
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static synchronized void append(Context ctx, String text, boolean mine) {
        try {
            JSONArray all = thread(ctx);
            all.put(new JSONObject().put("t", text).put("me", mine).put("at", System.currentTimeMillis()));
            JSONArray kept = new JSONArray();
            for (int i = Math.max(0, all.length() - KEEP); i < all.length(); i++) kept.put(all.get(i));
            prefs(ctx).edit().putString(THREAD, kept.toString()).apply();
        } catch (Exception ignored) {}
    }

    private static boolean isActive(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return false;
        try {
            for (android.service.notification.StatusBarNotification sbn : nm.getActiveNotifications()) {
                if (sbn.getId() == NOTIFICATION_ID) return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    /** What Emergy just said, kept until the chat has put it in today's thread. */
    static void remember(Context ctx, String text, String link, boolean saved) {
        try {
            JSONObject p = new JSONObject().put("message", text).put("saved", saved)
                .put("at", System.currentTimeMillis());
            if (safePath(link)) p.put("link", link);
            prefs(ctx).edit().putString(PENDING, p.toString()).apply();
        } catch (Exception ignored) {}
    }

    static String takePending(Context ctx) {
        String raw = prefs(ctx).getString(PENDING, null);
        if (raw == null) return "";
        prefs(ctx).edit().remove(PENDING).apply();
        try {
            if (System.currentTimeMillis() - new JSONObject(raw).optLong("at") > THREAD_TTL_MS) return "";
        } catch (Exception e) {
            return "";
        }
        return raw;
    }

    // ── Entry points ───────────────────────────────────────────────────────

    /** A proactive message. Returns false when nothing could be shown. */
    static boolean deliver(Context ctx, String text, String link, boolean saved) {
        if (text == null || text.trim().isEmpty()) return false;
        text = text.trim();
        remember(ctx, text, link, saved);
        if (!chatVisible) EmergyHeadService.noteIncoming();
        if (chatVisible) {
            Runnable refresh = onNewMessage;
            if (refresh != null) refresh.run();
            return true;
        }
        if (!isActive(ctx)) prefs(ctx).edit().remove(THREAD).apply();
        append(ctx, text, false);
        try {
            post(ctx, false, false);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** The user asked for the bubble: open it straight away. */
    static void openNow(Context ctx) {
        if (!isActive(ctx)) prefs(ctx).edit().remove(THREAD).apply();
        if (thread(ctx).length() == 0) append(ctx, GREETING, false);
        post(ctx, true, true);
    }

    static void replied(Context ctx, String text, boolean mine) {
        append(ctx, text, mine);
        if (mine || isActive(ctx)) {
            try { post(ctx, false, true); } catch (Exception ignored) {}
        }
        if (!mine) {
            Runnable refresh = onNewMessage;
            if (refresh != null) refresh.run();
        }
    }

    static void hide(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(NOTIFICATION_ID);
        prefs(ctx).edit().remove(THREAD).apply();
    }

    /** Whether Android will float this conversation without asking again. */
    static boolean willBubble(Context ctx) {
        if (!bubblesSupported()) return false;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || !nm.areNotificationsEnabled()) return false;
        try {
            if (!nm.areBubblesAllowed()) return false;
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
            int pref = nm.getBubblePreference();
            if (pref == NotificationManager.BUBBLE_PREFERENCE_ALL) return true;
            if (pref == NotificationManager.BUBBLE_PREFERENCE_SELECTED) {
                NotificationChannel c = nm.getNotificationChannel(CHANNEL_ID, SHORTCUT_ID);
                return c != null && c.canBubble();
            }
        } catch (Exception ignored) {}
        return false;
    }

    // ── Building the notification ──────────────────────────────────────────

    private static void createChannel(Context ctx) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "Chats with Emergy", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("Messages from Emergy that you can answer");
        nm.createNotificationChannel(channel);
        try {
            nm.deleteNotificationChannel("emergy_bubble");
            nm.deleteNotificationChannel("emergy_bubble_v2");
        } catch (Exception ignored) {}
    }

    /** The launcher's adaptive layers, flattened so the system can mask them. */
    private static Icon avatar(Context ctx) {
        try {
            int size = 216;
            Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bmp);
            for (int res : new int[]{ R.mipmap.ic_launcher_bg, R.mipmap.ic_launcher_fg }) {
                Drawable d = ctx.getDrawable(res);
                if (d == null) continue;
                d.setBounds(0, 0, size, size);
                d.draw(canvas);
            }
            return Icon.createWithAdaptiveBitmap(bmp);
        } catch (Exception e) {
            return Icon.createWithResource(ctx, R.mipmap.ic_launcher_round);
        }
    }

    @androidx.annotation.RequiresApi(28)
    private static Person emergy(Icon icon) {
        return new Person.Builder().setName("Emergy").setKey(SHORTCUT_ID)
            .setIcon(icon).setBot(true).setImportant(true).build();
    }

    @androidx.annotation.RequiresApi(30)
    private static void pushShortcut(Context ctx) {
        ShortcutManager sm = ctx.getSystemService(ShortcutManager.class);
        if (sm == null) return;
        Icon icon = avatar(ctx);
        Intent open = appIntent(ctx, "/dashboard/chat");
        open.setAction(Intent.ACTION_VIEW);
        sm.pushDynamicShortcut(new ShortcutInfo.Builder(ctx, SHORTCUT_ID)
            .setLongLived(true)
            .setShortLabel("Emergy")
            .setLongLabel("Emergy")
            .setIcon(icon)
            .setIntent(open)
            // Not marked as a bot here: Android 14 keeps shortcuts whose only
            // person is a bot out of conversations, and so out of bubbles.
            .setPerson(new Person.Builder().setName("Emergy").setKey(SHORTCUT_ID).setIcon(icon).build())
            .setCategories(java.util.Collections.singleton("android.shortcut.conversation"))
            .build());
    }

    @android.annotation.SuppressLint("NewApi")
    private static synchronized void post(Context ctx, boolean expand, boolean quiet) {
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) throw new IllegalStateException("Notifications are unavailable");
        if (!nm.areNotificationsEnabled()) throw new SecurityException("Notifications are off");
        createChannel(ctx);

        JSONArray all = thread(ctx);
        String last = all.length() == 0 ? GREETING : all.optJSONObject(all.length() - 1).optString("t");

        PendingIntent open = PendingIntent.getActivity(ctx, OPEN_REQUEST, appIntent(ctx, "/dashboard/chat"),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent replyIntent = new Intent(ctx, EmergyChatReceiver.class).setAction(EmergyChatReceiver.ACTION_REPLY);
        int mutable = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
        PendingIntent reply = PendingIntent.getBroadcast(ctx, REPLY_REQUEST, replyIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | mutable);
        Notification.Action.Builder action = new Notification.Action.Builder(
            Icon.createWithResource(ctx, R.drawable.ic_stat_emergy), "Reply", reply)
            .addRemoteInput(new RemoteInput.Builder(REPLY_KEY).setLabel("Message Emergy").build())
            .setAllowGeneratedReplies(false);
        if (Build.VERSION.SDK_INT >= 28) action.setSemanticAction(Notification.Action.SEMANTIC_ACTION_REPLY);

        Notification.Builder b = new Notification.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_emergy)
            .setColor(0xFFBE6D3D)
            .setContentTitle("Emergy")
            .setContentText(last)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(open)
            .setOnlyAlertOnce(quiet)
            .addAction(action.build());

        Icon icon = singleIcon() ? null : avatar(ctx);
        if (singleIcon()) {
            // MessagingStyle still draws a sender avatar (or generates one),
            // even without setLargeIcon. Samsung does not support system
            // bubbles; Emergy's floating head is a separate overlay service.
            StringBuilder history = new StringBuilder();
            for (int i = 0; i < all.length(); i++) {
                JSONObject m = all.optJSONObject(i);
                if (history.length() > 0) history.append("\n\n");
                if (all.length() > 1) history.append(m.optBoolean("me") ? "You: " : "Emergy: ");
                history.append(m.optString("t"));
            }
            b.setStyle(new Notification.BigTextStyle()
                .bigText(history.length() == 0 ? last : history.toString()))
                .setAutoCancel(true);
        } else if (Build.VERSION.SDK_INT >= 28) {
            Person me = new Person.Builder().setName("You").setKey("me").build();
            Person him = emergy(icon);
            Notification.MessagingStyle style = new Notification.MessagingStyle(me);
            for (int i = 0; i < all.length(); i++) {
                JSONObject m = all.optJSONObject(i);
                style.addMessage(m.optString("t"), m.optLong("at"), m.optBoolean("me") ? null : him);
            }
            b.setStyle(style).addPerson(him);
        } else {
            Notification.MessagingStyle style = new Notification.MessagingStyle("You");
            for (int i = 0; i < all.length(); i++) {
                JSONObject m = all.optJSONObject(i);
                style.addMessage(m.optString("t"), m.optLong("at"), m.optBoolean("me") ? null : "Emergy");
            }
            b.setStyle(style).setLargeIcon(icon);
        }

        // While the floating chat head is on, it is the only Emergy on screen.
        // A conversation notification carrying bubble metadata is floated by
        // the system as its own bubble, and the system stamps that bubble with
        // the app icon — a second, smaller Emergy in the corner of the first.
        // So with the head on, the message stays an ordinary notification.
        // Samsung: no conversation shortcut either, since it carries an avatar.
        if (!singleIcon() && bubblesSupported() && !EmergyBubblePlugin.keepHead(ctx)) {
            pushShortcut(ctx);
            Intent target = new Intent(ctx, BubbleActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .putExtra(EXTRA_BUBBLE, true);
            PendingIntent bubble = PendingIntent.getActivity(ctx, BUBBLE_REQUEST, target,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
            b.setShortcutId(SHORTCUT_ID);
            b.setBubbleMetadata(new Notification.BubbleMetadata.Builder(bubble, icon)
                .setDesiredHeight(600)
                .setAutoExpandBubble(expand)
                .setSuppressNotification(expand)
                .build());
        } else {
            b.setAutoCancel(true);
        }
        nm.notify(NOTIFICATION_ID, b.build());
    }

    // ── Talking to the server for an inline reply ──────────────────────────

    static final class SignedOut extends Exception {}

    private static HttpURLConnection connect(Context ctx, String path, JSONObject body, int readMs) throws Exception {
        String base = baseUrl(ctx);
        if (base.isEmpty()) throw new Exception("no server");
        String cookie = CookieManager.getInstance().getCookie(base);
        if (cookie == null || cookie.isEmpty()) throw new SignedOut();
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(10_000);
        c.setReadTimeout(readMs);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("Cookie", cookie);
        try (OutputStream out = c.getOutputStream()) {
            out.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }
        int code = c.getResponseCode();
        if (code == 401) { c.disconnect(); throw new SignedOut(); }
        if (code == 429) { c.disconnect(); throw new IllegalStateException("busy"); }
        if (code < 200 || code >= 300) { c.disconnect(); throw new Exception("status " + code); }
        return c;
    }

    /** Sends one reply through the normal chat API and returns Emergy's answer. */
    static String send(Context ctx, String text) throws Exception {
        String pending = takePending(ctx);
        JSONObject ask = pending.isEmpty() ? new JSONObject() : new JSONObject(pending);
        HttpURLConnection c = connect(ctx, "/api/emergy/bubble", ask, 20_000);
        StringBuilder raw = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) raw.append(line);
        } finally { c.disconnect(); }
        JSONObject state = new JSONObject(raw.toString());

        JSONArray history = new JSONArray();
        JSONArray rows = state.optJSONArray("messages");
        for (int i = 0; rows != null && i < rows.length(); i++) {
            JSONObject m = rows.getJSONObject(i);
            history.put(new JSONObject().put("role", m.optString("role")).put("content", m.optString("content")));
        }
        JSONObject body = new JSONObject().put("message", text).put("history", history);
        if (!state.isNull("conversationId")) body.put("conversationId", state.getString("conversationId"));

        c = connect(ctx, "/api/chat", body, 120_000);
        StringBuilder answer = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) {
                if (!line.startsWith("data: ")) continue;
                String data = line.substring(6);
                if (data.equals("[DONE]")) break;
                try {
                    JSONObject e = new JSONObject(data);
                    if ("text".equals(e.optString("type"))) answer.append(e.optString("text"));
                } catch (Exception ignored) {}
            }
        } finally { c.disconnect(); }
        return plain(answer.toString());
    }

    /** Markdown reads badly in a notification. */
    static String plain(String s) {
        String out = s.replaceAll("\\[chart:[^\\]]*\\]", "").replaceAll("\\[([^\\]]+)\\]\\([^)]*\\)", "$1")
            .replaceAll("\\*\\*|__|\\x60", "")
            .replaceAll("(?m)^#{1,6}\\s*", "")
            .replaceAll("(^|\\s)_([^_\\n]+)_(?=\\s|$|[.,])", "$1$2")
            .replaceAll("\\n{3,}", "\n\n").trim();
        return out.length() > 700 ? out.substring(0, 700).trim() + "…" : out;
    }
}
