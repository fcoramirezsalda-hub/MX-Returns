# MX-Returns: escáner de retornos

App web para teléfono/PDA con la que la bodega registra los retornos que entregan las paqueterías. Todo se guarda en la hoja de Google "Escaneo de Retornos". Responde y escribe el código, los textos y los commits en español.

## Flujo

1. El operador toca su nombre.
2. Elige la paquetería que llegó, o Cliente (con nombre opcional de quien lo trajo).
3. Escanea. Cada paquete cuenta para BringGo, Shipping Factory o Shipping Lot.
4. Cierra la entrega con el total.
5. Empieza un nuevo escaneo.

El detalle, el estado y los criterios de cada bloque están en `docs/BLOQUES.md`. Trabaja un bloque a la vez y actualiza su estado al terminar.

## Archivos

- `apps-script/Código.gs`: identificación de paquetería, duplicados, IDs, bitácora, modelo ML. Aquí está `COL` (columnas de Registro).
- `apps-script/App.gs`: acceso, `doPost`, escaneo, correcciones, racks y bolsas.
- `apps-script/Entregas.gs`: abrir, contar, cerrar y reabrir entregas (estado en Propiedades del script; sin pestaña propia), y la foto de los paquetes al cerrar (Drive; carpeta en `CARPETA_FOTOS`).
- `apps-script/Index.html`: toda la pantalla (HTML, CSS y JS, sin compilar).
- `index.html` (raíz): copia para GitHub Pages. No se edita; se genera con `npm run pagina`.
- `tests/hoja-simulada.js`: imita Google Sheets en memoria para correr el código real.

## Comandos

- `npm test`: pruebas del servidor. No requiere instalar nada (Node 20 o superior).
- `npm run demo`: app completa en http://localhost:8123 con datos inventados; `/hoja` muestra lo guardado.
- `npm run test:pantalla`: flujo en un teléfono simulado y arranque de la página publicada (`tests/arranque.test.js`). Antes: `npm install` y `npx playwright install chromium`.

## Reglas que no se deben romper

- Nunca escribir en las columnas D, G, I y P de Registro: son fórmulas.
- Toda escritura que dependa de una lectura previa va dentro de `LockService`.
- Cada lectura lleva un `rid`; un reintento con el mismo `rid` devuelve el mismo registro.
- El servidor es quien cuenta. La pantalla solo muestra el conteo que recibe.
- No se puede cerrar una entrega con lecturas sin guardar ni escanear en una cerrada.
- Tocar un destinatario cambia solo los siguientes paquetes, nunca el anterior.
- Con la ubicación cerrada no se manda rack ni bolsa.
- Texto escrito por personas pasa por `textoSeguro` antes de ir a la hoja y por `esc`/`escJs` antes de ir a la pantalla.
- Una función nueva que llame la pantalla debe agregarse a `API_PERMITIDAS` en `App.gs`.
- El valor guardado es `Cliente / RMA`; en pantalla se muestra "Cliente". No renombrar: lo usan reglas y pestañas.
- El repositorio es público: no subir el código de acceso, la URL `/exec`, el ID de la carpeta de fotos, guías reales ni nombres de clientes.

## Publicar

No publiques ni ejecutes `clasp push` sin que Francisco lo pida. Los pasos están en `README.md`. El servidor nuevo acepta la pantalla anterior, así que siempre va primero el servidor.
