// Copia la pantalla de medición (carpeta medicion/ del repositorio) a www/ para meterla en el APK.
// Solo lo que usa la app: index.html, los .js y lib/ (no las pruebas ni los documentos).
'use strict';
const fs = require('fs');
const path = require('path');
const origen = path.join(__dirname, '..', 'medicion');
const www = path.join(__dirname, 'www');
fs.rmSync(www, { recursive: true, force: true });
function copiar(de, a) {
  fs.mkdirSync(a, { recursive: true });
  for (const n of fs.readdirSync(de)) {
    const p = path.join(de, n), q = path.join(a, n);
    if (fs.statSync(p).isDirectory()) copiar(p, q);
    else if (/\.(html|js|txt)$/.test(n) || n === 'LICENSE.txt') fs.copyFileSync(p, q);
  }
}
copiar(origen, www);
console.log('www/ listo con la pantalla de medición.');
