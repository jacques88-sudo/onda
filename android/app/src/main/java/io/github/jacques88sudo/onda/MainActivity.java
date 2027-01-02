package io.github.jacques88sudo.onda;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.FrameLayout;

import java.util.ArrayList;
import java.util.List;

/** The window of Onda. What is inside, music included, lives in {@link Player}. */
public final class MainActivity extends Activity {
    private static final int ASK_MUSIC = 1;
    private static final int PICK_FILES = 2;
    private static final int ASK_CAR = 3;
    private static final int ASK_LOCK = 4;
    private static final String LOCK = "android.permission.POST_NOTIFICATIONS";

    private FrameLayout frame;
    private Player player;
    private ValueCallback<Uri[]> picking;
    /** Android shows its request only a couple of times: after that the way is the settings. */
    private boolean asked;
    private boolean askedCar;
    private boolean askedLock;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        frame = new FrameLayout(this);
        getWindow().setDecorFitsSystemWindows(false);
        frame.setOnApplyWindowInsetsListener(
                (view, insets) -> {
                    Insets room =
                            insets.getInsets(
                                    WindowInsets.Type.systemBars()
                                            | WindowInsets.Type.displayCutout()
                                            | WindowInsets.Type.ime());
                    view.setPadding(room.left, room.top, room.right, room.bottom);
                    return WindowInsets.CONSUMED;
                });
        setContentView(frame);
        paint();

        // Already there, and maybe playing, if the car or the headphones woke it up before.
        player = Player.get(this);
        // After a rotation or a restart the same text would arrive twice.
        if (state == null) receive(getIntent());
        player.show(this, frame);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receive(intent);
    }

    /** Keeps what "Condividi" of another app or an icon of the home screen asks for. */
    private void receive(Intent intent) {
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String list = intent.getStringExtra(Shortcuts.LIST);
        if (list != null) player.open(list);
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null || text.isBlank()) return;
        player.receive(text);
    }

    /** Follows the light or dark look of the phone around the page. */
    private void paint() {
        frame.setBackgroundColor(getColor(R.color.ground));
        boolean night =
                (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                        == Configuration.UI_MODE_NIGHT_YES;
        int dark =
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        getWindow().getDecorView().getWindowInsetsController()
                .setSystemBarsAppearance(night ? 0 : dark, dark);
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        paint();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // The music goes on, as in any other player.
        if (!player.back()) moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        player.leave(this);
        // Closed by the listener and not by Android, which may only want the memory of the screen.
        if (isFinishing() && Player.current == player) player.close();
        super.onDestroy();
    }

    /* ---------- permission ---------- */

    void askForMusic() {
        if (player.library.allowed()) {
            player.allowed(true);
            return;
        }
        if (asked && !shouldShowRequestPermissionRationale(Library.permission())) {
            openSettings();
            player.allowed(false);
            return;
        }
        asked = true;
        requestPermissions(new String[] {Library.permission()}, ASK_MUSIC);
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (player != null) player.seen();
    }

    /** The page of Onda in the settings of the phone: permissions, battery. */
    void openSettings() {
        startActivity(
                new Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getPackageName(), null)));
    }

    /** The car can be recognised when it comes back only with this permission. */
    void askForCar() {
        if (player.meetsCar()) return;
        if (askedCar && !shouldShowRequestPermissionRationale(Player.CAR)) {
            openSettings();
            return;
        }
        askedCar = true;
        requestPermissions(new String[] {Player.CAR}, ASK_CAR);
    }

    /** What the clock needs to come over the locked screen; each is asked for once. */
    void askForLock() {
        if (!LockClock.mayTell(this)) {
            if (askedLock && !shouldShowRequestPermissionRationale(LOCK)) openSettings();
            else requestPermissions(new String[] {LOCK}, ASK_LOCK);
            askedLock = true;
        } else if (!LockClock.mayCover(this)) {
            Uri own = Uri.fromParts("package", getPackageName(), null);
            startActivity(
                    new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).setData(own));
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] answers) {
        boolean yes = answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED;
        if (request == ASK_LOCK && yes) askForLock();
        if (request == ASK_MUSIC) player.allowed(yes);
    }

    /* ---------- choosing files ---------- */

    final class Files extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> answer, FileChooserParams asked) {
            if (picking != null) picking.onReceiveValue(null);
            picking = answer;
            List<String> types = new ArrayList<>();
            for (String type : asked.getAcceptTypes()) if (type.contains("/")) types.add(type);
            Intent intent =
                    new Intent(Intent.ACTION_GET_CONTENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(types.size() == 1 ? types.get(0) : "*/*")
                            .putExtra(
                                    Intent.EXTRA_ALLOW_MULTIPLE,
                                    asked.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            if (types.size() > 1) {
                intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
            }
            try {
                startActivityForResult(intent, PICK_FILES);
                return true;
            } catch (ActivityNotFoundException missing) {
                picking = null;
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK_FILES || picking == null) return;
        List<Uri> chosen = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData many = data.getClipData();
            if (many != null) {
                for (int i = 0; i < many.getItemCount(); i++) {
                    chosen.add(many.getItemAt(i).getUri());
                }
            } else if (data.getData() != null) {
                chosen.add(data.getData());
            }
        }
        picking.onReceiveValue(chosen.isEmpty() ? null : chosen.toArray(new Uri[0]));
        picking = null;
    }
}
