// Genera index.html (raíz, GitHub Pages) a partir de apps-script/Index.html.
//   npm run pagina            copia la pantalla
//   node scripts/pagina.js --revisar   falla si index.html no está al día (lo usa npm test)
'use strict';
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const ORIGEN = path.join(RAIZ, 'apps-script', 'Index.html');
const DESTINO = path.join(RAIZ, 'index.html');
const AVISO = '<!-- Generado con "npm run pagina" desde apps-script/Index.html. No editar aquí. -->\n';

// El aviso va después del DOCTYPE: si va antes, el navegador muestra la página en modo de compatibilidad.
const origen = fs.readFileSync(ORIGEN, 'utf8');
if (!origen.startsWith('<!DOCTYPE html>')) throw new Error('apps-script/Index.html debe empezar con <!DOCTYPE html>');
const esperado = origen.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + AVISO.trim());

if (process.argv.includes('--revisar')) {
  const actual = fs.existsSync(DESTINO) ? fs.readFileSync(DESTINO, 'utf8') : '';
  if (actual !== esperado) {
    console.error('index.html no coincide con apps-script/Index.html. Corre: npm run pagina');
    process.exit(1);
  }
  console.log('index.html está al día.');
} else {
  fs.writeFileSync(DESTINO, esperado);
  console.log('index.html generado desde apps-script/Index.html.');
}
