// Escena sintética de la estación de medición, para probar el cálculo con medidas conocidas.
// Traza un rayo por cada píxel: piso con el cuadro verde, ArUco del piso, cruz de cinta, poste con sus ArUco,
// el paquete (caja girada con etiqueta y cinta) y una pared con estantes de fondo. Sin dependencias.
'use strict';
const zlib = require('zlib');
const Geo = require('../medicion/geometria.js');
const Medir = require('../medicion/medir.js');
const { AR } = require('../medicion/lib/aruco/aruco.js');
require('../medicion/lib/aruco/aruco_4x4_1000.js');

// Bits interiores (4×4) del ArUco id, como los dibuja OpenCV: fila por fila, el bit más alto primero.
function bitsAruco(id) {
  const [a, b] = AR.DICTIONARIES.ARUCO_4X4_1000.codeList[id];
  const v = (a << 8) | b, out = [];
  for (let i = 0; i < 4; i++) { out.push([]); for (let j = 0; j < 4; j++) out[i].push((v >> (15 - (i * 4 + j))) & 1); }
  return out;
}

// ¿Blanco (1) o negro (0) en el punto (s, t) del ArUco, con s, t en [0, 1) y el giro en cuartos de vuelta?
function colorAruco(bits, s, t, giro) {
  for (let k = 0; k < giro; k++) { const s2 = t, t2 = 1 - s; s = s2; t = t2; }
  const i = Math.floor(t * 6), j = Math.floor(s * 6);
  if (i <= 0 || j <= 0 || i >= 5 || j >= 5) return 0;
  return bits[i - 1][j - 1];
}

function pseudo(x, y) { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); }

function crearEscena(opciones) {
  const est = opciones.est || Medir.estacion();
  const g = Medir.geometriaEstacion(est);
  const caja = opciones.caja || null; // { x, y, largo, ancho, alto, angulo (grados) }; null = cuadro vacío
  const giros = opciones.giros || {};
  const bits = {};
  for (let id = 0; id <= 49; id++) bits[id] = bitsAruco(id);
  // sinPiso: ArUco del piso que no están (rotos o tapados); mover: { id: [dx, dy] } ArUco despegados (mm).
  const idsPiso = opciones.sinPiso ? g.idsPiso.filter(id => !opciones.sinPiso.includes(id)) : g.idsPiso;
  const S = est.cuadro, t = est.esquina, P = est.poste;
  const poste = { x0: g.poste.x - 45, x1: g.poste.x + 45, y0: g.poste.y, y1: g.poste.y + 90, z1: 1850 };
  const a = caja ? (caja.angulo || 0) * Math.PI / 180 : 0, ca = Math.cos(a), sa = Math.sin(a);

  function colorPiso(x, y) {
    // ArUco del piso con margen blanco de 10 mm (etiqueta).
    for (const id of idsPiso) {
      const d = (opciones.mover && opciones.mover[id]) || [0, 0];
      const e = { x0: g.piso[id].x0 + d[0], y0: g.piso[id].y0 + d[1] };
      if (x >= e.x0 - 10 && x <= e.x0 + t + 10 && y >= e.y0 - 10 && y <= e.y0 + t + 10) {
        if (x < e.x0 || x > e.x0 + t || y < e.y0 || y > e.y0 + t) return [235, 235, 230];
        // s a lo largo de x; t del ArUco "de arriba hacia abajo" va hacia el frente (−y) visto desde arriba.
        const v = colorAruco(bits[id], (x - e.x0) / t, 1 - (y - e.y0) / t, giros[id] || 0);
        return v ? [235, 235, 230] : [20, 20, 22];
      }
    }
    if (x >= 0 && x <= S && y >= 0 && y <= S) {
      const cx = S / 2, cy = S / 2;
      if ((Math.abs(x - cx) < 12 && Math.abs(y - cy) < 200) || (Math.abs(y - cy) < 12 && Math.abs(x - cx) < 200)) return [215, 195, 45];
      const n = 10 * (pseudo(Math.floor(x / 7), Math.floor(y / 7)) - 0.5);
      return [45 + n, 140 + n, 78 + n];
    }
    const n = 30 * (pseudo(Math.floor(x / 25), Math.floor(y / 25)) - 0.5);
    return [128 + n, 126 + n, 120 + n];
  }

  function colorPoste(x, y, z, cara) {
    if (cara !== 'frente') return [95, 95, 100];
    for (let id = P.idMin; id <= P.idMax; id++) {
      const zc = (id - 10) * P.paso, h = P.tam / 2;
      if (Math.abs(z - zc) <= h + 9 && Math.abs(x - g.poste.x) <= h + 9) {
        if (Math.abs(z - zc) > h || Math.abs(x - g.poste.x) > h) return [235, 235, 230];
        const v = colorAruco(bits[id], (x - (g.poste.x - h)) / P.tam, ((zc + h) - z) / P.tam, giros[id] || 0);
        return v ? [235, 235, 230] : [20, 20, 22];
      }
    }
    return [95, 95, 100];
  }

  function colorCaja(lx, ly, lz, cara) {
    const L = caja.largo, W = caja.ancho;
    if (cara === 'arriba') {
      if (lx > -L * 0.15 && lx < L * 0.25 && ly > -W * 0.3 && ly < W * 0.15) return [240, 240, 238]; // etiqueta
      if (Math.abs(ly) < 24) return [185, 150, 105]; // cinta
      return [200, 160, 112];
    }
    if (cara === 'x+' || cara === 'x-') return [168, 128, 86];
    return [150, 112, 76];
  }

  function colorPared(x, z) {
    const banda = Math.floor((x + 5000) / 350) % 3;
    if (Math.floor(z / 400) % 2 === 0 && banda !== 2) return [175, 138, 95]; // cajas en estantes, color de cartón
    return banda === 0 ? [40, 70, 150] : banda === 1 ? [230, 120, 30] : [200, 200, 195];
  }

  // Intersección del rayo con la caja girada: método de placas en coordenadas de la caja.
  function golpeCaja(o, d) {
    if (!caja) return null;
    const ox = o[0] - caja.x, oy = o[1] - caja.y;
    const lo = [ox * ca + oy * sa, -ox * sa + oy * ca, o[2]];
    const ld = [d[0] * ca + d[1] * sa, -d[0] * sa + d[1] * ca, d[2]];
    const mn = [-caja.largo / 2, -caja.ancho / 2, 0], mx = [caja.largo / 2, caja.ancho / 2, caja.alto];
    let t0 = -Infinity, t1 = Infinity, eje = -1, signo = 0;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(ld[i]) < 1e-12) { if (lo[i] < mn[i] || lo[i] > mx[i]) return null; continue; }
      let ta = (mn[i] - lo[i]) / ld[i], tb = (mx[i] - lo[i]) / ld[i], s = -1;
      if (ta > tb) { const q = ta; ta = tb; tb = q; s = 1; }
      if (ta > t0) { t0 = ta; eje = i; signo = s; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) return null;
    }
    if (t0 <= 0) return null;
    const p = [lo[0] + ld[0] * t0, lo[1] + ld[1] * t0, lo[2] + ld[2] * t0];
    const cara = eje === 2 ? (signo > 0 ? 'arriba' : 'abajo') : eje === 0 ? (signo > 0 ? 'x+' : 'x-') : (signo > 0 ? 'y+' : 'y-');
    return { t: t0, color: colorCaja(p[0], p[1], p[2], cara) };
  }

  function golpePoste(o, d) {
    const mn = [poste.x0, poste.y0, 0], mx = [poste.x1, poste.y1, poste.z1];
    let t0 = -Infinity, t1 = Infinity, eje = -1, signo = 0;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-12) { if (o[i] < mn[i] || o[i] > mx[i]) return null; continue; }
      let ta = (mn[i] - o[i]) / d[i], tb = (mx[i] - o[i]) / d[i], s = -1;
      if (ta > tb) { const q = ta; ta = tb; tb = q; s = 1; }
      if (ta > t0) { t0 = ta; eje = i; signo = s; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) return null;
    }
    if (t0 <= 0) return null;
    const p = [o[0] + d[0] * t0, o[1] + d[1] * t0, o[2] + d[2] * t0];
    return { t: t0, color: colorPoste(p[0], p[1], p[2], eje === 1 && signo < 0 ? 'frente' : 'otra') };
  }

  function trazar(o, d) {
    let mejor = { t: Infinity, color: [60, 60, 60] };
    const c = golpeCaja(o, d); if (c && c.t < mejor.t) mejor = c;
    const p = golpePoste(o, d); if (p && p.t < mejor.t) mejor = p;
    if (d[2] < 0) {
      const tp = -o[2] / d[2];
      if (tp < mejor.t) { const x = o[0] + d[0] * tp, y = o[1] + d[1] * tp; if (y < 4000) mejor = { t: tp, color: colorPiso(x, y) }; }
    }
    if (d[1] > 0) {
      const tw = (4000 - o[1]) / d[1];
      if (tw < mejor.t) { const z = o[2] + d[2] * tw; if (z >= 0) mejor = { t: tw, color: colorPared(o[0] + d[0] * tw, z) }; }
    }
    return mejor.color;
  }

  return { trazar, est };
}

// Foto sintética: cam = { ancho, alto, f, C: [x, y, z], rumbo, incl, alabeo, k1, k2 } (ángulos en grados;
// k1, k2: distorsión del lente como en Geo.lente).
function foto(escena, cam, opciones) {
  const o = Object.assign({ muestreo: 2, ruido: 3 }, opciones);
  const w = cam.ancho, h = cam.alto;
  const len = Geo.lente(cam.k1, cam.k2, w, h);
  const R = Geo.rotacion(cam.rumbo * Math.PI / 180, cam.incl * Math.PI / 180, (cam.alabeo || 0) * Math.PI / 180);
  const c = { f: cam.f, cx: (w - 1) / 2, cy: (h - 1) / 2, R, C: cam.C };
  const data = new Uint8ClampedArray(w * h * 4);
  const m = o.muestreo;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < m; i++) {
        for (let j = 0; j < m; j++) {
          const q = len.corregir({ x: x + (j + 0.5) / m - 0.5, y: y + (i + 0.5) / m - 0.5 });
          const d = Geo.rayo(c, q.x, q.y);
          const col = escena.trazar(cam.C, d);
          r += col[0]; g += col[1]; b += col[2];
        }
      }
      const k = (y * w + x) * 4, n = o.ruido * (pseudo(x * 1.7, y * 3.1) - 0.5) * 2;
      data[k] = r / (m * m) + n; data[k + 1] = g / (m * m) + n; data[k + 2] = b / (m * m) + n; data[k + 3] = 255;
    }
  }
  return { width: w, height: h, data, camara: c };
}

// PNG sin comprimir de más (para revisar las escenas a ojo).
function png(img) {
  const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const b of buf) x = t[(x ^ b) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const trozo = (tipo, datos) => { const l = Buffer.alloc(4); l.writeUInt32BE(datos.length); const td = Buffer.concat([Buffer.from(tipo), datos]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(img.width, 0); ih.writeUInt32BE(img.height, 4); ih[8] = 8; ih[9] = 6;
  const filas = Buffer.alloc((img.width * 4 + 1) * img.height);
  for (let y = 0; y < img.height; y++) { filas[y * (img.width * 4 + 1)] = 0; Buffer.from(img.data.buffer, img.data.byteOffset + y * img.width * 4, img.width * 4).copy(filas, y * (img.width * 4 + 1) + 1); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), trozo('IHDR', ih), trozo('IDAT', zlib.deflateSync(filas)), trozo('IEND', Buffer.alloc(0))]);
}

// Cámaras típicas de la estación (PDA de 13 MP reducido a 1600 px de lado mayor).
function camaraArriba(est, extra) {
  return Object.assign({ ancho: 1600, alto: 1200, f: 1250, C: [est.cuadro / 2 + 40, est.cuadro / 2 - 60, 1900], rumbo: 0, incl: 86, alabeo: 2 }, extra);
}
function camaraLado(est, extra) {
  const g = Medir.geometriaEstacion(est);
  return Object.assign({ ancho: 1600, alto: 1200, f: 1250, C: [g.marca.x + 30, g.marca.y - 20, 1210], rumbo: -17, incl: 9, alabeo: 1.5 }, extra);
}

// Fotos para calibrar la cámara, como pide la app: dos desde arriba (una girada) y desde las esquinas, en diagonal.
function camarasCalibracion(est, extra) {
  const S = est.cuadro, m = S / 2;
  const vistas = [
    { C: [m, m, 2000], rumbo: 0, incl: 89, alabeo: 0 },
    { C: [m + 150, m - 100, 1800], rumbo: 25, incl: 85, alabeo: 30 },
    { C: [-350, -350, 1800], rumbo: 45, incl: 58, alabeo: 2 },
    { C: [S + 350, -350, 1750], rumbo: -45, incl: 56, alabeo: -3 },
    { C: [S + 350, S + 350, 1800], rumbo: -135, incl: 58, alabeo: 1 },
    { C: [-350, S + 350, 1750], rumbo: 135, incl: 57, alabeo: 4 },
    { C: [m, -650, 1700], rumbo: 0, incl: 52, alabeo: 0 }
  ];
  return vistas.map(v => Object.assign({ ancho: 1600, alto: 1200, f: 1250 }, v, extra));
}

module.exports = { crearEscena, foto, png, bitsAruco, camaraArriba, camaraLado, camarasCalibracion };
