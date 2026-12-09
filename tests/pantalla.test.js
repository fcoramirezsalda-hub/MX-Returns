// Flujo completo en un teléfono simulado contra la demo (pantalla real + servidor real sobre la hoja simulada).
// Requiere: npm install && npx playwright install chromium. Correr con: npm run test:pantalla
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { crearServidor } = require('../scripts/demo');
const { GUIAS } = require('./hoja-simulada');

let navegador, contexto, pagina, entorno, servidor, url;
const espera = ms => new Promise(r => setTimeout(r, ms));
// PNG de 1×1 para simular la foto.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const registro = () => entorno.hojas.Registro.datos.slice(1).filter(f => f && f[1]);
const filaDeGuia = g => registro().find(f => String(f[1]) === g);
const entrega = id => JSON.parse(entorno.props['ENTREGA_' + id] || 'null');
const conteoEnPantalla = () => pagina.evaluate(() => S.conteo && S.conteo.total);

async function escanear(guia) {
  await pagina.fill('#scan', guia);
  await pagina.press('#scan', 'Enter');
  await pagina.waitForFunction(() => !S.procesando && !S.cola.length);
  await espera(150);
}
async function abrir(paq) {
  await pagina.click(`#paqs button:text-is("${paq}")`);
  await pagina.waitForFunction(() => S.paso === 'escaneo');
  return pagina.evaluate(() => S.entrega.id);
}
async function cerrar() {
  await pagina.click('#entInfo >> text=Cerrar entrega');
  await pagina.click('#btnCerrar');
  await pagina.waitForFunction(() => S.paso === 'fin');
}

before(async () => {
  ({ servidor, entorno } = crearServidor());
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
  await espera(200);
  assert.equal(registro().length, 0);
});

test('la pantalla cabe en el teléfono sin desplazamiento horizontal', async () => {
  const [ancho, scroll] = await pagina.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
  assert.equal(scroll, ancho);
});

test('paso 3: escanear guarda con operador, destinatario, ID y entrega; el conteo es el del servidor', async () => {
  const id = await abrir('DHL');
  assert.equal(entrega(id).paqueteria, 'DHL');
  assert.equal(Object.keys(entorno.hojas).includes('Entregas'), false, 'no hay pestaña Entregas');
  await pagina.click('#dest button:has-text("BringGo")');
  await escanear(GUIAS.dhl);
  const f = filaDeGuia(GUIAS.dhl);
  assert.equal(f[2], 'DHL');
  assert.equal(f[4], 'Operador Uno');
  assert.equal(f[11], 'BringGo');
  assert.match(f[10], /^R-\d{6}$/);
  assert.equal(f[20], id);
  assert.equal(f[21], 'DHL');
  assert.equal(f[9] || '', '', 'sin rack');
  assert.equal(f[12] || '', '', 'sin tipo de ubicación');
  assert.equal(await conteoEnPantalla(), 1);
  assert.match(await pagina.textContent('#dest button:has-text("BringGo")'), /1/);
  assert.match(await pagina.textContent('#conteo'), /Total: 1/);
});

test('tocar un destinatario cambia solo los siguientes paquetes, nunca el anterior (H1)', async () => {
  await escanear(GUIAS.jt);
  await pagina.click('#dest button:has-text("Shipping Lot")');
  await espera(300);
  assert.equal(filaDeGuia(GUIAS.jt)[11], 'BringGo', 'el anterior no cambia');
  await escanear(GUIAS.estafeta);
  assert.equal(filaDeGuia(GUIAS.estafeta)[11], 'Shipping Lot');
  const c = await pagina.evaluate(() => S.conteo);
  assert.equal(c.BringGo, 2);
  assert.equal(c['Shipping Lot'], 1);
});

test('el destinatario de un paquete ya guardado se corrige en su tarjeta', async () => {
  await pagina.selectOption('#actual .destSel select', 'Shipping Factory');
  await espera(400);
  assert.equal(filaDeGuia(GUIAS.estafeta)[11], 'Shipping Factory');
  const c = await pagina.evaluate(() => S.conteo);
  assert.equal(c['Shipping Lot'], 0);
  assert.equal(c['Shipping Factory'], 1);
});

test('la misma guía otra vez sale en rojo como duplicado, no suma y se puede reportar', async () => {
  await escanear(GUIAS.dhl);
  assert.ok(await pagina.isVisible('#lista .it.err >> text=DUPLICADO'));
  assert.equal(registro().filter(f => String(f[1]) === GUIAS.dhl).length, 1, 'no se guarda dos veces');
  assert.equal(await conteoEnPantalla(), 3);
  await pagina.click('#lista .btn.err >> nth=0');
  await pagina.fill('#nota', 'llegó 2 veces');
  await pagina.click('text=Guardar reporte');
  await espera(300);
  const d = entorno.hojas.Duplicados.datos;
  assert.equal(d[d.length - 1][6], 'llegó 2 veces');
});

test('una lectura con la guía pegada dos veces sale como duplicado (H3)', async () => {
  await escanear(GUIAS.jt + GUIAS.jt);
  assert.equal(await pagina.evaluate(() => S.items[0].tipo), 'duplicado');
  assert.equal(registro().filter(f => String(f[1]) === GUIAS.jt).length, 1);
});

test('una guía ambigua se confirma con el menú; Confirmar se desactiva mientras guarda (H2)', async () => {
  const guia = GUIAS.ambigua;
  await escanear(guia);
  const id = filaDeGuia(guia)[10];
  await pagina.route('**/api', async ruta => {
    if ((ruta.request().postData() || '').includes('appActualizar')) await espera(800);
    await ruta.continue();
  });
  await pagina.selectOption('#actual .conf select', 'Estafeta');
  await pagina.click('#actual .conf .btn.ok');
  const boton = pagina.locator('#actual .conf .btn.ok');
  assert.equal(await boton.isDisabled(), true);
  assert.equal((await boton.textContent()).trim(), 'Guardando…');
  await pagina.evaluate(i => { confirmarPaq(i, false, 'a'); confirmarPaq(i, false, 'a'); }, id);
  await espera(1200);
  await pagina.unroute('**/api');
  const cambios = entorno.hojas['Bitácora'].datos.filter(f => f && f[1] === id && f[3] === 'Paquetería');
  assert.equal(cambios.length, 1);
  assert.equal(filaDeGuia(guia)[2], 'Estafeta');
  assert.equal(filaDeGuia(guia)[17], 'Confirmado');
});

test('etiqueta SF: no se guarda y los siguientes paquetes van a Shipping Lot (H4)', async () => {
  await pagina.click('#dest button:has-text("BringGo")');
  await escanear(GUIAS.paqueteexpress);
  const antes = registro().length;
  await escanear('SF1234567');
  assert.equal(registro().length, antes, 'la etiqueta no es una fila');
  assert.equal(filaDeGuia(GUIAS.paqueteexpress)[11], 'BringGo', 'el paquete anterior no cambia');
  assert.ok(await pagina.isVisible('#dest button.on:has-text("Shipping Lot")'));
  await escanear('1999999999');
  assert.equal(filaDeGuia('1999999999')[11], 'Shipping Lot');
});

test('antes de cerrar se puede cambiar la paquetería de la entrega; los paquetes ya escaneados se pasan a la nueva', async () => {
  const id = await pagina.evaluate(() => S.entrega && S.entrega.id);
  assert.ok(id);
  await pagina.click('#btnCambiarPaq');
  await pagina.click('#mbox button:text-is("Estafeta")');
  await pagina.waitForFunction(() => S.entrega.paqueteria === 'Estafeta');
  assert.match(await pagina.textContent('#entInfo'), /Estafeta/);
  registro().filter(f => f[20] === id).forEach(f => assert.equal(f[21], 'Estafeta'));
  assert.equal(entrega(id).paqueteria, 'Estafeta');
  // A Cliente, con nombre.
  await pagina.click('#btnCambiarPaq');
  await pagina.click('#mbox button:text-is("Cliente")');
  await pagina.fill('#cambioEntrego', 'Juan Pérez');
  await pagina.click('#cambioCliente >> text=Guardar');
  await pagina.waitForFunction(() => S.entrega.paqueteria === 'Cliente / RMA');
  assert.match(await pagina.textContent('#entInfo'), /Cliente · Juan Pérez/);
  // De regreso a DHL para no cambiar las pruebas siguientes.
  await pagina.click('#btnCambiarPaq');
  await pagina.click('#mbox button:text-is("DHL")');
  await pagina.waitForFunction(() => S.entrega.paqueteria === 'DHL' && !S.entrega.entrego);
  // Se sigue escaneando: el campo vuelve a tener el foco.
  await pagina.waitForFunction(() => document.activeElement === $('scan'));
});

test('paso 4: no cierra con lecturas sin guardar', async () => {
  await pagina.evaluate(() => { S.items.unshift({ tipo: 'error', guia: 'X', mensaje: 'sin red', k: 1, job: {} }); });
  await pagina.click('#entInfo >> text=Cerrar entrega');
  assert.ok(!(await pagina.isVisible('#declarado')));
  assert.match(await pagina.textContent('#estadoCola'), /sin guardar/);
  await pagina.evaluate(() => { S.items.shift(); pintarLista(); });
});

test('paso 4: cerrar no pide ningún total, cierra con el conteo del sistema; paso 5: resumen y nuevo escaneo', async () => {
  const id = await pagina.evaluate(() => S.entrega.id);
  const escaneados = await conteoEnPantalla();
  await pagina.click('#entInfo >> text=Cerrar entrega');
  assert.equal(await pagina.locator('#modal input').count(), 0, 'no se escribe ningún número');
  assert.match(await pagina.textContent('#modal'), new RegExp(`Total: ${escaneados} paquetes`));
  await pagina.click('#btnCerrar');
  await pagina.waitForFunction(() => S.paso === 'fin');
  assert.equal(entrega(id).estado, 'Cerrada');
  assert.ok(entorno.hojas['Bitácora'].datos.some(r => r && r[1] === id && r[7].startsWith('Total ' + escaneados)));
  assert.match(await pagina.textContent('#resumenFin'), new RegExp(`Total\\s*${escaneados}`));
  // Paso final de una entrega de paquetería: la foto de los paquetes.
  assert.ok(await pagina.isVisible('#fotoBox'));
  assert.equal(await pagina.isDisabled('#nuevoBtn'), true, 'sin foto no se empieza otro escaneo');
  const antes = entorno.archivos.length;
  await pagina.setInputFiles('#fotoInput', { name: 'paquetes.png', mimeType: 'image/png', buffer: PNG });
  await pagina.waitForFunction(() => S.foto && S.foto.estado === 'lista');
  assert.equal(entorno.archivos.length, antes + 1);
  const archivo = entorno.archivos[entorno.archivos.length - 1];
  assert.match(archivo.nombre, new RegExp(`^\\d{4}-\\d{2}-\\d{2} \\d{2}-\\d{2} DHL ${id}\\.jpg$`));
  assert.equal(archivo.tipo, 'image/jpeg', 'se reduce y se manda como JPG');
  assert.ok(entorno.hojas['Bitácora'].datos.some(r => r && r[1] === id && r[3] === 'Foto' && r[7] === archivo.nombre));
  assert.match(await pagina.textContent('#fotoEstado'), /Foto guardada/);
  assert.equal(await pagina.isDisabled('#nuevoBtn'), false);
  await pagina.click('text=Nuevo escaneo');
  assert.ok(await pagina.isVisible('#paqs'));
});

test('Cliente: nombre opcional', async () => {
  await pagina.click('#paqs button:text-is("Cliente")');
  await pagina.fill('#entrego', 'Persona Prueba');
  await pagina.click('#clienteBox >> text=Empezar');
  await pagina.waitForFunction(() => S.paso === 'escaneo');
  const id = await pagina.evaluate(() => S.entrega.id);
  assert.equal(entrega(id).paqueteria, 'Cliente / RMA');
  assert.equal(entrega(id).entrego, 'Persona Prueba');
  assert.match(await pagina.textContent('#entInfo'), /Cliente · Persona Prueba/);
  await escanear('AA999999999MX');
  await cerrar();
  assert.equal(entrega(id).estado, 'Cerrada');
  await pagina.click('text=Nuevo escaneo');
});

test('al recargar se retoma la entrega abierta, y después del cierre se vuelve a pedir la foto', async () => {
  const id = await abrir('UPS');
  await pagina.reload();
  await pagina.waitForFunction(() => S.paso === 'escaneo');
  assert.equal(await pagina.evaluate(() => S.entrega.id), id);
  await cerrar();
  await pagina.reload();
  await pagina.waitForFunction(() => S.paso === 'fin');
  assert.ok(await pagina.isVisible('#fotoBox'), 'la foto sigue pendiente después de recargar');
  // Sin cámara: continuar sin foto queda en Bitácora.
  await pagina.click('text=Continuar sin foto');
  await pagina.fill('#motivoSinFoto', 'Cámara dañada');
  await pagina.click('text=Sí, continuar sin foto');
  await pagina.waitForFunction(() => S.foto && S.foto.estado === 'omitida');
  assert.ok(entorno.hojas['Bitácora'].datos.some(r => r && r[1] === id && r[5] === 'Sin foto' && r[7] === 'Cámara dañada'));
  await pagina.click('text=Nuevo escaneo');
  await pagina.reload();
  await pagina.waitForFunction(() => S.paso === 'entrega');
});

test('una entrega de Cliente no pide foto', async () => {
  await pagina.click('#paqs button:text-is("Cliente")');
  await pagina.click('#clienteBox >> text=Empezar');
  await pagina.waitForFunction(() => S.paso === 'escaneo');
  await cerrar();
  assert.equal(await pagina.isVisible('#fotoBox'), false);
  assert.equal(await pagina.isDisabled('#nuevoBtn'), false);
  await pagina.click('text=Nuevo escaneo');
});

test('escanear en una entrega cerrada desde otro teléfono queda SIN GUARDAR', async () => {
  const id = await abrir('FedEx');
  entorno.ctx.appCerrarEntrega(id, 0, 0, 'Operador Dos');
  await escanear(GUIAS.fedex);
  assert.ok(await pagina.isVisible('#lista >> text=SIN GUARDAR'));
  assert.equal(filaDeGuia(GUIAS.fedex), undefined);
});

test('PDA sin terminador (Inputbox Mode, Terminator None): la guía se toma sola, sin Enter', async () => {
  // Empieza limpio: la prueba anterior deja una entrega cerrada desde otro teléfono.
  await pagina.evaluate(() => { localStorage.setItem('ret_entrega', ''); localStorage.setItem('ret_fotoPendiente', ''); });
  await pagina.reload();
  await pagina.waitForSelector('#paqs button');
  await abrir('Estafeta');
  const antes = registro().length;
  // El lector pone todo el texto de una vez, sin tecla Enter.
  await pagina.evaluate(() => { const c = $('scan'); c.focus(); c.value = 'SINENTER0001'; c.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'SINENTER0001' })); });
  await pagina.waitForFunction(() => $('scan').value === '' && !S.procesando && !S.cola.length);
  await espera(200);
  assert.equal(registro().length, antes + 1);
  assert.ok(filaDeGuia('SINENTER0001'));
  // Escribir a mano, lento, no se envía solo.
  await pagina.type('#scan', 'ABC123456', { delay: 150 });
  await espera(600);
  assert.equal(await pagina.inputValue('#scan'), 'ABC123456');
  assert.equal(registro().length, antes + 1);
  await pagina.fill('#scan', '');
});

test('/hoja muestra lo guardado', async () => {
  const p = await contexto.newPage();
  await p.goto(url + 'hoja');
  assert.match(await p.textContent('body'), new RegExp(GUIAS.dhl));
  await p.close();
});
