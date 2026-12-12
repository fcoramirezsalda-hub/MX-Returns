# Medidas y propuesta con la app de BringGo

## Qué traen las etiquetas

Se revisaron las 632 lecturas que la app guardó completas (columna O), de 1 003 paquetes. Ninguna etiqueta trae medidas.

| Lectura | Cuántas | Peso | Piezas | Medidas |
| --- | --- | --- | --- | --- |
| 2D de FedEx | 17 | Sí (0.49–16.99 kg, parece el peso declarado redondeado) | Sí | No |
| 2D de Estafeta | 3 | 2 de 3 | Sí | No |
| PaqueteExpress con terminación de 6 cifras | 191 | No | Sí | No |
| Código de barras (todas las paqueterías) | el resto | No | No | No |

## Proceso propuesto

1. Recepción en la entrada y traslado al área de recepción de retornos.
2. Escaneo con la app de retornos. ~~Solo paquetes BringGo~~ (cambiado el 12/12/2026): Factory y Lot se siguen escaneando, sin fotos, para armar sus pallets (Bloque 11), y Lot sigue llegando.
3. Cada paquete en el cuadro verde de 1.5 × 1.5 m (marcas cada 15 cm): foto de arriba y foto de lado.
4. Al cerrar la recepción, las fotos se suben una por una en segundo plano, ligadas a su R-xxxx.
5. Por API se manda a BringGo cada línea: Tracking, RMA tal como se leyó, paquetería, hora, fotos, medidas y tamaño sugeridos.
6. En la app de BringGo: pestaña "Recibidos por registrar" con las líneas R-xxxx (o escanear el Tracking), paso 1 (usuario, BRG, Tracking, RMA) y paso 2 (medidas, B/M/S, ubicación y secuencia tipo B-10.25), e impresión de la etiqueta de anaquel.
7. BringGo regresa por API las medidas confirmadas, que sirven para entrenar el cálculo desde las fotos.

## Acuerdos con BringGo

| Tema | Acuerdo |
| --- | --- |
| Llenar los pasos 1 y 2 por API | Sí, es la idea |
| Búsqueda | Por Tracking ID y por R-xxxx |
| Datos de regreso | Sí, los sistemas quedan conectados |
| Formato del Tracking | Se acuerda en común, partiendo de cómo normaliza la app de retornos |
| Fotos de recepción | Se muestran en BringGo Ship |
| Error de medida aceptable | 2 cm |
| Bolsas y sobres | Se mide en la fase 1 con las fotos |
| La app de BringGo | Está en diseño; cada fase necesita la aprobación de Francisco |

Idea en evaluación: que la app de retornos sea la sección "Recepción de retornos" de BringGo Ship. Recomendación: primero como sección que abre la app actual (1–2 semanas) y después decidir si BringGo la reconstruye en su sistema (2–3 meses).

## Precisión con fotos (cámara de 13 MP)

La resolución no limita (unos 0.4 mm por píxel con el cuadro completo; 1.1 mm con la foto reducida a 1600 px). Lo que mete error:

- La cara de arriba de la caja está más cerca de la cámara que la cinta del piso: 15–30 % de error si no se corrige con la altura.
- Ángulo de la foto (se corrige con las 4 esquinas del cuadro), lente (calibrar una vez), luz y bordes.
- Forma del paquete: en bolsas y sobres no hay una medida única.

Estimación con correcciones: cajas ±1–1.5 cm en largo y ancho y ±1.5–3 cm en alto; bolsas ±3–6 cm. El tamaño B/M/S y el largo × ancho son confiables; la altura es el punto débil. Hay que confirmarlo midiendo 50 paquetes a mano en la fase 1.

## Peso

Por ahora se estima a ojo. Para tenerlo exacto: báscula en el área de registro, con plataforma de al menos 40 × 50 cm, 60–150 kg, resolución de 20 g y salida USB, RS-232 o Bluetooth. Ejemplos a cotizar: Torrey serie EQB, Ohaus Defender 3000, DYMO M25 (USB, paquetes chicos). No se consultaron precios.

## El láser del PDA

No mide distancias: es un lector de códigos. Algunos PDA industriales traen sensor de profundidad y licencia de medición, pero no un lector común.
