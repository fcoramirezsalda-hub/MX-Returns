// Vuelve a calcular en la PC las mediciones exportadas desde el PDA y las compara con la medida a mano.
// Sirve para la prueba de 50 paquetes: se cambia el algoritmo o un ajuste y se ve el efecto con las mismas fotos.
//
// Uso:  npm run medicion:analizar -- <mediciones.zip | carpeta descomprimida> [--ajustes '{"esquina":89.5}'] [--salida reanalisis.csv]
// Requiere jpeg-js (npm install). Las fotos del .zip son las mismas que procesó el PDA (ya reducidas).
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Medir = require('../medicion/medir.js');

// ---------- Leer el .zip (los que hace la app van sin comprimir; se aceptan también comprimidos) ----------
function leerZip(buf) {
  const archivos = {};
  // Directorio central: el final del archivo dice dónde empieza.
  let fin = buf.length - 22;
  while (fin >= 0 && buf.readUInt32LE(fin) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('No es un .zip válido.');
  const n = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Directorio del .zip dañado.');
    const metodo = buf.readUInt16LE(p + 10), comp = buf.readUInt32LE(p + 20);
    const ln = buf.readUInt16LE(p + 28), le = buf.readUInt16LE(p + 30), lc = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const nombre = buf.toString('utf8', p + 46, p + 46 + ln);
    const inicio = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const datos = buf.subarray(inicio, inicio + comp);
    archivos[nombre] = metodo === 0 ? datos : zlib.inflateRawSync(datos);
    p += 46 + ln + le + lc;
  }
  return archivos;
}

function leerCarpeta(dir) {
  const archivos = {};
  const recorrer = (d, pre) => {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n);
      if (fs.statSync(p).isDirectory()) recorrer(p, pre + n + '/');
      else archivos[pre + n] = fs.readFileSync(p);
    }
  };
  recorrer(dir, '');
  return archivos;
}

function decodificar(buf) {
  let jpeg;
  try { jpeg = require('jpeg-js'); } catch (e) { throw new Error('Falta jpeg-js: corre "npm install" en la raíz del repositorio.'); }
  const im = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  return { width: im.width, height: im.height, data: new Uint8ClampedArray(im.data.buffer, im.data.byteOffset, im.data.length) };
}

function argumento(nombre) {
  const i = process.argv.indexOf(nombre);
  return i > 0 ? process.argv[i + 1] : null;
}

function analizar(archivos, cambios) {
  const json = archivos['mediciones.json'];
  if (!json) throw new Error('No viene mediciones.json (exporta con "Exportar todo").');
  const { mediciones } = JSON.parse(json.toString('utf8'));
  const filas = [];
  for (const m of mediciones) {
    const base = Object.assign({}, m.estacion || {});
    const est = Medir.estacion(Object.assign(base, cambios || {}));
    const fa = archivos['fotos/' + m.foto_arriba], fl = m.foto_lado ? archivos['fotos/' + m.foto_lado] : null;
    let r;
    try {
      if (!fa) throw new Error('falta la foto de arriba');
      r = Medir.medir(decodificar(fa), fl ? decodificar(fl) : null, est, { focalRespaldo: m.focalRespaldo });
    } catch (e) { r = { ok: false, error: e.message }; }
    const mano = m.mano || {};
    const antes = m.resultado || {};
    const d = k => (r.ok && r[k] != null && mano[k] != null ? +(r[k] - mano[k]).toFixed(1) : null);
    filas.push({
      id: m.id, paquete: m.paquete, tipo: m.tipo,
      largo: r.ok ? r.largo : null, ancho: r.ok ? r.ancho : null, alto: r.ok ? r.alto : null,
      confiable_la: r.ok ? r.confiable.largo : null, confiable_alto: r.ok ? r.confiable.alto : null,
      mano_largo: mano.largo, mano_ancho: mano.ancho, mano_alto: mano.alto,
      dif_largo: d('largo'), dif_ancho: d('ancho'), dif_alto: d('alto'),
      pda_largo: antes.largo ?? null, pda_ancho: antes.ancho ?? null, pda_alto: antes.alto ?? null,
      error: r.ok ? '' : r.error, motivos: r.ok ? [].concat(r.motivos.largoAncho, r.motivos.alto).join('; ') : ''
    });
  }
  return filas;
}

function resumen(filas) {
  const out = {};
  for (const k of ['largo', 'ancho', 'alto']) {
    const todos = filas.map(f => f['dif_' + k]).filter(v => v != null).map(Math.abs);
    const conf = filas.filter(f => (k === 'alto' ? f.confiable_alto : f.confiable_la) && f['dif_' + k] != null).map(f => Math.abs(f['dif_' + k]));
    const est = l => l.length ? {
      n: l.length, medio: +(l.reduce((s, v) => s + v, 0) / l.length).toFixed(2),
      p90: +l.slice().sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * 0.9))].toFixed(1),
      peor: +Math.max(...l).toFixed(1), dentro2cm: +(l.filter(v => v <= 2).length / l.length * 100).toFixed(0)
    } : { n: 0 };
    out[k] = { todos: est(todos), confiables: est(conf) };
  }
  return out;
}

function aCsv(filas) {
  const cols = Object.keys(filas[0] || { id: '' });
  const celda = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [cols.join(',')].concat(filas.map(f => cols.map(c => celda(f[c])).join(','))).join('\r\n') + '\r\n';
}

if (require.main === module) {
  const entrada = process.argv[2];
  if (!entrada || entrada.startsWith('--')) {
    console.error('Uso: npm run medicion:analizar -- <mediciones.zip | carpeta> [--ajustes \'{"esquina":89.5}\'] [--salida reanalisis.csv]');
    process.exit(2);
  }
  const archivos = fs.statSync(entrada).isDirectory() ? leerCarpeta(entrada) : leerZip(fs.readFileSync(entrada));
  const cambios = argumento('--ajustes') ? JSON.parse(argumento('--ajustes')) : null;
  const filas = analizar(archivos, cambios);
  const salida = argumento('--salida') || 'reanalisis.csv';
  fs.writeFileSync(salida, aCsv(filas));
  const r = resumen(filas);
  console.log(`${filas.length} mediciones (${filas.filter(f => f.error).length} con error). Versión ${Medir.VERSION}.`);
  for (const k of ['largo', 'ancho', 'alto']) {
    const t = r[k].todos, c = r[k].confiables;
    console.log(`${k.padEnd(6)} todas: ${t.n ? `${t.dentro2cm}% ≤ 2 cm, error medio ${t.medio} cm, p90 ${t.p90}, peor ${t.peor} (n=${t.n})` : 'sin medida a mano'}` +
      (c.n ? ` | confiables: ${c.dentro2cm}% ≤ 2 cm (n=${c.n})` : ''));
  }
  console.log('Detalle en ' + salida);
}

module.exports = { leerZip, analizar, resumen, aCsv };
