# Cambios de código

Los dos cambios están en `apps-script/Código.gs` (servidor) y `apps-script/Index.html` (pantalla). `Código.gs` ya está publicado. El `Index.html` de Apps Script y el APK 1.0.2 no los traen todavía; no hace falta, porque el servidor marca el duplicado al subir.

## PaqueteExpress de una pieza (`ee56e0a`)

La etiqueta trae la guía de 14 caracteres y la misma con `001001` al final (pieza 1 de 1). Si se leían las dos, quedaban como dos paquetes.

- `llaveDuplicado` (servidor) y `claveLocal` (pantalla): si la guía es de PaqueteExpress y termina en `001001`, la clave es la guía de 14.
- Con varias piezas (`002001`, `002002`…) cada pieza sigue siendo un paquete distinto.
- Prueba: `PaqueteExpress de una pieza: la guía de 14 y la misma con 001001 son el mismo paquete; varias piezas no`.

## QR con JSON (`c059e06`)

Algunas etiquetas traen un QR con el texto `{"ID":"<guía>","T":"LM"}`. Se guardaba el texto completo como guía "Por identificar".

- `guiaDe2D` (servidor y pantalla): si la lectura es un JSON con campo `id` (sin importar mayúsculas), se toma ese valor como guía.
- Si la guía ya está registrada, sale como duplicado.
- Prueba: `QR con JSON ({"ID":…}): se toma la guía del campo ID y se reconoce el duplicado`.

## Revisión de los 2D de Estafeta

Se pasaron las 3 lecturas 2D reales de Estafeta por el código del APK: en las tres sale la guía de 22 caracteres con sus ceros y la regla la marca como Estafeta.

Caso no cubierto: si el lector se configura para poner un prefijo antes de cada lectura (por ejemplo `]L2`), la guía no se saca. Hoy el PDA no manda prefijo.

## Pruebas al final de la sesión

- `npm test`: 34 pasan.
- `npm run test:pantalla`: 31 pasan.
