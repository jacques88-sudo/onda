package io.github.jacques88sudo.onda;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.view.KeyEvent;

/** The play button of the car or of the headphones, when Onda is closed. */
public final class ButtonReceiver extends BroadcastReceiver {
    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context context, Intent intent) {
        if (!Intent.ACTION_MEDIA_BUTTON.equals(intent.getAction())) return;
        KeyEvent key = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
        if (key == null) return;
        if (Player.current != null) {
            Player.current.playback.session.getController().dispatchMediaButtonEvent(key);
            return;
        }
        if (key.getAction() != KeyEvent.ACTION_DOWN || key.getRepeatCount() > 0) return;
        switch (key.getKeyCode()) {
            case KeyEvent.KEYCODE_MEDIA_PLAY,
                    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                    KeyEvent.KEYCODE_HEADSETHOOK ->
                    PlaybackService.wake(context, "play");
            default -> {}
        }
    }
}
