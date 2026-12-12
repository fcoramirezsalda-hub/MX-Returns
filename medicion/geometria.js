// Geometría de la estación de medición: homografías, cámara (modelo de agujero) y ajustes por mínimos cuadrados.
// Unidades: milímetros en el mundo y píxeles en la imagen. Sin dependencias: corre igual en el PDA y en Node.
//
// Mundo (vista desde arriba; "frente" = el lado del operador):
//   x: de izquierda a derecha (de la esquina ID 0 a la ID 1), y: del frente al fondo (de ID 0 a ID 3), z: hacia arriba.
// Imagen: u a la derecha, v hacia abajo; el centro del píxel (i, j) es el punto (i, j).
(function (raiz) {
  'use strict';

  // ---------- Álgebra ----------

  // Resuelve A·x = b (A cuadrada, como arreglo de filas) por eliminación con pivote parcial. Devuelve null si es singular.
  function resolver(A, b) {
    const n = b.length;
    const M = A.map((fila, i) => fila.slice().concat([b[i]]));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let f = c + 1; f < n; f++) if (Math.abs(M[f][c]) > Math.abs(M[p][c])) p = f;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      if (p !== c) { const t = M[p]; M[p] = M[c]; M[c] = t; }
      for (let f = c + 1; f < n; f++) {
        const k = M[f][c] / M[c][c];
        if (!k) continue;
        for (let j = c; j <= n; j++) M[f][j] -= k * M[c][j];
      }
    }
    const x = new Array(n).fill(0);
    for (let f = n - 1; f >= 0; f--) {
      let s = M[f][n];
      for (let j = f + 1; j < n; j++) s -= M[f][j] * x[j];
      x[f] = s / M[f][f];
    }
    return x;
  }

  // Mínimos cuadrados: filas·x ≈ lado (ecuaciones normales).
  function minimosCuadrados(filas, lado) {
    const n = filas[0].length;
    const AtA = Array.from({ length: n }, () => new Array(n).fill(0));
    const Atb = new Array(n).fill(0);
    for (let k = 0; k < filas.length; k++) {
      const f = filas[k];
      for (let i = 0; i < n; i++) {
        Atb[i] += f[i] * lado[k];
        for (let j = i; j < n; j++) AtA[i][j] += f[i] * f[j];
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) AtA[i][j] = AtA[j][i];
    return resolver(AtA, Atb);
  }

  function mul3(A, B) {
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    return C;
  }
  function mulV(A, v) { return [A[0][0] * v[0] + A[0][1] * v[1] + A[0][2] * v[2], A[1][0] * v[0] + A[1][1] * v[1] + A[1][2] * v[2], A[2][0] * v[0] + A[2][1] * v[1] + A[2][2] * v[2]]; }
  function trasponer(A) { return [[A[0][0], A[1][0], A[2][0]], [A[0][1], A[1][1], A[2][1]], [A[0][2], A[1][2], A[2][2]]]; }
  function invertir3(A) {
    const [a, b, c] = A[0], [d, e, f] = A[1], [g, h, i] = A[2];
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if (Math.abs(det) < 1e-15) return null;
    const k = 1 / det;
    return [
      [(e * i - f * h) * k, (c * h - b * i) * k, (b * f - c * e) * k],
      [(f * g - d * i) * k, (a * i - c * g) * k, (c * d - a * f) * k],
      [(d * h - e * g) * k, (b * g - a * h) * k, (a * e - b * d) * k]
    ];
  }
  function norma(v) { return Math.hypot(v[0], v[1], v[2]); }
  function cruz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function punto(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  // ---------- Homografía ----------

  // Normalización de Hartley: centra los puntos y los escala a una distancia media de √2.
  function normalizador(pts) {
    let mx = 0, my = 0;
    for (const p of pts) { mx += p.x; my += p.y; }
    mx /= pts.length; my /= pts.length;
    let d = 0;
    for (const p of pts) d += Math.hypot(p.x - mx, p.y - my);
    d = d / pts.length || 1;
    const s = Math.SQRT2 / d;
    return [[s, 0, -s * mx], [0, s, -s * my], [0, 0, 1]];
  }

  // Homografía que lleva cada origen[i] a destino[i] (al menos 4 pares), por mínimos cuadrados (h33 = 1).
  function homografia(origen, destino) {
    if (origen.length < 4 || origen.length !== destino.length) return null;
    const T1 = normalizador(origen), T2 = normalizador(destino);
    const a = origen.map(p => aplicarH(T1, p)), b = destino.map(p => aplicarH(T2, p));
    const filas = [], lado = [];
    for (let i = 0; i < a.length; i++) {
      const { x, y } = a[i], u = b[i].x, v = b[i].y;
      filas.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); lado.push(u);
      filas.push([0, 0, 0, x, y, 1, -v * x, -v * y]); lado.push(v);
    }
    const h = minimosCuadrados(filas, lado);
    if (!h) return null;
    const Hn = [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
    const T2i = invertir3(T2);
    if (!T2i) return null;
    const H = mul3(mul3(T2i, Hn), T1);
    const k = H[2][2];
    return H.map(f => f.map(v => v / k));
  }

  function aplicarH(H, p) {
    const w = H[2][0] * p.x + H[2][1] * p.y + H[2][2];
    return { x: (H[0][0] * p.x + H[0][1] * p.y + H[0][2]) / w, y: (H[1][0] * p.x + H[1][1] * p.y + H[1][2]) / w };
  }

  // ---------- Cámara ----------
  // cam = { f, cx, cy, R, C }: R lleva del mundo a la cámara (filas: derecha, abajo, adelante) y C es el centro óptico.

  function proyectar(cam, X) {
    const d = [X[0] - cam.C[0], X[1] - cam.C[1], X[2] - cam.C[2]];
    const p = mulV(cam.R, d);
    if (p[2] <= 1e-6) return null;
    return { x: cam.cx + cam.f * p[0] / p[2], y: cam.cy + cam.f * p[1] / p[2] };
  }

  // Rayo (dirección en el mundo) que sale de la cámara por el píxel (u, v).
  function rayo(cam, u, v) {
    const d = [(u - cam.cx) / cam.f, (v - cam.cy) / cam.f, 1];
    const w = mulV(trasponer(cam.R), d);
    const n = norma(w);
    return [w[0] / n, w[1] / n, w[2] / n];
  }

  // Orientación desde rumbo (giro sobre z; 0 = mirando hacia +y, positivo hacia +x), inclinación (positiva hacia abajo) y alabeo.
  function rotacion(rumbo, incl, alabeo) {
    const d = [Math.sin(rumbo) * Math.cos(incl), Math.cos(rumbo) * Math.cos(incl), -Math.sin(incl)];
    const r0 = [Math.cos(rumbo), -Math.sin(rumbo), 0];
    const y0 = cruz(d, r0);
    const c = Math.cos(alabeo), s = Math.sin(alabeo);
    const r = [r0[0] * c + y0[0] * s, r0[1] * c + y0[1] * s, r0[2] * c + y0[2] * s];
    const y = [-r0[0] * s + y0[0] * c, -r0[1] * s + y0[1] * c, -r0[2] * s + y0[2] * c];
    return [r, y, d];
  }

  // Ángulos de una rotación hecha con rotacion() (para reportar la postura de la foto).
  function angulos(R) {
    const d = R[2];
    const incl = Math.asin(Math.max(-1, Math.min(1, -d[2])));
    const rumbo = Math.atan2(d[0], d[1]);
    const r0 = [Math.cos(rumbo), -Math.sin(rumbo), 0];
    const y0 = cruz(d, r0);
    const alabeo = Math.atan2(punto(R[0], y0), punto(R[0], r0));
    return { rumbo, incl, alabeo };
  }

  // Postura de la cámara desde la homografía piso→imagen y la distancia focal (en píxeles).
  // Devuelve la cámara con su centro C (C[2] = altura sobre el piso).
  function camaraDesdeH(H, f, cx, cy) {
    const Ki = [[1 / f, 0, -cx / f], [0, 1 / f, -cy / f], [0, 0, 1]];
    const M = mul3(Ki, H);
    const h1 = [M[0][0], M[1][0], M[2][0]], h2 = [M[0][1], M[1][1], M[2][1]], h3 = [M[0][2], M[1][2], M[2][2]];
    let l = 2 / (norma(h1) + norma(h2));
    if (h3[2] * l < 0) l = -l; // el piso queda delante de la cámara
    let r1 = h1.map(v => v * l), r2 = h2.map(v => v * l);
    const t = h3.map(v => v * l);
    // Ortonormaliza r1 y r2 (reparte el error entre los dos).
    const a = r1.map((v, i) => v + r2[i]), b = r1.map((v, i) => v - r2[i]);
    const na = norma(a), nb = norma(b);
    r1 = a.map((v, i) => (v / na + b[i] / nb) / Math.SQRT2);
    r2 = a.map((v, i) => (v / na - b[i] / nb) / Math.SQRT2);
    const r3 = cruz(r1, r2);
    // R tiene por columnas r1, r2, r3 (mundo→cámara).
    const R = [[r1[0], r2[0], r3[0]], [r1[1], r2[1], r3[1]], [r1[2], r2[2], r3[2]]];
    const C = mulV(trasponer(R), t).map(v => -v);
    return { f, cx, cy, R, C };
  }

  // Focal (píxeles) que hace ortogonales las dos primeras columnas de la homografía, con el centro óptico al centro de la imagen.
  // Solo es confiable si la foto está algo inclinada; con la foto recta hacia abajo no queda determinada (devuelve null).
  function focalDesdeH(H, cx, cy) {
    const T = [[1, 0, -cx], [0, 1, -cy], [0, 0, 1]];
    const M = mul3(T, H);
    const a = [M[0][0], M[1][0], M[2][0]], b = [M[0][1], M[1][1], M[2][1]];
    // a·b con K⁻ᵀK⁻¹ = diag(1/f², 1/f², 1): (a0b0 + a1b1)/f² + a2b2 = 0
    const f1 = a[2] * b[2] !== 0 ? -(a[0] * b[0] + a[1] * b[1]) / (a[2] * b[2]) : -1;
    // |a| = |b|: (a0² + a1² − b0² − b1²)/f² + a2² − b2² = 0
    const den = b[2] * b[2] - a[2] * a[2];
    const f2 = den !== 0 ? (a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]) / den : -1;
    const cand = [f1, f2].filter(v => v > 0 && isFinite(v)).map(Math.sqrt);
    if (!cand.length) return null;
    return cand.reduce((s, v) => s + v, 0) / cand.length;
  }


  // Giro de un vector de rotación w (eje × ángulo en radianes), fórmula de Rodrigues. Sirve para ajustar posturas
  // sin el bloqueo de ángulos que tienen rumbo/inclinación/alabeo cuando la foto mira recto hacia abajo.
  function rodrigues(w) {
    const t = norma(w);
    if (t < 1e-12) return [[1, -w[2], w[1]], [w[2], 1, -w[0]], [-w[1], w[0], 1]];
    const k = [w[0] / t, w[1] / t, w[2] / t], c = Math.cos(t), s = Math.sin(t), v = 1 - c;
    return [
      [c + k[0] * k[0] * v, k[0] * k[1] * v - k[2] * s, k[0] * k[2] * v + k[1] * s],
      [k[1] * k[0] * v + k[2] * s, c + k[1] * k[1] * v, k[1] * k[2] * v - k[0] * s],
      [k[2] * k[0] * v - k[1] * s, k[2] * k[1] * v + k[0] * s, c + k[2] * k[2] * v]
    ];
  }

  // ---------- Lente (distorsión radial) ----------
  // Modelo: el punto ideal (sin lente) a distancia r del centro de la foto, con r medido en "lados mayores"
  // (r = distancia en px / lado mayor), se ve en r·(1 + k1·r² + k2·r⁴). k1 < 0 es el barril típico de los celulares.
  // Medirlo así (y no en focales, como OpenCV) hace que no dependa de la focal ni del tamaño de proceso de la foto.
  // Para pasar valores de OpenCV: k1 = k1cv·(lado/fx)², k2 = k2cv·(lado/fx)⁴.
  function lente(k1, k2, ancho, alto) {
    k1 = +k1 || 0; k2 = +k2 || 0;
    const L = Math.max(ancho, alto), cx = (ancho - 1) / 2, cy = (alto - 1) / 2;
    const nula = !k1 && !k2;
    const factor = r2 => 1 + k1 * r2 + k2 * r2 * r2;
    // Ideal → foto.
    function distorsionar(p) {
      if (nula || !p) return p;
      const x = (p.x - cx) / L, y = (p.y - cy) / L, f = factor(x * x + y * y);
      return { x: cx + L * x * f, y: cy + L * y * f };
    }
    // Foto → ideal (inverso por iteración de punto fijo; converge en pocas vueltas para la distorsión de un celular).
    function corregir(p) {
      if (nula || !p) return p;
      const xd = (p.x - cx) / L, yd = (p.y - cy) / L;
      let x = xd, y = yd;
      for (let i = 0; i < 20; i++) {
        const f = factor(x * x + y * y);
        const nx = xd / f, ny = yd / f;
        if (Math.abs(nx - x) + Math.abs(ny - y) < 1e-10) { x = nx; y = ny; break; }
        x = nx; y = ny;
      }
      return { x: cx + L * x, y: cy + L * y };
    }
    return { k1, k2, nula, distorsionar, corregir };
  }

  // ---------- Mínimos cuadrados no lineales (Levenberg–Marquardt con jacobiano numérico) ----------

  function ajustar(residuos, p0, opciones) {
    const o = Object.assign({ iter: 60, pasos: null }, opciones);
    let p = p0.slice();
    let r = residuos(p);
    let costo = r.reduce((s, v) => s + v * v, 0);
    let lambda = 1e-3;
    const n = p.length;
    for (let it = 0; it < o.iter; it++) {
      const J = [];
      for (let j = 0; j < n; j++) {
        const h = o.pasos ? o.pasos[j] : 1e-6 * Math.max(1, Math.abs(p[j]));
        const q = p.slice(); q[j] += h;
        const rq = residuos(q);
        J.push(rq.map((v, i) => (v - r[i]) / h));
      }
      const JtJ = Array.from({ length: n }, () => new Array(n).fill(0));
      const Jtr = new Array(n).fill(0);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < r.length; k++) Jtr[i] += J[i][k] * r[k];
        for (let j = i; j < n; j++) {
          let s = 0;
          for (let k = 0; k < r.length; k++) s += J[i][k] * J[j][k];
          JtJ[i][j] = JtJ[j][i] = s;
        }
      }
      let mejoro = false;
      for (let intento = 0; intento < 20; intento++) { // hasta λ×10²⁰: problemas mal condicionados (calibración)
        const A = JtJ.map((f, i) => f.map((v, j) => (i === j ? v * (1 + lambda) + 1e-12 : v)));
        const dp = resolver(A, Jtr.map(v => -v));
        if (!dp) { lambda *= 10; continue; }
        const q = p.map((v, i) => v + dp[i]);
        const rq = residuos(q);
        const cq = rq.reduce((s, v) => s + v * v, 0);
        if (isFinite(cq) && cq < costo) {
          const relativo = (costo - cq) / Math.max(costo, 1e-12);
          p = q; r = rq; costo = cq; lambda = Math.max(lambda / 3, 1e-9); mejoro = true;
          if (relativo < 1e-10) return { p, costo, r };
          break;
        }
        lambda *= 10;
      }
      if (!mejoro) break;
    }
    return { p, costo, r };
  }

  // ---------- Polígonos ----------

  // Casco convexo (cadena monótona). Puntos {x, y}; devuelve el casco en sentido antihorario.
  function casco(puntos) {
    const p = puntos.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    if (p.length < 3) return p;
    const c = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const inf = [], sup = [];
    for (const q of p) { while (inf.length >= 2 && c(inf[inf.length - 2], inf[inf.length - 1], q) <= 0) inf.pop(); inf.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (sup.length >= 2 && c(sup[sup.length - 2], sup[sup.length - 1], q) <= 0) sup.pop(); sup.push(q); }
    sup.pop(); inf.pop();
    return inf.concat(sup);
  }

  function areaPoligono(pts) {
    let s = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.y - b.x * a.y; }
    return Math.abs(s) / 2;
  }

  // Rectángulo de área mínima que contiene un casco convexo (calibradores rotatorios, probando cada lado del casco).
  // Devuelve el ángulo del eje u, y los intervalos [min, max] del casco sobre u y v (v = u girado 90°).
  function rectanguloMinimo(h) {
    let mejor = null;
    for (let i = 0; i < h.length; i++) {
      const a = h[i], b = h[(i + 1) % h.length];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const r = extensiones(h, ang);
      const area = (r.u[1] - r.u[0]) * (r.v[1] - r.v[0]);
      if (!mejor || area < mejor.area) mejor = Object.assign({ area }, r);
    }
    return mejor;
  }

  // Intervalos de los puntos sobre el eje u (ángulo ang) y su perpendicular v.
  function extensiones(pts, ang) {
    const cu = Math.cos(ang), su = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of pts) {
      const u = p.x * cu + p.y * su, v = -p.x * su + p.y * cu;
      if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    return { angulo: ang, u: [u0, u1], v: [v0, v1] };
  }

  // Punto del plano en coordenadas (u, v) de un eje con ángulo ang.
  function desdeUV(ang, u, v) {
    const c = Math.cos(ang), s = Math.sin(ang);
    return { x: u * c - v * s, y: u * s + v * c };
  }

  const Geo = {
    resolver, minimosCuadrados, mul3, mulV, trasponer, invertir3, norma, cruz, punto,
    homografia, aplicarH, proyectar, rayo, rotacion, angulos, camaraDesdeH, focalDesdeH, ajustar, rodrigues, lente,
    casco, areaPoligono, rectanguloMinimo, extensiones, desdeUV
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Geo;
  else raiz.Geo = Geo;
})(this);
