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
- [x] `npm test`: identificación por formato, duplicados (FedEx con cualquier prefijo, DHL con y sin J), bolsa automática, validación de racks, bitácora y duplicados como texto, IDs sin reutilizar, `LockService` en cada escaneo, `doPost`, funciones de mantenimiento solo desde el editor.
- [x] `npm run demo` y `npm run test:pantalla` (flujo actual en un Pixel 7 simulado).

Reglas que el código actual **todavía no cumple** (se resuelven en los bloques siguientes):

- El servidor ignora el `rid` (Bloque 1).
- No existe `textoSeguro` (Bloque 1).
- La pantalla cuenta los escaneos por su cuenta ("N registrados") (Bloque 3).
- Tocar un destinatario dentro de los 20 s corrige el paquete anterior (Bloque 3).
- No hay entregas ni la opción Cliente (Bloques 2 y 3).

---

## Bloque 1. Servidor: reintentos con `rid` y texto seguro

**Estado:** Pendiente

- [ ] `appEscanear` guarda el `rid` de cada lectura. Un reintento con el mismo `rid` devuelve el mismo registro (`tipo: 'registrado'`, mismo ID), no un duplicado ni una fila nueva. Dónde guardar el `rid` sin tocar D, G, I ni P: por definir al empezar el bloque (columna nueva a la derecha de S o pestaña aparte).
- [ ] Dos lecturas distintas con la misma guía siguen saliendo como duplicado.
- [ ] `textoSeguro(texto, max)`: recorta espacios y longitud, quita caracteres de control y evita que la hoja lo tome como fórmula (texto que empieza con `=`, `+`, `-` o `@`). Se usa en la nota de duplicados, el operador y todo texto escrito por personas.
- [ ] La pantalla anterior (sin `rid`) sigue funcionando con el servidor nuevo.

## Bloque 2. Entregas en el servidor (`apps-script/Entregas.gs`)

**Estado:** Pendiente

- [ ] Pestaña `Entregas` con una fila por entrega: ID, operador, paquetería o `Cliente / RMA`, nombre de quien lo trajo (opcional, por `textoSeguro`), abierta/cerrada, fechas, conteo por destinatario y total.
- [ ] `abrirEntrega`, `cerrarEntrega`, `reabrirEntrega` y la consulta del conteo, agregadas a `API_PERMITIDAS`.
- [ ] Cada escaneo guarda a qué entrega pertenece (columna nueva a la derecha de S).
- [ ] El conteo por BringGo, Shipping Factory y Shipping Lot lo calcula el servidor y viaja en cada respuesta de escaneo.
- [ ] No se puede escanear en una entrega cerrada (el servidor lo rechaza).
- [ ] `cerrarEntrega` recibe cuántas lecturas tiene la pantalla sin guardar y rechaza el cierre si no es 0.
- [ ] Abrir, cerrar y reabrir van dentro de `LockService` y quedan en `Bitácora`.

## Bloque 3. Pantalla del flujo de entregas

**Estado:** Pendiente

- [ ] Paso 1: el operador toca su nombre.
- [ ] Paso 2: elige la paquetería que llegó, o Cliente (con nombre opcional). En pantalla se lee "Cliente"; se guarda `Cliente / RMA`.
- [ ] Paso 3: escanea. El conteo por destinatario que se muestra es el que manda el servidor.
- [ ] Tocar un destinatario cambia solo los siguientes paquetes, nunca el anterior.
- [ ] Con la ubicación (rack/bolsa) cerrada no se manda rack ni bolsa. Cómo se abre y se cierra la ubicación: por definir con Francisco al empezar el bloque.
- [ ] Paso 4: cerrar la entrega muestra el total; no se permite con lecturas sin guardar.
- [ ] Paso 5: "Nuevo escaneo" empieza otra entrega.
- [ ] Todo texto de personas se muestra con `esc`/`escJs`.
- [ ] `npm run test:pantalla` cubre el flujo completo.

## Bloque 4. Publicación

**Estado:** Pendiente

- [ ] Pasos de `README.md` probados de punta a punta: servidor primero (clasp o pegar), nueva versión de la implementación y luego la página.
- [ ] Revisar en la hoja real un escaneo de prueba de cada paso.
