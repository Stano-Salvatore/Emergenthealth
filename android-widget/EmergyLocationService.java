package app.emergenthealth;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Background location that does not need the app to be alive.
 *
 * The first version of "Emergy follows along" used a Capacitor plugin whose
 * service handed every fix to the WebView, and the WebView uploaded it. That
 * works exactly as long as the app's process lives — and the process dies
 * when the app is swiped out of recents, when memory runs short, when the
 * phone restarts, and on Samsung whenever the "sleeping apps" logic decides.
 * Every one of those looked the same from the outside: the switch said
 * "following along" and the points simply stopped.
 *
 * This service owns the whole loop natively. It asks the fused provider for
 * fixes, applies the same thinning the web version did (one point per five
 * minutes while still, immediately after moving 200 m), keeps the queue on
 * disk, and POSTs it to the server with the home-screen widgets' key — the
 * same credentials the widgets already hold in the app's private storage.
 * No WebView, no session cookie, nothing that goes away with the app.
 *
 * It is sticky while the user has asked for it, restarts itself after the
 * app is swiped away, and the boot receiver starts it after a restart. The
 * notification it shows the whole time carries a Stop button; that, and the
 * switch in Settings, are the two ways to end it, and both clear the wish so
 * it never comes back uninvited.
 */
public class EmergyLocationService extends Service {

    public static final String ACTION_STOP = "app.emergenthealth.LOCATION_STOP";
    /** Try the upload queue again, from outside, without a new fix (see flushPending). */
    public static final String ACTION_FLUSH = "app.emergenthealth.LOCATION_FLUSH";

    static final String PREFS = "emergy_location";
    private static final String KEEP_KEY = "keep";
    private static final String QUEUE_KEY = "queue";
    private static final String LAST_AT = "last_at";
    private static final String LAST_LAT = "last_lat";
    private static final String LAST_LNG = "last_lng";
    private static final String LAST_UPLOAD_AT = "last_upload_at";
    /**
     * Three faults, kept apart on purpose.
     *
     * They answer different questions — why it stopped, why it will not come
     * back, why what it collected is not arriving — and collapsing them into
     * one field would mean the newest overwrote the most useful. A service
     * that died at 3am and a watchdog that has been refused every quarter of
     * an hour since are both worth knowing, and neither replaces the other.
     */
    private static final String FAULT_KEY = "fault";
    private static final String FAULT_AT = "fault_at";
    private static final String RESTART_FAULT_KEY = "restart_fault";
    private static final String RESTART_FAULT_AT = "restart_fault_at";
    private static final String UPLOAD_FAULT_KEY = "upload_fault";
    private static final String UPLOAD_FAULT_AT = "upload_fault_at";

    // A new id: Android never lets an app lower a channel it already created.
    private static final String CHANNEL_ID = "emergy_location_quiet";
    private static final String OLD_CHANNEL_ID = "emergy_location";
    private static final String QUIET_TEXT = "In the background";
    private static final String RELINK_TEXT = "Open the app once to keep saving";
    private static final int NOTIFICATION_ID = 920004;
    private static final String ACTION_REFRESH = "app.emergenthealth.LOCATION_REFRESH";
    private static final int RESTART_REQUEST = 920005;

    /** How often the provider is asked; it may deliver less often on its own. */
    private static final long INTERVAL_MS = 60_000;
    /** At most one stored point every five minutes while standing still. */
    private static final long MIN_UPLOAD_GAP_MS = 5 * 60_000;
    /** Moving this far stores a point at once, so a journey is a line. */
    private static final float MOVED_FAR_M = 200f;
    /** Points wait this long for company before going up together. */
    private static final long FLUSH_DELAY_MS = 20_000;
    /**
     * At most one upload this often; between them points wait on the phone.
     *
     * The database sleeps after five quiet minutes and is billed for every
     * minute it is awake. A point every five minutes, around the clock, meant
     * it never slept, and the free plan's compute ran out on the 21st of the
     * month with every screen of the app down until the 1st. Half-hourly
     * batches let it sleep between them, and a place still shows up within
     * the half hour, which is soon enough for anything built on visits.
     */
    static final long UPLOAD_EVERY_MS = 30 * 60_000;
    /** Roughly a day of stationary tracking; beyond this the oldest go. */
    private static final int MAX_QUEUED = 200;

    private static volatile boolean running = false;
    public static boolean isRunning() { return running; }

    private FusedLocationProviderClient client;
    private LocationCallback callback;
    /**
     * Screen and charge moments, which no manifest can carry (see
     * EmergyPhoneEventReceiver). This service is the best host for it: it is
     * the longest-lived of the three and the one most likely to be on.
     */
    private EmergyPhoneEventReceiver phoneEvents;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable flushNow = new Runnable() { @Override public void run() { flush(); } };
    private volatile boolean uploading = false;

    // ------------------------------------------------------------ the wish

    static boolean keep(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEEP_KEY, false);
    }

    static void setKeep(Context ctx, boolean keep) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEEP_KEY, keep).apply();
    }

    /**
     * What went wrong, kept where something can read it back.
     *
     * Every failure in here used to be swallowed: a foreground start the
     * system refused, a location client that would not open, a death nobody
     * asked for. The service knew all three and told no one, so the app could
     * only ever say "should be tracking but isn't" — the symptom, never the
     * cause, and never anything to act on. A line of text costs nothing and
     * is the difference between a fix and another guess.
     */
    static void noteFault(Context ctx, String what) { note(ctx, FAULT_KEY, FAULT_AT, what); }
    static void clearFault(Context ctx) { clear(ctx, FAULT_KEY, FAULT_AT); }

    /** Why an automatic restart was refused — the watchdog, or the boot receiver. */
    static void noteRestartFault(Context ctx, String what) { note(ctx, RESTART_FAULT_KEY, RESTART_FAULT_AT, what); }
    static void clearRestartFault(Context ctx) { clear(ctx, RESTART_FAULT_KEY, RESTART_FAULT_AT); }
    static String lastRestartFault(Context ctx) { return read(ctx, RESTART_FAULT_KEY); }
    static long lastRestartFaultAt(Context ctx) { return readAt(ctx, RESTART_FAULT_AT); }

    /**
     * Why collected points are not arriving.
     *
     * Separate from the others because it is the opposite situation: the
     * service is alive and doing its job, and the fixes still are not
     * reaching the server. Until now that was reported only in the
     * notification, so from inside the app "no data for three days" looked
     * identical whether nothing was collected or nothing could be sent.
     */
    static void noteUploadFault(Context ctx, String what) { note(ctx, UPLOAD_FAULT_KEY, UPLOAD_FAULT_AT, what); }
    static void clearUploadFault(Context ctx) { clear(ctx, UPLOAD_FAULT_KEY, UPLOAD_FAULT_AT); }
    static String lastUploadFault(Context ctx) { return read(ctx, UPLOAD_FAULT_KEY); }
    static long lastUploadFaultAt(Context ctx) { return readAt(ctx, UPLOAD_FAULT_AT); }

    /** How many points are waiting to go up. Readable without the service running. */
    static int queuedCount(Context ctx) {
        try {
            return new JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(QUEUE_KEY, "[]")).length();
        } catch (Exception e) {
            return 0;
        }
    }

    private static void note(Context ctx, String key, String atKey, String what) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(key, what).putLong(atKey, System.currentTimeMillis()).apply();
    }

    private static void clear(Context ctx, String key, String atKey) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(key).remove(atKey).apply();
    }

    private static String read(Context ctx, String key) {
        String v = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(key, "");
        return v == null ? "" : v;
    }

    private static long readAt(Context ctx, String atKey) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(atKey, 0L);
    }

    static String lastFault(Context ctx) {
        // getString is nullable whatever default it is handed, and onDestroy
        // calls isEmpty() on the result while the service is already dying —
        // the worst possible place for a null.
        String v = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(FAULT_KEY, "");
        return v == null ? "" : v;
    }

    static long lastFaultAt(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(FAULT_AT, 0L);
    }

    static boolean hasFineLocation(Context ctx) {
        return ctx.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ctx.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** "Allow all the time" — what a restart from the background needs on Android 10+. */
    static boolean hasBackgroundLocation(Context ctx) {
        if (Build.VERSION.SDK_INT < 29) return true;
        return ctx.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** Start if asked for, allowed, and not already up. Safe to call from anywhere. */
    static void ensureRunning(Context ctx) {
        if (!keep(ctx) || !hasFineLocation(ctx) || running) return;
        try {
            ctx.startForegroundService(new Intent(ctx, EmergyLocationService.class));
            clearRestartFault(ctx);
        } catch (Exception e) {
            // A background start the system refused. The next time the app is
            // opened it starts from the foreground, which is always allowed —
            // and that fallback is the whole reason this was left silent.
            //
            // But silence hid how often it happens. Android 12 forbids
            // starting a foreground service from the background in most
            // states, and this is the watchdog's only move, so it may be
            // refused every quarter of an hour without a word — which would
            // make the fifteen-minute watchdog decorative for location and
            // opening the app the only recovery there has ever been. Whether
            // that is true is worth knowing rather than assuming.
            noteRestartFault(ctx, "an automatic restart was refused: " + describe(e));
        }
    }

    /**
     * Retry the upload queue on someone else's clock.
     *
     * Every path to flush() ran off a new fix: onFix() arms the timer after
     * queueing a point, and a failed upload kept the batch to "try after the
     * next fix". So an upload that failed while the phone then sat still — put
     * down for the night, out of signal, wifi that comes back at 3am — waited
     * for movement to be retried, and the queue is capped at MAX_QUEUED with
     * the oldest dropped. Points could be lost to a network hiccup and a quiet
     * evening, which is the combination a location log is most likely to meet.
     *
     * The heartbeat is the fix because it is an alarm rather than a Handler:
     * setAndAllowWhileIdle survives Doze, which is precisely when this
     * happens, and a postDelayed on the main looper does not.
     *
     * Not started from here when it is down — ensureRunning() covers that, and
     * onStartCommand flushes two seconds after any start.
     */
    static void flushPending(Context ctx) {
        if (!running) return;
        // Nothing waiting: do not wake the radio to say so.
        if (queuedCount(ctx) == 0) return;
        // The heartbeat is every fifteen minutes; uploading on each would undo
        // the half-hourly batching. A failed upload leaves the clock where it
        // was, so a retry is still due on the next tick.
        if (!uploadDue(ctx)) return;
        try {
            ctx.startService(new Intent(ctx, EmergyLocationService.class).setAction(ACTION_FLUSH));
        } catch (Exception ignored) {
            // A background start the system refused. The next fix still flushes,
            // which is exactly where this was before — no worse for trying.
        }
    }

    /** No stored fix for this long while tracking is wanted means the listener died. */
    private static final long STALE_FIX_MS = 30 * 60_000L;

    static long lastFixAt(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(LAST_AT, 0L);
    }

    /**
     * The service can stay "running" after the location listener stops delivering.
     * The watchdog calls this: if tracking is wanted and the last stored fix is
     * older than half an hour, stop and start again so updates are requested anew.
     */
    static void restartIfStale(Context ctx) {
        if (!keep(ctx) || !hasFineLocation(ctx)) return;
        if (!running) { ensureRunning(ctx); return; }
        long last = lastFixAt(ctx);
        if (last == 0L || System.currentTimeMillis() - last < STALE_FIX_MS) return;
        try {
            ctx.startService(new Intent(ctx, EmergyLocationService.class).setAction(ACTION_REFRESH));
        } catch (Exception e) {
            noteRestartFault(ctx, "a stale-tracking refresh was refused: " + describe(e));
        }
    }

    private void refreshUpdates() {
        if (client == null || callback == null) return;
        try { client.removeLocationUpdates(callback); } catch (Exception ignored) {}
        LocationRequest request = new LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, INTERVAL_MS)
            .setMinUpdateIntervalMillis(30_000)
            .setMinUpdateDistanceMeters(0f)
            .build();
        try {
            client.requestLocationUpdates(request, callback, Looper.getMainLooper());
        } catch (SecurityException e) {
            noteFault(this, "the location provider refused to open: " + describe(e));
        }
    }

    // ---------------------------------------------------------- lifecycle

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        // Unprotected until now, and the quietest way this service could die:
        // Android refuses a foreground start it considers out of turn, and
        // from 14 it also rejects one whose type it will not grant. Either
        // throws here, before `running` is ever set, so the service vanished
        // without reaching a single line that could say so.
        try {
            startForegroundNotice();
        } catch (Exception e) {
            noteFault(this, "Android refused the foreground start: " + describe(e));
            stopSelf();
            return;
        }
        running = true;
        phoneEvents = EmergyPhoneEventReceiver.register(this);

        client = LocationServices.getFusedLocationProviderClient(this);
        LocationRequest request = new LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, INTERVAL_MS)
            .setMinUpdateIntervalMillis(30_000)
            // No distance filter, on purpose: a visit is only counted when
            // points keep arriving INSIDE the place, and sitting still moves
            // you zero metres. The thinning happens in onFix, on time.
            .setMinUpdateDistanceMeters(0f)
            .build();
        callback = new LocationCallback() {
            @Override
            public void onLocationResult(LocationResult result) {
                Location last = result.getLastLocation();
                if (last != null) onFix(last);
            }
        };
        try {
            client.requestLocationUpdates(request, callback, Looper.getMainLooper());
            // Up and listening. Anything held from an earlier attempt is
            // history now, and leaving it would make the card describe a
            // failure that has since been recovered from.
            clearFault(this);
        } catch (SecurityException e) {
            // Permission gone since the wish was stored. Nothing to track
            // with — but the wish STAYS. Clearing it here disabled tracking
            // permanently for a condition that is often temporary: the
            // watchdog stops re-arming, ensureRunning returns early for good,
            // and re-granting the permission brings nothing back. ensureRunning
            // already refuses to start without the permission, so the wish
            // costs nothing while it is missing and is what revives this the
            // moment it returns.
            noteFault(this, "the location provider refused to open: " + describe(e));
            stopSelf();
        }
    }

    /** An exception in one short line: message where there is one, class where there isn't. */
    private static String describe(Throwable e) {
        String msg = e.getMessage();
        return msg == null || msg.isEmpty() ? e.getClass().getSimpleName() : msg;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            setKeep(this, false);
            HeadAlarmReceiver.cancelWatchdogIfIdle(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && ACTION_REFRESH.equals(intent.getAction())) {
            refreshUpdates();
            return keep(this) ? START_STICKY : START_NOT_STICKY;
        }
        if (intent != null && ACTION_FLUSH.equals(intent.getAction())) {
            // Already running, already foreground, already armed: the only
            // thing being asked for is the upload.
            main.removeCallbacks(flushNow);
            main.post(flushNow);
            return keep(this) ? START_STICKY : START_NOT_STICKY;
        }
        // Arm the next heartbeat every time the service starts. That covers the
        // first start, a sticky restart, and a restart the heartbeat itself
        // caused — so the chain re-arms from wherever it was picked up.
        if (keep(this)) HeadAlarmReceiver.scheduleWatchdog(this);
        // Anything left over from before the process last died goes up first.
        main.removeCallbacks(flushNow);
        main.postDelayed(flushNow, 2_000);
        return keep(this) ? START_STICKY : START_NOT_STICKY;
    }

    /**
     * The app was swiped out of recents. On many phones that takes this
     * service with it, sticky or not; an alarm a moment later starts it again
     * from outside the dying process.
     */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (keep(this)) {
            Intent restart = new Intent(this, HeadAlarmReceiver.class).setAction(HeadAlarmReceiver.ACTION_LOCATION_RESTART);
            PendingIntent pi = PendingIntent.getBroadcast(
                this, RESTART_REQUEST, restart, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            AlarmManager am = getSystemService(AlarmManager.class);
            if (am != null) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 1500, pi);
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        main.removeCallbacks(flushNow);
        EmergyPhoneEventReceiver.unregister(this, phoneEvents);
        phoneEvents = null;
        if (client != null && callback != null) {
            try { client.removeLocationUpdates(callback); } catch (Exception ignored) {}
        }
        // A stop nobody asked for. The wish is cleared whenever the user ends
        // this deliberately, so a live wish here means the system took the
        // service away — the overnight death that started all of this, and
        // which until now left nothing at all behind to find in the morning.
        if (keep(this) && lastFault(this).isEmpty()) {
            noteFault(this, "the system stopped the service while tracking was still switched on");
        }
        running = false;
        super.onDestroy();
    }

    // -------------------------------------------------------------- fixes

    private void onFix(Location loc) {
        long at = loc.getTime() > 0 ? loc.getTime() : System.currentTimeMillis();
        SharedPreferences p = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long lastAt = p.getLong(LAST_AT, 0L);
        boolean movedFar = true;
        if (lastAt != 0L) {
            float[] d = new float[1];
            Location.distanceBetween(p.getFloat(LAST_LAT, 0f), p.getFloat(LAST_LNG, 0f),
                loc.getLatitude(), loc.getLongitude(), d);
            movedFar = d[0] >= MOVED_FAR_M;
        }
        boolean dueByTime = lastAt == 0L || at - lastAt >= MIN_UPLOAD_GAP_MS;
        if (!movedFar && !dueByTime) return;

        p.edit()
            .putLong(LAST_AT, at)
            .putFloat(LAST_LAT, (float) loc.getLatitude())
            .putFloat(LAST_LNG, (float) loc.getLongitude())
            .apply();

        try {
            JSONObject point = new JSONObject();
            point.put("lat", loc.getLatitude());
            point.put("lng", loc.getLongitude());
            point.put("trackedAt", iso(at));
            if (loc.hasAccuracy()) point.put("accuracyM", Math.round(loc.getAccuracy()));
            if (loc.hasAltitude()) point.put("altitudeM", loc.getAltitude());
            // The provider reports metres per second; everything downstream stores km/h.
            if (loc.hasSpeed()) point.put("speedKmh", loc.getSpeed() * 3.6);
            JSONArray queue = queue();
            queue.put(point);
            // Past the cap the oldest go, which is the right call — but it is
            // data leaving for good and it used to happen without a word.
            if (queue.length() > MAX_QUEUED) {
                noteUploadFault(getApplicationContext(),
                    "the backlog is full, so the oldest points are being dropped unsent");
                while (queue.length() > MAX_QUEUED) queue.remove(0);
            }
            saveQueue(queue);
        } catch (Exception ignored) {
            // One bad fix must not stop the next.
        }

        // Not due yet: the point waits for the next batch (see UPLOAD_EVERY_MS).
        if (!uploadDue(this)) return;
        // Give a moving phone a moment to produce its next fix, so a journey
        // goes up as one request rather than one per point.
        main.removeCallbacks(flushNow);
        main.postDelayed(flushNow, FLUSH_DELAY_MS);
    }

    /** True once UPLOAD_EVERY_MS has passed since the last upload that landed. */
    static boolean uploadDue(Context ctx) {
        long last = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(LAST_UPLOAD_AT, 0L);
        long now = System.currentTimeMillis();
        // A clock set backwards would otherwise hold every point until it caught up.
        return last == 0L || now < last || now - last >= UPLOAD_EVERY_MS;
    }

    private static String iso(long millis) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(millis));
    }

    // -------------------------------------------------------------- queue

    private synchronized JSONArray queue() {
        String raw = getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(QUEUE_KEY, "[]");
        try { return new JSONArray(raw == null ? "[]" : raw); } catch (Exception e) { return new JSONArray(); }
    }

    private synchronized void saveQueue(JSONArray queue) {
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(QUEUE_KEY, queue.toString()).apply();
    }

    /** Drop the first n entries — the ones a successful upload just carried. */
    private synchronized void dropSent(int n) {
        JSONArray queue = queue();
        JSONArray rest = new JSONArray();
        for (int i = n; i < queue.length(); i++) {
            try { rest.put(queue.getJSONObject(i)); } catch (Exception ignored) {}
        }
        saveQueue(rest);
    }

    /** {apiKey, baseUrl} from the widgets' storage, or null before activation. */
    private String[] creds() {
        SharedPreferences cap = getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
        String key = cap.getString("widget_api_key", null);
        String url = cap.getString("widget_app_url", null);
        if (key == null || url == null) return null;
        return new String[]{ key, url.replaceAll("/+$", "") };
    }

    private void flush() {
        if (uploading) return;
        final JSONArray batch = queue();
        if (batch.length() == 0) return;
        final String[] c = creds();
        if (c == null) {
            // The app writes these on every launch (widget activation); until
            // then points are kept and the notification says why.
            updateNotice(RELINK_TEXT);
            return;
        }
        uploading = true;
        final int count = batch.length();
        new Thread(new Runnable() {
            @Override
            public void run() {
                int code = 0;
                try {
                    HttpURLConnection conn = (HttpURLConnection) new URL(c[1] + "/api/widget/location").openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(10_000);
                    conn.setReadTimeout(20_000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json");
                    conn.setRequestProperty("x-widget-key", c[0]);
                    JSONObject body = new JSONObject();
                    body.put("points", batch);
                    byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                    OutputStream out = conn.getOutputStream();
                    out.write(bytes);
                    out.flush();
                    out.close();
                    code = conn.getResponseCode();
                    conn.disconnect();
                } catch (Exception ignored) {
                    code = 0;
                }
                final int result = code;
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        uploading = false;
                        if (result >= 200 && result < 300) {
                            dropSent(count);
                            getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                                .putLong(LAST_UPLOAD_AT, System.currentTimeMillis()).apply();
                            clearUploadFault(getApplicationContext());
                            updateNotice(QUIET_TEXT);
                        } else if (result == 401 || result == 403) {
                            // A key the server no longer knows refuses every batch the
                            // same way; holding them would repost forever.
                            dropSent(count);
                            noteUploadFault(getApplicationContext(),
                                "the server no longer accepts this phone's key — open the app once to relink it");
                            updateNotice(RELINK_TEXT);
                        } else {
                            // Offline or a server hiccup: keep the batch, try after the next fix.
                            //
                            // Reported in the notification alone until now, which meant a
                            // service that was tracking perfectly well and simply could not
                            // reach the server looked, from inside the app, exactly like one
                            // that had died. Those need opposite responses.
                            noteUploadFault(getApplicationContext(), result == 0
                                ? "the phone could not reach the server — no network, or something between"
                                : "the server answered " + result);
                            updateNotice(QUIET_TEXT);
                        }
                    }
                });
            }
        }).start();
    }

    private String shownText = QUIET_TEXT;

    /** As quiet as Android allows a foreground service to be. */
    private Notification notice(String text) {
        Intent stop = new Intent(this, EmergyLocationService.class).setAction(ACTION_STOP);
        PendingIntent stopIntent = PendingIntent.getService(
            this, 0, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new androidx.core.app.NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_emergy)
            .setColor(0xFFBE6D3D)
            .setContentTitle("Saving your places")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(androidx.core.app.NotificationCompat.PRIORITY_MIN)
            .setCategory(androidx.core.app.NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(androidx.core.app.NotificationCompat.VISIBILITY_SECRET)
            .addAction(0, "Stop", stopIntent)
            .build();
    }

    /** Only a change worth reading is posted; queue counts live in Settings. */
    private void updateNotice(String text) {
        if (!running || text.equals(shownText)) return;
        shownText = text;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(NOTIFICATION_ID, notice(text));
    }

    private void startForegroundNotice() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Background location", NotificationManager.IMPORTANCE_MIN);
            channel.setDescription("A quiet notice Android requires while your places are saved in the background");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.enableLights(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
            nm.createNotificationChannel(channel);
        }
        int type = Build.VERSION.SDK_INT >= 29
            ? android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            : 0;
        androidx.core.app.ServiceCompat.startForeground(this, NOTIFICATION_ID, notice(QUIET_TEXT), type);
        // After the move, and never allowed to cost the foreground start.
        if (nm != null) {
            try { nm.deleteNotificationChannel(OLD_CHANNEL_ID); } catch (Exception ignored) {}
        }
    }
}
