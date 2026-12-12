// Dónde se guardan las mediciones de la prueba.
// - IndexedDB (en el teléfono): cada medición con sus dos fotos (JPG ya reducidos, los mismos que se procesaron).
// - En el APK, además, una copia en Documentos/MedicionMX del PDA (fotos y mediciones.csv), que no se borra
//   aunque se desinstale la app y se puede copiar por USB.
// - Exportar: un .zip con el CSV, el JSON y las fotos (para volver a calcular en la PC con npm run medicion:analizar).
(function (raiz) {
  'use strict';

  const BD = 'medicionmx', TABLA = 'mediciones';
  let bd = null;

  function abrir() {
    if (bd) return Promise.resolve(bd);
    return new Promise((ok, ko) => {
      const r = indexedDB.open(BD, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(TABLA, { keyPath: 'id' }); };
      r.onsuccess = () => { bd = r.result; ok(bd); };
      r.onerror = () => ko(r.error);
    });
  }
  function tx(modo, fn) {
    return abrir().then(db => new Promise((ok, ko) => {
      const t = db.transaction(TABLA, modo), s = t.objectStore(TABLA);
      let res;
      Promise.resolve(fn(s)).then(v => { res = v; });
      t.oncomplete = () => ok(res);
      t.onerror = () => ko(t.error);
    }));
  }
  const pedir = req => new Promise((ok, ko) => { req.onsuccess = () => ok(req.result); req.onerror = () => ko(req.error); });

  function guardar(reg) { return tx('readwrite', s => pedir(s.put(reg))); }
  function todos() { return tx('readonly', s => pedir(s.getAll())).then(l => l.sort((a, b) => a.fecha < b.fecha ? -1 : 1)); }
  function uno(id) { return tx('readonly', s => pedir(s.get(id))); }
  function borrar(id) { return tx('readwrite', s => pedir(s.delete(id))); }
  function borrarTodo() { return tx('readwrite', s => pedir(s.clear())); }

  // ---------- CSV ----------

  const COLUMNAS = [
    'fecha', 'paquete', 'tipo', 'largo_cm', 'ancho_cm', 'alto_cm', 'tamano', 'confiable_largo_ancho', 'confiable_alto',
    'mano_largo_cm', 'mano_ancho_cm', 'mano_alto_cm', 'dif_largo_cm', 'dif_ancho_cm', 'dif_alto_cm',
    'motivos', 'foto_arriba', 'foto_lado', 'error_esquinas_mm', 'error_poste_px', 'focal_relativa',
    'altura_pda_arriba_mm', 'altura_pda_lado_mm', 'inclinacion_arriba', 'inclinacion_lado', 'contraste_alto', 'arucos_piso', 'lente_corregido', 'version', 'nota'
  ];

  function dif(a, b) { return a != null && b != null && a !== '' && b !== '' ? +(a - b).toFixed(1) : ''; }

  function fila(reg) {
    const r = reg.resultado || {}, m = reg.mano || {}, a = r.arriba || {}, l = r.lado || {};
    const motivos = r.motivos ? [].concat(r.motivos.largoAncho.map(x => 'LA: ' + x), r.motivos.alto.map(x => 'H: ' + x)).join('; ') : (r.error || '');
    return {
      fecha: reg.fecha, paquete: reg.paquete, tipo: reg.tipo || '',
      largo_cm: r.largo ?? '', ancho_cm: r.ancho ?? '', alto_cm: r.alto ?? '', tamano: r.tamano || '',
      confiable_largo_ancho: r.confiable ? (r.confiable.largo ? 'sí' : 'no') : '', confiable_alto: r.confiable ? (r.confiable.alto ? 'sí' : 'no') : '',
      mano_largo_cm: m.largo ?? '', mano_ancho_cm: m.ancho ?? '', mano_alto_cm: m.alto ?? '',
      dif_largo_cm: dif(r.largo, m.largo), dif_ancho_cm: dif(r.ancho, m.ancho), dif_alto_cm: dif(r.alto, m.alto),
      motivos, foto_arriba: nombreFoto(reg, 'arriba'), foto_lado: reg.fotoLado ? nombreFoto(reg, 'lado') : '',
      error_esquinas_mm: a.errorEsquinasMm ?? '', error_poste_px: l.errorPostePx ?? '', focal_relativa: l.focalRelativa ?? '',
      altura_pda_arriba_mm: a.alturaCamara ?? '', altura_pda_lado_mm: l.alturaCamara ?? '',
      inclinacion_arriba: a.inclinacion ?? '', inclinacion_lado: l.inclinacion ?? '',
      contraste_alto: r.altura ? +r.altura.contraste.toFixed(1) : '',
      arucos_piso: a.piso ? `${a.piso.length}/${a.pisoTotal}` : '', lente_corregido: a.lente == null ? '' : (a.lente ? 'sí' : 'no'), version: r.version || '', nota: reg.nota || ''
    };
  }

  function csv(registros) {
    const celda = v => {
      let s = String(v == null ? '' : v);
      if (/^[=+\-@]/.test(s) && isNaN(Number(s))) s = "'" + s; // que la hoja no lo tome como fórmula
      return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lineas = [COLUMNAS.join(',')];
    for (const r of registros) { const f = fila(r); lineas.push(COLUMNAS.map(c => celda(f[c])).join(',')); }
    return '﻿' + lineas.join('\r\n') + '\r\n';
  }

  function nombreFoto(reg, cual) {
    const limpio = String(reg.paquete || 'sin-id').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40);
    return `${reg.id}_${limpio}_${cual}.jpg`;
  }

  // ---------- ZIP (sin compresión: los JPG ya vienen comprimidos) ----------

  const TABLA_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLA_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  // archivos: [{ nombre, datos: Uint8Array }] → Blob .zip
  function zip(archivos) {
    const partes = [], central = [];
    let offset = 0;
    const ahora = new Date();
    const hora = (ahora.getHours() << 11) | (ahora.getMinutes() << 5) | (ahora.getSeconds() >> 1);
    const dia = ((ahora.getFullYear() - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate();
    for (const a of archivos) {
      const nombre = new TextEncoder().encode(a.nombre), d = a.datos, crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, hora, true); h.setUint16(12, dia, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true);
      h.setUint32(22, d.length, true); h.setUint16(26, nombre.length, true); h.setUint16(28, 0, true);
      partes.push(new Uint8Array(h.buffer), nombre, d);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, hora, true); c.setUint16(14, dia, true); c.setUint32(16, crc, true);
      c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, nombre.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), nombre);
      offset += 30 + nombre.length + d.length;
    }
    const tamCentral = central.reduce((s, p) => s + p.length, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
    fin.setUint32(12, tamCentral, true); fin.setUint32(16, offset, true);
    return new Blob(partes.concat(central, [new Uint8Array(fin.buffer)]), { type: 'application/zip' });
  }

  function blobABytes(b) { return b.arrayBuffer().then(x => new Uint8Array(x)); }
  function blobABase64(b) {
    return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => ko(r.error); r.readAsDataURL(b); });
  }

  async function paquete(registros, estacion) {
    const enc = new TextEncoder(), archivos = [];
    archivos.push({ nombre: 'mediciones.csv', datos: enc.encode(csv(registros)) });
    const json = registros.map(r => Object.assign({}, r, { fotoArriba: undefined, fotoLado: undefined, foto_arriba: nombreFoto(r, 'arriba'), foto_lado: r.fotoLado ? nombreFoto(r, 'lado') : null }));
    archivos.push({ nombre: 'mediciones.json', datos: enc.encode(JSON.stringify({ estacion, mediciones: json }, null, 1)) });
    for (const r of registros) {
      if (r.fotoArriba) archivos.push({ nombre: 'fotos/' + nombreFoto(r, 'arriba'), datos: await blobABytes(r.fotoArriba) });
      if (r.fotoLado) archivos.push({ nombre: 'fotos/' + nombreFoto(r, 'lado'), datos: await blobABytes(r.fotoLado) });
    }
    return zip(archivos);
  }

  // ---------- Archivos del PDA (solo en el APK, con @capacitor/filesystem) ----------

  function plugin(nombre) { const C = raiz.Capacitor; return C && C.Plugins && C.Plugins[nombre] ? C.Plugins[nombre] : null; }
  function enApk() { return !!plugin('Filesystem'); }
  let carpeta = null; // 'DOCUMENTS' o, si no deja, 'EXTERNAL' (Android/data/mx.retornos.medicion/files)

  async function escribirArchivo(ruta, datos, texto) {
    const FS = plugin('Filesystem');
    if (!FS) return null;
    const opciones = d => Object.assign({ path: 'MedicionMX/' + ruta, data: datos, directory: d, recursive: true }, texto ? { encoding: 'utf8' } : {});
    for (const d of carpeta ? [carpeta] : ['DOCUMENTS', 'EXTERNAL']) {
      try { await FS.writeFile(opciones(d)); carpeta = d; return d; } catch (e) { if (carpeta) throw e; }
    }
    throw new Error('No se pudo escribir en el PDA.');
  }

  // Copia en el PDA de una medición (sus fotos) y del CSV completo.
  async function copiarAlPda(reg, registros) {
    if (!enApk()) return null;
    if (reg.fotoArriba) await escribirArchivo('fotos/' + nombreFoto(reg, 'arriba'), await blobABase64(reg.fotoArriba));
    if (reg.fotoLado) await escribirArchivo('fotos/' + nombreFoto(reg, 'lado'), await blobABase64(reg.fotoLado));
    return escribirArchivo('mediciones.csv', csv(registros), true);
  }

  // Entrega el .zip: en el APK lo guarda en el PDA y abre "Compartir"; en el navegador lo descarga.
  async function entregar(blob, nombre) {
    if (enApk()) {
      const d = await escribirArchivo(nombre, await blobABase64(blob));
      const FS = plugin('Filesystem'), Share = plugin('Share');
      if (Share) {
        try {
          const u = await FS.getUri({ path: 'MedicionMX/' + nombre, directory: d });
          await Share.share({ title: nombre, url: u.uri, dialogTitle: 'Mandar las mediciones' });
        } catch (e) { /* el operador cerró "Compartir": el archivo ya quedó en el PDA */ }
      }
      return 'Guardado en el PDA: ' + (d === 'DOCUMENTS' ? 'Documentos' : 'Android/data/mx.retornos.medicion/files') + '/MedicionMX/' + nombre;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return 'Descargado: ' + nombre;
  }

  function dondeSeCopia() {
    if (!enApk()) return 'Solo en este navegador (exporta el .zip para sacarlas).';
    return carpeta === 'EXTERNAL' ? 'Android/data/mx.retornos.medicion/files/MedicionMX' : 'Documentos/MedicionMX';
  }

  const Almacen = { guardar, todos, uno, borrar, borrarTodo, csv, fila, COLUMNAS, nombreFoto, zip, paquete, copiarAlPda, entregar, enApk, dondeSeCopia, crc32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = Almacen;
  else raiz.Almacen = Almacen;
})(this);
