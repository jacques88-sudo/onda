package io.github.jacques88sudo.onda;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

/**
 * The clock over the locked screen, with the keys of the music, while there is some. Without music
 * the phone has its own screen back.
 */
public final class LockClock extends Activity {
    private static final String CHANNEL = "lock";
    private static final int ID = 2;
    private static LockClock shown;

    private final BroadcastReceiver unlocked =
            new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    finish();
                }
            };
    private FrameLayout room;
    private View view;
    private float from;

    /* ---------- whether it is wanted ---------- */

    private static SharedPreferences memory(Context context) {
        return context.getSharedPreferences("lock", Context.MODE_PRIVATE);
    }

    static void want(Context context, boolean on) {
        memory(context).edit().putBoolean("on", on).apply();
    }

    static boolean mayTell(Context context) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                        == PackageManager.PERMISSION_GRANTED;
    }

    static boolean mayCover(Context context) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                || context.getSystemService(NotificationManager.class).canUseFullScreenIntent();
    }

    static boolean on(Context context) {
        return memory(context).getBoolean("on", false) && mayTell(context) && mayCover(context);
    }

    /* ---------- when it comes ---------- */

    private static boolean locked(Context context) {
        return context.getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    /**
     * The screen was turned on. An app out of sight cannot open a window by itself: it asks Android
     * to, as an alarm clock does.
     */
    static void screenOn(Context context) {
        if (shown != null || !on(context) || !ClockWidget.hears() || !locked(context)) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel =
                new NotificationChannel(
                        CHANNEL,
                        context.getString(R.string.lock_name),
                        NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
        PendingIntent open =
                PendingIntent.getActivity(
                        context,
                        22,
                        new Intent(context, LockClock.class)
                                .addFlags(
                                        Intent.FLAG_ACTIVITY_NEW_TASK
                                                | Intent.FLAG_ACTIVITY_NO_ANIMATION),
                        PendingIntent.FLAG_IMMUTABLE);
        manager.cancel(ID);
        manager.notify(
                ID,
                new Notification.Builder(context, CHANNEL)
                        .setSmallIcon(R.drawable.ic_wave)
                        .setContentTitle(context.getString(R.string.clock_name))
                        .setFullScreenIntent(open, true)
                        .setTimeoutAfter(5000)
                        .build());
    }

    /** The music has changed. */
    static void refresh() {
        LockClock clock = shown;
        if (clock != null) clock.runOnUiThread(clock::draw);
    }

    /* ---------- what is seen ---------- */

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getSystemService(NotificationManager.class).cancel(ID);
        setShowWhenLocked(true);
        getWindow().setDecorFitsSystemWindows(false);
        room = new FrameLayout(this);
        setContentView(room);
        shown = this;
        registerReceiver(unlocked, new IntentFilter(Intent.ACTION_USER_PRESENT));
        draw();
    }

    private void draw() {
        if (isFinishing()) return;
        RemoteViews views = ClockWidget.lock(this);
        if (views == null) {
            finish();
            return;
        }
        if (view == null) {
            view = views.apply(this, room);
            room.addView(
                    view,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT);
        } else {
            views.reapply(this, view);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!locked(this)) finish();
    }

    /** A finger that goes up asks for the code, or opens the phone if there is none. */
    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN) from = event.getY();
        float far = 90 * getResources().getDisplayMetrics().density;
        if (event.getActionMasked() == MotionEvent.ACTION_UP && from - event.getY() > far) {
            getSystemService(KeyguardManager.class)
                    .requestDismissKeyguard(
                            this,
                            new KeyguardManager.KeyguardDismissCallback() {
                                @Override
                                public void onDismissSucceeded() {
                                    finish();
                                }
                            });
        }
        return super.dispatchTouchEvent(event);
    }

    @Override
    protected void onDestroy() {
        unregisterReceiver(unlocked);
        if (shown == this) shown = null;
        super.onDestroy();
    }
}
