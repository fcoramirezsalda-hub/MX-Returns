// Copia la pantalla (apps-script/Index.html) a www/index.html para meterla en el APK.
// La app no lleva la URL /exec ni el código de acceso: se configuran en la PDA con el QR de configuración.
'use strict';
const fs = require('fs');
const path = require('path');
const origen = path.join(__dirname, '..', 'apps-script', 'Index.html');
const www = path.join(__dirname, 'www');
fs.mkdirSync(www, { recursive: true });
fs.copyFileSync(origen, path.join(www, 'index.html'));
console.log('www/index.html listo.');
