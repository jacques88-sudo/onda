package io.github.jacques88sudo.onda;

import android.app.ActivityManager;
import android.app.usage.UsageStatsManager;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.AudioPlaybackConfiguration;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import java.util.TreeSet;

/** What the phone, the headphones and the car know about the music, and what they ask of it. */
final class Playback {
    interface Remote {
        void press(String action, double value);

        /** Something worth finding in the diary of the player. */
        void note(String what);
    }

    /** The one shown by the service: there is a single player in the app. */
    static Playback current;

    private static final long NEAR = 10_000;
    private static final String LEFT = "left";
    /** A call longer than this is not waited for. */
    private static final long LONGEST_CALL = 2 * 60 * 60_000;

    final MediaSession session;
    private final Context context;
    private final Remote remote;

    String title = "";
    String artist = "";
    private String album = "";
    Bitmap artwork;
    boolean playing;
    private long duration;
    private boolean listening;
    private boolean watching;
    private final AudioManager audio;
    private final Handler later = new Handler(Looper.getMainLooper());
    /** Keeps the phone awake while the site answers a button or starts the music again. */
    private final PowerManager.WakeLock awake;
    /** The car or the headphones now connected, and those whose loss stopped the music. */
    private String connected = "";
    private String left = "";
    /** The two pieces of news about a car switched off arrive in any order. */
    private String gone = "";
    private long goneAt = -NEAR;
    private long unpluggedAt = -NEAR;
    private long restarts;
    /** Grows when an old wait for silence no longer counts. */
    private int wait;
    /** The wait for silence going on, and when it began. */
    private int hiccup = -1;
    private long hiccupAt;
    /** What stopped the music is a call: it goes on once the call is over. */
    private boolean call;
    /** Android gives the sound back after a call even if the car has gone meanwhile. */
    volatile boolean deserted;
    /** The music was heard since the last button, and nobody but the listener stopped it. */
    boolean started;

    /** Some music was heard since Onda was opened. */
    boolean heard;
    /** Some cars press pause just before they switch off. */
    private long pausedByCarAt = -NEAR;
    /** Where the name of the car is kept, for when Android has closed Onda in the meantime. */
    private final SharedPreferences memory;

    private final AudioDeviceCallback devices =
            new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
                    for (AudioDeviceInfo device : added) {
                        if (wireless(device)) found(device.getProductName().toString());
                    }
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
                    for (AudioDeviceInfo device : removed) {
                        if (wireless(device)) lost(device.getProductName().toString());
                    }
                }
            };

    /** Headphones unplugged, or the car switched off: the phone must not start shouting. */
    private final BroadcastReceiver unplugged =
            new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    unplugged();
                }
            };

    Playback(Context context, Remote remote) {
        this.context = context;
        this.remote = remote;
        audio = context.getSystemService(AudioManager.class);
        memory = memory(context);
        left = memory.getString(LEFT, "");
        awake =
                context.getSystemService(PowerManager.class)
                        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "onda:button");
        awake.setReferenceCounted(false);
        session = new MediaSession(context, "Onda");
        session.setSessionActivity(PlaybackService.open(context));
        session.setCallback(
                new MediaSession.Callback() {
                    @Override
                    public void onPlay() {
                        ask("play");
                    }

                    @Override
                    public void onPause() {
                        String who = session.getCurrentControllerInfo().getPackageName();
                        if (who.contains("bluetooth")) pausedByCar();
                        else ask("pause");
                    }

                    @Override
                    public void onSkipToNext() {
                        ask("nexttrack");
                    }

                    @Override
                    public void onSkipToPrevious() {
                        ask("previoustrack");
                    }

                    @Override
                    public void onFastForward() {
                        ask("seekforward");
                    }

                    @Override
                    public void onRewind() {
                        ask("seekbackward");
                    }

                    @Override
                    public void onSeekTo(long position) {
                        ask("seekto", position / 1000.0);
                    }

                    @Override
                    public void onStop() {
                        ask("stop");
                    }
                });
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Once Onda is closed, Android still knows whom to give the play button to.
            session.setMediaButtonBroadcastReceiver(
                    new ComponentName(context, ButtonReceiver.class));
        }
        current = this;
        // Stopped by a car and then closed: that car may be back already.
        if (!left.isEmpty()) later.postDelayed(this::watch, 1000);
    }

    private static SharedPreferences memory(Context context) {
        return context.getSharedPreferences("car", Context.MODE_PRIVATE);
    }

    /** The car or headphones whose loss stopped the music, if it is still waiting for them. */
    static String waitingFor(Context context) {
        return memory(context).getString(LEFT, "");
    }

    private void leave(String name) {
        if (name.equals(left)) return;
        left = name;
        memory.edit().putString(LEFT, name).apply();
    }

    private void watch() {
        if (watching) return;
        watching = true;
        audio.registerAudioDeviceCallback(devices, later);
    }

    /** Opened without its window. */
    void woken(String by) {
        boolean car = by.equals(PlaybackService.CAR);
        remote.note(car ? "Onda riaperta dal Bluetooth" : "Onda riaperta dal tasto play");
    }

    void pausedByCar() {
        boolean waiting = hiccup == wait && !playing;
        if (waiting && call) {
            // The car makes room for the voice: nobody asked for the music to stay off.
            remote.note("pausa dell'auto per la chiamata, non conta");
            return;
        }
        boolean stops = playing;
        if (stops) pausedByCarAt = SystemClock.elapsedRealtime();
        ask("pause");
        if (stops || waiting) expectCall(wait, 5);
    }

    /** Some cars press pause just before the phone rings. */
    private void expectCall(int mine, int tries) {
        later.postDelayed(
                () -> {
                    if (mine != wait || playing) return;
                    if (onCall()) waitForSilence();
                    else if (tries > 1) expectCall(mine, tries - 1);
                },
                1000);
    }

    /** Also while it rings, and in the calls of other apps. */
    boolean onCall() {
        return audio.getMode() != AudioManager.MODE_NORMAL;
    }

    private void ask(String action) {
        ask(action, 0);
    }

    private void ask(String action, double value) {
        // Whoever presses a button decides, whatever was about to happen.
        wait++;
        started = false;
        deserted = false;
        awake.acquire(15_000);
        if (!action.equals("play") || playing || !toFront(false)) {
            remote.press(action, value);
            return;
        }
        // Being in the foreground counts only once Android has taken note of it.
        int mine = wait;
        later.postDelayed(
                () -> {
                    if (mine == wait) remote.press(action, value);
                },
                300);
    }

    /**
     * Ten minutes after a pause Android takes the service away from the foreground, and from
     * then on refuses the sound to whoever is out of sight: it has to go back there first.
     * False if it was there already. A sound just refused asks for it in any case.
     */
    boolean toFront(boolean refused) {
        PlaybackService service = PlaybackService.running;
        if (!refused && service != null && service.inFront()) return false;
        remote.note("Onda torna in primo piano prima di suonare");
        if (!PlaybackService.wake(context, PlaybackService.FRONT)) {
            remote.note("Android non lascia tornare Onda in primo piano");
        }
        return true;
    }

    private static boolean wireless(AudioDeviceInfo device) {
        int type = device.getType();
        return device.isSink()
                && (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                        || type == AudioDeviceInfo.TYPE_BLE_HEADSET
                        || type == AudioDeviceInfo.TYPE_BLE_SPEAKER);
    }

    /** The car is back: if its switching off had stopped the music, the music goes on. */
    void found(String name) {
        connected = name;
        if (name.isEmpty() || !name.equals(left)) return;
        leave("");
        deserted = false;
        if (playing) return;
        awake.acquire(60_000);
        // The sound needs a moment to move over to the car.
        goOnIn(name, 2000, 30);
    }

    /** Waits for the phone to be silent, unless another app is playing for good. */
    private void goOnIn(String name, long pause, int tries) {
        int mine = wait;
        later.postDelayed(
                () -> {
                    if (mine != wait || playing || !connected.equals(name)) return;
                    if (onCall()) {
                        // The car often comes back in the middle of a call.
                        awake.acquire(60_000);
                        goOnIn(name, 2000, tries);
                        return;
                    }
                    if (!quiet()) {
                        if (tries > 0) goOnIn(name, 1000, tries - 1);
                        else remote.note("Bluetooth ricollegato, ma suona un'altra app");
                        return;
                    }
                    remote.note("stesso Bluetooth ricollegato, la musica riprende");
                    ask("play");
                },
                pause);
    }

    void lost(String name) {
        long now = SystemClock.elapsedRealtime();
        // Left in the middle of a call: the phone must not start shouting when it is over.
        if (name.equals(connected) && hiccup == wait && !playing) {
            remote.note("Bluetooth scollegato durante l'attesa");
            leave(name);
            deserted = true;
        }
        if (name.equals(connected)) connected = "";
        gone = name;
        goneAt = now;
        if (now - unpluggedAt < NEAR) leave(name);
        else if (now - pausedByCarAt < 2 * NEAR) {
            remote.note("pausa dell'auto e poi scollegata");
            leave(name);
        }
    }

    void unplugged() {
        long now = SystemClock.elapsedRealtime();
        unpluggedAt = now;
        leave(now - goneAt < NEAR ? gone : connected);
        remote.note("uscita audio scollegata, pausa");
        ask("pause");
    }

    /**
     * The music stopped without anybody asking. After a call Android starts it again by itself;
     * if instead nothing else is heard on the phone, it was a hiccup and the music goes on.
     */
    void stopped() {
        started = false;
        remote.note(conditions());
        if (left.isEmpty()) waitForSilence();
    }

    private void waitForSilence() {
        awake.acquire(40_000);
        call = false;
        hiccup = ++wait;
        hiccupAt = SystemClock.elapsedRealtime();
        listenFor(hiccup, hiccupAt, 0);
    }

    /** The kinds of sound now on the phone, Onda's own among them; Android does not say whose. */
    private String sounds() {
        TreeSet<String> kinds = new TreeSet<>();
        for (AudioPlaybackConfiguration one : audio.getActivePlaybackConfigurations()) {
            int usage = one.getAudioAttributes().getUsage();
            kinds.add(
                    switch (usage) {
                        case AudioAttributes.USAGE_MEDIA -> "musica o video";
                        case AudioAttributes.USAGE_GAME -> "gioco";
                        case AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE -> "navigatore";
                        case AudioAttributes.USAGE_ASSISTANT -> "assistente";
                        case AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY -> "voce che legge";
                        case AudioAttributes.USAGE_ASSISTANCE_SONIFICATION -> "suono dei tasti";
                        case AudioAttributes.USAGE_ALARM -> "sveglia";
                        case AudioAttributes.USAGE_NOTIFICATION_RINGTONE -> "suoneria";
                        case AudioAttributes.USAGE_VOICE_COMMUNICATION -> "chiamata";
                        case AudioAttributes.USAGE_NOTIFICATION,
                                        AudioAttributes.USAGE_NOTIFICATION_EVENT ->
                                "notifica";
                        default -> "tipo " + usage;
                    });
        }
        return kinds.isEmpty() ? "nessuno" : String.join(" e ", kinds);
    }

    /** How the phone was treating Onda, which only the phone in the pocket can tell. */
    private String conditions() {
        PlaybackService service = PlaybackService.running;
        ActivityManager.RunningAppProcessInfo process =
                new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(process);
        PowerManager power = context.getSystemService(PowerManager.class);
        boolean limited =
                context.getSystemService(ActivityManager.class).isBackgroundRestricted();
        boolean free = power.isIgnoringBatteryOptimizations(context.getPackageName());
        return "telefono: Android "
                + Build.VERSION.SDK_INT
                + ", primo piano "
                + (service != null && service.inFront() ? "sì" : "no")
                + " ("
                + process.importance
                + "), batteria "
                + (limited ? "con restrizioni" : free ? "senza restrizioni" : "ottimizzata")
                + ", gruppo "
                + context.getSystemService(UsageStatsManager.class).getAppStandbyBucket()
                + ", risparmio energetico "
                + (power.isPowerSaveMode() ? "acceso" : "spento")
                + ", altri suoni "
                + (audio.isMusicActive() ? "sì" : "no")
                + " ("
                + sounds()
                + ")"
                + ", modo "
                + audio.getMode();
    }

    /** Looks every two seconds, for a while: the last notes stay in the phone for some time. */
    private void listenFor(int mine, long since, int silences) {
        later.postDelayed(
                () -> {
                    if (mine != wait || playing || !left.isEmpty()) return;
                    long now = SystemClock.elapsedRealtime();
                    if (onCall()) {
                        if (!call) remote.note("chiamata: la musica aspetta che finisca");
                        call = true;
                        if (now - hiccupAt > LONGEST_CALL) return;
                        awake.acquire(40_000);
                        listenFor(mine, now, 0);
                        return;
                    }
                    int count = quiet() ? silences + 1 : 0;
                    long seconds = (now - since) / 1000;
                    if (count == 2) {
                        // Stopped again right after a restart, without a call: not more than once
                        // a minute, or a phone that keeps stopping it would never be quiet.
                        if (!call && now - restarts < 60_000) {
                            awake.acquire(40_000);
                            listenFor(mine, now, 1);
                            return;
                        }
                        restarts = now;
                        remote.note(
                                (call ? "chiamata finita" : "nessun altro suono")
                                        + " da "
                                        + seconds
                                        + " s, la musica riprende");
                        ask("play");
                    } else if (now - since < 30_000) {
                        listenFor(mine, since, count);
                    } else {
                        remote.note("un altro suono continua (" + sounds() + "), resto in pausa");
                    }
                },
                2000);
    }

    private boolean quiet() {
        boolean music = audio.isMusicActive();
        if (BuildConfig.DEBUG) Log.d("Onda", "music " + music + " mode " + audio.getMode());
        return !music && audio.getMode() == AudioManager.MODE_NORMAL;
    }

    /** Long enough for the site to open again and start. */
    void stayAwake() {
        awake.acquire(60_000);
    }

    void track(String title, String artist, String album) {
        this.title = title;
        this.artist = artist;
        this.album = album;
        describe();
    }

    void artwork(Bitmap picture) {
        artwork = picture;
        describe();
    }

    private void describe() {
        MediaMetadata.Builder about =
                new MediaMetadata.Builder()
                        .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                        .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                        .putString(MediaMetadata.METADATA_KEY_ALBUM, album);
        if (duration > 0) about.putLong(MediaMetadata.METADATA_KEY_DURATION, duration);
        if (artwork != null) about.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork);
        session.setMetadata(about.build());
        PlaybackService.refresh();
        Widget.refresh(context);
        ClockWidget.follow(context);
    }

    void state(String state, double position, double seconds, double rate) {
        boolean now = state.equals("playing");
        boolean changed = now != playing;
        playing = now;
        if (now) {
            heard = true;
            started = true;
            deserted = false;
            leave("");
            // Only from the first song on: opening the app must not wait for this.
            watch();
        }
        long length = Math.round(seconds * 1000);
        if (length != duration) {
            duration = length;
            describe();
        }
        boolean none = state.equals("none");
        session.setPlaybackState(
                new PlaybackState.Builder()
                        .setActions(
                                PlaybackState.ACTION_PLAY
                                        | PlaybackState.ACTION_PAUSE
                                        | PlaybackState.ACTION_PLAY_PAUSE
                                        | PlaybackState.ACTION_SKIP_TO_NEXT
                                        | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                                        | PlaybackState.ACTION_SEEK_TO
                                        | PlaybackState.ACTION_STOP)
                        .setState(
                                now
                                        ? PlaybackState.STATE_PLAYING
                                        : none
                                                ? PlaybackState.STATE_NONE
                                                : PlaybackState.STATE_PAUSED,
                                Math.round(position * 1000),
                                now ? (float) rate : 0f)
                        .build());
        session.setActive(!none);
        if (changed) {
            Widget.refresh(context);
            ClockWidget.follow(context);
        }
        listen(now);
        PlaybackService service = PlaybackService.running;
        // Android may refuse while the app is out of sight: the music still starts.
        if (changed && now && (service == null || !service.inFront())) {
            PlaybackService.wake(context, PlaybackService.FRONT);
        } else if (changed) {
            PlaybackService.refresh();
        }
    }

    private void listen(boolean on) {
        if (on == listening) return;
        listening = on;
        if (on) {
            context.registerReceiver(
                    unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        } else {
            context.unregisterReceiver(unplugged);
        }
    }

    void release() {
        listen(false);
        if (watching) audio.unregisterAudioDeviceCallback(devices);
        later.removeCallbacksAndMessages(null);
        session.release();
        if (current == this) current = null;
        Widget.refresh(context);
        ClockWidget.refresh(context);
        context.stopService(new Intent(context, PlaybackService.class));
    }
}
