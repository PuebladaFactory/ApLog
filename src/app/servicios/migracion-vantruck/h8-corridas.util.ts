/* H8 — A, las corridas de las herramientas, y B, que esté todo lo del mapeo: puro. */

import { COLECCION_BITACORA, EntradaBitacora, ultimaCorrida } from './bitacora.util';
import { BaseLeida, Control, PARA_UBICAR } from './h8-control.util';
import { MapeoIds, COLECCION_MAPEO, leerMapeo } from './mapeo-ids-persistencia.util';
import { TipoMapeo, TIPOS_MAPEO } from './mapeo-ids.util';
import { leerMapeoVendedores } from './mapeo-vendedores.util';

export const CONTROLES_CORRIDAS: readonly Control[] = [{
  id: 'corridas.terminadas', grupo: 'Corridas', titulo: 'La última corrida de cada herramienta terminó bien', verificaciones: ['V1'],
  colecciones: [COLECCION_BITACORA],
  revisar(base, rev) {
    const entradas = base.docs(COLECCION_BITACORA).map(d => d.data as unknown as EntradaBitacora);
    for (const { id, titulo } of base.herramientas) {
      rev.revisados++;
      const ultima = ultimaCorrida(id, entradas);
      if (!ultima) rev.error(`${id} (${titulo}): no corrió en esta base.`);
      else if (ultima.estado !== 'terminada') rev.error(`${id} (${titulo}): su última corrida, del ${ultima.inicio}, quedó '${ultima.estado}'.`);
    }
  },
}];

const COLECCION_DE: Readonly<Record<TipoMapeo, string>> = {
  cliente: 'clientes', chofer: 'choferes', proveedor: 'proveedores', operacion: 'operaciones',
};
const COLECCIONES_MAPEADAS = Object.values(COLECCION_DE);
const mapeoDe = (base: BaseLeida): MapeoIds => base.una('mapeo', () => leerMapeo([...base.docs(COLECCION_MAPEO)]));

export const CONTROLES_COMPLETITUD: readonly Control[] = [{
  id: 'completitud.mapeo', grupo: 'Completitud', titulo: 'Cada cliente, chofer, proveedor y operación del mapeo está en su colección', verificaciones: ['V1'],
  colecciones: [COLECCION_MAPEO, ...COLECCIONES_MAPEADAS, ...PARA_UBICAR],
  revisar(base, rev) {
    for (const tipo of TIPOS_MAPEO) {
      for (const { id, legado, descartada } of mapeoDe(base).entradas(tipo)) {
        if (descartada) continue;
        rev.revisados++;
        rev.referencia(base, `Mapeo, ${tipo} ${legado}`, 'su documento', COLECCION_DE[tipo], id);
      }
    }
  },
}, {
  id: 'completitud.descartadas', grupo: 'Completitud', titulo: 'Las operaciones descartadas no están', verificaciones: ['V1'],
  colecciones: [COLECCION_MAPEO, 'operaciones'],
  sinElementos: 'el mapeo puede no haber descartado ninguna',
  revisar(base, rev) {
    for (const { id, descartada } of mapeoDe(base).entradas('operacion')) {
      if (!descartada) continue;
      rev.revisados++;
      if (base.porId('operaciones').has(id)) rev.error(`operaciones/${id}: el mapeo la descartó (${descartada}) y está en la base.`);
    }
  },
}, {
  id: 'completitud.altas', grupo: 'Completitud', titulo: 'Los documentos que no salieron del mapeo: altas hechas desde la app', verificaciones: ['V1'],
  colecciones: [COLECCION_MAPEO, ...COLECCIONES_MAPEADAS],
  revisar(base, rev) {
    for (const tipo of TIPOS_MAPEO) {
      const mapeados = new Set(mapeoDe(base).entradas(tipo).map(e => e.id));
      const docs = base.docs(COLECCION_DE[tipo]);
      rev.revisados += docs.length;
      const altas = docs.filter(d => !mapeados.has(d.id)).map(d => d.id);
      if (altas.length > 0) rev.aviso(`${COLECCION_DE[tipo]}: ${altas.length} documento(s) que no salieron del mapeo (${altas.join(', ')}).`);
    }
  },
}, {
  id: 'completitud.vendedores', grupo: 'Completitud', titulo: 'Cada vendedor del mapeo está en su colección', verificaciones: ['V1'],
  colecciones: [COLECCION_MAPEO, 'vendedores', ...PARA_UBICAR],
  revisar(base, rev) {
    for (const [legado, id] of leerMapeoVendedores([...base.docs(COLECCION_MAPEO)])) {
      rev.revisados++;
      rev.referencia(base, `Mapeo, vendedor ${legado}`, 'su documento', 'vendedores', id);
    }
  },
}];
