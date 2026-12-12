package mx.retornos.medicion;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import android.webkit.WebView;

import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

/**
 * MedicionMX: la pantalla de medición (www/index.html) dentro de un WebView.
 *
 * Además del modo teclado (Inputbox Mode), recibe las lecturas del láser de la PDA por Broadcast
 * y las pasa a la pantalla con window.escaneoNativo(codigo) (el paquete que se va a medir). Así no depende de que
 * el campo de escaneo tenga el foco ni del terminador (Enter).
 */
public class MainActivity extends BridgeActivity {

    // Acciones que usan los lectores de PDA más comunes. La de "Scan Tools" es scan.rcv.message.
    static final String[] ACCIONES = {
        "scan.rcv.message",
        "android.intent.ACTION_DECODE_DATA",
        "com.android.server.scannerservice.broadcast",
        "nlscan.action.SCANNER_RESULT",
        "com.scanner.broadcast",
        "android.intent.action.SCANRESULT"
    };

    private final BroadcastReceiver lector = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String codigo = Escaneo.codigoDe(intent.getExtras());
            if (codigo != null) mandarAPantalla(codigo);
        }
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        IntentFilter filtro = new IntentFilter();
        for (String a : ACCIONES) filtro.addAction(a);
        // El servicio del lector es otra app: el receptor debe aceptar broadcasts externos (Android 13+).
        ContextCompat.registerReceiver(this, lector, filtro, ContextCompat.RECEIVER_EXPORTED);
    }

    @Override
    public void onPause() {
        try {
            unregisterReceiver(lector);
        } catch (IllegalArgumentException ignorado) {
            // No estaba registrado.
        }
        super.onPause();
    }

    private void mandarAPantalla(String codigo) {
        if (bridge == null) return;
        final WebView web = bridge.getWebView();
        if (web == null) return;
        final String js = "window.escaneoNativo&&window.escaneoNativo(" + JSONObject.quote(codigo) + ")";
        web.post(() -> web.evaluateJavascript(js, null));
    }
}
