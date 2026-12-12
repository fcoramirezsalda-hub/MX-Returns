// Pruebas del servidor (apps-script/*.gs) sobre la hoja simulada. Correr con: npm test
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const { FEDEX_2D, ESTAFETA_2D, crearEntorno, GUIAS } = require('./hoja-simulada');

const plano = x => JSON.parse(JSON.stringify(x)); // objetos del contexto vm → objetos normales
const ent = (e, id) => JSON.parse(e.props['ENTREGA_' + id]);
const bitacora = (e, id) => e.hojas['Bitácora'].datos.filter(r => r && r[1] === id);
const filaDe = (e, id) => e.hojas.Registro.datos.findIndex(f => f && f[10] === id) + 1;
const celda = (e, id, col) => e.hojas.Registro.celda(filaDe(e, id), col);
const FOTO = Buffer.from('foto-de-prueba').toString('base64');
// Sube una entrega con estas lecturas (cada una con su rid) y devuelve la respuesta del servidor.
let nLote = 0;
function subir(e, lecturas, extra = {}) {
  nLote++;
  const lecs = lecturas.map((l, i) => typeof l === 'string' ? { rid: `lec-${nLote}-${i}-xxxx`, raw: l, destinatario: 'BringGo' } : l);
  return plano(e.ctx.appSubirEntrega(Object.assign({ rid: `lote-${nLote}-xxxx`, operador: 'Operador Uno', paqueteria: 'DHL', entrego: '',
    inicio: new Date().toISOString(), lecturas: lecs, foto: null, sinFoto: 'prueba', reportes: [] }, extra)));
}
const registrar = (e, raw) => subir(e, [raw]).paquetes[0];

test('identifica la paquetería por el formato de la guía', () => {
  const e = crearEntorno();
  const casos = { dhl: 'DHL', fedex: 'FedEx', paqueteexpress: 'PaqueteExpress', estafeta: 'Estafeta', jt: 'J&T' };
  for (const [clave, esperado] of Object.entries(casos)) {
    const r = registrar(e, GUIAS[clave]);
    assert.equal(r.tipo, 'registrado', clave);
    assert.equal(r.paqueteria, esperado, clave);
    assert.equal(r.estado, 'Confirmado', clave);
  }
  assert.notEqual(registrar(e, GUIAS.ambigua).estado, 'Confirmado', 'una guía de 10 dígitos no se confirma sola');
});

test('el código FedEx con otro prefijo y DHL sin la J son el mismo paquete (duplicado)', () => {
  const e = crearEntorno();
  const a = registrar(e, GUIAS.fedex);
  const b = registrar(e, GUIAS.fedex05);
  assert.equal(b.tipo, 'duplicado');
  assert.equal(b.original.id, a.id);
  assert.equal(e.ctx.llaveDuplicado(GUIAS.fedex05), '999900000001');
  registrar(e, GUIAS.dhl);
  assert.equal(registrar(e, GUIAS.dhl.slice(1)).tipo, 'duplicado');
});

test('PaqueteExpress de una pieza: la guía de 14 y la misma con 001001 son el mismo paquete; varias piezas no', () => {
  const e = crearEntorno();
  const a = registrar(e, 'AAA01ZZ0000001');
  const b = registrar(e, 'AAA01ZZ0000001001001');
  assert.equal(b.tipo, 'duplicado');
  assert.equal(b.original.id, a.id);
  const c = registrar(e, 'BBB02ZZ0000002001001');
  assert.equal(registrar(e, 'BBB02ZZ0000002').tipo, 'duplicado', 'también al revés');
  assert.ok(c.id);
  // Envío de 2 piezas: cada pieza es un paquete.
  const p1 = registrar(e, 'CCC03ZZ0000003002001');
  const p2 = registrar(e, 'CCC03ZZ0000003002002');
  assert.notEqual(p2.tipo, 'duplicado');
  assert.notEqual(p1.id, p2.id);
});

test('QR con JSON ({"ID":…}): se toma la guía del campo ID y se reconoce el duplicado', () => {
  const e = crearEntorno();
  const a = registrar(e, '99990000111');
  const b = registrar(e, '{"ID":"99990000111","T":"LM"}');
  assert.equal(b.tipo, 'duplicado');
  assert.equal(b.original.id, a.id);
  assert.equal(e.ctx.normalizar('{"id":"99990000222","t":"lm"}'), '99990000222');
  assert.equal(e.ctx.normalizar('{"otro":"x"}'), '{"OTRO":"X"}', 'sin ID se deja igual');
});

test('appActualizar: null es "sin cambio", cambia el destinatario y no truena sin datos', () => {
  const e = crearEntorno();
  const r = registrar(e, GUIAS.dhl);
  const u = plano(e.ctx.appActualizar(r.id, { destinatario: 'Shipping Lot', paqueteria: null }, 'Operador Uno'));
  assert.equal(u.ok, true);
  assert.equal(celda(e, r.id, 12), 'Shipping Lot');
  assert.equal(u.conteo['Shipping Lot'], 1, 'devuelve el conteo nuevo de la entrega');
  assert.equal(celda(e, r.id, 3), 'DHL');
  assert.ok(bitacora(e, r.id).some(x => x[3] === 'Destinatario' && x[5] === 'Shipping Lot'));
  assert.equal(e.ctx.appActualizar(r.id, undefined, 'Operador Uno').ok, true);
  assert.equal(e.ctx.appActualizar(r.id, { destinatario: 'Inventado' }, 'Operador Uno').ok, false);
  assert.equal(e.ctx.appActualizar('R-999999', {}, 'Operador Uno').ok, false);
});

test('confirmar paquetería contra el formato pide confirmación', () => {
  const e = crearEntorno();
  const r = registrar(e, GUIAS.dhl);
  const u = e.ctx.appActualizar(r.id, { paqueteria: 'Estafeta' }, 'Operador Uno');
  assert.equal(u.conflicto, true);
  assert.deepEqual([...u.formato], ['DHL']);
  const f = e.ctx.appActualizar(r.id, { paqueteria: 'Estafeta', forzar: true }, 'Operador Uno');
  assert.equal(f.ok, true);
  assert.equal(celda(e, r.id, 3), 'Estafeta');
});

test('duplicados y bitácora guardan la guía como texto (con ceros a la izquierda) y la nota sin volverse fórmula', () => {
  const e = crearEntorno();
  const a = registrar(e, '0999000123');
  subir(e, ['0999000123'], { reportes: [{ raw: '0999000123', nota: '-se repite' }] });
  const d = e.hojas.Duplicados.datos[e.hojas.Duplicados.getLastRow() - 1];
  assert.equal(d[1], '0999000123');
  assert.equal(d[3], a.id);
  assert.equal(d[6], '-se repite', 'la nota queda como texto, no como fórmula');
  e.ctx.appActualizar(a.id, { paqueteria: 'Estafeta' }, 'Operador Uno');
  assert.equal(bitacora(e, a.id).find(x => x[3] === 'Paquetería')[2], '0999000123');
});

test('los IDs no se reutilizan después de borrar el último registro', () => {
  const e = crearEntorno();
  registrar(e, GUIAS.dhl);
  const b = registrar(e, GUIAS.jt);
  e.hojas.Registro.datos.splice(filaDe(e, b.id) - 1, 1);
  assert.notEqual(registrar(e, GUIAS.estafeta).id, b.id);
});

test('nunca se escribe en las columnas de fórmula de Registro (D, G, I, P)', () => {
  // La hoja simulada lanza un error si alguien escribe ahí; este flujo toca casi todo el servidor.
  const e = crearEntorno();
  const r = registrar(e, GUIAS.fedex);
  e.ctx.appActualizar(r.id, { destinatario: 'Shipping Factory' }, 'Operador Uno');
  e.ctx.appActualizar(r.id, { paqueteria: 'FedEx' }, 'Operador Uno');
  e.ctx.appPendientes(); e.ctx.appInicio();
});

test('appActualizar escribe dentro de LockService', () => {
  const e = crearEntorno();
  const r = registrar(e, GUIAS.dhl);
  const antes = e.bloqueos;
  e.ctx.appActualizar(r.id, { destinatario: 'Shipping Lot' }, 'Operador Uno');
  assert.equal(e.bloqueos, antes + 1);
});

test('API doPost: código, solo las funciones de la pantalla y de los pallets, y cuerpos inválidos', () => {
  const e = crearEntorno({ props: { TOKEN_APP: 'codigo-minusculas' } });
  const post = (fn, k = 'CODIGO-MINUSCULAS') => JSON.parse(e.ctx.doPost({ postData: { contents: JSON.stringify({ k, fn, args: [] }) } }).texto);
  assert.equal(JSON.parse(e.ctx.doPost({ postData: { contents: 'null' } }).texto).error, 'Solicitud inválida');
  assert.equal(JSON.parse(e.ctx.doPost({ postData: { contents: '[1]' } }).texto).error, 'Solicitud inválida');
  assert.equal(post('appInicio', 'malo').acceso, false);
  assert.equal(post('appInicio').ok, true);
  assert.equal(post('appPendientes').ok, true);
  assert.equal(post('appPallets').ok, true);
  for (const fn of ['configurarAcceso', 'depurarDatosViejos', 'appEscanear', 'appAbrirEntrega', 'appReabrirEntrega', 'appCerrarEntrega',
    'appFotoEntrega', 'appCambiarPaqueteria', 'appCerrarBolsa', 'appResumen', 'configurarPallets', 'abrirPallet', 'copiarACompartida'])
    assert.equal(post(fn).error, 'Función no permitida', fn);
});

test('las funciones de mantenimiento solo corren desde el editor', () => {
  const e = crearEntorno();
  for (const f of ['configurarAcceso', 'validarReglas', 'depurarDatosViejos', 'configurarFotos', 'configurarPallets'])
    assert.throws(() => e.ctx[f](), /solo se ejecuta desde el editor/, f);
  e.usarCorreo('responsable@ejemplo.com');
  assert.equal(e.ctx.configurarAcceso(), 'CODIGO-PRUEBA');
  assert.equal(e.ctx.configurarFotos('CARPETA-PRUEBA'), 'Retornos');
  assert.throws(() => e.ctx.configurarFotos('NO-EXISTE'));
  assert.equal(e.props.CARPETA_FOTOS, 'CARPETA-PRUEBA', 'una carpeta que no existe no se guarda');
});

test('rid: una lectura que llega otra vez en otra subida devuelve el mismo registro, sin fila nueva', () => {
  const e = crearEntorno();
  const lec = { rid: 'lectura-0001-abcd', raw: GUIAS.dhl, destinatario: 'BringGo' };
  const a = subir(e, [lec]).paquetes[0];
  const b = subir(e, [lec]).paquetes[0];
  assert.equal(b.tipo, 'registrado');
  assert.equal(b.id, a.id);
  assert.equal(b.reintento, true);
  assert.equal(celda(e, a.id, 20), 'lectura-0001-abcd');
  assert.equal(e.filas('Registro').slice(1).filter(f => f[1]).length, 1);
  assert.equal(subir(e, [{ rid: 'lectura-0002-abcd', raw: GUIAS.dhl, destinatario: 'BringGo' }]).paquetes[0].tipo, 'duplicado');
  assert.equal(subir(e, [{ rid: 'x', raw: GUIAS.jt }]).paquetes[0].tipo, 'registrado', 'un rid no válido se ignora');
});

test('textoSeguro: protege contra fórmulas, recorta, quita caracteres de control y limita la longitud', () => {
  const e = crearEntorno();
  for (const t of ['=SUMA(A1)', '+52 55', '-llegó dos veces', '@nota']) assert.equal(e.ctx.textoSeguro(t), "'" + t);
  assert.equal(e.ctx.textoSeguro('llegó dos veces'), 'llegó dos veces');
  assert.equal(e.ctx.textoSeguro(null), '');
  assert.equal(e.ctx.textoSeguro('  llegó\n dos\tveces  '), 'llegó  dos veces');
  assert.equal(e.ctx.textoSeguro('a\u0000b\u0007c'), 'abc');
  assert.equal(e.ctx.textoSeguro('  =1+1'), "'=1+1", 'tras recortar sigue protegido contra fórmulas');
  assert.equal(e.ctx.textoSeguro('x'.repeat(1000)).length, 250);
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
  const [a, b] = subir(e, [GUIAS.ambigua, '9990004321']).paquetes;
  e.ctx.appActualizar(a.id, { paqueteria: 'Estafeta' }, 'Operador Uno');
  e.ctx.appActualizar(b.id, { paqueteria: 'Estafeta' }, 'Operador Uno');
  assert.equal(e.disparadores.filter(x => x.fn === 'reentrenoProgramado').length, 1);
  e.ctx.reentrenoProgramado();
  assert.equal(e.disparadores.filter(x => x.fn === 'reentrenoProgramado').length, 0);
  assert.ok(e.props.METRICAS_ML, 'guarda las métricas del modelo');
});

test('el modelo ML con vecinos precalculados predice igual que recorriendo todos los ejemplos', () => {
  const e = crearEntorno();
  const ej = [];
  for (let i = 0; i < 40; i++) ej.push(['999' + String(1000000 + i), i % 7 ? 'Estafeta' : 'Afimex'], ['JMX' + String(500000 + i), 'J&T'], ['AB' + String(100000000 + i) + 'MX', 'Correos de Mexico']);
  const m = e.ctx.entrenarML(ej);
  // El cálculo anterior: filtra todos los ejemplos cada vez.
  const viejo = g => {
    const f = e.ctx.rasgosML(g), r = e.ctx.predecirML(g, Object.assign({}, m, { vecinos: undefined }));
    const cercanos = ej.filter(([x]) => x.length === g.length && x.slice(0, 3) === g.slice(0, 3) && e.ctx.rasgosML(x)[1] === f[1]);
    const soporte = cercanos.filter(x => x[1] === r.carrier).length, conflicto = cercanos.some(x => x[1] !== r.carrier);
    return { carrier: r.carrier, soporte, aceptar: r.puntaje >= 0.98 && soporte >= 3 && !conflicto };
  };
  for (const g of ['9992000001', 'JMX600001', 'AB200000001MX', '9991000003', 'ZZZ1']) {
    const n = plano(e.ctx.predecirML(g, m)), v = viejo(g);
    assert.deepEqual([n.carrier, n.soporte, n.aceptar], [v.carrier, v.soporte, v.aceptar], g);
  }
});

test('una lectura con la misma guía pegada dos veces se guarda como una sola guía', () => {
  const e = crearEntorno();
  const doble = GUIAS.jt + GUIAS.jt;
  const a = registrar(e, doble);
  assert.equal(a.tipo, 'registrado');
  assert.equal(a.guia, GUIAS.jt);
  assert.equal(a.paqueteria, 'J&T');
  assert.equal(celda(e, a.id, 15), doble, 'la lectura original queda en O');
  assert.equal(registrar(e, GUIAS.jt).tipo, 'duplicado');
  assert.equal(registrar(e, GUIAS.dhl + ']C1' + GUIAS.dhl).guia, GUIAS.dhl);
  assert.equal(e.ctx.unaSolaGuia('ABCDEFGH12345678'), 'ABCDEFGH12345678');
  assert.equal(e.ctx.unaSolaGuia('12341234'), '12341234', 'mitades cortas no se tocan');
});

test('un duplicado dentro de la misma subida muestra la fecha del original como dd/MM/yyyy', () => {
  const e = crearEntorno();
  const r = subir(e, [GUIAS.estafeta, ESTAFETA_2D]);
  assert.equal(r.paquetes[1].tipo, 'duplicado');
  assert.match(r.paquetes[1].original.fecha, /^\d{2}\/\d{2}\/\d{4}$/);
});

// ---- Propiedades del script: entregas y claves de subida ----
test('las entregas viejas (cualquier estado) y sus claves SUBIDA_ se borran de Propiedades', () => {
  const e = crearEntorno();
  const a = subir(e, [GUIAS.dhl]);
  const vieja = ent(e, a.id);
  vieja.cierre = new Date(Date.now() - 60 * 864e5).toISOString();
  e.props['ENTREGA_' + a.id] = JSON.stringify(vieja);
  e.props['ENTREGA_E-000090'] = JSON.stringify({ id: 'E-000090', estado: 'Subiendo', apertura: new Date(Date.now() - 50 * 864e5).toISOString() });
  e.props['SUBIDA_huerfana-0001'] = 'E-000077'; // apunta a una entrega que ya no existe
  const b = subir(e, [GUIAS.jt]);
  assert.equal(e.props['ENTREGA_' + a.id], undefined);
  assert.equal(e.props['SUBIDA_' + vieja.rid], undefined, 'la clave de su subida también se borra');
  assert.equal(e.props['ENTREGA_E-000090'], undefined);
  assert.equal(e.props['SUBIDA_huerfana-0001'], undefined);
  assert.ok(e.props['ENTREGA_' + b.id], 'la recién subida se queda');
  assert.equal(subir(e, [GUIAS.estafeta]).id, 'E-000003', 'el ID no se reutiliza');
});

test('un reintento cuya entrega ya se borró de Propiedades no truena y usa el mismo ID', () => {
  const e = crearEntorno();
  const lote = { rid: 'lote-perdido-0001', operador: 'Operador Uno', paqueteria: 'DHL', lecturas: [{ rid: 'lec-perdida-0001', raw: GUIAS.dhl, destinatario: 'BringGo' }], sinFoto: 'x' };
  const a = plano(e.ctx.appSubirEntrega(lote));
  delete e.props['ENTREGA_' + a.id];
  const b = plano(e.ctx.appSubirEntrega(lote));
  assert.equal(b.ok, true, b.error);
  assert.equal(b.id, a.id);
  assert.equal(b.conteo.total, 1);
  assert.equal(e.filas('Registro').slice(1).filter(f => f[1]).length, 1);
});

test('depurarDatosViejos borra las entregas abiertas del flujo anterior y lo deja en Bitácora', () => {
  const e = crearEntorno();
  e.props['ENTREGA_E-000050'] = JSON.stringify({ id: 'E-000050', estado: 'Abierta', apertura: new Date().toISOString() });
  const r = subir(e, [GUIAS.dhl]);
  e.usarCorreo('responsable@ejemplo.com');
  assert.match(e.ctx.depurarDatosViejos(), /borradas: 1 \(E-000050\)/);
  assert.equal(e.props['ENTREGA_E-000050'], undefined);
  assert.ok(e.props['ENTREGA_' + r.id], 'las cerradas recientes se quedan');
  assert.ok(bitacora(e, 'E-000050').some(x => x[5] === 'Borrada de Propiedades'));
});

// ---- Disparador "al editar" de la hoja ----
// El disparador solo atiende la hoja real: la simulada se presenta con el ID que trae el código.
const ID_HOJA = /const RETORNOS_ID='([^']+)'/.exec(require('fs').readFileSync(require('path').join(__dirname, '..', 'apps-script', 'Código.gs'), 'utf8'))[1];
const esFecha = v => Object.prototype.toString.call(v) === '[object Date]'; // fechas creadas dentro del contexto vm
const fechaVm = (e, ms) => vm.runInContext(`new Date(${ms})`, e.ctx);
const edicion = (e, fila, col, oldValue) => ({ source: Object.assign({}, e.libro, { getId: () => ID_HOJA }), oldValue, range: {
  getSheet: () => e.hojas.Registro, getRow: () => fila, getLastRow: () => fila, getColumn: () => col, getLastColumn: () => col } });

test('al editar: la guía (B) ya no se toca y la fecha (A) nunca se borra', () => {
  const e = crearEntorno();
  const r = registrar(e, GUIAS.dhl), f = filaDe(e, r.id);
  const antes = e.hojas.Registro.datos[f - 1].slice();
  e.hojas.Registro.poner(f, 2, ''); // alguien vacía B a mano
  e.ctx.registrarEscaneo(edicion(e, f, 2, GUIAS.dhl));
  assert.ok(esFecha(e.hojas.Registro.celda(f, 1)), 'la fecha sigue');
  assert.equal(e.hojas.Registro.celda(f, 2), '', 'no restaura ni reescribe la guía');
  assert.equal(e.hojas.Registro.celda(f, 19), antes[18], 'el origen sigue siendo PDA');
});

test('al editar: corregir la paquetería (C) a mano se aprende y queda en Bitácora; contra el formato queda en Conflicto', () => {
  const e = crearEntorno();
  const [a, b] = subir(e, [GUIAS.ambigua, GUIAS.dhl]).paquetes;
  e.hojas.Registro.poner(filaDe(e, a.id), 3, 'Estafeta');
  e.ctx.registrarEscaneo(edicion(e, filaDe(e, a.id), 3, 'Por identificar'));
  assert.equal(celda(e, a.id, 18), 'Confirmado');
  assert.ok(e.hojas['Catálogo de guías'].datos.some(x => x && x[0] === GUIAS.ambigua && x[1] === 'Estafeta'));
  assert.ok(bitacora(e, a.id).some(x => x[3] === 'Paquetería' && x[5] === 'Estafeta'));
  e.hojas.Registro.poner(filaDe(e, b.id), 3, 'FedEx');
  e.ctx.registrarEscaneo(edicion(e, filaDe(e, b.id), 3, 'DHL'));
  assert.equal(celda(e, b.id, 18), 'Conflicto');
  assert.ok(esFecha(e.hojas.Registro.celda(filaDe(e, b.id), 1)));
});

test('appInicio: solo lo que usa la pantalla y las claves de los últimos 90 días (más las filas sin fecha)', () => {
  const e = crearEntorno();
  const [a, b, c] = subir(e, [GUIAS.dhl, GUIAS.jt, GUIAS.estafeta]).paquetes;
  e.hojas.Registro.poner(filaDe(e, b.id), 1, fechaVm(e, Date.now() - 200 * 864e5)); // vieja
  e.hojas.Registro.poner(filaDe(e, c.id), 1, '');                                  // sin fecha
  const r = plano(e.ctx.appInicio('', ''));
  assert.ok(r.operadores.length > 0);
  assert.deepEqual(r.destinatarios, ['BringGo', 'Shipping Factory', 'Shipping Lot']);
  assert.ok(r.paqueterias.includes('Cliente / RMA'));
  assert.deepEqual(Object.keys(r).sort(), ['claves', 'destinatarios', 'operadores', 'pallets', 'paqueterias']);
  assert.deepEqual(r.claves.sort(), [GUIAS.dhl.slice(1), GUIAS.estafeta].sort());
  assert.equal(a.tipo, 'registrado');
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

// ---- Bloque 11: pallets de Shipping Factory y Shipping Lot ----
const lec = (raw, destinatario, i) => ({ rid: `pal-${nLote}-${i}-${raw}`.slice(0, 40), raw, destinatario });
const pallets = e => e.hojas.Pallets.datos.slice(1).filter(f => f && f[0]);
const compartidaFilas = e => (e.hojasCompartida.Pallets ? e.hojasCompartida.Pallets.datos : []);

test('pallets: al subir, Factory y Lot quedan en el pallet abierto de su destino; BringGo sin pallet', () => {
  const e = crearEntorno();
  assert.deepEqual(plano(e.ctx.appInicio().pallets), [], 'sin pallets todavía (y sin crear la pestaña)');
  assert.equal(e.hojas.Pallets, undefined);
  const r = subir(e, [lec(GUIAS.dhl, 'Shipping Factory', 0), lec(GUIAS.jt, 'Shipping Lot', 1), lec(GUIAS.estafeta, 'BringGo', 2),
    lec(GUIAS.paqueteexpress, 'Shipping Factory', 3)]);
  const [f1, l1, b1, f2] = r.paquetes;
  assert.equal(f1.pallet, 'P-000001');
  assert.equal(l1.pallet, 'P-000002');
  assert.equal(b1.pallet, '');
  assert.equal(f2.pallet, 'P-000001');
  assert.equal(celda(e, f1.id, 23), 'P-000001', 'columna W de Registro');
  assert.equal(celda(e, b1.id, 23), '');
  assert.deepEqual(r.pallets.map(p => [p.id, p.destino, p.total]), [['P-000001', 'Shipping Factory', 2], ['P-000002', 'Shipping Lot', 1]]);
  assert.equal(e.hojas.Registro.celda(1, 23), 'Pallet');
  assert.deepEqual(pallets(e).map(f => [f[0], f[1], f[2]]), [['P-000001', 'Shipping Factory', 'Abierto'], ['P-000002', 'Shipping Lot', 'Abierto']]);
  // Un reintento de la misma subida no cambia los pallets.
  const otra = subir(e, [lec(GUIAS.fedex, 'Shipping Factory', 9)]);
  assert.equal(otra.paquetes[0].pallet, 'P-000001');
  const again = plano(e.ctx.appSubirEntrega({ rid: `lote-${nLote}-xxxx`, operador: 'Operador Uno', paqueteria: 'DHL', entrego: '', inicio: new Date().toISOString(),
    lecturas: [lec(GUIAS.fedex, 'Shipping Factory', 9)], foto: null, sinFoto: 'prueba', reportes: [] }));
  assert.equal(again.reintento, true);
  assert.equal(again.paquetes[0].pallet, 'P-000001');
  assert.equal(pallets(e).length, 2);
});

test('pallets: cerrar abre el siguiente, copia a la hoja compartida y un reintento no abre otro', () => {
  const e = crearEntorno({ props: { PALLETS_HOJA: 'COMPARTIDA-PRUEBA', PALLETS_GID: '777' } });
  subir(e, [lec(GUIAS.dhl, 'Shipping Factory', 0), lec(GUIAS.jt, 'Shipping Factory', 1), lec(GUIAS.estafeta, 'Shipping Lot', 2)]);
  const antes = e.bloqueos;
  const c = plano(e.ctx.appCerrarPallet('P-000001', 'Operador Dos'));
  assert.equal(e.bloqueos, antes + 1, 'cierra dentro del bloqueo');
  assert.equal(c.ok, true);
  assert.equal(c.cerrado.total, 2);
  assert.equal(c.cerrado.cerro, 'Operador Dos');
  assert.equal(c.siguiente, 'P-000003');
  assert.match(c.cerrado.enlace, /^https:\/\/docs\.google\.com\/spreadsheets\/d\/COMPARTIDA-PRUEBA\/edit#gid=777&range=A2:G3$/);
  const comp = compartidaFilas(e);
  assert.deepEqual(comp[0], ['Pallet', 'Destino', 'Cierre del pallet', 'Guía', 'Paquetería', 'Recepción', 'ID']);
  assert.deepEqual(comp.slice(1).map(f => [f[0], f[1], f[3], f[4]]), [['P-000001', 'Shipping Factory', GUIAS.dhl, 'DHL'], ['P-000001', 'Shipping Factory', GUIAS.jt, 'J&T']]);
  assert.deepEqual(c.pallets.map(p => [p.id, p.total]), [['P-000002', 1], ['P-000003', 0]]);
  // Reintento o segundo teléfono: no abre otro pallet ni copia otra vez.
  const d = plano(e.ctx.appCerrarPallet('P-000001', 'Operador Uno'));
  assert.equal(d.ya, true);
  assert.equal(pallets(e).length, 3);
  assert.equal(compartidaFilas(e).length, 3);
  // Lo siguiente de Factory cae en el pallet nuevo.
  assert.equal(subir(e, [lec(GUIAS.fedex, 'Shipping Factory', 5)]).paquetes[0].pallet, 'P-000003');
  assert.ok(bitacora(e, 'P-000001').some(f => f[3] === 'Pallet' && f[5] === 'Cerrado'));
  // No se cierra un pallet vacío ni uno que no existe.
  subir(e, [lec('JMX999900000077', 'Shipping Lot', 6)]);
  assert.equal(e.ctx.appCerrarPallet('P-000002', 'Operador Uno').ok, true);
  assert.match(e.ctx.appCerrarPallet('P-000004', 'Operador Uno').error, /no tiene paquetes/);
  assert.match(e.ctx.appCerrarPallet('P-000099', 'Operador Uno').error, /No existe/);
  assert.match(e.ctx.appCerrarPallet('X', 'Operador Uno').error, /no válido/);
  assert.match(e.ctx.appCerrarPallet('P-000003', '').error, /operador/);
  // Detalle para imprimir.
  const det = plano(e.ctx.appPallet('P-000001'));
  assert.equal(det.paquetes.length, 2);
  assert.equal(det.estado, 'Cerrado');
  const lista = plano(e.ctx.appPallets());
  assert.deepEqual(lista.cerrados.map(p => p.id), ['P-000002', 'P-000001'], 'más reciente primero');
  assert.deepEqual(lista.abiertos.map(p => p.id), ['P-000003', 'P-000004']);
});

test('pallets: sin hoja compartida se cierra igual; se copia al configurarla o al pedir la etiqueta', () => {
  const e = crearEntorno({ props: { PALLETS_HOJA: 'SIN-PERMISO' } });
  subir(e, [lec(GUIAS.dhl, 'Shipping Lot', 0)]);
  const c = plano(e.ctx.appCerrarPallet('P-000001', 'Operador Uno'));
  assert.equal(c.ok, true);
  assert.equal(c.cerrado.enlace, '');
  assert.match(c.cerrado.nota, /No se copió a la hoja compartida/);
  e.usarCorreo('responsable@ejemplo.com');
  assert.throws(() => e.ctx.configurarPallets('SIN-PERMISO'));
  assert.equal(e.ctx.configurarPallets('COMPARTIDA-PRUEBA'), 'Retornos Shipping Lot/Factory');
  assert.equal(e.props.PALLETS_HOJA, 'COMPARTIDA-PRUEBA');
  const det = plano(e.ctx.appPallet('P-000001'));
  assert.match(det.enlace, /COMPARTIDA-PRUEBA\/edit#gid=777&range=A2:G2$/);
  assert.equal(det.nota, '');
  assert.equal(compartidaFilas(e).length, 2);
});

test('pallets: cambiar el destinatario mueve el paquete si su pallet sigue abierto; si está cerrado, se anota', () => {
  const e = crearEntorno();
  const [a, b] = subir(e, [lec(GUIAS.dhl, 'Shipping Factory', 0), lec(GUIAS.jt, 'Shipping Factory', 1)]).paquetes;
  const r1 = plano(e.ctx.appActualizar(a.id, { destinatario: 'Shipping Lot' }, 'Operador Uno'));
  assert.equal(r1.pallet, 'P-000002');
  assert.equal(celda(e, a.id, 23), 'P-000002');
  assert.equal(plano(e.ctx.appActualizar(a.id, { destinatario: 'BringGo' }, 'Operador Uno')).pallet, '');
  assert.equal(celda(e, a.id, 23), '');
  e.ctx.appCerrarPallet('P-000001', 'Operador Uno');
  const r2 = plano(e.ctx.appActualizar(b.id, { destinatario: 'Shipping Lot' }, 'Operador Uno'));
  assert.equal(r2.pallet, 'P-000001', 'se queda en el pallet cerrado');
  assert.match(r2.aviso, /ya está cerrado/);
  assert.match(pallets(e).find(f => f[0] === 'P-000001')[8], new RegExp('Corregir lista: ' + b.id + ' ahora es Shipping Lot'));
  assert.ok(bitacora(e, b.id).some(f => f[3] === 'Pallet'));
});
