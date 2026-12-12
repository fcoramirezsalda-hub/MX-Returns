// Calibración de la cámara del PDA con fotos del cuadro verde (los ArUco del piso son el patrón).
//
// Se toman unas 8–10 fotos del cuadro vacío desde lugares y ángulos distintos (recta desde arriba y girada, e inclinadas
// desde las esquinas, viendo el cuadro en diagonal), con todos los ArUco del piso que se puedan en la foto.
// Las inclinadas tienen que ser en diagonal: si todas ven el cuadro de frente (orillas paralelas a la foto), la focal
// casi no cambia el error (degeneración conocida de la calibración con un patrón plano). Por eso se revisa la
// curvatura del error alrededor de la focal: si es plana, solo se da el lente y la focal sigue saliendo de la foto de lado. De cada foto se guardan solo los puntos
// (esquina de ArUco en el piso en mm ↔ en la foto en px), no la imagen.
// Con todas juntas se ajusta (Levenberg–Marquardt) la focal, la distorsión del lente (k1, k2 de Geo.lente) y la
// postura de cada foto, para que todas las esquinas caigan donde se vieron. El resultado se guarda en Ajustes
// (focal y lente) y desde ahí lo usan la foto de arriba y la de lado.
(function (raiz) {
  'use strict';

  const esNode = typeof module !== 'undefined' && module.exports;
  const Geo = esNode ? require('./geometria.js') : raiz.Geo;
  const Vision = esNode ? require('./vision.js') : raiz.Vision;
  const Medir = esNode ? require('./medir.js') : raiz.Medir;

  const MIN_FOTOS = 4;

  // Puntos de una foto para la calibración. Sin corregir el lente: eso es lo que se va a calcular.
  function observar(img, est) {
    const g = Medir.geometriaEstacion(est), t = est.esquina, ids = g.idsPiso;
    const marcadores = Vision.detectarMarcadores(img, { esperados: ids });
    const piso = marcadores.filter(m => g.piso[m.id]);
    const res = {
      ok: false, ancho: img.width, alto: img.height, ids: piso.map(m => m.id), total: ids.length,
      marcadores: marcadores.map(m => ({ id: m.id, esquinas: m.esquinas.map(c => ({ x: +c.x.toFixed(1), y: +c.y.toFixed(1) })) }))
    };
    if (piso.length < 6 || Medir.cobertura(res.ids, g, est) < 0.3) {
      res.error = `Se ven ${piso.length} de ${ids.length} ArUco del piso: hacen falta 6 o más, alrededor del cuadro.`;
      return res;
    }
    const hp = Medir.homografiaPiso(piso, g, t);
    if (!hp || hp.mundo.length < 24) { res.error = 'No se pudieron leer bien las esquinas de los ArUco.'; return res; }
    // Qué tanto de la foto cubren los puntos: las orillas de la foto son las que más dicen del lente.
    const xs = hp.foto.map(p => p.x), ys = hp.foto.map(p => p.y);
    res.cubre = +(((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / (img.width * img.height)).toFixed(2);
    res.puntos = hp.mundo.map((w, i) => [w.x, w.y, +hp.foto[i].x.toFixed(2), +hp.foto[i].y.toFixed(2)]);
    res.H = hp.H;
    res.ok = true;
    return res;
  }

  // Homografía de una observación desde sus puntos (para no tener que guardarla junto con ellos).
  function homografiaDe(o) {
    return Geo.homografia(o.puntos.map(q => ({ x: q[0], y: q[1] })), o.puntos.map(q => ({ x: q[2], y: q[3] })));
  }

  function rms(v) { return v.length ? Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length) : 0; }

  // obs: observaciones (de observar) de fotos del mismo PDA. Devuelve { ok, focal, k1, k2, errorPx, ... }.
  function calibrar(obs, opciones) {
    const o = Object.assign({ iter: 60 }, opciones);
    const vistas = (obs || []).filter(v => v && v.ok && v.puntos && v.puntos.length >= 24)
      .map(v => (v.H ? v : Object.assign({}, v, { H: homografiaDe(v) })));
    if (vistas.length < MIN_FOTOS) return { ok: false, error: `Hacen falta ${MIN_FOTOS} fotos buenas o más (hay ${vistas.length}).` };
    const geo = vistas.map(v => {
      const L = Math.max(v.ancho, v.alto);
      return { L, cx: (v.ancho - 1) / 2, cy: (v.alto - 1) / 2 };
    });

    // Focal inicial por barrido: con la focal fija, cada foto se ajusta sola (postura y su propio lente) y se suma
    // el error. Arrancar de la focal de las homografías no sirve: el lente la jala y el ajuste se queda en un mínimo falso.
    const ajusteSolo = (v, i, f, iter) => {
      const L = geo[i].L, c0 = Geo.camaraDesdeH(v.H, f * L, geo[i].cx, geo[i].cy);
      const res = p => {
        const cam = { f: f * L, cx: geo[i].cx, cy: geo[i].cy, R: Geo.mul3(Geo.rodrigues([p[0], p[1], p[2]]), c0.R), C: [p[3], p[4], p[5]] };
        const len = Geo.lente(p[6], p[7], v.ancho, v.alto), r = [];
        for (const q of v.puntos) {
          const d = len.distorsionar(Geo.proyectar(cam, [q[0], q[1], 0]));
          if (!d) { r.push(1e4, 1e4); continue; }
          r.push(d.x - q[2], d.y - q[3]);
        }
        return r;
      };
      return Geo.ajustar(res, [0, 0, 0, c0.C[0], c0.C[1], c0.C[2], 0, 0], { iter });
    };
    const costoCon = f => vistas.reduce((s, v, i) => s + ajusteSolo(v, i, f, 25).costo, 0);
    let f0 = 0.8, mejor = Infinity;
    for (let f = 0.5; f <= 1.4001; f += 0.05) { const c = costoCon(f); if (c < mejor) { mejor = c; f0 = f; } }
    for (const f of [f0 - 0.025, f0 + 0.025]) { const c = costoCon(f); if (c < mejor) { mejor = c; f0 = f; } }
    const base = vistas.map((v, i) => Geo.camaraDesdeH(v.H, f0 * geo[i].L, geo[i].cx, geo[i].cy));

    // p = [focal relativa, k1, k2, y por foto: giro (3) y posición (3)]. El giro es relativo a la orientación de
    // arranque de esa foto (bases[i].R), así se evita el bloqueo de ángulos de la foto recta hacia abajo.
    const camara = (p, i, bases) => {
      const k = 3 + 6 * i;
      return { f: p[0] * geo[i].L, cx: geo[i].cx, cy: geo[i].cy, R: Geo.mul3(Geo.rodrigues([p[k], p[k + 1], p[k + 2]]), bases[i].R), C: [p[k + 3], p[k + 4], p[k + 5]] };
    };
    const residuosVista = (p, i, bases, out) => {
      const v = vistas[i], cam = camara(p, i, bases), len = Geo.lente(p[1], p[2], v.ancho, v.alto);
      for (const q of v.puntos) {
        const ideal = Geo.proyectar(cam, [q[0], q[1], 0]);
        if (!ideal) { out.push(1e4, 1e4); continue; }
        const d = len.distorsionar(ideal);
        out.push(d.x - q[2], d.y - q[3]);
      }
    };
    const residuos = (p, bases) => {
      const r = [];
      for (let i = 0; i < vistas.length; i++) residuosVista(p, i, bases, r);
      return r;
    };
    const posturas = bases => { const q = []; bases.forEach(c => q.push(0, 0, 0, c.C[0], c.C[1], c.C[2])); return q; };

    // 1) Con lente: focal, k1, k2 y posturas juntas, desde el barrido.
    const fit = Geo.ajustar(p => residuos(p, base), [f0, 0, 0].concat(posturas(base)), { iter: o.iter });
    const p = fit.p;
    // 2) Sin lente (solo focal y posturas), para saber cuánto error deja no corregirlo. Sin k1 ni k2 en el vector:
    //    columnas en cero dejarían el sistema singular.
    const sinLente = Geo.ajustar(q => residuos([q[0], 0, 0].concat(q.slice(1)), base), [p[0]].concat(p.slice(3)), { iter: o.iter });
    // 3) ¿Quedó definida la focal? Error con la focal fija un 10 % abajo y arriba, con el lente y las posturas
    //    ajustados de nuevo (las posturas arrancan desde cada homografía con esa focal).
    const costoFijo = f => {
      const bases = vistas.map((v, i) => Geo.camaraDesdeH(v.H, f * geo[i].L, geo[i].cx, geo[i].cy));
      return Geo.ajustar(q => residuos([f].concat(q), bases), [p[1], p[2]].concat(posturas(bases)), { iter: o.iter }).costo;
    };
    const subida = Math.min(costoFijo(p[0] * 0.9), costoFijo(p[0] * 1.1)) / Math.max(fit.costo, 1e-9);

    const errores = r => { const e = []; for (let i = 0; i < r.length; i += 2) e.push(Math.hypot(r[i], r[i + 1])); return e; };
    const porVista = [];
    let desde = 0;
    vistas.forEach((v, i) => {
      const n = v.puntos.length, e = errores(fit.r.slice(desde, desde + 2 * n));
      desde += 2 * n;
      const cam = camara(p, i, base), ang = Geo.angulos(cam.R);
      porVista.push({ errorPx: +rms(e).toFixed(2), inclinacion: +(90 - Math.abs(ang.incl) * 180 / Math.PI).toFixed(1), puntos: n });
    });
    const res = {
      ok: true, fotos: vistas.length, focal: +p[0].toFixed(5), k1: +p[1].toFixed(5), k2: +p[2].toFixed(5),
      focalSegura: subida >= 2, subidaFocal: +subida.toFixed(2),
      errorPx: +rms(errores(fit.r)).toFixed(2), errorSinLentePx: +rms(errores(sinLente.r)).toFixed(2), porVista, avisos: []
    };
    // Cuánto mueve el lente un punto en la esquina de la foto (4:3), en píxeles de una foto de 2000 px.
    const r2 = 0.5 * 0.5 + 0.375 * 0.375;
    res.desplazamientoEsquinaPx = +Math.abs(2000 * Math.sqrt(r2) * (p[1] * r2 + p[2] * r2 * r2)).toFixed(1);
    if (!res.focalSegura) {
      res.avisos.push('La focal no quedó bien definida: se guarda solo el lente y la focal sigue saliendo de la foto de lado. ' +
        'Para fijarla, agrega fotos inclinadas 30–45° desde las esquinas del cuadro, viéndolo en diagonal.');
    }
    const malas = porVista.map((v, i) => (v.errorPx > Math.max(1.5, 3 * res.errorPx) ? i + 1 : 0)).filter(Boolean);
    if (malas.length) res.avisos.push(`Las fotos ${malas.join(', ')} no cuadran con las demás (movidas o de otro zoom): bórralas y repite.`);
    if (res.errorPx > 1.5) res.avisos.push(`Error de ${res.errorPx} px: revisa que los ArUco estén planos y bien medidos en Ajustes.`);
    if (!(p[0] > 0.4 && p[0] < 2) || Math.abs(p[1]) > 1 || Math.abs(p[2]) > 2) {
      res.ok = false; res.error = 'La calibración no dio valores creíbles. Repite con fotos más variadas.';
    }
    return res;
  }

  const Calibrar = { observar, calibrar, homografiaDe, MIN_FOTOS };
  if (esNode) module.exports = Calibrar;
  else raiz.Calibrar = Calibrar;
})(this);
