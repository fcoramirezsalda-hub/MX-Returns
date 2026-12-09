const RETORNOS_ID='1v-YFaNsZ4bZ4uCAnd32RuSVT7ZiJIHSBHSa78MIgYOA';
const OPCIONES=['FedEx','Estafeta','PaqueteExpress','J&T','iMile','DHL','Correos de Mexico','Castores','Afimex','UPS','Cliente / RMA','Por identificar'];
const CACHE_MODELO='RETORNOS_ML_V4';
// Columnas de Registro (1 = A). D, G, I y P son fórmulas: el script nunca escribe en ellas.
// rid (T): identificador de la lectura que mandó el teléfono; evita filas repetidas en un reintento.
// entrega (U): ID de la entrega (E-000001) a la que pertenece el paquete. llego (V): paquetería de la entrega o "Cliente / RMA · nombre".
const COL={fecha:1,guia:2,paqueteria:3,operador:5,observaciones:6,metodo:8,rack:10,id:11,destinatario:12,tipo:13,bolsa:14,lectura:15,confianza:17,estado:18,origen:19,rid:20,entrega:21,llego:22};
// Etiqueta interna de Shipping Lot ("SF" + 7 dígitos). No es guía de paquetería.
const ETIQUETA_SF=/^SF\d{7}$/;
const METODOS_MANUALES=/^(Selecci[oó]n manual|Confirmaci[oó]n manual|Correcci[oó]n)/i;
// Código FedEx de 34 dígitos: 20 dígitos (empiecen con 10, 05 u otros), 00 y el rastreo de 12 dígitos.
const FDX1D=/^(?:\d{20}00\d{12}|96\d{32})$/;

function activarMejoras(){
 soloEditor();invalidarModelo();actualizarRegistro();reentrenarModelo();
}
function actualizarRegistro(){
 soloEditor();
 const libro=SpreadsheetApp.openById(RETORNOS_ID),lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const h=libro.getSheetByName('Registro'),n=ultimaFilaGuia(h)-1;
  const filas=n>0?h.getRange(2,1,n,8).getValues():[],guias=n>0?h.getRange(2,2,n,1).getDisplayValues():[];
  if(h.getRange('C2').getFormula())h.getRange('C2').clearContent();
  h.getRange('H2:H').clearDataValidations();h.getRange('H1').setValue('Método de identificación');
  const datos=cargarDatos(libro);
  filas.forEach((f,i)=>{if(!guias[i][0])return;
   const manual=OPCIONES.slice(0,-1).includes(f[7])?f[7]:(METODOS_MANUALES.test(f[7])?f[2]:'');
   const r=manual?{carrier:manual,metodo:f[7]||'Selección manual'}:identificar(guias[i][0],datos);
   h.getRange(i+2,COL.paqueteria).setValue(r.carrier);h.getRange(i+2,COL.metodo).setValue(r.metodo);
   const e=estadoDe(r);h.getRange(i+2,COL.confianza,1,2).setValues([[e.confianza,e.estado]]);
  });
  SpreadsheetApp.flush();console.log('Registro actualizado: '+filas.length+' filas; fechas conservadas.');
 }finally{lock.releaseLock();}
}
function normalizar(v){return String(guiaDe2D(v)||'').replace(/^\]C1/i,'').replace(/[\s\x00-\x1f\x7f]/g,'').toUpperCase();}
// El láser a veces lee el código 2D grande de la etiqueta (formato "[)>", con dirección, peso, etc.) en vez del
// código de barras. De ahí se saca la guía: FedEx trae el código de 34 cifras en el campo 31Z; UPS trae 1Z…;
// si no, el campo de rastreo de FedEx (5.º campo, 12 cifras). El de Estafeta separa los campos con "|" y la
// guía va primero. Si no se reconoce, se deja como llegó.
function guiaDe2D(v){
 const s=String(v||'');
 // Estafeta: campos separados por "|"; el primero es la guía de 22 caracteres (lo demás es dirección, peso, etc.).
 if(s.includes('|')){const g=s.split('|')[0].replace(/[\s\x00-\x1f\x7f]/g,'');if(/^[0-9A-Z]{22}$/i.test(g))return g;}
 if(!/^\s*\[\)>/.test(s))return s;
 const fdx=s.match(/31Z(\d{34})/);if(fdx)return fdx[1];
 const ups=s.match(/1Z[0-9A-Z]{16}/);if(ups)return ups[0];
 const c=s.split(/[\x1d\x1e]/);
 if(/FD[EX]/.test(s)&&c[5]&&/^\d{12}/.test(c[5]))return c[5].slice(0,12);
 return s;
}
// Algunos lectores mandan la misma guía dos veces pegada en una sola lectura (X+X, a veces con ]C1 en medio).
// Si las dos mitades son iguales (8 caracteres o más cada una) se toma una sola.
function unaSolaGuia(g){
 const s=String(g||'').replace(/\]C1/gi,''),n=s.length/2;
 return Number.isInteger(n)&&n>=8&&s.slice(0,n)===s.slice(n)?s.slice(0,n):g;
}
function agregar(indice,guia,carrier){
 const clave=normalizar(guia);if(!clave||!OPCIONES.slice(0,-1).includes(carrier))return;
 if(!indice[clave])indice[clave]=[];if(!indice[clave].includes(carrier))indice[clave].push(carrier);
}
function cargarDatos(libro){
 const cache=CacheService.getScriptCache(),guardado=cacheLeer(cache,CACHE_MODELO);
 if(guardado){const r=JSON.parse(guardado);r.reglas=r.reglas.map(([c,p])=>[c,new RegExp(p,'i')]);return r;}
 const d={local:{},referencia:{},destino:{},reglas:[]};
 [['Catálogo de guías','local',1],['Referencia BrinGO','referencia',2],['Referencia Process','referencia',1]].forEach(([nombre,key,col])=>{
  const h=libro.getSheetByName(nombre);if(!h||h.getLastRow()<2)return;
  h.getRange(2,1,h.getLastRow()-1,col+1).getDisplayValues().forEach(r=>{
   if(key==='referencia'&&r[0]){
    // Las referencias vienen de BringGo; las marcadas "- SHIPPING FACTORY" son de Shipping Factory.
    const sf=/\s*-\s*SHIPPING FACTORY\s*$/i.test(r[0]),g=normalizar(r[0].replace(/\s*-\s*SHIPPING FACTORY\s*$/i,''));
    if(g)d.destino[g]=sf?'Shipping Factory':'BringGo';
    agregar(d[key],r[0].replace(/\s*-\s*SHIPPING FACTORY\s*$/i,''),r[col]);
   }else agregar(d[key],r[0],r[col]);
  });
 });
 const h=libro.getSheetByName('Reglas');
 h.getRange(2,1,h.getLastRow()-1,2).getDisplayValues().forEach(r=>{if(r[1])d.reglas.push([r[0],new RegExp(r[1],'i')]);});
 const ejemplos=ejemplosConfirmados(d);d.modelo=entrenarML(ejemplos);d.metricas=metricasGuardadas(ejemplos);
 const serial={...d,reglas:d.reglas.map(([c,p])=>[c,p.source])};
 cacheGuardar(cache,CACHE_MODELO,JSON.stringify(serial),300);
 return d;
}
function identificar(raw,d){
 const g=normalizar(raw);if(!g)return{carrier:'',metodo:''};
 const resolver=(a,m)=>a.length===1?{carrier:a[0],metodo:m}:{carrier:'Por identificar',metodo:'Coincidencias contradictorias: seleccione en C'};
 if(d.local[g])return resolver(d.local[g],'Catálogo / selección aprendida');
 if(d.referencia[g])return resolver(d.referencia[g],'Referencia BrinGO / Process');
 if(/^JJD/.test(g)){const a=d.local[g.slice(1)]||d.referencia[g.slice(1)];if(a)return resolver(a,'Guía DHL sin identificador J');}
 // FDX1D de 34 caracteres: tracking en posiciones 23–34 (después de 00 en 21–22). Visto con prefijos 10 y 05 en bodega.
 if(FDX1D.test(g)){
  const t=g.slice(20),alias=t.startsWith('00')?t.slice(2):t,a=d.local[alias]||d.referencia[alias];
  if(a&&(a.length!==1||a[0]!=='FedEx'))return{carrier:'Por identificar',metodo:'Código y catálogo discrepan: seleccione en C'};
  return{carrier:'FedEx',metodo:'Código FedEx FDX1D; rastreo '+alias};
 }
 // ASTRA solo se acepta con coincidencia exacta FedEx del tracking embebido.
 if(/^\d{32}$/.test(g)){const a=d.local[g.slice(16,28)]||d.referencia[g.slice(16,28)];if(a&&a.length===1&&a[0]==='FedEx')return{carrier:'FedEx',metodo:'Tracking ASTRA en catálogo'};}
 const a=[...new Set(d.reglas.filter(r=>r[1].test(g)).map(r=>r[0]))];
 if(a.length)return resolver(a,'Formato de guía');
 const ml=d.modelo?predecirML(g,d.modelo):null;
 if(ml&&ml.aceptar&&d.metricas.aceptados>=5&&d.metricas.precision>=0.95)
  return {carrier:ml.carrier,metodo:'ML Naive Bayes; puntaje '+(ml.puntaje*100).toFixed(1)+'%; '+ml.soporte+' ejemplos similares',puntaje:ml.puntaje};
 return {carrier:'Por identificar',metodo:ml?'ML sin evidencia suficiente; seleccione en C':'Sin coincidencia segura: seleccione en C'};
}
// Confirmado: catálogo, referencia, código o regla. Inferido: ML (pendiente de revisión). Pendiente: sin paquetería.
function estadoDe(r){
 if(!r||!r.carrier||r.carrier==='Por identificar')return{estado:'Pendiente',confianza:''};
 if(/^ML /.test(r.metodo||'')){const m=/puntaje ([\d.]+)%/.exec(r.metodo);return{estado:'Inferido',confianza:r.puntaje||(m?Number(m[1])/100:'')};}
 return{estado:'Confirmado',confianza:1};
}
// Paqueterías que el formato de la guía permite (código FDX1D o reglas). Vacío = el formato no decide.
function paqueteriasPorFormato(raw,d){
 const g=normalizar(raw);if(!g)return[];
 if(FDX1D.test(g))return['FedEx'];
 return [...new Set(d.reglas.filter(r=>r[1].test(g)).map(r=>r[0]))];
}
function sugerirDestinatario(raw,d){
 const g=normalizar(raw);if(!g||!d.destino)return'';
 if(d.destino[g])return d.destino[g];
 if(/^JJD/.test(g)&&d.destino[g.slice(1)])return d.destino[g.slice(1)];
 if(FDX1D.test(g)){const t=g.slice(20),alias=t.startsWith('00')?t.slice(2):t;if(d.destino[alias])return d.destino[alias];}
 return'';
}
function aprender(libro,guia,carrier){
 const h=libro.getSheetByName('Catálogo de guías'),clave=normalizar(guia),filas=h.getLastRow()>1?h.getRange(2,1,h.getLastRow()-1,2).getDisplayValues():[];
 const rows=[];filas.forEach((r,i)=>{if(normalizar(r[0])===clave)rows.push(i+2);});
 if(rows.length)rows.forEach(row=>h.getRange(row,2).setValue(carrier));
 else h.getRange(h.getLastRow()+1,1,1,2).setNumberFormat('@').setValues([[clave,carrier]]);
 SpreadsheetApp.flush();invalidarModelo();
}
function registrarEscaneo(e){
 if(!e||!e.range||!e.source||e.source.getId()!==RETORNOS_ID)return;
 const h=e.range.getSheet();
 if(['Catálogo de guías','Referencia BrinGO','Referencia Process','Reglas'].includes(h.getName())){invalidarModelo();return;}
 if(h.getName()!=='Registro'||e.range.getLastRow()<2||e.range.getColumn()>3||e.range.getLastColumn()<2)return;
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
  const inicio=Math.max(2,e.range.getRow()),n=e.range.getLastRow()-inicio+1,guias=h.getRange(inicio,2,n,1).getDisplayValues();
  const editaB=e.range.getColumn()<=2&&e.range.getLastColumn()>=2,d=cargarDatos(e.source);
 const planes=editaB?planDuplicados(h.getRange(2,2,h.getMaxRows()-1,1).getDisplayValues().map(r=>r[0]),inicio,guias.map(r=>r[0]),e.oldValue):[];
 let rechazados=0,aprendidas=0;
  guias.forEach((r,i)=>{
   const fila=inicio+i,g=r[0];
   if(editaB){
    if(planes[i].rechazar){
     rechazados++;const p=planes[i];h.getRange(fila,2).setValue(p.restaurar);
     if(!p.restaurar){h.getRange(fila,1).clearContent();h.getRange(fila,3).clearContent();h.getRange(fila,8).clearContent();}
     e.source.toast('Guía repetida: ya existe en la fila '+p.original+'. No se registró otra vez.','Escaneo duplicado',8);return;
    }
    const fecha=h.getRange(fila,1);if(!g){fecha.clearContent();h.getRange(fila,3).clearContent();h.getRange(fila,8).clearContent();return;}
    if(!fecha.getValue())fecha.setValue(new Date()).setNumberFormat('dd/MM/yyyy HH:mm:ss');
    const res=identificar(g,d),est=estadoDe(res);h.getRange(fila,3).setValue(res.carrier);h.getRange(fila,8).setValue(res.metodo);
    if(!h.getRange(fila,COL.id).getValue())h.getRange(fila,COL.id).setValue(siguienteId(h));
    h.getRange(fila,COL.confianza,1,3).setValues([[est.confianza,est.estado,'Eyoyo']]);
   }else{
    const carrier=h.getRange(fila,3).getDisplayValue();
    if(g&&OPCIONES.slice(0,-1).includes(carrier)){
     const formato=paqueteriasPorFormato(g,d);
     if(formato.length&&!formato.includes(carrier)){
      // No se aprende una etiqueta que contradice el formato hasta confirmarla en la app.
      h.getRange(fila,8).setValue('Selección en conflicto con formato '+formato.join('/')+': confirmar en la app');
      h.getRange(fila,COL.estado).setValue('Conflicto');
      registrarBitacora(e.source,h.getRange(fila,COL.id).getDisplayValue(),g,'Paquetería',e.oldValue||'',carrier,'','Selección en hoja contradice formato '+formato.join('/'));
      e.source.toast('La guía tiene formato de '+formato.join('/')+'. Confirme la selección en la app antes de usarla para entrenar.','Revisar paquetería',10);
      return;
     }
     aprender(e.source,g,carrier);aprendidas++;h.getRange(fila,8).setValue('Selección manual');
     h.getRange(fila,COL.confianza,1,2).setValues([[1,'Confirmado']]);
    }
    else if(g){h.getRange(fila,8).setValue('Pendiente de selección en C');h.getRange(fila,COL.estado).setValue('Pendiente');}
   }
  });
  if(!editaB&&aprendidas)programarReentreno();
  SpreadsheetApp.flush();
  console.log('Edición procesada; duplicados rechazados: '+rechazados);
 }finally{lock.releaseLock();}
}
function instalarEscaneo(){
 soloEditor();
 if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='registrarEscaneo'&&t.getTriggerSourceId()===RETORNOS_ID))
  ScriptApp.newTrigger('registrarEscaneo').forSpreadsheet(RETORNOS_ID).onEdit().create();
 actualizarRegistro();
}

function invalidarModelo(){CacheService.getScriptCache().remove(CACHE_MODELO);}
// ---- Caché en partes: CacheService guarda hasta ~100 KB por valor ----
const CACHE_PARTE=90000,CACHE_MAX_PARTES=40;
function cacheGuardar(cache,clave,json,seg){
 const n=Math.ceil(json.length/CACHE_PARTE);if(n>CACHE_MAX_PARTES)return; // demasiado grande: se recalcula
 const partes={};for(let i=0;i<n;i++)partes[clave+'_'+i]=json.slice(i*CACHE_PARTE,(i+1)*CACHE_PARTE);
 try{cache.putAll(partes,seg);cache.put(clave,'PARTES:'+n,seg);}catch(err){console.log(err);}
}
function cacheLeer(cache,clave){
 const idx=cache.get(clave);if(!idx)return null;
 const m=/^PARTES:(\d+)$/.exec(idx);if(!m)return idx;
 const claves=[];for(let i=0;i<Number(m[1]);i++)claves.push(clave+'_'+i);
 const v=cache.getAll(claves);if(claves.some(k=>v[k]==null))return null;
 return claves.map(k=>v[k]).join('');
}
// Métricas de validación guardadas por el último reentrenamiento. Si no hay (primera vez), se calculan.
function metricasGuardadas(ejemplos){
 const props=PropertiesService.getScriptProperties(),t=props.getProperty('METRICAS_ML');
 if(t)try{return JSON.parse(t);}catch(err){}
 const m=evaluarML(ejemplos);props.setProperty('METRICAS_ML',JSON.stringify(m));return m;
}
// Reentrenar en segundo plano (≈1 min después), para que el teléfono no espere. Un solo disparador pendiente.
function programarReentreno(){
 try{
  const cache=CacheService.getScriptCache();if(cache.get('REENTRENO_PROGRAMADO'))return;
  cache.put('REENTRENO_PROGRAMADO','1',120);
  if(!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='reentrenoProgramado'))
   ScriptApp.newTrigger('reentrenoProgramado').timeBased().after(60*1000).create();
 }catch(err){console.log('No se programó el reentrenamiento: '+err);}
}
function reentrenoProgramado(){
 ScriptApp.getProjectTriggers().forEach(t=>{if(t.getHandlerFunction()==='reentrenoProgramado')ScriptApp.deleteTrigger(t);});
 CacheService.getScriptCache().remove('REENTRENO_PROGRAMADO');
 reentrenarModelo();
}
function reentrenarModelo(){
 const libro=SpreadsheetApp.openById(RETORNOS_ID),d=cargarDatos(libro);
 // Validación completa (lenta): se guarda para que cargarDatos no la repita en cada escaneo.
 d.metricas=evaluarML(d.modelo.ejemplos);
 PropertiesService.getScriptProperties().setProperty('METRICAS_ML',JSON.stringify(d.metricas));
 invalidarModelo();
 const h=libro.getSheetByName('Modelo ML');
 if(!h)return;
 const m=d.metricas,filas=[['Modelo','Naive Bayes categórico supervisado'],['Entrenamiento',new Date()],['Guías únicas confirmadas',m.total],['Validación','Una guía fuera del entrenamiento por prueba'],['Predicciones aceptadas en validación',m.aceptados],['Aciertos en predicciones aceptadas',m.correctos],['Precisión observada',m.precision],['Umbral de puntaje',0.98],['Soporte mínimo de ejemplos similares',3],['Actualización','Inmediata al corregir C; referencias/catálogo se refrescan cada 5 minutos'],['Límite','El puntaje del modelo no es garantía de exactitud. C permite corregir; no entrena con sus propias predicciones.'],['Paquetería','Guías confirmadas']];
 Object.entries(d.modelo.clases).forEach(([c,v])=>filas.push([c,v.n]));
 h.getRange(1,1,Math.max(h.getLastRow(),filas.length),2).clearContent();
 h.getRange(1,1,filas.length,2).setValues(filas);h.getRange('B2').setNumberFormat('dd/MM/yyyy HH:mm:ss');h.getRange('B7:B8').setNumberFormat('0.0%');
 console.log(JSON.stringify(m));
}
// Naive Bayes categórico supervisado. Solo aprende de catálogo y referencias etiquetadas.
function rasgosML(g) {
  return [String(g.length),g.replace(/[0-9]/g,'#').replace(/[A-Z]/g,'A'),
    g.slice(0,2),g.slice(0,3),g.slice(0,4),
    (g.match(/^[A-Z]+/)||[''])[0],(g.match(/[A-Z]+$/)||[''])[0]];
}
function entrenarML(ejemplos) {
  const m={clases:{},vocab:[],ejemplos:ejemplos};
  ejemplos.forEach(([g,c])=>{
    if(!m.clases[c])m.clases[c]={n:0,f:[]};const k=m.clases[c];k.n++;
    rasgosML(g).forEach((v,i)=>{if(!k.f[i])k.f[i]={};k.f[i][v]=(k.f[i][v]||0)+1;
      if(!m.vocab[i])m.vocab[i]={};m.vocab[i][v]=true;});
  });return m;
}
function predecirML(g,m) {
  const f=rasgosML(g),scores=Object.keys(m.clases).map(c=>{
    const k=m.clases[c];let s=0;
    f.forEach((v,i)=>s+=Math.log(((k.f[i]||{})[v]||0)+1)-Math.log(k.n+Object.keys(m.vocab[i]||{}).length+1));
    return {carrier:c,score:s};
  }).sort((a,b)=>b.score-a.score);
  if(!scores.length)return {carrier:'Por identificar',aceptar:false,puntaje:0,soporte:0};
  const best=scores[0],sum=scores.reduce((s,r)=>s+Math.exp(r.score-best.score),0);
  const cercanos=m.ejemplos.filter(([x])=>x.length===g.length&&x.slice(0,3)===g.slice(0,3)&&rasgosML(x)[1]===f[1]);
  const soporte=cercanos.filter(r=>r[1]===best.carrier).length;
  const conflicto=cercanos.some(r=>r[1]!==best.carrier),puntaje=1/sum;
  return {carrier:best.carrier,puntaje,soporte,aceptar:puntaje>=0.98&&soporte>=3&&!conflicto};
}
function evaluarML(ejemplos) {
  let aceptados=0,correctos=0;
  ejemplos.forEach(([g,c],i)=>{const r=predecirML(g,entrenarML(ejemplos.filter((_,j)=>j!==i)));
    if(r.aceptar){aceptados++;if(r.carrier===c)correctos++;}});
  return {total:ejemplos.length,aceptados,correctos,precision:aceptados?correctos/aceptados:0};
}
function ejemplosConfirmados(d) {
  const ejemplos=[];
  const keys=new Set([...Object.keys(d.referencia),...Object.keys(d.local)]);
  keys.forEach(g=>{const a=d.local[g]||d.referencia[g];if(a.length===1)ejemplos.push([g,a[0]]);});
  return ejemplos;
}
function llaveDuplicado(raw) {
  const g=normalizar(raw);
  // Misma etiqueta DHL con y sin el identificador J.
  if(/^JJD/.test(g))return g.slice(1);
  // Misma guía FedEx escaneada completa o con su tracking de 12/14 dígitos.
  if(FDX1D.test(g)){
    const t=g.slice(20);return t.startsWith('00')?t.slice(2):t;
  }
  return g;
}
function planDuplicados(actuales,inicio,guias,oldValue) {
  const fin=inicio+guias.length,seen={},resultado=[];
  actuales.forEach((raw,i)=>{const row=i+2;if(row>=inicio&&row<fin)return;const k=llaveDuplicado(raw);if(k&&!seen[k])seen[k]=row;});
  guias.forEach((raw,i)=>{const row=inicio+i,k=llaveDuplicado(raw);
    if(k&&seen[k])resultado.push({fila:row,rechazar:true,original:seen[k],restaurar:guias.length===1&&oldValue!==undefined?oldValue:''});
    else{if(k)seen[k]=row;resultado.push({fila:row,rechazar:false});}
  });return resultado;
}

// ---- Utilidades compartidas con la app ----
// Hojas de cálculo toma como fórmula un texto que empieza con = + - @ (ej. "-llegó dos veces" → #ERROR!).
// El apóstrofo inicial lo guarda como texto y no se ve en la celda.
// También: saltos de línea y tabuladores pasan a espacio, se quitan otros caracteres de control,
// se recortan espacios y se limita la longitud (TEXTO_MAX).
const TEXTO_MAX=250;
function textoLimpio(v){
 return (v==null?'':String(v)).replace(/[\r\n\t]+/g,' ').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,TEXTO_MAX);
}
// Para escribir en la hoja: texto limpio y, si empieza como fórmula, con apóstrofo.
function textoSeguro(v){const s=textoLimpio(v);return /^[=+\-@]/.test(s)?"'"+s:s;}
function ultimaFilaGuia(h){
 const n=h.getMaxRows()-1;if(n<1)return 1;
 const v=h.getRange(2,COL.guia,n,1).getDisplayValues();
 for(let i=v.length-1;i>=0;i--)if(v[i][0])return i+2;
 return 1;
}
// Siguiente ID R-000001. Llamar siempre dentro del bloqueo del script.
// Se guarda el último ID entregado para no repetir el de un registro borrado.
function siguienteId(h){
 const n=h.getMaxRows()-1,props=PropertiesService.getScriptProperties();let max=Number(props.getProperty('ULTIMO_ID')||0);
 h.getRange(2,COL.id,n,1).getDisplayValues().forEach(r=>{const m=/^R-(\d+)$/.exec(r[0]);if(m)max=Math.max(max,Number(m[1]));});
 props.setProperty('ULTIMO_ID',String(max+1));
 return 'R-'+String(max+1).padStart(6,'0');
}
function registrarBitacora(libro,id,guia,campo,anterior,nuevo,operador,motivo){
 const h=libro.getSheetByName('Bitácora');if(!h)return;
 // Una sola escritura: el apóstrofo guarda la guía como texto. La columna A tiene formato de fecha y hora.
 h.appendRow([new Date(),id,guia?"'"+String(guia):'',campo,textoSeguro(anterior),textoSeguro(nuevo),textoSeguro(operador),textoSeguro(motivo)]);
}
// Revisa cada regla contra el Catálogo y las Referencias. Ejecutar después de editar Reglas.
function validarReglas(){
 soloEditor();invalidarModelo();
 const libro=SpreadsheetApp.openById(RETORNOS_ID),d=cargarDatos(libro),filas=[];
 const conf=Object.assign({},d.referencia,d.local);
 Object.keys(conf).forEach(g=>{
  const etiqueta=conf[g],formato=paqueteriasPorFormato(g,d);
  if(formato.length>1)filas.push([g,etiqueta.join('/'),formato.join('/'),'Coincide con varias reglas']);
  else if(formato.length===1&&!etiqueta.includes(formato[0]))filas.push([g,etiqueta.join('/'),formato[0],'La regla contradice la paquetería confirmada']);
  if(etiqueta.length>1)filas.push([g,etiqueta.join('/'),formato.join('/'),'Catálogo y referencias no coinciden']);
 });
 let h=libro.getSheetByName('Revisión de reglas');if(!h)h=libro.insertSheet('Revisión de reglas');
 h.clearContents();
 h.getRange(1,1,2,4).setValues([['Revisado',new Date(),'Guías revisadas',Object.keys(conf).length],['Guía','Paquetería confirmada','Paquetería por formato','Problema']]);
 h.getRange('B1').setNumberFormat('dd/MM/yyyy HH:mm:ss');
 if(filas.length)h.getRange(3,1,filas.length,4).setNumberFormat('@').setValues(filas);
 else h.getRange(3,1).setValue('Sin conflictos');
 console.log('Conflictos de reglas: '+filas.length);return filas.length;
}
