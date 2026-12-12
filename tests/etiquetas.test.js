// Página de etiquetas de pallets (computadora), como en GitHub Pages: habla con la URL /exec por fetch.
// La URL /exec se responde con doPost del servidor real sobre la hoja simulada. Correr con: npm run test:pantalla
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { crearEntorno, GUIAS } = require('./hoja-simulada');

const RAIZ = path.join(__dirname, '..');
const EXEC = 'https://script.google.com/macros/s/PRUEBA/exec';
let navegador, servidor, base;

before(async () => {
  servidor = http.createServer((req, res) => {
    const archivo = { '/etiquetas.html': 'etiquetas.html', '/vendor/qrcode.js': 'vendor/qrcode.js' }[req.url.split(/[?#]/)[0]];
    if (!archivo) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': archivo.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(path.join(RAIZ, archivo)));
  });
  await new Promise(r => servidor.listen(0, r));
  base = `http://localhost:${servidor.address().port}/etiquetas.html`;
  navegador = await chromium.launch();
});
after(async () => { await navegador?.close(); servidor?.close(); });

async function abrir(entorno) {
  const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
  const llamadas = [];
  await contexto.route(EXEC, async ruta => {
    const cuerpo = ruta.request().postData() || '';
    llamadas.push(JSON.parse(cuerpo).fn);
    const r = entorno.ctx.doPost({ postData: { contents: cuerpo } });
    await ruta.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: r.texto });
  });
  const pagina = await contexto.newPage();
  pagina.on('pageerror', e => { throw e; });
  pagina.on('dialog', d => d.accept());
  await pagina.addInitScript(() => { window.impresiones = 0; window.print = () => { window.impresiones++; }; });
  await pagina.goto(base + '#api=' + encodeURIComponent(EXEC) + '&k=CODIGO-PRUEBA');
  return { pagina, llamadas };
}
function conPallets() {
  const e = crearEntorno({ props: { PALLETS_HOJA: 'COMPARTIDA-PRUEBA', PALLETS_GID: '777' } });
  e.ctx.appSubirEntrega({ rid: 'lote-etiquetas-0001', operador: 'Operador Uno', paqueteria: 'DHL', entrego: '', inicio: new Date().toISOString(),
    lecturas: [{ rid: 'lec-etq-0001', raw: GUIAS.dhl, destinatario: 'Shipping Factory' }, { rid: 'lec-etq-0002', raw: GUIAS.jt, destinatario: 'Shipping Factory' },
      { rid: 'lec-etq-0003', raw: GUIAS.estafeta, destinatario: 'Shipping Lot' }], foto: null, sinFoto: 'prueba', reportes: [] });
  return e;
}

test('etiquetas: lista los abiertos; cerrar pide quién cierra, cierra, imprime etiqueta con QR y lista', async () => {
  const e = conPallets();
  const { pagina, llamadas } = await abrir(e);
  await pagina.waitForSelector('.abierto >> text=P-000001');
  assert.equal(await pagina.evaluate(() => location.hash), '', 'el código no queda en la barra de direcciones');
  assert.match(await pagina.textContent('.abierto[data-id="P-000001"]'), /Shipping Factory[\s\S]*2 paquete/);
  // Sin operador no cierra.
  await pagina.click('.abierto[data-id="P-000001"] >> text=Cerrar e imprimir');
  assert.ok(!llamadas.includes('appCerrarPallet'));
  await pagina.waitForSelector('#operador option:text-is("Operador Dos")', { state: 'attached' });
  await pagina.selectOption('#operador', 'Operador Dos');
  await pagina.click('.abierto[data-id="P-000001"] >> text=Cerrar e imprimir');
  await pagina.waitForFunction(() => window.impresiones === 1);
  assert.equal(e.hojas.Pallets.datos.find(f => f && f[0] === 'P-000001')[2], 'Cerrado');
  assert.equal(e.hojas.Pallets.datos.find(f => f && f[0] === 'P-000001')[5], 'Operador Dos');
  const imp = await pagina.textContent('#impresion');
  assert.match(imp, /P-000001/);
  assert.match(imp, new RegExp(GUIAS.dhl));
  assert.match(imp, new RegExp(GUIAS.jt));
  assert.ok(!imp.includes(GUIAS.estafeta), 'solo los paquetes de ese pallet');
  assert.ok(await pagina.$('#impresion .qr svg'), 'trae el QR');
  assert.ok(await pagina.isVisible('.abierto >> text=P-000003'), 'se abrió el siguiente de Factory');
  assert.ok(await pagina.isVisible('#cerrados >> text=P-000001'));
  // Reimprimir desde cerrados.
  await pagina.click('#cerrados tr[data-id="P-000001"] >> text=Imprimir');
  await pagina.waitForFunction(() => window.impresiones === 2);
  await pagina.context().close();
});

test('etiquetas: sin hoja compartida imprime sin QR y avisa', async () => {
  const e = conPallets();
  delete e.props.PALLETS_HOJA;
  e.ctx.appCerrarPallet('P-000002', 'Operador Uno');
  const { pagina } = await abrir(e);
  await pagina.click('#cerrados tr[data-id="P-000002"] >> text=Imprimir');
  await pagina.waitForFunction(() => window.impresiones === 1);
  assert.ok(!(await pagina.$('#impresion .qr svg')));
  assert.match(await pagina.textContent('#impresion'), /Sin QR/);
  await pagina.context().close();
});

test('etiquetas: el QR lleva el enlace a las filas del pallet en la hoja compartida', async () => {
  const e = conPallets();
  const { pagina } = await abrir(e);
  await pagina.waitForSelector('.abierto >> text=P-000001');
  e.ctx.appCerrarPallet('P-000001', 'Operador Uno');
  await pagina.evaluate(() => { const real = window.svgQr; window.qrTextos = []; window.svgQr = t => { window.qrTextos.push(t); return real(t); }; });
  await pagina.evaluate(() => imprimir('P-000001'));
  assert.deepEqual(await pagina.evaluate(() => window.qrTextos), ['https://docs.google.com/spreadsheets/d/COMPARTIDA-PRUEBA/edit#gid=777&range=A2:G3']);
  await pagina.context().close();
});
