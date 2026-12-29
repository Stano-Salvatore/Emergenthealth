package app.emergenthealth;

import android.app.Activity;
import android.os.Bundle;

/**
 * What the floating bubble expands into: a compact chat with Emergy over
 * whatever app is in front. It opens on today's thread, with the message that
 * raised the bubble already in it, so there is something to reply to.
 */
public class BubbleActivity extends Activity {

    private EmergyChatView chat;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (EmergyChat.baseUrl(this).isEmpty()) {
            try { startActivity(EmergyChat.appIntent(this, "/dashboard/chat")); } catch (Exception ignored) {}
            finish();
            return;
        }
        chat = new EmergyChatView(this, false, null);
        // Edge to edge is forced on newer Android; keep the composer above the keyboard.
        chat.root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(
                    android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return android.view.WindowInsets.CONSUMED;
            }
            return insets;
        });
        setContentView(chat.root);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (chat != null) chat.shown();
    }

    @Override
    protected void onPause() {
        if (chat != null) chat.hidden();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (chat != null) chat.destroy();
        super.onDestroy();
    }
}
