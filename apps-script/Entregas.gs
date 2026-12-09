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

// ---- Bloque 8: la entrega completa se sube de una vez al terminar ----
// El teléfono junta los escaneos (sin esperar al servidor) y, al terminar, manda en una sola llamada:
// p = {rid, operador, paqueteria, entrego, inicio, lecturas:[{rid, raw, destinatario, hora}],
//      foto:{base64, tipo} | null, sinFoto:'motivo' | null, reportes:[{raw, nota}]}
// El rid de la subida hace que un reintento (se perdió la respuesta) no cree otra entrega ni filas repetidas.
// El servidor identifica la paquetería, revisa duplicados contra Registro, asigna IDs, escribe todas las
// filas en pocas escrituras, guarda la foto en Drive y cierra la entrega. El conteo oficial es el suyo.
const SUBIDA_MAX_LECTURAS=600;
function ridValido(r){return /^[A-Za-z0-9][A-Za-z0-9-]{7,39}$/.test(String(r||''))?String(r):'';}
function appSubirEntrega(p){
 p=p&&typeof p==='object'?p:{};
 const rid=ridValido(p.rid);if(!rid)return {ok:false,error:'Falta el identificador de la subida'};
 if(!OPCIONES.slice(0,-1).includes(p.paqueteria))return {ok:false,error:'Paquetería no válida'};
 const operador=textoLimpio(p.operador);if(!operador)return {ok:false,error:'Falta el operador'};
 const lecturas=Array.isArray(p.lecturas)?p.lecturas:[];
 if(lecturas.length>SUBIDA_MAX_LECTURAS)return {ok:false,error:'Demasiadas lecturas en una entrega ('+lecturas.length+')'};
 const conFoto=!!(p.foto&&p.foto.base64);
 if(!conFoto&&(p.sinFoto===null||p.sinFoto===undefined))return {ok:false,error:'Falta la foto de los paquetes'};
 let b64='',tipo='';
 if(conFoto){
  tipo=String(p.foto.tipo||'image/jpeg');
  if(!/^image\/(jpeg|png)$/.test(tipo))return {ok:false,error:'La foto debe ser JPG o PNG'};
  b64=String(p.foto.base64).replace(/^data:[^,]*,/,'');
  if(b64.length>FOTO_MAX_BASE64||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))return {ok:false,error:'La foto no es válida o es demasiado grande'};
 }
 const libro=libroRetornos(),props=PropertiesService.getScriptProperties(),claveSubida='SUBIDA_'+rid;
 const conLock=fn=>{const lock=LockService.getScriptLock();lock.waitLock(30000);try{return fn();}finally{lock.releaseLock();}};
 // 1) ID de la entrega (bloqueo corto). Un reintento con el mismo rid usa el mismo ID.
 const id=conLock(()=>{
  let x=props.getProperty(claveSubida);
  if(!x){
   limpiarEntregas();x=siguienteEntrega();
   guardarEntregaProp({id:x,operador,paqueteria:p.paqueteria,entrego:p.paqueteria==='Cliente / RMA'?textoLimpio(p.entrego||''):'',
    estado:'Subiendo',apertura:fechaValida(p.inicio).toISOString(),cierre:'',declarado:'',diferencia:'',rid});
   props.setProperty(claveSubida,x);
  }
  return x;
 });
 let e=leerEntregaProp(id);
 if(e&&e.estado==='Cerrada')return resumenSubida(libro,e,null,true);
 // 2) Foto a Drive, fuera del bloqueo (tarda). Si ya se guardó en un intento anterior, no se sube otra.
 if(conFoto&&!(e.fotos||[]).length){
  const carpeta=props.getProperty('CARPETA_FOTOS');
  if(!carpeta)return {ok:false,error:'Falta configurar la carpeta de fotos (configurarFotos en el editor de Apps Script).'};
  const nombre=nombreFoto(e,new Date(),tipo==='image/png'?'png':'jpg');
  const archivo=DriveApp.getFolderById(carpeta).createFile(Utilities.newBlob(Utilities.base64Decode(b64),tipo,nombre));
  e=conLock(()=>{const x=leerEntregaProp(id);
   if((x.fotos||[]).length){archivo.setTrashed(true);return x;}
   x.fotos=[{rid,nombre,url:archivo.getUrl()}];guardarEntregaProp(x);return x;});
 }
 // 3) Identificar cada guía (solo lee; fuera del bloqueo).
 const d=cargarDatos(libro);
 const items=lecturas.map(l=>{
  l=l&&typeof l==='object'?l:{};
  const lectura=String(l.raw||''),g=unaSolaGuia(normalizar(lectura));
  if(!g||ETIQUETA_SF.test(g))return null;
  const res=identificar(g,d),est=estadoDe(res);
  let sugerencia='';
  if(est.estado!=='Confirmado'&&d.modelo){const ml=predecirML(g,d.modelo);if(ml&&ml.puntaje>=0.5&&ml.carrier!=='Por identificar')sugerencia=ml.carrier;}
  return {g,lectura,rid:ridValido(l.rid),destinatario:DESTINATARIOS.includes(l.destinatario)?l.destinatario:'',
   hora:fechaValida(l.hora),res,est,sugerencia,sugerenciaDestino:sugerirDestinatario(g,d),formato:paqueteriasPorFormato(g,d)};
 }).filter(Boolean);
 // 4) Escribir y cerrar, dentro del bloqueo.
 return conLock(()=>{
  e=leerEntregaProp(id);
  if(e.estado==='Cerrada')return resumenSubida(libro,e,null,true);
  const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h);
  const filas=u>=2?h.getRange(2,1,u-1,COL.llego).getDisplayValues():[];
  const porRid={},porClave={};
  filas.forEach((f,i)=>{if(f[COL.rid-1])porRid[f[COL.rid-1]]=i;if(f[1]){const k=llaveDuplicado(f[1]);if(!(k in porClave))porClave[k]=i;}});
  let max=Number(props.getProperty('ULTIMO_ID')||0);
  filas.forEach(f=>{const m=/^R-(\d+)$/.exec(f[COL.id-1]);if(m)max=Math.max(max,Number(m[1]));});
  const llego=textoSeguro(llegoCon(e)),nuevas=[],paquetes=[],dups=[];
  items.forEach(it=>{
   if(it.rid&&it.rid in porRid){const f=filas[porRid[it.rid]];paquetes.push(paqueteDeFila(f,porRid[it.rid]+2,d));return;}
   const k=llaveDuplicado(it.g);
   if(k in porClave){
    const i=porClave[k],f=i<filas.length?filas[i]:nuevas[i-filas.length];
    const original={id:f[COL.id-1],fila:i+2,fecha:String(f[0]).slice(0,10),paqueteria:f[2],entrega:f[COL.entrega-1]};
    paquetes.push({tipo:'duplicado',guia:it.g,lectura:it.lectura,clave:k,original});dups.push({it,k,original});return;
   }
   max++;const idR='R-'+String(max).padStart(6,'0'),fila=new Array(COL.llego).fill('');
   fila[COL.fecha-1]=it.hora;fila[COL.guia-1]=it.g;fila[COL.paqueteria-1]=it.res.carrier;fila[COL.operador-1]=textoSeguro(operador);
   fila[COL.metodo-1]=it.res.metodo;fila[COL.id-1]=idR;fila[COL.destinatario-1]=it.destinatario;fila[COL.lectura-1]=it.lectura;
   fila[COL.confianza-1]=it.est.confianza;fila[COL.estado-1]=it.est.estado;fila[COL.origen-1]='PDA';fila[COL.rid-1]=it.rid;
   fila[COL.entrega-1]=id;fila[COL.llego-1]=llego;
   porClave[k]=filas.length+nuevas.length;if(it.rid)porRid[it.rid]=filas.length+nuevas.length;
   nuevas.push(fila);
   paquetes.push({tipo:'registrado',id:idR,fila:u+nuevas.length,guia:it.g,paqueteria:it.res.carrier,metodo:it.res.metodo,
    estado:it.est.estado,confianza:it.est.confianza,sugerencia:it.sugerencia,destinatario:it.destinatario,
    sugerenciaDestino:it.sugerenciaDestino,formato:it.formato,
    fecha:Utilities.formatDate(it.hora,'America/Mexico_City','HH:mm:ss')});
  });
  if(nuevas.length){
   const f0=u+1,n=nuevas.length;
   if(f0+n-1>h.getMaxRows())h.insertRowsAfter(h.getMaxRows(),Math.max(200,n));
   encabezadoRegistro(h,COL.rid,'ID de lectura');encabezadoRegistro(h,COL.entrega,'Entrega');encabezadoRegistro(h,COL.llego,'Llegó con');
   // Pocas escrituras para todas las filas. D, G, I y P (fórmulas) no se tocan: se escribe por tramos.
   const tramo=(c1,c2)=>nuevas.map(f=>f.slice(c1-1,c2));
   h.getRange(f0,COL.fecha,n,1).setNumberFormat('dd/MM/yyyy HH:mm:ss');
   h.getRange(f0,COL.guia,n,1).setNumberFormat('@');h.getRange(f0,COL.lectura,n,1).setNumberFormat('@');h.getRange(f0,COL.rid,n,1).setNumberFormat('@');
   h.getRange(f0,COL.fecha,n,3).setValues(tramo(COL.fecha,COL.paqueteria));
   h.getRange(f0,COL.operador,n,1).setValues(tramo(COL.operador,COL.operador));
   h.getRange(f0,COL.metodo,n,1).setValues(tramo(COL.metodo,COL.metodo));
   h.getRange(f0,COL.rack,n,COL.lectura-COL.rack+1).setValues(tramo(COL.rack,COL.lectura));
   h.getRange(f0,COL.confianza,n,COL.llego-COL.confianza+1).setValues(tramo(COL.confianza,COL.llego));
   props.setProperty('ULTIMO_ID',String(max));
   // El 09/12/2026 tres entregas quedaron sin fecha en A (y sin mes en D) sin causa clara: se revisa y, si falta, se reescribe.
   SpreadsheetApp.flush();
   const sinFecha=h.getRange(f0,COL.fecha,n,1).getValues().filter(r=>!(r[0] instanceof Date)).length;
   if(sinFecha){
    h.getRange(f0,COL.fecha,n,1).setValues(nuevas.map(f=>[f[COL.fecha-1] instanceof Date?f[COL.fecha-1]:new Date()]));
    registrarBitacora(libro,id,'','Fecha','','Reescrita',operador,sinFecha+' filas quedaron sin fecha al subir; se volvió a escribir la hora de escaneo');
   }
  }
  const conteo=contarEntrega(filas.concat(nuevas),id);
  Object.assign(e,{estado:'Cerrada',cierre:new Date().toISOString(),cerro:operador});
  if(!conFoto&&!(e.fotos||[]).length)e.sinFoto=true;
  guardarEntregaProp(e);
  // Duplicados: los que el operador reportó con nota y los que el servidor encontró al subir.
  const notas={};(Array.isArray(p.reportes)?p.reportes:[]).forEach(r=>{if(r&&r.raw)notas[llaveDuplicado(unaSolaGuia(normalizar(r.raw)))]=textoLimpio(r.nota||'');});
  const hd=libro.getSheetByName('Duplicados');
  Object.keys(notas).forEach(k=>{if(!dups.some(x=>x.k===k)&&k in porClave){const i=porClave[k],f=i<filas.length?filas[i]:nuevas[i-filas.length];
   dups.push({it:{g:k,lectura:k},k,original:{id:f[COL.id-1],fila:i+2}});}});
  if(hd)dups.forEach(x=>hd.appendRow([new Date(),"'"+x.it.lectura,"'"+x.k,x.original.id||'',x.original.fila||'',textoSeguro(operador),
   textoSeguro(x.k in notas?(notas[x.k]||'Reportado en el teléfono'):'Detectado al subir '+id)]));
  registrarBitacora(libro,id,'','Entrega','','Cerrada',operador,
   textoConteo(conteo)+'. Subida desde el teléfono: '+lecturas.length+' lecturas, '+nuevas.length+' nuevas'+(dups.length?', '+dups.length+' duplicadas':''));
  if((e.fotos||[]).length)registrarBitacora(libro,id,'','Foto','',e.fotos[0].url,operador,e.fotos[0].nombre);
  else registrarBitacora(libro,id,'','Foto','','Sin foto',operador,textoLimpio(p.sinFoto||''));
  SpreadsheetApp.flush();
  return resumenSubida(libro,e,{conteo,paquetes},false);
 });
}
// Hora de la lectura que manda el teléfono; si falta o el reloj del teléfono está muy desfasado, la del servidor.
function fechaValida(v){const t=v?new Date(v):null,ahora=new Date();
 return t&&!isNaN(t)&&Math.abs(t-ahora)<2*864e5?t:ahora;}
function paqueteDeFila(f,fila,d){
 const conf=Number(String(f[COL.confianza-1]).replace('%',''));
 return {tipo:'registrado',id:f[COL.id-1],fila,guia:f[COL.guia-1],paqueteria:f[COL.paqueteria-1],metodo:f[COL.metodo-1],
  estado:f[COL.estado-1],confianza:f[COL.confianza-1]===''||isNaN(conf)?'':(conf>1?conf/100:conf),sugerencia:'',
  destinatario:f[COL.destinatario-1],sugerenciaDestino:'',formato:d?paqueteriasPorFormato(f[COL.guia-1],d):[],
  fecha:(/\d{1,2}:\d{2}:\d{2}/.exec(f[0])||[''])[0],reintento:true};
}
// Respuesta de la subida. En un reintento (ya cerrada) se arma desde Registro.
function resumenSubida(libro,e,datos,reintento){
 if(!datos){
  const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h);
  const filas=u>=2?h.getRange(2,1,u-1,COL.llego).getDisplayValues():[],paquetes=[];
  filas.forEach((f,i)=>{if(f[1]&&f[COL.entrega-1]===e.id)paquetes.push(paqueteDeFila(f,i+2,null));});
  datos={conteo:contarEntrega(filas,e.id),paquetes};
 }
 const f=(e.fotos||[])[0];
 return Object.assign({ok:true,reintento:!!reintento},vistaEntrega(e,datos.conteo),
  {paquetes:datos.paquetes,foto:f?{nombre:f.nombre,url:f.url}:null});
}
// Claves de las guías ya registradas: el teléfono marca al instante un paquete que ya llegó antes.
function clavesRegistradas(libro){
 const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h);
 if(u<2)return [];
 return h.getRange(2,COL.guia,u-1,1).getDisplayValues().map(r=>r[0]?llaveDuplicado(r[0]):'').filter(String);
}

