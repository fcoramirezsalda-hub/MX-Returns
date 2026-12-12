// Pruebas del cálculo de medidas (medicion/*.js) con escenas sintéticas de medidas conocidas.
// No requiere instalar nada. Correr con: npm run test:medicion  (tarda ~1 min: dibuja las escenas trazando rayos)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Geo = require('../medicion/geometria.js');
const Vision = require('../medicion/vision.js');
const Medir = require('../medicion/medir.js');
const Almacen = require('../medicion/almacen.js');
const Calibrar = require('../medicion/calibrar.js');
const E = require('./medicion-escena.js');
const { leerZip } = require('../scripts/medicion-analizar.js');

const cerca = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tolerancia ${tol})`);

test('homografía: recupera una transformación conocida', () => {
  const H = [[1.2, 0.1, 30], [-0.05, 0.9, 12], [0.0002, -0.0001, 1]];
  const src = [{ x: 0, y: 0 }, { x: 1500, y: 0 }, { x: 1500, y: 1500 }, { x: 0, y: 1500 }, { x: 700, y: 300 }, { x: 200, y: 900 }];
  const H2 = Geo.homografia(src, src.map(p => Geo.aplicarH(H, p)));
  for (const p of [{ x: 750, y: 750 }, { x: 100, y: 1400 }]) {
    const a = Geo.aplicarH(H, p), b = Geo.aplicarH(H2, p);
    cerca(a.x, b.x, 1e-6, 'x'); cerca(a.y, b.y, 1e-6, 'y');
  }
});

test('cámara desde la homografía: altura y nadir de una foto de arriba', () => {
  const cam = { f: 1250, cx: 799.5, cy: 599.5, R: Geo.rotacion(0.05, 84 * Math.PI / 180, 0.03), C: [790, 690, 1900] };
  const piso = [{ x: 0, y: 0 }, { x: 1500, y: 0 }, { x: 1500, y: 1500 }, { x: 0, y: 1500 }];
  const H = Geo.homografia(piso, piso.map(p => Geo.proyectar(cam, [p.x, p.y, 0])));
  const c2 = Geo.camaraDesdeH(H, 1250, 799.5, 599.5);
  cerca(c2.C[0], 790, 0.5, 'x'); cerca(c2.C[1], 690, 0.5, 'y'); cerca(c2.C[2], 1900, 0.5, 'z');
});

test('ArUco: lee los ID de las esquinas y del poste (DICT_4X4_50) con margen blanco chico', () => {
  // Cuatro ArUco de 60 px con solo 4 px de blanco alrededor, sobre gris: js-aruco2 solo, con su filtro notTooNear, los pierde.
  const w = 420, h = 120, data = new Uint8ClampedArray(w * h * 4).fill(128);
  [0, 3, 11, 21].forEach((id, k) => {
    const bits = E.bitsAruco(id), x0 = 20 + k * 100, y0 = 30;
    for (let y = -4; y < 64; y++) for (let x = -4; x < 64; x++) {
      let v = 255;
      if (x >= 0 && y >= 0 && x < 60 && y < 60) {
        const i = Math.floor(y / 10), j = Math.floor(x / 10);
        v = i === 0 || j === 0 || i === 5 || j === 5 ? 0 : bits[i - 1][j - 1] * 255;
      }
      const o = ((y0 + y) * w + x0 + x) * 4; data[o] = data[o + 1] = data[o + 2] = v; data[o + 3] = 255;
    }
  });
  const m = Vision.detectarMarcadores({ width: w, height: h, data });
  assert.deepStrictEqual(m.map(x => x.id), [0, 3, 11, 21]);
  // Esquinas al subpíxel: el borde real está a medio píxel del último píxel negro.
  const m0 = m[0].esquinas.map(p => [p.x, p.y]).sort((a, b) => a[0] + a[1] - b[0] - b[1]);
  cerca(m0[0][0], 19.5, 0.35, 'esquina x'); cerca(m0[0][1], 29.5, 0.35, 'esquina y');
});

// Escenas: caja (mm) y las dos cámaras. Tolerancia de 1 cm en la escena sintética (la meta real es 2 cm).
const CASOS = [
  { nombre: 'caja mediana girada 12°', caja: { x: 760, y: 740, largo: 450, ancho: 320, alto: 280, angulo: 12 }, lado: { incl: 20 } },
  { nombre: 'caja alta (60 cm)', caja: { x: 740, y: 760, largo: 400, ancho: 300, alto: 600, angulo: -8 }, lado: { incl: 16 } },
  { nombre: 'caja plana (4 cm)', caja: { x: 760, y: 720, largo: 350, ancho: 250, alto: 40, angulo: 5 }, lado: { incl: 22 } },
  { nombre: 'poste a la izquierda', est: { poste: { lado: 'izquierda' } }, caja: { x: 760, y: 740, largo: 450, ancho: 320, alto: 280, angulo: 12 }, lado: { incl: 20, rumbo: 17, C: [-10, -520, 1190] } }
];

for (const c of CASOS) {
  test('medición completa: ' + c.nombre, { timeout: 60000 }, () => {
    const est = Medir.estacion(c.est);
    const escena = E.crearEscena({ est, caja: c.caja, giros: { 0: 1, 2: 3, 12: 2, 15: 1 } });
    const r = Medir.medir(E.foto(escena, E.camaraArriba(est, c.arriba)), E.foto(escena, E.camaraLado(est, c.lado)), est);
    assert.ok(r.ok, r.error);
    cerca(r.largo * 10, c.caja.largo, 10, 'largo');
    cerca(r.ancho * 10, c.caja.ancho, 10, 'ancho');
    cerca(r.alto * 10, c.caja.alto, 10, 'alto');
    assert.deepStrictEqual(r.confiable, { largo: true, ancho: true, alto: true }, JSON.stringify(r.motivos));
    cerca(r.lado.focalRelativa, 1250 / 1600, 0.015, 'focal');
  });
}

test('sin la foto de lado: largo y ancho sin corregir por altura y marcados como no confiables', { timeout: 60000 }, () => {
  const est = Medir.estacion();
  const escena = E.crearEscena({ est, caja: { x: 760, y: 740, largo: 450, ancho: 320, alto: 280, angulo: 12 } });
  const r = Medir.medir(E.foto(escena, E.camaraArriba(est)), null, est, { focalRespaldo: 1250 / 1600 });
  assert.ok(r.ok);
  assert.strictEqual(r.alto, null);
  assert.strictEqual(r.confiable.largo, false);
  assert.ok(r.largo * 10 > 450, 'sin altura la tapa se ve más grande');
});

test('foto de arriba sin las 4 esquinas y sin ArUco en las orillas: pide repetirla', { timeout: 60000 }, () => {
  const est = Medir.estacion({ piso: { porLado: 0 } });
  const escena = E.crearEscena({ est, caja: { x: 760, y: 740, largo: 450, ancho: 320, alto: 280, angulo: 12 } });
  const r = Medir.medirArriba(E.foto(escena, E.camaraArriba(est, { C: [1100, 1100, 1300] })), est);
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /de 4 ArUco del piso \(faltan las esquinas/);
});

const CAJA = { x: 760, y: 740, largo: 450, ancho: 320, alto: 280, angulo: 12 };
const medirEscena = (est, opcionesEscena, camExtra) => {
  const escena = E.crearEscena(Object.assign({ est, caja: CAJA }, opcionesEscena));
  return Medir.medir(E.foto(escena, E.camaraArriba(est, camExtra)), E.foto(escena, E.camaraLado(est, Object.assign({ incl: 20 }, camExtra))), est);
};
const exacta = (r, tol) => {
  assert.ok(r.ok, r.error);
  cerca(r.largo * 10, CAJA.largo, tol, 'largo'); cerca(r.ancho * 10, CAJA.ancho, tol, 'ancho'); cerca(r.alto * 10, CAJA.alto, tol, 'alto');
};

test('ArUco de las orillas: falta una esquina y se mide igual', { timeout: 60000 }, () => {
  const est = Medir.estacion();
  const r = medirEscena(est, { sinPiso: [2] });
  exacta(r, 5);
  assert.deepStrictEqual(r.arriba.esquinas, [0, 1, 3]);
  assert.strictEqual(r.arriba.piso.length, 15);
  assert.ok(r.confiable.largo && r.confiable.alto, JSON.stringify(r.motivos));
});

test('ArUco de las orillas: uno despegado se descarta con aviso', { timeout: 60000 }, () => {
  const est = Medir.estacion();
  const r = medirEscena(est, { mover: { 5: [0, 45] } });
  exacta(r, 5);
  assert.deepStrictEqual(r.arriba.descartados, [5]);
  assert.ok(r.avisos.some(a => /ArUco 5 no cuadra/.test(a)), r.avisos.join(' | '));
  assert.ok(r.lado.errorPostePx < 1.5, 'la foto de lado tampoco lo usa: ' + r.lado.errorPostePx);
});

test('lente: distorsionar y corregir son inversos', () => {
  const len = Geo.lente(-0.12, 0.03, 1600, 1200);
  for (const p of [{ x: 0, y: 0 }, { x: 1599, y: 1199 }, { x: 812, y: 77 }, { x: 799.5, y: 599.5 }]) {
    const q = len.distorsionar(len.corregir(p));
    cerca(q.x, p.x, 1e-6, 'x'); cerca(q.y, p.y, 1e-6, 'y');
  }
  // Barril: la esquina de la foto se ve más cerca del centro que el punto ideal.
  assert.ok(len.distorsionar({ x: 0, y: 0 }).x > 0);
  assert.strictEqual(Geo.lente(0, 0, 1600, 1200).nula, true);
});

test('calibrar cámara: recupera focal y lente, y la medición vuelve a quedar en milímetros', { timeout: 120000 }, () => {
  const est = Medir.estacion(), lente = { k1: -0.12, k2: 0.03 };
  const vacio = E.crearEscena({ est, caja: null });
  const obs = E.camarasCalibracion(est, lente).map(c => Calibrar.observar(E.foto(vacio, c, { muestreo: 1 }), est));
  assert.ok(obs.every(o => o.ok), obs.map(o => o.error).join(' | '));
  const cal = Calibrar.calibrar(JSON.parse(JSON.stringify(obs.map(o => Object.assign({}, o, { H: undefined }))))); // como llegan de la pantalla
  assert.ok(cal.ok, cal.error);
  cerca(cal.focal, 1250 / 1600, 0.02, 'focal');
  assert.ok(cal.errorPx < 0.8 && cal.errorSinLentePx > 2 * cal.errorPx, `error ${cal.errorPx} px (sin lente ${cal.errorSinLentePx})`);
  // La distorsión que da la calibración mueve los puntos de la foto casi igual que la real.
  const real = Geo.lente(lente.k1, lente.k2, 1600, 1200), calc = Geo.lente(cal.k1, cal.k2, 1600, 1200);
  for (const p of [{ x: 0, y: 0 }, { x: 1599, y: 600 }, { x: 400, y: 900 }]) {
    const a = real.distorsionar(p), b = calc.distorsionar(p);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 2.5, `punto ${p.x},${p.y}: ${a.x.toFixed(1)},${a.y.toFixed(1)} vs ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
  }
  // Fotos con ese lente: sin calibrar el error pasa de 1 cm y se avisa; con la calibración, queda dentro de 5 mm.
  const sin = medirEscena(est, {}, lente);
  assert.ok(sin.ok && Math.abs(sin.largo * 10 - CAJA.largo) > 6, 'sin calibrar: ' + sin.largo);
  assert.ok(sin.avisos.some(a => /calibra la cámara/.test(a)));
  const con = medirEscena(Medir.estacion({ focal: cal.focal, lente: { k1: cal.k1, k2: cal.k2 } }), {}, lente);
  exacta(con, 5);
  assert.strictEqual(con.arriba.lente, true);
  assert.deepStrictEqual(con.confiable, { largo: true, ancho: true, alto: true }, JSON.stringify(con.motivos));
  assert.strictEqual(cal.focalSegura, true);
});

test('calibrar cámara solo con fotos de frente a los lados: la focal no se fija, pero el lente sí sirve', { timeout: 120000 }, () => {
  const est = Medir.estacion(), lente = { k1: -0.12, k2: 0.03 }, m = est.cuadro / 2, S = est.cuadro;
  const vacio = E.crearEscena({ est, caja: null });
  const camaras = E.camarasCalibracion(est, lente).slice(0, 2).concat([
    { C: [m, -650, 1700], rumbo: 0, incl: 52, alabeo: 0 }, { C: [-600, m, 1700], rumbo: 90, incl: 52, alabeo: -3 }, { C: [S + 600, m, 1700], rumbo: -90, incl: 52, alabeo: 4 }
  ].map(c => Object.assign({ ancho: 1600, alto: 1200, f: 1250 }, lente, c)));
  const cal = Calibrar.calibrar(camaras.map(c => Calibrar.observar(E.foto(vacio, c, { muestreo: 1 }), est)));
  assert.ok(cal.ok, cal.error);
  assert.strictEqual(cal.focalSegura, false, 'subida ' + cal.subidaFocal);
  assert.ok(cal.avisos.some(a => /desde las esquinas/.test(a)));
  // Lo que guarda la app en ese caso: solo el lente; la focal sale de la foto de lado.
  const r = medirEscena(Medir.estacion({ lente: { k1: cal.k1, k2: cal.k2 } }), {}, lente);
  exacta(r, 5);
  cerca(r.lado.focalRelativa, 1250 / 1600, 0.01, 'focal de la foto de lado');
});

test('tamaño B/M/S por el lado mayor', () => {
  const est = Medir.estacion();
  assert.strictEqual(Medir.tamano(30, est), 'S');
  assert.strictEqual(Medir.tamano(45, est), 'M');
  assert.strictEqual(Medir.tamano(60.1, est), 'B');
});

test('CSV y .zip de la exportación', async () => {
  const reg = {
    id: 'M-0001', fecha: '2026-12-12 10:00:00', paquete: '=R-1', tipo: 'caja', mano: { largo: 45, ancho: 32, alto: 28 },
    resultado: { ok: true, largo: 44.9, ancho: 31.9, alto: 28.1, tamano: 'M', confiable: { largo: true, ancho: true, alto: true }, motivos: { largoAncho: [], alto: [] }, arriba: {}, lado: {}, version: 'x' },
    fotoArriba: new Blob([Buffer.from('jpg-arriba')]), fotoLado: null
  };
  const csv = Almacen.csv([reg]);
  assert.match(csv, /'=R-1/); // no se vuelve fórmula en la hoja
  assert.match(csv, /,-0\.1,-0\.1,0\.1,/);
  const zip = Buffer.from(await (await Almacen.paquete([reg], {})).arrayBuffer());
  const archivos = leerZip(zip);
  assert.deepStrictEqual(Object.keys(archivos).sort(), ['fotos/M-0001__R-1_arriba.jpg', 'mediciones.csv', 'mediciones.json']);
  assert.strictEqual(archivos['fotos/M-0001__R-1_arriba.jpg'].toString(), 'jpg-arriba');
});
