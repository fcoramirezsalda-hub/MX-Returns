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

test('app de Android: el QR de configuración leído con el láser en el formulario conecta solo', async () => {
  const p = await abrirPda(base); // sin enlace: pide configurar
  await p.waitForSelector('#cfgUrl');
  // El láser en modo teclado escribe el enlace completo del QR de golpe, sin Enter.
  // Se prueba tecla por tecla, muy rápido, como el láser en modo teclado (Terminator: None).
  await p.locator('#cfgUrl').pressSequentially('https://x.github.io/MX-Returns/#api=' + encodeURIComponent(EXEC) + '&k=codigo-prueba', { delay: 5 });
  await p.waitForSelector('#mbox >> text=Operador Uno');
  assert.deepEqual(await p.evaluate(() => [API.url, API.k]), [EXEC, 'CODIGO-PRUEBA']);
  assert.deepEqual(llamadas, ['appInicio']);
  await p.context().close();
});

test('app de Android: un QR con otra URL no se acepta', async () => {
  const p = await abrirPda(base);
  await p.waitForSelector('#cfgUrl');
  await p.evaluate(() => escaneoNativo('https://x.example/#api=https%3A%2F%2Fotro.example%2Fexec'));
  await p.waitForFunction(() => /no trae una URL \/exec válida/.test(document.getElementById('estadoCola').textContent));
  assert.equal(await p.evaluate(() => API.url), '');
  assert.deepEqual(llamadas, []);
  await p.context().close();
});

test('app de Android: las lecturas por Broadcast (escaneoNativo) entran al lote aunque el campo no tenga el foco', async () => {
  const p = await abrirPda();
  await p.click('#mbox >> text=Operador Uno');
  await p.click('#paqs button:text-is("DHL")');
  await p.waitForFunction(() => S.paso === 'escaneo');
  await p.evaluate(() => document.activeElement.blur());
  await p.evaluate(() => { escaneoNativo('ABCD12345678\n'); escaneoNativo('ABCD87654321'); escaneoNativo('ABCD12345678'); });
  const lote = await p.evaluate(() => S.lote.lecturas.map(l => l.raw));
  assert.deepEqual(lote, ['ABCD12345678', 'ABCD87654321'], 'el terminador se quita y el duplicado no entra');
  assert.match(await p.textContent('#conteo'), /Por subir: 2/);
  await p.context().close();
});

test('el código 2D de la etiqueta FedEx se convierte en la guía de 34 cifras al escanear', async () => {
  const { FEDEX_2D, GUIAS } = require('./hoja-simulada');
  const p = await abrirPda();
  await p.click('#mbox >> text=Operador Uno');
  await p.click('#paqs button:text-is("FedEx")');
  await p.waitForFunction(() => S.paso === 'escaneo');
  await p.evaluate(c => { escaneoNativo(c); escaneoNativo(c); }, FEDEX_2D);
  const r = await p.evaluate(() => [S.lote.lecturas.length, guiaLocal(S.lote.lecturas[0].raw)]);
  assert.deepEqual(r, [1, GUIAS.fedex], 'la segunda lectura del mismo código es duplicado');
  await p.context().close();
});

test('dos guías DHL pegadas en una sola lectura se registran como dos; el 2D de Estafeta se convierte en su guía', async () => {
  const { ESTAFETA_2D, GUIAS } = require('./hoja-simulada');
  const p = await abrirPda();
  await p.click('#mbox >> text=Operador Uno');
  await p.click('#paqs button:text-is("DHL")');
  await p.waitForFunction(() => S.paso === 'escaneo');
  const otra = 'JJD014600099900000002';
  await p.evaluate(([a, b, c]) => { escaneoNativo(a + b); escaneoNativo(c); escaneoNativo(c.split('|')[0]); }, [GUIAS.dhl, otra, ESTAFETA_2D]);
  const guias = await p.evaluate(() => S.lote.lecturas.map(l => guiaLocal(l.raw)));
  assert.deepEqual(guias, [GUIAS.dhl, otra, GUIAS.estafeta], 'la tercera lectura (mismo Estafeta con el código de barras) es duplicado');
  await p.context().close();
});
