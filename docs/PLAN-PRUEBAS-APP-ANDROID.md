# Plan de pruebas: app descargable para los PDA (Android 13)

**Estado:** Propuesto (09/12/2026). Pedido de Francisco: "hacer esto una app descargable en PDA para mayor fluidez".

## 1. Qué gana una app y qué no

Hoy la pantalla vive en GitHub Pages y cada acción va a Apps Script (`/exec`). La espera viene de dos lados:

| Dónde se pierde el tiempo | ¿Lo arregla una app instalada? |
|---|---|
| Abrir la página: descargar `index.html` y conectar | **Sí.** La pantalla viene dentro de la app y abre al instante. |
| El lector escribe como teclado y la app adivina dónde termina la guía (Terminator: None) | **Sí.** Una app puede recibir el aviso directo del lector (Scan Tools → Broadcast `scan.rcv.message`), con la guía completa. |
| Esperar a Apps Script en cada escaneo (1 a 3 s) | **Solo si la app guarda primero en el teléfono** y envía en segundo plano (cola local). Si no, la app espera lo mismo que la página. |
| Apps Script tarda al despertar (arranque en frío) | **No.** Esto es del servidor (ver `ADR-002-fluidez.md`). |

**Conclusión:** la app da fluidez solo si incluye tres cosas: la pantalla dentro de la app, el lector por Broadcast y la cola local con envío en segundo plano. Este plan prueba esas tres cosas, sin romper las reglas de `CLAUDE.md`:

- El servidor es quien cuenta.
- Cada lectura lleva su `rid`.
- No se cierra una entrega con lecturas sin guardar.

**Forma propuesta:** un "envoltorio" Android (Capacitor) que carga **el mismo `Index.html`**. No se reescribe la pantalla: el código sigue siendo uno solo y las 64 pruebas actuales siguen sirviendo. Se agregan tres piezas nativas pequeñas:
1. **Lector:** recibe el Broadcast y pasa la guía a la pantalla.
2. **Almacenamiento:** guarda la cola de lecturas aunque se cierre la app.
3. **Cámara:** para la foto de la entrega.

## 2. Pirámide de pruebas

```
            Manual en el PDA real      ~15 casos (checklist por versión)
          E2E de la app (Android)       ~6 casos (emulador Android 13)
       Pantalla (Playwright, ya existe)  24 → ~40 casos
   Servidor + contrato de la API (Node)  40 → ~55 casos
```

### 2.1 Servidor (Node, `npm test`): ya existe, se amplía

| Área | Tipo | Qué se agrega |
|---|---|---|
| Reglas de negocio (duplicados, conteo, entregas, foto) | Unitaria | Nada nuevo: ya cubierto (40 pruebas). |
| **Contrato de la API** | Contrato | Para cada función de `API_PERMITIDAS`: qué campos devuelve (`ok`, `conteo`, `tipo`, `rid`…). La app instalada puede quedar en una versión vieja en algún PDA; si el servidor cambia un campo, la prueba falla antes de publicar. |
| **Reintentos en ráfaga** (cola que se vacía) | Integración | 50 lecturas con su `rid` enviadas dos veces y en desorden: debe haber 50 filas, el mismo ID en el reintento y el conteo final correcto. |
| Lecturas que llegan **después** de cerrar | Integración | La cola manda una lectura vieja a una entrega ya cerrada: se responde `entregaCerrada` y no se escribe. Ya existe la regla; falta probarla con varias en lote. |

### 2.2 Pantalla (Playwright, `npm run test:pantalla`): ya existe, se amplía

Se agrega un **puente nativo simulado** (`window.Nativo`), igual que hoy la demo simula `google.script.run`. Así las pruebas corren sin un teléfono.

| Área | Casos de ejemplo |
|---|---|
| Lector por Broadcast | El puente manda `JJD0146…`: se guarda como un escaneo normal. Si manda dos lecturas en 50 ms, quedan dos tarjetas sin mezclarse. Si llega una lectura con un diálogo abierto, no se escribe dentro del diálogo. |
| **Cola local** | Sin red: se escanean 10 guías y las 10 aparecen al instante como "pendiente de enviar". Al volver la red se envían en orden, con el mismo `rid`, y quedan en verde. |
| Cola y app cerrada | Se escanean 5, se "mata" la app (recargar sin red) y al abrir siguen las 5 pendientes y se envían. |
| Duplicados en la cola | La misma guía dos veces sin red: la segunda sale en rojo al instante y solo se envía una. |
| Cerrar con pendientes | Con 3 en cola, "Cerrar entrega" está bloqueado y dice cuántas faltan (regla de `CLAUDE.md`). |
| Conteo | Mientras hay pendientes, la pantalla muestra "Total: 7 (+3 por enviar)". El 7 es el del servidor; la pantalla no suma por su cuenta. |
| Destinatario en cola | Se tocan BringGo y luego Shipping Lot entre lecturas sin red: cada lectura se envía con el destinatario que tenía al escanearla (regla H1). |
| Foto | La cámara nativa entrega la foto: se reduce, se sube y "Nuevo escaneo" se activa. |

### 2.3 App Android (emulador Android 13, en GitHub Actions)

Pocas pruebas, solo de lo que es nativo:

| Caso | Cómo |
|---|---|
| La app abre y muestra la pantalla sin internet | Instrumentada (Espresso o UIAutomator), en modo avión. |
| El receptor del Broadcast entrega la guía a la pantalla | `adb shell am broadcast -a scan.rcv.message --es <campo> JJD0146…`. El campo exacto se lee del PDA real (ver 2.4). |
| La cola sobrevive a cerrar la app a la fuerza | `adb shell am force-stop` y reabrir. |
| Instalar una versión nueva encima conserva la cola y la configuración | `adb install -r` con la versión siguiente. |
| Permisos (cámara) | Se niega el permiso: la app ofrece "Continuar sin foto". |
| El código de acceso no aparece en el APK ni en los registros | Revisar el APK y `adb logcat`. |

### 2.4 Manual en el PDA real (checklist antes de repartir cada versión)

| # | Caso | Se acepta si… |
|---|---|---|
| 1 | Abrir la app con la pantalla apagada y Wi‑Fi de la bodega | La lista de operadores sale en menos de 1 s. |
| 2 | Escanear 30 guías seguidas, al ritmo normal | Ninguna se pierde ni se mezcla, y cada una pinta su tarjeta en menos de 0.3 s. |
| 3 | Lo mismo caminando a una zona sin Wi‑Fi | Siguen pintando al instante como pendientes y se envían al volver. |
| 4 | Cerrar la app con pendientes y abrirla | Siguen ahí y se envían. |
| 5 | Scan Tools en **Broadcast** con el campo correcto | La guía llega completa, sin caracteres de más. |
| 6 | Guía FedEx de 34 dígitos, etiqueta SF y guía pegada dos veces | Mismo resultado que hoy (H3, H4). |
| 7 | Cerrar la entrega y tomar la foto | La foto aparece en la carpeta con su nombre. |
| 8 | Dos PDA escaneando la misma guía a la vez | Una sola fila; la otra sale como duplicado. |
| 9 | Ahorro de batería activo y pantalla bloqueada 5 min | Al desbloquear, la cola sigue enviando. |
| 10 | Actualizar la app | No pide configurar de nuevo y no pierde la cola. |

## 3. Metas

| Medida | Meta |
|---|---|
| Pruebas del servidor y de pantalla | Todas pasan antes de cada versión (como hoy). |
| Cobertura de la cola local (pantalla) | Todos los estados: pendiente, enviando, guardada, error y descartada. |
| Abrir la app → operadores | < 1 s (hoy depende de la red). |
| Escanear → tarjeta en pantalla | < 0.3 s (hoy 1 a 3 s, porque espera al servidor). |
| Escanear → fila en la hoja | Mediana < 3 s con red normal. |
| Lecturas perdidas o duplicadas | 0 en la prueba 2.4 #2, #3 y #8. |

Para medir los tiempos, la pantalla registra los milisegundos de cada etapa (Fase 0 del ADR-002) y se ven en la prueba manual.

## 4. Huecos de las pruebas actuales

1. **Red real:** las pruebas usan la hoja simulada y una red perfecta. Nunca se prueban la latencia real de Apps Script ni una red que se corta a la mitad.
2. **El lector real:** el modo sin Enter (Terminator: None) se probó simulando el evento, no con Scan Tools.
3. **Varios teléfonos a la vez:** solo hay pruebas del servidor con bloqueos simulados, no dos pantallas reales.
4. **Sin red:** no existe nada; hoy una lectura sin red queda "SIN GUARDAR" y hay que tocar Reintentar.
5. **Tiempos:** no se mide cuánto tarda nada, así que no se sabe si un cambio mejora.
6. **Actualizaciones:** nada prueba que una pantalla vieja funcione con un servidor nuevo, aunque la regla "va primero el servidor" lo supone.

## 5. Orden sugerido

1. **Cola local y medición de tiempos, en la pantalla actual.** Sirve igual en el navegador y es lo que más fluidez da. Incluye sus pruebas (2.1 y 2.2).
2. **Prueba rápida sin APK:** en el PDA, Chrome → ⋮ → **Instalar app**. Abre como app, sin barra de direcciones. Se mide con 2.4.
3. **APK con Capacitor**, solo si el paso 2 no basta: lector por Broadcast, cola que sobrevive a cerrar la app y cámara nativa (2.3 y 2.4). Se instala desde un archivo (sin Play Store) y la configuración sigue entrando por el QR.

Lo que no cambia en ningún paso: la hoja, Apps Script y las reglas de `CLAUDE.md`. El repositorio es público, así que el APK no lleva la URL `/exec` ni el código.
