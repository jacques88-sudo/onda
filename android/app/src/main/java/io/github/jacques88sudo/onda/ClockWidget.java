package io.github.jacques88sudo.onda;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * A record with the hands of a clock. In its middle, the cover of the song that says what time it
 * is, or of the next one that will; while Onda plays, that of the song being heard. The hands are
 * moved by the phone; Onda only changes the cover.
 */
public final class ClockWidget extends AppWidgetProvider {
    private static final String TURN = "io.github.jacques88sudo.onda.CLOCK";
    /** The label of the record, as wide as the hole of clock_dial within its picture. */
    private static final int SIDE = 600;
    private static final float LABEL = 0.656f;
    /** The site sends the songs, and the covers that are missing. */
    private static final Object FILES = new Object();

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** Between two songs the music stops for a moment: not enough to go back to the clock. */
    private static final int PAUSE = 1500;
    private static Runnable waiting;

    private record Song(int minute, String title, String artist, String words, String cover) {}

    private record Turn(Song song, boolean now, long next) {}

    @Override
    public void onReceive(Context context, Intent intent) {
        // Besides what every widget hears: its own alarm, and a phone whose time was changed.
        super.onReceive(context, intent);
        String what = intent.getAction();
        if (TURN.equals(what)
                || Intent.ACTION_TIME_CHANGED.equals(what)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(what)) {
            refresh(context);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refresh(context);
    }

    @Override
    public void onDisabled(Context context) {
        context.getSystemService(AlarmManager.class).cancel(alarm(context));
    }

    /* ---------- what the site knows ---------- */

    private static File folder(Context context) {
        File folder = new File(context.getFilesDir(), "clock");
        if (!folder.isDirectory() && !folder.mkdirs()) Log.w("Onda", "no room for the clock");
        return folder;
    }

    private static File picture(Context context, String cover) {
        return new File(folder(context), cover.replaceAll("[^\\w-]", "_") + ".jpg");
    }

    /** Keeps the songs that say a time; answers with the covers it lacks, as JSON. */
    static String keep(Context context, String json) {
        JSONArray lacks = new JSONArray();
        synchronized (FILES) {
            try {
                Set<String> used = new HashSet<>();
                for (Song song : read(json)) {
                    File file = picture(context, song.cover);
                    if (used.add(file.getName()) && !file.exists()) lacks.put(song.cover);
                }
                write(new File(folder(context), "songs.json"), json.getBytes(StandardCharsets.UTF_8));
                File[] kept = folder(context).listFiles((dir, name) -> name.endsWith(".jpg"));
                for (File file : kept == null ? new File[0] : kept) {
                    if (!used.contains(file.getName()) && !file.delete()) {
                        Log.w("Onda", "old cover kept");
                    }
                }
            } catch (IOException | JSONException broken) {
                Log.w("Onda", "songs of the clock not kept", broken);
            }
        }
        refresh(context);
        return lacks.toString();
    }

    static void keepCover(Context context, String cover, byte[] data) {
        synchronized (FILES) {
            try {
                write(picture(context, cover), data);
            } catch (IOException full) {
                Log.w("Onda", "cover of the clock not kept", full);
            }
        }
    }

    /** Whole or not at all: Android may close Onda half way. */
    private static void write(File file, byte[] data) throws IOException {
        File fresh = new File(file.getPath() + ".new");
        Files.write(fresh.toPath(), data);
        if (!fresh.renameTo(file)) throw new IOException("not renamed");
    }

    private static List<Song> read(String json) throws JSONException {
        JSONArray all = new JSONArray(json);
        List<Song> songs = new ArrayList<>();
        for (int i = 0; i < all.length(); i++) {
            JSONObject song = all.getJSONObject(i);
            songs.add(
                    new Song(
                            song.getInt("minute"),
                            song.getString("title"),
                            song.getString("artist"),
                            song.getString("words"),
                            song.getString("cover")));
        }
        return songs;
    }

    private static List<Song> songs(Context context) {
        synchronized (FILES) {
            File file = new File(folder(context), "songs.json");
            if (!file.exists()) return List.of();
            try {
                return read(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
            } catch (IOException | JSONException broken) {
                Log.w("Onda", "songs of the clock not read", broken);
                return List.of();
            }
        }
    }

    /* ---------- which song ---------- */

    /** As songAt in clock.ts: when several say the same time, each day has a different one. */
    private static Song at(List<Song> songs, LocalDateTime when) {
        int minute = when.getHour() * 60 + when.getMinute();
        List<Song> same = new ArrayList<>();
        for (Song song : songs) if (song.minute == minute) same.add(song);
        if (same.isEmpty()) return null;
        return same.get((int) (when.toLocalDate().toEpochDay() % same.size()));
    }

    /** The song to show, and when to look again. */
    private static Turn turn(List<Song> songs) {
        LocalDateTime now = LocalDateTime.now().truncatedTo(ChronoUnit.MINUTES);
        Song singing = at(songs, now);
        if (singing != null) return new Turn(singing, true, time(now.plusMinutes(1)));
        int minute = now.getHour() * 60 + now.getMinute();
        int left = 1441;
        for (Song song : songs) {
            left = Math.min(left, Math.floorMod(song.minute - minute - 1, 1440) + 1);
        }
        if (left > 1440) return null;
        LocalDateTime then = now.plusMinutes(left);
        return new Turn(at(songs, then), false, time(then));
    }

    private static long time(LocalDateTime when) {
        return when.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
    }

    /* ---------- on the home screen ---------- */

    private static PendingIntent alarm(Context context) {
        return PendingIntent.getBroadcast(
                context,
                21,
                new Intent(context, ClockWidget.class).setAction(TURN),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** The music has changed. */
    static void follow(Context context) {
        if (waiting != null) MAIN.removeCallbacks(waiting);
        waiting = null;
        if (heard() != null) {
            refresh(context);
            return;
        }
        waiting = () -> refresh(context);
        MAIN.postDelayed(waiting, PAUSE);
    }

    /** The music being heard, if any. */
    private static Playback heard() {
        Playback playback = Playback.current;
        return playback != null && playback.playing && !playback.title.isEmpty() ? playback : null;
    }

    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName own = new ComponentName(context, ClockWidget.class);
        if (manager == null || manager.getAppWidgetIds(own).length == 0) return;
        List<Song> songs = songs(context);
        Turn turn = turn(songs);
        manager.updateAppWidget(own, views(context, turn));
        if (turn == null) return;
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        // Never wakes the phone up: with the screen off nobody is looking, and it is done after.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExact(AlarmManager.RTC, turn.next, alarm(context));
        } else {
            alarms.set(AlarmManager.RTC, turn.next, alarm(context));
        }
    }

    private static RemoteViews views(Context context, Turn turn) {
        Playback heard = heard();
        Bitmap picture = null;
        if (heard != null) picture = heard.artwork;
        else if (turn != null) picture = cover(context, turn.song.cover);
        Bitmap label = picture == null ? null : label(picture);
        RemoteViews whole = fill(context, heard, turn, label, true);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return whole;
        // Two rows of icons high, or less, it is only the record.
        return new RemoteViews(
                Map.of(
                        new SizeF(40, 40), fill(context, heard, turn, label, false),
                        new SizeF(140, 250), whole));
    }

    private static RemoteViews fill(
            Context context, Playback heard, Turn turn, Bitmap label, boolean names) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_clock);
        if (label != null) views.setImageViewBitmap(R.id.cover, label);
        else views.setImageViewResource(R.id.cover, R.drawable.clock_label);
        views.setViewVisibility(R.id.names, names ? View.VISIBLE : View.GONE);
        if (heard != null) {
            views.setTextViewText(R.id.title, heard.title);
            views.setTextViewText(R.id.artist, heard.artist);
        } else if (turn == null) {
            views.setTextViewText(R.id.title, context.getString(R.string.clock_title));
            views.setTextViewText(R.id.artist, context.getString(R.string.clock_empty));
        } else {
            Song song = turn.song;
            views.setTextViewText(R.id.title, song.title);
            views.setTextViewText(
                    R.id.artist,
                    (turn.now ? "“" + song.words + "”" : "alle " + hour(song.minute))
                            + ", "
                            + song.artist);
        }
        views.setOnClickPendingIntent(android.R.id.background, PlaybackService.open(context));
        return views;
    }

    private static String hour(int minute) {
        return minute / 60 + (minute % 60 < 10 ? ":0" : ":") + minute % 60;
    }

    private static Bitmap cover(Context context, String cover) {
        synchronized (FILES) {
            return BitmapFactory.decodeFile(picture(context, cover).getPath());
        }
    }

    /** The cover cut round, with the room of the record around it. */
    private static Bitmap label(Bitmap picture) {
        float across = SIDE * LABEL;
        int side = Math.min(picture.getWidth(), picture.getHeight());
        Matrix place = new Matrix();
        place.setTranslate((side - picture.getWidth()) / 2f, (side - picture.getHeight()) / 2f);
        place.postScale(across / side, across / side);
        place.postTranslate((SIDE - across) / 2, (SIDE - across) / 2);
        BitmapShader shader =
                new BitmapShader(picture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        shader.setLocalMatrix(place);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        paint.setShader(shader);
        Bitmap out = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888);
        new Canvas(out).drawCircle(SIDE / 2f, SIDE / 2f, across / 2, paint);
        return out;
    }

    /** Asks the phone to put it on the home screen; the listener only has to say yes. */
    static void offer(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null || !manager.isRequestPinAppWidgetSupported()) return;
        manager.requestPinAppWidget(new ComponentName(context, ClockWidget.class), null, null);
    }
}
