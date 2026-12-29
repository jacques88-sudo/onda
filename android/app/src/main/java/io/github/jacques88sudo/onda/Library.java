package io.github.jacques88sudo.onda;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.ContentObserver;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.util.JsonWriter;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Answers the site when it asks for the Music folder. It only ever reads. */
final class Library {
    /** Addresses under the site that never leave the phone. */
    private static final String PLACE = Uri.parse(BuildConfig.SITE).getPath() + "__onda/";

    private static final long SCANS = 30_000;

    private final Context context;
    private final Handler later = new Handler(Looper.getMainLooper());
    private final Runnable changed;
    private final ContentObserver observer;
    private final Mac mac;
    private long scannedAt = -SCANS;
    private final File music =
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC);

    /** Hears of songs that come, go or change, once they have stopped doing it. */
    Library(Context context, Mac mac, Runnable changed) {
        this.context = context;
        this.mac = mac;
        this.changed = changed;
        observer =
                new ContentObserver(later) {
                    @Override
                    public void onChange(boolean self) {
                        later.removeCallbacks(changed);
                        later.postDelayed(changed, 3000);
                    }
                };
        context.getContentResolver()
                .registerContentObserver(
                        MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
                        true,
                        observer);
    }

    void close() {
        context.getContentResolver().unregisterContentObserver(observer);
        later.removeCallbacks(changed);
    }

    /**
     * Android lists only the files it has noticed, and may miss some that come by cable. It is
     * asked to look again; if it finds any, the observer hears of it.
     */
    private synchronized void scan() {
        long now = SystemClock.elapsedRealtime();
        if (now - scannedAt < SCANS) return;
        scannedAt = now;
        MediaScannerConnection.scanFile(context, new String[] {music.getPath()}, null, null);
    }

    static String permission() {
        return Build.VERSION.SDK_INT >= 33
                ? Manifest.permission.READ_MEDIA_AUDIO
                : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    boolean allowed() {
        return context.checkSelfPermission(permission()) == PackageManager.PERMISSION_GRANTED;
    }

    /** The answer to a request of the page, or null when it is for the network. */
    WebResourceResponse answer(WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (path == null || !path.startsWith(PLACE) || !Player.ours(url)) return null;
        String asked = path.substring(PLACE.length());
        try {
            if (asked.equals("page")) return SongPage.read(url.getQueryParameter("url"));
            if (asked.startsWith("mac/")) {
                WebResourceResponse answer = mac.answer(asked.substring(4), url);
                return answer == null ? problem(404, "Not Found") : answer;
            }
            if (!allowed()) return problem(403, "Forbidden");
            if (asked.equals("music")) return list();
            if (asked.startsWith("file/")) return file(asked.substring(5), url, request);
        } catch (IOException | RuntimeException error) {
            // Moved or deleted: the site looks at the folder again.
        }
        return problem(404, "Not Found");
    }

    private WebResourceResponse list() throws IOException {
        scan();
        ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 18);
        String[] columns = {
            MediaStore.MediaColumns.DATA,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_MODIFIED,
        };
        String root = music.getPath() + "/";
        try (JsonWriter json = new JsonWriter(new OutputStreamWriter(out, StandardCharsets.UTF_8));
                Cursor rows =
                        context.getContentResolver()
                                .query(
                                        MediaStore.Audio.Media.getContentUri(
                                                MediaStore.VOLUME_EXTERNAL_PRIMARY),
                                        columns,
                                        MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                                        new String[] {Environment.DIRECTORY_MUSIC + "/%"},
                                        null)) {
            if (rows == null) throw new IOException("no answer");
            json.beginArray();
            while (rows.moveToNext()) {
                String path = rows.getString(0);
                if (path == null || !path.startsWith(root)) continue;
                json.beginObject();
                json.name("path").value(path.substring(root.length()));
                json.name("size").value(rows.getLong(1));
                json.name("modified").value(rows.getLong(2) * 1000);
                json.endObject();
            }
            json.endArray();
        }
        return new WebResourceResponse(
                "application/json",
                "utf-8",
                200,
                "OK",
                headers(),
                new ByteArrayInputStream(out.toByteArray()));
    }

    private WebResourceResponse file(String name, Uri url, WebResourceRequest request)
            throws IOException {
        File file = new File(music, name).getCanonicalFile();
        if (!file.getPath().startsWith(music.getCanonicalPath() + "/")) {
            return problem(403, "Forbidden");
        }
        long size = file.length();
        FileInputStream stream = new FileInputStream(file);
        Map<String, String> headers = headers();
        String from = url.getQueryParameter("from");
        String to = url.getQueryParameter("to");
        if (from != null && to != null) {
            // A piece, for whoever reads the tags.
            long start = Long.parseLong(from);
            long end = Math.min(size, Long.parseLong(to));
            stream.getChannel().position(start);
            return new WebResourceResponse(
                    "application/octet-stream",
                    null,
                    200,
                    "OK",
                    headers,
                    new Piece(stream, Math.max(0, end - start)));
        }
        headers.put("Accept-Ranges", "bytes");
        String type = type(name);
        String range = request.getRequestHeaders().get("Range");
        if (range == null || !range.startsWith("bytes=")) {
            return new WebResourceResponse(type, null, 200, "OK", headers, stream);
        }
        // The web view itself skips to the start of the range, but reads on to the end.
        String[] ends = range.substring(6).split("-", 2);
        long start = ends[0].isEmpty() ? 0 : Long.parseLong(ends[0]);
        long end = ends.length < 2 || ends[1].isEmpty() ? size - 1 : Long.parseLong(ends[1]);
        end = Math.min(end, size - 1);
        headers.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
        return new WebResourceResponse(
                type, null, 206, "Partial Content", headers, new Piece(stream, end + 1));
    }

    static Map<String, String> headers() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return headers;
    }

    private static WebResourceResponse problem(int code, String reason) {
        return new WebResourceResponse(
                "text/plain",
                "utf-8",
                code,
                reason,
                headers(),
                new ByteArrayInputStream(new byte[0]));
    }

    static String type(String name) {
        switch (name.substring(name.lastIndexOf('.') + 1).toLowerCase()) {
            case "flac":
                return "audio/flac";
            case "m4a":
            case "mp4":
                return "audio/mp4";
            case "aac":
                return "audio/aac";
            case "wav":
                return "audio/wav";
            case "ogg":
            case "oga":
            case "opus":
                return "audio/ogg";
            case "weba":
            case "webm":
                return "audio/webm";
            default:
                return "audio/mpeg";
        }
    }

    /** The first bytes of a stream, and no more. */
    private static final class Piece extends FilterInputStream {
        private long left;

        Piece(InputStream in, long length) {
            super(in);
            left = length;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int value = super.read();
            if (value >= 0) left--;
            return value;
        }

        @Override
        public int read(byte[] bytes, int offset, int length) throws IOException {
            if (left <= 0) return -1;
            int count = super.read(bytes, offset, (int) Math.min(length, left));
            if (count > 0) left -= count;
            return count;
        }

        @Override
        public long skip(long count) throws IOException {
            long skipped = super.skip(Math.min(count, left));
            left -= skipped;
            return skipped;
        }

        @Override
        public int available() {
            return (int) Math.min(Integer.MAX_VALUE, left);
        }
    }
}
