#!/usr/bin/env python3
# v3
"""
Patch the kiwi-health-capacitor-health-connect module's build.gradle so it
compiles with JVM target 17.

Problem: capacitor-android requires JDK 21 (hardcodes VERSION_21), but the
Kotlin plugin bundled with kiwi-health is too old to support jvmTarget = 21.
AGP 8.x also auto-propagates compileOptions sourceCompatibility → Kotlin
jvmTarget, so we must patch BOTH compileOptions AND kotlinOptions.

In Capacitor 8, plugins are NOT copied to android/ — they are included via
Gradle includeBuild() pointing to node_modules/<pkg>/android/.
Must run AFTER `cap sync android`.
"""

import glob
import os
import re
import sys

# In Capacitor 8, plugins live in node_modules and are included via includeBuild
patterns = [
    # Capacitor 8: plugin code stays in node_modules
    "node_modules/@kiwi-health/capacitor-health-connect/android/build.gradle",
    "node_modules/@kiwi-health/*/android/build.gradle",
    # Capacitor <8 fallback: plugin copied to android/
    "android/kiwi-health-*/build.gradle",
    "android/*health-connect*/build.gradle",
    "android/*kiwi*/build.gradle",
]

found = []
for p in patterns:
    found.extend(glob.glob(p))

# Fallback: walk node_modules for kiwi/health-connect android dirs
if not found:
    for root, dirs, files in os.walk("node_modules"):
        if any(k in root.lower() for k in ["kiwi", "health-connect", "healthconnect"]):
            if "android" in root and "build.gradle" in files:
                found.append(os.path.join(root, "build.gradle"))
        # Don't walk too deep
        depth = root.count(os.sep)
        if depth > 5:
            dirs.clear()

# Fallback: walk android/ looking for kiwi or health-connect dirs (old Capacitor)
if not found:
    for root, dirs, files in os.walk("android"):
        if any(k in root.lower() for k in ["kiwi", "health-connect", "healthconnect"]):
            for f in files:
                if f == "build.gradle":
                    found.append(os.path.join(root, f))

if not found:
    print("⚠️  kiwi-health build.gradle not found — listing search locations:")
    print("  node_modules/@kiwi-health/ contents:")
    kiwi_dir = "node_modules/@kiwi-health"
    if os.path.exists(kiwi_dir):
        for item in os.listdir(kiwi_dir):
            print(f"    {kiwi_dir}/{item}/")
    else:
        print(f"    (directory not found: {kiwi_dir})")
    print("  android/ top-level contents:")
    for root, dirs, files in os.walk("android"):
        depth = root.replace("android", "").count(os.sep)
        if depth < 2:
            print(f"    {root}/")
    sys.exit(0)  # non-fatal: build will show the real error

for path in found:
    with open(path) as f:
        content = f.read()

    original = content

    # 1. Replace any jvmTarget = "21" or jvmTarget = '21' → "17"
    content = re.sub(r'(jvmTarget\s*=\s*)["\']?21["\']?', r'\g<1>"17"', content)

    # 2. Replace Java 21 compat in compileOptions (AGP propagates this to Kotlin jvmTarget)
    content = content.replace("VERSION_21", "VERSION_17")

    # 3. If no kotlinOptions block exists at all, inject one before compileOptions
    if "kotlinOptions" not in content:
        if "compileOptions {" in content:
            content = content.replace(
                "compileOptions {",
                'kotlinOptions { jvmTarget = "17" }\n    compileOptions {',
                1,
            )
        elif "android {" in content:
            content = content.replace(
                "android {",
                'android {\n    kotlinOptions { jvmTarget = "17" }',
                1,
            )
        else:
            content += '\n// CI patch\nandroid { kotlinOptions { jvmTarget = "17" } }\n'

    if content == original:
        print(f"ℹ️  {path}: no changes needed (already targeting ≤17?)")
    else:
        with open(path, "w") as f:
            f.write(content)
        print(f"✓ Patched {path}: forced Kotlin jvmTarget=17, compileOptions VERSION_17")

# ── Patch the plugin's Kotlin ─────────────────────────────────────────────────
#
# 1. Permissions. The plugin turns Health Connect's contract into an Intent and
#    starts it with startActivityForResult. On Android 14+ that contract is the
#    runtime-permission one, whose Intent only works through an
#    ActivityResultLauncher, so no prompt ever appeared. A launcher registered
#    in load() handles both Android versions. The answer is read back from
#    Health Connect itself rather than from the result.
# 2. Every coroutine rejects on failure. Upstream has no catch, so a quota or
#    security error crashed the app or left the JS promise hanging.
# 3. readHeartRateMinutes folds heart-rate samples into per-minute averages on
#    the native side. A watch can write tens of thousands of samples a day,
#    far too many to hand across the bridge one by one.

kiwi_kt = glob.glob("node_modules/@kiwi-health/capacitor-health-connect/android/src/**/HealthConnectPlugin.kt", recursive=True)
if not kiwi_kt:
    sys.exit("ERROR: HealthConnectPlugin.kt not found; cannot patch Health Connect permissions")
with open(kiwi_kt[0]) as f:
    kt = f.read()

def kt_swap(old, new):
    global kt
    if old not in kt:
        sys.exit("ERROR: HealthConnectPlugin.kt changed upstream; cannot find: " + old.strip()[:80])
    kt = kt.replace(old, new, 1)

if "ehPermissionLauncher" not in kt:
    kt = kt.replace("this.activity.lifecycleScope.launch {", "ehLaunch(call) {")
    kt_swap("} while (pageToken != null)", "} while (!pageToken.isNullOrEmpty())")
    kt_swap(
        """        val intent = permissionContract.createIntent(
            this.context,
            readPermissions + writePermissions
        )

        startActivityForResult(call, intent, "handleRequestPermission")
""",
        """        val wanted = readPermissions + writePermissions
        ehLaunch(call) {
            val granted = healthConnectClient.permissionController.getGrantedPermissions()
            if (granted.containsAll(wanted)) {
                ehResolvePermissions(call, granted, wanted)
            } else {
                ehPending?.reject("Superseded by a newer permission request")
                ehPending = call
                ehWanted = wanted
                try {
                    ehPermissionLauncher.launch(wanted)
                } catch (e: Exception) {
                    ehPending = null
                    throw e
                }
            }
        }
""")
    kt_swap("    @PluginMethod\n    fun checkAvailability(", """    private lateinit var ehPermissionLauncher: androidx.activity.result.ActivityResultLauncher<Set<String>>
    private var ehPending: PluginCall? = null
    private var ehWanted: Set<String> = emptySet()

    override fun load() {
        ehPermissionLauncher = this.activity.activityResultRegistry.register(
            "eh-health-connect-permissions", permissionContract
        ) {
            val call = ehPending
            ehPending = null
            if (call != null) {
                val wanted = ehWanted
                ehLaunch(call) {
                    ehResolvePermissions(call, healthConnectClient.permissionController.getGrantedPermissions(), wanted)
                }
            }
        }
    }

    override fun handleOnDestroy() {
        if (::ehPermissionLauncher.isInitialized) ehPermissionLauncher.unregister()
        super.handleOnDestroy()
    }

    private fun ehLaunch(call: PluginCall, block: suspend () -> Unit) {
        this.activity.lifecycleScope.launch {
            try {
                block()
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                call.reject(e.message ?: "Health Connect request failed")
            }
        }
    }

    private fun ehResolvePermissions(call: PluginCall, granted: Set<String>, wanted: Set<String>) {
        call.resolve(JSObject().apply {
            put("grantedPermissions", JSArray(granted))
            put("hasAllPermissions", granted.containsAll(wanted))
        })
    }

    /** Tells the web code this APK carries the patched plugin. */
    @PluginMethod
    fun ehCapabilities(call: PluginCall) {
        call.resolve(JSObject().apply { put("version", 3) })
    }

    /** Per-minute average heart rate: minutes[i] (epoch minutes) -> bpm[i]. */
    @PluginMethod
    fun readHeartRateMinutes(call: PluginCall) {
        ehLaunch(call) {
            val sums = HashMap<Long, LongArray>()
            val range = call.data.getTimeRangeFilter("timeRangeFilter")
            var pageToken: String? = null
            do {
                val result = healthConnectClient.readRecords(ReadRecordsRequest(
                    recordType = HeartRateRecord::class,
                    timeRangeFilter = range,
                    pageSize = 1000,
                    pageToken = pageToken,
                ))
                for (record in result.records) for (s in record.samples) {
                    if (s.beatsPerMinute < 25 || s.beatsPerMinute > 240) continue
                    val acc = sums.getOrPut(s.time.epochSecond / 60) { LongArray(2) }
                    acc[0] = acc[0] + s.beatsPerMinute
                    acc[1] = acc[1] + 1L
                }
                pageToken = result.pageToken
            } while (!pageToken.isNullOrEmpty())
            val minutes = JSONArray()
            val bpm = JSONArray()
            for (m in sums.keys.sorted()) {
                val acc = sums[m]!!
                minutes.put(m)
                bpm.put(Math.round(acc[0].toDouble() / acc[1]))
            }
            call.resolve(JSObject().apply {
                put("minutes", minutes)
                put("bpm", bpm)
            })
        }
    }

    @PluginMethod
    fun checkAvailability(""")
    with open(kiwi_kt[0], "w") as f:
        f.write(kt)
    print("✓ Patched HealthConnectPlugin.kt: permission launcher, error handling, heart-rate minutes")

# ── Add androidx.browser for Chrome Custom Tabs ───────────────────────────────
app_build_gradle_path = "android/app/build.gradle"
with open(app_build_gradle_path) as f:
    bg_content = f.read()

if "androidx.browser" not in bg_content:
    bg_content = bg_content.replace(
        "dependencies {",
        "dependencies {\n    implementation 'androidx.browser:browser:1.8.0'",
        1,
    )
    with open(app_build_gradle_path, "w") as f:
        f.write(bg_content)
    print("✓ Added androidx.browser:browser:1.8.0 for Chrome Custom Tabs")
else:
    print("ℹ️  androidx.browser already in build.gradle")

# ── Patch MainActivity ────────────────────────────────────────────────────────
#
# The Capacitor template generates a Java MainActivity (empty BridgeActivity subclass).
# We replace it with a Java file (NOT Kotlin) because the root build.gradle has no
# Kotlin classpath entry — any .kt file in the app module is silently skipped by the
# Java compiler, leaving the APK without a MainActivity class and causing an instant
# ActivityNotFoundException crash on launch.
#
# OAuth flow (physical Android phone):
#   1. JS calls EhAuthBridge.openSignIn(key) — stores key in mPendingAuthKey,
#      opens Chrome Custom Tab at /mobile-signin?auth_key=UUID.
#   2. Chrome Custom Tab handles Google OAuth (Google blocks plain WebView OAuth).
#   3. After OAuth, Auth.js redirects Chrome to /dashboard (not to the bridge route).
#   4. onResume() fires when app returns to foreground (Chrome tab closes or user
#      switches back). redeemPendingAuthKey() loads /api/mobile-set-cookie?key=UUID
#      in the native WebView, which sets the session cookie (200 + Set-Cookie) and
#      JS-redirects to /dashboard.

main_activity_dir = None
for root, dirs, files in os.walk("android/app/src/main/java"):
    if "MainActivity.java" in files or "MainActivity.kt" in files:
        main_activity_dir = root
        break

if not main_activity_dir:
    print("WARNING: MainActivity not found — skipping patch")
else:
    java_root = "android/app/src/main/java/"
    pkg = main_activity_dir.replace(java_root, "").replace(os.sep, ".")

    # Remove any stale .kt that would be silently ignored and confuse the build.
    stale_kt = os.path.join(main_activity_dir, "MainActivity.kt")
    if os.path.exists(stale_kt):
        os.remove(stale_kt)
        print(f"✓ Removed stale {stale_kt}")

    main_activity_java = os.path.join(main_activity_dir, "MainActivity.java")
    content = (
        "package " + pkg + ";\n\n"
        "import android.content.Intent;\n"
        "import android.net.Uri;\n"
        "import android.os.Bundle;\n"
        "import android.webkit.JavascriptInterface;\n"
        "import android.webkit.WebResourceRequest;\n"
        "import android.webkit.WebSettings;\n"
        "import android.webkit.WebView;\n"
        "import androidx.browser.customtabs.CustomTabsIntent;\n"
        "import com.getcapacitor.BridgeActivity;\n"
        "import com.getcapacitor.BridgeWebViewClient;\n\n"
        "public class MainActivity extends BridgeActivity {\n\n"
        "    private boolean bridgeSetUp = false;\n"
        "    // Set by openSignIn(); redeemed in onResume() once app returns to foreground.\n"
        "    private volatile String mPendingAuthKey = null;\n\n"
        "    // Where a widget or launcher shortcut asked us to land.\n"
        "    private volatile String mPendingDest = null;\n\n"
        "    private class EhAuthBridge {\n"
        "        @JavascriptInterface\n"
        "        public void openSignIn(final String key) {\n"
        "            if (key == null || key.isEmpty()) return;\n"
        "            mPendingAuthKey = key;\n"
        "            runOnUiThread(new Runnable() {\n"
        "                @Override public void run() {\n"
        "                    Uri signInUri = Uri.parse(\n"
        "                        \"https://emergenthealth.vercel.app/mobile-signin?auth_key=\"\n"
        "                        + Uri.encode(key));\n"
        "                    new CustomTabsIntent.Builder().build()\n"
        "                        .launchUrl(MainActivity.this, signInUri);\n"
        "                    try {\n"
        "                        bridge.getWebView().loadUrl(\n"
        "                            \"https://emergenthealth.vercel.app/mobile-wait?auth_key=\"\n"
        "                            + Uri.encode(key));\n"
        "                    } catch (Exception ignored) {}\n"
        "                }\n"
        "            });\n"
        "        }\n"
        "    }\n\n"
        "    // Screen-time bridge — reads UsageStatsManager. Requires the user to grant\n"
        "    // Usage Access (special permission) via openSettings(). All methods are\n"
        "    // fully qualified to avoid touching the import block.\n"
        "    private class EhUsage {\n"
        "        @JavascriptInterface\n"
        "        public boolean hasPermission() {\n"
        "            try {\n"
        "                android.app.AppOpsManager appOps = (android.app.AppOpsManager) getSystemService(android.content.Context.APP_OPS_SERVICE);\n"
        "                int mode = appOps.checkOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), getPackageName());\n"
        "                return mode == android.app.AppOpsManager.MODE_ALLOWED;\n"
        "            } catch (Exception e) { return false; }\n"
        "        }\n\n"
        "        @JavascriptInterface\n"
        "        public void openSettings() {\n"
        "            try {\n"
        "                Intent intent = new Intent(android.provider.Settings.ACTION_USAGE_ACCESS_SETTINGS);\n"
        "                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);\n"
        "                startActivity(intent);\n"
        "            } catch (Exception ignored) {}\n"
        "        }\n\n"
        "        @JavascriptInterface\n"
        "        public String getToday() {\n"
        "            try {\n"
        "                android.app.usage.UsageStatsManager usm = (android.app.usage.UsageStatsManager) getSystemService(android.content.Context.USAGE_STATS_SERVICE);\n"
        "                if (usm == null) return \"{\\\"hasPermission\\\":false}\";\n"
        "                java.util.Calendar cal = java.util.Calendar.getInstance();\n"
        "                cal.set(java.util.Calendar.HOUR_OF_DAY, 0);\n"
        "                cal.set(java.util.Calendar.MINUTE, 0);\n"
        "                cal.set(java.util.Calendar.SECOND, 0);\n"
        "                cal.set(java.util.Calendar.MILLISECOND, 0);\n"
        "                long start = cal.getTimeInMillis();\n"
        "                long end = System.currentTimeMillis();\n"
        "                android.app.usage.UsageEvents events = usm.queryEvents(start, end);\n"
        "                long totalMs = 0; long lastFg = -1; long firstFg = -1;\n"
        "                android.app.usage.UsageEvents.Event ev = new android.app.usage.UsageEvents.Event();\n"
        "                while (events != null && events.hasNextEvent()) {\n"
        "                    events.getNextEvent(ev);\n"
        "                    int t = ev.getEventType();\n"
        "                    if (t == android.app.usage.UsageEvents.Event.MOVE_TO_FOREGROUND) {\n"
        "                        lastFg = ev.getTimeStamp();\n"
        "                        if (firstFg < 0) firstFg = ev.getTimeStamp();\n"
        "                    } else if (t == android.app.usage.UsageEvents.Event.MOVE_TO_BACKGROUND) {\n"
        "                        if (lastFg > 0) { totalMs += (ev.getTimeStamp() - lastFg); lastFg = -1; }\n"
        "                    }\n"
        "                }\n"
        "                if (lastFg > 0) totalMs += (end - lastFg);\n"
        "                int totalMin = (int)(totalMs / 60000);\n"
        "                int firstMin = firstFg > 0 ? (int)((firstFg - start) / 60000) : -1;\n"
        "                return \"{\\\"hasPermission\\\":\" + hasPermission() + \",\\\"totalMin\\\":\" + totalMin + \",\\\"firstUnlockMin\\\":\" + firstMin + \"}\";\n"
        "            } catch (Exception e) { return \"{\\\"hasPermission\\\":false}\"; }\n"
        "        }\n"
        "    }\n\n"
        "    // Printing. window.print() exists on the WebView's window object and\n"
        "    // does absolutely nothing — there is no print stack behind it, the way\n"
        "    // SpeechRecognition is present but inert. The health report's\n"
        "    // \"Print / Save as PDF\" button therefore did nothing at all on the\n"
        "    // phone. PrintManager drives the same WebView through Android's own\n"
        "    // print dialog, which offers Save as PDF alongside real printers.\n"
        "    private class EhPrint {\n"
        "        @JavascriptInterface\n"
        "        public boolean isAvailable() { return true; }\n\n"
        "        @JavascriptInterface\n"
        "        public void print(final String documentName) {\n"
        "            runOnUiThread(new Runnable() {\n"
        "                @Override public void run() {\n"
        "                    try {\n"
        "                        WebView wv = bridge.getWebView();\n"
        "                        if (wv == null) return;\n"
        "                        String name = (documentName == null || documentName.isEmpty())\n"
        "                            ? \"Emergenthealth\" : documentName;\n"
        "                        android.print.PrintManager pm = (android.print.PrintManager)\n"
        "                            getSystemService(android.content.Context.PRINT_SERVICE);\n"
        "                        if (pm == null) return;\n"
        "                        android.print.PrintDocumentAdapter adapter =\n"
        "                            wv.createPrintDocumentAdapter(name);\n"
        "                        pm.print(name, adapter,\n"
        "                            new android.print.PrintAttributes.Builder().build());\n"
        "                    } catch (Exception ignored) {}\n"
        "                }\n"
        "            });\n"
        "        }\n"
        "    }\n\n"
        "    // Home-screen widgets. They read their credentials out of\n"
        "    // SharedPreferences and otherwise only redraw on their own slow tick,\n"
        "    // so a freshly linked widget could sit dead for half an hour. Providers\n"
        "    // are found through the package manager rather than named directly:\n"
        "    // MainActivity is generated here, the widgets are copied in by a\n"
        "    // separate script, and a compile-time reference would couple the two.\n"
        "    private class EhWidgets {\n"
        "        @JavascriptInterface\n"
        "        public void refresh() { refreshAllWidgets(); }\n"
        "    }\n\n"
        "    private void refreshAllWidgets() {\n"
        "        try {\n"
        "            android.appwidget.AppWidgetManager mgr =\n"
        "                android.appwidget.AppWidgetManager.getInstance(this);\n"
        "            if (mgr == null) return;\n"
        "            for (android.appwidget.AppWidgetProviderInfo info :\n"
        "                    mgr.getInstalledProvidersForPackage(getPackageName(), null)) {\n"
        "                int[] ids = mgr.getAppWidgetIds(info.provider);\n"
        "                if (ids == null || ids.length == 0) continue;\n"
        "                Intent update = new Intent(\n"
        "                    android.appwidget.AppWidgetManager.ACTION_APPWIDGET_UPDATE);\n"
        "                update.setComponent(info.provider);\n"
        "                update.putExtra(\n"
        "                    android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);\n"
        "                sendBroadcast(update);\n"
        "            }\n"
        "        } catch (Exception ignored) {}\n"
        "    }\n\n"
        "    // Downloads. A WebView with no DownloadListener does nothing at all\n"
        "    // when a link with a download attribute is tapped, or when a response\n"
        "    // comes back as Content-Disposition: attachment — no file, no error, no\n"
        "    // console warning. Capacitor does not install one, so every export in\n"
        "    // Settings, including the full JSON backup, was inert on the phone.\n"
        "    // DownloadManager does the fetching; the session cookie has to be\n"
        "    // carried across by hand or the request comes back as the sign-in page.\n"
        "    private void setupDownloadListener(WebView wv) {\n"
        "        wv.setDownloadListener(new android.webkit.DownloadListener() {\n"
        "            @Override\n"
        "            public void onDownloadStart(String url, String userAgent,\n"
        "                    String contentDisposition, String mimeType, long contentLength) {\n"
        "                try {\n"
        "                    String name = android.webkit.URLUtil.guessFileName(\n"
        "                        url, contentDisposition, mimeType);\n"
        "                    android.app.DownloadManager.Request req =\n"
        "                        new android.app.DownloadManager.Request(Uri.parse(url));\n"
        "                    // setMimeType overrides what the server said, so hand it a\n"
        "                    // bare type — a charset parameter riding along has no\n"
        "                    // business in DownloadManager's content type.\n"
        "                    if (mimeType != null) {\n"
        "                        int semi = mimeType.indexOf(';');\n"
        "                        req.setMimeType(semi > 0 ? mimeType.substring(0, semi).trim() : mimeType.trim());\n"
        "                    }\n"
        "                    req.setTitle(name);\n"
        "                    req.setDescription(\"Emergenthealth export\");\n"
        "                    req.addRequestHeader(\"User-Agent\", userAgent);\n"
        "                    String cookie = android.webkit.CookieManager.getInstance().getCookie(url);\n"
        "                    if (cookie != null) req.addRequestHeader(\"Cookie\", cookie);\n"
        "                    req.setNotificationVisibility(android.app.DownloadManager.Request\n"
        "                        .VISIBILITY_VISIBLE_NOTIFY_COMPLETED);\n"
        "                    try {\n"
        "                        req.setDestinationInExternalPublicDir(\n"
        "                            android.os.Environment.DIRECTORY_DOWNLOADS, name);\n"
        "                    } catch (Exception publicDirDenied) {\n"
        "                        // Pre-scoped-storage devices can refuse the public\n"
        "                        // Downloads folder without WRITE_EXTERNAL_STORAGE. A file\n"
        "                        // in the app's own folder beats no file at all, and beats\n"
        "                        // asking Play for a permission modern Android ignores.\n"
        "                        req.setDestinationInExternalFilesDir(MainActivity.this,\n"
        "                            android.os.Environment.DIRECTORY_DOWNLOADS, name);\n"
        "                    }\n"
        "                    android.app.DownloadManager dm = (android.app.DownloadManager)\n"
        "                        getSystemService(android.content.Context.DOWNLOAD_SERVICE);\n"
        "                    if (dm == null) return;\n"
        "                    dm.enqueue(req);\n"
        "                    android.widget.Toast.makeText(MainActivity.this,\n"
        "                        \"Downloading \" + name, android.widget.Toast.LENGTH_SHORT).show();\n"
        "                } catch (Exception e) {\n"
        "                    android.widget.Toast.makeText(MainActivity.this,\n"
        "                        \"Download failed\", android.widget.Toast.LENGTH_SHORT).show();\n"
        "                }\n"
        "            }\n"
        "        });\n"
        "    }\n\n"
        "    private void setupBridgeHooks() {\n"
        "        if (bridgeSetUp) return;\n"
        "        try {\n"
        "            WebView wv = bridge.getWebView();\n"
        "            if (wv == null) return;\n"
        "            wv.addJavascriptInterface(new EhAuthBridge(), \"EhAuthBridge\");\n"
        "            wv.addJavascriptInterface(new EhUsage(), \"EhUsage\");\n"
        "            wv.addJavascriptInterface(new EhPrint(), \"EhPrint\");\n"
        "            wv.addJavascriptInterface(new EhWidgets(), \"EhWidgets\");\n"
        "            setupDownloadListener(wv);\n"
        "            wv.setWebViewClient(new BridgeWebViewClient(bridge) {\n"
        "                @Override\n"
        "                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {\n"
        "                    Uri uri = request.getUrl();\n"
        "                    String host = uri.getHost();\n"
        "                    String path = uri.getPath();\n\n"
        "                    // Capture the auth key natively. It used to be set only by\n"
        "                    // EhAuthBridge.openSignIn, so whenever the JavaScript interface\n"
        "                    // was unavailable — it is not visible to a page that loaded\n"
        "                    // before addJavascriptInterface ran — the web fallback navigated\n"
        "                    // here and the native side never learned the key, leaving\n"
        "                    // redeemPendingAuthKey with nothing to redeem on resume. Sign-in\n"
        "                    // then failed silently. Reading it off the URL makes the handoff\n"
        "                    // work whether or not the bridge is present.\n"
        "                    if (path != null && path.startsWith(\"/mobile-signin\")) {\n"
        "                        String k = uri.getQueryParameter(\"auth_key\");\n"
        "                        if (k != null && !k.isEmpty()) mPendingAuthKey = k;\n"
        "                    }\n\n"
        "                    // Safety net: if Google OAuth somehow reaches the WebView, open Chrome.\n"
        "                    if (\"accounts.google.com\".equals(host)\n"
        "                            || (host != null && host.endsWith(\".google.com\"))) {\n"
        "                        new CustomTabsIntent.Builder().build()\n"
        "                            .launchUrl(MainActivity.this, request.getUrl());\n"
        "                        return true;\n"
        "                    }\n\n"
        "                    return super.shouldOverrideUrlLoading(view, request);\n"
        "                }\n"
        "            });\n"
        "            bridgeSetUp = true;\n"
        "        } catch (Exception ignored) {}\n"
        "    }\n\n"
        "    // Called from onResume(). Loads /api/mobile-set-cookie in the WebView so\n"
        "    // the session cookie is planted the moment the app returns to the foreground\n"
        "    // after Chrome Custom Tab OAuth completes — regardless of whether the\n"
        "    // intent:// URI fired or the user simply closed the Chrome tab manually.\n"
        "    private void redeemPendingAuthKey() {\n"
        "        if (mPendingAuthKey == null) return;\n"
        "        WebView wv;\n"
        "        try { wv = bridge.getWebView(); } catch (Exception e) { return; }\n"
        "        if (wv == null) return;\n"
        "        final String key = mPendingAuthKey;\n"
        "        mPendingAuthKey = null;\n"
        "        wv.post(new Runnable() {\n"
        "            @Override public void run() {\n"
        "                wv.loadUrl(\n"
        "                    \"https://emergenthealth.vercel.app/api/mobile-set-cookie?key=\"\n"
        "                    + Uri.encode(key));\n"
        "            }\n"
        "        });\n"
        "    }\n\n"
        "    // A widget or shortcut can name the screen it belongs to. Only a path is\n"
        "    // ever accepted, never a URL: this WebView holds a signed-in session, so\n"
        "    // letting another app hand it an arbitrary destination would hand over the\n"
        "    // session with it. A leading // is rejected too — that is protocol-relative\n"
        "    // and would leave the origin just as surely as https:// would.\n"
        "    private static String safeDest(Intent intent) {\n"
        "        if (intent == null) return null;\n"
        "        String dest = intent.getStringExtra(\"eh_dest\");\n"
        "        if (dest == null || dest.length() < 2) return null;\n"
        "        if (dest.charAt(0) != '/' || dest.charAt(1) == '/') return null;\n"
        "        if (dest.indexOf('\\\\') >= 0) return null;\n"
        "        return dest;\n"
        "    }\n\n"
        "    // Posted rather than called straight out of onCreate: Capacitor starts its\n"
        "    // own load of server.url inside super.onCreate(), and a loadUrl issued in\n"
        "    // the same pass would be the one that loses. Posting puts ours after it.\n"
        "    private void navigatePendingDest() {\n"
        "        final String dest = mPendingDest;\n"
        "        if (dest == null) return;\n"
        "        mPendingDest = null;\n"
        "        try {\n"
        "            final WebView wv = bridge.getWebView();\n"
        "            if (wv == null) return;\n"
        "            wv.post(new Runnable() {\n"
        "                @Override public void run() {\n"
        "                    wv.loadUrl(\"https://emergenthealth.vercel.app\" + dest);\n"
        "                }\n"
        "            });\n"
        "        } catch (Exception ignored) {}\n"
        "    }\n\n"
        "    @Override\n"
        "    public void onCreate(Bundle savedInstanceState) {\n"
        "        // Registered before super.onCreate(): Capacitor builds its\n"
        "        // bridge there, and a plugin registered afterwards is simply\n"
        "        // not in it.\n"
        "        registerPlugin(EmergyBubblePlugin.class);\n"
        "        super.onCreate(savedInstanceState);\n"
        "        setupBridgeHooks();\n"
        "        configureWebViewViewport();\n"
        "        mPendingDest = safeDest(getIntent());\n"
        "        navigatePendingDest();\n"
        "    }\n\n"
        "    // The web app scales its layout via the viewport <meta> tag (width=N) instead\n"
        "    // of CSS zoom, to avoid a WebView bug where CSS zoom<1 on a tall page paints\n"
        "    // part of the screen black. That only visually scales the page down (instead of\n"
        "    // just widening the layout and requiring horizontal scroll) if the WebView has\n"
        "    // wide-viewport + overview-mode enabled — off by default on Capacitor's WebView.\n"
        "    private void configureWebViewViewport() {\n"
        "        try {\n"
        "            WebView wv = bridge.getWebView();\n"
        "            if (wv == null) return;\n"
        "            WebSettings ws = wv.getSettings();\n"
        "            ws.setUseWideViewPort(true);\n"
        "            ws.setLoadWithOverviewMode(true);\n"
        "        } catch (Exception ignored) {}\n"
        "    }\n\n"
        "    @Override\n"
        "    public void onStart() {\n"
        "        super.onStart();\n"
        "        setupBridgeHooks();\n"
        "    }\n\n"
        "    @Override\n"
        "    public void onResume() {\n"
        "        super.onResume();\n"
        "        setupBridgeHooks();\n"
        "        redeemPendingAuthKey();\n"
        "    }\n\n"
        "    @Override\n"
        "    public void onPause() {\n"
        "        super.onPause();\n"
        "        refreshAllWidgets();\n"
        "    }\n\n"
        "    @Override\n"
        "    public void onNewIntent(Intent intent) {\n"
        "        super.onNewIntent(intent);\n"
        "        setIntent(intent);\n"
        "        handleAuthIntent(intent);\n"
        "        mPendingDest = safeDest(intent);\n"
        "        navigatePendingDest();\n"
        "    }\n\n"
        "    private void handleAuthIntent(Intent intent) {\n"
        "        if (intent == null) return;\n"
        "        Uri data = intent.getData();\n"
        "        if (data == null || !\"emergenthealth\".equals(data.getScheme())) return;\n"
        "        String key = data.getQueryParameter(\"key\");\n"
        "        if (key == null || key.isEmpty()) return;\n"
        "        mPendingAuthKey = null;\n"
        "        try {\n"
        "            bridge.getWebView().post(new Runnable() {\n"
        "                @Override public void run() {\n"
        "                    bridge.getWebView().loadUrl(\n"
        "                        \"https://emergenthealth.vercel.app/api/mobile-set-cookie?key=\"\n"
        "                        + Uri.encode(key));\n"
        "                }\n"
        "            });\n"
        "        } catch (Exception ignored) {}\n"
        "    }\n"
        "}\n"
    )
    # The sign-in hand-off opens the server's own pages, so it follows the
    # address the APK is built for (docs/self-hosting.md).
    app_url = (os.environ.get("NEXT_PUBLIC_APP_URL") or "https://emergenthealth.vercel.app").rstrip("/")
    content = content.replace("https://emergenthealth.vercel.app", app_url)
    with open(main_activity_java, "w") as f:
        f.write(content)
    print(f"✓ {main_activity_java}: Java BridgeActivity with Custom Tab OAuth intercept")
