package mx.retornos.medicion;

import android.os.Bundle;

import java.nio.charset.StandardCharsets;

/** Saca el código leído de los extras del Broadcast del lector, sin importar la marca de la PDA. */
final class Escaneo {

    // Primero los nombres conocidos (texto), luego los de bytes, luego cualquier extra de texto o bytes.
    static final String[] TEXTO = {
        "barcode_string", "barcodeStr", "barcodeData", "barcode", "scannerdata",
        "SCAN_BARCODE1", "data", "value", "decode_data", "code"
    };
    static final String[] BYTES = { "barocode", "barcode", "decode_data", "data" };

    private Escaneo() {}

    static String codigoDe(Bundle extras) {
        if (extras == null) return null;
        for (String k : TEXTO) {
            String v = texto(extras.get(k));
            if (v != null) return v;
        }
        int largo = extras.getInt("length", -1);
        for (String k : BYTES) {
            String v = bytes(extras.get(k), largo);
            if (v != null) return v;
        }
        for (String k : extras.keySet()) {
            String v = texto(extras.get(k));
            if (v != null) return v;
        }
        for (String k : extras.keySet()) {
            String v = bytes(extras.get(k), largo);
            if (v != null) return v;
        }
        return null;
    }

    static String texto(Object o) {
        if (!(o instanceof String)) return null;
        String s = limpiar((String) o);
        return s.isEmpty() ? null : s;
    }

    static String bytes(Object o, int largo) {
        if (!(o instanceof byte[])) return null;
        byte[] b = (byte[]) o;
        int n = largo > 0 && largo <= b.length ? largo : b.length;
        String s = limpiar(new String(b, 0, n, StandardCharsets.UTF_8));
        return s.isEmpty() ? null : s;
    }

    // Quita el terminador (Enter/Tab) y los caracteres de control que algunos lectores agregan.
    static String limpiar(String s) {
        return s.replaceAll("[\\x00-\\x1F\\x7F]+", "").trim();
    }
}
