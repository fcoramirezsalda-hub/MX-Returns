// Arranque de la página publicada (GitHub Pages), como en el PDA: habla con la URL /exec por fetch.
// La URL /exec se intercepta y se responde con doPost del servidor real sobre la hoja simulada.
// Correr con: npm run test:pantalla
'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium, devices } = require('playwright');
const { crearEntorno } = require('./hoja-simulada');

const EXEC = 'https://script.google.com/macros/s/PRUEBA/exec';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let navegador, servidor, base, entorno, llamadas, demora, colgar;

before(async () => {
  servidor = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(HTML); });
  await new Promise(r => servidor.listen(0, r));
  base = `http://localhost:${servidor.address().port}/`;
  navegador = await chromium.launch();
});
after(async () => { await navegador?.close(); servidor?.close(); });
beforeEach(() => { entorno = crearEntorno(); llamadas = []; demora = 0; colgar = false; });

async function abrirPda(enlace) {
  const contexto = await navegador.newContext({ ...devices['Pixel 7'] });
  await contexto.route(EXEC, async ruta => {
    const cuerpo = ruta.request().postData() || '';
    llamadas.push(JSON.parse(cuerpo).fn);
    if (colgar) return; // el servidor nunca contesta
    if (demora) await new Promise(r => setTimeout(r, demora));
    const r = entorno.ctx.doPost({ postData: { contents: cuerpo } });
    await ruta.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: r.texto }).catch(() => {});
  });
  const pagina = await contexto.newPage();
  pagina.on('pageerror', e => { throw e; });
  await pagina.goto(enlace || base + '#api=' + encodeURIComponent(EXEC) + '&k=CODIGO-PRUEBA');
  return pagina;
}

test('el QR de configuración conecta y muestra los operadores con una sola llamada', async () => {
  const p = await abrirPda();
  await p.waitForSelector('#mbox >> text=Operador Uno');
  assert.deepEqual(llamadas, ['appInicio']);
  assert.equal(await p.evaluate(() => location.hash), '', 'el código no queda en la barra de direcciones');
  await p.context().close();
});

test('al volver a abrir, los operadores salen al instante (guardados en el teléfono) aunque el servidor tarde', async () => {
  const p = await abrirPda();
  await p.waitForSelector('#mbox >> text=Operador Uno');
  demora = 3000;
  await p.goto(base);
  await p.waitForSelector('#mbox >> text=Operador Uno', { timeout: 1000 });
  assert.match(await p.textContent('#estadoCola'), /Conectando/);
  await p.context().close();
});

test('con una entrega en curso, al abrir se retoma al instante desde el teléfono, aunque el servidor tarde', async () => {
  const p = await abrirPda();
  await p.click('#mbox >> text=Operador Uno');
  await p.click('#paqs button:text-is("DHL")');
  await p.waitForFunction(() => S.paso === 'escaneo');
  await p.fill('#scan', 'ABCD12345678');
  await p.press('#scan', 'Enter');
  llamadas = [];
  demora = 3000;
  await p.goto(base);
  await p.waitForFunction(() => S.paso === 'escaneo' && S.lote && S.lote.lecturas.length === 1, null, { timeout: 1000 });
  assert.match(await p.textContent('#estadoCola'), /Conectando/);
  assert.deepEqual(llamadas, ['appInicio']);
  await p.context().close();
});

test('sin red se puede escanear: la falla de conexión solo avisa si ya hay configuración guardada', async () => {
  const p = await abrirPda();
  await p.waitForSelector('#mbox >> text=Operador Uno');
  await p.click('#mbox >> text=Operador Uno');
  colgar = true;
  await p.evaluate(() => { ESPERA_MS.appInicio = 300; iniciar(); });
  await p.waitForFunction(() => /Sin conexión/.test($('estadoCola').textContent));
  assert.ok(!(await p.isVisible('#mbox >> text=Reintentar')), 'no bloquea con un diálogo');
  await p.click('#paqs button:text-is("FedEx")');
  await p.fill('#scan', 'ABCD12345678');
  await p.press('#scan', 'Enter');
  assert.equal(await p.evaluate(() => S.lote.lecturas.length), 1);
  await p.context().close();
});

test('si el servidor no contesta, sale "Sin conexión" con Reintentar (no se queda en Conectando…)', async () => {
  const p = await abrirPda();
  await p.waitForSelector('#mbox >> text=Operador Uno');
  await p.evaluate(() => { ESPERA_MS.appInicio = 500; localStorage.removeItem('ret_cfg'); });
  colgar = true;
  await p.evaluate(() => { S.cfg = null; cerrarModal(); iniciar(); });
  await p.waitForSelector('#mbox >> text=Sin conexión', { timeout: 3000 });
  assert.match(await p.textContent('#mbox'), /tardó/);
  colgar = false;
  await p.click('#mbox button:text-is("Reintentar")');
  await p.waitForSelector('#mbox >> text=Operador Uno');
  await p.context().close();
});

test('tocar "Elegir operador" mientras conecta no abre la configuración', async () => {
  demora = 1500;
  const p = await abrirPda();
  await p.evaluate(() => elegirOperador());
  assert.ok(!(await p.isVisible('#mbox >> text=Conectar con la hoja')));
  await p.waitForSelector('#mbox >> text=Operador Uno');
  assert.deepEqual(llamadas, ['appInicio']);
  await p.context().close();
});

test('un código equivocado sí pide revisar la configuración', async () => {
  const p = await abrirPda(base + '#api=' + encodeURIComponent(EXEC) + '&k=MALO');
  await p.waitForSelector('#mbox >> text=Conectar con la hoja');
  assert.match(await p.textContent('#mbox'), /código de acceso no es correcto/);
  await p.context().close();
});
