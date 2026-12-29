package io.github.jacques88sudo.onda;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.WebResourceResponse;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * The music kept on the listener's own computer, which Navidrome hands out inside a private
 * network. The site shows the list and asks for songs; the address and the way in stay here.
 */
final class Mac {
    /** Everything taken from the computer goes under here, and nothing else is ever touched. */
    static final String FOLDER = Environment.DIRECTORY_MUSIC + "/Onda/";

    private final Context context;
    private final SharedPreferences memory;
    private final Consumer<String> tell;
    /** One song at a time: the computer reads them from a slow disk. */
    private final ExecutorService line = Executors.newSingleThreadExecutor();
    private final Set<String> waiting = ConcurrentHashMap.newKeySet();

    /** `tell` hands the site a line of JSON about a song on its way. */
    Mac(Context context, Consumer<String> tell) {
        this.context = context;
        this.tell = tell;
        memory = context.getSharedPreferences("mac", Context.MODE_PRIVATE);
    }

    void close() {
        waiting.clear();
        line.shutdownNow();
    }

    /** Keeps the way in, never the password itself. An empty address forgets it. */
    boolean join(String address, String user, String password) {
        waiting.clear();
        if (address.isEmpty()) {
            memory.edit().clear().apply();
            return true;
        }
        Uri url = Uri.parse(address);
        boolean web = "http".equals(url.getScheme()) || "https".equals(url.getScheme());
        if (!web || url.getHost() == null || url.getHost().isEmpty()) return false;
        byte[] random = new byte[12];
        new SecureRandom().nextBytes(random);
        String salt = hex(random);
        memory.edit()
                .putString("address", address.replaceAll("/+$", ""))
                .putString("user", user)
                .putString("salt", salt)
                .putString("token", md5(password + salt))
                .apply();
        return true;
    }

    /** Where it is and who enters, for the site to show. Empty when there is none. */
    String about() {
        String address = memory.getString("address", "");
        if (address.isEmpty()) return "";
        try {
            return new JSONObject()
                    .put("address", address)
                    .put("user", memory.getString("user", ""))
                    .toString();
        } catch (JSONException impossible) {
            return "";
        }
    }

    /** What the site may read: the list, a page at a time, and the covers. */
    WebResourceResponse answer(String asked, Uri url) throws IOException {
        if (memory.getString("address", "").isEmpty()) return null;
        if (asked.equals("songs")) {
            int from = Integer.parseInt(url.getQueryParameter("from"));
            return later(
                    "application/json",
                    "search3",
                    "query=&artistCount=0&albumCount=0&songCount=500&songOffset=" + from);
        }
        if (asked.startsWith("cover/")) {
            return later("image/*", "getCoverArt", "size=160&id=" + Uri.encode(asked.substring(6)));
        }
        return null;
    }

    /** The computer may be slow or away: it is asked only when somebody reads the answer. */
    private WebResourceResponse later(String type, String what, String with) {
        return new WebResourceResponse(
                type, "utf-8", 200, "OK", Library.headers(), new Later(() -> open(what, with)));
    }

    private HttpURLConnection connect(String what, String with) throws IOException {
        URL url =
                new URL(
                        memory.getString("address", "")
                                + "/rest/"
                                + what
                                + "?v=1.16.1&c=Onda&f=json&u="
                                + Uri.encode(memory.getString("user", ""))
                                + "&s="
                                + memory.getString("salt", "")
                                + "&t="
                                + memory.getString("token", "")
                                + "&"
                                + with);
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setConnectTimeout(12_000);
        connection.setReadTimeout(30_000);
        // The way in is written in the address: it must not follow to another one.
        connection.setInstanceFollowRedirects(false);
        return connection;
    }

    private InputStream open(String what, String with) throws IOException {
        HttpURLConnection connection = connect(what, with);
        if (connection.getResponseCode() != 200) {
            connection.disconnect();
            throw new IOException("status");
        }
        return connection.getInputStream();
    }

    /* ---------- songs on their way ---------- */

    void take(String id, String path, long size) {
        if (!waiting.add(id)) return;
        line.execute(
                () -> {
                    if (!waiting.contains(id)) {
                        say(id, "stopped", 0);
                        return;
                    }
                    String end;
                    try {
                        end = fetch(id, path, size) ? "done" : "stopped";
                    } catch (Taken there) {
                        end = "taken";
                    } catch (IOException | RuntimeException error) {
                        end = "failed";
                    }
                    waiting.remove(id);
                    say(id, end, 1);
                });
    }

    void stop() {
        waiting.clear();
    }

    private void say(String id, String state, double part) {
        try {
            tell.accept(
                    new JSONObject()
                            .put("id", id)
                            .put("state", state)
                            .put("part", part)
                            .toString());
        } catch (JSONException impossible) {
            // Numbers and words only.
        }
    }

    /** Another file has that name and place: it is left as it is. */
    private static final class Taken extends IOException {}

    /** False when it was stopped half way. A song that is not whole is never left behind. */
    private boolean fetch(String id, String path, long size) throws IOException {
        int cut = path.lastIndexOf('/');
        String folder = FOLDER + path.substring(0, cut + 1);
        String name = path.substring(cut + 1);
        for (String part : path.split("/", -1)) {
            if (part.isEmpty() || part.equals(".") || part.equals("..")) throw new IOException("path");
        }
        ContentResolver files = context.getContentResolver();
        Uri songs = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        try (Cursor there =
                files.query(
                        songs,
                        new String[] {MediaStore.MediaColumns.SIZE},
                        MediaStore.MediaColumns.RELATIVE_PATH
                                + " = ? AND "
                                + MediaStore.MediaColumns.DISPLAY_NAME
                                + " = ?",
                        new String[] {folder, name},
                        null)) {
            if (there != null && there.moveToFirst()) {
                if (there.getLong(0) == size) return true;
                throw new Taken();
            }
        }

        say(id, "busy", 0);
        HttpURLConnection connection = connect("download", "id=" + Uri.encode(id));
        Uri file = null;
        boolean whole = false;
        try {
            String type = connection.getContentType();
            // Navidrome answers 200 also to say no, in words.
            if (connection.getResponseCode() != 200 || type == null || type.contains("json")) {
                throw new IOException("refused");
            }
            ContentValues about = new ContentValues();
            about.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            about.put(MediaStore.MediaColumns.RELATIVE_PATH, folder);
            about.put(MediaStore.MediaColumns.MIME_TYPE, Library.type(name));
            about.put(MediaStore.MediaColumns.IS_PENDING, 1);
            file = files.insert(songs, about);
            if (file == null) throw new FileNotFoundException();
            long got = 0;
            int told = 0;
            try (InputStream in = connection.getInputStream();
                    OutputStream out = files.openOutputStream(file)) {
                byte[] bytes = new byte[1 << 16];
                for (int n; (n = in.read(bytes)) >= 0; ) {
                    if (!waiting.contains(id)) return false;
                    out.write(bytes, 0, n);
                    got += n;
                    int tenth = (int) (got * 20 / Math.max(1, size));
                    if (tenth > told) {
                        told = tenth;
                        say(id, "busy", Math.min(1, (double) got / size));
                    }
                }
            }
            if (got != size) throw new IOException("not whole");
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            whole = files.update(file, done, null, null) > 0;
            if (!whole) throw new IOException("not kept");
            return true;
        } finally {
            connection.disconnect();
            if (file != null && !whole) files.delete(file, null, null);
        }
    }

    private static String md5(String text) {
        try {
            // What the protocol of Navidrome asks for.
            return hex(
                    MessageDigest.getInstance("MD5")
                            .digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format("%02x", b));
        return out.toString();
    }

    private interface Source {
        InputStream open() throws IOException;
    }

    /** A stream that starts when it is first read. */
    private static final class Later extends InputStream {
        private final Source source;
        private InputStream in;

        Later(Source source) {
            this.source = source;
        }

        private InputStream in() throws IOException {
            if (in == null) in = source.open();
            return in;
        }

        @Override
        public int read() throws IOException {
            return in().read();
        }

        @Override
        public int read(byte[] bytes, int offset, int length) throws IOException {
            return in().read(bytes, offset, length);
        }

        @Override
        public void close() throws IOException {
            if (in != null) in.close();
        }
    }
}
