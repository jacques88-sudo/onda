package io.github.jacques88sudo.onda;

import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Set;

/** Reads the public page of a song, to know the title and the artist behind a shared link. */
final class SongPage {
    private static final Set<String> SITES =
            Set.of(
                    "shazam.com",
                    "www.shazam.com",
                    "open.spotify.com",
                    "spotify.link",
                    "www.deezer.com",
                    "link.deezer.com");
    /** The title is at the top of the page. */
    private static final int ENOUGH = 400_000;

    private SongPage() {}

    static WebResourceResponse read(String address) throws IOException {
        if (address == null) throw new IOException("no address");
        for (int hops = 0; hops < 6; hops++) {
            Uri url = Uri.parse(address);
            if (!"https".equals(url.getScheme()) || !SITES.contains(url.getHost())) {
                throw new IOException("not a page of songs");
            }
            HttpURLConnection line = (HttpURLConnection) new URL(address).openConnection();
            try {
                line.setInstanceFollowRedirects(false);
                line.setConnectTimeout(8000);
                line.setReadTimeout(8000);
                line.setRequestProperty("Accept", "text/html");
                line.setRequestProperty("Accept-Language", "it,en;q=0.8");
                int code = line.getResponseCode();
                String next = line.getHeaderField("Location");
                if (code >= 300 && code < 400 && next != null) {
                    address = new URL(new URL(address), next).toString();
                    continue;
                }
                if (code != 200) throw new IOException("answer " + code);
                return new WebResourceResponse(
                        "text/plain",
                        "utf-8",
                        200,
                        "OK",
                        Library.headers(),
                        new ByteArrayInputStream(top(line.getInputStream())));
            } finally {
                line.disconnect();
            }
        }
        throw new IOException("too many turns");
    }

    private static byte[] top(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] piece = new byte[16384];
        int count;
        while (out.size() < ENOUGH && (count = in.read(piece)) > 0) out.write(piece, 0, count);
        return out.toByteArray();
    }
}
