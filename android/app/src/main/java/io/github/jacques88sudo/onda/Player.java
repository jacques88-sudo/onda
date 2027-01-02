package io.github.jacques88sudo.onda;

import android.Manifest;
import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.ContextThemeWrapper;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The site of Onda, with what only an app can lend it. It does not need the window: the car and
 * the headphones can open it with the phone in a pocket, and the window joins it later.
 */
final class Player {
    static final String CAR = Manifest.permission.BLUETOOTH_CONNECT;
    private static final Uri SITE = Uri.parse(BuildConfig.SITE);

    /** The only one, if there is any. */
    static Player current;

    final Library library;
    private final Mac mac;
    final Playback playback;
    private final Outputs outputs;
    private final Context app;
    private final Context plain;
    private final MutableContextWrapper around;
    private final Downloads downloads;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** Written down as soon as the site can. */
    private final List<String> notes = new ArrayList<>();

    private WebView web;
    private MainActivity activity;
    private ViewGroup frame;
    /** Sent by another app, until the site takes it. */
    private String shared = "";
    /** The playlist whose icon was touched on the home screen, until the site takes it. */
    private String opened = "";
    /** The site has the last song in its hands, and answers the buttons. */
    private boolean ready;
    /** Play was asked before the site was ready. */
    private boolean wanted;
    /** Tells a press from the ones before it. */
    private int presses;

    static Player get(Context context) {
        if (current == null) current = new Player(context.getApplicationContext());
        return current;
    }

    /** Only the site of Onda is shown here, and only it can reach the phone. */
    static boolean ours(Uri url) {
        return SITE.getScheme().equals(url.getScheme())
                && SITE.getEncodedAuthority().equals(url.getEncodedAuthority())
                && url.getPath() != null
                && url.getPath().startsWith(SITE.getPath());
    }

    private Player(Context app) {
        this.app = app;
        plain = new ContextThemeWrapper(app, R.style.Onda);
        around = new MutableContextWrapper(plain);
        mac =
                new Mac(
                        app,
                        about ->
                                run(
                                        "window.dispatchEvent(new CustomEvent('onda:mac', {detail: "
                                                + about
                                                + "}))"));
        library =
                new Library(app, mac, () -> run("window.dispatchEvent(new Event('onda:music'))"));
        downloads = new Downloads(app.getContentResolver());
        playback =
                new Playback(
                        app,
                        new Playback.Remote() {
                            @Override
                            public void press(String action, double value) {
                                Player.this.press(action, value);
                            }

                            @Override
                            public void note(String what) {
                                Player.this.note(what);
                            }
                        });
        outputs =
                new Outputs(app, () -> run("window.dispatchEvent(new Event('onda:output'))"));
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
    }

    /** Without the window, which would be the first to open the site. */
    void start() {
        if (web == null) load();
    }

    private void load() {
        web = new WebView(around);
        web.setBackgroundColor(plain.getColor(R.color.ground));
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
        web.addJavascriptInterface(new Bridge(), "OndaNative");
        if (activity != null) join();
        else size();
        web.loadUrl(BuildConfig.SITE);
    }

    /** True once after a new version was installed over an old one. */
    private boolean updated() {
        SharedPreferences memory = app.getSharedPreferences("app", Context.MODE_PRIVATE);
        try {
            PackageInfo own =
                    app.getPackageManager().getPackageInfo(app.getPackageName(), 0);
            if (memory.getLong("installed", 0) == own.lastUpdateTime) return false;
            memory.edit().putLong("installed", own.lastUpdateTime).apply();
            return own.firstInstallTime != own.lastUpdateTime;
        } catch (PackageManager.NameNotFoundException impossible) {
            return false;
        }
    }

    /** Without a window the page would be drawn for no room at all, and partly stay so. */
    private void size() {
        DisplayMetrics phone = app.getResources().getDisplayMetrics();
        web.measure(
                View.MeasureSpec.makeMeasureSpec(phone.widthPixels, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(phone.heightPixels, View.MeasureSpec.EXACTLY));
        web.layout(0, 0, phone.widthPixels, phone.heightPixels);
    }

    /* ---------- the window ---------- */

    void show(MainActivity activity, ViewGroup frame) {
        this.activity = activity;
        this.frame = frame;
        around.setBaseContext(activity);
        // Drawn inside the window from the start, if there was no reason to open it before.
        if (web == null) load();
        else join();
    }

    private void join() {
        if (web.getParent() instanceof ViewGroup old) old.removeView(web);
        web.setWebChromeClient(activity.new Files());
        frame.addView(web);
        // Born without a window, it may not know yet whether the phone is dark.
        web.dispatchConfigurationChanged(activity.getResources().getConfiguration());
    }

    /** The site is not always told that the window is back. */
    void seen() {
        run("window.dispatchEvent(new Event('onda:seen'))");
    }

    /** The window goes away; the music does not need it. */
    void leave(MainActivity gone) {
        if (activity != gone) return;
        frame.removeView(web);
        web.setWebChromeClient(null);
        around.setBaseContext(plain);
        activity = null;
        frame = null;
    }

    boolean back() {
        if (!web.canGoBack()) return false;
        web.goBack();
        return true;
    }

    /** Keeps what "Condividi" of another app sends, and tells the site. */
    void receive(String text) {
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

    /** Keeps the playlist touched on the home screen, and tells the site. */
    void open(String list) {
        synchronized (this) {
            opened = list;
        }
        run("window.dispatchEvent(new Event('onda:open'))");
    }

    private synchronized String takeOpened() {
        String list = opened;
        opened = "";
        return list;
    }

    void allowed(boolean yes) {
        run("window.dispatchEvent(new CustomEvent('onda:allowed', {detail: " + yes + "}))");
    }

    boolean meetsCar() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                || app.checkSelfPermission(CAR) == PackageManager.PERMISSION_GRANTED;
    }

    void close() {
        main.removeCallbacksAndMessages(null);
        if (frame != null) frame.removeView(web);
        playback.release();
        outputs.release();
        library.close();
        mac.close();
        if (web != null) web.destroy();
        web = null;
        if (current == this) current = null;
    }

    /** Woken up for the music: if none comes, nobody wants to see Onda among the controls. */
    void closeIfUseless() {
        main.postDelayed(
                () -> {
                    if (activity == null && !playback.playing && !playback.heard) close();
                },
                90_000);
    }

    /* ---------- buttons ---------- */

    private void run(String script) {
        main.post(
                () -> {
                    if (web != null) web.evaluateJavascript(script, null);
                });
    }

    private void note(String what) {
        synchronized (this) {
            if (!ready) {
                notes.add(what);
                return;
            }
        }
        run("window.ondaNote?.(" + JSONObject.quote(what) + ")");
    }

    /** The site is about to go on with the last song: true if it has to be heard at once. */
    private synchronized boolean arrived() {
        ready = true;
        for (String what : notes) run("window.ondaNote?.(" + JSONObject.quote(what) + ")");
        notes.clear();
        boolean play = wanted;
        wanted = false;
        return play;
    }

    /** Hands a button pressed outside the app over to the site. */
    private void press(String action, double value) {
        if (BuildConfig.DEBUG) Log.d("Onda", "press " + action);
        boolean play = action.equals("play");
        synchronized (this) {
            if (!ready) {
                if (play) wanted = true;
                else if (action.equals("pause") || action.equals("stop")) wanted = false;
                return;
            }
        }
        int mine = ++presses;
        boolean[] answered = {false};
        String script =
                String.format(Locale.ROOT, "window.ondaMedia?.('%s', %f)", action, value);
        web.evaluateJavascript(script, nothing -> answered[0] = true);
        if (!play) return;
        // After hours in the background the page may be asleep, or have missed the button.
        insist(mine, script, answered, 1);
    }

    /** When, in all, a play button is looked after: 2, 4, 6 and 9 seconds after it. */
    private static final int[] LATER = {2000, 2000, 2000, 3000};

    private void insist(int mine, String script, boolean[] answered, int time) {
        main.postDelayed(
                () -> {
                    if (mine != presses || web == null) return;
                    // Heard, even if the listener has stopped it since.
                    if (playback.playing || playback.started) {
                        if (time > 2 || (time > 1 && answered[0])) {
                            note("la musica è partita entro " + seconds(time) + " s");
                        }
                        return;
                    }
                    // Nobody is to be spoken over.
                    if (playback.onCall()) return;
                    if (time == LATER.length) {
                        note("play senza effetto dopo " + seconds(time) + " s, mi fermo");
                        return;
                    }
                    if (answered[0]) {
                        note("play senza effetto da " + seconds(time) + " s, riprovo");
                        playback.toFront(true);
                        main.postDelayed(
                                () -> {
                                    if (mine == presses
                                            && web != null
                                            && !playback.playing
                                            && !playback.started) {
                                        web.evaluateJavascript(script, null);
                                    }
                                },
                                300);
                    } else if (time == 3) {
                        note("la pagina non risponde, la riapro");
                        reopen(true);
                        return;
                    }
                    insist(mine, script, answered, time + 1);
                },
                LATER[time - 1]);
    }

    private static int seconds(int time) {
        int all = 0;
        for (int i = 0; i < time; i++) all += LATER[i];
        return all / 1000;
    }

    /** Starts the page over, with the music going on if it was. */
    private void reopen(boolean play) {
        if (frame != null) frame.removeView(web);
        web.destroy();
        synchronized (this) {
            ready = false;
            wanted = play;
        }
        if (play) playback.stayAwake();
        playback.state("none", 0, 0, 1);
        load();
    }

    /* ---------- pages ---------- */

    private final class Pages extends WebViewClient {
        @Override
        public void onPageStarted(WebView view, String url, Bitmap icon) {
            // The site opens afresh: until it has the last song again, the buttons wait.
            synchronized (Player.this) {
                if (view == web) ready = false;
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            // The page kept on the phone is the one of before: a new app starts with a new page.
            if (!updated() || !ours(Uri.parse(url))) return;
            view.evaluateJavascript(
                    "navigator.serviceWorker?.addEventListener('controllerchange', () => {"
                            + "if (navigator.mediaSession?.playbackState !== 'playing')"
                            + " location.reload()}, {once: true})",
                    null);
        }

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
                    app.startActivity(
                            new Intent(Intent.ACTION_VIEW, url)
                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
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
            if (view == web) reopen(playback.playing);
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
            main.post(
                    () -> {
                        if (activity != null) activity.askForMusic();
                        else allowed(library.allowed());
                    });
        }

        @JavascriptInterface
        public String shared() {
            return takeShared();
        }

        /** For the tests only: a car that comes and goes, which the simulated phone has not. */
        @JavascriptInterface
        public void pretend(String what, String name) {
            if (!BuildConfig.DEBUG) return;
            main.post(
                    () -> {
                        switch (what) {
                            case "output" -> {
                                outputs.pretended = name;
                                run("window.dispatchEvent(new Event('onda:output'))");
                            }
                            case "found" -> playback.found(name);
                            case "pause" -> playback.pausedByCar();
                            case "lost" -> playback.lost(name);
                            default -> playback.unplugged();
                        }
                    });
        }

        /** False when Android starts the music again after the car it was heard in is gone. */
        @JavascriptInterface
        public boolean mayGoOn() {
            return !playback.deserted;
        }

        @JavascriptInterface
        public boolean wasPlaying() {
            return arrived();
        }

        @JavascriptInterface
        public String version() {
            return BuildConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public String phone() {
            return Build.MODEL + ", Android " + Build.VERSION.RELEASE;
        }

        /** Whether the car can wake Onda up when it comes back. */
        @JavascriptInterface
        public boolean meetsCar() {
            return Player.this.meetsCar();
        }

        @JavascriptInterface
        public void askForCar() {
            main.post(
                    () -> {
                        if (activity != null) activity.askForCar();
                    });
        }

        @JavascriptInterface
        public boolean limited() {
            return app.getSystemService(ActivityManager.class).isBackgroundRestricted();
        }

        @JavascriptInterface
        public void openSettings() {
            main.post(
                    () -> {
                        if (activity != null) activity.openSettings();
                    });
        }

        /** Where the sound comes out, so each device can keep its own equalizer. */
        @JavascriptInterface
        public String output() {
            main.post(outputs::watch);
            return outputs.describe();
        }

        @JavascriptInterface
        public void addWidget() {
            main.post(() -> Widget.offer(activity == null ? app : activity));
        }

        @JavascriptInterface
        public void addClock() {
            main.post(() -> ClockWidget.offer(activity == null ? app : activity));
        }

        @JavascriptInterface
        public boolean lockClock() {
            return LockClock.on(app);
        }

        @JavascriptInterface
        public void setLockClock(boolean on) {
            LockClock.want(app, on);
            main.post(
                    () -> {
                        if (on && activity != null) activity.askForLock();
                    });
        }

        /** With the screen off the page sleeps, and the clock with it. */
        @JavascriptInterface
        public void awake(boolean on) {
            main.post(
                    () -> {
                        if (activity == null) return;
                        int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
                        activity.getWindow().setFlags(on ? flag : 0, flag);
                    });
        }

        /** The songs that say a time, as JSON; answers with the covers still to be sent. */
        @JavascriptInterface
        public String clockSongs(String json) {
            return ClockWidget.keep(app, json);
        }

        /** An empty name says that they have all been sent. */
        @JavascriptInterface
        public void clockCover(String cover, String base64) {
            if (cover.isEmpty()) ClockWidget.refresh(app);
            else ClockWidget.keepCover(app, cover, Base64.decode(base64, Base64.DEFAULT));
        }

        /** The playlist whose icon was touched, once. */
        @JavascriptInterface
        public String opened() {
            return takeOpened();
        }

        @JavascriptInterface
        public boolean takesIcons() {
            return Shortcuts.possible(app);
        }

        @JavascriptInterface
        public void addIcon(String list, String name, String base64) {
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            Bitmap picture = BitmapFactory.decodeByteArray(data, 0, data.length);
            if (picture == null) return;
            main.post(() -> Shortcuts.offer(activity == null ? app : activity, list, name, picture));
        }

        @JavascriptInterface
        public void stopped() {
            main.post(playback::stopped);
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
            main.post(() -> playback.track(names[0], names[1], names[2]));
        }

        @JavascriptInterface
        public void artwork(String base64) {
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            Bitmap picture = data.length == 0 ? null : small(data);
            main.post(() -> playback.artwork(picture));
        }

        @JavascriptInterface
        public void state(String state, double position, double duration, double rate) {
            main.post(
                    () -> {
                        playback.state(state, position, duration, rate);
                        // Chosen by hand before there was anything to go on with.
                        if (playback.playing) arrived();
                    });
        }

        /** Where the listener's computer is, or nothing. */
        @JavascriptInterface
        public String mac() {
            return mac.about();
        }

        @JavascriptInterface
        public boolean macJoin(String address, String user, String password) {
            return mac.join(address, user, password);
        }

        /** Puts a song of the computer in Music/Onda; "onda:mac" events tell how it goes. */
        @JavascriptInterface
        public void macTake(String id, String path, double size) {
            mac.take(id, path, (long) size);
        }

        @JavascriptInterface
        public void macStop() {
            mac.stop();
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
