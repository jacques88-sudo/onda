package io.github.jacques88sudo.onda;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Shows the site of Onda and lends it what only an app can do. */
public final class MainActivity extends Activity {
    private static final int ASK_MUSIC = 1;
    private static final int PICK_FILES = 2;
    private static final Uri SITE = Uri.parse(BuildConfig.SITE);

    private FrameLayout frame;
    private WebView web;
    private Library library;
    private Playback playback;
    private Downloads downloads;
    private ValueCallback<Uri[]> picking;
    /** Android shows its request only a couple of times: after that the way is the settings. */
    private boolean asked;
    /** Sent by another app, until the site takes it. */
    private String shared = "";

    /** Only the site of Onda is shown here, and only it can reach the phone. */
    static boolean ours(Uri url) {
        return SITE.getScheme().equals(url.getScheme())
                && SITE.getEncodedAuthority().equals(url.getEncodedAuthority())
                && url.getPath() != null
                && url.getPath().startsWith(SITE.getPath());
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        library = new Library(getApplicationContext());
        downloads = new Downloads(getContentResolver());
        playback =
                new Playback(
                        getApplicationContext(),
                        new Playback.Remote() {
                            @Override
                            public void press(String action, double value) {
                                MainActivity.this.press(action, value);
                            }

                            @Override
                            public void note(String what) {
                                run("window.ondaNote?.(" + JSONObject.quote(what) + ")");
                            }
                        });

        frame = new FrameLayout(this);
        getWindow().setDecorFitsSystemWindows(false);
        frame.setOnApplyWindowInsetsListener(
                (view, insets) -> {
                    Insets room =
                            insets.getInsets(
                                    WindowInsets.Type.systemBars()
                                            | WindowInsets.Type.displayCutout()
                                            | WindowInsets.Type.ime());
                    view.setPadding(room.left, room.top, room.right, room.bottom);
                    return WindowInsets.CONSUMED;
                });
        setContentView(frame);
        paint();

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        ServiceWorkerController.getInstance()
                .setServiceWorkerClient(
                        new ServiceWorkerClient() {
                            @Override
                            public WebResourceResponse shouldInterceptRequest(
                                    WebResourceRequest request) {
                                return library.answer(request);
                            }
                        });
        // After a rotation or a restart the same text would arrive twice.
        if (state == null) receive(getIntent());
        ShazamListener.news = () -> run("window.dispatchEvent(new Event('onda:heard'))");
        show();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receive(intent);
    }

    /** Keeps what "Condividi" of another app sends, and tells the site. */
    private void receive(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null || text.isBlank()) return;
        synchronized (this) {
            shared = text.length() > 20000 ? text.substring(0, 20000) : text;
        }
        run("window.dispatchEvent(new Event('onda:shared'))");
    }

    private synchronized String takeShared() {
        String text = shared;
        shared = "";
        return text;
    }

    private void show() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.ground));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setTextZoom(100);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Files());
        web.addJavascriptInterface(new Bridge(), "OndaNative");
        frame.addView(web);
        web.loadUrl(BuildConfig.SITE);
    }

    /** Follows the light or dark look of the phone around the page. */
    private void paint() {
        frame.setBackgroundColor(getColor(R.color.ground));
        boolean night =
                (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                        == Configuration.UI_MODE_NIGHT_YES;
        int dark =
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        getWindow().getDecorView().getWindowInsetsController()
                .setSystemBarsAppearance(night ? 0 : dark, dark);
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        paint();
    }

    /** Hands a button pressed outside the app over to the site. */
    private void press(String action, double value) {
        if (BuildConfig.DEBUG) Log.d("Onda", "press " + action);
        run(String.format(Locale.ROOT, "window.ondaMedia?.('%s', %f)", action, value));
    }

    private void run(String script) {
        runOnUiThread(
                () -> {
                    if (web != null) web.evaluateJavascript(script, null);
                });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        // The music goes on, as in any other player.
        else moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        // Closed by Android and not by the listener: the music goes on when it opens again.
        if (!isFinishing()) playback.cut();
        ShazamListener.news = null;
        playback.release();
        if (web != null) {
            frame.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /* ---------- permission ---------- */

    private void askForMusic() {
        if (library.allowed()) {
            allowed(true);
            return;
        }
        if (asked && !shouldShowRequestPermissionRationale(Library.permission())) {
            startActivity(
                    new Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", getPackageName(), null)));
            allowed(false);
            return;
        }
        asked = true;
        requestPermissions(new String[] {Library.permission()}, ASK_MUSIC);
    }

    private void allowed(boolean yes) {
        run("window.dispatchEvent(new CustomEvent('onda:allowed', {detail: " + yes + "}))");
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] answers) {
        if (request != ASK_MUSIC) return;
        allowed(answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED);
    }

    /* ---------- choosing files ---------- */

    private final class Files extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> answer, FileChooserParams asked) {
            if (picking != null) picking.onReceiveValue(null);
            picking = answer;
            List<String> types = new ArrayList<>();
            for (String type : asked.getAcceptTypes()) if (type.contains("/")) types.add(type);
            Intent intent =
                    new Intent(Intent.ACTION_GET_CONTENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(types.size() == 1 ? types.get(0) : "*/*")
                            .putExtra(
                                    Intent.EXTRA_ALLOW_MULTIPLE,
                                    asked.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            if (types.size() > 1) {
                intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
            }
            try {
                startActivityForResult(intent, PICK_FILES);
                return true;
            } catch (ActivityNotFoundException missing) {
                picking = null;
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_FILES || picking == null) return;
        List<Uri> chosen = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData many = data.getClipData();
            if (many != null) {
                for (int i = 0; i < many.getItemCount(); i++) {
                    chosen.add(many.getItemAt(i).getUri());
                }
            } else if (data.getData() != null) {
                chosen.add(data.getData());
            }
        }
        picking.onReceiveValue(chosen.isEmpty() ? null : chosen.toArray(new Uri[0]));
        picking = null;
    }

    /* ---------- pages ---------- */

    private final class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(
                WebView view, WebResourceRequest request) {
            return library.answer(request);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (ours(url)) return false;
            // Anything else opens in the browser, never next to the music.
            if ("https".equals(url.getScheme()) || "http".equals(url.getScheme())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException missing) {
                    // No browser on this phone.
                }
            }
            return true;
        }

        @Override
        public void onReceivedError(
                WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            view.loadDataWithBaseURL(
                    null,
                    "<meta name=viewport content='width=device-width'>"
                            + "<meta name=color-scheme content='light dark'>"
                            + "<body style='font:17px sans-serif;text-align:center;padding:35vh 24px'>"
                            + "<p>La prima volta Onda ha bisogno di Internet.</p>"
                            + "<p><a href='"
                            + BuildConfig.SITE
                            + "'>Riprova</a></p>",
                    "text/html",
                    "utf-8",
                    null);
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // The page ran out of memory: open it again instead of closing the app.
            if (view != web) return true;
            frame.removeView(web);
            web.destroy();
            playback.cut();
            playback.state("none", 0, 0, 1);
            show();
            return true;
        }
    }

    /** A cover no bigger than the lock screen needs: some are huge, and memory is not. */
    private static Bitmap small(byte[] data) {
        BitmapFactory.Options how = new BitmapFactory.Options();
        how.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, how);
        how.inJustDecodeBounds = false;
        how.inSampleSize = 1;
        while (Math.min(how.outWidth, how.outHeight) / how.inSampleSize >= 1024) {
            how.inSampleSize *= 2;
        }
        return BitmapFactory.decodeByteArray(data, 0, data.length, how);
    }

    /** What the site can ask of the phone. */
    private final class Bridge {
        @JavascriptInterface
        public boolean canRead() {
            return library.allowed();
        }

        @JavascriptInterface
        public void askToRead() {
            runOnUiThread(MainActivity.this::askForMusic);
        }

        /** Whether Onda may see the notifications of Shazam. */
        @JavascriptInterface
        public boolean hearing() {
            return ShazamListener.allowed(MainActivity.this);
        }

        /** Opens the switch for it, or the page of Onda among the apps of the phone. */
        @JavascriptInterface
        public void openHearing(boolean about) {
            Intent details =
                    new Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", getPackageName(), null));
            Intent one =
                    new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                            .putExtra(
                                    Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                                    ShazamListener.name(MainActivity.this).flattenToString());
            Intent all = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            runOnUiThread(
                    () -> {
                        for (Intent page : about ? new Intent[] {details} : new Intent[] {one, all}) {
                            try {
                                startActivity(page);
                                return;
                            } catch (ActivityNotFoundException | SecurityException missing) {
                                // Not on this phone: the next one.
                            }
                        }
                    });
        }

        @JavascriptInterface
        public String heard() {
            return ShazamListener.waiting(MainActivity.this);
        }

        @JavascriptInterface
        public void heardDone(int count) {
            ShazamListener.done(MainActivity.this, count);
        }

        @JavascriptInterface
        public String shared() {
            return takeShared();
        }

        /** For the tests only: a car that comes and goes, which the simulated phone has not. */
        @JavascriptInterface
        public void pretend(String what, String name) {
            if (!BuildConfig.DEBUG) return;
            runOnUiThread(
                    () -> {
                        switch (what) {
                            case "found" -> playback.found(name);
                            case "lost" -> playback.lost(name);
                            default -> playback.unplugged();
                        }
                    });
        }

        @JavascriptInterface
        public boolean wasPlaying() {
            return Playback.wasCut();
        }

        @JavascriptInterface
        public void stopped() {
            runOnUiThread(playback::stopped);
        }

        @JavascriptInterface
        public void track(String json) {
            String title = "";
            String artist = "";
            String album = "";
            try {
                if (!json.isEmpty()) {
                    JSONObject about = new JSONObject(json);
                    title = about.optString("title");
                    artist = about.optString("artist");
                    album = about.optString("album");
                }
            } catch (JSONException broken) {
                // Shown without a name.
            }
            String[] names = {title, artist, album};
            runOnUiThread(() -> playback.track(names[0], names[1], names[2]));
        }

        @JavascriptInterface
        public void artwork(String base64) {
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            Bitmap picture = data.length == 0 ? null : small(data);
            runOnUiThread(() -> playback.artwork(picture));
        }

        @JavascriptInterface
        public void state(String state, double position, double duration, double rate) {
            runOnUiThread(() -> playback.state(state, position, duration, rate));
        }

        @JavascriptInterface
        public boolean saveOpen(String name, String type) {
            return downloads.open(name, type);
        }

        @JavascriptInterface
        public boolean saveWrite(String base64) {
            return downloads.write(base64);
        }

        @JavascriptInterface
        public boolean saveClose(boolean whole) {
            return downloads.close(whole);
        }
    }
}
