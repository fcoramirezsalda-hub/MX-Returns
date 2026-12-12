// Pantalla de MedicionMX: paquete → foto de arriba → foto de lado → medidas → medida a mano → guardar.
/* global Medir, Servicio, Almacen */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const CLAVE_EST = 'medicion.estacion', CLAVE_FOCAL = 'medicion.focales', CLAVE_SIG = 'medicion.siguiente', CLAVE_CALIB = 'medicion.calibracion';

  // ---------- Texto seguro ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const limpiarCodigo = s => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);

  // ---------- Configuración ----------
  function leerEstacion() {
    try { return Medir.estacion(JSON.parse(localStorage.getItem(CLAVE_EST) || 'null')); } catch (e) { return Medir.estacion(); }
  }
  let est = leerEstacion();

  function focales() { try { return JSON.parse(localStorage.getItem(CLAVE_FOCAL) || '[]'); } catch (e) { return []; } }
  function focalRespaldo() {
    const l = focales().slice().sort((a, b) => a - b);
    return l.length >= 3 ? l[Math.floor(l.length / 2)] : null;
  }

  // ---------- Cálculo (worker si se puede) ----------
  let worker = null, sig = 1;
  const pendientes = {}, fotosLocales = { arriba: null, lado: null };
  try {
    worker = new Worker('trabajador.js');
    worker.onmessage = e => { const p = pendientes[e.data.id]; if (!p) return; delete pendientes[e.data.id]; if (e.data.ok) p.ok(e.data.r); else p.ko(new Error(e.data.error)); };
    worker.onerror = ev => {
      ev.preventDefault && ev.preventDefault();
      worker = null; // sin worker: lo pendiente se hace en la pantalla
      Object.keys(pendientes).forEach(id => { const p = pendientes[id]; delete pendientes[id]; local(p.msg).then(p.ok, p.ko); });
    };
  } catch (e) { worker = null; }

  function local(msg) {
    return new Promise((ok, ko) => setTimeout(() => { try { ok(Servicio.atender(msg, fotosLocales)); } catch (e) { ko(e); } }, 40));
  }
  function llamar(msg) {
    if (!worker) return local(msg);
    return new Promise((ok, ko) => { const id = sig++; pendientes[id] = { ok, ko, msg }; worker.postMessage(Object.assign({ id }, msg)); });
  }

  // ---------- Estado de la medición en curso ----------
  let actual = null;
  function vacio() { return { arriba: null, lado: null, resultado: null, tipo: 'caja' }; }
  // arriba/lado: { canvas (foto reducida), blob (JPG), rev (revisión de la foto sola) }

  // ---------- Avisos y espera ----------
  let tAviso = null;
  function aviso(txt, ms) {
    const a = $('aviso'); a.textContent = txt; a.style.display = 'block';
    clearTimeout(tAviso); tAviso = setTimeout(() => { a.style.display = 'none'; }, ms || 3500);
  }
  function espera(txt) { $('esperaTxt').textContent = txt || ''; $('espera').style.display = txt ? 'flex' : 'none'; }

  // ---------- Fotos ----------
  let tomando = null;
  function tomar(cual) {
    if (cual === 'lado' && !(actual.arriba && actual.arriba.rev && actual.arriba.rev.ok)) aviso('Conviene tomar primero la de arriba; se puede de todos modos.');
    tomando = cual;
    const inp = $('archivo'); inp.value = ''; inp.click();
  }

  function cargarImagen(archivo) {
    if (window.createImageBitmap) {
      return createImageBitmap(archivo, { imageOrientation: 'from-image' }).catch(() => porImg(archivo));
    }
    return porImg(archivo);
  }
  function porImg(archivo) {
    return new Promise((ok, ko) => {
      const im = new Image(); im.onload = () => ok(im); im.onerror = () => ko(new Error('No se pudo abrir la foto.'));
      im.src = URL.createObjectURL(archivo);
    });
  }
  const aBlob = (cv, q) => new Promise(ok => cv.toBlob(ok, 'image/jpeg', q));

  // Foto elegida → canvas reducido al tamaño de proceso y sus píxeles.
  async function reducirFoto(archivo) {
    const im = await cargarImagen(archivo);
    const w0 = im.width, h0 = im.height, k = Math.min(1, est.maxLado / Math.max(w0, h0));
    const cv = document.createElement('canvas');
    cv.width = Math.round(w0 * k); cv.height = Math.round(h0 * k);
    const cx = cv.getContext('2d');
    cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(im, 0, 0, cv.width, cv.height);
    if (im.close) im.close();
    return { cv, w0, h0, datos: cx.getImageData(0, 0, cv.width, cv.height) };
  }

  async function alElegirFoto(archivo) {
    const cual = tomando;
    if (!archivo || !cual) return;
    if (cual === 'calib') return fotoCalibracion(archivo);
    espera('Procesando la foto de ' + cual + '…');
    try {
      const { cv, w0, h0, datos } = await reducirFoto(archivo);
      const blob = await aBlob(cv, 0.92);
      actual[cual] = { canvas: cv, blob, rev: null, original: [w0, h0] };
      actual.resultado = null;
      const rev = await llamar({ tipo: 'foto', cual, img: { width: datos.width, height: datos.height, data: datos.data }, estacion: est, focalRespaldo: focalRespaldo() });
      actual[cual].rev = rev;
      pintarFoto(cual);
      if (actual.arriba && actual.arriba.rev && actual.arriba.rev.ok) await calcular();
      else pintarResultado();
    } catch (e) {
      aviso('Error: ' + e.message, 6000);
    } finally {
      espera('');
    }
  }

  async function calcular() {
    espera('Calculando medidas…');
    try {
      actual.resultado = await llamar({ tipo: 'medir', estacion: est, focalRespaldo: focalRespaldo() });
    } catch (e) {
      actual.resultado = { ok: false, error: e.message };
    }
    pintarFoto('arriba'); pintarFoto('lado'); pintarResultado();
    espera('');
  }

  // ---------- Dibujo sobre las fotos ----------
  function pintarFoto(cual) {
    const f = actual[cual], caja = $(cual === 'arriba' ? 'fArriba' : 'fLado'), cv = $(cual === 'arriba' ? 'cvArriba' : 'cvLado');
    const est_ = $(cual === 'arriba' ? 'eArriba' : 'eLado'), card = $(cual === 'arriba' ? 'cArriba' : 'cLado');
    const btn = $(cual === 'arriba' ? 'bArriba' : 'bLado'), n = $(cual === 'arriba' ? 'nArriba' : 'nLado');
    if (!f) { caja.style.display = 'none'; est_.textContent = ''; card.className = 'card'; n.textContent = ''; btn.textContent = btn.textContent.replace('Repetir', 'Tomar'); return; }
    btn.textContent = '📷 Repetir foto de ' + cual;
    caja.style.display = 'block';
    const k = Math.min(1, 1000 / Math.max(f.canvas.width, f.canvas.height));
    cv.width = Math.round(f.canvas.width * k); cv.height = Math.round(f.canvas.height * k);
    const g = cv.getContext('2d');
    g.drawImage(f.canvas, 0, 0, cv.width, cv.height);
    const rev = f.rev || {}, res = actual.resultado && actual.resultado.ok ? actual.resultado : null;
    const linea = (pts, color, ancho, cerrar, punteada) => {
      if (!pts || pts.some(p => !p)) return;
      g.beginPath(); g.strokeStyle = color; g.lineWidth = ancho; g.setLineDash(punteada ? [8, 6] : []);
      pts.forEach((p, i) => (i ? g.lineTo(p.x * k, p.y * k) : g.moveTo(p.x * k, p.y * k)));
      if (cerrar) g.closePath();
      g.stroke(); g.setLineDash([]);
    };
    const usados = cual === 'arriba' ? Medir.geometriaEstacion(est).idsPiso : null;
    marcarArucos(g, k, rev.marcadores, m => (usados ? usados.includes(m.id) && !(rev.descartados || []).includes(m.id) : (m.id >= est.poste.idMin && m.id <= est.poste.idMax)), linea);
    if (cual === 'arriba') {
      if (res && res.dibujo) {
        linea(res.dibujo.arriba.huella, '#fbbc04', 3, true, true);
        linea(res.dibujo.arriba.tapa, '#1a73e8', 3, true);
      } else if (rev.contorno) linea(rev.contorno, '#fbbc04', 3, true);
    } else if (res && res.dibujo && res.dibujo.lado.tapa) {
      const b = res.dibujo.lado.base, t = res.dibujo.lado.tapa;
      linea(b, '#fbbc04', 2, true, true);
      for (let i = 0; i < 4; i++) linea([b[i], t[i]], '#fbbc04', 2, false, true);
      linea(t, '#1a73e8', 3, true);
    }
    // Estado de la foto.
    let clase = 'ok', txt;
    if (!rev.ok) { clase = 'err'; txt = '❌ ' + (rev.error || 'No se pudo revisar la foto.'); }
    else if (cual === 'arriba') {
      txt = `✅ ArUco del piso ${rev.piso.length}/${rev.pisoTotal} · error ${fmt(rev.errorEsquinasMm, 1)} mm · PDA a ${fmt(rev.alturaCamara / 1000, 2)} m, ${fmt(rev.inclinacion, 0)}° de inclinación` +
        (rev.lente ? ' · lente corregido' : '');
    } else {
      const total = est.poste.idMax - est.poste.idMin + 1;
      txt = `✅ Poste ${rev.poste.length}/${total} · error ${fmt(rev.errorPostePx, 1)} px · PDA a ${fmt(rev.alturaCamara / 1000, 2)} m, ${fmt(rev.inclinacion, 0)}° hacia abajo`;
      if (rev.poste.length < 5) clase = 'warn';
    }
    if (rev.ok && rev.avisos && rev.avisos.length) { clase = 'warn'; txt += '<br>⚠️ ' + rev.avisos.map(esc).join('<br>⚠️ '); }
    est_.innerHTML = rev.ok ? txt : esc(txt);
    est_.className = 'estado ' + clase;
    card.className = 'card ' + clase;
    n.textContent = f.original ? `${f.original[0]}×${f.original[1]}` : '';
  }

  const fmt = (v, d) => (v == null || isNaN(v) ? '—' : Number(v).toFixed(d));

  // ArUco leídos sobre la foto: en verde los que se usan, en gris los demás.
  function marcarArucos(g, k, marcadores, util, linea) {
    (marcadores || []).forEach(m => {
      const u = util(m);
      linea(m.esquinas, u ? '#34a853' : '#9aa0a6', 3, true);
      g.fillStyle = u ? '#34a853' : '#9aa0a6'; g.font = 'bold 16px Arial';
      g.fillText(String(m.id), m.esquinas[0].x * k + 3, m.esquinas[0].y * k - 4);
    });
  }

  function pintarResultado() {
    const r = actual.resultado, md = $('medidas').children;
    const poner = (i, v, confiable) => { md[i].querySelector('b').textContent = v == null ? '—' : fmt(v, 1); md[i].className = v != null && confiable === false ? 'no' : ''; };
    if (!r || !r.ok) {
      [0, 1, 2].forEach(i => poner(i, null));
      $('tam').textContent = '';
      $('confia').innerHTML = r && r.error ? `<span class="chip err">${esc(r.error)}</span>` : '';
      $('detalle').textContent = '';
      $('cRes').className = 'card' + (r && r.error ? ' err' : '');
    } else {
      poner(0, r.largo, r.confiable.largo); poner(1, r.ancho, r.confiable.ancho); poner(2, r.alto, r.confiable.alto);
      $('tam').innerHTML = `<span class="chip">Tamaño ${esc(r.tamano)}</span>`;
      const chips = [];
      chips.push(r.confiable.largo ? '<span class="chip ok">Largo y ancho confiables</span>' : '<span class="chip warn">Largo y ancho: revisar</span>');
      chips.push(r.confiable.alto ? '<span class="chip ok">Alto confiable</span>' : '<span class="chip warn">Alto: revisar</span>');
      const motivos = [].concat(r.motivos.largoAncho.map(m => 'Largo/ancho: ' + m), r.motivos.alto.map(m => 'Alto: ' + m));
      $('confia').innerHTML = chips.join('') + (motivos.length ? '<div class="det">' + motivos.map(esc).join('<br>') + '</div>' : '');
      const a = r.arriba || {}, l = r.lado || {};
      $('detalle').innerHTML = esc(`Arriba: ${fmt(a.errorEsquinasMm, 1)} mm, PDA a ${fmt(a.alturaCamara, 0)} mm, focal de ${a.focal || '—'}.`) +
        (l.ok ? esc(` Lado: poste ${l.poste.length} ArUco, ${fmt(l.errorPostePx, 1)} px, PDA a ${fmt(l.alturaCamara, 0)} mm y ${fmt(l.distanciaPoste, 0)} mm del poste, focal ${fmt(l.focalRelativa, 3)}.`) : '') +
        (r.altura ? esc(` Borde de la tapa: ×${fmt(r.altura.contraste, 1)} sobre el fondo.`) : '') + esc(` ${r.version}`);
      $('cRes').className = 'card ' + (r.confiable.largo && r.confiable.alto ? 'ok' : 'warn');
    }
    $('bGuardar').disabled = !(actual.arriba && actual.arriba.blob);
    pintarDif();
  }

  function manoOrdenada() {
    const v = id => { const x = parseFloat(String($(id).value).replace(',', '.')); return isFinite(x) && x > 0 ? +x.toFixed(1) : null; };
    let L = v('mLargo'), A = v('mAncho');
    if (L != null && A != null && A > L) { const t = L; L = A; A = t; }
    return { largo: L, ancho: A, alto: v('mAlto') };
  }

  function pintarDif() {
    const r = actual.resultado, m = manoOrdenada();
    if (!r || !r.ok || (m.largo == null && m.ancho == null && m.alto == null)) { $('dif').innerHTML = ''; return; }
    const parte = (nombre, calc, mano) => {
      if (calc == null || mano == null) return '';
      const d = calc - mano, c = Math.abs(d) <= 2 ? 'ok' : 'err';
      return `<span class="chip ${c}">${nombre} ${d >= 0 ? '+' : ''}${d.toFixed(1)} cm</span>`;
    };
    $('dif').innerHTML = 'Diferencia: ' + parte('L', r.largo, m.largo) + parte('A', r.ancho, m.ancho) + parte('H', r.alto, m.alto);
  }

  // ---------- Guardar ----------
  function siguienteId() {
    const n = (parseInt(localStorage.getItem(CLAVE_SIG) || '1', 10) || 1);
    localStorage.setItem(CLAVE_SIG, String(n + 1));
    return 'M-' + String(n).padStart(4, '0');
  }

  function fechaLocal() {
    const d = new Date(), p = x => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  async function guardar() {
    const paquete = limpiarCodigo($('paquete').value);
    if (!paquete) { aviso('Escanea o escribe el paquete (R-xxxxxx o la guía).'); $('paquete').focus(); return; }
    if (!actual.arriba) { aviso('Falta la foto de arriba.'); return; }
    const reg = {
      id: siguienteId(), fecha: fechaLocal(), paquete, tipo: actual.tipo,
      mano: manoOrdenada(), nota: String($('nota').value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200),
      resultado: actual.resultado, fotoArriba: actual.arriba.blob, fotoLado: actual.lado ? actual.lado.blob : null,
      estacion: est, focalRespaldo: focalRespaldo()
    };
    espera('Guardando…');
    try {
      await Almacen.guardar(reg);
      const r = reg.resultado;
      if (r && r.ok && r.lado && r.lado.ok && r.lado.errorPostePx < 1.5 && r.lado.poste.length >= 5) {
        const l = focales(); l.push(r.lado.focalRelativa);
        localStorage.setItem(CLAVE_FOCAL, JSON.stringify(l.slice(-25)));
      }
      try {
        await Almacen.copiarAlPda(reg, await Almacen.todos());
      } catch (e) { aviso('Guardada en la app, pero no se pudo copiar al PDA: ' + e.message, 6000); }
      aviso(`Guardada ${reg.id} (${paquete}).`);
      nuevo();
    } catch (e) {
      aviso('No se pudo guardar: ' + e.message, 6000);
    } finally { espera(''); }
  }

  function nuevo() {
    actual = vacio();
    llamar({ tipo: 'limpiar' }).catch(() => {});
    $('paquete').value = ''; $('nota').value = '';
    ['mLargo', 'mAncho', 'mAlto'].forEach(id => { $(id).value = ''; });
    document.querySelectorAll('#tipo button').forEach(b => b.classList.toggle('on', b.dataset.v === 'caja'));
    ['arriba', 'lado'].forEach(pintarFoto);
    $('bArriba').textContent = '📷 Tomar foto de arriba'; $('bLado').textContent = '📷 Tomar foto de lado';
    pintarResultado();
    window.scrollTo(0, 0);
    $('paquete').focus();
  }

  // ---------- Lista y resultado de la prueba ----------
  let registros = [], urls = [];
  async function pintarLista() {
    registros = await Almacen.todos();
    $('nLista').textContent = registros.length + ' guardadas';
    $('dondeCopia').textContent = 'Copia automática: ' + Almacen.dondeSeCopia();
    // Errores contra la medida a mano.
    const errores = { largo: [], ancho: [], alto: [] }, confiables = { largo: [], ancho: [], alto: [] };
    for (const g of registros) {
      const r = g.resultado, m = g.mano || {};
      if (!r || !r.ok) continue;
      for (const k of ['largo', 'ancho', 'alto']) {
        if (r[k] == null || m[k] == null) continue;
        const e = Math.abs(r[k] - m[k]);
        errores[k].push(e);
        if (r.confiable && r.confiable[k]) confiables[k].push(e);
      }
    }
    const caja = (k, nombre) => {
      const l = errores[k];
      if (!l.length) return `<div><b>—</b><span>${nombre}</span></div>`;
      const prom = l.reduce((s, v) => s + v, 0) / l.length, dentro = l.filter(v => v <= 2).length / l.length * 100;
      return `<div><b>${dentro.toFixed(0)}%</b><span>${nombre} ≤ 2 cm<br>error medio ${prom.toFixed(1)} cm<br>peor ${Math.max(...l).toFixed(1)} cm</span></div>`;
    };
    $('stats').innerHTML = caja('largo', 'Largo') + caja('ancho', 'Ancho') + caja('alto', 'Alto');
    const n = errores.largo.length;
    const nc = confiables.alto.length;
    $('statsDet').textContent = `${n} de ${registros.length} con medida a mano (meta de la prueba: 50). ` +
      (nc ? `Solo las marcadas como confiables: alto ≤ 2 cm en ${(confiables.alto.filter(v => v <= 2).length / nc * 100).toFixed(0)}% de ${nc}.` : '');
    const filas = registros.slice().reverse().map(g => {
      const r = g.resultado || {}, m = g.mano || {};
      const calc = r.ok ? `${fmt(r.largo, 1)}×${fmt(r.ancho, 1)}×${fmt(r.alto, 1)}` : '<span class="chip err">error</span>';
      const mano = m.largo != null ? `${fmt(m.largo, 1)}×${fmt(m.ancho, 1)}×${fmt(m.alto, 1)}` : '—';
      const ds = r.ok ? ['largo', 'ancho', 'alto'].map(k => (r[k] != null && m[k] != null ? Math.abs(r[k] - m[k]) : null)).filter(v => v != null) : [];
      const peor = ds.length ? Math.max(...ds) : null;
      return `<tr data-id="${esc(g.id)}"><td>${esc(g.id)}<br><small>${esc(g.paquete)}</small></td><td>${calc}</td><td>${mano}</td><td>${peor == null ? '—' : `<span class="chip ${peor <= 2 ? 'ok' : 'err'}">${peor.toFixed(1)}</span>`}</td></tr>`;
    });
    $('tabla').innerHTML = '<tr><th>Medición</th><th>Calculado (cm)</th><th>A mano</th><th>Peor dif.</th></tr>' + filas.join('');
    $('tabla').querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', () => verRegistro(tr.dataset.id)));
  }

  function verRegistro(id) {
    const g = registros.find(x => x.id === id);
    if (!g) return;
    urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
    const u = b => { const x = URL.createObjectURL(b); urls.push(x); return x; };
    const r = g.resultado || {};
    const filaCsv = Almacen.fila(g);
    $('verReg').style.display = 'block';
    $('verReg').innerHTML = `<p class="lbl"><span>${esc(g.id)} · ${esc(g.paquete)}</span><span>${esc(g.fecha)}</span></p>
      <div class="det">${esc(r.ok ? `Calculado ${r.largo} × ${r.ancho} × ${r.alto ?? '—'} cm (${r.tamano})` : 'Error: ' + (r.error || 'sin cálculo'))}<br>
      ${esc(`A mano ${filaCsv.mano_largo_cm || '—'} × ${filaCsv.mano_ancho_cm || '—'} × ${filaCsv.mano_alto_cm || '—'} cm · ${g.tipo}`)}<br>${esc(filaCsv.motivos)} ${esc(g.nota || '')}</div>
      ${g.fotoArriba ? `<img src="${u(g.fotoArriba)}" style="width:100%;margin-top:6px;border-radius:8px">` : ''}
      ${g.fotoLado ? `<img src="${u(g.fotoLado)}" style="width:100%;margin-top:6px;border-radius:8px">` : ''}
      <button class="btn err" style="margin-top:8px" id="bBorrarUno">Borrar ${esc(g.id)}</button>`;
    $('bBorrarUno').onclick = async () => {
      if (!confirm(`¿Borrar ${g.id} (${g.paquete})? No se puede deshacer.`)) return;
      await Almacen.borrar(g.id);
      $('verReg').style.display = 'none';
      pintarLista();
    };
    $('verReg').scrollIntoView({ behavior: 'smooth' });
  }

  async function exportar() {
    espera('Armando el .zip…');
    try {
      const regs = await Almacen.todos();
      if (!regs.length) { aviso('No hay mediciones guardadas.'); return; }
      const blob = await Almacen.paquete(regs, est);
      aviso(await Almacen.entregar(blob, `mediciones_${fechaLocal().replace(/[: ]/g, '-')}.zip`), 7000);
    } catch (e) { aviso('No se pudo exportar: ' + e.message, 6000); } finally { espera(''); }
  }
  async function exportarCsv() {
    const regs = await Almacen.todos();
    const blob = new Blob([Almacen.csv(regs)], { type: 'text/csv' });
    aviso(await Almacen.entregar(blob, `mediciones_${fechaLocal().replace(/[: ]/g, '-')}.csv`), 7000);
  }
  async function borrarTodo() {
    if (!confirm('¿Borrar TODAS las mediciones de este teléfono? Exporta antes el .zip. No se puede deshacer.')) return;
    if (!confirm('Segunda confirmación: se borran todas.')) return;
    await Almacen.borrarTodo();
    pintarLista();
  }

  // ---------- Ajustes ----------
  const AJUSTES = [
    ['cuadro', 'Lado del cuadro verde (mm)'],
    ['esquina', 'ArUco de las esquinas: cuadro negro (mm)', 'Medir con regla la etiqueta impresa (debe dar 90).'],
    ['poste.tam', 'ArUco del poste: cuadro negro (mm)', 'Debe dar 60.'],
    ['poste.paso', 'Separación de los ArUco del poste (mm)', 'El centro del ID n queda a (n − 10) × esto del piso.'],
    ['poste.lado', 'Poste en la esquina del fondo', null, ['derecha', 'izquierda']],
    ['poste.fueraX', 'Poste: de la orilla del cuadro al centro de su cara (mm)', 'Hacia afuera del cuadro, de lado (+ = fuera).'],
    ['poste.fueraY', 'Poste: de la orilla del fondo a la cara con ArUco (mm)', 'Hacia atrás (+ = fuera del cuadro).'],
    ['piso.porLado', 'ArUco extra en cada orilla del cuadro', '0 = solo las esquinas · 1 = a la mitad (ID 4–7) · 3 = a la mitad y a un cuarto (ID 4–7 y 22–29). Del mismo tamaño que los de las esquinas.', [0, 1, 3]],
    ['marca.distancia', '"X" del PDA: distancia a la orilla del frente (mm)', 'En línea con el poste.'],
    ['altoCamara', 'Altura aproximada del PDA en la foto de lado (mm)'],
    ['maxLado', 'Tamaño de proceso de la foto (px del lado mayor)', 'Más grande es más preciso y más lento.'],
    ['tamanos.S', 'Tamaño S hasta (cm del lado mayor)'],
    ['tamanos.M', 'Tamaño M hasta (cm del lado mayor)'],
    ['verde.tonoMin', 'Verde del piso: tono mínimo (°)'],
    ['verde.tonoMax', 'Verde del piso: tono máximo (°)'],
    ['verde.satMin', 'Verde del piso: saturación mínima (0–1)'],
    ['aperturaMm', 'Ignorar tiras de cinta más angostas que 2 × (mm)'],
    ['focal', 'Focal de la cámara (× lado mayor de la foto)', 'La pone "Calibrar cámara". Vacío = se calcula con la foto de lado.'],
    ['lente.k1', 'Lente: k1', 'La pone "Calibrar cámara". 0 = sin corregir.'],
    ['lente.k2', 'Lente: k2']
  ];
  const leer = (o, ruta) => ruta.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
  function pintarAjustes() {
    $('ajustes').innerHTML = AJUSTES.map(([ruta, etq, ayuda, opciones], i) => {
      const v = leer(est, ruta);
      const control = opciones
        ? `<select id="aj${i}" style="font-size:16px;padding:8px">${opciones.map(op => `<option ${String(op) === String(v) ? 'selected' : ''}>${op}</option>`).join('')}</select>`
        : `<input id="aj${i}" type="number" step="any" value="${v == null ? '' : esc(v)}">`;
      return `<label for="aj${i}">${esc(etq)}</label>${control}${ayuda ? `<small>${esc(ayuda)}</small>` : ''}`;
    }).join('');
    const l = focales(), fr = focalRespaldo();
    $('focalInfo').textContent = fr
      ? `Focal aprendida: ${fr.toFixed(4)} × lado mayor (mediana de ${l.length} fotos de lado buenas). Se usa en la foto de arriba cuando falta la de lado.`
      : `Aún no hay focal aprendida (${l.length} de 3 fotos de lado buenas).`;
    $('dondeCopia2').textContent = Almacen.dondeSeCopia();
    pintarCalibracion();
  }
  function guardarAjustes() {
    const cambios = {};
    AJUSTES.forEach(([ruta, , , opciones], i) => {
      const el = $('aj' + i);
      const v = opciones ? (typeof opciones[0] === 'number' ? Number(el.value) : el.value) : parseFloat(el.value);
      if (!opciones && !isFinite(v)) return;
      const partes = ruta.split('.');
      let o = cambios;
      for (let j = 0; j < partes.length - 1; j++) o = o[partes[j]] = o[partes[j]] || {};
      o[partes[partes.length - 1]] = v;
    });
    localStorage.setItem(CLAVE_EST, JSON.stringify(cambios));
    est = leerEstacion();
    aviso('Ajustes guardados. Las fotos nuevas se calculan con ellos.');
    pintarAjustes();
  }
  function restablecer() {
    if (!confirm('¿Volver a los valores de fábrica de la estación?')) return;
    localStorage.removeItem(CLAVE_EST); est = leerEstacion(); pintarAjustes();
  }
  function olvidarFocal() { localStorage.removeItem(CLAVE_FOCAL); pintarAjustes(); }

  // ---------- Calibrar cámara ----------
  // Se guardan solo los puntos de cada foto (no la imagen), así sobreviven a cerrar la app.
  let calibResultado = null;
  function obsCalib() { try { return JSON.parse(localStorage.getItem(CLAVE_CALIB) || '[]'); } catch (e) { return []; } }

  async function fotoCalibracion(archivo) {
    espera('Buscando los ArUco del piso…');
    try {
      const { cv, datos } = await reducirFoto(archivo);
      const o = await llamar({ tipo: 'calibFoto', img: { width: datos.width, height: datos.height, data: datos.data }, estacion: est });
      // Dibujo: la foto con los ArUco que leyó.
      const c = $('cvCalib'), k = Math.min(1, 1000 / Math.max(cv.width, cv.height));
      c.width = Math.round(cv.width * k); c.height = Math.round(cv.height * k);
      const g = c.getContext('2d');
      g.drawImage(cv, 0, 0, c.width, c.height);
      const linea = (pts, color, ancho) => { g.beginPath(); g.strokeStyle = color; g.lineWidth = ancho; pts.forEach((p, i) => (i ? g.lineTo(p.x * k, p.y * k) : g.moveTo(p.x * k, p.y * k))); g.closePath(); g.stroke(); };
      const ids = Medir.geometriaEstacion(est).idsPiso;
      marcarArucos(g, k, o.marcadores, m => ids.includes(m.id), linea);
      $('fCalib').style.display = 'block';
      if (o.ok) {
        const l = obsCalib();
        l.push({ ok: true, ancho: o.ancho, alto: o.alto, ids: o.ids, cubre: o.cubre, puntos: o.puntos });
        localStorage.setItem(CLAVE_CALIB, JSON.stringify(l.slice(-20)));
        calibResultado = null;
        aviso(`Foto ${l.length}: ${o.ids.length} ArUco del piso.`);
      } else aviso('No sirve: ' + o.error, 6000);
    } catch (e) {
      aviso('Error: ' + e.message, 6000);
    } finally { espera(''); pintarCalibracion(); }
  }

  async function calcularCalibracion() {
    const l = obsCalib();
    espera(`Calibrando con ${l.length} fotos…`);
    try {
      calibResultado = await llamar({ tipo: 'calibrar', obs: l, estacion: est });
    } catch (e) { calibResultado = { ok: false, error: e.message }; } finally { espera(''); pintarCalibracion(); }
  }

  function guardarCalibracion() {
    const r = calibResultado;
    if (!r || !r.ok) return;
    let cambios = {};
    try { cambios = JSON.parse(localStorage.getItem(CLAVE_EST) || '{}') || {}; } catch (e) { cambios = {}; }
    if (r.focalSegura) cambios.focal = r.focal; else delete cambios.focal;
    cambios.lente = { k1: r.k1, k2: r.k2 };
    localStorage.setItem(CLAVE_EST, JSON.stringify(cambios));
    est = leerEstacion();
    aviso('Calibración guardada: las fotos nuevas se corrigen con ella.');
    pintarAjustes();
  }
  function quitarCalibracion() {
    if (!confirm('¿Quitar la calibración de la cámara (focal y lente)?')) return;
    let cambios = {};
    try { cambios = JSON.parse(localStorage.getItem(CLAVE_EST) || '{}') || {}; } catch (e) { cambios = {}; }
    delete cambios.focal; delete cambios.lente;
    localStorage.setItem(CLAVE_EST, JSON.stringify(cambios));
    est = leerEstacion(); calibResultado = null; pintarAjustes();
  }
  function borrarFotosCalib() {
    if (!confirm('¿Borrar las fotos de calibración tomadas?')) return;
    localStorage.removeItem(CLAVE_CALIB); calibResultado = null; $('fCalib').style.display = 'none'; pintarCalibracion();
  }
  function quitarFotoCalib(i) {
    const l = obsCalib(); l.splice(i, 1);
    localStorage.setItem(CLAVE_CALIB, JSON.stringify(l)); calibResultado = null; pintarCalibracion();
  }

  function pintarCalibracion() {
    const l = obsCalib(), r = calibResultado, lenteHoy = est.lente && (est.lente.k1 || est.lente.k2);
    $('nCalib').textContent = `${l.length} fotos`;
    $('hoyCalib').innerHTML = lenteHoy
      ? `<span class="chip ok">Calibrada</span> focal ${est.focal ? fmt(est.focal, 4) : 'de la foto de lado'} · k1 ${fmt(est.lente.k1, 4)} · k2 ${fmt(est.lente.k2, 4)}`
      : '<span class="chip warn">Sin calibrar</span> el lente no se corrige.';
    $('lCalib').innerHTML = l.map((o, i) => `<div class="fila" style="margin-top:4px"><span>Foto ${i + 1}: ${o.ids.length} ArUco, cubre ${Math.round(o.cubre * 100)}% de la foto${r && r.ok && r.porVista && r.porVista[i] ? `, ${r.porVista[i].inclinacion}° · ${r.porVista[i].errorPx} px` : ''}</span><button class="btn lite" style="flex:0 0 70px;padding:6px" onclick="App.quitarFotoCalib(${i})">Quitar</button></div>`).join('');
    $('bCalibCalc').disabled = l.length < 4;
    let html = '';
    if (r && !r.ok) html = `<span class="chip err">${esc(r.error)}</span>`;
    else if (r) {
      html = `<b>${r.focalSegura ? `Focal ${fmt(r.focal, 4)}` : 'Focal sin definir'} · k1 ${fmt(r.k1, 4)} · k2 ${fmt(r.k2, 4)}</b><br>` +
        esc(`Error ${r.errorPx} px con el lente corregido (sin corregir: ${r.errorSinLentePx} px). El lente mueve ${r.desplazamientoEsquinaPx} px las esquinas de una foto de 2000 px.`) +
        (r.avisos.length ? '<br>⚠️ ' + r.avisos.map(esc).join('<br>⚠️ ') : '');
    }
    $('rCalib').innerHTML = html;
    $('bCalibGuardar').style.display = r && r.ok ? 'block' : 'none';
    $('bCalibQuitar').style.display = lenteHoy ? 'block' : 'none';
  }

  // ---------- Vistas ----------
  function vista(v) {
    ['medir', 'lista', 'ajustes'].forEach(x => {
      $('v' + x[0].toUpperCase() + x.slice(1)).classList.toggle('oculto', x !== v);
      $('t' + x[0].toUpperCase() + x.slice(1)).classList.toggle('on', x === v);
    });
    if (v === 'lista') pintarLista();
    if (v === 'ajustes') pintarAjustes();
    window.scrollTo(0, 0);
  }

  // ---------- Lector láser ----------
  // El APK manda cada lectura por Broadcast a escaneoNativo. En modo teclado (Inputbox) llega al campo con Enter.
  window.escaneoNativo = function (codigo) {
    const c = limpiarCodigo(codigo);
    if (!c) return;
    $('paquete').value = c;
    aviso('Paquete: ' + c);
    if ($('vMedir').classList.contains('oculto')) vista('medir');
  };

  // ---------- Arranque ----------
  function iniciar() {
    $('ver').textContent = Medir.VERSION;
    $('archivo').addEventListener('change', e => alElegirFoto(e.target.files && e.target.files[0]));
    $('paquete').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('paquete').value = limpiarCodigo($('paquete').value); $('paquete').blur(); } });
    document.querySelectorAll('#tipo button').forEach(b => b.addEventListener('click', () => {
      actual.tipo = b.dataset.v;
      document.querySelectorAll('#tipo button').forEach(x => x.classList.toggle('on', x === b));
    }));
    ['mLargo', 'mAncho', 'mAlto'].forEach(id => $(id).addEventListener('input', pintarDif));
    actual = vacio();
    pintarResultado();
  }

  window.App = {
    vista, tomar, guardar, nuevo, exportar, exportarCsv, borrarTodo, guardarAjustes, restablecer, olvidarFocal,
    calcularCalibracion, guardarCalibracion, quitarCalibracion, borrarFotosCalib, quitarFotoCalib
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
