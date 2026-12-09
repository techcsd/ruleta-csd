package com.constructorasd.ruleta;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

// Ruleta CSD: envoltorio nativo mínimo. Una pantalla completa con la web de la ruleta (panel de administración
// pensado para el móvil). Mantiene la pantalla encendida, conserva la sesión, permite elegir fotos/archivos para el
// importador y guarda en Descargas los archivos que genera la web (Excel/PDF/Word del inventario).
public class MainActivity extends Activity {
    private static final String HOST = "ruleta.constructorasd.com";
    private static final String INICIO = "https://" + HOST + "/admin/control";
    private static final int PEDIR_ARCHIVO = 4242;

    // Intercepta las descargas de la web (enlaces <a download> con URL blob:) y las entrega a Android.
    private static final String JS_DESCARGAS =
        "(function(){if(window.__ruletaDescargas)return;window.__ruletaDescargas=true;"
        + "var oc=HTMLAnchorElement.prototype.click;"
        + "HTMLAnchorElement.prototype.click=function(){var a=this;"
        + "if(a.download&&a.href&&a.href.indexOf('blob:')===0&&window.RuletaAndroid){"
        + "fetch(a.href).then(function(r){return r.blob()}).then(function(b){var fr=new FileReader();"
        + "fr.onloadend=function(){var d=String(fr.result);window.RuletaAndroid.guardar(d.substring(d.indexOf(',')+1),b.type||'application/octet-stream',a.download)};"
        + "fr.readAsDataURL(b)});return;}"
        + "return oc.apply(this,arguments)}})();";

    private WebView web;
    private ValueCallback<Uri[]> alElegirArchivo;

    // Puente JavaScript → Android (solo lo usa la web de la ruleta, cargada desde HOST).
    private class Puente {
        @JavascriptInterface
        public void guardar(String base64, String mime, String nombre) {
            try {
                byte[] datos = Base64.decode(base64, Base64.DEFAULT);
                String limpio = nombre.replaceAll("[\\\\/:*?\"<>|]", "_");
                Uri uri = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.DISPLAY_NAME, limpio);
                    v.put(MediaStore.Downloads.MIME_TYPE, mime);
                    v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    ContentResolver cr = getContentResolver();
                    uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (uri == null) throw new Exception("sin destino");
                    try (OutputStream os = cr.openOutputStream(uri)) {
                        os.write(datos);
                    }
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    File f = new File(dir, limpio);
                    try (FileOutputStream os = new FileOutputStream(f)) {
                        os.write(datos);
                    }
                }
                final Uri abrir = uri;
                final String tipo = mime;
                final String aviso = "Guardado en Descargas: " + limpio;
                runOnUiThread(() -> {
                    Toast.makeText(MainActivity.this, aviso, Toast.LENGTH_LONG).show();
                    if (abrir != null) {
                        try {
                            Intent i = new Intent(Intent.ACTION_VIEW);
                            i.setDataAndType(abrir, tipo);
                            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            startActivity(i);
                        } catch (ActivityNotFoundException e) {
                            // sin aplicación para abrirlo: ya está en Descargas
                        }
                    }
                });
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "No se pudo guardar el archivo", Toast.LENGTH_LONG).show());
            }
        }
    }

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
        s.setUserAgentString(s.getUserAgentString() + " RuletaCSD/1.1");
        CookieManager.getInstance().setAcceptCookie(true);
        web.addJavascriptInterface(new Puente(), "RuletaAndroid");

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

            @Override
            public void onPageFinished(WebView v, String url) {
                if (url != null && url.startsWith("https://" + HOST)) v.evaluateJavascript(JS_DESCARGAS, null);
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
