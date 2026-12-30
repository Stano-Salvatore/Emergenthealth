package app.emergenthealth;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * The compact Emergy chat, hosted either by the system bubble or by the
 * floating head's panel. WebViews in one app share cookies, so the session
 * from the main app carries over.
 */
final class EmergyChatView {

    static final String PATH = "/emergy-bubble";

    final FrameLayout root;
    private final Context ctx;
    private final WebView web;
    private final TextView offline;
    private final String base;
    private final boolean panel;
    private final Runnable onLeave;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable refresh;
    private boolean gone = false;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    EmergyChatView(Context ctx, boolean panel, Runnable onLeave) {
        this.ctx = ctx;
        this.panel = panel;
        this.onLeave = onLeave;
        this.base = EmergyChat.baseUrl(ctx);
        root = new FrameLayout(ctx);
        root.setBackgroundColor(0xFF0E0E0F);

        web = new WebView(ctx);
        web.setBackgroundColor(Color.TRANSPARENT);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        CookieManager.getInstance().setAcceptCookie(true);
        web.addJavascriptInterface(new Bridge(), "EhBubble");

        offline = new TextView(ctx);
        offline.setText("Can't reach Emergy right now. Tap to try again.");
        offline.setTextColor(0xFFEDE6DC);
        offline.setGravity(Gravity.CENTER);
        offline.setPadding(48, 48, 48, 48);
        offline.setVisibility(android.view.View.GONE);
        offline.setOnClickListener(v -> load());

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                if (sameOrigin(uri)) {
                    String path = uri.getPath() == null ? "/" : uri.getPath();
                    if (path.startsWith(PATH)) return false;
                    String q = uri.getEncodedQuery();
                    leave(path + (q == null ? "" : "?" + q));
                    return true;
                }
                if ("https".equals(uri.getScheme())) {
                    try {
                        ctx.startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        if (onLeave != null) onLeave.run();
                    } catch (Exception ignored) {}
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (!req.isForMainFrame()) return;
                web.setVisibility(android.view.View.INVISIBLE);
                offline.setVisibility(android.view.View.VISIBLE);
            }
        });
        refresh = () -> main.post(() -> {
            if (!gone) web.evaluateJavascript("window.dispatchEvent(new Event('emergy-bubble-refresh'))", null);
        });

        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
        load();
    }

    private boolean sameOrigin(Uri uri) {
        Uri home = Uri.parse(base);
        return home.getHost() != null && home.getHost().equals(uri.getHost())
            && home.getPort() == uri.getPort() && String.valueOf(home.getScheme()).equals(uri.getScheme());
    }

    private void load() {
        offline.setVisibility(android.view.View.GONE);
        web.setVisibility(android.view.View.VISIBLE);
        web.loadUrl(base + PATH);
    }

    private void leave(String dest) {
        try { ctx.startActivity(EmergyChat.appIntent(ctx, dest)); } catch (Exception ignored) {}
        if (onLeave != null) onLeave.run();
    }

    /** Put the keyboard's focus into the page, so tapping the field types straight away. */
    void focusInput() {
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.requestFocus();
    }

    void shown() {
        EmergyChat.chatVisible = true;
        EmergyChat.onNewMessage = refresh;
        refresh.run();
    }

    void hidden() {
        if (EmergyChat.onNewMessage == refresh) {
            EmergyChat.chatVisible = false;
            EmergyChat.onNewMessage = null;
        }
    }

    void destroy() {
        hidden();
        gone = true;
        root.removeAllViews();
        web.destroy();
    }

    private class Bridge {
        @JavascriptInterface
        public String takePending() { return EmergyChat.takePending(ctx); }

        @JavascriptInterface
        public boolean isPanel() { return panel; }

        @JavascriptInterface
        public void openApp(final String dest) {
            main.post(() -> { if (!gone) leave(dest); });
        }

        @JavascriptInterface
        public void close() {
            main.post(() -> { if (!gone && onLeave != null) onLeave.run(); });
        }
    }
}
