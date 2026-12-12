// Flujo completo en un teléfono simulado contra la demo (pantalla real + servidor real sobre la hoja simulada).
// Bloque 8: el teléfono junta los escaneos y sube la entrega completa (paquetes y foto) al terminar.
// Requiere: npm install && npx playwright install chromium. Correr con: npm run test:pantalla
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { crearServidor } = require('../scripts/demo');
const { GUIAS } = require('./hoja-simulada');

let navegador, contexto, pagina, entorno, servidor, url, llamadas = [];
const espera = ms => new Promise(r => setTimeout(r, ms));
// PNG de 1×1 para simular la foto.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const registro = () => entorno.hojas.Registro.datos.slice(1).filter(f => f && f[1]);
const filaDeGuia = g => registro().find(f => String(f[1]) === g);
const entrega = id => JSON.parse(entorno.props['ENTREGA_' + id] || 'null');
const lecturas = () => pagina.evaluate(() => (S.lote ? S.lote.lecturas.length : 0));

async function escanear(guia) {
  await pagina.fill('#scan', guia);
  await pagina.press('#scan', 'Enter');
  await espera(30);
}
async function abrir(paq) {
  await pagina.click(`#paqs button:text-is("${paq}")`);
  await pagina.waitForFunction(() => S.paso === 'escaneo');
}
async function terminar() {
  await pagina.click('#btnTerminar');
  await pagina.click('#btnCerrar');
  await pagina.waitForFunction(() => S.paso === 'fin');
}
async function fotoYSubir() {
  await pagina.setInputFiles('#fotoInput', { name: 'paquetes.png', mimeType: 'image/png', buffer: PNG });
  await pagina.waitForFunction(() => S.resultado || S.errorSubida, null, { timeout: 10000 });
}
async function nuevo() {
  await pagina.click('#nuevoBtn');
  await pagina.waitForFunction(() => S.paso === 'entrega');
}

before(async () => {
  ({ servidor, entorno } = crearServidor());
  // Cuenta las llamadas al servidor: abrir y escanear no deben hacer ninguna.
  const api = entorno.api.bind(entorno);
  entorno.api = (fn, ...args) => { llamadas.push(fn); return api(fn, ...args); };
  await new Promise(r => servidor.listen(0, r));
  url = `http://localhost:${servidor.address().port}/`;
  navegador = await chromium.launch();
  contexto = await navegador.newContext({ ...devices['Pixel 7'] });
  pagina = await contexto.newPage();
  pagina.on('pageerror', e => { throw e; });
  await pagina.goto(url);
  await pagina.click('text=Operador Uno'); // paso 1
});

after(async () => {
  await navegador?.close();
  servidor?.close();
});

test('paso 2: después del operador se elige la paquetería; sin entrega no se escanea', async () => {
  assert.ok(await pagina.isVisible('#paqs'));
  assert.ok(!(await pagina.isVisible('#scan')));
  assert.ok(await pagina.isVisible('#paqs >> text=Cliente'));
  assert.ok(!(await pagina.isVisible('#paqs >> text=Cliente / RMA')), 'en pantalla se lee "Cliente"');
  await pagina.evaluate(g => encolar(g), GUIAS.dhl);
  assert.equal(await lecturas(), 0);
});

test('la pantalla cabe en el teléfono sin desplazamiento horizontal', async () => {
  const [ancho, scroll] = await pagina.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
  assert.equal(scroll, ancho);
});

test('paso 3: abrir y escanear no esperan al servidor; cada paquete se ve al instante y se cuenta en el teléfono', async () => {
  llamadas = [];
  await abrir('DHL');
  await pagina.click('#dest button:has-text("BringGo")');
  await escanear(GUIAS.dhl);
  await escanear(GUIAS.jt);
  assert.deepEqual(llamadas, [], 'ninguna llamada al servidor al abrir ni al escanear');
  assert.equal(registro().length, 0, 'nada en la hoja hasta subir');
  assert.equal(await lecturas(), 2);
  assert.match(await pagina.textContent('#lista'), new RegExp(GUIAS.jt));
  assert.match(await pagina.textContent('#dest button:has-text("BringGo")'), /2/);
  assert.match(await pagina.textContent('#conteo'), /Por subir: 2/);
});

test('tocar un destinatario cambia solo los siguientes paquetes, nunca el anterior (H1)', async () => {
  await pagina.click('#dest button:has-text("Shipping Lot")');
  await escanear(GUIAS.paqueteexpress);
  const d = await pagina.evaluate(() => S.lote.lecturas.map(x => x.destinatario));
  assert.deepEqual(d, ['BringGo', 'BringGo', 'Shipping Lot']);
});

test('el destinatario de un paquete se corrige en su tarjeta; Quitar lo saca de la entrega', async () => {
  const rid = await pagina.evaluate(g => S.lote.lecturas.find(x => x.guia === g).rid, GUIAS.jt);
  await pagina.selectOption(`#lista .it:has-text("${GUIAS.jt}") select`, 'Shipping Factory');
  assert.equal(await pagina.evaluate(r => S.lote.lecturas.find(x => x.rid === r).destinatario, rid), 'Shipping Factory');
  await escanear(GUIAS.estafeta);
  await pagina.click(`#lista .it:has-text("${GUIAS.estafeta}") >> text=Quitar`);
  assert.equal(await lecturas(), 3);
  await escanear(GUIAS.estafeta); // ya no cuenta como duplicado
  assert.equal(await lecturas(), 4);
});

test('la misma guía otra vez sale en rojo como duplicado, no suma y se puede reportar', async () => {
  await escanear(GUIAS.dhl.slice(1)); // misma DHL sin la J
  assert.equal(await lecturas(), 4);
  assert.ok(await pagina.isVisible('#lista .it.err >> text=DUPLICADO'));
  assert.match(await pagina.textContent('#lista .it.err'), /en esta entrega/);
  await pagina.click('#lista .it.err >> text=Reportar');
  await pagina.fill('#nota', 'llegó 2 veces');
  await pagina.click('text=Guardar reporte');
  assert.equal(await pagina.evaluate(() => S.lote.reportes.length), 1);
});

test('una lectura con la guía pegada dos veces es una sola guía (H3)', async () => {
  await escanear(GUIAS.ambigua + GUIAS.ambigua);
  const l = await pagina.evaluate(() => S.lote.lecturas.map(x => x.guia));
  assert.ok(l.includes(GUIAS.ambigua));
  assert.equal(await lecturas(), 5);
});

test('etiqueta SF: no cuenta y los siguientes paquetes van a Shipping Lot (H4)', async () => {
  await pagina.click('#dest button:has-text("BringGo")');
  await escanear('SF1234567');
  assert.equal(await lecturas(), 5, 'la etiqueta no es un paquete');
  assert.ok(await pagina.isVisible('#dest button.on:has-text("Shipping Lot")'));
});

test('antes de terminar se puede cambiar la paquetería de la entrega (solo en el teléfono)', async () => {
  llamadas = [];
  await pagina.click('#btnCambiarPaq');
  await pagina.click('#mbox button:text-is("Estafeta")');
  assert.match(await pagina.textContent('#entInfo'), /Estafeta/);
  await pagina.click('#btnCambiarPaq');
  await pagina.click('#mbox button:text-is("Cliente")');
  await pagina.fill('#cambioEntrego', 'Juan Pérez');
  await pagina.click('#cambioCliente >> text=Guardar');
  assert.match(await pagina.textContent('#entInfo'), /Cliente · Juan Pérez/);
  await pagina.click('#btnCambiarPaq');
  await pagina.click('#mbox button:text-is("DHL")');
  assert.equal(await pagina.evaluate(() => S.lote.paqueteria + '|' + S.lote.entrego), 'DHL|');
  assert.deepEqual(llamadas, []);
  await pagina.waitForFunction(() => document.activeElement === $('scan'));
});

test('al recargar la app la entrega sigue en el teléfono, con sus paquetes', async () => {
  await pagina.reload();
  await pagina.waitForFunction(() => S.paso === 'escaneo');
  assert.equal(await lecturas(), 5);
  assert.match(await pagina.textContent('#lista'), new RegExp(GUIAS.paqueteexpress));
  assert.match(await pagina.textContent('#entInfo'), /DHL/);
});

test('terminar: total del teléfono, foto, una sola subida con todo; lista de lo recibido y nuevo escaneo', async () => {
  await espera(300); // deja terminar el appInicio de la recarga
  llamadas = [];
  await pagina.click('#btnTerminar');
  assert.match(await pagina.textContent('#modal'), /Total: 5 paquetes/);
  await pagina.click('#btnCerrar');
  await pagina.waitForFunction(() => S.paso === 'fin');
  assert.ok(await pagina.isVisible('#fotoBox'));
  assert.ok(!(await pagina.isVisible('#nuevoBtn')), 'sin subir no se empieza otro escaneo');
  assert.equal(registro().length, 0);
  await fotoYSubir();
  assert.deepEqual(llamadas, ['appSubirEntrega'], 'una sola llamada');
  const r = await pagina.evaluate(() => S.resultado);
  assert.equal(r.ok, true);
  assert.equal(r.conteo.total, 5);
  assert.equal(registro().length, 5);
  const f = filaDeGuia(GUIAS.dhl);
  assert.equal(f[4], 'Operador Uno'); assert.equal(f[11], 'BringGo'); assert.equal(f[20], r.id); assert.equal(f[21], 'DHL');
  assert.equal(filaDeGuia(GUIAS.jt)[11], 'Shipping Factory');
  assert.equal(filaDeGuia(GUIAS.paqueteexpress)[11], 'Shipping Lot');
  assert.equal(entrega(r.id).estado, 'Cerrada');
  assert.equal(entorno.archivos.length, 1);
  assert.ok(entorno.hojas.Duplicados.datos.some(x => x && x[6] === 'llegó 2 veces'), 'el reporte subió con la entrega');
  // Paso final: resumen, foto y lista de paquetes recibidos.
  assert.match(await pagina.textContent('#resumenFin'), new RegExp(`${r.id} guardada`));
  assert.match(await pagina.textContent('#fotoEstado'), /Foto guardada/);
  assert.ok(await pagina.isVisible('#fotoVista'));
  assert.equal(await pagina.locator('#listaFin .it').count(), 5);
  assert.match(await pagina.textContent('#conteo'), /Total: 5/);
  assert.equal(await pagina.evaluate(() => localStorage.getItem('ret_lote')), null, 'ya no queda nada por subir');
});

test('después de subir, una guía ambigua se confirma con el menú (H2)', async () => {
  const it = `#listaFin .it:has-text("${GUIAS.ambigua}")`;
  await pagina.selectOption(`${it} select >> nth=0`, 'Estafeta');
  await pagina.click(`${it} >> text=Confirmar`);
  await pagina.waitForFunction(g => S.items.some(x => x.guia === g && x.estado === 'Confirmado'), GUIAS.ambigua);
  assert.equal(filaDeGuia(GUIAS.ambigua)[2], 'Estafeta');
});

test('nueva entrega: una guía que ya está en la hoja sale en rojo al instante', async () => {
  await nuevo();
  await abrir('FedEx');
  await escanear(GUIAS.jt);
  assert.equal(await lecturas(), 0);
  assert.match(await pagina.textContent('#lista .it.err'), /registrado antes/);
  await pagina.click('#lista .it.err >> text=Eliminar');
  assert.equal(await pagina.locator('#lista .it').count(), 0);
});

test('terminar sin paquetes permite cancelar la entrega', async () => {
  await pagina.click('#btnTerminar');
  await pagina.click('text=Cancelar esta entrega');
  await pagina.waitForFunction(() => S.paso === 'entrega');
  assert.equal(await pagina.evaluate(() => S.lote), null);
});

test('si la subida falla, los paquetes siguen en el teléfono y Reintentar no duplica nada', async () => {
  await abrir('Estafeta');
  await escanear('ABCD12345678');
  await escanear('ABCD12345679');
  await terminar();
  // Se pierde la respuesta: el servidor guardó, pero el teléfono no se enteró.
  await pagina.route('**/api', async ruta => {
    const cuerpo = JSON.parse(ruta.request().postData());
    if (cuerpo.fn !== 'appSubirEntrega') return ruta.continue();
    entorno.api(cuerpo.fn, ...cuerpo.args);
    await ruta.abort('connectionreset');
  });
  await fotoYSubir();
  assert.ok(await pagina.evaluate(() => S.errorSubida));
  assert.match(await pagina.textContent('#fotoEstado'), /siguen guardados en el teléfono/);
  assert.ok(await pagina.evaluate(() => localStorage.getItem('ret_lote')));
  await pagina.unroute('**/api');
  await pagina.click('#fotoAcciones >> text=Reintentar');
  await pagina.waitForFunction(() => S.resultado);
  const r = await pagina.evaluate(() => S.resultado);
  assert.equal(r.reintento, true);
  assert.equal(registro().filter(f => f[1] === 'ABCD12345678').length, 1);
  assert.equal(r.conteo.total, 2);
  await nuevo();
});

test('Cliente: nombre opcional; también pide foto y se puede subir sin foto con motivo', async () => {
  await pagina.click('#paqs >> text=Cliente');
  await pagina.fill('#entrego', 'Ana López');
  await pagina.click('#clienteBox >> text=Empezar');
  await pagina.waitForFunction(() => S.paso === 'escaneo');
  await escanear('XYZ123456789');
  await terminar();
  assert.ok(await pagina.isVisible('#fotoBox'));
  await pagina.click('text=Continuar sin foto');
  await pagina.fill('#motivoSinFoto', 'cámara dañada');
  await pagina.click('text=Sí, subir sin foto');
  await pagina.waitForFunction(() => S.resultado);
  const r = await pagina.evaluate(() => S.resultado);
  assert.equal(r.paqueteria, 'Cliente / RMA');
  assert.equal(filaDeGuia('XYZ123456789')[21], 'Cliente / RMA · Ana López');
  assert.match(await pagina.textContent('#fotoEstado'), /Sin foto/);
  assert.ok(entorno.hojas['Bitácora'].datos.some(x => x && x[1] === r.id && x[5] === 'Sin foto' && x[7] === 'cámara dañada'));
  await nuevo();
});

test('si se recarga después de terminar (paso de la foto), vuelve a la foto', async () => {
  await abrir('UPS');
  await escanear('1Z9999999999999999');
  await terminar();
  await pagina.reload();
  await pagina.waitForFunction(() => S.paso === 'fin');
  assert.ok(await pagina.isVisible('#fotoAcciones >> text=Tomar foto y subir'));
  await pagina.click('#fotoAcciones >> text=Seguir escaneando');
  await pagina.waitForFunction(() => S.paso === 'escaneo');
  assert.equal(await lecturas(), 1);
  await terminar();
  await fotoYSubir();
  assert.equal(await pagina.evaluate(() => S.resultado.conteo.total), 1);
  await nuevo();
});

test('pallets: el inicio muestra los pallets abiertos; cerrar pide confirmar y no se puede con una entrega sin subir', async () => {
  await pagina.waitForFunction(() => S.paso === 'entrega');
  // Las entregas anteriores tenían paquetes de Factory y Lot: ya hay un pallet abierto de cada uno.
  assert.ok(await pagina.isVisible('#palletsBox >> text=Pallets abiertos'));
  const antes = await pagina.evaluate(() => S.pallets.map(p => [p.destino, p.total]));
  assert.deepEqual(antes.map(x => x[0]).sort(), ['Shipping Factory', 'Shipping Lot']);
  const lot = await pagina.evaluate(() => S.pallets.find(p => p.destino === 'Shipping Lot'));
  // Con una entrega en el teléfono no se cierra.
  await abrir('DHL');
  await pagina.evaluate(id => pedirCerrarPallet(id), lot.id);
  assert.ok(!(await pagina.isVisible('#btnCerrarPallet')));
  await pagina.click('#btnTerminar');
  await pagina.click('text=Cancelar esta entrega');
  await pagina.waitForFunction(() => S.paso === 'entrega');
  llamadas = [];
  await pagina.click(`#palletsBox .pallet:has-text("${lot.id}") >> text=Cerrar pallet`);
  assert.match(await pagina.textContent('#mbox'), new RegExp(`Cerrar el pallet ${lot.id}`));
  await pagina.click('#btnCerrarPallet');
  await pagina.waitForSelector('#mbox >> text=cerrado');
  assert.deepEqual(llamadas, ['appCerrarPallet']);
  const fila = entorno.hojas.Pallets.datos.find(f => f && f[0] === lot.id);
  assert.equal(fila[2], 'Cerrado');
  assert.equal(fila[6], lot.total);
  const nuevoLot = await pagina.evaluate(() => S.pallets.find(p => p.destino === 'Shipping Lot'));
  assert.notEqual(nuevoLot.id, lot.id);
  assert.equal(nuevoLot.total, 0);
  await pagina.click('#mbox >> text=Listo');
});

test('PDA sin terminador (Inputbox Mode, Terminator None): la guía se toma sola, sin Enter', async () => {
  await abrir('iMile');
  await pagina.evaluate(() => { const c = $('scan'); c.focus(); c.value = 'SINENTER0001'; c.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'SINENTER0001' })); });
  await pagina.waitForFunction(() => $('scan').value === '');
  assert.equal(await lecturas(), 1);
  // Escribir a mano, lento, no se envía solo.
  await pagina.type('#scan', 'ABC123456', { delay: 150 });
  await espera(600);
  assert.equal(await pagina.inputValue('#scan'), 'ABC123456');
  assert.equal(await lecturas(), 1);
  await pagina.fill('#scan', '');
});

test('/hoja muestra lo guardado', async () => {
  const p = await contexto.newPage();
  await p.goto(url + 'hoja');
  assert.match(await p.textContent('body'), new RegExp(GUIAS.dhl));
  await p.close();
});
