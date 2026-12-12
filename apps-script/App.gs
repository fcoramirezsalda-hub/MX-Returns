// App de registro de retornos para PDA. Se publica como aplicación web (Implementar > Nueva implementación > Aplicación web).
const DESTINATARIOS=['BringGo','Shipping Factory','Shipping Lot'];

// ---- Acceso ----
// El código de acceso se guarda en Propiedades del script (no en el código ni en GitHub).
// Ejecutar configurarAcceso() una vez: crea el código y lo muestra en el registro de ejecución.
// Las funciones de mantenimiento solo corren desde el editor de Apps Script: en la app web (acceso
// "Cualquier persona") Session.getActiveUser() está vacío, así que nadie las puede llamar desde el navegador.
function soloEditor(){if(!Session.getActiveUser().getEmail())throw new Error('Esta función solo se ejecuta desde el editor de Apps Script.');}
function configurarAcceso(){
 soloEditor();
 const props=PropertiesService.getScriptProperties();let k=props.getProperty('TOKEN_APP');
 if(!k){k=Utilities.getUuid().replace(/-/g,'').slice(0,12).toUpperCase();props.setProperty('TOKEN_APP',k);}
 console.log('Código de acceso: '+k);return k;
}
function codigoValido(k){
 const t=PropertiesService.getScriptProperties().getProperty('TOKEN_APP');
 return !!t&&String(k||'').trim().toUpperCase()===String(t).trim().toUpperCase();
}
function doGet(e){
 if(!codigoValido(e&&e.parameter&&e.parameter.k))
  return HtmlService.createHtmlOutput('<p style="font-family:Arial;padding:20px">Acceso restringido. Abre el enlace con el código de acceso.</p>').setTitle('Retornos BringGo');
 return HtmlService.createTemplateFromFile('Index').evaluate()
  .setTitle('Retornos BringGo')
  .addMetaTag('viewport','width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
  .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
// API para la página publicada fuera de Apps Script (GitHub Pages), donde sí hay cámara en vivo.
// Recibe {k, fn, args} como texto JSON y responde {ok, r} o {ok:false, error}.
// Solo las funciones que usa la pantalla actual (Bloque 8). Las del flujo anterior (escanear una por una,
// abrir/cerrar/reabrir entregas, racks y bolsas) se quitaron el 10/12/2026.
// Bloque 11: pallets de Shipping Factory y Shipping Lot (Pallets.gs).
const API_PERMITIDAS=['appInicio','appActualizar','appPendientes','appSubirEntrega','appPallets','appPallet','appCerrarPallet'];
function doPost(e){
 const json=o=>ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
 let pedido;
 try{pedido=JSON.parse(e&&e.postData&&e.postData.contents||'{}');}catch(err){return json({ok:false,error:'Solicitud inválida'});}
 if(!pedido||typeof pedido!=='object'||Array.isArray(pedido))return json({ok:false,error:'Solicitud inválida'});
 if(!codigoValido(pedido.k))return json({ok:false,error:'Código de acceso incorrecto',acceso:false});
 const f=API_PERMITIDAS.includes(pedido.fn)?globalThis[pedido.fn]:null;
 if(!f)return json({ok:false,error:'Función no permitida'});
 try{return json({ok:true,r:f.apply(null,Array.isArray(pedido.args)?pedido.args:[])});}
 catch(err){return json({ok:false,error:String(err&&err.message||err)});}
}
function libroRetornos(){return SpreadsheetApp.openById(RETORNOS_ID);}
// ---- Datos iniciales ----
// Una sola llamada al abrir la app: lo que usa la pantalla y las claves de las guías registradas en los
// últimos DIAS_CLAVES días (para marcar duplicados en el teléfono sin preguntar al servidor). El servidor
// vuelve a revisar contra todo Registro al subir. Catálogos se lee una sola vez (A = destinatarios, I = operadores).
function appInicio(){
 const libro=libroRetornos(),c=libro.getSheetByName('Catálogos'),n=Math.max(1,c.getLastRow()-1);
 const v=c.getRange(2,1,n,9).getDisplayValues(),col=i=>v.map(r=>r[i]).filter(String);
 return {operadores:col(8),destinatarios:col(0),paqueterias:OPCIONES.slice(0,-1),claves:clavesRegistradas(libro),pallets:palletsAbiertos(libro)};
}
function encabezadoRegistro(h,col,texto){if(!h.getRange(1,col).getDisplayValue())h.getRange(1,col).setValue(texto);}

// ---- Cambios a un paquete ya registrado ----
// cambios: {destinatario, paqueteria, forzar}. Rack, tipo y bolsa (flujo anterior) ya no se cambian desde la app.
function appActualizar(id,cambios,operador){
 cambios=Object.assign({},cambios||{});
 // null significa "sin cambio", no "vaciar".
 ['destinatario','paqueteria'].forEach(c=>{if(cambios[c]===null)delete cambios[c];});
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 let reentrenar=false;
 try{
  const h=libro.getSheetByName('Registro'),fila=filaDeId(h,id);
  if(!fila)return {ok:false,error:'No se encontró el registro '+id};
  const actual=h.getRange(fila,1,1,COL.pallet).getDisplayValues()[0],g=actual[COL.guia-1],entrega=actual[COL.entrega-1];
  const out={ok:true,id};
  if(cambios.paqueteria){
   const p=cambios.paqueteria;
   if(!OPCIONES.slice(0,-1).includes(p))return {ok:false,error:'Paquetería no válida'};
   const d=cargarDatos(libro),formato=paqueteriasPorFormato(g,d);
   if(formato.length&&!formato.includes(p)&&!cambios.forzar)return {ok:false,conflicto:true,formato,id};
   h.getRange(fila,COL.paqueteria).setValue(p);
   h.getRange(fila,COL.metodo).setValue(formato.length&&!formato.includes(p)?'Confirmación manual (app) contra formato '+formato.join('/'):'Confirmación manual (app)');
   h.getRange(fila,COL.confianza,1,2).setValues([[1,'Confirmado']]);
   registrarBitacora(libro,id,g,'Paquetería',actual[COL.paqueteria-1],p,operador,cambios.forzar?'Confirmada contra el formato de la guía':'Confirmación en app');
   aprender(libro,g,p);out.paqueteria=p;out.estado='Confirmado';reentrenar=true;
  }
  if(cambios.destinatario!==undefined){
   const dest=cambios.destinatario;
   if(dest&&!DESTINATARIOS.includes(dest))return {ok:false,error:'Destinatario no válido'};
   if(dest!==actual[COL.destinatario-1]){
    registrarBitacora(libro,id,g,'Destinatario',actual[COL.destinatario-1],dest,operador,'Cambio en app');
    h.getRange(fila,COL.destinatario).setValue(dest);
    Object.assign(out,moverDePallet(libro,h,fila,id,g,actual[COL.pallet-1],dest,operador));
   }
   out.destinatario=dest;
  }
  SpreadsheetApp.flush();
  // El conteo de la entrega cambia si cambió el destinatario.
  if(entrega){out.entrega=entrega;out.conteo=conteoEntrega(libro,entrega);}
  return out;
 }finally{lock.releaseLock();if(reentrenar)programarReentreno();}
}
function filaDeId(h,id){
 const u=ultimaFilaGuia(h);if(u<2)return 0;
 const v=h.getRange(2,COL.id,u-1,1).getDisplayValues();
 for(let i=v.length-1;i>=0;i--)if(v[i][0]===id)return i+2;
 return 0;
}

// ---- Pendientes de paquetería (Pendiente, Inferido o Conflicto) ----
function appPendientes(){
 const libro=libroRetornos(),h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h),out=[];
 if(u<2)return out;
 const d=cargarDatos(libro);
 const v=h.getRange(2,1,u-1,COL.origen).getDisplayValues();
 for(let i=v.length-1;i>=0&&out.length<50;i--){
  const f=v[i],est=f[COL.estado-1];
  if(!['Pendiente','Inferido','Conflicto'].includes(est))continue;
  let sugerencia=f[COL.paqueteria-1]!=='Por identificar'?f[COL.paqueteria-1]:'';
  if(!sugerencia&&d.modelo){const ml=predecirML(normalizar(f[1]),d.modelo);if(ml.puntaje>=0.5&&ml.carrier!=='Por identificar')sugerencia=ml.carrier;}
  out.push({id:f[COL.id-1],guia:f[1],fecha:f[0],paqueteria:f[COL.paqueteria-1],estado:est,sugerencia,metodo:f[COL.metodo-1],
   destinatario:f[COL.destinatario-1],formato:paqueteriasPorFormato(f[1],d)});
 }
 return out;
}
