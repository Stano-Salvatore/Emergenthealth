package app.emergenthealth;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

/** Inline replies from the notification, and the daily nudges that arrive as chat. */
public class EmergyChatReceiver extends BroadcastReceiver {

    static final String ACTION_REPLY = "app.emergenthealth.CHAT_REPLY";
    private static final String ACTION_NUDGE = "app.emergenthealth.CHAT_NUDGE";
    private static final String PREFS = "emergy_chat_nudges";
    private static final String LIST = "nudges";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (intent == null) return;
        if (ACTION_REPLY.equals(intent.getAction())) {
            Bundle results = RemoteInput.getResultsFromIntent(intent);
            CharSequence typed = results == null ? null : results.getCharSequence(EmergyChat.REPLY_KEY);
            String text = typed == null ? "" : typed.toString().trim();
            if (text.isEmpty()) return;
            // Shown at once, which also clears the spinner Android puts on the reply box.
            EmergyChat.replied(ctx, text, true);
            EmergyReplyJob.enqueue(ctx, text);
            return;
        }
        if (!ACTION_NUDGE.equals(intent.getAction())) return;
        int id = intent.getIntExtra("id", 0);
        JSONArray list = stored(ctx);
        JSONArray kept = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject n = list.optJSONObject(i);
            if (n == null) continue;
            if (n.optInt("id") != id) { kept.put(n); continue; }
            if (EmergyChat.enabled(ctx)) {
                EmergyChat.deliver(ctx, n.optString("message"), n.optString("link", null), false);
            }
            if (n.optBoolean("daily")) {
                try { n.put("at", nextDaily(n.optInt("hour"), n.optInt("minute"))); } catch (Exception ignored) {}
                arm(ctx, n);
                kept.put(n);
            }
        }
        save(ctx, kept);
    }

    private static long nextDaily(int hour, int minute) {
        Calendar c = Calendar.getInstance();
        c.set(Calendar.HOUR_OF_DAY, hour);
        c.set(Calendar.MINUTE, minute);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        // A minute of slack so an alarm that fires a hair early does not repeat.
        if (c.getTimeInMillis() <= System.currentTimeMillis() + 60_000) c.add(Calendar.DAY_OF_YEAR, 1);
        return c.getTimeInMillis();
    }

    private static JSONArray stored(Context ctx) {
        try {
            return new JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(LIST, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static void save(Context ctx, JSONArray list) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(LIST, list.toString()).apply();
    }

    private static PendingIntent nudgeIntent(Context ctx, int id) {
        Intent i = new Intent(ctx, EmergyChatReceiver.class).setAction(ACTION_NUDGE).putExtra("id", id);
        return PendingIntent.getBroadcast(ctx, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void arm(Context ctx, JSONObject n) {
        AlarmManager am = ctx.getSystemService(AlarmManager.class);
        if (am == null) return;
        long at = n.optLong("at");
        PendingIntent pi = nudgeIntent(ctx, n.optInt("id"));
        try {
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        }
    }

    static int scheduleNudges(Context ctx, JSONArray incoming) throws Exception {
        cancelNudges(ctx);
        JSONArray laid = new JSONArray();
        for (int i = 0; incoming != null && i < incoming.length(); i++) {
            JSONObject n = new JSONObject(incoming.getJSONObject(i).toString());
            if (n.optInt("id") == 0 || n.optString("message").isEmpty()) continue;
            if (n.optBoolean("daily")) n.put("at", nextDaily(n.optInt("hour"), n.optInt("minute")));
            if (n.optLong("at") <= System.currentTimeMillis()) continue;
            arm(ctx, n);
            laid.put(n);
        }
        save(ctx, laid);
        return laid.length();
    }

    static int nudgeCount(Context ctx) { return stored(ctx).length(); }

    static void cancelNudges(Context ctx) {
        AlarmManager am = ctx.getSystemService(AlarmManager.class);
        JSONArray list = stored(ctx);
        for (int i = 0; am != null && i < list.length(); i++) {
            JSONObject n = list.optJSONObject(i);
            if (n != null) am.cancel(nudgeIntent(ctx, n.optInt("id")));
        }
        save(ctx, new JSONArray());
    }

    /** After a reboot or an app update, which clear every alarm. */
    static void rearmNudges(Context ctx) {
        if (!EmergyChat.enabled(ctx)) return;
        try { scheduleNudges(ctx, stored(ctx)); } catch (Exception ignored) {}
    }
}
