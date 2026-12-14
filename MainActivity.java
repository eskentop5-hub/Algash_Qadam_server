package kz.juz40.firststep;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

// Оболочка сайта «Первый шаг». Страницы своего сайта открываются внутри, всё остальное
// (WhatsApp, звонок, почта, 2ГИС, OpenStreetMap) уходит в приложения телефона.
// Никаких разрешений, кроме интернета: ни геолокации, ни контактов, ни камеры.
public class MainActivity extends Activity {
    private static final int FILE_REQUEST = 7;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String appHost;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        appHost = Uri.parse(BuildConfig.APP_URL).getHost();
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // localStorage: профиль и коды заявок хранятся только на телефоне
        s.setSupportMultipleWindows(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setUserAgentString(s.getUserAgentString() + " FirstStepAPK/" + BuildConfig.VERSION_NAME);

        web.addJavascriptInterface(new Bridge(), "FirstStepAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return openOutside(request.getUrl());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                // Нет сети и страницы ещё нет в кэше: показываем свою страницу с кнопкой «Повторить»
                if (request.isForMainFrame()) view.loadUrl("file:///android_asset/offline.html");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // Загрузка фото диплома на экране достижений (файл остаётся на телефоне)
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_REQUEST);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (state != null) web.restoreState(state);
        else web.loadUrl(BuildConfig.APP_URL + "/app");
    }

    // true: ссылку открывает другое приложение; false: страница своего сайта, открываем внутри
    private boolean openOutside(Uri uri) {
        String scheme = uri.getScheme();
        boolean isWeb = "https".equals(scheme) || "http".equals(scheme);
        if (isWeb && appHost != null && appHost.equals(uri.getHost())) return false;
        if ("file".equals(scheme)) return false;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // нет подходящего приложения: просто остаёмся на странице
        }
        return true;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    // Вызывается из сайта: src/native.ts
    private class Bridge {
        @JavascriptInterface
        public void copy(String text) {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Первый шаг", text));
        }

        @JavascriptInterface
        public void share(String text) {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            Intent chooser = Intent.createChooser(send, null);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(chooser);
        }

        @JavascriptInterface
        public void retry() {
            runOnUiThread(() -> web.loadUrl(BuildConfig.APP_URL + "/app"));
        }
    }
}
