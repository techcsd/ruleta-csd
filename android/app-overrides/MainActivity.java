package com.constructorasd.ruleta;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

// Ruleta CSD: envoltorio nativo mínimo. Una pantalla completa con la web de la ruleta (panel de administración
// pensado para el móvil). Mantiene la pantalla encendida, conserva la sesión y permite elegir fotos/archivos
// para el importador. Todo lo demás vive en https://ruleta.constructorasd.com.
public class MainActivity extends Activity {
    private static final String HOST = "ruleta.constructorasd.com";
    private static final String INICIO = "https://" + HOST + "/admin/control";
    private static final int PEDIR_ARCHIVO = 4242;

    private WebView web;
    private ValueCallback<Uri[]> alElegirArchivo;

    @SuppressLint({"SetJavaScriptEnabled"})
    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.parseColor("#0E2A47"));
        getWindow().setNavigationBarColor(Color.parseColor("#0E2A47"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0E2A47"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUserAgentString(s.getUserAgentString() + " RuletaCSD/1.0");
        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false; // dentro de la app
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u)); // enlaces externos: navegador
                } catch (ActivityNotFoundException e) {
                    // sin aplicación que lo abra: se ignora
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // Subir foto / archivo (importador de listas)
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (alElegirArchivo != null) alElegirArchivo.onReceiveValue(null);
                alElegirArchivo = cb;
                try {
                    startActivityForResult(p.createIntent(), PEDIR_ARCHIVO);
                } catch (ActivityNotFoundException e) {
                    alElegirArchivo = null;
                    return false;
                }
                return true;
            }
        });

        String destino = INICIO;
        Uri dato = getIntent() != null ? getIntent().getData() : null;
        if (dato != null && HOST.equals(dato.getHost())) destino = dato.toString();
        if (estado != null) web.restoreState(estado);
        else web.loadUrl(destino);
    }

    @Override
    protected void onActivityResult(int codigo, int resultado, Intent datos) {
        if (codigo == PEDIR_ARCHIVO && alElegirArchivo != null) {
            alElegirArchivo.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultado, datos));
            alElegirArchivo = null;
            return;
        }
        super.onActivityResult(codigo, resultado, datos);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle salida) {
        super.onSaveInstanceState(salida);
        if (web != null) web.saveState(salida);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean enfocado) {
        super.onWindowFocusChanged(enfocado);
        if (enfocado) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
}
