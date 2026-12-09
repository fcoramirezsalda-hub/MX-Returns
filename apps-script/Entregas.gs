// ---- Entregas: lo que trae un chofer (o un cliente) de una vez ----
// No hay pestaña de entregas: cada paquete guarda en Registro su entrega (U) y con qué llegó (V).
// El estado de cada entrega (abierta o cerrada) se guarda en Propiedades del script como ENTREGA_<id>.
// Abrir, cerrar y reabrir quedan en Bitácora. El conteo lo calcula siempre el servidor desde Registro.
const PREFIJO_ENTREGA='ENTREGA_';
// Las entregas cerradas hace más de estos días se borran de Propiedades (siguen en Registro y Bitácora).
const DIAS_ENTREGA_CERRADA=45;

function leerEntregaProp(id){
 if(!/^E-\d{6}$/.test(String(id||'')))return null;
 const t=PropertiesService.getScriptProperties().getProperty(PREFIJO_ENTREGA+id);
 if(!t)return null;try{return JSON.parse(t);}catch(err){return null;}
}
function guardarEntregaProp(e){PropertiesService.getScriptProperties().setProperty(PREFIJO_ENTREGA+e.id,JSON.stringify(e));}
function todasLasEntregas(){
 const p=PropertiesService.getScriptProperties().getProperties(),out=[];
 Object.keys(p).forEach(k=>{if(k.indexOf(PREFIJO_ENTREGA)===0)try{out.push(JSON.parse(p[k]));}catch(err){}});
 return out.sort((a,b)=>a.id<b.id?-1:1);
}
function limpiarEntregas(){
 const props=PropertiesService.getScriptProperties(),limite=Date.now()-DIAS_ENTREGA_CERRADA*864e5;
 todasLasEntregas().forEach(e=>{if(e.estado==='Cerrada'&&e.cierre&&new Date(e.cierre).getTime()<limite)props.deleteProperty(PREFIJO_ENTREGA+e.id);});
}
// Siguiente ID E-000001. Llamar dentro del bloqueo. No se reutiliza aunque se borre la entrega.
function siguienteEntrega(){
 const props=PropertiesService.getScriptProperties(),n=Number(props.getProperty('ULTIMA_ENTREGA')||0)+1;
 props.setProperty('ULTIMA_ENTREGA',String(n));
 return 'E-'+String(n).padStart(6,'0');
}
const horaMx=iso=>iso?Utilities.formatDate(new Date(iso),'America/Mexico_City','dd/MM/yyyy HH:mm'):'';
function vistaEntrega(e,conteo){
 return {id:e.id,operador:e.operador,paqueteria:e.paqueteria,entrego:e.entrego,estado:e.estado,
  apertura:horaMx(e.apertura),cierre:horaMx(e.cierre),declarado:e.declarado,diferencia:e.diferencia,conteo,
  fotos:(e.fotos||[]).length,sinFoto:!!e.sinFoto};
}
// Texto de la columna V de Registro: con qué llegó el paquete.
function llegoCon(e){return e.paqueteria+(e.entrego?' · '+e.entrego:'');}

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
// Resumen para Bitácora: "Total 3 (BringGo 1, Shipping Factory 1, Shipping Lot 1)".
function textoConteo(c){
 return 'Total '+c.total+' ('+DESTINATARIOS.map(d=>d+' '+c[d]).join(', ')+(c.sinDestinatario?', sin destinatario '+c.sinDestinatario:'')+')';
}

// ---- API ----
// paqueteria: una de OPCIONES (incluye "Cliente / RMA"). entrego: nombre opcional de quien lo trajo.
function appAbrirEntrega(operador,paqueteria,entrego){
 if(!OPCIONES.slice(0,-1).includes(paqueteria))return {ok:false,error:'Paquetería no válida'};
 if(!String(operador||'').trim())return {ok:false,error:'Falta el operador'};
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  limpiarEntregas();
  // En Propiedades se guarda el texto limpio; textoSeguro se aplica al escribirlo en la hoja.
  const e={id:siguienteEntrega(),operador:textoLimpio(operador),paqueteria,entrego:textoLimpio(entrego||''),estado:'Abierta',
   apertura:new Date().toISOString(),cierre:'',declarado:'',diferencia:''};
  guardarEntregaProp(e);
  registrarBitacora(libro,e.id,'','Entrega','','Abierta',operador,llegoCon(e));
  return Object.assign({ok:true},vistaEntrega(e,contarEntrega([],e.id)));
 }finally{lock.releaseLock();}
}
function appEntrega(id){
 const e=leerEntregaProp(id);if(!e)return {ok:false,error:'No existe la entrega '+id};
 return Object.assign({ok:true},vistaEntrega(e,conteoEntrega(libroRetornos(),id)));
}
// Para retomar una entrega abierta después de recargar la página o cambiar de teléfono.
function appEntregasAbiertas(){
 return todasLasEntregas().filter(e=>e.estado==='Abierta').map(e=>({id:e.id,operador:e.operador,paqueteria:e.paqueteria,entrego:e.entrego,apertura:horaMx(e.apertura)}));
}
// El total de la entrega es el que cuenta el sistema. sinGuardar: lecturas que la pantalla aún no guarda (debe ser 0).
// declarado (opcional, la pantalla no lo manda hoy): si llega y no coincide con lo escaneado, responde la diferencia
// y solo cierra con forzar=true.
function appCerrarEntrega(id,declarado,sinGuardar,operador,forzar){
 if(Number(sinGuardar)!==0||sinGuardar===null||sinGuardar===''||sinGuardar===undefined)
  return {ok:false,error:'Hay lecturas sin guardar en el teléfono. Espera a que se guarden o quítalas antes de cerrar.'};
 const conDeclarado=!(declarado===null||declarado===undefined||declarado===''),n=conDeclarado?Number(declarado):'';
 if(conDeclarado&&(!Number.isInteger(n)||n<0))return {ok:false,error:'El total declarado no es válido'};
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const e=leerEntregaProp(id);if(!e)return {ok:false,error:'No existe la entrega '+id};
  const conteo=conteoEntrega(libro,id);
  // Un reintento del cierre (se perdió la respuesta) devuelve el cierre ya hecho.
  if(e.estado==='Cerrada')return Object.assign({ok:true,yaCerrada:true},vistaEntrega(e,conteo));
  const diferencia=conDeclarado?n-conteo.total:'';
  if(conDeclarado&&diferencia!==0&&!forzar)return {ok:false,diferencia,declarado:n,conteo,id};
  Object.assign(e,{estado:'Cerrada',cierre:new Date().toISOString(),declarado:n,diferencia,cerro:textoLimpio(operador||'')});
  guardarEntregaProp(e);
  registrarBitacora(libro,id,'','Entrega','Abierta','Cerrada',operador,
   textoConteo(conteo)+(conDeclarado?'; declarado '+n+(diferencia?', diferencia '+diferencia+' confirmada':''):''));
  return Object.assign({ok:true},vistaEntrega(e,conteo));
 }finally{lock.releaseLock();}
}
function appReabrirEntrega(id,operador,motivo){
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const e=leerEntregaProp(id);if(!e)return {ok:false,error:'No existe la entrega '+id};
  if(e.estado!=='Cerrada')return Object.assign({ok:true},vistaEntrega(e,conteoEntrega(libro,id)));
  Object.assign(e,{estado:'Abierta',cierre:'',declarado:'',diferencia:'',cerro:''});
  guardarEntregaProp(e);
  registrarBitacora(libro,id,'','Entrega','Cerrada','Abierta',operador,motivo||'Reabierta');
  return Object.assign({ok:true},vistaEntrega(e,conteoEntrega(libro,id)));
 }finally{lock.releaseLock();}
}

// Cambiar la paquetería (o el nombre del cliente) de una entrega ABIERTA, por ejemplo si se tocó la equivocada.
// Actualiza la columna V ("Llegó con") de los paquetes ya escaneados de esa entrega; la columna C (paquetería
// de la guía) no cambia. Queda en Bitácora. Una entrega cerrada no se cambia: primero se reabre.
function appCambiarPaqueteria(id,paqueteria,entrego,operador){
 if(!OPCIONES.slice(0,-1).includes(paqueteria))return {ok:false,error:'Paquetería no válida'};
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const e=leerEntregaProp(id);if(!e)return {ok:false,error:'No existe la entrega '+id};
  if(e.estado!=='Abierta')return {ok:false,error:'La entrega '+id+' ya está cerrada'};
  const nuevoEntrego=paqueteria==='Cliente / RMA'?textoLimpio(entrego||''):'';
  const antes=llegoCon(e);
  if(e.paqueteria===paqueteria&&(e.entrego||'')===nuevoEntrego)return Object.assign({ok:true},vistaEntrega(e,conteoEntrega(libro,id)));
  e.paqueteria=paqueteria;e.entrego=nuevoEntrego;guardarEntregaProp(e);
  // Columna V de los paquetes de esta entrega: se escribe por tramos seguidos para no tocar otras filas.
  const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h);
  if(u>=2){
   const ents=h.getRange(2,COL.entrega,u-1,1).getDisplayValues(),valor=textoSeguro(llegoCon(e));
   let i=0;
   while(i<ents.length){
    if(ents[i][0]!==id){i++;continue;}
    let j=i;while(j<ents.length&&ents[j][0]===id)j++;
    h.getRange(i+2,COL.llego,j-i,1).setValues(Array.from({length:j-i},()=>[valor]));
    i=j;
   }
  }
  registrarBitacora(libro,id,'','Paquetería de la entrega',antes,llegoCon(e),operador,'Cambio antes de cerrar');
  return Object.assign({ok:true},vistaEntrega(e,conteoEntrega(libro,id)));
 }finally{lock.releaseLock();}
}

// ---- Foto de los paquetes recibidos (último paso de una entrega de paquetería) ----
// La carpeta de Drive se guarda en Propiedades del script (CARPETA_FOTOS), no en el código:
// el repositorio es público y las fotos muestran guías reales.
// Una vez: guardar CARPETA_FOTOS en Propiedades del script (Configuración del proyecto) y ejecutar configurarFotos()
// desde el editor. Revisa que la carpeta exista y hace que Google pida el permiso de Drive.
const FOTO_MAX_BASE64=10*1024*1024; // ≈7.5 MB. La pantalla manda la foto reducida (≈0.3 a 0.8 MB).
function configurarFotos(idCarpeta){
 soloEditor();
 const props=PropertiesService.getScriptProperties(),id=idCarpeta?String(idCarpeta).trim():props.getProperty('CARPETA_FOTOS');
 const nombre=DriveApp.getFolderById(id).getName(); // falla si la carpeta no existe o no hay permiso: no se guarda
 props.setProperty('CARPETA_FOTOS',id);
 console.log('Las fotos se guardan en la carpeta: '+nombre);return nombre;
}
// Ej. "2026-12-08 14-32 DHL E-000012.jpg". El ID evita nombres repetidos (dos entregas de DHL en el mismo minuto).
function nombreFoto(e,fecha,ext){
 return Utilities.formatDate(fecha,'America/Mexico_City','yyyy-MM-dd HH-mm')+' '+String(e.paqueteria).replace(/[\\/:*?"<>|]/g,'-')+' '+e.id+'.'+ext;
}
// base64: la foto (con o sin "data:image/jpeg;base64,"). rid: identificador de este envío; un reintento no duplica la foto.
function appFotoEntrega(id,base64,tipo,rid,operador){
 const e0=leerEntregaProp(id);if(!e0)return {ok:false,error:'No existe la entrega '+id};
 if(!/^image\/(jpeg|png)$/.test(String(tipo||'')))return {ok:false,error:'La foto debe ser JPG o PNG'};
 const b=String(base64||'').replace(/^data:[^,]*,/,'');
 if(!b||b.length>FOTO_MAX_BASE64||!/^[A-Za-z0-9+/]+={0,2}$/.test(b))return {ok:false,error:'La foto no es válida o es demasiado grande'};
 const r=/^[A-Za-z0-9][A-Za-z0-9-]{7,39}$/.test(String(rid||''))?String(rid):'';
 // Una sola foto por entrega: si ya hay una (reintento o segundo teléfono), se devuelve esa y no se sube otra.
 const ya=f=>(f.fotos||[])[0];
 if(ya(e0)){const f=ya(e0);return {ok:true,id,nombre:f.nombre,url:f.url,reintento:true};}
 const carpeta=PropertiesService.getScriptProperties().getProperty('CARPETA_FOTOS');
 if(!carpeta)return {ok:false,error:'Falta configurar la carpeta de fotos (configurarFotos en el editor de Apps Script).'};
 // Subir a Drive tarda; se hace fuera del bloqueo para no detener los escaneos de otros teléfonos.
 const nombre=nombreFoto(e0,new Date(),tipo==='image/png'?'png':'jpg');
 const archivo=DriveApp.getFolderById(carpeta).createFile(Utilities.newBlob(Utilities.base64Decode(b),tipo,nombre));
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const e=leerEntregaProp(id);
  // Otro teléfono subió la foto mientras esta subía: se tira la segunda y se devuelve la primera.
  if(ya(e)){archivo.setTrashed(true);const f=ya(e);return {ok:true,id,nombre:f.nombre,url:f.url,reintento:true};}
  e.fotos=[{rid:r,nombre,url:archivo.getUrl()}];delete e.sinFoto;
  guardarEntregaProp(e);
  registrarBitacora(libro,id,'','Foto','',archivo.getUrl(),operador,nombre);
  return {ok:true,id,nombre,url:archivo.getUrl()};
 }finally{lock.releaseLock();}
}
// Si no se puede tomar la foto (cámara dañada, etc.), queda anotado en Bitácora.
function appSinFotoEntrega(id,operador,motivo){
 const libro=libroRetornos(),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const e=leerEntregaProp(id);if(!e)return {ok:false,error:'No existe la entrega '+id};
  if(!e.sinFoto){e.sinFoto=true;guardarEntregaProp(e);registrarBitacora(libro,id,'','Foto','','Sin foto',operador,motivo||'');}
  return {ok:true,id};
 }finally{lock.releaseLock();}
}
