# MX-Returns: escáner de retornos

App web para teléfono/PDA con la que la bodega registra los retornos que entregan las paqueterías. Todo se guarda en la hoja de Google "Escaneo de Retornos". Responde y escribe el código, los textos y los commits en español.

## Flujo

1. El operador toca su nombre.
2. Elige la paquetería que llegó, o Cliente (con nombre opcional de quien lo trajo).
3. Toca el destino (BringGo, Shipping Factory o Shipping Lot) y escanea con el láser. Los escaneos se guardan en el teléfono, sin esperar al servidor.
4. Termina, toma la foto de los paquetes y la entrega completa se sube a la hoja en una sola llamada (`appSubirEntrega`).
5. Ve la lista de paquetes recibidos con la foto y empieza un nuevo escaneo.

El detalle, el estado y los criterios de cada bloque están en `docs/BLOQUES.md`. Trabaja un bloque a la vez y actualiza su estado al terminar.

## Archivos

- `apps-script/Código.gs`: identificación de paquetería, duplicados, IDs, bitácora, modelo ML. Aquí está `COL` (columnas de Registro).
- `apps-script/App.gs`: acceso, `doPost`, escaneo, correcciones, racks y bolsas.
- `apps-script/Entregas.gs`: entregas (estado en Propiedades del script; sin pestaña propia), `appSubirEntrega` (la entrega completa con su foto, de una vez) y la foto en Drive (carpeta en `CARPETA_FOTOS`). Las del flujo anterior (escanear una por una, abrir/cerrar/reabrir entregas, racks y bolsas) se quitaron en el Bloque 10. `depurarDatosViejos()` (desde el editor) limpia lo que dejaron en Propiedades.
- `apps-script/Index.html`: toda la pantalla (HTML, CSS y JS, sin compilar).
- `index.html` (raíz): copia para GitHub Pages. No se edita; se genera con `npm run pagina`.
- `android-app/`: APK RetornosMX (Capacitor). Copia `apps-script/Index.html` al compilar; `MainActivity.java` pasa las lecturas del láser por Broadcast a `escaneoNativo()`. No lleva la URL `/exec` ni el código.
- `tests/hoja-simulada.js`: imita Google Sheets en memoria para correr el código real.
- `medicion/`: app de prueba MedicionMX (Bloque 11, `docs/MEDICION.md`). Mide paquetes con dos fotos y ArUco, en el PDA y en JS puro; el mismo código corre en Node (`tests/medicion.test.js`, `scripts/medicion-analizar.js`). No habla con Apps Script.
- `medicion-app/`: APK MedicionMX (Capacitor, `mx.retornos.medicion`). Copia `medicion/` al compilar.

## Comandos

- `npm test`: pruebas del servidor. No requiere instalar nada (Node 20 o superior).
- `npm run demo`: app completa en http://localhost:8123 con datos inventados; `/hoja` muestra lo guardado.
- `npm run test:pantalla`: flujo en un teléfono simulado y arranque de la página publicada (`tests/arranque.test.js`). Antes: `npm install` y `npx playwright install chromium`.

## Reglas que no se deben romper

- Nunca escribir en las columnas D, G, I y P de Registro: son fórmulas.
- Toda escritura que dependa de una lectura previa va dentro de `LockService`.
- Cada lectura lleva un `rid`; un reintento con el mismo `rid` devuelve el mismo registro.
- Mientras se escanea, la pantalla cuenta lo que tiene el teléfono ("por subir"). El total oficial es el que devuelve el servidor al subir, y es el que se muestra al final.
- Una entrega se sube completa (paquetes, reportes y foto o motivo sin foto) en una sola llamada con el `rid` del lote. Mientras no se suba, sigue guardada en el teléfono; no se empieza otra hasta que se suba.
- Tocar un destinatario cambia solo los siguientes paquetes, nunca el anterior.
- Con la ubicación cerrada no se manda rack ni bolsa.
- Texto escrito por personas pasa por `textoSeguro` antes de ir a la hoja y por `esc`/`escJs` antes de ir a la pantalla.
- Una función nueva que llame la pantalla debe agregarse a `API_PERMITIDAS` en `App.gs`.
- El valor guardado es `Cliente / RMA`; en pantalla se muestra "Cliente". No renombrar: lo usan reglas y pestañas.
- El repositorio es público: no subir el código de acceso, la URL `/exec`, el ID de la carpeta de fotos, guías reales ni nombres de clientes.

## Publicar

No publiques ni ejecutes `clasp push` sin que Francisco lo pida. Los pasos están en `README.md`. El servidor nuevo acepta la pantalla anterior, así que siempre va primero el servidor.
