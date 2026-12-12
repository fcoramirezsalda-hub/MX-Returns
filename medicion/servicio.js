// Lo que hace el cálculo cuando la pantalla le manda una foto o le pide medir.
// Lo usa el worker (trabajador.js) y, si el navegador no deja usar workers, la misma pantalla.
(function (raiz) {
  'use strict';
  const esNode = typeof module !== 'undefined' && module.exports;
  const Medir = esNode ? require('./medir.js') : raiz.Medir;
  const Calibrar = esNode ? require('./calibrar.js') : raiz.Calibrar;

  // fotos: { arriba, lado } (imágenes ya reducidas) que se guardan entre llamadas.
  function atender(m, fotos) {
    const est = Medir.estacion(m.estacion);
    if (m.tipo === 'foto') {
      fotos[m.cual] = m.img;
      // Revisión rápida de esa foto sola, para avisar al operador si hay que repetirla.
      if (m.cual === 'arriba') {
        const lado = Math.max(m.img.width, m.img.height);
        const a = Medir.medirArriba(m.img, est, { focal: m.focalRespaldo ? m.focalRespaldo * lado : null });
        const r = {
          ok: a.ok, error: a.error || null, avisos: a.avisos, esquinas: a.esquinasVistas, piso: a.pisoVistos, pisoTotal: a.pisoTotal,
          descartados: a.descartados || [], lente: !a.lente.nula, marcadores: a.marcadoresDetalle,
          errorEsquinasMm: a.errorEsquinasMm, inclinacion: a.inclinacion, alturaCamara: a.alturaCamara
        };
        if (a.ok) r.contorno = Medir.huella(a, 0).esquinas.map(p => Medir.aImagen(a.camara, p, 0, a.lente));
        return r;
      }
      const l = Medir.calibrarLado(m.img, est, {});
      return {
        ok: l.ok, error: l.error || null, avisos: l.avisos, poste: l.posteVistos, marcadores: l.marcadoresDetalle,
        errorPostePx: l.errorPostePx, alturaCamara: l.alturaCamara, inclinacion: l.inclinacion, focalRelativa: l.focalRelativa
      };
    }
    if (m.tipo === 'medir') {
      if (!fotos.arriba) throw new Error('Falta la foto de arriba.');
      const r = Medir.medir(fotos.arriba, fotos.lado, est, { focalRespaldo: m.focalRespaldo });
      delete r.detalle; // la imagen rectificada y la máscara pesan mucho para mandarlas a la pantalla
      return r;
    }
    if (m.tipo === 'limpiar') { fotos.arriba = fotos.lado = null; return null; }
    // Calibrar cámara: cada foto da sus puntos (sin guardar la imagen) y al final se calcula con todos.
    if (m.tipo === 'calibFoto') { const o = Calibrar.observar(m.img, est); delete o.H; return o; }
    if (m.tipo === 'calibrar') return Calibrar.calibrar(m.obs);
    throw new Error('Pedido desconocido: ' + m.tipo);
  }

  const Servicio = { atender };
  if (typeof module !== 'undefined' && module.exports) module.exports = Servicio;
  else raiz.Servicio = Servicio;
})(this);
