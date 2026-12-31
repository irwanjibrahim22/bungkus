package app.bungkus.shell;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Menghidangkan assets/www melalui https://appassets.androidplatform.net/ supaya modul ES,
 * fetch(), localStorage dan laluan mutlak ("/css/app.css") berfungsi seperti di laman sebenar.
 * Domain itu dikhaskan oleh Google untuk kegunaan ini dan tidak pernah wujud di internet.
 */
final class AssetServer {
    static final String HOST = "appassets.androidplatform.net";
    static final String START_URL = "https://" + HOST + "/";
    private static final String ROOT = "www/";

    private final AssetManager assets;

    AssetServer(AssetManager assets) {
        this.assets = assets;
    }

    static boolean owns(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost());
    }

    WebResourceResponse handle(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!owns(uri)) return null;

        String path = uri.getPath();
        path = path == null ? "" : path.replaceAll("^/+", "");
        String name = resolve(path, request.isForMainFrame());
        if (name == null) return text(404, "Not Found");

        try {
            InputStream in = assets.open(ROOT + name, AssetManager.ACCESS_RANDOM);
            // Untuk aset APK, available() memulangkan baki saiz sebenar.
            long total = in.available();
            Map<String, String> headers = new HashMap<>();
            headers.put("Accept-Ranges", "bytes");
            headers.put("Cache-Control", "no-cache");

            String mime = mimeOf(name);
            String charset = isText(mime) ? "utf-8" : null;
            long[] range = parseRange(header(request, "Range"), total);
            if (range == null) {
                headers.put("Content-Length", String.valueOf(total));
                return new WebResourceResponse(mime, charset, 200, "OK", headers, in);
            }
            // WebView sendiri melangkau ke permulaan julat, jadi strim mesti bermula dari bait 0.
            // Kita hanya menamatkannya pada hujung julat.
            long length = range[1] - range[0] + 1;
            headers.put("Content-Length", String.valueOf(length));
            headers.put("Content-Range", "bytes " + range[0] + "-" + range[1] + "/" + total);
            return new WebResourceResponse(mime, charset, 206, "Partial Content", headers,
                    new LimitedStream(in, range[1] + 1));
        } catch (IOException e) {
            return text(404, "Not Found");
        }
    }

    /** Memadankan URL dengan fail; laluan SPA yang tidak wujud kembali ke index.html. */
    private String resolve(String path, boolean mainFrame) {
        if (path.isEmpty()) return "index.html";
        if (path.endsWith("/")) {
            if (exists(path + "index.html")) return path + "index.html";
        } else {
            if (exists(path)) return path;
            if (exists(path + ".html")) return path + ".html";
            if (exists(path + "/index.html")) return path + "/index.html";
        }
        String last = path.substring(path.lastIndexOf('/') + 1);
        return mainFrame && last.indexOf('.') < 0 ? "index.html" : null;
    }

    private boolean exists(String name) {
        try (InputStream ignored = assets.open(ROOT + name)) {
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    private static String header(WebResourceRequest request, String name) {
        Map<String, String> headers = request.getRequestHeaders();
        if (headers == null) return null;
        for (Map.Entry<String, String> h : headers.entrySet()) {
            if (name.equalsIgnoreCase(h.getKey())) return h.getValue();
        }
        return null;
    }

    /** Menyokong satu julat sahaja; selain itu null, iaitu hantar fail penuh. */
    static long[] parseRange(String value, long total) {
        if (value == null || !value.startsWith("bytes=") || value.indexOf(',') >= 0) return null;
        int dash = value.indexOf('-');
        if (dash < 0) return null;
        try {
            String a = value.substring(6, dash).trim();
            String b = value.substring(dash + 1).trim();
            long start;
            long end = total - 1;
            if (a.isEmpty()) {
                start = Math.max(0, total - Long.parseLong(b));
            } else {
                start = Long.parseLong(a);
                if (!b.isEmpty()) end = Math.min(end, Long.parseLong(b));
            }
            return start <= end ? new long[] {start, end} : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static WebResourceResponse text(int status, String message) {
        return new WebResourceResponse("text/plain", "utf-8", status, message,
                new HashMap<String, String>(), new ByteArrayInputStream(message.getBytes()));
    }

    private static boolean isText(String mime) {
        return mime.startsWith("text/") || mime.equals("application/json")
                || mime.equals("image/svg+xml") || mime.equals("application/manifest+json");
    }

    private static final Map<String, String> MIME = new HashMap<>();
    static {
        String[] t = {
            "html", "text/html", "htm", "text/html", "css", "text/css",
            "js", "text/javascript", "mjs", "text/javascript", "json", "application/json",
            "map", "application/json", "webmanifest", "application/manifest+json",
            "txt", "text/plain", "xml", "text/xml", "csv", "text/csv", "md", "text/plain",
            "wasm", "application/wasm", "pdf", "application/pdf",
            "png", "image/png", "jpg", "image/jpeg", "jpeg", "image/jpeg", "gif", "image/gif",
            "webp", "image/webp", "avif", "image/avif", "svg", "image/svg+xml",
            "ico", "image/x-icon", "bmp", "image/bmp",
            "woff", "font/woff", "woff2", "font/woff2", "ttf", "font/ttf", "otf", "font/otf",
            "mp3", "audio/mpeg", "ogg", "audio/ogg", "wav", "audio/wav", "m4a", "audio/mp4",
            "aac", "audio/aac", "flac", "audio/flac",
            "mp4", "video/mp4", "webm", "video/webm", "vtt", "text/vtt",
        };
        for (int i = 0; i < t.length; i += 2) MIME.put(t[i], t[i + 1]);
    }

    static String mimeOf(String name) {
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String mime = MIME.get(ext);
        return mime != null ? mime : "application/octet-stream";
    }

    private static final class LimitedStream extends FilterInputStream {
        private long left;

        LimitedStream(InputStream in, long limit) {
            super(in);
            left = limit;
        }

        @Override public int read() throws IOException {
            if (left <= 0) return -1;
            int b = in.read();
            if (b >= 0) left--;
            return b;
        }

        @Override public int read(byte[] buf, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = in.read(buf, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override public long skip(long n) throws IOException {
            long skipped = in.skip(Math.min(n, left));
            left -= skipped;
            return skipped;
        }

        @Override public int available() throws IOException {
            return (int) Math.min(in.available(), left);
        }
    }
}
