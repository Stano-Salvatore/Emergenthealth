package app.emergenthealth;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.IBinder;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

/**
 * Emergy as a real floating chat head — the Messenger kind.
 *
 * This is not the Bubbles API. Bubbles are a notification the system may
 * choose to float, Samsung's One UI does not implement them at all, and even
 * where they exist the user has to promote each conversation by hand. What
 * people mean by "chat head" is an overlay window, which is what Messenger has
 * always drawn and what this draws.
 *
 * That costs SYSTEM_ALERT_WINDOW — the permission that lets an app paint over
 * any other app, including a banking screen. It is not granted at install: the
 * user has to walk into Settings and turn it on for this app specifically, and
 * this service refuses to start without it rather than failing quietly. The
 * head is only ever shown because someone asked for it, and the notification
 * below carries a Stop button so it can always be taken back.
 */
public class EmergyHeadService extends Service {

    public static final String ACTION_STOP = "app.emergenthealth.HEAD_STOP";
    public static final String ACTION_POP = "app.emergenthealth.HEAD_POP_SHOW";

    private static final String CHANNEL_ID = "emergy_head";
    private static final int NOTIFICATION_ID = 920002;
    private static final int WAVE_FRAMES = 24;
    private static final int WAVE_FRAME_MS = 56;

    /** Whether a head is on screen right now, so the UI can say so honestly. */
    private static boolean running = false;
    public static boolean isRunning() { return running; }

    private static EmergyHeadService instance;
    private static int unread = 0;

    /**
     * Emergy said something while the chat was closed. The head gets the
     * little unread dot Messenger puts on a chat head, until it is opened.
     */
    static void noteIncoming() {
        unread++;
        final EmergyHeadService s = instance;
        if (s != null) s.main.post(() -> { s.refreshBadge(); s.wave(); });
    }

    // ------------------------------------------------------------------ waving

    private int waveFrame(int i) {
        return getResources().getIdentifier(String.format(java.util.Locale.ROOT, "emergy_wave_%02d", i), "drawable", getPackageName());
    }

    private boolean reducedMotion() {
        try {
            return android.provider.Settings.Global.getFloat(getContentResolver(),
                android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * A short wave, about 1.3 s, rendered from the felt Emergy model: his right
     * arm comes up, waves twice and settles. Played when he appears and when a
     * new message or nudge arrives. Skipped when animations are turned off.
     */
    private void wave() {
        if (face == null || head == null) return;
        if (reducedMotion()) { settleWave(); return; }
        try {
            android.graphics.drawable.AnimationDrawable anim = new android.graphics.drawable.AnimationDrawable();
            anim.setOneShot(true);
            int total = 0;
            for (int i = 0; i < WAVE_FRAMES; i++) {
                int id = waveFrame(i);
                if (id == 0) { settleWave(); return; }
                anim.addFrame(getDrawable(id), WAVE_FRAME_MS);
                total += WAVE_FRAME_MS;
            }
            main.removeCallbacks(endWave);
            face.setImageDrawable(anim);
            anim.start();
            main.postDelayed(endWave, total + 40);
        } catch (Exception e) {
            settleWave();
        }
    }

    private void settleWave() {
        if (face == null) return;
        android.graphics.drawable.Drawable d = face.getDrawable();
        if (d instanceof android.graphics.drawable.AnimationDrawable) {
            ((android.graphics.drawable.AnimationDrawable) d).stop();
        }
        int idle = waveFrame(0);
        // The generated app icon stays the fallback if the frames are missing.
        if (idle != 0) face.setImageResource(idle);
        else face.setImageResource(R.drawable.ic_emergy_large);
    }

    /**
     * A system bubble left over from before the head was turned on would sit
     * beside or on top of him, badged with the app icon. Take it down.
     */
    private void dismissSystemBubble() {
        try {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(EmergyChat.NOTIFICATION_ID);
        } catch (Exception ignored) {}
    }

    /** Emoji never reach the speech bubble, even from an alarm armed by an older build. */
    static String stripEmoji(String text) {
        if (text == null) return null;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < text.length(); ) {
            int cp = text.codePointAt(i);
            i += Character.charCount(cp);
            if (isEmoji(cp)) continue;
            sb.appendCodePoint(cp);
        }
        String out = sb.toString().replaceAll("\\s{2,}", " ").trim();
        // A title that was only an emoji leaves its dash behind.
        while (out.startsWith("\u2014")) out = out.substring(1).trim();
        return out;
    }

    private static boolean isEmoji(int cp) {
        return (cp >= 0x1F000 && cp <= 0x1FAFF)
            || (cp >= 0x2600 && cp <= 0x27BF)
            || (cp >= 0x2B00 && cp <= 0x2BFF)
            || (cp >= 0x2300 && cp <= 0x23FF)
            || cp == 0xFE0F || cp == 0x200D || cp == 0x20E3;
    }

    private WindowManager windows;
    private View head;
    /**
     * The sentence currently on screen beside the head, or null.
     *
     * Handed to the app when the head is tapped, so the chat opens on what was
     * actually said rather than on a blank thread.
     */
    private String spokenMessage;
    private WindowManager.LayoutParams headParams;
    private View speech;
    private View dropTarget;
    private TextView badge;
    /** The picture of Emergy inside the head; the wave animation plays here. */
    private ImageView face;
    private final Runnable endWave = new Runnable() {
        @Override public void run() { settleWave(); }
    };
    private EmergyChatView chatPanel;
    private View panelScrim;
    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable hideSpeech = new Runnable() {
        @Override public void run() { removeSpeech(); }
    };

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        windows = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        instance = this;
        startForegroundNotice();
        addHead();
        running = true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            // The Stop button: an explicit "put him away", so he must not come back.
            EmergyBubblePlugin.setKeepHead(this, false);
            HeadAlarmReceiver.cancelWatchdogIfIdle(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        // Arm the heartbeat, the same way location and the wake word do on
        // their own starts. The head is now one of the things the watchdog
        // restarts, and without this a phone with ONLY the head switched on
        // would have had no heartbeat running to do it — guarded in name and
        // not in fact.
        if (EmergyBubblePlugin.keepHead(this)) HeadAlarmReceiver.scheduleWatchdog(this);
        if (intent != null && ACTION_POP.equals(intent.getAction())) {
            // A reminder came due. The head is already on screen by now —
            // onCreate ran before this if the service was not up — so all that
            // is left is to let him say the thing.
            String message = intent.getStringExtra(HeadAlarmReceiver.EXTRA_MESSAGE);
            if (message != null && !message.trim().isEmpty()) showSpeech(message.trim());
        }
        // Sticky only while the user has asked for him to stay. A floating
        // window that reappears by itself when nobody asked is what makes
        // people revoke the overlay permission; one that vanishes when they
        // DID ask is what made "Emergy doesn't follow me" a complaint.
        return EmergyBubblePlugin.keepHead(this) ? START_STICKY : START_NOT_STICKY;
    }

    /**
     * The app was swiped out of recents. On many phones that ends this
     * service with it, sticky or not. If the head was asked to stay, an alarm
     * a moment later starts it again from outside the dying process.
     */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (EmergyBubblePlugin.keepHead(this)) {
            Intent restart = new Intent(this, HeadAlarmReceiver.class).setAction(HeadAlarmReceiver.ACTION_RESTART);
            PendingIntent pi = PendingIntent.getBroadcast(
                this, 920003, restart, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            android.app.AlarmManager am = getSystemService(android.app.AlarmManager.class);
            if (am != null) {
                am.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 1500, pi);
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    // ---------------------------------------------------------------- the head

    private void addHead() {
        ImageView icon = new ImageView(this);
        // Frame 0 of the wave is the same render at rest, so starting and
        // ending the wave never swaps him for a different picture.
        int rest = waveFrame(0);
        if (rest != 0) icon.setImageResource(rest);
        else icon.setImageResource(R.drawable.ic_emergy_large);
        face = icon;
        icon.setContentDescription("Emergy");

        FrameLayout wrap = new FrameLayout(this);
        wrap.setBackgroundResource(R.drawable.head_circle);
        int pad = dp(6);
        wrap.setPadding(pad, pad, pad, pad);
        wrap.addView(icon, new FrameLayout.LayoutParams(dp(44), dp(44)));
        wrap.setElevation(dp(6));

        badge = new TextView(this);
        badge.setTextColor(0xFFFFFFFF);
        badge.setTextSize(10);
        badge.setGravity(Gravity.CENTER);
        android.graphics.drawable.GradientDrawable dot = new android.graphics.drawable.GradientDrawable();
        dot.setShape(android.graphics.drawable.GradientDrawable.OVAL);
        dot.setColor(0xFFE0533D);
        dot.setStroke(dp(2), 0xFF13122B);
        badge.setBackground(dot);
        badge.setVisibility(View.GONE);
        FrameLayout holder = new FrameLayout(this);
        holder.addView(wrap, new FrameLayout.LayoutParams(dp(56), dp(56)));
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.TOP | Gravity.END);
        holder.addView(badge, blp);

        headParams = new WindowManager.LayoutParams(
            dp(64), dp(60),
            overlayType(),
            // NOT_FOCUSABLE so the head never steals the keyboard from the app
            // underneath; it only needs to be dragged and tapped.
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT);
        headParams.gravity = Gravity.TOP | Gravity.START;
        placeHead();

        holder.setOnTouchListener(new HeadTouch());
        head = holder;
        refreshBadge();
        windows.addView(head, headParams);
        dismissSystemBubble();
        wave();
    }

    /** Drag to move, tap to open. Told apart by distance, not by guesswork. */
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    private class HeadTouch implements View.OnTouchListener {
        private int startX, startY;
        private float touchX, touchY;
        private boolean dragged;

        @Override
        public boolean onTouch(View v, MotionEvent event) {
            switch (event.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    startX = headParams.x;
                    startY = headParams.y;
                    touchX = event.getRawX();
                    touchY = event.getRawY();
                    dragged = false;
                    return true;

                case MotionEvent.ACTION_MOVE: {
                    int dx = Math.round(event.getRawX() - touchX);
                    int dy = Math.round(event.getRawY() - touchY);
                    // A finger never holds perfectly still, so a few pixels of
                    // travel is still a tap. Past the touch slop it's a drag.
                    if (Math.abs(dx) > dp(8) || Math.abs(dy) > dp(8)) dragged = true;
                    if (dragged) {
                        // Clamped to the screen. Dragged past the edge the head
                        // would sit under the status bar or off the side with
                        // no way to get it back except killing the app.
                        android.graphics.Point area = usableArea();
                        headParams.x = clamp(startX + dx, 0, area.x - dp(64));
                        headParams.y = clamp(startY + dy, 0, area.y - dp(60));
                        windows.updateViewLayout(head, headParams);
                        removeSpeech();
                        showDropTarget();
                        dropTarget.setAlpha(overDropTarget() ? 1f : 0.6f);
                    }
                    return true;
                }
                case MotionEvent.ACTION_UP: {
                    boolean drop = dragged && overDropTarget();
                    hideDropTarget();
                    if (drop) {
                        // Dragged onto the ✕ — the Messenger gesture, and the
                        // one people try first. Put him away for real rather
                        // than snapping him back to an edge.
                        EmergyBubblePlugin.setKeepHead(EmergyHeadService.this, false);
                        stopSelf();
                        return true;
                    }
                    if (!dragged) { v.performClick(); openApp(); }
                    else savePosition();
                    return true;
                }
                case MotionEvent.ACTION_CANCEL:
                    hideDropTarget();
                    if (dragged) savePosition();
                    return true;
                default:
                    return false;
            }
        }
    }

    /** Where the head has to be let go for it to be dismissed. */
    private void showDropTarget() {
        if (dropTarget != null) return;
        TextView x = new TextView(this);
        x.setText("✕");
        x.setTextSize(24);
        x.setTextColor(0xFFC7D2FE);
        x.setGravity(Gravity.CENTER);
        x.setBackgroundResource(R.drawable.head_circle);

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            dp(64), dp(64),
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = (widthPx() - dp(64)) / 2;
        params.y = heightPx() - dp(140);
        dropTarget = x;
        windows.addView(dropTarget, params);
    }

    private void hideDropTarget() {
        if (dropTarget == null) return;
        try { windows.removeView(dropTarget); } catch (Exception ignored) {}
        dropTarget = null;
    }

    /** Is the head sitting on the ✕ right now? */
    private boolean overDropTarget() {
        int headCx = headParams.x + dp(28);
        int headCy = headParams.y + dp(28);
        int targetCx = widthPx() / 2;
        int targetCy = heightPx() - dp(140) + dp(32);
        int dx = headCx - targetCx;
        int dy = headCy - targetCy;
        // Generous: a drag ending near the ✕ means the same thing as one
        // ending exactly on it, and missing by 10px should not keep him.
        return Math.sqrt(dx * (double) dx + dy * (double) dy) < dp(80);
    }

    // -------------------------------------------------------------- he speaks

    /**
     * Emergy says something next to his own head.
     *
     * The point of the whole feature: a reminder that arrives as a line of
     * text over whatever is on screen, rather than as one more notification in
     * a shade nobody pulls down. It clears itself after a few seconds, and a
     * tap opens the chat where the reminder came from.
     */
    private void showSpeech(String message) {
        if (head == null) return;
        message = stripEmoji(message);
        if (message == null || message.isEmpty()) return;
        noteIncoming();
        if (chatPanel != null) {
            EmergyChat.remember(this, message, null, false);
            chatPanel.shown();
            return;
        }
        removeSpeech();

        TextView bubble = new TextView(new android.view.ContextThemeWrapper(
            this, android.R.style.Theme_DeviceDefault));
        bubble.setText(message);
        bubble.setTextSize(13);
        bubble.setTextColor(0xFFE8E8F5);
        bubble.setBackgroundResource(R.drawable.head_panel);
        bubble.setPadding(dp(12), dp(10), dp(12), dp(10));
        bubble.setMaxLines(4);
        bubble.setElevation(dp(8));
        bubble.setClickable(true);
        // A touch listener rather than a click listener: on some phones a
        // click on a non-focusable overlay never completes, and the bubble
        // just sat there. A press that lifts without moving opens the chat.
        bubble.setOnTouchListener(new View.OnTouchListener() {
            private float sx, sy;
            @Override public boolean onTouch(View v, MotionEvent e) {
                if (e.getAction() == MotionEvent.ACTION_DOWN) { sx = e.getRawX(); sy = e.getRawY(); return true; }
                if (e.getAction() == MotionEvent.ACTION_UP
                    && Math.abs(e.getRawX() - sx) < dp(12) && Math.abs(e.getRawY() - sy) < dp(12)) {
                    v.performClick();
                    openApp();
                }
                return true;
            }
        });

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            dp(220), WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        // Beside the head when there is room. A head in the middle has no
        // room on either side, so he speaks just below himself (or above,
        // when he is near the bottom), without covering his face.
        android.graphics.Point area = usableArea();
        params.width = Math.min(dp(220), Math.max(1, area.x - dp(16)));
        params.y = clamp(headParams.y, dp(8), area.y - dp(120));
        if (headParams.x + dp(60) + params.width <= area.x) {
            params.x = headParams.x + dp(60);
        } else if (headParams.x - params.width - dp(8) >= dp(8)) {
            params.x = headParams.x - params.width - dp(8);
        } else {
            params.x = clamp(headParams.x + dp(28) - params.width / 2,
                dp(8), area.x - params.width - dp(8));
            bubble.measure(
                View.MeasureSpec.makeMeasureSpec(params.width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
            int bubbleH = bubble.getMeasuredHeight();
            int below = headParams.y + dp(64);
            params.y = below + bubbleH <= area.y
                ? below
                : clamp(headParams.y - bubbleH - dp(4), 0, area.y - bubbleH);
        }

        speech = bubble;
        spokenMessage = message;
        windows.addView(speech, params);
        // Also written onto the ongoing notification. The speech clears itself
        // after half a minute, so without this a pop that happened while the
        // phone was in a pocket leaves no evidence it ever did — which is
        // exactly what made the first live one impossible to confirm.
        updateNotice("Said: " + message);
        // Half a minute, not nine seconds. Nine is enough to read a line you
        // are already looking at and nowhere near enough to catch one you
        // weren't — the first real reminder this fired on was missed entirely
        // for that reason, which makes a reminder you can miss no reminder.
        // Still bounded: something that sits over another app until dismissed
        // by hand is the thing people revoke the permission over.
        main.removeCallbacks(hideSpeech);
        main.postDelayed(hideSpeech, 30_000);
    }

    private void removeSpeech() {
        main.removeCallbacks(hideSpeech);
        // Cleared with the bubble: tapping the bare head half an hour after a
        // pop has faded should open the app, not reopen a conversation about
        // something said and forgotten. openApp() reads this before calling in.
        spokenMessage = null;
        if (speech == null) return;
        try { windows.removeView(speech); } catch (Exception ignored) {}
        speech = null;
    }

    // ------------------------------------------------------------------ geometry
    //
    // These sat among the panel's own code and went out with it, which broke the
    // head's positioning: it is the thing that has to stay on screen while being
    // dragged, and it clamps against both.

    private int widthPx() {
        return getResources().getDisplayMetrics().widthPixels;
    }


    private int heightPx() {
        return getResources().getDisplayMetrics().heightPixels;
    }


    /** The area the head's window can occupy: between the system bars. */
    @SuppressWarnings("deprecation")
    private android.graphics.Point usableArea() {
        int w, h;
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowMetrics metrics = windows.getCurrentWindowMetrics();
            android.graphics.Rect bounds = metrics.getBounds();
            android.graphics.Insets insets = metrics.getWindowInsets().getInsetsIgnoringVisibility(
                android.view.WindowInsets.Type.systemBars()
                    | android.view.WindowInsets.Type.displayCutout());
            w = bounds.width() - insets.left - insets.right;
            h = bounds.height() - insets.top - insets.bottom;
        } else {
            android.util.DisplayMetrics real = new android.util.DisplayMetrics();
            windows.getDefaultDisplay().getRealMetrics(real);
            w = real.widthPixels;
            h = real.heightPixels;
            int status = systemDimension("status_bar_height");
            int nav = systemDimension("navigation_bar_height");
            if (real.widthPixels <= real.heightPixels) h -= status + nav;
            else { h -= status; w -= nav; }
        }
        if (w <= 0 || h <= 0) {
            w = widthPx();
            h = heightPx();
        }
        return new android.graphics.Point(w, h);
    }

    private int systemDimension(String name) {
        int id = getResources().getIdentifier(name, "dimen", "android");
        return id != 0 ? getResources().getDimensionPixelSize(id) : 0;
    }

    /** Centered near the top until the user drops him somewhere; then there. */
    private void placeHead() {
        android.graphics.Point area = usableArea();
        android.content.SharedPreferences prefs =
            getSharedPreferences(EmergyBubblePlugin.HEAD_PREFS, Context.MODE_PRIVATE);
        // Center the visible circle, not the extra strip that holds his badge.
        int x = (area.x - dp(56)) / 2;
        int y = dp(160);
        if (prefs.contains(EmergyBubblePlugin.POSITION_X) && prefs.contains(EmergyBubblePlugin.POSITION_Y)) {
            x = prefs.getInt(EmergyBubblePlugin.POSITION_X, x);
            y = prefs.getInt(EmergyBubblePlugin.POSITION_Y, y);
        }
        headParams.x = clamp(x, 0, area.x - dp(64));
        headParams.y = clamp(y, 0, area.y - dp(60));
    }

    /** Stay where he was dropped. Only putting him away forgets this spot. */
    private void savePosition() {
        getSharedPreferences(EmergyBubblePlugin.HEAD_PREFS, Context.MODE_PRIVATE).edit()
            .putInt(EmergyBubblePlugin.POSITION_X, headParams.x)
            .putInt(EmergyBubblePlugin.POSITION_Y, headParams.y)
            .apply();
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        main.post(() -> {
            if (head == null || !head.isAttachedToWindow()) return;
            removeSpeech();
            placeHead();
            windows.updateViewLayout(head, headParams);
        });
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(value, Math.max(min, max)));
    }

    // ----------------------------------------------------------- opening the app

    /**
     * Open the real app, on what Emergy just said.
     *
     * This used to expand into a panel the service drew itself: a 220dp window
     * with its own WebView, loading the chat. It was the wrong size for a
     * conversation and, worse, it opened on an EMPTY one — the single sentence
     * you had tapped in order to read was the one thing not on screen, and
     * there was nothing there to reply to.
     *
     * So the head is a doorway now rather than a room. The sentence is handed
     * over through the app's own storage (EmergyBubblePlugin.takePendingSay),
     * and the web layer turns it into a real conversation and opens it, so the
     * reply lands in a thread where Emergy has genuinely already spoken.
     */
    private void openApp() {
        String message = spokenMessage;
        removeSpeech();
        if (chatPanel != null) { closePanel(); return; }
        boolean said = message != null && !message.trim().isEmpty();

        // Always the chat panel drawn over whatever is in front, the way a
        // Messenger chat head opens. This used to hand the tap to Android's
        // notification bubbles whenever the system said bubbles were allowed,
        // and on Samsung's One UI that produced nothing to chat in.
        unread = 0;
        refreshBadge();
        if (!EmergyChat.baseUrl(this).isEmpty()) {
            if (said) EmergyChat.remember(this, message.trim(), null, false);
            try { openPanel(); return; } catch (Exception ignored) { closePanel(); }
        }

        if (said) {
            getSharedPreferences("emergy_head_pops", Context.MODE_PRIVATE)
                .edit().putString(EmergyBubblePlugin.PENDING_SAY, message.trim()).apply();
        }

        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (launch == null) return;
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(launch);
        } catch (Exception ignored) {
            // Nothing to launch, or the system refused. The head stays put.
        }
    }

    /**
     * The compact chat in a window of its own, for when Android's bubbles are
     * off. Drawn with the same permission the head already has.
     */
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    private void openPanel() {
        chatPanel = new EmergyChatView(
            new android.view.ContextThemeWrapper(this, android.R.style.Theme_DeviceDefault_NoActionBar),
            true, this::closePanel);
        FrameLayout scrim = new FrameLayout(this) {
            @Override
            public boolean dispatchKeyEvent(android.view.KeyEvent e) {
                if (e.getKeyCode() == android.view.KeyEvent.KEYCODE_BACK) {
                    if (e.getAction() == android.view.KeyEvent.ACTION_UP) closePanel();
                    return true;
                }
                return super.dispatchKeyEvent(e);
            }
        };
        scrim.setBackgroundColor(0x33000000);
        scrim.setOnClickListener(v -> closePanel());
        scrim.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(
                    android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.ime());
                v.setPadding(0, i.top, 0, i.bottom);
                return android.view.WindowInsets.CONSUMED;
            }
            v.setPadding(0, insets.getSystemWindowInsetTop(), 0, insets.getSystemWindowInsetBottom());
            return insets;
        });

        FrameLayout card = chatPanel.root;
        card.setClickable(true);
        card.setOutlineProvider(new android.view.ViewOutlineProvider() {
            @Override public void getOutline(View v, android.graphics.Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), dp(20));
            }
        });
        card.setClipToOutline(true);
        card.setElevation(dp(10));
        // A Messenger-style chat window: most of the width, about two thirds
        // of the height, sitting low so the keyboard has room beneath it and
        // the app underneath stays visible around it.
        int panelW = Math.min(widthPx() - dp(16), dp(420));
        int panelH = Math.min(heightPx() - dp(120), Math.round(heightPx() * 0.68f));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(panelW, panelH, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        lp.setMargins(dp(8), dp(8), dp(8), dp(12));
        scrim.addView(card, lp);

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT);
        params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        if (Build.VERSION.SDK_INT >= 30) params.setFitInsetsTypes(0);
        panelScrim = scrim;
        windows.addView(scrim, params);
        chatPanel.shown();
        // The keyboard needs a focused window; the head itself stays unfocusable.
        scrim.requestFocus();
        chatPanel.focusInput();
    }

    private void refreshBadge() {
        if (badge == null) return;
        if (unread <= 0 || chatPanel != null) { badge.setVisibility(View.GONE); return; }
        badge.setText(unread > 9 ? "9+" : String.valueOf(unread));
        badge.setVisibility(View.VISIBLE);
    }

    private void closePanel() {
        if (panelScrim != null) {
            try { windows.removeView(panelScrim); } catch (Exception ignored) {}
            panelScrim = null;
        }
        if (chatPanel != null) { chatPanel.destroy(); chatPanel = null; }
        refreshBadge();
    }

    private Notification notice(String text) {
        Intent stop = new Intent(this, EmergyHeadService.class).setAction(ACTION_STOP);
        PendingIntent stopIntent = PendingIntent.getService(
            this, 0, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        return new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_emergy)
            .setColor(0xFFBE6D3D)
            .setLargeIcon("samsung".equalsIgnoreCase(android.os.Build.MANUFACTURER) ? (android.graphics.drawable.Icon) null
                : android.graphics.drawable.Icon.createWithResource(this, R.drawable.ic_emergy_large))
            .setContentTitle("Emergy is floating")
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(new Notification.Action.Builder(null, "Stop", stopIntent).build())
            .build();
    }

    /** Rewrite the ongoing notice — only if we are already showing one. */
    private void updateNotice(String text) {
        if (!running) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(NOTIFICATION_ID, notice(text));
    }

    private void startForegroundNotice() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Emergy floating", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Shown while Emergy is floating over other apps");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            nm.createNotificationChannel(channel);
        }

        Notification notification = notice("Drag him anywhere, tap to talk.");

        // Android 14 requires a declared type. specialUse is the honest one:
        // this is a user-invoked floating window, not location or media.
        int type = Build.VERSION.SDK_INT >= 34
            ? android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            : 0;
        androidx.core.app.ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type);
    }

    private static int overlayType() {
        // minSdk is 26, so TYPE_APPLICATION_OVERLAY always exists — the old
        // TYPE_PHONE it replaced is unusable from Oreo on.
        return WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY;
    }

    @Override
    public void onDestroy() {
        main.removeCallbacks(endWave);
        closePanel();
        removeSpeech();
        hideDropTarget();
        if (head != null) {
            try { windows.removeView(head); } catch (Exception ignored) {}
            head = null;
        }
        running = false;
        if (instance == this) instance = null;
        super.onDestroy();
    }
}
