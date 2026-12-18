package us.materialio.app;

import android.os.Bundle;
import android.app.PictureInPictureParams;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebSettings;
import android.util.Rational;


import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.util.regex.Pattern;

public class MainActivity extends BridgeActivity {
    private static final Pattern YOUTUBE_WIDGET_SCRIPT =
        Pattern.compile("/s/player/[a-zA-Z0-9_-]+/www-widgetapi\\.vflset/www-widgetapi\\.js");
    private static final Pattern YOUTUBE_EMBED = Pattern.compile("/embed/[a-zA-Z0-9_-]{11}");

    private volatile boolean pictureInPicturePlaybackActive = false;
    private volatile boolean automaticPictureInPictureEnabled = true;

    public void setAutomaticPictureInPictureEnabled(boolean enabled) {
        automaticPictureInPictureEnabled = enabled;
        updatePictureInPictureParams();
    }

    public void setPictureInPicturePlaybackActive(boolean active) {
        pictureInPicturePlaybackActive = active;
        updatePictureInPictureParams();
    }

    private void updatePictureInPictureParams() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PictureInPictureParams.Builder params = new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(16, 9));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                params.setAutoEnterEnabled(pictureInPicturePlaybackActive && automaticPictureInPictureEnabled);
            }
            setPictureInPictureParams(params.build());
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ColorTheme.class);
        registerPlugin(AndroidTv.class);
        registerPlugin(AndroidPictureInPicture.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (getBridge() == null) return;
        getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                // Capacitor serves app assets on this host. Let Chromium fetch the official scripts.
                if (!request.isForMainFrame() && "GET".equals(request.getMethod()) &&
                    "https".equals(url.getScheme()) && "www.youtube.com".equals(url.getAuthority()) &&
                    path != null && ("/iframe_api".equals(path) || YOUTUBE_WIDGET_SCRIPT.matcher(path).matches())) {
                    return null;
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (!request.isForMainFrame() && "https".equals(url.getScheme()) &&
                    "www.youtube-nocookie.com".equals(url.getAuthority()) &&
                    path != null && YOUTUBE_EMBED.matcher(path).matches()) {
                    return false;
                }
                return super.shouldOverrideUrlLoading(view, request);
            }
        });
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && pictureInPicturePlaybackActive && automaticPictureInPictureEnabled) {
            enterPictureInPictureMode(new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(16, 9))
                    .build());
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        if (getBridge() != null) {
            com.getcapacitor.PluginHandle plugin = getBridge().getPlugin("AndroidPictureInPicture");
            if (plugin != null && plugin.getInstance() instanceof AndroidPictureInPicture) {
                ((AndroidPictureInPicture) plugin.getInstance())
                        .notifyPictureInPictureModeChanged(isInPictureInPictureMode);
            }
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        WebView webview = getBridge().getWebView();
        webview.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        webview.setVerticalScrollBarEnabled(false);
        webview.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webview.getSettings();
        settings.setMediaPlaybackRequiresUserGesture(false);
    }
}
