package io.github.jacques88sudo.onda;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.util.Log;

import java.util.Locale;

/** What the phone, the headphones and the car know about the music, and what they ask of it. */
final class Playback {
    interface Remote {
        void press(String action, double value);
    }

    /** The one shown by the service: there is a single player in the app. */
    static Playback current;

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

    /** Headphones unplugged, or the car switched off: the phone must not start shouting. */
    private final BroadcastReceiver unplugged =
            new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    remote.press("pause", 0);
                }
            };

    Playback(Context context, Remote remote) {
        this.context = context;
        this.remote = remote;
        session = new MediaSession(context, "Onda");
        session.setSessionActivity(PlaybackService.open(context));
        session.setCallback(
                new MediaSession.Callback() {
                    @Override
                    public void onPlay() {
                        remote.press("play", 0);
                    }

                    @Override
                    public void onPause() {
                        remote.press("pause", 0);
                    }

                    @Override
                    public void onSkipToNext() {
                        remote.press("nexttrack", 0);
                    }

                    @Override
                    public void onSkipToPrevious() {
                        remote.press("previoustrack", 0);
                    }

                    @Override
                    public void onFastForward() {
                        remote.press("seekforward", 0);
                    }

                    @Override
                    public void onRewind() {
                        remote.press("seekbackward", 0);
                    }

                    @Override
                    public void onSeekTo(long position) {
                        remote.press("seekto", position / 1000.0);
                    }

                    @Override
                    public void onStop() {
                        remote.press("stop", 0);
                    }
                });
        current = this;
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
        session.release();
        if (current == this) current = null;
        context.stopService(new Intent(context, PlaybackService.class));
    }
}
