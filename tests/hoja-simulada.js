// Imita Google Sheets y los servicios de Apps Script en memoria, para correr el código real de
// apps-script/*.gs con Node, sin conexión a Google. Solo implementa lo que usa el proyecto.
// Todos los datos de ejemplo son inventados (el repositorio es público).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.join(__dirname, '..');
const pad = n => String(n).padStart(2, '0');

// Lo que muestra Sheets en la celda (getDisplayValues).
function mostrar(v) {
  if (v instanceof Date) return `${pad(v.getDate())}/${pad(v.getMonth() + 1)}/${v.getFullYear()} ${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}`;
  return v == null ? '' : String(v);
}
// Como al escribir en Sheets: "'0123" se guarda como texto "0123"; "0123" se vuelve el número 123.
function comoEntrada(v) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  if (/^\d+$/.test(v) && v.length < 16) return Number(v);
  return v;
}
function numeroColumna(letras) { let n = 0; for (const c of letras) n = n * 26 + c.charCodeAt(0) - 64; return n; }

class Hoja {
  constructor(nombre, filas, maxFilas) {
    this.nombre = nombre;
    this.datos = (filas || []).map(f => f.slice());
    this.maxFilas = Math.max(maxFilas || 1000, this.datos.length);
    this.texto = {}; // celdas con formato de texto (@): se guardan tal cual
  }
  celda(f, c) { return (this.datos[f - 1] || [])[c - 1]; }
  poner(f, c, v) { while (this.datos.length < f) this.datos.push([]); this.datos[f - 1][c - 1] = v; }
  // Columnas que en la hoja real son fórmulas.
  valor(f, c) {
    if (this.nombre === 'Registro' && f >= 2) {
      if (c === 4) { const a = this.celda(f, 1); return a instanceof Date ? `${a.getFullYear()}-${pad(a.getMonth() + 1)}` : ''; }
      if (c === 7 || c === 9 || c === 16) return '';
    }
    if (this.nombre === 'Bolsas' && f >= 2 && c === 6) return '';
    return this.celda(f, c);
  }
  getName() { return this.nombre; }
  getSheetId() { return this.idHoja || 0; }
  getMaxRows() { return this.maxFilas; }
  getLastRow() {
    for (let i = this.datos.length; i > 0; i--) if ((this.datos[i - 1] || []).some(x => x !== undefined && x !== '')) return i;
    return 0;
  }
  insertRowsAfter(_fila, n) { this.maxFilas += n; }
  appendRow(valores) {
    const f = this.getLastRow() + 1; if (f > this.maxFilas) this.maxFilas = f;
    valores.forEach((v, i) => this.poner(f, i + 1, comoEntrada(v)));
  }
  clearContents() { this.datos = []; }
  getRange(a, b, c, d) {
    let f1, c1, nf, nc;
    if (typeof a === 'string') {
      const m = /^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/.exec(a);
      c1 = numeroColumna(m[1]); f1 = Number(m[2] || 1);
      const c2 = m[3] ? numeroColumna(m[3]) : c1, f2 = m[4] ? Number(m[4]) : (m[3] ? this.maxFilas : f1);
      nf = f2 - f1 + 1; nc = c2 - c1 + 1;
    } else { f1 = a; c1 = b; nf = c || 1; nc = d || 1; }
    const h = this;
    const recorrer = fn => { for (let i = 0; i < nf; i++) for (let j = 0; j < nc; j++) fn(f1 + i, c1 + j, i, j); };
    const vigilarFormulas = () => {
      if (h.nombre !== 'Registro' || f1 < 2) return;
      for (let j = 0; j < nc; j++) if ([4, 7, 9, 16].includes(c1 + j)) throw new Error(`Escritura en columna de fórmula (${'ABCDEFGHIJKLMNOPQRS'[c1 + j - 1]}) de Registro`);
    };
    return {
      getDisplayValues() { const o = []; for (let i = 0; i < nf; i++) { const r = []; for (let j = 0; j < nc; j++) r.push(mostrar(h.valor(f1 + i, c1 + j))); o.push(r); } return o; },
      getValues() { const o = []; for (let i = 0; i < nf; i++) { const r = []; for (let j = 0; j < nc; j++) r.push(h.valor(f1 + i, c1 + j) ?? ''); o.push(r); } return o; },
      getDisplayValue() { return mostrar(h.valor(f1, c1)); },
      getValue() { return h.valor(f1, c1) ?? ''; },
      getFormula() { return ''; },
      setValue(v) { vigilarFormulas(); h.poner(f1, c1, h.texto[`${f1},${c1}`] ? v : comoEntrada(v)); return this; },
      setValues(v) { vigilarFormulas(); v.forEach((r, i) => r.forEach((x, j) => h.poner(f1 + i, c1 + j, h.texto[`${f1 + i},${c1 + j}`] ? x : comoEntrada(x)))); return this; },
      setNumberFormat(fmt) { if (fmt === '@') recorrer((f, c) => { h.texto[`${f},${c}`] = true; }); return this; },
      clearContent() { vigilarFormulas(); recorrer((f, c) => h.poner(f, c, '')); return this; },
      clearDataValidations() { return this; },
    };
  }
}

// ---- Datos base inventados ----
const RACKS = ['Rack 1', 'Rack 2', 'Rack 3', 'Rack 4', 'Rack 5', 'Rack 6', 'Rack 7', 'Rack 8', 'Rack 9', 'Rack 10'];
const MAPA_RACKS = [
  ['Rack 1', 'FedEx / PaqueteExpress'], ['Rack 2', 'FedEx / PaqueteExpress'], ['Rack 3', 'FedEx'], ['Rack 4', 'DHL'],
  ['Rack 5', 'Estafeta / J&T'], ['Rack 6', 'Correos de Mexico / UPS / iMile / Otras'], ['Rack 7', 'Estafeta / J&T / Otras'],
  ['Rack 8', 'DHL'], ['Rack 9', 'PaqueteExpress'], ['Rack 10', 'PaqueteExpress'],
  ['Otras = paqueterías que no aparecen arriba y guías por identificar.', ''],
];
const REGLAS = [
  ['Paquetería', 'Patrón (expresión regular)'],
  ['J&T', '^JMX[0-9]+$'],
  ['DHL', '^J?JD[0-9]+$'],
  ['PaqueteExpress', '^(?:[A-Z]{3}[0-9]{2}[A-Z]{2}[0-9A-Z]{7}(?:[0-9]{6})?|(?:MTY|MEX|ZMM)[0-9]{2}WE[0-9]+)$'],
  ['Correos de Mexico', '^[A-Z]{2}[0-9]{9}MX$'],
  ['Cliente / RMA', '^[0-9A-Z]+RMA$'],
  ['iMile', '^605[0-9]{10}$'],
  ['Afimex', '^[0-9]{8}$'],
  ['Castores', ''],
  ['Estafeta', '^(?:[0-9]05870980061070[0-9A-Z]{7}|[0-9]{3}9999999[0-9A-Z]{12}|(?:20530029|30558953|55559121)[0-9]{14})$'],
  ['UPS', '^1Z[A-Z0-9]{16}$'],
];
// Guías de ejemplo con el formato de cada paquetería (inventadas).
const GUIAS = {
  dhl: 'JJD014600099900000001',
  fedex: '1099999999999999999900999900000001',     // código FedEx de 34 dígitos (00 + rastreo 999900000001)
  fedex05: '0599999999999999999900999900000001',   // mismo rastreo con otro prefijo
  paqueteexpress: 'QRO01WE9990001001001',
  estafeta: '005870980061070999TEST',
  jt: 'JMX999900000001',
  ambigua: '9990001234',                           // 10 dígitos: el formato no decide
};
// Código 2D de una etiqueta FedEx (formato "[)>", datos inventados): trae la guía de 34 cifras en el campo 31Z.
const GS = '\x1d', RS = '\x1e';
const FEDEX_2D = '[)>' + RS + '01' + GS + '0299999' + GS + '484' + GS + '20' + GS + '9999000000010455' + GS + 'FDE' + GS + '999999999' +
  GS + '331' + GS + GS + '1/1' + GS + '1.00KG' + GS + 'N' + GS + 'CALLE FALSA 123' + GS + 'CIUDAD' + GS + 'NL' + GS + 'DESTINO PRUEBA' + RS +
  '06' + GS + '31Z' + GUIAS.fedex + GS + '32Z02' + RS + '09' + GS + 'FDX' + GS + 'z' + GS + '8' + '\x04';

function datosBase() {
  const catalogos = [['Destinatario', '', 'Rack', '', 'Tipo de ubicación', '', 'Estado', '', 'Operador', '', 'Paquetería', '', 'Capacidad de bolsa (L)', '', 'Rack (paquetes chicos)', 'Paqueterías del rack']];
  for (let i = 0; i < 11; i++) {
    const f = new Array(16).fill('');
    f[0] = ['BringGo', 'Shipping Factory', 'Shipping Lot'][i] || '';
    f[2] = RACKS[i] || '';
    f[4] = ['Rack', 'Bolsa'][i] || '';
    f[6] = ['Confirmado', 'Inferido', 'Pendiente', 'Conflicto'][i] || '';
    f[8] = ['Operador Uno', 'Operador Dos'][i] || '';
    f[12] = i === 0 ? 186 : '';
    f[14] = MAPA_RACKS[i][0]; f[15] = MAPA_RACKS[i][1];
    catalogos.push(f);
  }
  return {
    Registro: [['Fecha de Escaneo', 'Guía / RMA', 'Paquetería / origen', 'Mes', 'Operador', 'Observaciones', 'Control', 'Método de identificación', 'Clave única', 'Rack', 'ID', 'Destinatario', 'Tipo de ubicación', 'Bolsa', 'Lectura original', 'Guía base', 'Confianza', 'Estado', 'Origen']],
    'Catálogos': catalogos,
    Bolsas: [['Bolsa', 'Rack', 'Estado', 'Abierta', 'Cerrada', 'Paquetes', 'Cerró']],
    Duplicados: [['Fecha y hora', 'Guía escaneada', 'Clave única', 'ID original', 'Fila original', 'Operador', 'Nota']],
    'Bitácora': [['Fecha y hora', 'ID registro', 'Guía', 'Campo', 'Valor anterior', 'Valor nuevo', 'Operador', 'Motivo']],
    'Catálogo de guías': [['Guía', 'Paquetería'], ['999988887777', 'FedEx'], ['AA999999999MX', 'Correos de Mexico'], ['9990005555', 'Estafeta'], ['9990006666', 'Estafeta'], ['9990007777', 'Estafeta']],
    'Referencia BrinGO': [['Guía', 'Paquetería de origen', 'Paquetería reconocida'], ['999911112222', 'FedEx', 'FedEx'], ['999933334444 - SHIPPING FACTORY', 'FedEx', 'FedEx']],
    'Referencia Process': [['Guía', 'Paquetería reconocida', 'Fuente']],
    Reglas: REGLAS,
    'Modelo ML': [],
  };
}

const ARCHIVOS = ['Código.gs', 'App.gs', 'Entregas.gs', 'Pallets.gs'];

// Crea un entorno nuevo con el código real cargado. opciones.datos reemplaza o agrega pestañas.
function crearEntorno(opciones = {}) {
  const datos = Object.assign(datosBase(), opciones.datos || {});
  const hojas = {};
  for (const [nombre, filas] of Object.entries(datos)) hojas[nombre] = new Hoja(nombre, filas, nombre === 'Registro' ? 20 : 1000);
  const libro = {
    getSheetByName: n => hojas[n] || null,
    insertSheet: n => (hojas[n] = new Hoja(n, [], 1000)),
    getId: () => 'HOJA-SIMULADA',
    getName: () => 'Escaneo de Retornos',
    toast() {},
  };
  // Hoja "Pallets Factory y Lot" (compartida con kinlu). Solo existe con el ID COMPARTIDA-PRUEBA.
  const hojasCompartida = {};
  const compartida = {
    getSheetByName: n => hojasCompartida[n] || null,
    insertSheet: n => { hojasCompartida[n] = new Hoja(n, [], 1000); hojasCompartida[n].idHoja = 777; return hojasCompartida[n]; },
    getName: () => 'Retornos Shipping Lot/Factory',
  };
  const props = Object.assign({ TOKEN_APP: 'CODIGO-PRUEBA', CARPETA_FOTOS: 'CARPETA-PRUEBA' }, opciones.props || {});
  const archivos = []; // archivos creados en Drive (carpeta simulada)
  const cache = {};
  const disparadores = [];
  let correo = opciones.correo || '';
  let bloqueos = 0, bloqueado = false;
  const ctx = {
    console: opciones.silencioso === false ? console : { log() {}, error: console.error, warn() {} },
    SpreadsheetApp: { openById: id => {
      if (id === 'COMPARTIDA-PRUEBA') return compartida;
      if (id === 'SIN-PERMISO') throw new Error('No tienes permiso para acceder al documento solicitado.');
      return libro;
    }, flush() {} },
    LockService: { getScriptLock: () => ({
      waitLock() { if (bloqueado) throw new Error('Bloqueo ya tomado (anidado)'); bloqueado = true; bloqueos++; },
      tryLock() { this.waitLock(); return true; },
      releaseLock() { bloqueado = false; },
    }) },
    CacheService: { getScriptCache: () => ({
      get: k => cache[k] ?? null,
      put: (k, v) => { if (String(v).length > 100000) throw new Error('Argumento demasiado grande: value'); cache[k] = String(v); },
      putAll: o => { for (const [k, v] of Object.entries(o)) { if (String(v).length > 100000) throw new Error('Argumento demasiado grande'); cache[k] = String(v); } },
      getAll: ks => Object.fromEntries(ks.filter(k => k in cache).map(k => [k, cache[k]])),
      remove: k => { delete cache[k]; },
    }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => props[k] ?? null,
      setProperty: (k, v) => { props[k] = String(v); },
      deleteProperty: k => { delete props[k]; },
      getProperties: () => Object.assign({}, props),
    }) },
    Utilities: {
      formatDate: (d, _tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate()))
        .replace('HH', pad(d.getHours())).replace('mm', pad(d.getMinutes())).replace('ss', pad(d.getSeconds())),
      getUuid: () => require('crypto').randomUUID(),
      base64Decode: b => Array.from(Buffer.from(b, 'base64')),
      newBlob: (bytes, tipo, nombre) => ({ bytes, tipo, nombre }),
    },
    // Drive simulado: una sola carpeta, CARPETA-PRUEBA. Otra ID falla como en Apps Script.
    DriveApp: {
      getFolderById: id => {
        if (id !== 'CARPETA-PRUEBA') throw new Error('No se encontró el elemento con el ID especificado.');
        return {
          getName: () => 'Retornos',
          createFile: blob => {
            const n = archivos.push(blob);
            return { getName: () => blob.nombre, getId: () => 'ARCHIVO-' + n, getUrl: () => 'https://drive.example/archivo/' + n, setTrashed: v => { blob.papelera = v; } };
          },
        };
      },
    },
    Session: { getActiveUser: () => ({ getEmail: () => correo }) },
    ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: t => ({ texto: t, setMimeType() { return this; } }) },
    HtmlService: {
      createHtmlOutput: h => ({ html: h, setTitle() { return this; } }),
      createTemplateFromFile: n => ({ evaluate: () => ({ archivo: n, setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } }) }),
      XFrameOptionsMode: { DEFAULT: 'DEFAULT' },
    },
    ScriptApp: {
      getProjectTriggers: () => disparadores.slice(),
      deleteTrigger: t => { const i = disparadores.indexOf(t); if (i >= 0) disparadores.splice(i, 1); },
      newTrigger: fn => {
        const nuevo = tipo => ({ create() { const t = { fn, tipo, getHandlerFunction: () => fn, getTriggerSourceId: () => 'X' }; disparadores.push(t); return t; } });
        return { forSpreadsheet: () => ({ onEdit: () => nuevo('onEdit') }), timeBased: () => ({ after: () => nuevo('tiempo') }) };
      },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const codigo = ARCHIVOS.map(f => path.join(RAIZ, 'apps-script', f)).filter(f => fs.existsSync(f))
    .map(f => fs.readFileSync(f, 'utf8')).join('\n;\n');
  vm.runInContext(codigo, ctx, { filename: 'apps-script' });
  return {
    ctx, hojas, props, libro, cache, disparadores, archivos, hojasCompartida,
    usarCorreo(c) { correo = c; },
    get bloqueos() { return bloqueos; },
    // Llama a la API como lo hace la pantalla publicada en GitHub Pages.
    api(fn, ...args) {
      const r = ctx.doPost({ postData: { contents: JSON.stringify({ k: props.TOKEN_APP, fn, args }) } });
      return JSON.parse(r.texto);
    },
    filas(nombre) { return hojas[nombre].getRange(1, 1, Math.max(1, hojas[nombre].getLastRow()), 23).getDisplayValues(); },
  };
}

// Código 2D de una etiqueta Estafeta (datos inventados): campos separados por "|"; la guía va primero.
const ESTAFETA_2D = GUIAS.estafeta + '|POR TIERRA|||a|F|1|99999|Ciudad|Sin Garantia|Remitente Prueba|Destino Prueba|Calle Falsa 123|Colonia|CIUDAD|NLE|5200000000|2.0|||||||20261208||||z|S|2|Nombre Prueba||';
module.exports = { crearEntorno, datosBase, GUIAS, FEDEX_2D, ESTAFETA_2D, RACKS, Hoja };
