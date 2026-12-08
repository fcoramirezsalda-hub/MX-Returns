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

// ---- Bloque 2: entregas ----
const abrir = (e, paq = 'DHL', entrego = '') => e.ctx.appAbrirEntrega('Operador Uno', paq, entrego);
const enEntrega = (id, dest = 'BringGo', extra = {}) => Object.assign({ operador: 'Operador Uno', destinatario: dest, tipo: 'Rack', rack: '', entrega: id }, extra);
const plano = x => JSON.parse(JSON.stringify(x)); // objetos del contexto vm → objetos normales
const filaEnt = (e, id) => e.hojas.Entregas.datos.find(f => f && f[0] === id);

test('abrir entrega: crea la pestaña, IDs E-000001 sin repetir y queda en Bitácora', () => {
  const e = crearEntorno();
  const a = abrir(e, 'Cliente / RMA', '  =Cliente X ');
  assert.equal(a.ok, true);
  assert.equal(a.id, 'E-000001');
  assert.deepEqual(e.hojas.Entregas.datos[0].slice(0, 5), ['ID', 'Operador', 'Paquetería', 'Entregó', 'Estado']);
  const f = filaEnt(e, a.id);
  assert.equal(f[2], 'Cliente / RMA');
  assert.equal(f[3], '=Cliente X', 'el nombre pasa por textoSeguro (se guarda como texto)');
  assert.equal(f[4], 'Abierta');
  assert.equal(abrir(e).id, 'E-000002');
  assert.equal(abrir(e, 'Por identificar').ok, false);
  assert.equal(abrir(e, 'Inventada').ok, false);
  assert.ok(e.hojas['Bitácora'].datos.some(r => r && r[1] === a.id && r[5] === 'Abierta'));
  assert.deepEqual(plano(e.ctx.appEntregasAbiertas().map(x => x.id)), ['E-000001', 'E-000002']);
});

test('cada escaneo guarda su entrega en U y el conteo por destinatario lo da el servidor', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  const a = e.ctx.appEscanear(GUIAS.dhl, enEntrega(id, 'BringGo'));
  assert.equal(celda(e, a.id, 21), id);
  assert.equal(e.hojas.Registro.celda(1, 21), 'Entrega');
  assert.deepEqual(plano(a.conteo), { BringGo: 1, 'Shipping Factory': 0, 'Shipping Lot': 0, sinDestinatario: 0, total: 1 });
  e.ctx.appEscanear(GUIAS.jt, enEntrega(id, 'Shipping Lot'));
  const c = e.ctx.appEscanear(GUIAS.estafeta, enEntrega(id, 'Shipping Factory'));
  assert.deepEqual(plano(c.conteo), { BringGo: 1, 'Shipping Factory': 1, 'Shipping Lot': 1, sinDestinatario: 0, total: 3 });
  // Un duplicado no suma.
  const d = e.ctx.appEscanear(GUIAS.dhl, enEntrega(id));
  assert.equal(d.tipo, 'duplicado');
  assert.equal(d.conteo.total, 3);
  // Corregir el destinatario de un paquete cambia el conteo.
  const r = e.ctx.appActualizar(a.id, { destinatario: 'Shipping Lot' }, 'Operador Uno');
  assert.equal(r.conteo['Shipping Lot'], 2);
  assert.equal(r.conteo.BringGo, 0);
  assert.equal(e.ctx.appEntrega(id).conteo.total, 3);
  // Otra entrega cuenta aparte; sin entrega (pantalla anterior) no escribe U.
  const otra = abrir(e);
  assert.equal(e.ctx.appEscanear(GUIAS.paqueteexpress, enEntrega(otra.id)).conteo.total, 1);
  const vieja = e.ctx.appEscanear(GUIAS.fedex, rack(''));
  assert.equal(celda(e, vieja.id, 21) ?? '', '');
  assert.equal(vieja.conteo, undefined);
});

test('no se escanea en una entrega cerrada ni en una que no existe', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id));
  assert.equal(e.ctx.appCerrarEntrega(id, 1, 0, 'Operador Uno').ok, true);
  const filas = e.hojas.Registro.getLastRow();
  assert.equal(e.ctx.appEscanear(GUIAS.jt, enEntrega(id)).tipo, 'entregaCerrada');
  assert.equal(e.ctx.appEscanear(GUIAS.jt, enEntrega('E-999999')).tipo, 'entregaInvalida');
  assert.equal(e.hojas.Registro.getLastRow(), filas, 'no se creó ninguna fila');
});

test('cerrar: rechaza lecturas sin guardar y compara el total del chofer con lo escaneado', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id, 'BringGo'));
  e.ctx.appEscanear(GUIAS.jt, enEntrega(id, 'Shipping Lot'));
  assert.match(e.ctx.appCerrarEntrega(id, 2, 1, 'Operador Uno').error, /sin guardar/);
  assert.equal(e.ctx.appCerrarEntrega(id, 2, undefined, 'Operador Uno').ok, false, 'sin el dato de lecturas pendientes no cierra');
  assert.equal(e.ctx.appCerrarEntrega(id, -1, 0, 'Operador Uno').ok, false);
  // El chofer dijo 3 y se escanearon 2: avisa la diferencia y no cierra.
  const dif = e.ctx.appCerrarEntrega(id, 3, 0, 'Operador Uno');
  assert.equal(dif.ok, false);
  assert.equal(dif.diferencia, 1);
  assert.equal(dif.conteo.total, 2);
  assert.equal(filaEnt(e, id)[4], 'Abierta');
  // El operador confirma la diferencia: cierra y guarda los dos totales.
  const c = e.ctx.appCerrarEntrega(id, 3, 0, 'Operador Uno', true);
  assert.equal(c.ok, true);
  const f = filaEnt(e, id);
  assert.equal(f[4], 'Cerrada');
  assert.deepEqual(f.slice(7, 15), [1, 0, 1, 0, 2, 3, 1, 'Operador Uno']);
  assert.ok(e.hojas['Bitácora'].datos.some(r => r && r[1] === id && r[5] === 'Cerrada' && /diferencia 1/.test(r[7])));
  // Reintento del cierre: devuelve el mismo cierre.
  const otra = e.ctx.appCerrarEntrega(id, 3, 0, 'Operador Uno', true);
  assert.equal(otra.yaCerrada, true);
  assert.equal(otra.diferencia, 1);
});

test('cerrar sin total declarado: el sistema cuenta y cierra con su conteo', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id, 'BringGo'));
  e.ctx.appEscanear(GUIAS.jt, enEntrega(id, 'Shipping Lot'));
  assert.equal(e.ctx.appCerrarEntrega(id, null, 1, 'Operador Uno').ok, false, 'con lecturas sin guardar no cierra');
  const c = e.ctx.appCerrarEntrega(id, null, 0, 'Operador Uno');
  assert.equal(c.ok, true);
  assert.equal(c.conteo.total, 2);
  const f = filaEnt(e, id);
  assert.equal(f[4], 'Cerrada');
  assert.equal(f[11], 2);
  assert.equal(f[12] ?? '', '', 'sin declarado');
  assert.equal(f[13] ?? '', '', 'sin diferencia');
  assert.ok(e.hojas['Bitácora'].datos.some(r => r && r[1] === id && r[7] === 'Escaneados 2'));
  e.ctx.appReabrirEntrega(id, 'Operador Uno');
  assert.ok(e.hojas['Bitácora'].datos.some(r => r && r[1] === id && r[7] === 'Reabierta'));
});

test('cerrar con el total exacto no pide confirmación', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  e.ctx.appEscanear(GUIAS.dhl, enEntrega(id));
  const c = e.ctx.appCerrarEntrega(id, 1, 0, 'Operador Uno');
  assert.equal(c.ok, true);
  assert.equal(c.diferencia, 0);
});

test('reabrir permite escanear otra vez; corregir en una cerrada actualiza su conteo guardado', () => {
  const e = crearEntorno();
  const { id } = abrir(e);
  const a = e.ctx.appEscanear(GUIAS.dhl, enEntrega(id, 'BringGo'));
  e.ctx.appCerrarEntrega(id, 1, 0, 'Operador Uno');
  e.ctx.appActualizar(a.id, { destinatario: 'Shipping Factory' }, 'Operador Uno');
  assert.deepEqual(filaEnt(e, id).slice(7, 12), [0, 1, 0, 0, 1]);
  const r = e.ctx.appReabrirEntrega(id, 'Operador Uno', 'Faltó un paquete');
  assert.equal(r.estado, 'Abierta');
  assert.equal(filaEnt(e, id)[12] ?? '', '', 'se borra el total declarado anterior');
  assert.ok(e.hojas['Bitácora'].datos.some(x => x && x[1] === id && x[5] === 'Abierta' && /Faltó un paquete/.test(x[7])));
  assert.equal(e.ctx.appEscanear(GUIAS.jt, enEntrega(id)).tipo, 'registrado');
  assert.equal(e.ctx.appCerrarEntrega(id, 2, 0, 'Operador Uno').ok, true);
});

test('abrir, cerrar y reabrir van dentro de LockService', () => {
  const e = crearEntorno();
  const antes = e.bloqueos;
  const { id } = abrir(e);
  e.ctx.appCerrarEntrega(id, 0, 0, 'Operador Uno');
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
  // Otros textos con SF no son etiqueta.
  assert.notEqual(e.ctx.appEscanear('SF12345678', rack('')).tipo, 'etiqueta');
});

test('las funciones de entregas están permitidas en doPost', () => {
  const e = crearEntorno();
  const r = e.api('appAbrirEntrega', 'Operador Uno', 'DHL', '');
  assert.equal(r.ok, true);
  assert.equal(r.r.id, 'E-000001');
  assert.equal(e.api('appEntrega', 'E-000001').ok, true);
});
