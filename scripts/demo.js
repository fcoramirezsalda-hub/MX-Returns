// App completa en http://localhost:8123 con datos inventados: la pantalla real (apps-script/Index.html)
// habla con el servidor real (apps-script/*.gs) que corre sobre la hoja simulada.
// /hoja muestra lo que se guardó. Correr con: npm run demo
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { crearEntorno } = require('../tests/hoja-simulada');

const RAIZ = path.join(__dirname, '..');

// Sustituye google.script.run: cada llamada de la pantalla se manda a /api y se ejecuta en el servidor simulado.
const PUENTE = `<script>
(function(){
 function corredor(ok,ko){return new Proxy({},{get:function(_,fn){
  if(fn==='withSuccessHandler')return function(f){return corredor(f,ko);};
  if(fn==='withFailureHandler')return function(f){return corredor(ok,f);};
  return function(){var args=[].slice.call(arguments);
   fetch('/api',{method:'POST',body:JSON.stringify({fn:fn,args:args})}).then(function(r){return r.json();})
    .then(function(j){if(j.ok){ok&&ok(j.r);}else{ko&&ko(new Error(j.error));}})
    .catch(function(e){ko&&ko(e);});};}});}
 window.google={script:{run:corredor()}};
})();
</script>`;

function tablaHtml(nombre, filas) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<h2>${esc(nombre)}</h2><table>${filas.map((f, i) => `<tr>${f.map(c => i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</table>`;
}

function crearServidor(opciones = {}) {
  const entorno = opciones.entorno || crearEntorno();
  const servidor = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api') {
      let cuerpo = '';
      req.on('data', d => { cuerpo += d; });
      req.on('end', () => {
        let respuesta;
        try {
          const { fn, args } = JSON.parse(cuerpo || '{}');
          respuesta = entorno.api(fn, ...(args || []));
        } catch (e) { respuesta = { ok: false, error: String(e.message || e) }; }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(respuesta));
      });
      return;
    }
    if (req.url === '/hoja') {
      const pestañas = ['Registro', 'Entregas', 'Bolsas', 'Duplicados', 'Bitácora']
        .filter(n => entorno.hojas[n] && entorno.hojas[n].getLastRow())
        .map(n => tablaHtml(n, entorno.filas(n).map(f => f.slice(0, entorno.hojas[n].datos[0].length || 19))));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><meta charset="utf-8"><title>Hoja simulada</title>
<style>body{font-family:Arial;font-size:13px;margin:16px}table{border-collapse:collapse;margin-bottom:24px}td,th{border:1px solid #ccc;padding:3px 6px;white-space:nowrap}th{background:#eee}</style>
<p>Datos inventados en memoria. Se borran al detener la demo. <a href="/">Volver a la app</a></p>${pestañas.join('')}`);
      return;
    }
    if (req.url === '/' || req.url.startsWith('/?')) {
      const html = fs.readFileSync(path.join(RAIZ, 'apps-script', 'Index.html'), 'utf8').replace('<script>', PUENTE + '<script>');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    res.writeHead(404); res.end('No encontrado');
  });
  return { servidor, entorno };
}

if (require.main === module) {
  const puerto = Number(process.env.PUERTO || 8123);
  crearServidor().servidor.listen(puerto, () => {
    console.log(`Demo en http://localhost:${puerto}  (lo guardado: http://localhost:${puerto}/hoja)`);
    console.log('Datos inventados en memoria; se borran al detener con Ctrl+C.');
  });
}

module.exports = { crearServidor };
