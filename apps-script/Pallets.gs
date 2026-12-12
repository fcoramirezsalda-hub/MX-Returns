// ---- Bloque 11: pallets de Shipping Factory y Shipping Lot ----
// Hay un pallet abierto por destino. Al subir una entrega, cada paquete de Factory o Lot queda en el pallet
// abierto de su destino (columna W de Registro). El operador decide a ojo cuándo está lleno y lo cierra
// (appCerrarPallet): se abre el siguiente y sus paquetes se copian a la hoja compartida con kinlu, que es la
// que abre el QR de la etiqueta. La pestaña Pallets de esta hoja guarda el estado de cada pallet.
const DESTINOS_PALLET=['Shipping Factory','Shipping Lot'];
const PALLETS_ENC=['Pallet','Destino','Estado','Apertura','Cierre','Cerró','Paquetes','Filas en la hoja compartida','Nota'];
const PAL={id:1,destino:2,estado:3,apertura:4,cierre:5,cerro:6,total:7,filas:8,nota:9};
const COMPARTIDA_ENC=['Pallet','Destino','Cierre del pallet','Guía','Paquetería','Recepción','ID'];

// ---- Hoja compartida (lector para todo kinlu) ----
// Una vez, desde el editor: configurarPallets('<ID de la hoja "Pallets Factory y Lot">'). La hoja la crea Francisco
// con su cuenta de kinlu y la comparte como editor con la cuenta que corre este script. El ID se guarda en
// Propiedades del script (PALLETS_HOJA), no en el código: el repositorio es público.
function configurarPallets(idHoja){
 soloEditor();
 const props=PropertiesService.getScriptProperties(),id=idHoja?String(idHoja).trim():props.getProperty('PALLETS_HOJA');
 const libro=SpreadsheetApp.openById(id); // falla si no existe o no está compartida con esta cuenta: no se guarda
 const h=libro.getSheetByName('Pallets')||libro.insertSheet('Pallets');
 if(!h.getRange(1,1).getDisplayValue())h.getRange(1,1,1,COMPARTIDA_ENC.length).setValues([COMPARTIDA_ENC]);
 props.setProperty('PALLETS_HOJA',id);props.setProperty('PALLETS_GID',String(h.getSheetId()));
 console.log('Los pallets cerrados se copian a la pestaña Pallets de: '+libro.getName());
 // Pallets que se cerraron antes de configurar la hoja: se copian ahora.
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const r=libroRetornos(),lista=leerPallets(hojaPallets(r));
  lista.filter(p=>p.estado==='Cerrado'&&!p.filas).forEach(p=>copiarACompartida(r,p,paquetesDePallet(r,p.id)));}
 finally{lock.releaseLock();}
 return libro.getName();
}
function enlacePallet(p){
 const props=PropertiesService.getScriptProperties(),id=props.getProperty('PALLETS_HOJA'),gid=props.getProperty('PALLETS_GID');
 return id&&p.filas?'https://docs.google.com/spreadsheets/d/'+id+'/edit#gid='+(gid||0)+'&range='+p.filas:'';
}
// Dentro del bloqueo. Copia juntos los paquetes del pallet a la hoja compartida y guarda el rango en Pallets.
// Si falla (sin permiso, hoja borrada), el pallet queda cerrado igual y se anota; se reintenta al pedir la etiqueta.
function copiarACompartida(libro,p,paquetes){
 const id=PropertiesService.getScriptProperties().getProperty('PALLETS_HOJA');
 if(!id||!paquetes.length)return '';
 const hp=hojaPallets(libro);
 try{
  const ext=SpreadsheetApp.openById(id),h=ext.getSheetByName('Pallets')||ext.insertSheet('Pallets');
  if(!h.getRange(1,1).getDisplayValue())h.getRange(1,1,1,COMPARTIDA_ENC.length).setValues([COMPARTIDA_ENC]);
  const f0=h.getLastRow()+1,n=paquetes.length,cierre=fechaTexto(p.cierre);
  h.getRange(f0,1,n,COMPARTIDA_ENC.length).setNumberFormat('@');
  h.getRange(f0,1,n,COMPARTIDA_ENC.length).setValues(paquetes.map(x=>[p.id,p.destino,cierre,x.guia,x.paqueteria,x.fecha,x.id]));
  p.filas='A'+f0+':G'+(f0+n-1);
  hp.getRange(p.fila,PAL.filas).setValue(p.filas);
  if(/^No se copió/.test(p.nota)){p.nota='';hp.getRange(p.fila,PAL.nota).setValue('');}
  return p.filas;
 }catch(err){
  p.nota='No se copió a la hoja compartida: '+textoLimpio(err&&err.message||err);
  hp.getRange(p.fila,PAL.nota).setValue(textoSeguro(p.nota));
  return '';
 }
}

// ---- Pestaña Pallets de la hoja de retornos ----
function hojaPallets(libro){
 let h=libro.getSheetByName('Pallets');
 if(!h){h=libro.insertSheet('Pallets');h.getRange(1,1,1,PALLETS_ENC.length).setValues([PALLETS_ENC]);}
 return h;
}
function leerPallets(h){
 const u=h.getLastRow();if(u<2)return [];
 return h.getRange(2,1,u-1,PALLETS_ENC.length).getValues().map((f,i)=>({fila:i+2,id:String(f[0]),destino:String(f[1]),estado:String(f[2]),
  apertura:f[3],cierre:f[4],cerro:String(f[5]),total:Number(f[6])||0,filas:String(f[7]),nota:String(f[8])})).filter(p=>/^P-\d{6}$/.test(p.id));
}
// Solo lectura: sin la pestaña Pallets (todavía no hay pallets) no se crea.
function listaPallets(libro){const h=libro.getSheetByName('Pallets');return h?leerPallets(h):[];}
const fechaTexto=v=>v instanceof Date?Utilities.formatDate(v,'America/Mexico_City','dd/MM/yyyy HH:mm'):String(v||'');
// Dentro del bloqueo. Siguiente ID P-000001 (uno solo para los dos destinos; no se reutiliza).
function abrirPallet(libro,destino,lista,operador){
 const h=hojaPallets(libro),props=PropertiesService.getScriptProperties();
 let n=Number(props.getProperty('ULTIMO_PALLET')||0);
 lista.forEach(p=>{n=Math.max(n,Number(p.id.slice(2)));});
 n++;props.setProperty('ULTIMO_PALLET',String(n));
 const p={id:'P-'+String(n).padStart(6,'0'),destino,estado:'Abierto',apertura:new Date(),cierre:'',cerro:'',total:0,filas:'',nota:'',fila:Math.max(2,h.getLastRow()+1)};
 h.getRange(p.fila,1,1,PALLETS_ENC.length).setValues([[p.id,destino,'Abierto',p.apertura,'','',0,'','']]);
 h.getRange(p.fila,PAL.apertura,1,2).setNumberFormat('dd/MM/yyyy HH:mm:ss');
 lista.push(p);
 registrarBitacora(libro,p.id,'','Pallet','','Abierto',operador||'',destino);
 return p;
}
// Dentro del bloqueo. El pallet abierto del destino; si no hay, lo abre.
function palletAbierto(libro,destino,lista,operador){
 return lista.find(p=>p.destino===destino&&p.estado==='Abierto')||abrirPallet(libro,destino,lista,operador);
}
// Paquetes de Registro que están en un pallet (columna W).
function paquetesDePallet(libro,id){
 const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h),out=[];
 if(u<2)return out;
 // La fecha se lee como valor y se formatea aquí: recién escrita, la hoja puede mostrarla sin formato ("Wed Dec 09").
 const fechas=h.getRange(2,COL.fecha,u-1,1).getValues();
 h.getRange(2,1,u-1,COL.pallet).getDisplayValues().forEach((f,i)=>{
  if(f[1]&&f[COL.pallet-1]===id)out.push({id:f[COL.id-1],guia:f[COL.guia-1],paqueteria:f[COL.paqueteria-1],
   fecha:fechas[i][0] instanceof Date?fechaTexto(fechas[i][0]):String(f[0]).slice(0,16)});
 });
 return out;
}
function cuentaPorPallet(libro){
 const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h),c={};
 if(u>=2)h.getRange(2,COL.pallet,u-1,1).getDisplayValues().forEach(r=>{if(r[0])c[r[0]]=(c[r[0]]||0)+1;});
 return c;
}
function vistaPallet(p,total){
 return {id:p.id,destino:p.destino,estado:p.estado,apertura:fechaTexto(p.apertura),cierre:fechaTexto(p.cierre),cerro:p.cerro,
  total:total===undefined?p.total:total,nota:p.nota,enlace:enlacePallet(p)};
}
// Pallets abiertos con su conteo actual, uno por destino (los destinos sin pallet abierto no aparecen:
// se abre con su primer paquete).
function palletsAbiertos(libro,lista){
 lista=lista||listaPallets(libro);
 const c=cuentaPorPallet(libro);
 return lista.filter(p=>p.estado==='Abierto').map(p=>vistaPallet(p,c[p.id]||0));
}

// ---- API ----
// Lista para la pantalla y la página de etiquetas: abiertos y los últimos cerrados (más reciente primero).
function appPallets(){
 const libro=libroRetornos(),lista=listaPallets(libro);
 return {abiertos:palletsAbiertos(libro,lista),cerrados:lista.filter(p=>p.estado==='Cerrado').reverse().slice(0,60).map(p=>vistaPallet(p))};
}
// Un pallet con sus paquetes, para imprimir la etiqueta y la lista. Si un pallet cerrado no se pudo copiar a la
// hoja compartida, se reintenta aquí.
function appPallet(id){
 id=String(id||'');if(!/^P-\d{6}$/.test(id))return {ok:false,error:'Pallet no válido'};
 const libro=libroRetornos();
 let p=listaPallets(libro).find(x=>x.id===id);
 if(!p)return {ok:false,error:'No existe el pallet '+id};
 const paquetes=paquetesDePallet(libro,id);
 if(p.estado==='Cerrado'&&!p.filas&&PropertiesService.getScriptProperties().getProperty('PALLETS_HOJA')){
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{p=leerPallets(hojaPallets(libro)).find(x=>x.id===id);if(!p.filas)copiarACompartida(libro,p,paquetes);}
  finally{lock.releaseLock();}
 }
 return Object.assign({ok:true},vistaPallet(p,p.estado==='Abierto'?paquetes.length:p.total),{paquetes});
}
// Cierra el pallet y abre el siguiente de su destino. Un reintento (o cerrar desde otro teléfono un pallet que
// ya se cerró) responde con el pallet ya cerrado y no abre otro.
function appCerrarPallet(id,operador){
 id=String(id||'');if(!/^P-\d{6}$/.test(id))return {ok:false,error:'Pallet no válido'};
 operador=textoLimpio(operador);if(!operador)return {ok:false,error:'Falta el operador'};
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const h=hojaPallets(libro),lista=leerPallets(h),p=lista.find(x=>x.id===id);
  if(!p)return {ok:false,error:'No existe el pallet '+id};
  if(p.estado==='Cerrado')return {ok:true,ya:true,cerrado:vistaPallet(p),pallets:palletsAbiertos(libro,lista)};
  const paquetes=paquetesDePallet(libro,id);
  if(!paquetes.length)return {ok:false,error:'El pallet '+id+' no tiene paquetes'};
  Object.assign(p,{estado:'Cerrado',cierre:new Date(),cerro:operador,total:paquetes.length});
  h.getRange(p.fila,PAL.estado).setValue('Cerrado');
  h.getRange(p.fila,PAL.cierre,1,3).setValues([[p.cierre,textoSeguro(operador),p.total]]);
  h.getRange(p.fila,PAL.cierre).setNumberFormat('dd/MM/yyyy HH:mm:ss');
  const nuevo=abrirPallet(libro,p.destino,lista,operador);
  registrarBitacora(libro,id,'','Pallet','Abierto','Cerrado',operador,p.destino+': '+p.total+' paquetes. Siguiente: '+nuevo.id);
  copiarACompartida(libro,p,paquetes);
  SpreadsheetApp.flush();
  return {ok:true,cerrado:vistaPallet(p),siguiente:nuevo.id,pallets:palletsAbiertos(libro,lista)};
 }finally{lock.releaseLock();}
}
// Dentro del bloqueo de appActualizar: el destinatario de un paquete cambió. Si su pallet sigue abierto, pasa al
// pallet abierto del nuevo destino (o a ninguno, si es BringGo). Si ya salió en un pallet cerrado, se queda en él:
// se anota en Bitácora y en el pallet, para corregir la lista impresa.
function moverDePallet(libro,h,fila,idR,guia,actual,dest,operador){
 const lista=leerPallets(hojaPallets(libro)),pp=actual?lista.find(x=>x.id===actual):null;
 if(pp&&pp.estado==='Cerrado'){
  const nota=(pp.nota?pp.nota+' · ':'')+'Corregir lista: '+idR+' ahora es '+(dest||'sin destinatario');
  hojaPallets(libro).getRange(pp.fila,PAL.nota).setValue(textoSeguro(nota));
  registrarBitacora(libro,idR,guia,'Pallet',actual,actual,operador,'Cambio de destinatario con el pallet cerrado: corregir la lista impresa');
  return {pallet:actual,aviso:'Este paquete salió en el pallet '+actual+', que ya está cerrado. Quedó anotado para corregir su lista.'};
 }
 const nuevo=DESTINOS_PALLET.includes(dest)?palletAbierto(libro,dest,lista,operador).id:'';
 if(nuevo!==actual){
  h.getRange(fila,COL.pallet).setValue(nuevo);
  registrarBitacora(libro,idR,guia,'Pallet',actual,nuevo,operador,'Cambio de destinatario');
 }
 return {pallet:nuevo};
}
