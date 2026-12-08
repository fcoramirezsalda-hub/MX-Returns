// ---- Entregas: lo que trae un chofer (o un cliente) de una vez ----
// Pestaña "Entregas", una fila por entrega. El script la crea si no existe.
// Cada escaneo guarda su entrega en Registro!U. El conteo lo calcula siempre el servidor.
const ENTREGAS='Entregas';
const ENT={id:1,operador:2,paqueteria:3,entrego:4,estado:5,apertura:6,cierre:7,bringgo:8,factory:9,lot:10,sinDestino:11,escaneados:12,declarado:13,diferencia:14,cerro:15};
const ENCABEZADO_ENTREGAS=['ID','Operador','Paquetería','Entregó','Estado','Apertura','Cierre','BringGo','Shipping Factory','Shipping Lot','Sin destinatario','Escaneados','Declarado','Diferencia','Cerró'];

function hojaEntregas(libro,crear){
 let h=libro.getSheetByName(ENTREGAS);
 if(!h&&crear)h=libro.insertSheet(ENTREGAS);
 if(h&&crear&&!h.getRange(1,1).getDisplayValue())h.getRange(1,1,1,ENCABEZADO_ENTREGAS.length).setValues([ENCABEZADO_ENTREGAS]);
 return h;
}
function ultimaFilaEntregas(h){
 const v=h.getRange(1,ENT.id,h.getMaxRows(),1).getDisplayValues();
 for(let i=v.length-1;i>=0;i--)if(v[i][0])return i+1;
 return 1;
}
function filaEntrega(h,id){
 if(!h||!id)return 0;const u=ultimaFilaEntregas(h);if(u<2)return 0;
 const v=h.getRange(2,ENT.id,u-1,1).getDisplayValues();
 for(let i=v.length-1;i>=0;i--)if(v[i][0]===id)return i+2;
 return 0;
}
// Siguiente ID E-000001. Llamar dentro del bloqueo. Igual que siguienteId: no reutiliza IDs borrados.
function siguienteEntrega(h){
 const props=PropertiesService.getScriptProperties(),u=ultimaFilaEntregas(h);let max=Number(props.getProperty('ULTIMA_ENTREGA')||0);
 if(u>=2)h.getRange(2,ENT.id,u-1,1).getDisplayValues().forEach(r=>{const m=/^E-(\d+)$/.exec(r[0]);if(m)max=Math.max(max,Number(m[1]));});
 props.setProperty('ULTIMA_ENTREGA',String(max+1));
 return 'E-'+String(max+1).padStart(6,'0');
}
function leerEntrega(h,fila){
 const f=h.getRange(fila,1,1,ENCABEZADO_ENTREGAS.length).getDisplayValues()[0];
 return {id:f[ENT.id-1],operador:f[ENT.operador-1],paqueteria:f[ENT.paqueteria-1],entrego:f[ENT.entrego-1],estado:f[ENT.estado-1],
  apertura:f[ENT.apertura-1],cierre:f[ENT.cierre-1],declarado:f[ENT.declarado-1]===''?'':Number(f[ENT.declarado-1]),
  diferencia:f[ENT.diferencia-1]===''?'':Number(f[ENT.diferencia-1])};
}

// ---- Conteo ----
// filas: filas de Registro leídas desde la columna A (al menos hasta COL.entrega).
function contarEntrega(filas,id){
 const c={'BringGo':0,'Shipping Factory':0,'Shipping Lot':0,sinDestinatario:0,total:0};
 if(!id)return c;
 filas.forEach(f=>{if(!f[1]||f[COL.entrega-1]!==id)return;
  const d=f[COL.destinatario-1];if(DESTINATARIOS.includes(d))c[d]++;else c.sinDestinatario++;c.total++;});
 return c;
}
function conteoEntrega(libro,id){
 const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h);
 return contarEntrega(u>=2?h.getRange(2,1,u-1,COL.entrega).getDisplayValues():[],id);
}
// Una entrega cerrada guarda su conteo; si después se corrige un destinatario, se vuelve a escribir.
function guardarConteo(he,fila,c){
 he.getRange(fila,ENT.bringgo,1,5).setValues([[c['BringGo'],c['Shipping Factory'],c['Shipping Lot'],c.sinDestinatario,c.total]]);
}

// ---- API ----
// paqueteria: una de OPCIONES (incluye "Cliente / RMA"). entrego: nombre opcional de quien lo trajo.
function appAbrirEntrega(operador,paqueteria,entrego){
 if(!OPCIONES.slice(0,-1).includes(paqueteria))return {ok:false,error:'Paquetería no válida'};
 if(!String(operador||'').trim())return {ok:false,error:'Falta el operador'};
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const h=hojaEntregas(libro,true),id=siguienteEntrega(h),ahora=new Date(),fila=ultimaFilaEntregas(h)+1;
  if(fila>h.getMaxRows())h.insertRowsAfter(h.getMaxRows(),100);
  h.getRange(fila,1,1,ENT.apertura).setValues([[id,textoSeguro(operador),paqueteria,textoSeguro(entrego||''),'Abierta',ahora]]);
  h.getRange(fila,ENT.apertura).setNumberFormat('dd/MM/yyyy HH:mm:ss');
  registrarBitacora(libro,id,'','Entrega','','Abierta',operador,paqueteria+(entrego?' · '+entrego:''));
  SpreadsheetApp.flush();
  return {ok:true,id,operador:textoSeguro(operador),paqueteria,entrego:textoSeguro(entrego||''),estado:'Abierta',conteo:contarEntrega([],id)};
 }finally{lock.releaseLock();}
}
function appEntrega(id){
 const libro=libroRetornos(),h=hojaEntregas(libro,false),fila=filaEntrega(h,id);
 if(!fila)return {ok:false,error:'No existe la entrega '+id};
 return Object.assign({ok:true},leerEntrega(h,fila),{conteo:conteoEntrega(libro,id)});
}
// Para retomar una entrega abierta después de recargar la página o cambiar de teléfono.
function appEntregasAbiertas(){
 const h=hojaEntregas(libroRetornos(),false);if(!h)return [];
 const u=ultimaFilaEntregas(h),out=[];if(u<2)return out;
 h.getRange(2,1,u-1,ENT.apertura).getDisplayValues().forEach(f=>{if(f[ENT.estado-1]==='Abierta')
  out.push({id:f[ENT.id-1],operador:f[ENT.operador-1],paqueteria:f[ENT.paqueteria-1],entrego:f[ENT.entrego-1],apertura:f[ENT.apertura-1]});});
 return out;
}
// El total de la entrega es el que cuenta el sistema (Escaneados). sinGuardar: lecturas que la pantalla aún no guarda (debe ser 0).
// declarado (opcional, la pantalla no lo manda hoy): si llega y no coincide con lo escaneado, responde la diferencia
// y solo cierra con forzar=true. Sin declarado, Declarado y Diferencia quedan vacíos.
function appCerrarEntrega(id,declarado,sinGuardar,operador,forzar){
 if(Number(sinGuardar)!==0||sinGuardar===null||sinGuardar===''||sinGuardar===undefined)
  return {ok:false,error:'Hay lecturas sin guardar en el teléfono. Espera a que se guarden o quítalas antes de cerrar.'};
 const conDeclarado=!(declarado===null||declarado===undefined||declarado===''),n=conDeclarado?Number(declarado):'';
 if(conDeclarado&&(!Number.isInteger(n)||n<0))return {ok:false,error:'El total declarado no es válido'};
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const h=hojaEntregas(libro,false),fila=filaEntrega(h,id);
  if(!fila)return {ok:false,error:'No existe la entrega '+id};
  const e=leerEntrega(h,fila),conteo=conteoEntrega(libro,id);
  // Un reintento del cierre (se perdió la respuesta) devuelve el cierre ya hecho.
  if(e.estado==='Cerrada')return {ok:true,yaCerrada:true,id,conteo,declarado:e.declarado,diferencia:e.diferencia};
  const diferencia=conDeclarado?n-conteo.total:'';
  if(conDeclarado&&diferencia!==0&&!forzar)return {ok:false,diferencia,declarado:n,conteo,id};
  h.getRange(fila,ENT.estado).setValue('Cerrada');
  h.getRange(fila,ENT.cierre).setValue(new Date()).setNumberFormat('dd/MM/yyyy HH:mm:ss');
  guardarConteo(h,fila,conteo);
  h.getRange(fila,ENT.declarado,1,3).setValues([[n,diferencia,textoSeguro(operador||'')]]);
  registrarBitacora(libro,id,'','Entrega','Abierta','Cerrada',operador,(conDeclarado?'Declarado '+n+', escaneados ':'Escaneados ')+conteo.total+(diferencia?'; diferencia '+diferencia+' confirmada':''));
  SpreadsheetApp.flush();
  return {ok:true,id,conteo,declarado:n,diferencia};
 }finally{lock.releaseLock();}
}
function appReabrirEntrega(id,operador,motivo){
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const h=hojaEntregas(libro,false),fila=filaEntrega(h,id);
  if(!fila)return {ok:false,error:'No existe la entrega '+id};
  const e=leerEntrega(h,fila);
  if(e.estado!=='Cerrada')return {ok:true,id,estado:e.estado,conteo:conteoEntrega(libro,id)};
  h.getRange(fila,ENT.estado).setValue('Abierta');
  h.getRange(fila,ENT.cierre,1,ENT.cerro-ENT.cierre+1).clearContent();
  registrarBitacora(libro,id,'','Entrega','Cerrada','Abierta',operador,(motivo||'Reabierta')+(e.declarado===''?'':' (antes: declarado '+e.declarado+', diferencia '+e.diferencia+')'));
  SpreadsheetApp.flush();
  return {ok:true,id,estado:'Abierta',conteo:conteoEntrega(libro,id)};
 }finally{lock.releaseLock();}
}
