package io.github.jacques88sudo.onda;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Writes down the songs that Shazam shows in its notifications, also while Onda is closed. The
 * notifications of every other app are left alone: they are not read, kept or sent anywhere.
 */
public final class ShazamListener extends NotificationListenerService {
    private static final String SHAZAM = "com.shazam.android";
    private static final String WAITING = "waiting";
    private static final String RECENT = "recent";
    private static final int KEPT = 100;
    /** For how long a card that comes back is still the same recognition. */
    private static final long SAME = 10 * 60_000;

    /** Told when something new is waiting, while the site is open. */
    static volatile Runnable news;

    static ComponentName name(Context context) {
        return new ComponentName(context, ShazamListener.class);
    }

    static boolean allowed(Context context) {
        return context.getSystemService(NotificationManager.class)
                .isNotificationListenerAccessGranted(name(context));
    }

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences("shazam", MODE_PRIVATE);
    }

    private static JSONArray list(Context context, String which) {
        try {
            return new JSONArray(store(context).getString(which, "[]"));
        } catch (JSONException broken) {
            return new JSONArray();
        }
    }

    /** What is waiting for the site, oldest first. */
    static synchronized String waiting(Context context) {
        return list(context, WAITING).toString();
    }

    /** The site has taken care of the oldest ones. */
    static synchronized void done(Context context, int count) {
        JSONArray left = list(context, WAITING);
        for (int i = 0; i < count && left.length() > 0; i++) left.remove(0);
        store(context).edit().putString(WAITING, left.toString()).apply();
    }

    private static synchronized boolean keep(Context context, JSONObject heard)
            throws JSONException {
        // The same card is shown again and again, for example while the words of the song go by.
        String same = heard.optString("title") + "\n" + heard.optString("text");
        JSONArray recent = list(context, RECENT);
        long now = System.currentTimeMillis();
        for (int i = 0; i < recent.length(); i++) {
            JSONObject one = recent.getJSONObject(i);
            if (same.equals(one.optString("card")) && now - one.optLong("at") < SAME) return false;
        }
        recent.put(new JSONObject().put("card", same).put("at", now));
        while (recent.length() > 10) recent.remove(0);
        JSONArray waiting = list(context, WAITING);
        waiting.put(heard);
        while (waiting.length() > KEPT) waiting.remove(0);
        store(context)
                .edit()
                .putString(WAITING, waiting.toString())
                .putString(RECENT, recent.toString())
                .apply();
        return true;
    }

    private static boolean shazam(StatusBarNotification card) {
        String from = card.getPackageName();
        // The simulated phone of the tests has no Shazam: there, the shell stands in for it.
        return SHAZAM.equals(from) || (BuildConfig.DEBUG && "com.android.shell".equals(from));
    }

    @Override
    public void onListenerConnected() {
        try {
            for (StatusBarNotification card : getActiveNotifications()) onNotificationPosted(card);
        } catch (RuntimeException early) {
            // What is on screen now is only an extra.
        }
    }

    @Override
    public void onNotificationPosted(StatusBarNotification card) {
        if (card == null || !shazam(card)) return;
        Notification shown = card.getNotification();
        Bundle about = shown.extras;
        try {
            JSONObject heard = new JSONObject();
            heard.put("title", text(about.getCharSequence(Notification.EXTRA_TITLE)));
            heard.put("text", text(about.getCharSequence(Notification.EXTRA_TEXT)));
            heard.put("big", text(about.getCharSequence(Notification.EXTRA_BIG_TEXT)));
            heard.put("sub", text(about.getCharSequence(Notification.EXTRA_SUB_TEXT)));
            heard.put("ticker", text(shown.tickerText));
            heard.put("ongoing", card.isOngoing());
            heard.put("at", card.getPostTime());
            if (!keep(this, heard)) return;
        } catch (JSONException impossible) {
            return;
        }
        Runnable tell = news;
        if (tell != null) tell.run();
    }

    private static String text(CharSequence words) {
        if (words == null) return "";
        return words.length() > 500 ? words.subSequence(0, 500).toString() : words.toString();
    }
}
