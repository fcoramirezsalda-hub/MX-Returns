// Sirve la app de medición (carpeta medicion/) en http://localhost:8124 para probarla en un navegador.
// Con --fotos genera antes dos fotos sintéticas de la estación (tests/medicion-escena.js) en medicion-fotos-demo/,
// y en medicion-fotos-demo/calibracion/ siete fotos del cuadro vacío con un lente de barril, para probar "Calibrar cámara".
// Correr con: npm run medicion:demo   (o: node scripts/medicion-demo.js --fotos)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..', 'medicion');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/plain; charset=utf-8' };

function crearServidor() {
  return http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    const ruta = path.normalize(path.join(RAIZ, url === '/' ? 'index.html' : url));
    if (!ruta.startsWith(RAIZ) || !fs.existsSync(ruta) || fs.statSync(ruta).isDirectory()) { res.writeHead(404); res.end('No existe'); return; }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(ruta)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(ruta).pipe(res);
  });
}

// Fotos sintéticas de una caja de 45 × 32 × 28 cm girada 12°.
function generarFotos(carpeta) {
  const E = require('../tests/medicion-escena.js');
  const Medir = require('../medicion/medir.js');
  const est = Medir.estacion();
  const escena = E.crearEscena({ est, caja: { x: 760, y: 740, largo: 450, ancho: 320, alto: 280, angulo: 12 }, giros: { 0: 1, 2: 3, 13: 2 } });
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(path.join(carpeta, 'arriba.png'), E.png(E.foto(escena, E.camaraArriba(est))));
  fs.writeFileSync(path.join(carpeta, 'lado.png'), E.png(E.foto(escena, E.camaraLado(est, { incl: 20 }))));
  return carpeta;
}

// Fotos del cuadro vacío desde varios ángulos, con lente de barril (k1 = −0.12, k2 = 0.03), para "Calibrar cámara".
function generarFotosCalibracion(carpeta, cuantas) {
  const E = require('../tests/medicion-escena.js');
  const Medir = require('../medicion/medir.js');
  const est = Medir.estacion();
  const escena = E.crearEscena({ est, caja: null });
  fs.mkdirSync(carpeta, { recursive: true });
  return E.camarasCalibracion(est, { k1: -0.12, k2: 0.03 }).slice(0, cuantas || 7).map((c, i) => {
    const archivo = path.join(carpeta, `calibracion-${i + 1}.png`);
    fs.writeFileSync(archivo, E.png(E.foto(escena, c, { muestreo: 1 })));
    return archivo;
  });
}

if (require.main === module) {
  if (process.argv.includes('--fotos')) {
    const c = generarFotos(path.join(__dirname, '..', 'medicion-fotos-demo'));
    generarFotosCalibracion(path.join(c, 'calibracion'));
    console.log('Fotos sintéticas en ' + c + ' (caja de 45 × 32 × 28 cm; en calibracion/, 7 fotos para "Calibrar cámara").');
  }
  const puerto = Number(process.env.PUERTO) || 8124;
  crearServidor().listen(puerto, () => console.log(`MedicionMX en http://localhost:${puerto}`));
}

module.exports = { crearServidor, generarFotos, generarFotosCalibracion };
