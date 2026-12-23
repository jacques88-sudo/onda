package io.github.jacques88sudo.onda;

import android.bluetooth.BluetoothDevice;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The car is back while Onda is closed: opens it, and the music goes on once the sound is there. */
public final class CarReceiver extends BroadcastReceiver {
    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context context, Intent intent) {
        String waiting = Playback.waitingFor(context);
        if (waiting.isEmpty()) return;
        if (BuildConfig.DEBUG && intent.hasExtra("pretend")) {
            // The simulated phone has no car: first it is near, then the sound can go there.
            if (Player.current == null) PlaybackService.wake(context, PlaybackService.CAR);
            else Player.current.playback.found(intent.getStringExtra("pretend"));
            return;
        }
        // While Onda is open it notices by itself.
        if (Player.current != null) return;
        if (!BluetoothDevice.ACTION_ACL_CONNECTED.equals(intent.getAction())) return;
        BluetoothDevice device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
        if (device == null) return;
        try {
            if (waiting.equals(device.getName()) || waiting.equals(device.getAlias())) {
                PlaybackService.wake(context, PlaybackService.CAR);
            }
        } catch (SecurityException refused) {
            // The permission was taken back.
        }
    }
}
