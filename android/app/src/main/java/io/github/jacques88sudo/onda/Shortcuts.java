package io.github.jacques88sudo.onda;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.util.Log;

import java.util.List;

/** Playlists with an icon of their own on the home screen of the phone. */
final class Shortcuts {
    /** What the site needs to know which playlist was touched. */
    static final String LIST = "list";

    private Shortcuts() {}

    static boolean possible(Context context) {
        ShortcutManager manager = context.getSystemService(ShortcutManager.class);
        return manager != null && manager.isRequestPinShortcutSupported();
    }

    /** Asks the phone to put it on the home screen; the listener only has to say yes. */
    static void offer(Context context, String list, String name, Bitmap picture) {
        ShortcutInfo icon =
                new ShortcutInfo.Builder(context, list)
                        .setShortLabel(name)
                        .setIcon(Icon.createWithAdaptiveBitmap(picture))
                        .setIntent(
                                new Intent(context, MainActivity.class)
                                        .setAction(Intent.ACTION_VIEW)
                                        .putExtra(LIST, list))
                        .build();
        ShortcutManager manager = context.getSystemService(ShortcutManager.class);
        try {
            // One already there takes the new name and picture.
            manager.updateShortcuts(List.of(icon));
            manager.requestPinShortcut(icon, null);
        } catch (IllegalStateException | IllegalArgumentException refused) {
            Log.w("Onda", "icon refused", refused);
        }
    }
}
