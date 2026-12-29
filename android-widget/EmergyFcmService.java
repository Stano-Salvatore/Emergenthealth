package app.emergenthealth;

import android.content.Context;
import android.content.Intent;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Emergy's own messages, arriving in the app's process.
 *
 * With chats on, a message the server marks as chat is posted as an Android
 * conversation, which can float as a bubble and takes a reply. Otherwise the
 * old behaviour stands: pop the floating head if that was asked for, and post
 * nothing. The messages are data-only so they reach onMessageReceived even
 * while the app is in the background.
 */
public class EmergyFcmService extends FirebaseMessagingService {

    /** Set when the settings toggle is switched on; read here, where JS cannot reach. */
    static final String PREFS = "emergy_head_pops";
    static final String POPS_ENABLED = "pops_enabled";

    static boolean popsEnabled(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getBoolean(POPS_ENABLED, false);
    }

    @Override
    public void onNewToken(String token) {
        // Nothing to do here. Registration happens from the web layer, which is
        // the only side that knows who is signed in — a token posted from here
        // would have no user to attach to.
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        String title = message.getData().get("title");
        String body = message.getData().get("body");
        String text = body != null && !body.trim().isEmpty() ? body : title;
        if (text == null || text.trim().isEmpty()) return;

        String chat = message.getData().get("chat");
        if (chat != null && !chat.trim().isEmpty() && EmergyChat.enabled(this)) {
            boolean saved = "1".equals(message.getData().get("saved"));
            if (EmergyChat.deliver(this, chat, message.getData().get("url"), saved)) return;
        }

        if (!popsEnabled(this)) return;
        // Revoked since the message was sent. Starting the service would bring
        // up a foreground notification and draw nothing.
        if (!android.provider.Settings.canDrawOverlays(this)) return;

        try {
            startForegroundService(new Intent(this, EmergyHeadService.class)
                .setAction(EmergyHeadService.ACTION_POP)
                .putExtra(HeadAlarmReceiver.EXTRA_MESSAGE, text.trim()));
        } catch (Exception ignored) {
            // Battery-restricted, or the background-start exemption did not apply.
        }
    }
}
