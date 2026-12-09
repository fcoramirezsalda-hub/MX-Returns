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
const API_PERMITIDAS=['appInicio','appResumen','appEscanear','appActualizar','appPendientes','appReportarDuplicado','appDescartarDuplicado','appCerrarBolsa','appSinRack',
 'appAbrirEntrega','appEntrega','appEntregasAbiertas','appCerrarEntrega','appReabrirEntrega',
 'appFotoEntrega','appSinFotoEntrega','appCambiarPaqueteria','appSubirEntrega'];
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
function columnaCatalogo(libro,col){
 const h=libro.getSheetByName('Catálogos');
 return h.getRange(2,col,h.getMaxRows()-1,1).getDisplayValues().map(r=>r[0]).filter(String);
}
function numeroRack(rack){const m=/(\d+)/.exec(rack||'');return m?Number(m[1]):0;}
// Solo se aceptan racks de la lista de Catálogos (columna C).
function rackValido(libro,rack){return !rack||columnaCatalogo(libro,3).includes(rack);}

// ---- Datos iniciales ----
// Una sola llamada al abrir la app: lo que usa la pantalla, las claves de las guías ya registradas (para marcar
// duplicados en el teléfono sin preguntar al servidor) y, si el teléfono tenía una entrega guardada (entregaId)
// o una foto pendiente (fotoId) del flujo anterior, esa entrega.
// Catálogos se lee una sola vez (A = destinatarios, I = operadores). Racks y bolsas ya no se piden al iniciar.
function appInicio(entregaId,fotoId){
 const libro=libroRetornos(),c=libro.getSheetByName('Catálogos'),n=Math.max(1,c.getLastRow()-1);
 const v=c.getRange(2,1,n,9).getDisplayValues(),col=i=>v.map(r=>r[i]).filter(String);
 const out={operadores:col(8),destinatarios:col(0),paqueterias:OPCIONES.slice(0,-1),
  abiertas:appEntregasAbiertas(),claves:clavesRegistradas(libro)};
 if(fotoId){out.fotoId=String(fotoId);out.foto=appEntrega(fotoId);}
 if(entregaId){out.entregaId=String(entregaId);out.entrega=appEntrega(entregaId);}
 return out;
}
// ---- Racks por paquetería (Catálogos!O:P) ----
// Cada rack lista sus paqueterías separadas por "/". "Otras" = paqueterías no listadas y guías por identificar.
function mapaRacks(libro){
 const c=libro.getSheetByName('Catálogos'),v=c.getRange(2,15,Math.max(1,c.getMaxRows()-1),2).getDisplayValues(),porPaq={},otras=[];
 v.forEach(([rack,lista])=>{if(!/^Rack\s*\d+/i.test(rack))return; // ignora filas vacías y notas
  lista.split('/').map(x=>x.trim()).filter(String).forEach(p=>{
   if(/^otras$/i.test(p)){otras.push(rack);return;}
   const canon=OPCIONES.find(o=>o.toLowerCase()===p.toLowerCase())||p;
   (porPaq[canon]=porPaq[canon]||[]).push(rack);
  });
 });
 return {porPaq,otras};
}
function racksDe(mapa,paqueteria){return (paqueteria&&mapa.porPaq[paqueteria])||mapa.otras;}
// Para un paquete chico: entre los racks de su paquetería, la bolsa abierta con menos paquetes.
function rackParaBolsa(libro,paqueteria){
 const candidatos=racksDe(mapaRacks(libro),paqueteria);if(!candidatos.length)return'';
 const abiertas=bolsasAbiertas(libro),h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h),cuenta={};
 if(u>=2)h.getRange(2,COL.bolsa,u-1,1).getDisplayValues().forEach(r=>{if(r[0])cuenta[r[0]]=(cuenta[r[0]]||0)+1;});
 let mejor='',min=Infinity;
 candidatos.forEach(rack=>{const n=abiertas[rack]?(cuenta[abiertas[rack]]||0):0;if(n<min){min=n;mejor=rack;}});
 return mejor;
}
function appResumen(){return resumenRacks(libroRetornos());}
function resumenRacks(libro){
 const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h),mes=Utilities.formatDate(new Date(),'America/Mexico_City','yyyy-MM');
 const racks={};columnaCatalogo(libro,3).forEach(r=>racks[r]={rack:0,bolsa:0,bolsaAbierta:'',enBolsaAbierta:0});
 const abiertas=bolsasAbiertas(libro);
 Object.keys(abiertas).forEach(r=>{if(racks[r])racks[r].bolsaAbierta=abiertas[r];});
 if(u>=2){
  h.getRange(2,1,u-1,COL.bolsa).getDisplayValues().forEach(f=>{
   const rack=f[COL.rack-1];if(!racks[rack]||f[COL.destinatario-1]!=='BringGo')return;
   if(f[COL.bolsa-1]&&f[COL.bolsa-1]===racks[rack].bolsaAbierta)racks[rack].enBolsaAbierta++;
   if(f[3]!==mes)return;
   if(f[COL.tipo-1]==='Bolsa')racks[rack].bolsa++;else if(f[COL.tipo-1]==='Rack')racks[rack].rack++;
  });
 }
 return {mes,racks};
}

// ---- Escaneo ----
// ctx: {operador, destinatario, tipo:'Rack'|'Bolsa', rack, rid, entrega}
// Sin entrega (pantalla anterior) se registra igual que antes, sin columna U.
function appEscanear(raw,ctx){
 const lectura=String(raw||''),g=unaSolaGuia(normalizar(lectura));
 if(!g)return {tipo:'vacio'};
 // Etiqueta SF: no se guarda; avisa que los paquetes siguientes son de Shipping Lot.
 if(ETIQUETA_SF.test(g))return {tipo:'etiqueta',etiqueta:g,lectura,destinatario:'Shipping Lot'};
 const libro=libroRetornos();
 const entrega=ctx&&ctx.entrega?String(ctx.entrega):'';
 // cargarDatos solo lee y puede tardar (reconstruye el modelo cada 5 min): se hace antes de tomar el bloqueo.
 const d=cargarDatos(libro),res=identificar(g,d),est=estadoDe(res);
 const rackPedido=ctx&&ctx.rack&&rackValido(libro,ctx.rack)?ctx.rack:'';
 // rid: identificador de la lectura que manda el teléfono. Si la respuesta se perdió y el teléfono
 // reintenta, se devuelve el mismo registro en vez de marcarlo como duplicado de sí mismo.
 // Se busca primero en la caché (rápido, 6 h) y luego en la columna T de Registro (permanente).
 const ridLectura=ctx&&/^[A-Za-z0-9][A-Za-z0-9-]{7,39}$/.test(String(ctx.rid||''))?String(ctx.rid):'';
 const rid=ridLectura?'RID_'+ridLectura:'';
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  if(rid){const previo=CacheService.getScriptCache().get(rid);if(previo)return JSON.parse(previo);}
  const h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h),k=llaveDuplicado(g);
  const filas=u>=2?h.getRange(2,1,u-1,COL.entrega).getDisplayValues():[];
  if(ridLectura)for(let i=filas.length-1;i>=0;i--)
   if(filas[i][COL.rid-1]===ridLectura)return respuestaDeFila(libro,d,i+2,filas[i],filas);
  // No se escanea en una entrega cerrada ni en una que no existe.
  const ent=entrega?leerEntregaProp(entrega):null;
  if(entrega){
   if(!ent)return {tipo:'entregaInvalida',entrega,guia:g,lectura};
   if(ent.estado!=='Abierta')return {tipo:'entregaCerrada',entrega,guia:g,lectura};
  }
  for(let i=0;i<filas.length;i++){
   if(filas[i][1]&&llaveDuplicado(filas[i][1])===k)
    return {tipo:'duplicado',guia:g,lectura,clave:k,original:{fila:i+2,id:filas[i][COL.id-1],fecha:filas[i][0],paqueteria:filas[i][2],rack:filas[i][COL.rack-1],entrega:filas[i][COL.entrega-1]},
     entrega,conteo:entrega?contarEntrega(filas,entrega):undefined};
  }
  let sugerencia='';
  if(est.estado!=='Confirmado'&&d.modelo){const ml=predecirML(g,d.modelo);if(ml&&ml.puntaje>=0.5&&ml.carrier!=='Por identificar')sugerencia=ml.carrier;}
  const destinatario=DESTINATARIOS.includes(ctx&&ctx.destinatario)?ctx.destinatario:'';
  // Bolsa: el rack se elige solo según la paquetería. Rack: el que eligió el operador (puede quedar vacío).
  const esBringgo=destinatario==='BringGo',enBolsa=esBringgo&&ctx.tipo==='Bolsa';
  const rack=enBolsa?rackParaBolsa(libro,res.carrier):(esBringgo?rackPedido:'');
  const tipo=enBolsa&&rack?'Bolsa':(esBringgo&&rack?'Rack':'');
  const bolsa=tipo==='Bolsa'?bolsaAbiertaDe(libro,rack,ctx.operador):'';
  const fila=u+1;if(fila>h.getMaxRows())h.insertRowsAfter(h.getMaxRows(),200);
  const id=siguienteId(h),ahora=new Date();
  h.getRange(fila,COL.fecha).setValue(ahora).setNumberFormat('dd/MM/yyyy HH:mm:ss');
  h.getRange(fila,COL.guia).setNumberFormat('@').setValue(g);
  h.getRange(fila,COL.paqueteria).setValue(res.carrier);
  h.getRange(fila,COL.operador).setValue(textoSeguro(ctx&&ctx.operador||''));
  h.getRange(fila,COL.metodo).setValue(res.metodo);
  h.getRange(fila,COL.rack,1,5).setValues([[rack,id,destinatario,tipo,bolsa]]);
  h.getRange(fila,COL.lectura).setNumberFormat('@').setValue(lectura);
  h.getRange(fila,COL.confianza,1,3).setValues([[est.confianza,est.estado,'PDA']]);
  if(ridLectura){
   encabezadoRegistro(h,COL.rid,'ID de lectura');
   h.getRange(fila,COL.rid).setNumberFormat('@').setValue(ridLectura);
  }
  if(ent){
   encabezadoRegistro(h,COL.entrega,'Entrega');encabezadoRegistro(h,COL.llego,'Llegó con');
   h.getRange(fila,COL.entrega,1,2).setValues([[entrega,textoSeguro(llegoCon(ent))]]);
  }
  SpreadsheetApp.flush();
  const out={tipo:'registrado',id,fila,guia:g,paqueteria:res.carrier,metodo:res.metodo,estado:est.estado,confianza:est.confianza,
   sugerencia,destinatario,sugerenciaDestino:sugerirDestinatario(g,d),rack,ubicacion:tipo,bolsa,
   racksSugeridos:racksDe(mapaRacks(libro),res.carrier),
   formato:paqueteriasPorFormato(g,d),fecha:Utilities.formatDate(ahora,'America/Mexico_City','HH:mm:ss')};
  if(entrega){
   // Conteo = filas ya leídas de esta entrega + el paquete que se acaba de guardar.
   const nueva=[];nueva[1]=g;nueva[COL.destinatario-1]=destinatario;nueva[COL.entrega-1]=entrega;
   out.entrega=entrega;out.conteo=contarEntrega(filas.concat([nueva]),entrega);
  }
  if(rid)try{CacheService.getScriptCache().put(rid,JSON.stringify(out),21600);}catch(err){console.log(err);}
  return out;
 }finally{lock.releaseLock();}
}

// Respuesta de un reintento cuyo rid ya está en la columna T (la caché se borró o pasaron más de 6 h).
// Se arma con lo que hay hoy en la fila, igual que la respuesta original de appEscanear.
function encabezadoRegistro(h,col,texto){if(!h.getRange(1,col).getDisplayValue())h.getRange(1,col).setValue(texto);}
function respuestaDeFila(libro,d,fila,f,filas){
 const entrega=f[COL.entrega-1]||'';
 const g=f[COL.guia-1],paq=f[COL.paqueteria-1],estado=f[COL.estado-1];
 let sugerencia='';
 if(estado!=='Confirmado'&&d.modelo){const ml=predecirML(normalizar(g),d.modelo);if(ml&&ml.puntaje>=0.5&&ml.carrier!=='Por identificar')sugerencia=ml.carrier;}
 const conf=Number(String(f[COL.confianza-1]).replace('%',''));
 return {tipo:'registrado',id:f[COL.id-1],fila,guia:g,paqueteria:paq,metodo:f[COL.metodo-1],estado,
  confianza:f[COL.confianza-1]===''||isNaN(conf)?'':(conf>1?conf/100:conf),
  sugerencia,destinatario:f[COL.destinatario-1],sugerenciaDestino:sugerirDestinatario(g,d),rack:f[COL.rack-1],
  ubicacion:f[COL.tipo-1],bolsa:f[COL.bolsa-1],racksSugeridos:racksDe(mapaRacks(libro),paq),
  formato:paqueteriasPorFormato(g,d),fecha:(/\d{1,2}:\d{2}:\d{2}/.exec(f[COL.fecha-1])||[''])[0],reintento:true,
  entrega:entrega||undefined,conteo:entrega?contarEntrega(filas,entrega):undefined};
}

// ---- Cambios a un paquete ya registrado ----
// cambios: {destinatario, tipo, rack, paqueteria, forzar}
function appActualizar(id,cambios,operador){
 cambios=Object.assign({},cambios||{});
 // google.script.run convierte undefined en null: null significa "sin cambio", no "vaciar".
 ['destinatario','tipo','rack','paqueteria'].forEach(c=>{if(cambios[c]===null)delete cambios[c];});
 const libro=libroRetornos();
 if(cambios.rack&&!rackValido(libro,cambios.rack))return {ok:false,error:'Rack no válido: '+cambios.rack};
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 let reentrenar=false;
 try{
  const h=libro.getSheetByName('Registro'),fila=filaDeId(h,id);
  if(!fila)return {ok:false,error:'No se encontró el registro '+id};
  const actual=h.getRange(fila,1,1,COL.entrega).getDisplayValues()[0],g=actual[COL.guia-1],entrega=actual[COL.entrega-1];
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
   aprender(libro,g,p);out.paqueteria=p;out.estado='Confirmado';out.racksSugeridos=racksDe(mapaRacks(libro),p);reentrenar=true;
  }
  if(cambios.destinatario!==undefined||cambios.rack!==undefined||cambios.tipo!==undefined){
   const dest=cambios.destinatario!==undefined?cambios.destinatario:actual[COL.destinatario-1];
   if(dest&&!DESTINATARIOS.includes(dest))return {ok:false,error:'Destinatario no válido'};
   const esB=dest==='BringGo',tipoAntes=actual[COL.tipo-1],rackAntes=actual[COL.rack-1];
   const tipoPedido=cambios.tipo!==undefined?cambios.tipo:tipoAntes;
   let rack='',tipo='';
   if(esB&&tipoPedido==='Bolsa'){
    // Paquete chico: rack automático por paquetería, salvo que se indique uno.
    rack=cambios.rack?cambios.rack:(tipoAntes==='Bolsa'&&rackAntes?rackAntes:rackParaBolsa(libro,cambios.paqueteria||actual[COL.paqueteria-1]));
    tipo=rack?'Bolsa':'';
   }else if(esB){rack=cambios.rack!==undefined?cambios.rack:rackAntes;tipo=rack?'Rack':'';}
   // Si sigue en la misma bolsa, no se cambia de bolsa.
   const bolsa=tipo==='Bolsa'?(tipoAntes==='Bolsa'&&rack===rackAntes&&actual[COL.bolsa-1]?actual[COL.bolsa-1]:bolsaAbiertaDe(libro,rack,operador)):'';
   const antes=[actual[COL.destinatario-1],actual[COL.rack-1],actual[COL.tipo-1],actual[COL.bolsa-1]],despues=[dest,rack,tipo,bolsa];
   ['Destinatario','Rack','Tipo de ubicación','Bolsa'].forEach((campo,i)=>{if(antes[i]!==despues[i])registrarBitacora(libro,id,g,campo,antes[i],despues[i],operador,'Cambio en app');});
   h.getRange(fila,COL.rack).setValue(rack);
   h.getRange(fila,COL.destinatario,1,3).setValues([[dest,tipo,bolsa]]);
   Object.assign(out,{destinatario:dest,rack,ubicacion:tipo,bolsa});
  }
  SpreadsheetApp.flush();
  if(entrega){
   // El conteo de la entrega cambia si cambió el destinatario.
   out.entrega=entrega;out.conteo=conteoEntrega(libro,entrega);
  }
  return out;
 }finally{lock.releaseLock();if(reentrenar)programarReentreno();}
}
// ---- Paquetes de BringGo sin rack (para asignarlo después con el menú) ----
function appSinRack(){
 const libro=libroRetornos(),h=libro.getSheetByName('Registro'),u=ultimaFilaGuia(h),out=[];
 if(u<2)return out;
 const mapa=mapaRacks(libro),v=h.getRange(2,1,u-1,COL.origen).getDisplayValues();
 for(let i=v.length-1;i>=0&&out.length<100;i--){
  const f=v[i];if(f[COL.destinatario-1]!=='BringGo'||f[COL.rack-1]||!f[1])continue;
  out.push({id:f[COL.id-1],guia:f[1],fecha:f[0],paqueteria:f[COL.paqueteria-1],estado:f[COL.estado-1],destinatario:'BringGo',rack:'',
   racksSugeridos:racksDe(mapa,f[COL.paqueteria-1])});
 }
 return out;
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
   destinatario:f[COL.destinatario-1],rack:f[COL.rack-1],formato:paqueteriasPorFormato(f[1],d)});
 }
 return out;
}

// ---- Duplicados ----
function appReportarDuplicado(dup,nota,operador){
 dup=dup||{};const libro=libroRetornos(),h=libro.getSheetByName('Duplicados'),o=dup.original||{};
 // Una sola escritura por fila (sin reescribir la "última fila", que otro teléfono pudo cambiar).
 // El apóstrofo guarda la guía como texto (conserva ceros a la izquierda).
 h.appendRow([new Date(),"'"+String(dup.lectura||dup.guia||''),"'"+String(dup.clave||''),o.id||'',o.fila||'',textoSeguro(operador||''),textoSeguro(nota||'')]);
 registrarBitacora(libro,o.id||'',dup.guia,'Duplicado','','Reportado',operador,nota||'');
 return {ok:true};
}
function appDescartarDuplicado(dup,operador){
 dup=dup||{};
 registrarBitacora(libroRetornos(),dup.original&&dup.original.id||'',dup.guia,'Duplicado','','Lectura descartada',operador,'Eliminado en app');
 return {ok:true};
}

// ---- Bolsas ----
// Bolsas!F es una fórmula de arreglo: la última fila real se busca en la columna A.
function ultimaFilaBolsas(h){
 const v=h.getRange(1,1,h.getMaxRows(),1).getDisplayValues();
 for(let i=v.length-1;i>=0;i--)if(v[i][0])return i+1;
 return 1;
}
function bolsasAbiertas(libro){
 const h=libro.getSheetByName('Bolsas'),u=ultimaFilaBolsas(h),out={};
 if(u<2)return out;
 h.getRange(2,1,u-1,3).getDisplayValues().forEach(r=>{if(r[0]&&r[2]==='Abierta')out[r[1]]=r[0];});
 return out;
}
// Devuelve la bolsa abierta del rack; si no hay, abre la siguiente (Bolsa 3-01, Bolsa 3-02...).
function bolsaAbiertaDe(libro,rack,operador){
 const abiertas=bolsasAbiertas(libro);if(abiertas[rack])return abiertas[rack];
 return abrirBolsa(libro,rack);
}
function abrirBolsa(libro,rack){
 const h=libro.getSheetByName('Bolsas'),n=numeroRack(rack),u=ultimaFilaBolsas(h);let max=0;
 if(u>=2)h.getRange(2,1,u-1,1).getDisplayValues().forEach(r=>{const m=new RegExp('^Bolsa '+n+'-(\\d+)$').exec(r[0]);if(m)max=Math.max(max,Number(m[1]));});
 const id='Bolsa '+n+'-'+String(max+1).padStart(2,'0');
 h.getRange(u+1,1,1,5).setValues([[id,rack,'Abierta',new Date(),'']]);
 h.getRange(u+1,4).setNumberFormat('dd/MM/yyyy HH:mm:ss');
 return id;
}
function appCerrarBolsa(rack,operador){
 const libro=libroRetornos();
 if(!rack||!rackValido(libro,rack))return {cerrada:'',nueva:'',error:'Rack no válido'};
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const h=libro.getSheetByName('Bolsas'),u=ultimaFilaBolsas(h);let cerrada='';
  if(u>=2){
   const v=h.getRange(2,1,u-1,3).getDisplayValues();
   for(let i=0;i<v.length;i++)if(v[i][1]===rack&&v[i][2]==='Abierta'){
    h.getRange(i+2,3).setValue('Cerrada');h.getRange(i+2,5).setValue(new Date()).setNumberFormat('dd/MM/yyyy HH:mm:ss');h.getRange(i+2,7).setValue(textoSeguro(operador||''));cerrada=v[i][0];
   }
  }
  const nueva=abrirBolsa(libro,rack);
  if(cerrada)registrarBitacora(libro,'',cerrada,'Bolsa','Abierta','Cerrada',operador,'Bolsa llena; se abre '+nueva);
  SpreadsheetApp.flush();
  return {cerrada,nueva};
 }finally{lock.releaseLock();}
}
