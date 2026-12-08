# Bloques de trabajo

Se trabaja un bloque a la vez. Al terminar uno, se cambia su **Estado** y se marcan sus criterios.
Estados: Pendiente · En curso · Hecho.

Un criterio se marca solo cuando hay una prueba que lo cubre (`npm test` o `npm run test:pantalla`) o, si no se puede probar sin Google, cuando se revisó en la hoja real.

---

## Bloque 0. Estructura del repositorio, pruebas y demo

**Estado:** Hecho (08/12/2026)

- [x] Código de Apps Script en `apps-script/` (`Código.gs`, `App.gs`, `Index.html`, `appsscript.json`) y `.clasp.json`.
- [x] `index.html` de la raíz se genera con `npm run pagina`; `npm test` falla si no está al día.
- [x] `tests/hoja-simulada.js` corre el código real sobre una hoja en memoria con datos inventados, y falla si algo escribe en D, G, I o P de Registro.
- [x] `npm test` (18 pruebas): identificación por formato, duplicados (FedEx con cualquier prefijo, DHL con y sin J), bolsa automática, validación de racks, bitácora y duplicados como texto, IDs sin reutilizar, `LockService` en cada escaneo, `doPost`, funciones de mantenimiento solo desde el editor.
- [x] `npm run demo` y `npm run test:pantalla` (flujo actual en un Pixel 7 simulado).

Reglas que el código actual **todavía no cumple** (se resuelven en los bloques siguientes):

- ~~El `rid` solo se recuerda en `CacheService` (6 h, puede borrarse antes)~~. Resuelto en el Bloque 1 (columna T).
- ~~La pantalla cuenta los escaneos por su cuenta~~. Resuelto en el Bloque 3.
- ~~Tocar un destinatario dentro de los 20 s corrige el paquete anterior~~. Resuelto en el Bloque 3.
- ~~No hay entregas ni la opción Cliente~~. Resuelto en los Bloques 2 y 3.

---

## Hallazgos de la prueba real (21/11/2026 al 07/12/2026)

Revisión de la hoja "Escaneo de Retornos": 418 registros nuevos (R-000419 a R-000840), 416 desde la PDA. Destinatarios: BringGo 229, Shipping Lot 103, Shipping Factory 86. El 93 % se identificó por formato o código; 22 se confirmaron a mano y 9 siguen "Por identificar". No hay claves ni IDs repetidos en Registro.

| # | Hallazgo | Bloque |
|---|---|---|
| H1 | 71 cambios de destinatario en Bitácora sobre el paquete **anterior** (ventana de 20 s); 6 paquetes cambiaron 2 o más veces (ida y vuelta). Confirma la regla "tocar un destinatario cambia solo los siguientes". | 3 |
| H2 | 24 confirmaciones de paquetería repetidas con el mismo valor (12 paquetes, hasta 7 veces el mismo). El botón Confirmar no se desactiva mientras espera la respuesta. | 1 |
| H3 | Una lectura quedó guardada como dos guías pegadas (la misma guía repetida dos veces en un solo texto) y no se detectó como duplicado. | 1 |
| H4 | Etiquetas internas `SF` + 7 dígitos se escanearon como si fueran guías y se les asignó paquetería a mano (FedEx, PaqueteExpress). No son guías de paquetería. | 2 |
| H5 | 95 de 229 paquetes de BringGo (41 %) quedaron sin rack. | Fuera por ahora (sin racks) |
| H6 | Un ID (de antes de la corrección de IDs) quedó en Bitácora apuntando a otra guía, porque se borró el registro y su ID se volvió a usar. Ya no pasa: `siguienteId` guarda `ULTIMO_ID`. | Hecho |

---

## Bloque 1. Servidor: reintentos con `rid`, texto seguro y lecturas dañadas

**Estado:** Hecho (08/12/2026). Parte ya estaba en el servidor publicado; se trajo al repositorio ese mismo día. Falta publicarlo (Bloque 4 o cuando Francisco lo pida).

- [x] `appEscanear` recuerda el `rid` de cada lectura (en `CacheService`, 6 h). Un reintento con el mismo `rid` devuelve el mismo registro, sin fila nueva. Prueba: `rid: un reintento…`.
- [x] Dos lecturas distintas con la misma guía siguen saliendo como duplicado.
- [x] `textoSeguro`: el texto que empieza con `=`, `+`, `-` o `@` se guarda como texto (operador, nota de duplicados, bitácora, cierre de bolsa). Prueba: `textoSeguro…`.
- [x] La pantalla anterior (sin `rid`) sigue funcionando con el servidor nuevo.
- [x] El `rid` se guarda de forma permanente en la columna T de Registro ("ID de lectura"; el encabezado se escribe solo la primera vez). Un reintento después de 6 h, o con la caché borrada, devuelve el mismo registro. Prueba: `rid permanente…`.
- [x] `textoSeguro` también recorta espacios, cambia saltos de línea por espacios, quita caracteres de control y limita a 250 caracteres. Prueba: `textoSeguro recorta…`.
- [x] H2: el botón Confirmar (y su menú) se desactiva y muestra "Guardando…" mientras espera la respuesta; toques repetidos no hacen nada. Prueba de pantalla: `Confirmar se desactiva…`.
- [x] H3: una lectura que es la misma guía pegada dos veces (también con `]C1` en medio) se guarda como una sola guía (`unaSolaGuia`), así que también sale como duplicado. La lectura tal cual queda en la columna O. Pruebas: `una lectura con la misma guía pegada…` (servidor y pantalla).

## Bloque 2. Entregas en el servidor (`apps-script/Entregas.gs`)

**Estado:** Hecho (08/12/2026). Solo servidor; la pantalla lo usa en el Bloque 3. Falta publicarlo.

Decisiones de Francisco (08/12/2026):
- ~~Cerrar con el total: el operador escribe cuántos paquetes entregó el chofer y la app lo compara con lo escaneado.~~ Cambiado el 08/12/2026: **el total lo cuenta el sistema**; el operador no escribe ningún número.
- Etiqueta `SF` + 7 dígitos: es una pista de que el paquete es de Shipping Lot.

- [x] H4: una etiqueta `SF` + 7 dígitos no se guarda como guía; el servidor responde `{tipo:'etiqueta', destinatario:'Shipping Lot'}`. La pantalla actual ya cambia a Shipping Lot los paquetes **siguientes** (nunca el anterior). Pruebas: `H4…` (servidor) y `etiqueta SF…` (pantalla).
- [x] Pestaña `Entregas` (el script la crea si no existe): ID `E-000001`, operador, paquetería o `Cliente / RMA`, quien lo trajo (por `textoSeguro`), estado, apertura, cierre, conteo por destinatario, sin destinatario, escaneados, declarado, diferencia y quién cerró. Los IDs no se reutilizan (`ULTIMA_ENTREGA`).
- [x] `appAbrirEntrega`, `appEntrega` (consulta con conteo), `appEntregasAbiertas` (para retomar), `appCerrarEntrega` y `appReabrirEntrega`, en `API_PERMITIDAS`.
- [x] Cada escaneo con `ctx.entrega` guarda su entrega en la columna U de Registro (encabezado "Entrega"). Sin entrega (pantalla anterior) se registra igual que antes.
- [x] El conteo por BringGo, Shipping Factory, Shipping Lot, sin destinatario y total lo calcula el servidor y viaja en cada respuesta de escaneo, duplicado, reintento y corrección.
- [x] No se puede escanear en una entrega cerrada ni en una que no existe (`entregaCerrada` / `entregaInvalida`, sin fila nueva). Un reintento con `rid` de una lectura ya guardada sí devuelve su registro.
- [x] `appCerrarEntrega` recibe cuántas lecturas tiene la pantalla sin guardar y rechaza el cierre si no es 0 (o si no lo manda).
- [x] `appCerrarEntrega` cierra con el conteo del sistema (columna Escaneados). El total declarado es opcional (la pantalla no lo manda): si llega y no coincide, responde la diferencia y solo cierra con `forzar`. Un reintento del cierre devuelve el cierre ya hecho.
- [x] Corregir el destinatario de un paquete de una entrega cerrada vuelve a escribir su conteo guardado.
- [x] Abrir, cerrar y reabrir van dentro de `LockService` y quedan en `Bitácora` (al reabrir se anota el declarado y la diferencia anteriores).

## Bloque 3. Pantalla del flujo de entregas

**Estado:** Hecho (08/12/2026). Falta publicarlo.

Decisión de Francisco (08/12/2026): **por ahora no hay organización por rack ni bolsa.** Se quiere un escaneo fluido y la división por destinatario (BringGo, Shipping Lot, Shipping Factory). La pantalla no muestra ni manda rack ni bolsa (la ubicación queda "cerrada"). Las funciones de racks y bolsas siguen en el servidor por si se retoman.

- [x] Paso 1: el operador toca su nombre.
- [x] Paso 2: elige la paquetería que llegó, o Cliente (con nombre opcional). En pantalla se lee "Cliente"; se guarda `Cliente / RMA`. Si el operador tiene entregas abiertas, puede retomarlas; al recargar la página se retoma la de ese teléfono.
- [x] Paso 3: escanea. Los botones de destinatario muestran el conteo que manda el servidor, y la barra de abajo el total.
- [x] Tocar un destinatario cambia solo los siguientes paquetes, nunca el anterior (H1). Un paquete ya guardado se corrige con el menú "Destinatario" de su tarjeta.
- [x] ~~H5: reducir los paquetes de BringGo sin rack~~: fuera por ahora (sin racks).
- [x] Con la ubicación cerrada no se manda rack ni bolsa: la pantalla nunca los manda.
- [x] Paso 4: "Cerrar entrega" muestra el total que contó el sistema (y por destinatario) y cierra con un toque; no se escribe ningún número. No se permite con lecturas sin guardar (en cola, enviándose o "SIN GUARDAR").
- [x] Paso 5: resumen (por destinatario y total) y "Nuevo escaneo" vuelve al paso 2.
- [x] Una lectura rechazada por entrega cerrada queda "SIN GUARDAR"; Reintentar la manda a la entrega abierta en ese momento.
- [x] Todo texto de personas se muestra con `esc`/`escJs`.
- [x] `npm run test:pantalla` cubre el flujo completo (15 pruebas).

## Bloque 4. Publicación

**Estado:** Pendiente

- [ ] Pasos de `README.md` probados de punta a punta: servidor primero (clasp o pegar), nueva versión de la implementación y luego la página.
- [ ] Revisar en la hoja real un escaneo de prueba de cada paso.
