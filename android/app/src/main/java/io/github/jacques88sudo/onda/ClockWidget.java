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
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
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
 * The clock of Onda on the home screen, drawn as in ClockFace. In the middle of the record, the cover of the song that says what time it
 * is, or of the next one that will; while Onda plays, that of the song being heard. The hands are
 * moved by the phone; Onda only changes the cover.
 */
public final class ClockWidget extends AppWidgetProvider {
    private static final String TURN = "io.github.jacques88sudo.onda.CLOCK";
    /** The picture over clock_dial, and in parts of its side: the record, and its label. */
    private static final int SIDE = 800;
    private static final float RECORD = 1040f / 1080;
    private static final float LABEL = 0.58f * RECORD;
    /** Without a cover. */
    private static final int PLAIN = 0xff46506b;
    private static final int DARK = 0xff17131b;
    /** The site sends the songs, and the covers that are missing. */
    private static final Object FILES = new Object();

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    /** Between two songs the music stops for a moment: not enough to go back to the clock. */
    private static final int PAUSE = 1500;
    private static Runnable waiting;
    /** A song left in the middle stays on the clock this long. */
    private static final long PAUSED = 10 * 60_000;
    /** When the music was left, 0 while it plays. */
    private static long left;
    /** Nothing to go on with: never started since Onda was opened, or stopped. */
    private static boolean over = true;
    /** A key of the home screen was touched: whoever touched it is looking. */
    private static boolean pressed;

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
        Playback playback = Playback.current;
        if (playback != null && playback.playing) {
            left = 0;
            over = false;
            pressed = false;
            refresh(context);
            return;
        }
        if (left == 0) left = SystemClock.elapsedRealtime();
        waiting =
                () -> {
                    refresh(context);
                    waiting = () -> refresh(context);
                    MAIN.postDelayed(waiting, PAUSED);
                };
        MAIN.postDelayed(waiting, pressed ? 0 : PAUSE);
        pressed = false;
    }

    static void pressed() {
        pressed = true;
    }

    /** Back to the hour at once. */
    static void stop(Context context) {
        over = true;
        refresh(context);
    }

    /** The music being heard, or left a little ago, if any. */
    private static Playback heard() {
        Playback playback = Playback.current;
        if (playback == null || playback.title.isEmpty() || over) return null;
        boolean recent = left == 0 || SystemClock.elapsedRealtime() - left < PAUSED;
        return playback.playing || recent ? playback : null;
    }

    static boolean hears() {
        return heard() != null;
    }

    /** What is over the locked screen, if there is music. */
    static RemoteViews lock(Context context) {
        Playback heard = heard();
        if (heard == null) return null;
        Bitmap label = label(heard.artwork, songs(context));
        RemoteViews views = fill(context, R.layout.lock_clock, heard, null, label);
        int color = heard.artwork == null ? PLAIN : color(heard.artwork);
        views.setImageViewBitmap(R.id.ground, ground(color));
        return views;
    }

    static void refresh(Context context) {
        LockClock.refresh();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName own = new ComponentName(context, ClockWidget.class);
        if (manager == null || manager.getAppWidgetIds(own).length == 0) return;
        List<Song> songs = songs(context);
        Turn turn = turn(songs);
        manager.updateAppWidget(own, views(context, turn, songs));
        if (turn == null) return;
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        // Never wakes the phone up: with the screen off nobody is looking, and it is done after.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExact(AlarmManager.RTC, turn.next, alarm(context));
        } else {
            alarms.set(AlarmManager.RTC, turn.next, alarm(context));
        }
    }

    private static RemoteViews views(Context context, Turn turn, List<Song> songs) {
        Playback heard = heard();
        Bitmap cover = null;
        if (heard != null) cover = heard.artwork;
        else if (turn != null) cover = cover(context, turn.song.cover);
        Bitmap label = label(cover, songs);
        RemoteViews whole = fill(context, R.layout.widget_clock, heard, turn, label);
        whole.setOnClickPendingIntent(android.R.id.background, PlaybackService.open(context));
        // Before Android 12 a picture would hide the round corners, and there is only one size.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return whole;
        Bitmap ground = ground(cover == null ? PLAIN : color(cover));
        whole.setImageViewBitmap(R.id.ground, ground);
        RemoteViews low = fill(context, R.layout.widget_clock, heard, turn, label);
        low.setOnClickPendingIntent(android.R.id.background, PlaybackService.open(context));
        low.setImageViewBitmap(R.id.ground, ground);
        low.setViewVisibility(R.id.keys, View.GONE);
        RemoteViews small = new RemoteViews(context.getPackageName(), R.layout.widget_clock_small);
        small.setImageViewBitmap(R.id.cover, label);
        small.setOnClickPendingIntent(android.R.id.background, PlaybackService.open(context));
        // Two rows of icons high, or less, it is only the record; the keys need some more.
        return new RemoteViews(
                Map.of(
                        new SizeF(40, 40), small,
                        new SizeF(140, 250), low,
                        new SizeF(210, 300), whole));
    }

    private static RemoteViews fill(
            Context context, int layout, Playback heard, Turn turn, Bitmap label) {
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        String about = "";
        String title = context.getString(R.string.clock_title);
        String artist = context.getString(R.string.clock_empty);
        if (heard != null) {
            about =
                    context.getString(
                            heard.playing ? R.string.clock_heard : R.string.clock_paused);
            title = heard.title;
            artist = heard.artist;
        } else if (turn != null) {
            Song song = turn.song;
            about =
                    turn.now
                            ? "“" + song.words + "”"
                            : context.getString(R.string.clock_next, hour(song.minute));
            title = song.title;
            artist = song.artist;
        }
        views.setTextViewText(R.id.about, about);
        views.setViewVisibility(R.id.about, about.isEmpty() ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.title, title);
        views.setTextViewText(R.id.artist, artist);
        views.setImageViewBitmap(R.id.cover, label);
        boolean playing = heard != null && heard.playing;
        views.setImageViewResource(R.id.play, playing ? R.drawable.ic_pause : R.drawable.ic_play);
        views.setContentDescription(R.id.play, playing ? "Pausa" : "Riproduci");
        views.setViewVisibility(R.id.stop, heard == null ? View.GONE : View.VISIBLE);
        views.setOnClickPendingIntent(R.id.previous, Widget.key(context, "previous", 11));
        views.setOnClickPendingIntent(R.id.play, Widget.key(context, "toggle", 12));
        views.setOnClickPendingIntent(R.id.next, Widget.key(context, "next", 13));
        views.setOnClickPendingIntent(R.id.stop, Widget.key(context, "stop", 14));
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

    /** The cover cut round in the middle, and a dot at each time that a song says. */
    private static Bitmap label(Bitmap cover, List<Song> songs) {
        Bitmap out = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        float middle = SIDE / 2f;
        float across = SIDE * LABEL;
        paint.setColor(0xff0b0a0d);
        canvas.drawCircle(middle, middle, across / 2 + SIDE * 0.005f, paint);
        paint.setColor(PLAIN);
        if (cover != null) {
            int side = Math.min(cover.getWidth(), cover.getHeight());
            Matrix place = new Matrix();
            place.setTranslate((side - cover.getWidth()) / 2f, (side - cover.getHeight()) / 2f);
            place.postScale(across / side, across / side);
            place.postTranslate((SIDE - across) / 2, (SIDE - across) / 2);
            BitmapShader shader =
                    new BitmapShader(cover, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            shader.setLocalMatrix(place);
            paint.setShader(shader);
        }
        canvas.drawCircle(middle, middle, across / 2, paint);
        paint.setShader(null);
        paint.setColor(0xffff8a3c);
        Set<Integer> minutes = new HashSet<>();
        for (Song song : songs) minutes.add(song.minute % 720);
        // As in Dial, whose record is 400 wide.
        float unit = SIDE * RECORD / 400;
        for (int minute : minutes) {
            double angle = Math.toRadians(minute / 2.0);
            float far = 165.5f * unit;
            canvas.drawCircle(
                    middle + far * (float) Math.sin(angle),
                    middle - far * (float) Math.cos(angle),
                    3.4f * unit,
                    paint);
        }
        return out;
    }

    /** The colour of a cover: the vivid parts count more than the grey ones. */
    private static int color(Bitmap cover) {
        Bitmap few = Bitmap.createScaledBitmap(cover, 16, 16, true);
        int[] dots = new int[256];
        few.getPixels(dots, 0, 16, 0, 0, 16, 16);
        float[] hsv = new float[3];
        float red = 0;
        float green = 0;
        float blue = 0;
        float all = 0;
        for (int dot : dots) {
            Color.colorToHSV(dot, hsv);
            float weight = 0.02f + hsv[1] * hsv[1] * hsv[2];
            red += Color.red(dot) * weight;
            green += Color.green(dot) * weight;
            blue += Color.blue(dot) * weight;
            all += weight;
        }
        Color.RGBToHSV((int) (red / all), (int) (green / all), (int) (blue / all), hsv);
        // Neither so light that the white names are lost on it, nor so dark that it says nothing.
        hsv[2] = Math.max(0.35f, Math.min(0.62f, hsv[2]));
        return Color.HSVToColor(hsv);
    }

    /** The colour around the record, fading away from it; the home screen stretches it. */
    private static Bitmap ground(int color) {
        Bitmap out = Bitmap.createBitmap(200, 240, Bitmap.Config.ARGB_8888);
        Paint paint = new Paint(Paint.DITHER_FLAG);
        paint.setShader(
                new RadialGradient(
                        100, 100, 175, blend(color, 0.8f), blend(color, 0.3f), Shader.TileMode.CLAMP));
        new Canvas(out).drawPaint(paint);
        return out;
    }

    private static int blend(int color, float much) {
        return Color.rgb(
                Math.round(Color.red(color) * much + Color.red(DARK) * (1 - much)),
                Math.round(Color.green(color) * much + Color.green(DARK) * (1 - much)),
                Math.round(Color.blue(color) * much + Color.blue(DARK) * (1 - much)));
    }

    /** Asks the phone to put it on the home screen; the listener only has to say yes. */
    static void offer(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null || !manager.isRequestPinAppWidgetSupported()) return;
        manager.requestPinAppWidget(new ComponentName(context, ClockWidget.class), null, null);
    }
}
