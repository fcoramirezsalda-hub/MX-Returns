// Pruebas del servidor (apps-script/*.gs) sobre la hoja simulada. Correr con: npm test
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FEDEX_2D, ESTAFETA_2D, crearEntorno, GUIAS } = require('./hoja-simulada');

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

test('rid: un reintento con el mismo rid devuelve el mismo registro, sin fila nueva', () => {
  const e = crearEntorno();
  const ctx = Object.assign(rack(''), { rid: 'lectura-0001-abcd' });
  const a = e.ctx.appEscanear(GUIAS.dhl, ctx);
  const filas = e.hojas.Registro.getLastRow();
  const b = e.ctx.appEscanear(GUIAS.dhl, ctx);
  assert.equal(b.tipo, 'registrado');
  assert.equal(b.id, a.id);
  assert.equal(e.hojas.Registro.getLastRow(), filas);
  // Otra lectura de la misma guía (otro rid) sí es duplicado.
  assert.equal(e.ctx.appEscanear(GUIAS.dhl, Object.assign(rack(''), { rid: 'lectura-0002-abcd' })).tipo, 'duplicado');
  // Un rid con caracteres no permitidos se ignora (no se usa como clave).
  assert.equal(e.ctx.appEscanear(GUIAS.jt, Object.assign(rack(''), { rid: 'x' })).tipo, 'registrado');
});

test('textoSeguro: texto que la hoja tomaría como fórmula se guarda como texto', () => {
  const e = crearEntorno();
  for (const t of ['=SUMA(A1)', '+52 55', '-llegó dos veces', '@nota']) assert.equal(e.ctx.textoSeguro(t), "'" + t);
  assert.equal(e.ctx.textoSeguro('llegó dos veces'), 'llegó dos veces');
  assert.equal(e.ctx.textoSeguro(null), '');
  e.ctx.appReportarDuplicado({ guia: GUIAS.dhl, original: { id: 'R-000001' } }, '-se repite', 'Operador Uno');
  const d = e.hojas.Duplicados.datos[e.hojas.Duplicados.getLastRow() - 1];
  assert.equal(d[6], '-se repite', 'la nota queda como texto, no como fórmula');
});

test('el modelo grande se guarda en caché en partes y se recupera igual', () => {
  const e = crearEntorno();
  const c = e.ctx.CacheService.getScriptCache();
  const json = JSON.stringify({ x: 'a'.repeat(250000) });
  e.ctx.cacheGuardar(c, 'PRUEBA', json, 300);
  assert.match(e.cache.PRUEBA, /^PARTES:\d+$/);
  assert.equal(e.ctx.cacheLeer(c, 'PRUEBA'), json);
  delete e.cache.PRUEBA_1;
  assert.equal(e.ctx.cacheLeer(c, 'PRUEBA'), null, 'si falta una parte se recalcula');
});

test('confirmar paquetería programa un solo reentrenamiento en segundo plano', () => {
  const e = crearEntorno();
  const a = e.ctx.appEscanear(GUIAS.ambigua, rack(''));
  const b = e.ctx.appEscanear('9990004321', rack(''));
  e.ctx.appActualizar(a.id, { paqueteria: 'Estafeta' }, 'Operador Uno');
  e.ctx.appActualizar(b.id, { paqueteria: 'Estafeta' }, 'Operador Uno');
  const t = e.disparadores.filter(x => x.fn === 'reentrenoProgramado');
  assert.equal(t.length, 1);
  e.ctx.reentrenoProgramado();
  assert.equal(e.disparadores.filter(x => x.fn === 'reentrenoProgramado').length, 0);
  assert.ok(e.props.METRICAS_ML, 'guarda las métricas del modelo');
});

test('rid permanente: se guarda en la columna T y un reintento sin caché no crea otra fila', () => {
  const e = crearEntorno();
  const ctx = Object.assign(rack('Rack 4'), { rid: 'lectura-0003-abcd' });
  const a = e.ctx.appEscanear(GUIAS.dhl, ctx);
  assert.equal(celda(e, a.id, 20), 'lectura-0003-abcd');
  assert.equal(e.hojas.Registro.celda(1, 20), 'ID de lectura', 'encabezado de la columna T');
  // Se borra la caché (pasaron más de 6 h o Google la limpió).
  for (const k of Object.keys(e.cache)) delete e.cache[k];
  const filas = e.hojas.Registro.getLastRow();
  const b = e.ctx.appEscanear(GUIAS.dhl, ctx);
  assert.equal(b.tipo, 'registrado');
  assert.equal(b.id, a.id);
  assert.equal(b.paqueteria, a.paqueteria);
  assert.equal(b.rack, 'Rack 4');
  assert.equal(e.hojas.Registro.getLastRow(), filas);
  // Sin rid (pantalla anterior) no se escribe nada en T.
  const c = e.ctx.appEscanear(GUIAS.jt, rack(''));
  assert.equal(celda(e, c.id, 20) ?? '', '');
});

test('textoSeguro recorta espacios, quita caracteres de control y limita la longitud', () => {
  const e = crearEntorno();
  assert.equal(e.ctx.textoSeguro('  llegó\n dos\tveces  '), 'llegó  dos veces');
  assert.equal(e.ctx.textoSeguro('a\u0000b\u0007c'), 'abc');
  assert.equal(e.ctx.textoSeguro('  =1+1'), "'=1+1", 'tras recortar sigue protegido contra fórmulas');
  assert.equal(e.ctx.textoSeguro('x'.repeat(1000)).length, 250);
});

test('una lectura con la misma guía pegada dos veces se guarda como una sola guía', () => {
  const e = crearEntorno();
  const doble = GUIAS.jt + GUIAS.jt;
  const a = e.ctx.appEscanear(doble, rack(''));
  assert.equal(a.tipo, 'registrado');
  assert.equal(a.guia, GUIAS.jt);
  assert.equal(a.paqueteria, 'J&T');
  assert.equal(celda(e, a.id, 15), doble, 'la lectura original queda en O');
  assert.equal(e.ctx.appEscanear(GUIAS.jt, rack('')).tipo, 'duplicado');
  assert.equal(e.ctx.appEscanear(GUIAS.dhl + ']C1' + GUIAS.dhl, rack('')).guia, GUIAS.dhl);
  // Una guía normal con mitades distintas no cambia.
  assert.equal(e.ctx.unaSolaGuia('ABCDEFGH12345678'), 'ABCDEFGH12345678');
  assert.equal(e.ctx.unaSolaGuia('12341234'), '12341234', 'mitades cortas no se tocan');
});

// ---- Bloque 2: entregas (sin pestaña: Registro U/V + Propiedades del script + Bitácora) ----
const abrir = (e, paq = 'DHL', entrego = '') => e.ctx.appAbrirEntrega('Operador Uno', paq, entrego);
const enEntrega = (id, dest = 'BringGo', extra = {}) => Object.assign({ operador: 'Operador Uno', destinatario: dest, entrega: id }, extra);
const plano = x => JSON.parse(JSON.stringify(x)); // objetos del contexto vm → objetos normales
const ent = (e, id) => JSON.parse(e.props['ENTREGA_' + id]);
const bitacora = (e, id) => e.hojas['Bitácora'].datos.filter(r => r && r[1] === id);

test('abrir entrega: no crea pestañas, IDs E-000001 sin repetir y queda en Bitácora', () => {
  const e = crearEntorno();
  const pestañas = Object.keys(e.hojas).length;
  const a = abrir(e, 'Cliente / RMA', '  =Cliente X ');
  assert.equal(a.ok, true);
  assert.equal(a.id, 'E-000001');
  assert.equal(Object.keys(e.hojas).length, pestañas, 'no se agrega ninguna pestaña');
  assert.equal(ent(e, a.id).paqueteria, 'Cliente / RMA');
  assert.equal(ent(e, a.id).entrego, '=Cliente X', 'el nombre se guarda limpio');
  const x = e.ctx.appEscanear(GUIAS.dhl, enEntrega(a.id));
  assert.equal(celda(e, x.id, 22), 'Cliente / RMA · =Cliente X', 'en la hoja queda como texto');
  assert.equal(ent(e, a.id).estado, 'Abierta');
  assert.equal(abrir(e).id, 'E-000002');
  assert.equal(abrir(e, 'Por identificar').ok, false);
  assert.equal(abrir(e, 'Inventada').ok, false);
  assert.ok(bitacora(e, a.id).some(r => r[5] === 'Abierta'));
  assert.deepEqual(plano(e.ctx.appEntregasAbiertas().map(x => x.id)), ['E-000001', 'E-000002']);
});

test('cada escaneo guarda en Registro su entrega (U) y con qué llegó (V); el conteo lo da el servidor', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  const a = e.ctx.appEscanear(GUIAS.dhl, enEntrega(id, 'BringGo'));
  assert.equal(celda(e, a.id, 21), id);
  assert.equal(celda(e, a.id, 22), 'DHL');
  assert.equal(e.hojas.Registro.celda(1, 21), 'Entrega');
  assert.equal(e.hojas.Registro.celda(1, 22), 'Llegó con');
  assert.deepEqual(plano(a.conteo), { BringGo: 1, 'Shipping Factory': 0, 'Shipping Lot': 0, sinDestinatario: 0, total: 1 });
  e.ctx.appEscanear(GUIAS.jt, enEntrega(id, 'Shipping Lot'));
  const c = e.ctx.appEscanear(GUIAS.estafeta, enEntrega(id, 'Shipping Factory'));
  assert.deepEqual(plano(c.conteo), { BringGo: 1, 'Shipping Factory': 1, 'Shipping Lot': 1, sinDestinatario: 0, total: 3 });
  const d = e.ctx.appEscanear(GUIAS.dhl, enEntrega(id));
  assert.equal(d.tipo, 'duplicado');
  assert.equal(d.conteo.total, 3, 'un duplicado no suma');
  const r = e.ctx.appActualizar(a.id, { destinatario: 'Shipping Lot' }, 'Operador Uno');
  assert.equal(r.conteo['Shipping Lot'], 2);
  assert.equal(r.conteo.BringGo, 0);
  assert.equal(e.ctx.appEntrega(id).conteo.total, 3);
  const otra = abrir(e);
  assert.equal(e.ctx.appEscanear(GUIAS.paqueteexpress, enEntrega(otra.id)).conteo.total, 1);
  const vieja = e.ctx.appEscanear(GUIAS.fedex, rack(''));
  assert.equal(celda(e, vieja.id, 21) ?? '', '');
  assert.equal(vieja.conteo, undefined);
  const cli = abrir(e, 'Cliente / RMA', 'Persona Prueba');
  const x = e.ctx.appEscanear('AA999999999MX', enEntrega(cli.id));
  assert.equal(celda(e, x.id, 22), 'Cliente / RMA · Persona Prueba');
});

test('no se escanea en una entrega cerrada ni en una que no existe', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id));
  assert.equal(e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno').ok, true);
  const filas = e.hojas.Registro.getLastRow();
  assert.equal(e.ctx.appEscanear(GUIAS.jt, enEntrega(id)).tipo, 'entregaCerrada');
  assert.equal(e.ctx.appEscanear(GUIAS.jt, enEntrega('E-999999')).tipo, 'entregaInvalida');
  assert.equal(e.ctx.appEscanear(GUIAS.jt, enEntrega('ENTREGA_X')).tipo, 'entregaInvalida');
  assert.equal(e.hojas.Registro.getLastRow(), filas, 'no se creó ninguna fila');
});

test('cerrar: el sistema cuenta; rechaza lecturas sin guardar y deja el conteo en Bitácora', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id, 'BringGo'));
  e.ctx.appEscanear(GUIAS.jt, enEntrega(id, 'Shipping Lot'));
  assert.match(e.ctx.appCerrarEntrega(id, null, 1, 'Operador Uno').error, /sin guardar/);
  assert.equal(e.ctx.appCerrarEntrega(id, null, undefined, 'Operador Uno').ok, false, 'sin el dato de lecturas pendientes no cierra');
  const c = e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  assert.equal(c.ok, true);
  assert.equal(c.conteo.total, 2);
  assert.equal(ent(e, id).estado, 'Cerrada');
  assert.ok(bitacora(e, id).some(r => r[5] === 'Cerrada' && r[7] === 'Total 2 (BringGo 1, Shipping Factory 0, Shipping Lot 1)'));
  const otra = e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  assert.equal(otra.yaCerrada, true, 'un reintento devuelve el cierre ya hecho');
  assert.equal(otra.conteo.total, 2);
});

test('cerrar con un total declarado (opcional) que no coincide pide confirmar', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id));
  assert.equal(e.ctx.appCerrarEntrega(id, -1, 0, 'Operador Uno').ok, false);
  const dif = e.ctx.appCerrarEntrega(id, 3, 0, 'Operador Uno');
  assert.equal(dif.ok, false);
  assert.equal(dif.diferencia, 2);
  assert.equal(ent(e, id).estado, 'Abierta');
  assert.equal(e.ctx.appCerrarEntrega(id, 3, 0, 'Operador Uno', true).ok, true);
  assert.ok(bitacora(e, id).some(r => /declarado 3, diferencia 2 confirmada/.test(r[7])));
});

test('reabrir permite escanear otra vez y queda en Bitácora', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id, 'BringGo'));
  e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  const r = e.ctx.appReabrirEntrega(id, 'Operador Uno', 'Faltó un paquete');
  assert.equal(r.estado, 'Abierta');
  assert.ok(bitacora(e, id).some(x => x[5] === 'Abierta' && x[7] === 'Faltó un paquete'));
  assert.equal(e.ctx.appEscanear(GUIAS.jt, enEntrega(id)).tipo, 'registrado');
  assert.equal(e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno').conteo.total, 2);
});

test('las entregas cerradas viejas se borran de Propiedades al abrir otra', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  const vieja = ent(e, id);
  vieja.cierre = new Date(Date.now() - 60 * 864e5).toISOString();
  e.props['ENTREGA_' + id] = JSON.stringify(vieja);
  const abierta = abrir(e);
  abrir(e);
  assert.equal(e.props['ENTREGA_' + id], undefined);
  assert.ok(e.props['ENTREGA_' + abierta.id], 'las abiertas no se borran');
  assert.equal(abrir(e).id, 'E-000004', 'el ID no se reutiliza');
});

test('abrir, cerrar y reabrir van dentro de LockService', () => {
  const e = crearEntorno();
  const antes = e.bloqueos;
  const { id } = abrir(e);
  e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  e.ctx.appReabrirEntrega(id, 'Operador Uno');
  assert.equal(e.bloqueos - antes, 3);
});

test('rid con entrega: el reintento sin caché devuelve el mismo conteo', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  const ctx = enEntrega(id, 'Shipping Lot', { rid: 'lectura-0009-abcd' });
  const a = e.ctx.appEscanear(GUIAS.jt, ctx);
  for (const k of Object.keys(e.cache)) delete e.cache[k];
  const b = e.ctx.appEscanear(GUIAS.jt, ctx);
  assert.equal(b.id, a.id);
  assert.deepEqual(plano(b.conteo), plano(a.conteo));
});

test('H4: la etiqueta SF no se guarda como guía y avisa que es de Shipping Lot', () => {
  const e = crearEntorno();
  const filas = e.hojas.Registro.getLastRow();
  const r = e.ctx.appEscanear('sf1234567', rack(''));
  assert.equal(r.tipo, 'etiqueta');
  assert.equal(r.destinatario, 'Shipping Lot');
  assert.equal(r.etiqueta, 'SF1234567');
  assert.equal(e.hojas.Registro.getLastRow(), filas);
  assert.notEqual(e.ctx.appEscanear('SF12345678', rack('')).tipo, 'etiqueta');
});

test('las funciones de entregas están permitidas en doPost', () => {
  const e = crearEntorno();
  const r = e.api('appAbrirEntrega', 'Operador Uno', 'DHL', '');
  assert.equal(r.ok, true);
  assert.equal(r.r.id, 'E-000001');
  assert.equal(e.api('appEntrega', 'E-000001').ok, true);
});

// ---- Bloque 6: foto de los paquetes recibidos ----
const FOTO = Buffer.from('foto-de-prueba').toString('base64');

test('foto: se guarda en la carpeta de Drive con fecha, paquetería e ID, y queda en Bitácora', () => {
  const e = crearEntorno();
  const { id } = abrir(e, 'J&T');
  e.ctx.appEscanear(GUIAS.jt, enEntrega(id));
  e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  const r = e.ctx.appFotoEntrega(id, 'data:image/jpeg;base64,' + FOTO, 'image/jpeg', 'foto-0001-abcd', 'Operador Uno');
  assert.equal(r.ok, true);
  assert.match(r.nombre, /^\d{4}-\d{2}-\d{2} \d{2}-\d{2} J&T E-000001\.jpg$/);
  assert.equal(e.archivos.length, 1);
  assert.equal(e.archivos[0].tipo, 'image/jpeg');
  assert.equal(Buffer.from(e.archivos[0].bytes).toString(), 'foto-de-prueba');
  assert.ok(bitacora(e, id).some(x => x[3] === 'Foto' && x[5] === r.url && x[7] === r.nombre));
  assert.equal(e.ctx.appEntrega(id).fotos, 1);
  // Reintento con el mismo rid: no se sube otra vez.
  const otra = e.ctx.appFotoEntrega(id, FOTO, 'image/jpeg', 'foto-0001-abcd', 'Operador Uno');
  assert.equal(otra.reintento, true);
  assert.equal(otra.url, r.url);
  assert.equal(e.archivos.length, 1);
  // Con una foto basta: otra foto (otro rid) no se sube y se devuelve la primera.
  const segunda = e.ctx.appFotoEntrega(id, FOTO, 'image/jpeg', 'foto-0009-otra', 'Operador Dos');
  assert.equal(segunda.ok, true);
  assert.equal(segunda.url, r.url);
  assert.equal(e.archivos.length, 1);
  assert.equal(e.ctx.appEntrega(id).fotos, 1);
});

test('foto: si dos teléfonos suben a la vez, queda una sola y la otra va a la papelera', () => {
  const e = crearEntorno();
  const { id } = abrir(e, 'DHL');
  e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  // Simula que mientras se subía la segunda, la primera ya quedó guardada.
  const leer = e.ctx.leerEntregaProp;
  let primera;
  e.ctx.leerEntregaProp = x => {
    const ent = leer(x);
    if (!primera) { primera = true; e.ctx.leerEntregaProp = leer;
      e.ctx.appFotoEntrega(id, FOTO, 'image/jpeg', 'foto-0010-aaaa', 'Operador Uno'); e.ctx.leerEntregaProp = leer; }
    return ent;
  };
  const r = e.ctx.appFotoEntrega(id, FOTO, 'image/jpeg', 'foto-0011-bbbb', 'Operador Dos');
  e.ctx.leerEntregaProp = leer;
  assert.equal(r.ok, true);
  assert.equal(e.archivos.length, 2);
  assert.equal(e.archivos.filter(a => !a.papelera).length, 1);
  assert.equal(e.ctx.appEntrega(id).fotos, 1);
  assert.equal(bitacora(e, id).filter(x => x[3] === 'Foto').length, 1);
});

test('foto: rechaza datos que no son imagen, entregas que no existen y la falta de carpeta', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  assert.equal(e.ctx.appFotoEntrega(id, FOTO, 'text/html', 'foto-0002-abcd', 'Operador Uno').ok, false);
  assert.equal(e.ctx.appFotoEntrega(id, '<script>', 'image/jpeg', 'foto-0002-abcd', 'Operador Uno').ok, false);
  assert.equal(e.ctx.appFotoEntrega(id, '', 'image/jpeg', 'foto-0002-abcd', 'Operador Uno').ok, false);
  assert.equal(e.ctx.appFotoEntrega('E-999999', FOTO, 'image/jpeg', 'foto-0002-abcd', 'Operador Uno').ok, false);
  delete e.props.CARPETA_FOTOS;
  assert.match(e.ctx.appFotoEntrega(id, FOTO, 'image/jpeg', 'foto-0002-abcd', 'Operador Uno').error, /configurarFotos/);
  assert.equal(e.archivos.length, 0);
});

test('foto: "sin foto" queda en Bitácora una sola vez; configurarFotos solo desde el editor', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appSinFotoEntrega(id, 'Operador Uno', 'Cámara dañada');
  e.ctx.appSinFotoEntrega(id, 'Operador Uno', 'Cámara dañada');
  assert.equal(bitacora(e, id).filter(x => x[3] === 'Foto' && x[5] === 'Sin foto').length, 1);
  assert.equal(e.ctx.appEntrega(id).sinFoto, true);
  assert.throws(() => e.ctx.configurarFotos('OTRA'), /editor/);
  e.usarCorreo('editor@example.com');
  assert.equal(e.ctx.configurarFotos('CARPETA-PRUEBA'), 'Retornos');
  assert.throws(() => e.ctx.configurarFotos('NO-EXISTE'));
  assert.equal(e.props.CARPETA_FOTOS, 'CARPETA-PRUEBA', 'una carpeta que no existe no se guarda');
});

test('las funciones de la foto están permitidas en doPost', () => {
  const e = crearEntorno();
  const { r } = e.api('appAbrirEntrega', 'Operador Uno', 'DHL', '');
  assert.equal(e.api('appFotoEntrega', r.id, FOTO, 'image/jpeg', 'foto-0003-abcd', 'Operador Uno').r.ok, true);
  assert.equal(e.api('appSinFotoEntrega', r.id, 'Operador Uno', '').r.ok, true);
});

// ---- Arranque rápido: una sola llamada al abrir ----
test('appInicio: solo lo que usa la pantalla, con la entrega guardada y las abiertas en la misma llamada', () => {
  const e = crearEntorno();
  const { id } = abrir(e, 'DHL');
  const r = plano(e.ctx.appInicio(id, ''));
  assert.ok(r.operadores.length > 0);
  assert.deepEqual(r.destinatarios, ['BringGo', 'Shipping Factory', 'Shipping Lot']);
  assert.ok(r.paqueterias.includes('Cliente / RMA'));
  assert.equal(r.entregaId, id);
  assert.equal(r.entrega.estado, 'Abierta');
  assert.ok(r.abiertas.some(x => x.id === id));
  assert.equal(r.mapa, undefined, 'racks y bolsas ya no se leen al iniciar');
  assert.equal(r.resumen, undefined);
  // Sin argumentos (pantalla anterior) sigue funcionando.
  assert.ok(plano(e.ctx.appInicio()).operadores.length > 0);
});

// ---- Cambiar la paquetería de la entrega antes de cerrar ----
test('cambiar la paquetería de una entrega abierta actualiza V de sus paquetes, no C, y queda en Bitácora', () => {
  const e = crearEntorno();
  const a = abrir(e, 'DHL').id;
  e.ctx.appEscanear(GUIAS.jt, enEntrega(a));
  const b = abrir(e, 'FedEx').id;
  e.ctx.appEscanear(GUIAS.fedex, enEntrega(b));
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(a));
  const r = plano(e.ctx.appCambiarPaqueteria(a, 'Estafeta', 'ignorado', 'Operador Uno'));
  assert.equal(r.ok, true);
  assert.equal(r.paqueteria, 'Estafeta');
  assert.equal(r.entrego, '', 'el nombre solo aplica a Cliente');
  assert.equal(r.conteo.total, 2);
  const filas = e.filas('Registro').slice(1).filter(f => f[1]);
  filas.filter(f => f[20] === a).forEach(f => assert.equal(f[21], 'Estafeta'));
  assert.equal(filas.find(f => f[20] === b)[21], 'FedEx', 'otra entrega no cambia');
  assert.equal(filas.find(f => f[1] === GUIAS.jt)[2], 'J&T', 'la paquetería de la guía no cambia');
  assert.ok(bitacora(e, a).some(x => x[3] === 'Paquetería de la entrega' && x[4] === 'DHL' && x[5] === 'Estafeta'));
  // Los paquetes siguientes ya llegan con la nueva.
  e.ctx.appEscanear(GUIAS.estafeta, enEntrega(a));
  e.filas('Registro').slice(1).filter(f => f[1] && f[20] === a).forEach(f => assert.equal(f[21], 'Estafeta'));
});

test('cambiar a Cliente guarda el nombre; una entrega cerrada o una paquetería inválida no se cambian', () => {
  const e = crearEntorno();
  const { id } = abrir(e, 'DHL');
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id));
  const r = e.ctx.appCambiarPaqueteria(id, 'Cliente / RMA', '=Juan', 'Operador Uno');
  assert.equal(r.ok, true);
  assert.equal(r.entrego, '=Juan');
  assert.equal(e.filas('Registro').slice(1).find(f => f[1] === GUIAS.dhl)[21], 'Cliente / RMA · =Juan');
  assert.equal(e.ctx.appCambiarPaqueteria(id, 'Inventada', '', 'Operador Uno').ok, false);
  e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  assert.equal(e.ctx.appCambiarPaqueteria(id, 'DHL', '', 'Operador Uno').ok, false);
  assert.notEqual(e.api('appCambiarPaqueteria', id, 'DHL', '', 'Operador Uno').error, 'Función no permitida');
});

// ---- Bloque 8: la entrega completa se sube al terminar ----
const lote = (extra = {}) => Object.assign({
  rid: 'lote-0001-abcd', operador: 'Operador Uno', paqueteria: 'DHL', entrego: '', inicio: new Date().toISOString(),
  lecturas: [
    { rid: 'lec-0001-aaaa', raw: GUIAS.dhl, destinatario: 'BringGo' },
    { rid: 'lec-0002-aaaa', raw: GUIAS.jt, destinatario: 'Shipping Factory' },
    { rid: 'lec-0003-aaaa', raw: GUIAS.ambigua, destinatario: 'Shipping Lot' },
  ],
  foto: { base64: FOTO, tipo: 'image/jpeg' }, sinFoto: null, reportes: [],
}, extra);

test('subir entrega: escribe todas las filas, la foto y cierra, con el conteo del servidor', () => {
  const e = crearEntorno();
  const r = plano(e.ctx.appSubirEntrega(lote()));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.id, 'E-000001');
  assert.equal(r.estado, 'Cerrada');
  assert.deepEqual([r.conteo.total, r.conteo.BringGo, r.conteo['Shipping Factory'], r.conteo['Shipping Lot']], [3, 1, 1, 1]);
  assert.equal(r.paquetes.length, 3);
  assert.ok(r.paquetes.every(x => x.tipo === 'registrado' && /^R-\d{6}$/.test(x.id)));
  assert.equal(new Set(r.paquetes.map(x => x.id)).size, 3);
  assert.match(r.foto.nombre, /DHL E-000001\.jpg$/);
  assert.equal(e.archivos.length, 1);
  const filas = e.filas('Registro').slice(1).filter(f => f[1]);
  assert.equal(filas.length, 3);
  const f = filas.find(x => x[1] === GUIAS.dhl);
  assert.equal(f[2], 'DHL'); assert.equal(f[4], 'Operador Uno'); assert.equal(f[11], 'BringGo');
  assert.equal(f[18], 'PDA'); assert.equal(f[19], 'lec-0001-aaaa'); assert.equal(f[20], 'E-000001'); assert.equal(f[21], 'DHL');
  assert.equal(filas.find(x => x[1] === GUIAS.ambigua)[17], 'Pendiente');
  assert.equal(ent(e, 'E-000001').estado, 'Cerrada');
  const b = bitacora(e, 'E-000001');
  assert.ok(b.some(x => x[3] === 'Entrega' && x[5] === 'Cerrada' && /Total 3/.test(x[7])));
  assert.ok(b.some(x => x[3] === 'Foto' && x[5] === r.foto.url));
});

test('subir entrega: un reintento con el mismo rid no crea otra entrega, filas ni foto', () => {
  const e = crearEntorno();
  const a = plano(e.ctx.appSubirEntrega(lote()));
  const b = plano(e.ctx.appSubirEntrega(lote()));
  assert.equal(b.ok, true);
  assert.equal(b.reintento, true);
  assert.equal(b.id, a.id);
  assert.equal(b.conteo.total, 3);
  assert.deepEqual(b.paquetes.map(x => x.id).sort(), a.paquetes.map(x => x.id).sort());
  assert.equal(e.filas('Registro').slice(1).filter(f => f[1]).length, 3);
  assert.equal(e.archivos.length, 1);
  assert.equal(e.props.ULTIMA_ENTREGA, '1');
});

test('subir entrega: duplicados contra Registro y dentro de la misma entrega no se escriben y quedan en Duplicados', () => {
  const e = crearEntorno();
  e.ctx.appSubirEntrega(lote());
  const r = plano(e.ctx.appSubirEntrega(lote({
    rid: 'lote-0002-abcd', paqueteria: 'FedEx',
    lecturas: [
      { rid: 'lec-0010-bbbb', raw: GUIAS.dhl.slice(1), destinatario: 'BringGo' }, // misma DHL sin la J
      { rid: 'lec-0011-bbbb', raw: GUIAS.fedex, destinatario: 'BringGo' },
      { rid: 'lec-0012-bbbb', raw: GUIAS.fedex05, destinatario: 'BringGo' }, // mismo rastreo FedEx
    ],
    reportes: [{ raw: GUIAS.fedex05, nota: 'llegó 2 veces' }],
  })));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.conteo.total, 1);
  assert.deepEqual(r.paquetes.map(x => x.tipo), ['duplicado', 'registrado', 'duplicado']);
  assert.equal(r.paquetes[0].original.entrega, 'E-000001');
  assert.equal(e.filas('Registro').slice(1).filter(f => f[1]).length, 4);
  const dups = e.filas('Duplicados').slice(1).filter(f => f[1]);
  assert.equal(dups.length, 2);
  assert.ok(dups.some(f => f[6] === 'llegó 2 veces'));
  assert.ok(dups.some(f => /Detectado al subir E-000002/.test(f[6])));
});

test('subir entrega: etiquetas SF y lecturas vacías no se guardan; sin foto queda anotado', () => {
  const e = crearEntorno();
  const r = plano(e.ctx.appSubirEntrega(lote({
    paqueteria: 'Cliente / RMA', entrego: '=Ana',
    lecturas: [{ rid: 'lec-0020-cccc', raw: 'SF1234567', destinatario: 'Shipping Lot' }, { raw: '   ' }, { rid: 'lec-0021-cccc', raw: GUIAS.estafeta, destinatario: 'Shipping Lot' }],
    foto: null, sinFoto: 'cámara dañada',
  })));
  assert.equal(r.ok, true, r.error);
  assert.equal(r.conteo.total, 1);
  assert.equal(r.sinFoto, true);
  assert.equal(e.archivos.length, 0);
  assert.equal(e.filas('Registro').slice(1).find(f => f[1])[21], 'Cliente / RMA · =Ana');
  assert.ok(bitacora(e, r.id).some(x => x[3] === 'Foto' && x[5] === 'Sin foto' && x[7] === 'cámara dañada'));
});

test('subir entrega: rechaza sin foto ni motivo, paquetería inválida, sin rid y es función permitida', () => {
  const e = crearEntorno();
  assert.match(e.ctx.appSubirEntrega(lote({ foto: null })).error, /foto/);
  assert.equal(e.ctx.appSubirEntrega(lote({ paqueteria: 'Inventada' })).ok, false);
  assert.equal(e.ctx.appSubirEntrega(lote({ rid: '' })).ok, false);
  assert.equal(e.ctx.appSubirEntrega(lote({ foto: { base64: '<script>', tipo: 'image/jpeg' } })).ok, false);
  assert.equal(e.filas('Registro').slice(1).filter(f => f[1]).length, 0);
  assert.notEqual(e.api('appSubirEntrega', lote({ rid: 'lote-0099-zzzz' })).error, 'Función no permitida');
});

test('subir entrega: nunca escribe en las columnas de fórmulas (D, G, I, P) y appInicio manda las claves', () => {
  const e = crearEntorno();
  e.ctx.appSubirEntrega(lote());
  const h = e.hojas.Registro;
  for (let fila = 2; fila <= 4; fila++) for (const c of [4, 7, 9, 16]) assert.equal(h.texto[`${fila},${c}`] || '', '', `fila ${fila} col ${c}`);
  const claves = plano(e.ctx.appInicio('', '')).claves;
  assert.ok(claves.includes(GUIAS.dhl.slice(1)), 'DHL sin la J');
  assert.equal(claves.length, 3);
});

test('código 2D de la etiqueta FedEx: se guarda la guía de 34 cifras y se identifica como FedEx', () => {
  const e = crearEntorno();
  const r = plano(e.ctx.appSubirEntrega(lote({ lecturas: [
    { rid: 'lec-2d01-aaaa', raw: FEDEX_2D + FEDEX_2D, destinatario: 'Shipping Factory' }, // a veces llega dos veces pegado
    { rid: 'lec-2d02-aaaa', raw: GUIAS.fedex05, destinatario: 'BringGo' },               // mismo rastreo: duplicado
  ] })));
  assert.equal(r.ok, true, r.error);
  const filas = e.filas('Registro').slice(1).filter(f => f[1]);
  assert.equal(filas.length, 1);
  assert.equal(filas[0][1], GUIAS.fedex);
  assert.equal(filas[0][2], 'FedEx');
  assert.equal(filas[0][17], 'Confirmado');
  assert.equal(e.ctx.guiaDe2D('[)>' + '\x1e' + '01' + '\x1d' + 'X' + '\x1d' + 'Y' + '\x1d' + '1Z999AA10123456784' + '\x1d'), '1Z999AA10123456784');
  assert.equal(e.ctx.guiaDe2D(GUIAS.dhl), GUIAS.dhl);
});

test('código 2D de la etiqueta Estafeta (campos con "|"): se guarda la guía de 22 caracteres', () => {
  const e = crearEntorno();
  const r = plano(e.ctx.appSubirEntrega(lote({ paqueteria: 'Estafeta', lecturas: [
    { rid: 'lec-es01-aaaa', raw: ESTAFETA_2D, destinatario: 'BringGo' },
    { rid: 'lec-es02-aaaa', raw: GUIAS.estafeta, destinatario: 'BringGo' }, // la misma guía con el código de barras: duplicado
  ] })));
  assert.equal(r.ok, true, r.error);
  const filas = e.filas('Registro').slice(1).filter(f => f[1]);
  assert.equal(filas.length, 1);
  assert.equal(filas[0][1], GUIAS.estafeta);
  assert.equal(filas[0][2], 'Estafeta');
  assert.equal(filas[0][14], ESTAFETA_2D, 'la lectura completa queda en la columna O');
  assert.equal(e.ctx.guiaDe2D('ABC|DEF'), 'ABC|DEF', 'un primer campo que no es guía de Estafeta se deja igual');
});

test('subir entrega: cada fila queda con fecha y, si todo sale bien, no se anota reescritura de fecha', () => {
  const e = crearEntorno();
  plano(e.ctx.appSubirEntrega(lote()));
  const filas = e.filas('Registro').slice(1).filter(f => f[1]);
  assert.ok(filas.every(f => f[0] instanceof Date || !isNaN(new Date(f[0]))));
  assert.ok(!bitacora(e, 'E-000001').some(x => x[3] === 'Fecha'));
});
