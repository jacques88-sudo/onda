package io.github.jacques88sudo.onda;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import java.util.Locale;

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

    /** Set when Android closes the page in the middle of a song, for the page that follows. */
    private static long cutAt;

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
                        ask("pause");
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
        current = this;
    }

    private void ask(String action) {
        ask(action, 0);
    }

    private void ask(String action, double value) {
        // Whoever presses a button decides, whatever was about to happen.
        wait++;
        awake.acquire(15_000);
        remote.press(action, value);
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
        if (!name.equals(left)) return;
        left = "";
        if (playing) return;
        awake.acquire(15_000);
        // The sound needs a moment to move over to the car.
        later.postDelayed(
                () -> {
                    if (playing || !connected.equals(name)) return;
                    remote.note("stesso Bluetooth ricollegato, la musica riprende");
                    ask("play");
                },
                2000);
    }

    void lost(String name) {
        long now = SystemClock.elapsedRealtime();
        if (name.equals(connected)) connected = "";
        gone = name;
        goneAt = now;
        if (now - unpluggedAt < NEAR) left = name;
    }

    void unplugged() {
        long now = SystemClock.elapsedRealtime();
        unpluggedAt = now;
        left = now - goneAt < NEAR ? gone : connected;
        remote.note("uscita audio scollegata, pausa");
        ask("pause");
    }

    /**
     * The music stopped without anybody asking. After a call Android starts it again by itself;
     * if instead nothing else is heard on the phone, it was a hiccup and the music goes on.
     */
    void stopped() {
        if (!left.isEmpty()) return;
        long now = SystemClock.elapsedRealtime();
        if (now - restarts < 60_000) return;
        awake.acquire(40_000);
        listenFor(++wait, now, 0);
    }

    /** Looks every two seconds, for a while: the last notes stay in the phone for some time. */
    private void listenFor(int mine, long since, int silences) {
        later.postDelayed(
                () -> {
                    if (mine != wait || playing || !left.isEmpty()) return;
                    int count = quiet() ? silences + 1 : 0;
                    long now = SystemClock.elapsedRealtime();
                    if (count == 2) {
                        restarts = now;
                        long seconds = (now - since) / 1000;
                        remote.note("nessun altro suono da " + seconds + " s, la musica riprende");
                        ask("play");
                    } else if (now - since < 30_000) {
                        listenFor(mine, since, count);
                    }
                },
                2000);
    }

    private boolean quiet() {
        boolean music = audio.isMusicActive();
        if (BuildConfig.DEBUG) Log.d("Onda", "music " + music + " mode " + audio.getMode());
        return !music && audio.getMode() == AudioManager.MODE_NORMAL;
    }

    /** The page is gone; a new one follows and has to know whether to go on. */
    void cut() {
        if (!playing) return;
        cutAt = SystemClock.elapsedRealtime();
        awake.acquire(60_000);
    }

    static boolean wasCut() {
        boolean yes = cutAt > 0 && SystemClock.elapsedRealtime() - cutAt < 60_000;
        cutAt = 0;
        return yes;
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
    }

    void state(String state, double position, double seconds, double rate) {
        boolean now = state.equals("playing");
        boolean changed = now != playing;
        playing = now;
        if (now) left = "";
        if (now && !watching) {
            // Only from the first song on: opening the app must not wait for this.
            watching = true;
            audio.registerAudioDeviceCallback(devices, later);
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
        listen(now);
        if (now && PlaybackService.running == null) {
            try {
                context.startForegroundService(new Intent(context, PlaybackService.class));
            } catch (IllegalStateException refused) {
                // Android may refuse while the app is out of sight: the music still starts.
                Log.w("Onda", String.format(Locale.ROOT, "service refused: %s", refused));
            }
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
        context.stopService(new Intent(context, PlaybackService.class));
    }
}
