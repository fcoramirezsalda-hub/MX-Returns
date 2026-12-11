# Bloque 10 y publicación

## Revisión de código (`/code-review`)

Objetivo: optimizar el código y depurar lo que dejó el flujo anterior. Se encontraron 10 puntos; 9 se corrigieron en `e54c7e7` y 1 se dejó igual a propósito.

Cambios principales:

- `API_PERMITIDAS` quedó solo con las 4 funciones que usa la pantalla: `appInicio`, `appActualizar`, `appPendientes`, `appSubirEntrega`.
- Se quitaron del servidor: escaneo uno por uno, entregas abiertas/cerradas/reabiertas, foto aparte, racks y bolsas, la migración del Eyoyo, `planDuplicados` y `siguienteId`.
- `limpiarEntregas()` borra entregas de más de 45 días en cualquier estado y sus claves `SUBIDA_`.
- `depurarDatosViejos()` (solo desde el editor) borra las entregas "Abierta" del flujo anterior y lo deja en Bitácora.
- Un reintento de una entrega ya borrada de Propiedades se vuelve a crear con el mismo ID.
- El disparador al editar (`registrarEscaneo`) ya no toca la guía (B) ni la fecha (A); solo aprende la paquetería corregida a mano en C.
- `appInicio` manda solo las claves de los últimos 90 días.
- Modelo ML: los ejemplos parecidos se cuentan una vez al entrenar.
- Duplicados de una subida se escriben en una sola operación.
- La pantalla borra del teléfono las claves del flujo anterior.

Se dejó igual: la subida sigue leyendo las 22 columnas de Registro dentro del bloqueo, porque el reintento las necesita. Revisar cuando Registro pase de unas 20 000 filas.

Pruebas: 32 del servidor y 31 de pantalla, todas pasan.

## Publicación

1. Francisco pegó los 4 archivos y creó una nueva versión. Se comprobó que lo publicado es igual al repositorio.
2. `depurarDatosViejos()`: 0 entregas abiertas, 0 viejas; quedaron 21 claves (configuración y las entregas E-000001 a E-000009, que se borran solas a los 45 días).

## APK en el PDA

- APK 1.0.2: funciona con el servidor nuevo porque solo llama las 4 funciones permitidas. No se volvió a compilar: una compilación nueva trae otra firma y obliga a desinstalar, lo que borra lo guardado en el teléfono.
- Se generaron dos QR (no están en el repositorio porque el segundo lleva el código de acceso):
  1. Descarga del APK desde GitHub Pages (`descargas/RetornosMX.apk`).
  2. Configuración: enlace de la página con `#api=<URL /exec>&k=<código>`, que se lee con el láser en "Conectar con la hoja".
- Francisco lo instaló y conectó en el PDA. Primera entrega real: E-000010 (1 paquete de Estafeta), correcta.
