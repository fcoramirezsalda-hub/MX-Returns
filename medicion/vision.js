// Operaciones sobre la imagen para la estación de medición. Sin dependencias, salvo js-aruco2 (lib/aruco) para leer los ArUco.
// Una imagen es { width, height, data } con data RGBA (Uint8ClampedArray), como el ImageData del navegador.
(function (raiz) {
  'use strict';

  const esNode = typeof module !== 'undefined' && module.exports;
  let AR = null;
  function cargarAR() {
    if (AR) return AR;
    if (esNode) {
      AR = require('./lib/aruco/aruco.js').AR;
      require('./lib/aruco/aruco_4x4_1000.js');
    } else {
      AR = raiz.AR;
    }
    if (!AR || !AR.DICTIONARIES.ARUCO_4X4_1000) throw new Error('Falta js-aruco2 (lib/aruco).');
    return AR;
  }

  // ---------- Básico ----------

  function gris(img) {
    const n = img.width * img.height, g = new Float32Array(n), d = img.data;
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return g;
  }

  // Valor interpolado (bilineal) de un canal de una imagen de un solo canal.
  function muestra(g, w, h, x, y) {
    if (x < 0) x = 0; if (y < 0) y = 0;
    if (x > w - 1.001) x = w - 1.001; if (y > h - 1.001) y = h - 1.001;
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
  }

  // Reduce la imagen promediando bloques para que su lado mayor quede en maxLado (en Node; el navegador usa un canvas).
  function reducir(img, maxLado) {
    const k = Math.max(img.width, img.height) / maxLado;
    if (k <= 1) return img;
    const w = Math.round(img.width / k), h = Math.round(img.height / k);
    const out = new Uint8ClampedArray(w * h * 4), d = img.data;
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.floor((y + 1) * k));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.floor((x + 1) * k));
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1 && yy < img.height; yy++) {
          for (let xx = x0; xx < x1 && xx < img.width; xx++) {
            const j = (yy * img.width + xx) * 4; r += d[j]; g += d[j + 1]; b += d[j + 2]; n++;
          }
        }
        const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      }
    }
    return { width: w, height: h, data: out };
  }

  // ---------- ArUco ----------

  // Diccionario DICT_4X4_50 de OpenCV: los primeros 50 del 4X4_1000. Distancia mínima 4, así que se corrige 1 bit.
  let detector = null;
  function obtenerDetector() {
    if (detector) return detector;
    const A = cargarAR();
    if (!A.DICTIONARIES.MX_4X4_50) A.DICTIONARIES.MX_4X4_50 = { nBits: 16, tau: 2, codeList: A.DICTIONARIES.ARUCO_4X4_1000.codeList.slice(0, 50) };
    detector = new A.Detector({ dictionaryName: 'MX_4X4_50', maxHammingDistance: 2 });
    return detector;
  }

  // Una pasada del detector de js-aruco2, sin su filtro notTooNear: ese filtro, cuando el borde blanco de la etiqueta
  // queda a menos de 10 px del cuadro negro, se queda con el contorno de la etiqueta (que no se lee) y pierde el ArUco.
  function detectarUnaEscala(img) {
    cargarAR();
    const CV = esNode ? require('./lib/aruco/cv.js').CV : raiz.CV;
    const det = obtenerDetector();
    const imagen = { width: img.width, height: img.height, data: img.data };
    det.grey = new CV.Image(); det.thres = new CV.Image(); det.homography = new CV.Image(); det.binary = [];
    CV.grayscale(imagen, det.grey);
    CV.adaptiveThreshold(det.grey, det.thres, 2, 7);
    const contornos = CV.findContours(det.thres, det.binary);
    let cand = det.findCandidates(contornos, img.width * 0.01, 0.05, 10);
    cand = det.clockwiseCorners(cand);
    const lista = det.findMarkers(det.grey, cand, 49);
    return lista.map(m => ({ id: m.id, esquinas: m.corners.map(c => ({ x: c.x, y: c.y })), dist: m.hammingDistance || 0 }));
  }

  // Lee los ArUco (DICT_4X4_50) y afina sus esquinas al subpíxel sobre la imagen original.
  // Si faltan IDs esperados (opciones.esperados), prueba también con la imagen reducida (2/3 y 1/2).
  // Devuelve [{ id, esquinas: [{x, y} × 4], centro, lado }]. Si un ID sale dos veces, se queda el más grande.
  function detectarMarcadores(img, opciones) {
    const o = Object.assign({ refinar: true, esperados: null }, opciones);
    const porId = new Map();
    const agregar = (lista, k) => {
      for (const m of lista) {
        const esq = m.esquinas.map(c => ({ x: c.x * k, y: c.y * k }));
        const lado = perimetro(esq) / 4, previo = porId.get(m.id);
        if (!previo || (previo.k > k) || (previo.k === k && lado > previo.lado)) porId.set(m.id, { id: m.id, esquinas: esq, lado, k });
      }
    };
    agregar(detectarUnaEscala(img), 1);
    const faltan = () => o.esperados && o.esperados.some(id => !porId.has(id));
    for (const k of [1.5, 2]) {
      if (o.esperados && !faltan()) break;
      const chica = reducir(img, Math.round(Math.max(img.width, img.height) / k));
      agregar(detectarUnaEscala(chica), img.width / chica.width);
    }
    const g = o.refinar ? (o.gris || gris(img)) : null;
    const out = [];
    for (const m of porId.values()) {
      let esq = m.esquinas;
      if (g) esq = refinarEsquinas(g, img.width, img.height, esq) || esq;
      out.push({ id: m.id, esquinas: esq, centro: centroDe(esq), lado: perimetro(esq) / 4 });
    }
    return out.sort((a, b) => a.id - b.id);
  }

  function centroDe(esq) {
    // Cruce de las diagonales (el centro real del cuadro en perspectiva).
    const [a, b, c, d] = esq;
    const p = cruceRectas(a, c, b, d);
    return p || { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };
  }

  function perimetro(esq) {
    let s = 0;
    for (let i = 0; i < esq.length; i++) { const a = esq[i], b = esq[(i + 1) % esq.length]; s += Math.hypot(b.x - a.x, b.y - a.y); }
    return s;
  }

  function cruceRectas(a, b, c, d) {
    const d1x = b.x - a.x, d1y = b.y - a.y, d2x = d.x - c.x, d2y = d.y - c.y;
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((c.x - a.x) * d2y - (c.y - a.y) * d2x) / den;
    return { x: a.x + t * d1x, y: a.y + t * d1y };
  }

  // Afina las 4 esquinas: en cada lado busca el borde (máximo del gradiente) a lo largo de la normal,
  // ajusta una recta a esos puntos y corta las rectas vecinas. El detector da esquinas en píxeles enteros.
  function refinarEsquinas(g, w, h, esq) {
    const rectas = [];
    for (let i = 0; i < 4; i++) {
      const a = esq[i], b = esq[(i + 1) % 4];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 8) return null;
      const tx = (b.x - a.x) / L, ty = (b.y - a.y) / L, nx = -ty, ny = tx;
      const n = Math.max(6, Math.round(L * 0.6));
      const pts = [];
      for (let k = 0; k < n; k++) {
        const t = 0.15 + 0.7 * k / (n - 1);
        const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
        let mejor = -1, mejorS = 0;
        const paso = 0.25, R = 3;
        const vals = [];
        for (let s = -R; s <= R + 1e-9; s += paso) {
          const d = muestra(g, w, h, px + nx * (s + 0.5), py + ny * (s + 0.5)) - muestra(g, w, h, px + nx * (s - 0.5), py + ny * (s - 0.5));
          vals.push(Math.abs(d));
        }
        for (let j = 1; j < vals.length - 1; j++) if (vals[j] > mejor) { mejor = vals[j]; mejorS = j; }
        if (mejor < 8) continue; // sin borde claro
        const y0 = vals[mejorS - 1], y1 = vals[mejorS], y2 = vals[mejorS + 1];
        const den = y0 - 2 * y1 + y2;
        const off = den < 0 ? 0.5 * (y0 - y2) / den : 0;
        const s = -R + (mejorS + off) * paso;
        pts.push({ x: px + nx * s, y: py + ny * s });
      }
      if (pts.length < 4) return null;
      rectas.push(ajustarRecta(pts));
    }
    const out = [];
    for (let i = 0; i < 4; i++) {
      const r0 = rectas[(i + 3) % 4], r1 = rectas[i];
      const p = cruceRectas(r0.p, { x: r0.p.x + r0.d.x, y: r0.p.y + r0.d.y }, r1.p, { x: r1.p.x + r1.d.x, y: r1.p.y + r1.d.y });
      if (!p || Math.hypot(p.x - esq[i].x, p.y - esq[i].y) > 3) return null;
      out.push(p);
    }
    return out;
  }

  // Recta por mínimos cuadrados totales: punto medio y dirección principal.
  function ajustarRecta(pts) {
    let mx = 0, my = 0;
    for (const p of pts) { mx += p.x; my += p.y; }
    mx /= pts.length; my /= pts.length;
    let sxx = 0, sxy = 0, syy = 0;
    for (const p of pts) { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    return { p: { x: mx, y: my }, d: { x: Math.cos(ang), y: Math.sin(ang) } };
  }

  // ---------- Gradientes (para el borde de la caja en la foto de lado) ----------

  // Sobel por canal; en cada píxel se queda el canal con el gradiente más fuerte. Así se ve el borde
  // aunque la caja y el fondo tengan el mismo brillo pero distinto color.
  function gradientes(img) {
    const w = img.width, h = img.height, d = img.data;
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let bx = 0, by = 0, bm = -1;
        for (let c = 0; c < 3; c++) {
          const p = (k, l) => d[((y + l) * w + (x + k)) * 4 + c];
          const sx = (p(1, -1) + 2 * p(1, 0) + p(1, 1)) - (p(-1, -1) + 2 * p(-1, 0) + p(-1, 1));
          const sy = (p(-1, 1) + 2 * p(0, 1) + p(1, 1)) - (p(-1, -1) + 2 * p(0, -1) + p(1, -1));
          const m = sx * sx + sy * sy;
          if (m > bm) { bm = m; bx = sx; by = sy; }
        }
        gx[y * w + x] = bx / 8; gy[y * w + x] = by / 8;
      }
    }
    return { w, h, gx, gy };
  }

  // Promedio de |gradiente · normal| a lo largo del segmento a→b (sin las puntas). null si sale de la imagen.
  // Fuerza media del borde a lo largo del segmento a→b (sin las puntas). Con mapa (ideal → foto, por el lente),
  // a y b son puntos ideales y el segmento se sigue como la curva que deja el lente en la foto.
  function bordeEnSegmento(G, a, b, mapa) {
    const m_ = mapa || (p => p);
    const A = m_(a), B = m_(b);
    const L = Math.hypot(B.x - A.x, B.y - A.y);
    if (L < 6) return null;
    const n = Math.max(5, Math.round(L / 2));
    let s = 0, k = 0;
    for (let i = 0; i < n; i++) {
      const t = 0.1 + 0.8 * i / (n - 1);
      let x, y, tx, ty;
      if (mapa) {
        const p = m_({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        const q = m_({ x: a.x + (b.x - a.x) * (t + 0.01), y: a.y + (b.y - a.y) * (t + 0.01) });
        const d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        x = p.x; y = p.y; tx = (q.x - p.x) / d; ty = (q.y - p.y) / d;
      } else {
        x = a.x + (b.x - a.x) * t; y = a.y + (b.y - a.y) * t; tx = (b.x - a.x) / L; ty = (b.y - a.y) / L;
      }
      const nx = -ty, ny = tx;
      if (x < 1 || y < 1 || x > G.w - 2 || y > G.h - 2) continue;
      // El máximo en ±1 px a lo largo de la normal: tolera media imprecisión del modelo.
      let m = 0;
      for (let o = -1; o <= 1; o++) {
        const gx = muestra(G.gx, G.w, G.h, x + nx * o, y + ny * o), gy = muestra(G.gy, G.w, G.h, x + nx * o, y + ny * o);
        m = Math.max(m, Math.abs(gx * nx + gy * ny));
      }
      s += m; k++;
    }
    return k >= n * 0.6 ? s / k : null;
  }


  // ---------- Piso rectificado y máscara de la caja ----------

  // Imagen del piso vista desde arriba: cada píxel es un cuadrito de res mm. Hpiso lleva mm del piso → píxel de la foto.
  // Hpiso: homografía piso→foto, o una función que lleve un punto del piso a la foto (por ejemplo, pasando por el lente).
  function rectificar(img, Hpiso, x0, y0, ancho, alto, res, Geo) {
    const aFoto = typeof Hpiso === 'function' ? Hpiso : q => Geo.aplicarH(Hpiso, q);
    const w = Math.round(ancho / res), h = Math.round(alto / res);
    const out = new Uint8ClampedArray(w * h * 4), d = img.data, W = img.width, Hh = img.height;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const p = aFoto({ x: x0 + (i + 0.5) * res, y: y0 + (j + 0.5) * res });
        const o = (j * w + i) * 4;
        if (!(p.x >= 0 && p.y >= 0 && p.x <= W - 1.001 && p.y <= Hh - 1.001)) { out[o + 3] = 0; continue; }
        const xi = p.x | 0, yi = p.y | 0, fx = p.x - xi, fy = p.y - yi;
        for (let c = 0; c < 3; c++) {
          const q = (yi * W + xi) * 4 + c;
          out[o + c] = (d[q] * (1 - fx) + d[q + 4] * fx) * (1 - fy) + (d[q + W * 4] * (1 - fx) + d[q + W * 4 + 4] * fx) * fy;
        }
        out[o + 3] = 255;
      }
    }
    return { width: w, height: h, data: out, x0, y0, res };
  }

  // ¿El color es del piso verde? Tono entre tonoMin y tonoMax (grados) con algo de saturación.
  function esVerde(r, g, b, o) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx < o.valorMin) return false;
    const sat = mx ? (mx - mn) / mx : 0;
    if (sat < o.satMin) return false;
    let tono;
    const d = mx - mn || 1;
    if (mx === r) tono = 60 * (((g - b) / d) % 6);
    else if (mx === g) tono = 60 * ((b - r) / d + 2);
    else tono = 60 * ((r - g) / d + 4);
    if (tono < 0) tono += 360;
    return tono >= o.tonoMin && tono <= o.tonoMax;
  }

  // Máscara (1 = no es piso verde) sobre el piso rectificado, sin las zonas en excluir ([{x0,y0,x1,y1}] en mm).
  function mascaraCaja(rect, opciones, excluir) {
    const o = Object.assign({ tonoMin: 70, tonoMax: 175, satMin: 0.18, valorMin: 25 }, opciones);
    const w = rect.width, h = rect.height, d = rect.data, m = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const k = j * w + i, q = k * 4;
        if (!d[q + 3]) continue;
        if (!esVerde(d[q], d[q + 1], d[q + 2], o)) m[k] = 1;
      }
    }
    for (const z of excluir || []) {
      const i0 = Math.max(0, Math.floor((z.x0 - rect.x0) / rect.res)), i1 = Math.min(w - 1, Math.ceil((z.x1 - rect.x0) / rect.res));
      const j0 = Math.max(0, Math.floor((z.y0 - rect.y0) / rect.res)), j1 = Math.min(h - 1, Math.ceil((z.y1 - rect.y0) / rect.res));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) m[j * w + i] = 0;
    }
    return m;
  }

  // Erosión o dilatación con un cuadrado de lado 2r+1 (separable).
  function morfologia(m, w, h, r, dilatar) {
    const t = new Uint8Array(w * h), out = new Uint8Array(w * h);
    const op = dilatar ? 1 : 0;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        let v = dilatar ? 0 : 1;
        for (let k = Math.max(0, i - r); k <= Math.min(w - 1, i + r); k++) { if (m[j * w + k] === op) { v = op; break; } }
        t[j * w + i] = v;
      }
    }
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        let v = dilatar ? 0 : 1;
        for (let k = Math.max(0, j - r); k <= Math.min(h - 1, j + r); k++) { if (t[k * w + i] === op) { v = op; break; } }
        out[j * w + i] = v;
      }
    }
    return out;
  }
  function abrir(m, w, h, r) { return morfologia(morfologia(m, w, h, r, false), w, h, r, true); }
  function cerrar(m, w, h, r) { return morfologia(morfologia(m, w, h, r, true), w, h, r, false); }

  // Componentes conectados (vecindad de 4). Devuelve [{ n, pixeles: [k...], toca: bool }] de mayor a menor.
  function componentes(m, w, h) {
    const etiqueta = new Int32Array(w * h).fill(-1), lista = [];
    const pila = [];
    for (let s = 0; s < w * h; s++) {
      if (!m[s] || etiqueta[s] >= 0) continue;
      const id = lista.length, px = [];
      let toca = false;
      etiqueta[s] = id; pila.push(s);
      while (pila.length) {
        const k = pila.pop(); px.push(k);
        const i = k % w, j = (k - i) / w;
        if (i === 0 || j === 0 || i === w - 1 || j === h - 1) toca = true;
        if (i > 0 && m[k - 1] && etiqueta[k - 1] < 0) { etiqueta[k - 1] = id; pila.push(k - 1); }
        if (i < w - 1 && m[k + 1] && etiqueta[k + 1] < 0) { etiqueta[k + 1] = id; pila.push(k + 1); }
        if (j > 0 && m[k - w] && etiqueta[k - w] < 0) { etiqueta[k - w] = id; pila.push(k - w); }
        if (j < h - 1 && m[k + w] && etiqueta[k + w] < 0) { etiqueta[k + w] = id; pila.push(k + w); }
      }
      lista.push({ n: px.length, pixeles: px, toca });
    }
    return lista.sort((a, b) => b.n - a.n);
  }

  // Puntos del borde de un componente, en mm del piso (las esquinas de cada píxel del borde, para no perder medio píxel).
  function bordeComponente(comp, m, rect) {
    const w = rect.width, h = rect.height, pts = [], dentro = new Uint8Array(w * h);
    for (const k of comp.pixeles) dentro[k] = 1;
    for (const k of comp.pixeles) {
      const i = k % w, j = (k - i) / w;
      const borde = i === 0 || j === 0 || i === w - 1 || j === h - 1 || !dentro[k - 1] || !dentro[k + 1] || !dentro[k - w] || !dentro[k + w];
      if (!borde) continue;
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) pts.push({ x: rect.x0 + (i + di) * rect.res, y: rect.y0 + (j + dj) * rect.res });
    }
    return pts;
  }

  const Vision = {
    gris, muestra, reducir, detectarMarcadores, refinarEsquinas, centroDe, gradientes, bordeEnSegmento,
    rectificar, esVerde, mascaraCaja, morfologia, abrir, cerrar, componentes, bordeComponente
  };
  if (esNode) module.exports = Vision;
  else raiz.Vision = Vision;
})(this);
