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

> Las funciones de este bloque se quitaron en el Bloque 10: la pantalla actual sube la entrega completa con `appSubirEntrega` (Bloque 8).

**Estado:** Hecho (08/12/2026). Falta publicarlo.

Decisiones de Francisco (08/12/2026):
- **El total de la entrega lo cuenta el sistema**; el operador no escribe ningún número.
- **No se agrega ninguna pestaña** a "Escaneo de Retornos": los escaneos se guardan en Registro.
- Etiqueta `SF` + 7 dígitos: es una pista de que el paquete es de Shipping Lot.

Dónde queda cada cosa:
- **Registro**: cada paquete guarda su entrega en la columna U ("Entrega", `E-000001`) y con qué llegó en la V ("Llegó con": la paquetería, o `Cliente / RMA · nombre`). El script escribe los encabezados la primera vez.
- **Bitácora**: apertura, cierre (con el conteo, ej. "Total 12 (BringGo 7, Shipping Factory 3, Shipping Lot 2)") y reapertura.
- **Propiedades del script** (no es una hoja): el estado de cada entrega (`ENTREGA_<id>`: abierta o cerrada). Las cerradas hace más de 45 días se borran solas; siguen en Registro y Bitácora.

- [x] H4: una etiqueta `SF` + 7 dígitos no se guarda como guía; el servidor responde `{tipo:'etiqueta', destinatario:'Shipping Lot'}` y la pantalla cambia a Shipping Lot los paquetes **siguientes**.
- [x] `appAbrirEntrega`, `appEntrega` (consulta con conteo), `appEntregasAbiertas` (para retomar), `appCerrarEntrega` y `appReabrirEntrega`, en `API_PERMITIDAS`. IDs `E-000001` sin reutilizar (`ULTIMA_ENTREGA`).
- [x] El conteo por BringGo, Shipping Factory, Shipping Lot, sin destinatario y total lo calcula el servidor desde Registro y viaja en cada respuesta de escaneo, duplicado, reintento y corrección.
- [x] No se puede escanear en una entrega cerrada ni en una que no existe (`entregaCerrada` / `entregaInvalida`, sin fila nueva).
- [x] `appCerrarEntrega` cierra con el conteo del sistema y rechaza el cierre si la pantalla tiene lecturas sin guardar. (Acepta un total declarado opcional que la pantalla no usa hoy.) Un reintento del cierre devuelve el cierre ya hecho.
- [x] Abrir, cerrar y reabrir van dentro de `LockService` y quedan en `Bitácora`.
- [x] El nombre de quien lo trajo se guarda limpio (`textoLimpio`) y pasa por `textoSeguro` al escribirse en la hoja.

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

**Estado:** En curso (08/12/2026). Francisco pidió publicar.

- [x] Servidor: `Código.gs`, `App.gs`, `Entregas.gs` (nuevo) e `Index.html` pegados en el proyecto de Apps Script. Revisado el 08/12/2026 descargando el proyecto: los 5 archivos son idénticos al repositorio. (Tomó tres intentos: copiar desde la vista previa del teléfono corta el texto, y un archivo se pegó en otro. Lo más seguro es copiar desde los enlaces `raw.githubusercontent.com` en una computadora.)
- [ ] Nueva versión de la implementación (la URL `/exec` no cambia). Francisco dice que la hizo; no se puede revisar desde la sesión, se confirma con la prueba real.
- [x] Página: `gh-pages` con el `index.html` nuevo (commit 4f28e6d), después del servidor.
- [ ] Revisar en la hoja real un escaneo de prueba de cada paso: entrega abierta en Bitácora, U y V en Registro, cierre con conteo en Bitácora.

## Bloque 5. Fluidez (ver `docs/adr/ADR-002-fluidez.md`)

**Estado:** En curso. El 09/12/2026 un PDA tardó más de un minuto en iniciar sesión y no entró; Francisco pidió arreglar el arranque primero.

- [ ] Fase 0: medir la ida y vuelta real de cada llamada (servidor contra red/Apps Script).
- [ ] Fase 1 servidor: `appEscanear` con menos escrituras y lecturas; el modelo ML solo se reconstruye en segundo plano; pruebas que cuentan llamadas a la hoja.
- [x] Arranque (09/12/2026): `appInicio` hace una sola lectura de Catálogos, ya no lee racks ni bolsas, y trae en la misma llamada la entrega guardada y las abiertas (antes eran 3 llamadas seguidas). La pantalla guarda la lista de operadores y la muestra al instante. Cada llamada tiene límite de espera (20 s al iniciar): si se vence, sale "Sin conexión" con Reintentar en lugar de quedarse en "Conectando…". Tocar el operador mientras conecta ya no abre "Conectar con la hoja". Pruebas: `tests/arranque.test.js` (página publicada, como en el PDA).
- [ ] Fase 1 pantalla: el paso 3 se muestra sin esperar el ID de la entrega.
- [ ] Fase 2 (si la medición lo pide): varias lecturas en una petición; revisar fórmulas de las pestañas por paquetería.

## Bloque 6. Foto de los paquetes al cerrar una entrega de paquetería

**Estado:** Publicado (09/12/2026): servidor en Apps Script (nueva versión, carpeta configurada) y pantalla en GitHub Pages. Falta la primera prueba en un PDA.

Pedido de Francisco: al cerrar una entrega de una paquetería, tomar una foto de los paquetes recibidos y guardarla en la carpeta "Retornos" de Drive, con la fecha y la paquetería en el nombre. Puede tardar un poco más: es el último paso antes de un nuevo escaneo.

- [x] Paso 5 de una entrega de paquetería: "📸 Tomar foto". "Nuevo escaneo" se activa cuando la foto se guardó. Las entregas de Cliente no piden foto.
- [x] La foto se reduce en el teléfono (lado mayor 1600 px, JPG) antes de subir.
- [x] Nombre del archivo: `2026-12-08 14-32 DHL E-000012.jpg` (fecha y hora de México, paquetería e ID de la entrega para no repetir nombres).
- [x] El ID de la carpeta va en Propiedades del script (`CARPETA_FOTOS`), **no en el código**: el repositorio es público y las fotos muestran guías reales. Se guarda en Configuración del proyecto y se ejecuta `configurarFotos()` desde el editor (solo editor): revisa la carpeta y pide el permiso de Drive.
- [x] **Una sola foto por entrega** (pedido de Francisco): si ya hay una, el servidor devuelve esa y no sube otra; si dos teléfonos suben a la vez, la segunda va a la papelera de Drive.
- [x] Cada envío lleva un `rid`: un reintento no sube la foto dos veces. La subida a Drive se hace fuera del bloqueo para no detener los escaneos de otros teléfonos.
- [x] La foto queda en Bitácora (campo "Foto", con el enlace y el nombre del archivo).
- [x] Si falla la subida: "Reintentar" (misma foto) o "Tomar otra foto". Si no se puede tomar: "Continuar sin foto" con motivo opcional, anotado en Bitácora.
- [x] Si se recarga la página antes de la foto, la app vuelve al paso 5 de esa entrega.
- [x] Pruebas: 4 del servidor y 2 de pantalla (subida, nombre, reintento sin duplicar, datos inválidos, sin carpeta, sin foto, Cliente sin foto, foto pendiente al recargar).

Aviso: la carpeta "Retornos" está compartida como "cualquier persona con el enlace". Las fotos mostrarán guías y direcciones: conviene cambiarla a acceso restringido.

Cambio (09/12/2026): las fotos se guardan en una unidad compartida del Drive del trabajo (`CARPETA_FOTOS`), para no ocupar el Drive personal. Revisado con la foto de E-000004: está en la unidad compartida y no se puede abrir con el enlace.

## Bloque 7. Cambiar la paquetería de una entrega antes de cerrarla

> Las funciones de este bloque se quitaron en el Bloque 10: la pantalla actual sube la entrega completa con `appSubirEntrega` (Bloque 8).

**Estado:** Publicado (09/12/2026): servidor en Apps Script (nueva versión) y pantalla en GitHub Pages.

Pedido de Francisco: poder cambiar la paquetería antes de cerrar (por ejemplo, si se tocó la equivocada).

- [x] Botón "Cambiar" junto a la paquetería de la entrega abierta (paso 3). Abre la lista de paqueterías; Cliente pide el nombre (opcional).
- [x] `appCambiarPaqueteria` (dentro del bloqueo): solo con la entrega abierta. Cambia "Llegó con" (columna V) de los paquetes ya escaneados de esa entrega y los siguientes llegan con la nueva. La paquetería de cada guía (columna C) no cambia. Queda en Bitácora ("Paquetería de la entrega", antes y después).
- [x] Una entrega cerrada no se cambia (primero se reabre). La foto toma el nombre de la paquetería vigente al cerrar.
- [x] Pruebas: 2 del servidor y 1 de pantalla.

## Bloque 8. Escaneo en el teléfono y subida al terminar, con la foto

**Estado:** Publicado (09/12/2026): servidor en Apps Script (nueva versión, revisado igual al repositorio) y pantalla en GitHub Pages. Falta probarlo en un PDA.

Pedido de Francisco: para ahorrar tiempo, el PDA junta los escaneos y los sube a la hoja una sola vez, al cerrar la entrega con la foto. Orden: abrir la app → operador → paquetería (o Cliente con su nombre) → destino (BringGo, Shipping Lot o Shipping Factory) → escanear con el láser → foto → lista de paquetes recibidos con la foto → nuevo escaneo.

- [x] Abrir una entrega y escanear no esperan al servidor: cada lectura se guarda en el teléfono (`localStorage`) al instante y sobrevive a cerrar la app o recargar.
- [x] Duplicados al instante: dentro de la entrega y contra las guías ya registradas (appInicio manda sus claves). Eliminar o Reportar (el reporte se sube con la entrega y queda en Duplicados con su nota).
- [x] Antes de subir: cambiar el destinatario de un paquete en su tarjeta, quitar un paquete, cambiar la paquetería de la entrega, o volver a escanear desde el paso de la foto.
- [x] "Terminar" → foto (o "Continuar sin foto" con motivo; ahora también para Cliente) → se sube todo en **una sola llamada** (`appSubirEntrega`).
- [x] `appSubirEntrega`: el `rid` del lote hace que un reintento devuelva lo mismo (sin otra entrega, filas ni foto). Identifica cada guía, revisa duplicados contra Registro, asigna IDs y escribe todas las filas en 5 escrituras (sin tocar D, G, I y P), guarda la foto en Drive fuera del bloqueo, cierra la entrega y anota en Bitácora (conteo, foto o sin foto) y en Duplicados (reportados y encontrados al subir).
- [x] Pantalla final: resumen con el conteo del servidor, la foto, la lista de paquetes recibidos (las guías ambiguas se confirman ahí) y "Nuevo escaneo".
- [x] Si la subida falla, los paquetes siguen en el teléfono: Reintentar (mismo `rid`), tomar otra foto o seguir escaneando.
- [x] Sin red al abrir: con la configuración guardada se puede escanear; la entrega se sube al terminar.
- [x] Pruebas: 6 del servidor (subida, reintento, duplicados, SF y sin foto, rechazos, columnas de fórmulas) y las de pantalla reescritas para el flujo nuevo (19 + 7 de arranque).
- [x] Primera prueba en un PDA con el APK (09/12/2026): entrega E-000003 de PaqueteExpress, 2 guías nuevas con la hora de cada escaneo, fórmulas D, G, I y P calculadas, cierre en Bitácora y foto en Drive.
- [x] Prueba grande en un PDA (09/12/2026): E-000005 (15 guías) y E-000006 (72 guías), todas subidas, con la hora de cada escaneo y la foto en la unidad compartida.
- [x] Encontrado en la prueba: el láser leyó el código 2D de una etiqueta FedEx (formato `[)>`, con dirección y peso) y quedó como guía "Por identificar" (R-000857). Ahora la pantalla y el servidor sacan la guía de ese código (`guiaDe2D`: campo 31Z de FedEx, 1Z de UPS) y quitan los caracteres de control. APK 1.0.1.
- [x] Prueba con Estafeta y DHL (09/12/2026, E-000007 a E-000009): el 2D de Estafeta (campos con `|`, la guía va primero) quedaba como guía con dirección; dos etiquetas DHL leídas muy seguidas llegaban pegadas (`JJD…JJD…`). Ahora `guiaDe2D` saca la guía de Estafeta y la pantalla separa las DHL pegadas en dos lecturas. APK 1.0.2.
- [ ] Esas tres entregas quedaron **sin fecha en A** (y sin mes en D), sin causa encontrada en el código. El servidor ahora revisa la fecha después de escribir y, si falta, la reescribe y lo anota en Bitácora (campo "Fecha").
- [ ] Subir con Wi‑Fi débil.

Cambio de reglas (Francisco, 09/12/2026): durante el escaneo la pantalla cuenta en el teléfono; el total oficial es el del servidor al subir. Ver `CLAUDE.md`.


## Bloque 9. App de Android para las PDA (RetornosMX)

**Estado:** Hecho en el repositorio (09/12/2026). APK de prueba compilado; falta instalarlo y probarlo en un PDA.

Pedido de Francisco: probar con un APK llamado RetornosMX, con el logo de Bringgo ship MTY como ícono, usando proyectos de GitHub útiles.

- [x] `android-app/`: [Capacitor](https://github.com/ionic-team/capacitor) (código abierto) mete la misma pantalla (`apps-script/Index.html`) en el APK. Abre sin internet; la hoja se usa igual que desde GitHub Pages (URL `/exec` + código).
- [x] El APK no lleva la URL `/exec` ni el código: en el primer arranque sale "Conectar con la hoja" y se lee con el láser el QR de configuración (o se escriben los datos).
- [x] Lector por Broadcast (`scan.rcv.message` y las acciones de otras marcas): cada lectura llega a la pantalla con `escaneoNativo()`, sin depender del foco ni del Enter. El modo teclado (Inputbox Mode) también sigue funcionando.
- [x] Cámara para la foto de la entrega (permiso `CAMERA`).
- [x] Ícono y pantalla de arranque generados desde `android-app/icono/logo.png` (`python3 icono/generar.py`).
- [x] Corregido de paso: sin configuración, el aviso "Sin conexión" tapaba el formulario de conexión; y el láser no podía escribir en ese formulario.
- [x] Pruebas de pantalla: QR de configuración leído con el láser, QR con otra URL rechazado, lecturas por Broadcast (29 de pantalla en total: 19 + 10 de arranque).
- [x] Workflow `.github/workflows/apk.yml`: compila el APK en GitHub Actions y lo deja para descargar.
- [x] Instalado en un PDA (descarga con QR desde GitHub Pages, `descargas/RetornosMX.apk`), configurado y con una entrega subida (E-000003).
- [x] APK 1.0.1 (guía desde el código 2D) instalado encima del 1.0.0 sin perder lo guardado (09/12/2026). Servidor publicado con el mismo arreglo (`Código.gs` e `Index.html`, revisados iguales al repositorio).
- [ ] Probar el lector en modo Broadcast.
- [ ] Antes de usarlo en producción: firma fija del APK (llave guardada como secreto en GitHub). Hoy es un APK de prueba (firma de depuración): para actualizarlo con otra firma hay que desinstalarlo, y eso borra lo guardado en el teléfono, así que primero se sube la entrega pendiente.

## Bloque 10. Depuración del código y de los datos del flujo anterior

**Estado:** Hecho en el repositorio (10/12/2026). Falta publicarlo y ejecutar `depurarDatosViejos()` una vez desde el editor.

Pedido de Francisco: optimizar el código y depurar la data vieja que no usa el sistema nuevo (revisión de código del 09/12/2026).

- [x] `API_PERMITIDAS` solo deja las 4 funciones que usa la pantalla: `appInicio`, `appActualizar`, `appPendientes` y `appSubirEntrega`. Se quitaron `appEscanear`, `appResumen`, `appSinRack`, `appCerrarBolsa`, los duplicados una por una, abrir/cerrar/reabrir/cambiar entregas y la foto por separado (~400 líneas). Prueba: `API doPost: código, solo las 4 funciones…`.
- [x] `appActualizar` solo cambia destinatario y paquetería (rack, tipo y bolsa ya no se usan); el cambio de destinatario queda en Bitácora.
- [x] Propiedades del script: `limpiarEntregas` borra las entregas de más de 45 días en cualquier estado, con su clave `SUBIDA_<rid>`, y las claves `SUBIDA_` sin entrega. Antes solo borraba las cerradas y las `SUBIDA_` crecían sin límite (~500 KB máximo).
- [x] Un reintento cuya entrega ya se borró de Propiedades ya no truena: se vuelve a crear con el mismo ID y sus filas se reconocen por el `rid`.
- [x] `depurarDatosViejos()` (solo desde el editor): borra las entregas "Abierta" del flujo anterior y lo viejo de Propiedades; queda en Bitácora.
- [x] Disparador "al editar" (`registrarEscaneo`, del sistema Eyoyo): ya no toca la guía (B) ni la fecha (A), ni cambia el Origen. Solo aprende la paquetería corregida a mano en C (ahora también queda en Bitácora) y refresca el modelo si se editan Catálogo, Referencias o Reglas. Era el único código que podía borrar la columna A.
- [x] Quitadas la migración del Eyoyo (`actualizarRegistro`, `activarMejoras`, `instalarEscaneo`), `planDuplicados` y `siguienteId`.
- [x] `appInicio` ya no lee las entregas abiertas; manda solo las claves de los últimos 90 días (y las filas sin fecha). El servidor sigue revisando duplicados contra todo Registro al subir.
- [x] Modelo ML: los "ejemplos similares" se cuentan una vez al entrenar (antes se recorrían todos en cada predicción) y la sugerencia reutiliza el cálculo de `identificar`. Prueba: predice igual que antes.
- [x] Un duplicado dentro de la misma subida muestra la fecha del original como `dd/MM/yyyy` (antes "Wed Dec 09").
- [x] Duplicados de una subida en una sola escritura.
- [x] Pantalla: borra del teléfono las claves del flujo anterior (`entrega`, `fotoPendiente`, `rack`, `tipo`).
- [x] Publicado (09/12/2026): los cuatro archivos desplegados son iguales al repositorio. `depurarDatosViejos()`: 0 entregas abiertas, 0 viejas; quedan 21 claves (configuración y las entregas E-000001 a E-000009, que se borran solas a los 45 días).
- [x] Hoja corregida: fechas faltantes de E-000007 a E-000009, guías tomadas del 2D (R-000946, R-000947, R-000950, R-000954), R-000962 agregada y 4 guías de Estafeta confirmadas; regla de Estafeta ampliada en Reglas. Todo en Bitácora.
- [x] APK 1.0.2 reinstalado en el PDA con el QR de descarga y conectado con el QR de configuración (10/12/2026). Funciona con este servidor: solo llama las 4 funciones permitidas.
- [x] PaqueteExpress de una pieza (10/12/2026): la etiqueta trae la guía de 14 y la misma con `001001`; leídas las dos quedaban como dos paquetes (R-000967/R-000969 y R-000964/R-000970). Ahora son el mismo paquete (duplicado) en el servidor y en la pantalla; con varias piezas (`002001`, `002002`) cada pieza sigue siendo un paquete. Hoja corregida: R-000969 y R-000970 quitadas de Registro y anotadas en Duplicados y Bitácora.
- [x] QR con JSON de la etiqueta (`{"ID":"…","T":"LM"}`): quedaba como guía "Por identificar" (R-000996, que ya era R-000973). Ahora `guiaDe2D` toma la guía del campo ID, en el servidor y en la pantalla. Hoja corregida: R-000996 quitada de Registro, anotada en Duplicados y Bitácora; E-000014 queda en 0 paquetes nuevos.
- [x] `Código.gs` publicado (10/12/2026), igual al repositorio. El `Index.html` de Apps Script quedó en la versión del Bloque 10 (solo se usa al abrir la URL `/exec` directo); el APK 1.0.2 tampoco trae los dos cambios de pantalla: el duplicado se marca al subir.
- [ ] Sin cambiar: la subida sigue leyendo las 22 columnas de Registro dentro del bloqueo, porque el reintento las necesita para responder. Revisar cuando Registro pase de ~20 000 filas.

## Bloque 11. Pallets de Shipping Factory y Shipping Lot

**Estado:** Hecho en el repositorio (12/12/2026; aprobado por Francisco el mismo día). Falta publicar el servidor y configurar la hoja compartida (`README.md`, Publicar, paso 4).

Pedido de Francisco (11/12/2026): los paquetes de Factory y Lot se separan en pallets; el pallet se cierra cuando está lleno y se imprime una etiqueta con QR para que los compañeros de Lot y Factory sepan qué paquetes van en él. Respuestas del 12/12/2026: el QR lo abre cualquiera con cuenta de kinlu; se imprime desde la computadora; no hay número fijo de paquetes por pallet (el operador decide a ojo); aplica a los dos destinos, porque Lot sigue llegando.

Esto cancela "solo se escanea BringGo": Factory y Lot se siguen escaneando, sin fotos.

**Cómo funciona**

1. Hay un pallet abierto por destino (`P-000001`, `P-000002`…, un solo consecutivo para los dos). Al subir una entrega, cada paquete de Factory o Lot queda en el pallet abierto de su destino.
2. La pantalla muestra el pallet abierto de cada destino y cuántos paquetes lleva.
3. **Cerrar pallet**, en el PDA o en la página de etiquetas: lo cierra el servidor y abre el siguiente de ese destino. Sin límite de paquetes ni aviso de "casi lleno".
4. Página **Etiquetas de pallets** (para la computadora; misma configuración de URL y código que la app): lista pallets abiertos y cerrados, cierra, imprime y reimprime. Imprime la etiqueta (número grande, destino, fecha de cierre, quién lo cerró, total y QR) y la lista de guías (guía, paquetería y fecha de recepción).
5. El QR abre la hoja compartida en las filas de ese pallet.

**Acceso.** La hoja de retornos es de una cuenta de Gmail y Google no deja compartirla "con todo kinlu". Se usa una hoja aparte, **Retornos Shipping Lot/Factory**, creada con la cuenta de kinlu de Francisco: lector para todo kinlu y editor para la cuenta que corre el script. Al cerrar un pallet, sus paquetes se copian juntos (pallet, destino, guía, paquetería, fecha de recepción) y el QR apunta a ese rango. El ID de esa hoja va en Propiedades del script, no en el repositorio.

**En la hoja de retornos**

- Pestaña `Pallets`: ID, destino, estado (Abierto/Cerrado), apertura, cierre, quién cerró, total, filas en la hoja compartida.
- Columna W `Pallet` en Registro (no toca D, G, I ni P).

**Criterios**

- [x] `appSubirEntrega` asigna el pallet abierto a los paquetes de Factory y Lot, dentro del mismo bloqueo; un reintento con el mismo `rid` no cambia el pallet. Los paquetes de BringGo quedan sin pallet. Prueba: `pallets: al subir…`.
- [x] `appCerrarPallet` (en `API_PERMITIDAS`) cierra bajo `LockService`, abre el siguiente, copia los paquetes a la hoja compartida y queda en Bitácora. Cerrar dos veces el mismo pallet (reintento u otro teléfono) responde "ya estaba cerrado" y no abre otro. No cierra un pallet vacío. Prueba: `pallets: cerrar abre el siguiente…`.
- [x] Sin hoja compartida (o sin permiso) el pallet se cierra igual y se anota en su nota; `configurarPallets()` (solo editor) o pedir la etiqueta lo copian después. Prueba: `pallets: sin hoja compartida…`.
- [x] Un pallet cerrado no se reabre. Un cambio de destino con `appActualizar` mueve el paquete solo si su pallet sigue abierto (a BringGo: sin pallet); si ya está cerrado, se queda, se anota en Bitácora y en la nota del pallet ("Corregir lista: …") y la pantalla lo avisa. Prueba: `pallets: cambiar el destinatario…`.
- [x] El PDA muestra los pallets abiertos (al inicio y después de subir) y no deja cerrar mientras tenga una entrega sin subir. Prueba: `pallets: el inicio muestra…` (pantalla).
- [x] `appPallets` y `appPallet` (en `API_PERMITIDAS`) dan los pallets abiertos y cerrados y el detalle para imprimir. `appInicio` y la subida traen los abiertos con su conteo. `appInicio` no crea la pestaña Pallets (solo lee).
- [x] `etiquetas.html`: elige quién cierra, cierra e imprime; reimprime los cerrados. Etiqueta en una hoja carta (destino, número grande, total, cierre, QR) y la lista en la siguiente. El QR se genera en el navegador con `vendor/qrcode.js`, sin mandar datos a otro servicio; sin hoja compartida imprime "Sin QR". Pruebas: `tests/etiquetas.test.js`.
- [x] `npm test` (38) y `npm run test:pantalla` (35) pasan.
- [ ] Revisado en la hoja real: un pallet de prueba cerrado, impreso y abierto desde el QR con una cuenta de kinlu.

