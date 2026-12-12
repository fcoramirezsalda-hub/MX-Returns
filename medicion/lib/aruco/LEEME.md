# js-aruco2 (copia)

Copia de [js-aruco2](https://github.com/damianofalcioni/js-aruco2) 2.0.0 (licencia MIT, `LICENSE.txt`):
`cv.js`, `aruco.js` y el diccionario `aruco_4x4_1000.js` (de OpenCV; sus primeros 50 son `DICT_4X4_50`).

Único cambio: en `aruco_4x4_1000.js`, `require('../aruco')` pasa a `require('./aruco')` porque aquí van en la misma carpeta.
Se revisó contra OpenCV 5.1 (`cv2.aruco.generateImageMarker`): los ID 0–3, 11, 12 y 21 se leen con el mismo número.
