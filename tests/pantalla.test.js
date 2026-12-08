// Flujo completo en un teléfono simulado contra la demo (pantalla real + servidor real sobre la hoja simulada).
// Requiere: npm install && npx playwright install chromium. Correr con: npm run test:pantalla
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { crearServidor } = require('../scripts/demo');
const { GUIAS } = require('./hoja-simulada');

let navegador, pagina, entorno, servidor, url;
const espera = ms => new Promise(r => setTimeout(r, ms));
const registro = () => entorno.hojas.Registro.datos.slice(1).filter(f => f && f[1]);
const filaDeGuia = g => registro().find(f => String(f[1]) === g);

async function escanear(guia) {
  await pagina.fill('#scan', guia);
  await pagina.press('#scan', 'Enter');
  await pagina.waitForFunction(() => !S.procesando && !S.cola.length);
  await espera(150);
}

before(async () => {
  ({ servidor, entorno } = crearServidor());
  await new Promise(r => servidor.listen(0, r));
  url = `http://localhost:${servidor.address().port}/`;
  navegador = await chromium.launch();
  const contexto = await navegador.newContext({ ...devices['Pixel 7'] });
  pagina = await contexto.newPage();
  pagina.on('pageerror', e => { throw e; });
  await pagina.goto(url);
  await pagina.click('text=Operador Uno');
});

after(async () => {
  await navegador?.close();
  servidor?.close();
});

test('la pantalla cabe en el teléfono sin desplazamiento horizontal', async () => {
  const [ancho, scroll] = await pagina.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth]);
  assert.equal(scroll, ancho);
});

test('escanear una guía la guarda con operador, destinatario e ID', async () => {
  await escanear(GUIAS.dhl);
  const f = filaDeGuia(GUIAS.dhl);
  assert.ok(f, 'la fila existe en Registro');
  assert.equal(f[2], 'DHL');
  assert.equal(f[4], 'Operador Uno');
  assert.equal(f[11], 'BringGo');
  assert.match(f[10], /^R-\d{6}$/);
  assert.match(await pagina.textContent('#actual'), /DHL/);
});

test('la misma guía otra vez sale en rojo como duplicado y se puede reportar', async () => {
  await escanear(GUIAS.dhl);
  assert.ok(await pagina.isVisible('#lista .it.err >> text=DUPLICADO'));
  assert.equal(registro().filter(f => String(f[1]) === GUIAS.dhl).length, 1, 'no se guarda dos veces');
  await pagina.click('#lista .btn.err >> nth=0');
  await pagina.fill('#nota', 'llegó 2 veces');
  await pagina.click('text=Guardar reporte');
  await espera(300);
  const d = entorno.hojas.Duplicados.datos;
  assert.equal(d[d.length - 1][6], 'llegó 2 veces');
});

test('una guía ambigua se confirma con el menú de paquetería', async () => {
  await escanear(GUIAS.ambigua);
  assert.ok(await pagina.isVisible('#actual .conf select'));
  await pagina.selectOption('#actual .conf select', 'Estafeta');
  await pagina.click('#actual .conf .btn.ok');
  await espera(400);
  const f = filaDeGuia(GUIAS.ambigua);
  assert.equal(f[2], 'Estafeta');
  assert.equal(f[17], 'Confirmado');
});

test('Confirmar se desactiva mientras guarda: un solo cambio aunque se toque varias veces (H2)', async () => {
  const guia = '9990004321';
  await escanear(guia);
  const id = filaDeGuia(guia)[10];
  // La respuesta de appActualizar tarda 800 ms, como con mala señal.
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
  assert.equal(filaDeGuia(guia)[17], 'Confirmado');
});

test('una lectura con la guía pegada dos veces sale como duplicado en la sesión (H3)', async () => {
  await escanear(GUIAS.jt);
  await escanear(GUIAS.jt + GUIAS.jt);
  assert.equal(await pagina.evaluate(() => S.items[0].tipo), 'duplicado');
  assert.equal(registro().filter(f => String(f[1]) === GUIAS.jt).length, 1);
});

test('el rack de un paquete grande se asigna después con el menú', async () => {
  await escanear(GUIAS.jt);
  await pagina.selectOption('#actual .rackSel select', 'Rack 5');
  await espera(400);
  assert.equal(filaDeGuia(GUIAS.jt)[9], 'Rack 5');
});

test('modo Bolsa: la app elige la bolsa según la paquetería', async () => {
  await pagina.click('#tipo button[data-t=Bolsa]');
  await escanear(GUIAS.fedex);
  const f = filaDeGuia(GUIAS.fedex);
  assert.ok(['Rack 1', 'Rack 2', 'Rack 3'].includes(f[9]), f[9]);
  assert.equal(f[12], 'Bolsa');
  assert.match(await pagina.textContent('#actual .dest'), /Poner en Bolsa \d+-01/);
  await pagina.click('#tipo button[data-t=Rack]');
});

test('Shipping Factory se registra sin rack', async () => {
  await pagina.click('#dest >> text=Shipping Factory');
  await escanear(GUIAS.estafeta);
  const f = filaDeGuia(GUIAS.estafeta);
  assert.equal(f[11], 'Shipping Factory');
  assert.equal(f[9] || '', '');
  await pagina.click('#dest >> text=BringGo');
});

test('la pestaña "Sin rack" lista los paquetes de BringGo sin rack', async () => {
  await pagina.evaluate(() => { S.rack = ''; });
  await escanear(GUIAS.paqueteexpress);
  await pagina.click('#tabR');
  await pagina.waitForSelector(`#sinRack >> text=${GUIAS.paqueteexpress}`);
  await pagina.selectOption('#sinRack select >> nth=0', 'Rack 9');
  await espera(400);
  assert.equal(filaDeGuia(GUIAS.paqueteexpress)[9], 'Rack 9');
  await pagina.click('#tabS');
});

test('etiqueta SF: no se guarda y los siguientes paquetes van a Shipping Lot, sin tocar el anterior (H4)', async () => {
  await pagina.click('#dest button:has-text("BringGo")');
  await escanear(GUIAS.estafeta);
  const antes = registro().length;
  await escanear('SF1234567');
  assert.equal(registro().length, antes, 'la etiqueta no es una fila');
  assert.equal(await pagina.evaluate(() => S.destinatario), 'Shipping Lot');
  assert.equal(filaDeGuia(GUIAS.estafeta)[11], 'BringGo', 'el paquete anterior no cambia');
  await escanear('1999999999');
  assert.equal(filaDeGuia('1999999999')[11], 'Shipping Lot');
  await pagina.click('#dest button:has-text("BringGo")');
});

test('/hoja muestra lo guardado', async () => {
  const r = await fetch(url + 'hoja');
  assert.equal(r.status, 200);
  assert.match(await r.text(), new RegExp(GUIAS.dhl));
});
