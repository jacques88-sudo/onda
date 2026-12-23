package io.github.jacques88sudo.onda;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.session.MediaController;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

/** Tells Android that music is playing, so it leaves the app alone when the screen is off. */
public final class PlaybackService extends Service {
    private static final String CHANNEL = "music";
    private static final int ID = 1;
    static final String PRESS = "press";
    /** Not a button: the car is back, and the music may go on. */
    static final String CAR = "car";

    static PlaybackService running;
    private PowerManager.WakeLock awake;

    static PendingIntent open(Context context) {
        Intent intent =
                new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    /** Opens Onda without its window, for a button or a car. */
    static void wake(Context context, String press) {
        try {
            context.startForegroundService(
                    new Intent(context, PlaybackService.class).putExtra(PRESS, press));
        } catch (IllegalStateException refused) {
            Log.w("Onda", "wake refused", refused);
        }
    }

    /** Brings what is shown up to date. */
    static void refresh() {
        if (running != null) running.show();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationChannel channel =
                new NotificationChannel(
                        CHANNEL, "Musica in ascolto", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        awake =
                getSystemService(PowerManager.class)
                        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "onda:music");
        awake.setReferenceCounted(false);
        running = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String press = intent == null ? null : intent.getStringExtra(PRESS);
        boolean closed = Player.current == null;
        // Before anything slow: Android gives a new service only a few seconds for this.
        show();
        if (closed && (CAR.equals(press) || "play".equals(press))) {
            Player player = Player.get(this);
            player.start();
            player.playback.stayAwake();
            player.closeIfUseless();
            player.playback.woken(press);
            show();
        }
        Playback playback = Playback.current;
        if (playback == null) {
            stopSelf();
        } else if (press != null && !press.equals(CAR)) {
            MediaController.TransportControls keys =
                    playback.session.getController().getTransportControls();
            switch (press) {
                case "play" -> keys.play();
                case "pause" -> keys.pause();
                case "next" -> keys.skipToNext();
                default -> keys.skipToPrevious();
            }
        }
        return START_NOT_STICKY;
    }

    private void show() {
        Playback playback = Playback.current;
        try {
            startForeground(
                    ID, picture(playback), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } catch (IllegalStateException refused) {
            // Android may refuse while the app is out of sight: the music must not stop for this.
            Log.w("Onda", "foreground refused", refused);
        }
        if (playback != null && playback.playing) awake.acquire();
        else if (awake.isHeld()) awake.release();
    }

    private Notification picture(Playback playback) {
        Notification.Builder card =
                new Notification.Builder(this, CHANNEL)
                        .setSmallIcon(R.drawable.ic_wave)
                        .setContentIntent(open(this))
                        .setVisibility(Notification.VISIBILITY_PUBLIC)
                        .setCategory(Notification.CATEGORY_TRANSPORT)
                        .setOnlyAlertOnce(true)
                        .setShowWhen(false);
        if (playback == null) return card.build();
        return card.setContentTitle(playback.title.isEmpty() ? "Onda" : playback.title)
                .setContentText(playback.artist)
                .setLargeIcon(playback.artwork)
                .setOngoing(playback.playing)
                .addAction(key("previous", "Precedente", android.R.drawable.ic_media_previous))
                .addAction(
                        playback.playing
                                ? key("pause", "Pausa", android.R.drawable.ic_media_pause)
                                : key("play", "Riproduci", android.R.drawable.ic_media_play))
                .addAction(key("next", "Successivo", android.R.drawable.ic_media_next))
                .setStyle(
                        new Notification.MediaStyle()
                                .setMediaSession(playback.session.getSessionToken())
                                .setShowActionsInCompactView(0, 1, 2))
                .build();
    }

    private Notification.Action key(String press, String name, int icon) {
        Intent intent = new Intent(this, PlaybackService.class).putExtra(PRESS, press);
        PendingIntent pending =
                PendingIntent.getService(
                        this,
                        press.hashCode(),
                        intent,
                        PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), name, pending)
                .build();
    }

    @Override
    public void onDestroy() {
        running = null;
        if (awake.isHeld()) awake.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
