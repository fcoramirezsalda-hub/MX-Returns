// Worker: hace el cálculo fuera de la pantalla para que no se congele mientras procesa (1–4 s en un PDA).
// Guarda la última foto de arriba y de lado para no volver a mandarlas.
/* global importScripts, Servicio */
importScripts('lib/aruco/cv.js', 'lib/aruco/aruco.js', 'lib/aruco/aruco_4x4_1000.js', 'geometria.js', 'vision.js', 'medir.js', 'calibrar.js', 'servicio.js');

const fotos = { arriba: null, lado: null };

self.onmessage = function (ev) {
  const m = ev.data;
  try {
    self.postMessage({ id: m.id, ok: true, r: Servicio.atender(m, fotos) });
  } catch (e) {
    self.postMessage({ id: m.id, ok: false, error: String((e && e.message) || e) });
  }
};
