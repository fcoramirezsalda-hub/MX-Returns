// Pruebas del servidor (apps-script/*.gs) sobre la hoja simulada. Correr con: npm test
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { crearEntorno, GUIAS } = require('./hoja-simulada');

const BOLSA = { operador: 'Operador Uno', destinatario: 'BringGo', tipo: 'Bolsa' };
const rack = r => ({ operador: 'Operador Uno', destinatario: 'BringGo', tipo: 'Rack', rack: r });
const filaDe = (e, id) => e.hojas.Registro.datos.findIndex(f => f && f[10] === id) + 1;
const celda = (e, id, col) => e.hojas.Registro.celda(filaDe(e, id), col);

test('identifica la paquetería por el formato de la guía', () => {
  const e = crearEntorno();
  const casos = { dhl: 'DHL', fedex: 'FedEx', paqueteexpress: 'PaqueteExpress', estafeta: 'Estafeta', jt: 'J&T' };
  for (const [clave, esperado] of Object.entries(casos)) {
    const r = e.ctx.appEscanear(GUIAS[clave], rack(''));
    assert.equal(r.tipo, 'registrado', clave);
    assert.equal(r.paqueteria, esperado, clave);
    assert.equal(r.estado, 'Confirmado', clave);
  }
  const amb = e.ctx.appEscanear(GUIAS.ambigua, rack(''));
  assert.notEqual(amb.estado, 'Confirmado', 'una guía de 10 dígitos no se confirma sola');
});

test('el código FedEx con otro prefijo es el mismo paquete (duplicado)', () => {
  const e = crearEntorno();
  const a = e.ctx.appEscanear(GUIAS.fedex, rack('Rack 1'));
  const b = e.ctx.appEscanear(GUIAS.fedex05, rack('Rack 1'));
  assert.equal(b.tipo, 'duplicado');
  assert.equal(b.original.id, a.id);
  assert.equal(e.ctx.llaveDuplicado(GUIAS.fedex05), '999900000001');
});

test('DHL con y sin la J inicial es el mismo paquete', () => {
  const e = crearEntorno();
  e.ctx.appEscanear(GUIAS.dhl, rack(''));
  assert.equal(e.ctx.appEscanear(GUIAS.dhl.slice(1), rack('')).tipo, 'duplicado');
});

test('modo Bolsa: el rack sale de la paquetería y reparte por bolsa con menos paquetes', () => {
  const e = crearEntorno();
  const a = e.ctx.appEscanear(GUIAS.fedex, BOLSA);
  assert.ok(['Rack 1', 'Rack 2', 'Rack 3'].includes(a.rack), a.rack);
  assert.match(a.bolsa, /^Bolsa \d+-01$/);
  const b = e.ctx.appEscanear('1099999999999999999900999900000002', BOLSA);
  assert.notEqual(b.rack, a.rack, 'el segundo FedEx va a otra bolsa con menos paquetes');
  const p = e.ctx.appEscanear(GUIAS.ambigua, BOLSA);
  assert.ok(['Rack 6', 'Rack 7'].includes(p.rack), 'guía por identificar va a Rack 6 o 7: ' + p.rack);
});

test('solo se guardan racks que existen en Catálogos', () => {
  const e = crearEntorno();
  const r = e.ctx.appEscanear(GUIAS.dhl, rack('R3'));
  assert.equal(r.rack, '');
  assert.equal(celda(e, r.id, 10) || '', '');
  const u = e.ctx.appActualizar(r.id, { rack: 'Rack 99', tipo: 'Rack' }, 'Operador Uno');
  assert.equal(u.ok, false);
  const c = e.ctx.appCerrarBolsa('', 'Operador Uno');
  assert.ok(c.error);
  assert.ok(!e.hojas.Bolsas.datos.some(f => f && f[0] === 'Bolsa 0-01'));
});

test('appActualizar: null es "sin cambio" y no truena sin datos', () => {
  const e = crearEntorno();
  const r = e.ctx.appEscanear(GUIAS.dhl, rack('Rack 4'));
  const u = e.ctx.appActualizar(r.id, { destinatario: 'BringGo', tipo: 'Rack', rack: null }, 'Operador Uno');
  assert.equal(u.ok, true);
  assert.equal(celda(e, r.id, 10), 'Rack 4');
  assert.equal(e.ctx.appActualizar(r.id, undefined, 'Operador Uno').ok, true);
});

test('confirmar paquetería contra el formato pide confirmación', () => {
  const e = crearEntorno();
  const r = e.ctx.appEscanear(GUIAS.dhl, rack(''));
  const u = e.ctx.appActualizar(r.id, { paqueteria: 'Estafeta' }, 'Operador Uno');
  assert.equal(u.conflicto, true);
  assert.deepEqual([...u.formato], ['DHL']);
  const f = e.ctx.appActualizar(r.id, { paqueteria: 'Estafeta', forzar: true }, 'Operador Uno');
  assert.equal(f.ok, true);
  assert.equal(celda(e, r.id, 3), 'Estafeta');
});

test('duplicados y bitácora guardan la guía como texto, en una sola fila', () => {
  const e = crearEntorno();
  e.ctx.appReportarDuplicado({ guia: '0999000123', lectura: '0999000123', clave: '0999000123', original: { id: 'R-000001', fila: 2 } }, 'llegó 2 veces', 'Operador Uno');
  const d = e.hojas.Duplicados.datos[e.hojas.Duplicados.getLastRow() - 1];
  assert.equal(d[1], '0999000123');
  assert.equal(d[6], 'llegó 2 veces');
  const b = e.hojas['Bitácora'].datos[e.hojas['Bitácora'].getLastRow() - 1];
  assert.equal(b[2], '0999000123');
});

test('los IDs no se reutilizan después de borrar el último registro', () => {
  const e = crearEntorno();
  e.ctx.appEscanear(GUIAS.dhl, rack(''));
  const b = e.ctx.appEscanear(GUIAS.jt, rack(''));
  e.hojas.Registro.datos.splice(filaDe(e, b.id) - 1, 1);
  const c = e.ctx.appEscanear(GUIAS.estafeta, rack(''));
  assert.notEqual(c.id, b.id);
});

test('nunca se escribe en las columnas de fórmula de Registro (D, G, I, P)', () => {
  // La hoja simulada lanza un error si alguien escribe ahí; este flujo toca casi todo el servidor.
  const e = crearEntorno();
  const r = e.ctx.appEscanear(GUIAS.fedex, BOLSA);
  e.ctx.appActualizar(r.id, { destinatario: 'BringGo', tipo: 'Rack', rack: 'Rack 2' }, 'Operador Uno');
  e.ctx.appActualizar(r.id, { paqueteria: 'FedEx' }, 'Operador Uno');
  e.ctx.appCerrarBolsa('Rack 2', 'Operador Uno');
  e.ctx.appSinRack(); e.ctx.appPendientes(); e.ctx.appResumen();
});

test('la escritura de cada escaneo va dentro de LockService', () => {
  const e = crearEntorno();
  const antes = e.bloqueos;
  e.ctx.appEscanear(GUIAS.dhl, rack(''));
  assert.equal(e.bloqueos, antes + 1);
});

test('API doPost: código, funciones permitidas y cuerpos inválidos', () => {
  const e = crearEntorno({ props: { TOKEN_APP: 'codigo-minusculas' } });
  const post = cuerpo => JSON.parse(e.ctx.doPost({ postData: { contents: cuerpo } }).texto);
  assert.equal(post('null').error, 'Solicitud inválida');
  assert.equal(post('[1]').error, 'Solicitud inválida');
  assert.equal(post(JSON.stringify({ k: 'malo', fn: 'appResumen', args: [] })).acceso, false);
  assert.equal(post(JSON.stringify({ k: 'CODIGO-MINUSCULAS', fn: 'appResumen', args: [] })).ok, true);
  assert.equal(post(JSON.stringify({ k: 'CODIGO-MINUSCULAS', fn: 'configurarAcceso', args: [] })).error, 'Función no permitida');
});

test('las funciones de mantenimiento solo corren desde el editor', () => {
  const e = crearEntorno();
  for (const f of ['configurarAcceso', 'actualizarRegistro', 'activarMejoras', 'instalarEscaneo', 'validarReglas'])
    assert.throws(() => e.ctx[f](), /solo se ejecuta desde el editor/, f);
  e.usarCorreo('responsable@ejemplo.com');
  assert.equal(e.ctx.configurarAcceso(), 'CODIGO-PRUEBA');
});

test('la tabla de racks lee todas las filas de Catálogos', () => {
  const e = crearEntorno();
  const cat = e.hojas['Catálogos'];
  cat.poner(13, 15, 'Rack 11'); cat.poner(13, 16, 'DHL');
  const m = e.ctx.mapaRacks(e.libro);
  assert.ok(m.porPaq.DHL.includes('Rack 11'));
  assert.ok(!JSON.stringify(m).includes('Otras ='));
});
