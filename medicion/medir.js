// Medición de un paquete con dos fotos del PDA en la estación (cuadro verde con ArUco y poste con ArUco).
//
// Foto de arriba: los ArUco ID 0–3 de las esquinas dan la homografía piso→foto y la postura de la cámara.
//   La silueta de la caja (lo que no es verde) se lleva al piso y se le saca el rectángulo mínimo.
//   La cara de arriba está más cerca de la cámara que el piso, así que se ve más grande: se corrige con la altura.
// Foto de lado: los ArUco ID 11–21 del poste (a alturas conocidas) dan la postura de la cámara y su focal.
//   Para cada altura posible, la huella corregida de la foto de arriba se sube a esa altura y se proyecta en la foto;
//   la altura buena es la que pone los bordes de la cara de arriba sobre bordes reales de la imagen.
//   Así se corrige la perspectiva entre la caja y el poste sin suponer que están a la misma distancia.
(function (raiz) {
  'use strict';

  const esNode = typeof module !== 'undefined' && module.exports;
  const Geo = esNode ? require('./geometria.js') : raiz.Geo;
  const Vision = esNode ? require('./vision.js') : raiz.Vision;

  // Estación tal como se diseñó el 11/12/2026. Todo se puede cambiar en Ajustes (medidas reales de la impresión y del piso).
  const ESTACION = {
    cuadro: 1500,            // lado del cuadro verde (mm)
    esquina: 90,             // lado del cuadro negro de los ArUco de las esquinas (mm), etiqueta 4×6
    poste: {
      tam: 60,               // lado del cuadro negro de los ArUco del poste (mm)
      idMin: 11, idMax: 21,
      paso: 150,             // el centro del ID n está a (n − 10) × paso del piso
      lado: 'derecha',       // esquina del fondo donde está el poste: 'derecha' (junto al ID 2) o 'izquierda' (junto al ID 3)
      fueraX: 40,            // del borde del cuadro (derecho o izquierdo) al centro de la cara del poste, hacia afuera (mm)
      fueraY: 20             // del borde del fondo del cuadro a la cara del poste con los ArUco, hacia atrás (mm)
    },
    marca: { distancia: 500 }, // de la línea del frente del cuadro a la "X" del PDA (mm); en línea con el poste
    altoCamara: 1200,        // altura aproximada del PDA en la foto de lado (solo para empezar el ajuste)
    maxLado: 2000,           // las fotos se reducen a este lado mayor (px) antes de procesar
    resPiso: 2.5,            // mm por píxel del piso rectificado
    aperturaMm: 20,          // quita de la silueta tiras más angostas que 2 × esto (cinta de la cruz)
    verde: { tonoMin: 70, tonoMax: 175, satMin: 0.18, valorMin: 25 },
    focal: null,             // focal / lado mayor de la foto; se aprende de las fotos de lado (null = no se sabe aún)
    altoMin: 10, altoMax: 1200, pasoAlto: 2,
    tamanos: { S: 30, M: 60 } // cm del lado mayor: hasta S → S; hasta M → M; más → B
  };

  function estacion(cambios) {
    const e = JSON.parse(JSON.stringify(ESTACION));
    if (cambios) {
      for (const k of Object.keys(cambios)) {
        if (cambios[k] && typeof cambios[k] === 'object' && !Array.isArray(cambios[k]) && e[k] && typeof e[k] === 'object') Object.assign(e[k], cambios[k]);
        else e[k] = cambios[k];
      }
    }
    return e;
  }

  // Posiciones fijas en el mundo (mm) que salen de la configuración.
  function geometriaEstacion(est) {
    const S = est.cuadro, t = est.esquina;
    const der = est.poste.lado !== 'izquierda';
    const px = der ? S + est.poste.fueraX : -est.poste.fueraX;
    const py = S + est.poste.fueraY;
    return {
      esquinas: {
        0: { x0: 0, y0: 0 }, 1: { x0: S - t, y0: 0 }, 2: { x0: S - t, y0: S - t }, 3: { x0: 0, y0: S - t }
      },
      poste: { x: px, y: py },
      marca: { x: px, y: -est.marca.distancia }
    };
  }

  function esquinasMundo(g, id, t) {
    const e = g.esquinas[id];
    return [{ x: e.x0, y: e.y0 }, { x: e.x0 + t, y: e.y0 }, { x: e.x0 + t, y: e.y0 + t }, { x: e.x0, y: e.y0 + t }];
  }

  // Empareja cada punto previsto con la esquina detectada más cercana (sin repetir). null si alguna queda lejos.
  function emparejar(previstos, detectadas, maxDist) {
    const usadas = new Set(), out = [];
    for (const p of previstos) {
      let mejor = -1, md = Infinity;
      detectadas.forEach((d, i) => { if (usadas.has(i)) return; const dd = Math.hypot(d.x - p.x, d.y - p.y); if (dd < md) { md = dd; mejor = i; } });
      if (mejor < 0 || md > maxDist) return null;
      usadas.add(mejor); out.push(detectadas[mejor]);
    }
    return out;
  }

  function detalleMarcadores(lista) {
    return lista.map(m => ({ id: m.id, esquinas: m.esquinas.map(c => ({ x: +c.x.toFixed(1), y: +c.y.toFixed(1) })) }));
  }

  // Punto del piso (o a la altura h) en la foto de esa cámara.
  function aImagen(cam, p, h) { return Geo.proyectar(cam, [p.x, p.y, h || 0]); }

  function rms(v) { return v.length ? Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length) : 0; }
  const grados = r => r * 180 / Math.PI;

  // ---------- Foto de arriba ----------

  function medirArriba(img, est, opciones) {
    const o = opciones || {};
    const g = geometriaEstacion(est), t = est.esquina, S = est.cuadro;
    const marcadores = o.marcadores || Vision.detectarMarcadores(img, { esperados: [0, 1, 2, 3] });
    const esq = marcadores.filter(m => m.id >= 0 && m.id <= 3);
    const res = { ok: false, avisos: [], marcadores: marcadores.map(m => m.id), esquinasVistas: esq.map(m => m.id), marcadoresDetalle: detalleMarcadores(marcadores) };
    if (esq.length < 4) {
      res.error = `Se ven ${esq.length} de 4 ArUco de las esquinas (${[0, 1, 2, 3].filter(i => !esq.some(m => m.id === i)).map(i => 'falta ' + i).join(', ')}). Toma la foto más alto o más al centro.`;
      return res;
    }
    // 1) Homografía con los centros (no depende de cómo se pegó cada ArUco) y 2) con las 16 esquinas.
    const centrosMundo = esq.map(m => ({ x: g.esquinas[m.id].x0 + t / 2, y: g.esquinas[m.id].y0 + t / 2 }));
    const H0 = Geo.homografia(centrosMundo, esq.map(m => m.centro));
    if (!H0) { res.error = 'No se pudo ubicar el cuadro (ArUco de las esquinas mal leídos).'; return res; }
    const mundo = [], foto = [];
    for (const m of esq) {
      const wc = esquinasMundo(g, m.id, t);
      const par = emparejar(wc.map(p => Geo.aplicarH(H0, p)), m.esquinas, m.lado * 0.5);
      if (!par) continue;
      wc.forEach((p, i) => { mundo.push(p); foto.push(par[i]); });
    }
    const H = mundo.length >= 12 ? Geo.homografia(mundo, foto) : H0;
    const Hi = Geo.invertir3(H);
    const errPx = mundo.map((p, i) => { const q = Geo.aplicarH(H, p); return Math.hypot(q.x - foto[i].x, q.y - foto[i].y); });
    const errMm = foto.map((p, i) => { const q = Geo.aplicarH(Hi, p); return Math.hypot(q.x - mundo[i].x, q.y - mundo[i].y); });
    res.H = H;
    res.errorEsquinasPx = rms(errPx);
    res.errorEsquinasMm = rms(errMm);

    // Cámara: focal aprendida de las fotos de lado; si no hay, la de la homografía (solo si la foto está inclinada).
    const lado = Math.max(img.width, img.height), cx = (img.width - 1) / 2, cy = (img.height - 1) / 2;
    let f = o.focal || (est.focal ? est.focal * lado : null), origenFocal = o.focal ? 'foto de lado' : (est.focal ? 'ajustes' : null);
    if (!f) {
      const fh = Geo.focalDesdeH(H, cx, cy);
      if (fh && fh > 0.4 * lado && fh < 2 * lado) { f = fh; origenFocal = 'foto de arriba'; }
      else { f = 0.8 * lado; origenFocal = 'supuesta'; res.avisos.push('Focal supuesta: falta la foto de lado para calibrar la cámara.'); }
    }
    const cam = Geo.camaraDesdeH(H, f, cx, cy);
    res.camara = cam;
    res.origenFocal = origenFocal;
    res.inclinacion = grados(Math.acos(Math.min(1, -cam.R[2][2])));
    res.alturaCamara = cam.C[2];
    if (res.inclinacion > 20) res.avisos.push(`Foto inclinada ${res.inclinacion.toFixed(0)}°: tómala más recta hacia abajo.`);

    // Piso rectificado y silueta de la caja.
    const r = est.resPiso;
    const rect = Vision.rectificar(img, H, 0, 0, S, S, r, Geo);
    const m = t + 25, borde = 15;
    const excluir = [
      { x0: -1, y0: -1, x1: m, y1: m }, { x0: S - m, y0: -1, x1: S + 1, y1: m },
      { x0: S - m, y0: S - m, x1: S + 1, y1: S + 1 }, { x0: -1, y0: S - m, x1: m, y1: S + 1 },
      { x0: -1, y0: -1, x1: borde, y1: S + 1 }, { x0: S - borde, y0: -1, x1: S + 1, y1: S + 1 },
      { x0: -1, y0: -1, x1: S + 1, y1: borde }, { x0: -1, y0: S - borde, x1: S + 1, y1: S + 1 }
    ];
    let mask = Vision.mascaraCaja(rect, est.verde, excluir);
    const ra = Math.max(1, Math.round(est.aperturaMm / r));
    mask = Vision.abrir(mask, rect.width, rect.height, ra);
    const comps = Vision.componentes(mask, rect.width, rect.height).filter(c => c.n * r * r >= 4000);
    res.mascara = { ancho: rect.width, alto: rect.height, res: r, datos: mask };
    res.rectificada = rect;
    if (!comps.length) { res.error = 'No se ve el paquete sobre el cuadro verde.'; return res; }
    const comp = comps[0];
    if (comps.length > 1 && comps[1].n > comp.n * 0.25) res.avisos.push('Hay otra cosa sobre el cuadro además del paquete.');
    const pts = Vision.bordeComponente(comp, mask, rect);
    const hull = Geo.casco(pts);
    const mr = Geo.rectanguloMinimo(hull);
    // Extremos por perfil: no cuentan tiras delgadas pegadas a la caja (brazos de la cruz, una esquina de bolsa).
    const ext = extremosPorPerfil(comp, rect, mr);
    const areaRect = (ext.u[1] - ext.u[0]) * (ext.v[1] - ext.v[0]);
    res.silueta = {
      casco: hull, angulo: mr.angulo, u: ext.u, v: ext.v, uCasco: mr.u, vCasco: mr.v,
      area: comp.n * r * r, rectangularidad: Math.min(1, (comp.n * r * r) / areaRect),
      tocaBorde: bordeTocado(hull, S, m, borde)
    };
    if (res.silueta.tocaBorde) res.avisos.push('El paquete toca la orilla del cuadro o un ArUco: ponlo en el centro.');
    res.ok = true;
    return res;
  }

  // Perfil de la silueta sobre cada eje del rectángulo: cuántos píxeles hay en cada franja de res mm.
  // El borde está donde la franja deja de estar llena; las franjas con menos de 1/4 de lo normal (tiras) no cuentan.
  // La parte llena a medias de la franja del borde se suma como fracción, así que el borde sale con subpíxel.
  function extremosPorPerfil(comp, rect, mr) {
    const a = mr.angulo, c = Math.cos(a), s = Math.sin(a), r = rect.res, w = rect.width;
    const perfil = (eje, rango) => {
      const n = Math.ceil((rango[1] - rango[0]) / r) + 2, cuenta = new Float64Array(n);
      for (const k of comp.pixeles) {
        const i = k % w, j = (k - i) / w;
        const x = rect.x0 + (i + 0.5) * r, y = rect.y0 + (j + 0.5) * r;
        const q = eje === 'u' ? x * c + y * s : -x * s + y * c;
        const b = Math.floor((q - rango[0]) / r) + 1;
        if (b >= 0 && b < n) cuenta[b]++;
      }
      const ordenadas = Array.from(cuenta).filter(v => v > 0).sort((p, q) => p - q);
      const lleno = ordenadas[Math.floor(ordenadas.length * 0.7)] || 1;
      const umbral = 0.25 * lleno, completo = 0.75 * lleno;
      const ini = b => rango[0] + (b - 1) * r;
      let bi = cuenta.findIndex(v => v >= completo), bf = n - 1;
      while (bf > 0 && cuenta[bf] < completo) bf--;
      if (bi < 0) return rango;
      let izq = ini(bi), der = ini(bf) + r;
      for (let b = bi - 1; b >= 0 && cuenta[b] >= umbral; b--) izq -= r * Math.min(1, cuenta[b] / lleno);
      for (let b = bf + 1; b < n && cuenta[b] >= umbral; b++) der += r * Math.min(1, cuenta[b] / lleno);
      return [izq, der];
    };
    return { u: perfil('u', mr.u), v: perfil('v', mr.v) };
  }

  function bordeTocado(hull, S, m, borde) {
    const tol = borde + 6;
    return hull.some(p => p.x < tol || p.y < tol || p.x > S - tol || p.y > S - tol ||
      ((p.x < m + 6 || p.x > S - m - 6) && (p.y < m + 6 || p.y > S - m - 6)));
  }

  // Huella real (en el piso) para una altura h: la silueta vista desde arriba es la unión de la huella y de la cara
  // de arriba agrandada desde el nadir de la cámara (k = altura cámara / (altura cámara − h)). Por eje:
  //   si el nadir queda dentro, los dos extremos vienen de la cara de arriba; si queda fuera, el extremo cercano
  //   es la orilla del piso y el lejano la de arriba.
  function huella(arriba, h) {
    const s = arriba.silueta, C = arriba.camara.C, a = s.angulo;
    const k = C[2] / Math.max(1, C[2] - h);
    const n = { u: C[0] * Math.cos(a) + C[1] * Math.sin(a), v: -C[0] * Math.sin(a) + C[1] * Math.cos(a) };
    const corregir = (p, q, c) => [p >= c ? p : c + (p - c) / k, q <= c ? q : c + (q - c) / k];
    const u = corregir(s.u[0], s.u[1], n.u), v = corregir(s.v[0], s.v[1], n.v);
    const esquinas = [Geo.desdeUV(a, u[0], v[0]), Geo.desdeUV(a, u[1], v[0]), Geo.desdeUV(a, u[1], v[1]), Geo.desdeUV(a, u[0], v[1])];
    const du = u[1] - u[0], dv = v[1] - v[0];
    const centro = Geo.desdeUV(a, (u[0] + u[1]) / 2, (v[0] + v[1]) / 2);
    return { esquinas, centro, largo: Math.max(du, dv), ancho: Math.min(du, dv), angulo: a };
  }

  // ---------- Foto de lado ----------

  function calibrarLado(img, est, opciones) {
    const o = opciones || {};
    const g = geometriaEstacion(est), P = est.poste, s = P.tam;
    const esperados = [];
    for (let id = P.idMin; id <= P.idMax; id++) esperados.push(id);
    const marcadores = o.marcadores || Vision.detectarMarcadores(img, { esperados });
    const poste = marcadores.filter(m => m.id >= P.idMin && m.id <= P.idMax);
    const res = { ok: false, avisos: [], marcadores: marcadores.map(m => m.id), posteVistos: poste.map(m => m.id), marcadoresDetalle: detalleMarcadores(marcadores) };
    if (poste.length < 3) {
      res.error = `Se ven ${poste.length} ArUco del poste (hacen falta 3 o más). Toma la foto desde la marca, que se vea el poste completo.`;
      return res;
    }
    const z = m => (m.id - 10) * P.paso;
    // Dirección "arriba" del poste en la foto (por regresión de los centros contra su altura).
    let mz = 0, mx = 0, my = 0;
    poste.forEach(m => { mz += z(m); mx += m.centro.x; my += m.centro.y; });
    mz /= poste.length; mx /= poste.length; my /= poste.length;
    let sxz = 0, syz = 0, szz = 0;
    poste.forEach(m => { const dz = z(m) - mz; sxz += (m.centro.x - mx) * dz; syz += (m.centro.y - my) * dz; szz += dz * dz; });
    const ln = Math.hypot(sxz, syz) || 1;
    const arriba = { x: sxz / ln, y: syz / ln }, derecha = { x: -arriba.y, y: arriba.x };

    // Esquinas del poste en el mundo: la cara mira al frente (−y), así que "derecha" en la foto es +x.
    const mundo = [], foto = [];
    for (const m of poste) {
      const zc = z(m), asig = {};
      let valido = true;
      for (const c of m.esquinas) {
        const dx = c.x - m.centro.x, dy = c.y - m.centro.y;
        const up = dx * arriba.x + dy * arriba.y > 0, der = dx * derecha.x + dy * derecha.y > 0;
        const clave = (up ? 'a' : 'b') + (der ? 'd' : 'i');
        if (asig[clave]) { valido = false; break; }
        asig[clave] = c;
      }
      if (!valido || Object.keys(asig).length !== 4) continue;
      const X = { ai: [g.poste.x - s / 2, g.poste.y, zc + s / 2], ad: [g.poste.x + s / 2, g.poste.y, zc + s / 2], bd: [g.poste.x + s / 2, g.poste.y, zc - s / 2], bi: [g.poste.x - s / 2, g.poste.y, zc - s / 2] };
      for (const k of ['ai', 'ad', 'bd', 'bi']) { mundo.push(X[k]); foto.push(asig[k]); }
    }
    if (mundo.length < 12) { res.error = 'No se pudieron leer bien las esquinas de los ArUco del poste.'; return res; }

    const lado = Math.max(img.width, img.height), cx = (img.width - 1) / 2, cy = (img.height - 1) / 2;
    const fijo = o.focal || (est.focal ? est.focal * lado : null);
    // Arranque: rumbo hacia el poste corregido por su columna en la foto; inclinación por la marca del medio.
    const f0 = fijo || 0.8 * lado;
    const m0 = poste[Math.floor(poste.length / 2)];
    const D = Math.hypot(g.poste.x - g.marca.x, g.poste.y - g.marca.y);
    const rumbo0 = Math.atan2(g.poste.x - g.marca.x, g.poste.y - g.marca.y) - Math.atan((m0.centro.x - cx) / f0);
    const incl0 = Math.atan((est.altoCamara - z(m0)) / D) - Math.atan((m0.centro.y - cy) / f0);
    const alabeo0 = Math.atan2(arriba.x, -arriba.y);

    let puntosPiso = [];
    const armar = (p, libreXY) => {
      const camC = libreXY ? [p[5], p[6], p[4]] : [g.marca.x, g.marca.y, p[4]];
      return { f: fijo || p[0] * lado, cx, cy, R: Geo.rotacion(p[1], p[2], p[3]), C: camC };
    };
    const residuos = libreXY => p => {
      const cam = armar(p, libreXY), r = [];
      const todos = mundo.concat(puntosPiso.map(q => q.X)), fotos = foto.concat(puntosPiso.map(q => q.p));
      for (let i = 0; i < todos.length; i++) {
        const q = Geo.proyectar(cam, todos[i]);
        if (!q) { r.push(1e4, 1e4); continue; }
        r.push(q.x - fotos[i].x, q.y - fotos[i].y);
      }
      return r;
    };
    let p = [f0 / lado, rumbo0, incl0, alabeo0, est.altoCamara];
    let fit = Geo.ajustar(residuos(false), p, { iter: 80 });
    p = fit.p;

    // Si se ven ArUco del piso (ID 0–3), se agregan y se deja libre la posición del PDA (si hay 2 o más).
    const piso = marcadores.filter(m => m.id >= 0 && m.id <= 3);
    if (piso.length) {
      const cam = armar(p, false);
      for (const m of piso) {
        const wc = esquinasMundo(g, m.id, est.esquina).map(q => [q.x, q.y, 0]);
        const prev = wc.map(X => Geo.proyectar(cam, X));
        if (prev.some(q => !q)) continue;
        const par = emparejar(prev, m.esquinas, m.lado * 0.6);
        if (par) wc.forEach((X, i) => puntosPiso.push({ X, p: par[i] }));
      }
      if (puntosPiso.length) {
        const libre = puntosPiso.length >= 8;
        const p1 = libre ? p.concat([g.marca.x, g.marca.y]) : p;
        const fit2 = Geo.ajustar(residuos(libre), p1, { iter: 80 });
        if (Math.sqrt(fit2.costo / fit2.r.length) < 4) { fit = fit2; p = fit2.p; res.posicionLibre = libre; }
        else puntosPiso = [];
      }
    }
    const cam = armar(p, !!res.posicionLibre);
    const errores = [];
    for (let i = 0; i < fit.r.length; i += 2) errores.push(Math.hypot(fit.r[i], fit.r[i + 1]));
    res.camara = cam;
    res.focalRelativa = cam.f / lado;
    res.focalFija = !!fijo;
    res.errorPostePx = rms(errores);
    res.pisoUsado = puntosPiso.length / 4;
    const ang = Geo.angulos(cam.R);
    res.inclinacion = grados(ang.incl);
    res.alturaCamara = cam.C[2];
    res.distanciaPoste = Math.hypot(g.poste.x - cam.C[0], g.poste.y - cam.C[1]);
    if (res.errorPostePx > 3) res.avisos.push(`Los ArUco del poste no cuadran bien (${res.errorPostePx.toFixed(1)} px): revisa las medidas del poste en Ajustes.`);
    if (res.alturaCamara < 300 || res.alturaCamara > 2200) res.avisos.push('La altura calculada del PDA no es creíble: revisa la distancia de la marca.');
    res.ok = true;
    return res;
  }

  // Busca la altura cuya cara de arriba (con su huella corregida) cae sobre bordes de la foto de lado.
  // Solo cuentan las orillas de la cara de arriba que dan la espalda a la cámara: son silueta contra el fondo
  // y, con una altura demasiado baja, caen sobre la propia caja (sin borde), así que no confunden con la base.
  function alturaDesdeLado(G, camLado, arriba, est) {
    const curva = [];
    const hMax = Math.min(est.altoMax, camLado.C[2] - 40);
    for (let h = est.altoMin; h <= hMax; h += est.pasoAlto) {
      const hu = huella(arriba, h);
      const c = hu.centro;
      let suma = 0, n = 0;
      for (let i = 0; i < 4; i++) {
        const a = hu.esquinas[i], b = hu.esquinas[(i + 1) % 4];
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const nx = mx - c.x, ny = my - c.y;
        if (nx * (mx - camLado.C[0]) + ny * (my - camLado.C[1]) <= 0) continue; // orilla que mira a la cámara
        const pa = Geo.proyectar(camLado, [a.x, a.y, h]), pb = Geo.proyectar(camLado, [b.x, b.y, h]);
        if (!pa || !pb) continue;
        const v = Vision.bordeEnSegmento(G, pa, pb);
        if (v == null) continue;
        suma += v; n++;
      }
      curva.push({ h, s: n ? suma / n : 0 });
    }
    if (!curva.length) return { ok: false, error: 'La cámara de la foto de lado quedó más baja que el paquete.' };
    let im = 0;
    curva.forEach((c, i) => { if (c.s > curva[im].s) im = i; });
    let h = curva[im].h;
    if (im > 0 && im < curva.length - 1) {
      const y0 = curva[im - 1].s, y1 = curva[im].s, y2 = curva[im + 1].s, den = y0 - 2 * y1 + y2;
      if (den < 0) h += 0.5 * (y0 - y2) / den * est.pasoAlto;
    }
    const orden = curva.map(c => c.s).sort((a, b) => a - b);
    const mediana = orden[Math.floor(orden.length / 2)] || 1e-6;
    let segundo = 0;
    curva.forEach(c => { if (Math.abs(c.h - curva[im].h) > 40) segundo = Math.max(segundo, c.s); });
    return {
      ok: curva[im].s > 0, h, puntaje: curva[im].s,
      contraste: curva[im].s / mediana,     // qué tanto sobresale el pico
      segundo: segundo / (curva[im].s || 1), // pico más alto lejos del elegido (1 = igual de alto)
      curva
    };
  }

  // ---------- Todo junto ----------

  function tamano(largoCm, est) {
    if (largoCm <= est.tamanos.S) return 'S';
    if (largoCm <= est.tamanos.M) return 'M';
    return 'B';
  }

  // imgArriba, imgLado: imágenes ya reducidas (lado mayor ≈ est.maxLado). Devuelve medidas en cm y el detalle.
  function medir(imgArriba, imgLado, est, opciones) {
    const o = opciones || {};
    est = est || estacion();
    const out = { version: VERSION, ok: false, avisos: [] };
    let lado = null;
    if (imgLado) {
      lado = calibrarLado(imgLado, est, o);
      out.lado = resumenLado(lado);
      if (!lado.ok) out.avisos.push('Lado: ' + lado.error);
      else out.avisos.push(...lado.avisos.map(a => 'Lado: ' + a));
    }
    // Focal para la foto de arriba: la de la foto de lado; si no hay, la aprendida de mediciones anteriores.
    const ladoMayor = Math.max(imgArriba.width, imgArriba.height);
    const focal = lado && lado.ok ? lado.focalRelativa * ladoMayor : (o.focalRespaldo ? o.focalRespaldo * ladoMayor : null);
    const arriba = medirArriba(imgArriba, est, { focal });
    out.arriba = resumenArriba(arriba);
    if (!arriba.ok) { out.error = 'Arriba: ' + arriba.error; out.detalle = { arriba, lado }; return out; }
    out.avisos.push(...arriba.avisos.map(a => 'Arriba: ' + a));

    let alto = null;
    if (lado && lado.ok) {
      const G = Vision.gradientes(imgLado);
      alto = alturaDesdeLado(G, lado.camara, arriba, est);
    }
    const h = alto && alto.ok ? alto.h : 0;
    const hu = huella(arriba, h);
    out.ok = true;
    out.largo = +(hu.largo / 10).toFixed(1);
    out.ancho = +(hu.ancho / 10).toFixed(1);
    out.alto = alto && alto.ok ? +(h / 10).toFixed(1) : null;
    out.tamano = tamano(out.largo, est);
    out.huella = { centro: hu.centro, angulo: grados(hu.angulo), esquinas: hu.esquinas };
    if (alto) out.altura = { puntaje: alto.puntaje, contraste: alto.contraste, segundo: alto.segundo };

    // ¿Confiable?
    const motivosLA = [], motivosAlto = [];
    if (arriba.errorEsquinasMm > 3) motivosLA.push('esquinas del cuadro con error de ' + arriba.errorEsquinasMm.toFixed(1) + ' mm');
    if (arriba.silueta.tocaBorde) motivosLA.push('el paquete toca la orilla');
    if (arriba.silueta.rectangularidad < 0.85) motivosLA.push('no es rectangular (bolsa o forma irregular)');
    if (arriba.inclinacion > 20) motivosLA.push('foto de arriba inclinada');
    if (!alto || !alto.ok) motivosLA.push('sin altura, no se corrigió la perspectiva');
    if (!lado || !lado.ok) motivosAlto.push(lado ? lado.error : 'falta la foto de lado');
    else {
      if (lado.errorPostePx > 3) motivosAlto.push('poste con error de ' + lado.errorPostePx.toFixed(1) + ' px');
      if (lado.posteVistos.length < 5) motivosAlto.push('se ven pocos ArUco del poste');
      if (alto && alto.ok && (alto.contraste < 1.6 || alto.segundo > 0.85)) motivosAlto.push('el borde de arriba no se distingue bien');
      if (arriba.silueta.rectangularidad < 0.85) motivosAlto.push('no es rectangular');
    }
    if (motivosAlto.length && alto && alto.ok && h > 150) motivosLA.push('la altura no es confiable');
    out.confiable = { largo: !motivosLA.length, ancho: !motivosLA.length, alto: !!(alto && alto.ok) && !motivosAlto.length };
    out.motivos = { largoAncho: motivosLA, alto: motivosAlto };

    // Para dibujar en las fotos.
    const dibujo = { arriba: {}, lado: {} };
    const H = arriba.H;
    dibujo.arriba.huella = hu.esquinas.map(p => Geo.proyectar(arriba.camara, [p.x, p.y, 0]) || Geo.aplicarH(H, p));
    dibujo.arriba.tapa = hu.esquinas.map(p => Geo.proyectar(arriba.camara, [p.x, p.y, h]));
    if (lado && lado.ok) {
      dibujo.lado.base = hu.esquinas.map(p => Geo.proyectar(lado.camara, [p.x, p.y, 0]));
      dibujo.lado.tapa = hu.esquinas.map(p => Geo.proyectar(lado.camara, [p.x, p.y, h]));
      const g = geometriaEstacion(est);
      dibujo.lado.poste = [Geo.proyectar(lado.camara, [g.poste.x, g.poste.y, 0]), Geo.proyectar(lado.camara, [g.poste.x, g.poste.y, (est.poste.idMax - 10) * est.poste.paso])];
    }
    out.dibujo = dibujo;
    out.marcadores = { arriba: arriba.marcadoresDetalle, lado: lado ? lado.marcadoresDetalle : null };
    if (alto && alto.curva) out.curvaAltura = alto.curva.filter((_, i) => i % 3 === 0).map(c => [c.h, +c.s.toFixed(2)]);
    out.detalle = { arriba, lado, alto };
    return out;
  }

  function resumenArriba(a) {
    return {
      ok: a.ok, error: a.error || null, esquinas: a.esquinasVistas,
      errorEsquinasMm: a.errorEsquinasMm != null ? +a.errorEsquinasMm.toFixed(2) : null,
      inclinacion: a.inclinacion != null ? +a.inclinacion.toFixed(1) : null,
      alturaCamara: a.alturaCamara != null ? Math.round(a.alturaCamara) : null,
      focal: a.origenFocal || null,
      rectangularidad: a.silueta ? +a.silueta.rectangularidad.toFixed(2) : null
    };
  }
  function resumenLado(l) {
    return {
      ok: l.ok, error: l.error || null, poste: l.posteVistos,
      errorPostePx: l.errorPostePx != null ? +l.errorPostePx.toFixed(2) : null,
      focalRelativa: l.focalRelativa != null ? +l.focalRelativa.toFixed(4) : null,
      alturaCamara: l.alturaCamara != null ? Math.round(l.alturaCamara) : null,
      inclinacion: l.inclinacion != null ? +l.inclinacion.toFixed(1) : null,
      distanciaPoste: l.distanciaPoste != null ? Math.round(l.distanciaPoste) : null,
      pisoUsado: l.pisoUsado || 0
    };
  }

  const VERSION = 'medicion-1.0.0';
  const Medir = { VERSION, ESTACION, estacion, geometriaEstacion, medirArriba, huella, calibrarLado, alturaDesdeLado, medir, tamano, aImagen };
  if (esNode) module.exports = Medir;
  else raiz.Medir = Medir;
})(this);
