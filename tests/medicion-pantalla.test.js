// Pantalla de MedicionMX en un teléfono simulado: dos fotos sintéticas → medidas → medida a mano → guardar → prueba → .zip.
// Correr con: npm run test:medicion-pantalla (requiere playwright, igual que npm run test:pantalla).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium, devices } = require('playwright');
const { crearServidor, generarFotos, generarFotosCalibracion } = require('../scripts/medicion-demo.js');
const { leerZip, analizar, resumen } = require('../scripts/medicion-analizar.js');

let servidor, base, navegador, fotos, fotosCalib;

test.before(async () => {
  fotos = generarFotos(fs.mkdtempSync(path.join(os.tmpdir(), 'medicion-')));
  fotosCalib = generarFotosCalibracion(path.join(fotos, 'calibracion'), 5);
  servidor = crearServidor();
  await new Promise(r => servidor.listen(0, r));
  base = `http://127.0.0.1:${servidor.address().port}/`;
  navegador = await chromium.launch();
});
test.after(async () => { await navegador.close(); servidor.close(); });

async function tomarFoto(page, boton, archivo) {
  const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.click(boton)]);
  await selector.setFiles(archivo);
  await page.waitForFunction(() => document.getElementById('espera').style.display === 'none', null, { timeout: 60000 });
}

test('medir una caja con las dos fotos, guardar y exportar', { timeout: 180000 }, async () => {
  const ctx = await navegador.newContext(Object.assign({}, devices['Pixel 7'], { acceptDownloads: true }));
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(base);

  // El láser (Broadcast del APK) llena el paquete.
  await page.evaluate(() => window.escaneoNativo('R-000123\n'));
  assert.strictEqual(await page.inputValue('#paquete'), 'R-000123');

  await tomarFoto(page, '#bArriba', path.join(fotos, 'arriba.png'));
  assert.match(await page.textContent('#eArriba'), /ArUco del piso 16\/16/);
  await tomarFoto(page, '#bLado', path.join(fotos, 'lado.png'));
  assert.match(await page.textContent('#eLado'), /Poste \d+\/11/);

  const medidas = await page.$$eval('#medidas b', bs => bs.map(b => parseFloat(b.textContent)));
  assert.ok(Math.abs(medidas[0] - 45) <= 1, 'largo ' + medidas[0]);
  assert.ok(Math.abs(medidas[1] - 32) <= 1, 'ancho ' + medidas[1]);
  assert.ok(Math.abs(medidas[2] - 28) <= 1, 'alto ' + medidas[2]);
  assert.match(await page.textContent('#tam'), /Tamaño M/);

  // Medida a mano (el ancho escrito primero: se ordena solo) y diferencia.
  await page.fill('#mLargo', '32');
  await page.fill('#mAncho', '45');
  await page.fill('#mAlto', '28');
  assert.match(await page.textContent('#dif'), /L [+-]\d/);
  await page.click('#bGuardar');
  await page.waitForFunction(() => document.getElementById('paquete').value === '');

  // Prueba: la medición aparece y cuenta para el resultado.
  await page.click('#tLista');
  await page.waitForSelector('#tabla tr[data-id]');
  assert.match(await page.textContent('#tabla'), /M-0001/);
  assert.match(await page.textContent('#stats'), /100%/);

  // Exportar el .zip con el CSV y las dos fotos.
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.click('text=Exportar todo')]);
  const zip = fs.readFileSync(await descarga.path());
  const texto = zip.toString('latin1');
  assert.ok(texto.includes('mediciones.csv') && texto.includes('mediciones.json'));
  assert.ok(texto.includes('fotos/M-0001_R-000123_arriba.jpg') && texto.includes('fotos/M-0001_R-000123_lado.jpg'));
  assert.ok(texto.includes('R-000123,caja,'), 'fila del CSV');

  // En la PC: se vuelve a calcular desde las fotos del .zip y da lo mismo que en el teléfono.
  const filas = analizar(leerZip(zip));
  assert.strictEqual(filas.length, 1);
  assert.ok(Math.abs(filas[0].largo - medidas[0]) <= 0.3 && Math.abs(filas[0].alto - medidas[2]) <= 0.3, JSON.stringify(filas[0]));
  assert.strictEqual(resumen(filas).alto.todos.dentro2cm, 100);

  // Ajustes: se guardan y se vuelven a leer.
  await page.click('#tAjustes');
  await page.fill('#aj1', '91');
  await page.click('text=Guardar ajustes');
  assert.strictEqual(await page.inputValue('#aj1'), '91');
  await page.click('text=Valores de fábrica');

  // Calibrar cámara: 5 fotos del cuadro vacío con lente de barril → calcular → guardar.
  page.on('dialog', d => d.accept());
  assert.match(await page.textContent('#hoyCalib'), /Sin calibrar/);
  for (const f of fotosCalib) await tomarFoto(page, 'text=Agregar foto de calibración', f);
  assert.match(await page.textContent('#nCalib'), /5 fotos/);
  await page.click('#bCalibCalc');
  await page.waitForSelector('#bCalibGuardar', { state: 'visible', timeout: 60000 });
  assert.match(await page.textContent('#rCalib'), /Focal 0\.7[5-9]/);
  await page.click('#bCalibGuardar');
  assert.match(await page.textContent('#hoyCalib'), /Calibrada/);
  const est = await page.evaluate(() => JSON.parse(localStorage.getItem('medicion.estacion')));
  assert.ok(est.lente.k1 < -0.05 && Math.abs(est.focal - 0.78) < 0.02, JSON.stringify(est));

  assert.deepStrictEqual(errores, []);
  await ctx.close();
});
