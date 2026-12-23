package io.github.jacques88sudo.onda;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;

import java.io.IOException;
import java.io.OutputStream;

/** Writes one file at a time among the phone's downloads. */
final class Downloads {
    private final ContentResolver files;
    private Uri file;
    private OutputStream out;

    Downloads(ContentResolver files) {
        this.files = files;
    }

    synchronized boolean open(String name, String type) {
        close(false);
        ContentValues about = new ContentValues();
        about.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        about.put(MediaStore.MediaColumns.MIME_TYPE, type);
        about.put(MediaStore.MediaColumns.IS_PENDING, 1);
        try {
            file = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about);
            out = file == null ? null : files.openOutputStream(file);
            return out != null;
        } catch (IOException | RuntimeException error) {
            return false;
        }
    }

    synchronized boolean write(String base64) {
        if (out == null) return false;
        try {
            out.write(Base64.decode(base64, Base64.DEFAULT));
            return true;
        } catch (IOException | RuntimeException error) {
            return false;
        }
    }

    /** Shows the file to the listener, or throws it away when it is not whole. */
    synchronized boolean close(boolean whole) {
        if (file == null) return false;
        boolean good = whole && out != null;
        try {
            if (out != null) out.close();
        } catch (IOException error) {
            good = false;
        }
        if (good) {
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            good = files.update(file, done, null, null) > 0;
        } else {
            files.delete(file, null, null);
        }
        file = null;
        out = null;
        return good;
    }
}
