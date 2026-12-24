package io.github.jacques88sudo.onda;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/** Where the music comes out: the car, a loudspeaker, the headphones or the phone itself. */
final class Outputs {
    private static final AudioAttributes MUSIC =
            new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();

    private final AudioManager audio;
    private final Handler later = new Handler(Looper.getMainLooper());
    private final Runnable changed;
    private boolean watching;
    /** For the tests: the simulated phone has only its own loudspeaker. */
    volatile String pretended = "";

    private final AudioDeviceCallback devices =
            new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
                    tell();
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
                    tell();
                }
            };

    Outputs(Context context, Runnable changed) {
        audio = context.getSystemService(AudioManager.class);
        this.changed = changed;
    }

    /** From the first question on, the site hears of every change. */
    void watch() {
        if (watching) return;
        watching = true;
        audio.registerAudioDeviceCallback(devices, later);
    }

    /** The sound moves over a moment after the device is there. */
    private void tell() {
        later.removeCallbacks(changed);
        later.postDelayed(changed, 100);
        later.postDelayed(changed, 1500);
    }

    void release() {
        if (watching) audio.unregisterAudioDeviceCallback(devices);
        later.removeCallbacksAndMessages(null);
    }

    private AudioDeviceInfo now() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            List<AudioDeviceInfo> used = audio.getAudioDevicesForAttributes(MUSIC);
            if (!used.isEmpty()) return used.get(0);
        }
        AudioDeviceInfo best = null;
        for (AudioDeviceInfo device : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            if (best == null || rank(device) > rank(best)) best = device;
        }
        return best;
    }

    private static int rank(AudioDeviceInfo device) {
        return switch (kind(device)) {
            case "bluetooth" -> 3;
            case "wired" -> 2;
            case "speaker" -> 1;
            default -> 0;
        };
    }

    private static String kind(AudioDeviceInfo device) {
        return switch (device.getType()) {
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
                    AudioDeviceInfo.TYPE_BLE_HEADSET,
                    AudioDeviceInfo.TYPE_BLE_SPEAKER ->
                    "bluetooth";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET,
                    AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
                    AudioDeviceInfo.TYPE_LINE_ANALOG,
                    AudioDeviceInfo.TYPE_USB_HEADSET,
                    AudioDeviceInfo.TYPE_USB_DEVICE,
                    AudioDeviceInfo.TYPE_USB_ACCESSORY ->
                    "wired";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker";
            default -> "";
        };
    }

    /** What the site reads: the kind of device and its name. */
    String describe() {
        try {
            JSONObject about = new JSONObject();
            if (!pretended.isEmpty()) {
                return about.put("kind", "bluetooth").put("name", pretended).toString();
            }
            AudioDeviceInfo device = now();
            if (device == null) return "";
            return about.put("kind", kind(device))
                    .put("name", String.valueOf(device.getProductName()))
                    .toString();
        } catch (JSONException impossible) {
            return "";
        }
    }
}
