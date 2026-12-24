package io.github.jacques88sudo.onda;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.Build;
import android.util.Log;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.Map;

/** The song and its buttons on the home screen of the phone. */
public final class Widget extends AppWidgetProvider {
    private static final int SIDE = 320;
    /** The picture already made ready, and the one it comes from. */
    private static Bitmap from;
    private static Bitmap cover;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refresh(context);
    }

    @Override
    public void onEnabled(Context context) {
        refresh(context);
    }

    private static SharedPreferences memory(Context context) {
        return context.getSharedPreferences("widget", Context.MODE_PRIVATE);
    }

    private static File picture(Context context) {
        return new File(context.getFilesDir(), "widget.webp");
    }

    /** Draws it again, and remembers the song for when Android closes Onda. */
    static void refresh(Context context) {
        Playback playback = Playback.current;
        if (playback != null && !playback.title.isEmpty()) {
            memory(context)
                    .edit()
                    .putString("title", playback.title)
                    .putString("artist", playback.artist)
                    .apply();
            if (playback.artwork != from) {
                from = playback.artwork;
                cover = from == null ? null : round(from);
                keep(context);
            }
        } else if (cover == null) {
            cover = BitmapFactory.decodeFile(picture(context).getPath());
        }
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName own = new ComponentName(context, Widget.class);
        // Phones without a home screen of their own have no manager.
        if (manager == null || manager.getAppWidgetIds(own).length == 0) return;
        boolean playing = playback != null && playback.playing;
        manager.updateAppWidget(own, views(context, playing));
    }

    private static void keep(Context context) {
        File file = picture(context);
        if (cover == null) {
            if (file.exists() && !file.delete()) Log.w("Onda", "old picture kept");
            return;
        }
        try (FileOutputStream out = new FileOutputStream(file)) {
            cover.compress(Bitmap.CompressFormat.WEBP_LOSSY, 85, out);
        } catch (IOException full) {
            Log.w("Onda", "picture not kept", full);
        }
    }

    /** Small, square and with round corners. */
    private static Bitmap round(Bitmap picture) {
        int side = Math.min(picture.getWidth(), picture.getHeight());
        float scale = (float) SIDE / side;
        Matrix place = new Matrix();
        place.setTranslate((side - picture.getWidth()) / 2f, (side - picture.getHeight()) / 2f);
        place.postScale(scale, scale);
        BitmapShader shader =
                new BitmapShader(picture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        shader.setLocalMatrix(place);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        paint.setShader(shader);
        Bitmap out = Bitmap.createBitmap(SIDE, SIDE, Bitmap.Config.ARGB_8888);
        new Canvas(out).drawRoundRect(0, 0, SIDE, SIDE, SIDE * 0.14f, SIDE * 0.14f, paint);
        return out;
    }

    private static RemoteViews views(Context context, boolean playing) {
        RemoteViews row = fill(context, R.layout.widget_row, playing);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return row;
        RemoteViews narrow = fill(context, R.layout.widget_row, playing);
        narrow.setViewVisibility(R.id.previous, View.GONE);
        narrow.setViewVisibility(R.id.next, View.GONE);
        return new RemoteViews(
                Map.of(
                        new SizeF(110, 40), narrow,
                        new SizeF(230, 40), row,
                        new SizeF(180, 154), fill(context, R.layout.widget_tall, playing)));
    }

    private static RemoteViews fill(Context context, int layout, boolean playing) {
        SharedPreferences memory = memory(context);
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        views.setTextViewText(R.id.title, memory.getString("title", "Onda"));
        views.setTextViewText(R.id.artist, memory.getString("artist", "Tocca per ascoltare"));
        if (cover != null) views.setImageViewBitmap(R.id.cover, cover);
        else views.setImageViewResource(R.id.cover, R.mipmap.ic_launcher);
        views.setImageViewResource(
                R.id.play, playing ? R.drawable.ic_pause : R.drawable.ic_play);
        views.setContentDescription(R.id.play, playing ? "Pausa" : "Riproduci");
        views.setOnClickPendingIntent(android.R.id.background, PlaybackService.open(context));
        views.setOnClickPendingIntent(R.id.previous, key(context, "previous", 11));
        views.setOnClickPendingIntent(R.id.play, key(context, "toggle", 12));
        views.setOnClickPendingIntent(R.id.next, key(context, "next", 13));
        return views;
    }

    /** A touch on the widget may open Onda without its window, as the button of the car does. */
    private static PendingIntent key(Context context, String press, int code) {
        return PendingIntent.getForegroundService(
                context,
                code,
                new Intent(context, PlaybackService.class)
                        .putExtra(PlaybackService.PRESS, press),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Asks the phone to put it on the home screen; the listener only has to say yes. */
    static void offer(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null || !manager.isRequestPinAppWidgetSupported()) return;
        manager.requestPinAppWidget(new ComponentName(context, Widget.class), null, null);
    }
}
