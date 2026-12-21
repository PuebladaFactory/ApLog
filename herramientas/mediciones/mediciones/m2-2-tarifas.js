'use strict';

/**
 * M2-2 — Tarifas: linajes y orden cronológico.
 *
 * Linaje = las versiones de una misma entidad dentro de una colección, agrupadas por el id
 * de entidad (`idCliente` / `idChofer` / `idProveedor`) que no vale 0. Si los tres valen 0
 * (la General) el linaje es uno solo, "general".
 *
 * Por colección (los 7 historiales y las 7 vigentes) y por familia (historial + vigente,
 * sin repetir `idTarifa`, que es el linaje que la migración tendría que reproducir):
 *   - versiones, entidades, distribución de versiones por entidad;
 *   - colisiones: dos o más versiones de la misma entidad con el mismo texto de `fecha`;
 *   - saltos nulos: versiones consecutivas (ordenadas por día) con el mismo día de negocio.
 *     La guarda del modelo nuevo pide al menos un día entre versiones, así que todo salto
 *     nulo es irreproducible tal cual. Incluye las colisiones y además los pares que caen
 *     el mismo día con textos distintos;
 *   - inversiones: pares consecutivos por día en los que `idTarifa` baja (la versión creada
 *     después tiene fecha anterior);
 *   - fechas no interpretables.
 */

const { clasificarFecha } = require('../lib/fechas');
const { DATOS, miles, contar, tabla, agrupar } = require('../lib/util');

const IDS_ENTIDAD = ['idCliente', 'idChofer', 'idProveedor'];
const FAMILIAS = [
  'GralChofer', 'GralCliente', 'GralProveedor', 'EspChofer', 'EspCliente', 'EspProveedor', 'PersCliente',
].map((f) => ({ familia: f, historial: `historialTarifas${f}`, vigente: `tarifas${f}` }));

function claveEntidad(data) {
  const ids = IDS_ENTIDAD.filter((c) => typeof data[c] === 'number' && data[c] !== 0);
  const raros = IDS_ENTIDAD.filter((c) => data[c] !== undefined && typeof data[c] !== 'number');
  if (ids.length === 0) return { clave: 'general', multiple: false, raros };
  return { clave: ids.map((c) => `${c}=${data[c]}`).join(','), multiple: ids.length > 1, raros };
}

/** @param {Array<{id: string, data: any, origen: string}>} docs */
function analizar(docs) {
  const versiones = docs.map(({ id, data, origen }) => {
    const { clave, multiple, raros } = claveEntidad(data);
    const { dia } = clasificarFecha(data.fecha);
    return { id, origen, clave, multiple, raros, fecha: data.fecha, dia, idTarifa: data.idTarifa };
  });
  const linajes = agrupar(versiones, (v) => v.clave);
  const distribucion = {};
  let colisiones = 0; // grupos (entidad, fecha) con 2 o más versiones
  let versionesEnColision = 0;
  let saltosNulos = 0;
  let entidadesConSaltoNulo = 0;
  let inversiones = 0;
  const detalle = [];

  for (const clave of Object.keys(linajes).sort()) {
    const vs = linajes[clave].slice().sort((a, b) =>
      String(a.dia ?? '~').localeCompare(String(b.dia ?? '~')) || (a.idTarifa ?? 0) - (b.idTarifa ?? 0));
    contar(distribucion, vs.length);
    const porFecha = agrupar(vs, (v) => JSON.stringify(v.fecha));
    for (const g of Object.values(porFecha)) if (g.length > 1) { colisiones++; versionesEnColision += g.length; }
    let saltosAca = 0;
    for (let i = 1; i < vs.length; i++) {
      if (vs[i].dia && vs[i].dia === vs[i - 1].dia) saltosAca++;
      if (typeof vs[i].idTarifa === 'number' && typeof vs[i - 1].idTarifa === 'number' &&
          vs[i].dia !== vs[i - 1].dia && vs[i].idTarifa < vs[i - 1].idTarifa) inversiones++;
    }
    saltosNulos += saltosAca;
    if (saltosAca) entidadesConSaltoNulo++;
    detalle.push({ clave, vs });
  }

  return {
    versiones: versiones.length,
    entidades: Object.keys(linajes).length,
    distribucion,
    colisiones,
    versionesEnColision,
    saltosNulos,
    entidadesConSaltoNulo,
    inversiones,
    fechasNoInterpretables: versiones.filter((v) => !v.dia).length,
    conMasDeUnId: versiones.filter((v) => v.multiple).length,
    idsNoNumericos: versiones.filter((v) => v.raros.length).length,
    camposClave: versiones.map((v) => (v.clave === 'general' ? 'general' : v.clave.replace(/=\d+/g, '')))
      .filter((c, i, arr) => arr.indexOf(c) === i).sort(),
    detalle,
  };
}

module.exports = {
  id: 'm2-2-tarifas',
  titulo: 'M2-2 — Tarifas: linajes y orden cronológico',

  async medir({ lectura }) {
    const filas = [];
    const familias = [];
    for (const f of FAMILIAS) {
      const hist = (await lectura.coleccionCompleta(DATOS + f.historial)).map((d) => ({ ...d, origen: 'historial' }));
      const vig = (await lectura.coleccionCompleta(DATOS + f.vigente)).map((d) => ({ ...d, origen: 'vigente' }));
      filas.push({ coleccion: f.historial, ...analizar(hist) });
      filas.push({ coleccion: f.vigente, ...analizar(vig) });

      // Familia: historial + vigentes cuyo idTarifa no esté ya en el historial.
      const idsHist = hist.map((d) => d.data.idTarifa);
      const vigYaEnHistorial = vig.filter((d) => idsHist.includes(d.data.idTarifa)).length;
      const union = [...hist, ...vig.filter((d) => !idsHist.includes(d.data.idTarifa))];
      const a = analizar(union);
      // ¿La vigente es la última de su linaje (por día)?
      let vigenteNoEsUltima = 0;
      for (const { vs } of a.detalle) {
        const ultima = vs[vs.length - 1];
        const vigentes = vs.filter((v) => v.origen === 'vigente');
        if (vigentes.length && ultima.origen !== 'vigente' && !vigentes.some((v) => v.dia === ultima.dia)) vigenteNoEsUltima++;
      }
      familias.push({ familia: f.familia, vigYaEnHistorial, vigenteNoEsUltima, ...a });
    }

    const fila = (r, nombre) => [
      nombre, miles(r.versiones), miles(r.entidades), r.camposClave.join(' / '),
      Object.keys(r.distribucion).sort((x, y) => x - y).map((k) => `${k}v×${r.distribucion[k]}`).join(', '),
      r.colisiones ? `**${r.colisiones}** (${r.versionesEnColision} v.)` : '0',
      r.saltosNulos ? `**${r.saltosNulos}** (${r.entidadesConSaltoNulo} ent.)` : '0',
      r.inversiones, r.fechasNoInterpretables, r.conMasDeUnId,
    ];
    const encabezados = ['Colección', 'Versiones', 'Entidades', 'Agrupado por', 'Versiones por entidad',
      'Colisiones', 'Saltos nulos', 'Inversiones', 'Fecha no interp.', 'Más de un id ≠ 0'];
    const al = ['---', '---:', '---:', '---', '---', '---:', '---:', '---:', '---:', '---:'];

    const md = [
      '"Versiones por entidad": `3v×2` = dos entidades con tres versiones. Colisión: misma entidad, mismo texto de ' +
        '`fecha`. Salto nulo: versiones consecutivas el mismo día (incluye las colisiones). Inversión: consecutivas ' +
        'por día donde `idTarifa` baja.',
      '',
      '### Por colección',
      '',
      ...tabla(encabezados, filas.map((r) => fila(r, r.coleccion)), al),
      '',
      '### Por familia (historial + vigente, sin repetir `idTarifa`)',
      '',
      ...tabla([...encabezados, 'Vigente ya en historial', 'Vigente no es la última'],
        familias.map((r) => [...fila(r, r.familia), r.vigYaEnHistorial, r.vigenteNoEsUltima]),
        [...al, '---:', '---:']),
    ];

    const detalle = [];
    for (const r of familias) {
      detalle.push(`### Familia ${r.familia}`, '');
      for (const { clave, vs } of r.detalle) {
        detalle.push(`- **${clave}**: ` + vs.map((v) =>
          `${v.dia ?? `¿${JSON.stringify(v.fecha)}?`}${v.dia && v.fecha !== v.dia ? ` (${JSON.stringify(v.fecha)})` : ''} ` +
          `[idTarifa ${v.idTarifa}, ${v.origen}]`).join(' → '));
      }
      detalle.push('');
    }

    const sinDetalle = ({ detalle: _d, ...resto }) => resto;
    return {
      resumenMd: md,
      detalleMd: detalle,
      resumenJson: { colecciones: filas.map(sinDetalle), familias: familias.map(sinDetalle) },
    };
  },
};
