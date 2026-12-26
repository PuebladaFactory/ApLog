/* H8 — H, el tarifario: puro. Los linajes se revisan con las mismas reglas que H4 (`problemasDeLinajes`). */

import { Chofer } from 'src/app/interfaces/chofer';
import { RefTarifaHabilitada, validarTarifasHabilitadas } from 'src/app/interfaces/tarifa-habilitada';
import { Tarifa } from 'src/app/interfaces/tarifa';
import { TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { vigentesEnFecha } from 'src/app/shared/utils/vigencia-tarifa.util';
import { LADOS } from './h5-valores.util';
import { ProblemaDeLinaje, problemasDeLinajes, ReglaDeLinaje } from './h4-verificacion.util';
import { BaseLeida, Control, Revision } from './h8-control.util';
import { OperacionLeida, operacionesDe } from './h8-lectura.util';

const COLECCIONES = ['tarifas', 'tarifasEspeciales'] as const;
type Coleccion = typeof COLECCIONES[number];
type Version = Tarifa | TarifaEspecial;

const versionesDe = (base: BaseLeida, coleccion: Coleccion): Version[] => base.una(`versiones/${coleccion}`, () =>
  base.docs(coleccion).map(d => ({ ...d.data, idTarifa: d.id }) as unknown as Version));

function linajesDe(base: BaseLeida, coleccion: Coleccion): ProblemaDeLinaje[] {
  return base.una(`linajes/${coleccion}`, () => {
    const ids = base.porId(coleccion);
    // Una versión anterior que no existe la informa `referencias.tarifas`: acá esa versión se toma como la primera.
    return problemasDeLinajes(versionesDe(base, coleccion).map(v =>
      (v.versionAnteriorId && !ids.has(v.versionAnteriorId) ? { ...v, versionAnteriorId: null } : v)));
  });
}

function revisarReglas(base: BaseLeida, rev: Revision, reglas: readonly ReglaDeLinaje[]): void {
  for (const coleccion of COLECCIONES) {
    rev.revisados += versionesDe(base, coleccion).length;
    for (const p of linajesDe(base, coleccion)) if (reglas.includes(p.regla)) rev.error(`${coleccion}/${p.id}: ${p.texto}`);
  }
}

export const CONTROLES_TARIFAS: readonly Control[] = [{
  id: 'tarifas.activas', grupo: 'Tarifas', titulo: 'Hay una sola General activa, y un solo activo por linaje', verificaciones: ['V1'],
  colecciones: COLECCIONES,
  revisar(base, rev) {
    // La regla 'inicio' de H4 no va: dar de baja una tarifa el mismo día en que empezó a regir la incumple.
    revisarReglas(base, rev, ['cabeza']);
    const activas = versionesDe(base, 'tarifas').filter(t => t.nivel === 'general' && t.activo).map(t => t.idTarifa);
    if (activas.length !== 1) rev.error(`tarifas: hay ${activas.length} Generales activas (${activas.join(', ')}); va una.`);
  },
}, {
  id: 'tarifas.linajes', grupo: 'Tarifas', titulo: 'Los linajes no tienen ciclos ni se bifurcan', verificaciones: ['V1'],
  colecciones: COLECCIONES,
  revisar: (base, rev) => revisarReglas(base, rev, ['bifurcacion', 'sinRaiz']),
}, {
  id: 'tarifas.habilitadas', grupo: 'Tarifas', titulo: 'Las tarifas habilitadas de cada entidad son válidas', verificaciones: ['V1'],
  colecciones: ['clientes', 'choferes', 'proveedores'],
  revisar(base, rev) {
    const validar = (donde: string, lista: RefTarifaHabilitada[] | null | undefined) => {
      if (!Array.isArray(lista)) return rev.error(`${donde}: no tiene tarifasHabilitadas.`);
      try {
        validarTarifasHabilitadas(lista);
      } catch (e: unknown) {
        rev.error(`${donde}: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    for (const coleccion of ['clientes', 'proveedores'] as const) {
      rev.porCada<{ tarifasHabilitadas?: RefTarifaHabilitada[] }>(coleccion, base.docs(coleccion), (id, e) => validar(`${coleccion}/${id}`, e.tarifasHabilitadas));
    }
    rev.porCada<Chofer>('choferes', base.docs('choferes'), (id, chofer) => {
      if (chofer.contratacion.tipo !== 'proveedor') validar(`choferes/${id}`, chofer.tarifasHabilitadas);
      else if (chofer.tarifasHabilitadas !== null) rev.error(`choferes/${id}: es de un proveedor y tiene tarifasHabilitadas propias; van en null.`);
    });
  },
}, {
  // Aviso y no error: H5 conservó la versión con la que se hizo cada operación, también fuera de su vigencia (RD24).
  id: 'tarifas.vigencia', grupo: 'Tarifas', titulo: 'La versión de cada operación regía en su fecha', verificaciones: ['V1'],
  colecciones: ['operaciones', ...COLECCIONES],
  revisar(base, rev) {
    const vigentes = (coleccion: Coleccion, fecha: string) => base.una(`vigentes/${coleccion}/${fecha}`, () =>
      new Set(vigentesEnFecha(versionesDe(base, coleccion), fecha).map(v => v.idTarifa)));
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      for (const lado of LADOS) {
        const ref = lado === 'cliente' ? op.tarifaAplicadaCliente : op.tarifaAplicadaChofer;
        if (!ref) continue;
        const coleccion = ref.nivel === 'especial' ? 'tarifasEspeciales' : 'tarifas';
        // La que no existe la informa `referencias.operaciones`.
        if (!base.porId(coleccion).has(ref.idTarifa) || vigentes(coleccion, op.fecha).has(ref.idTarifa)) continue;
        rev.aviso(`operaciones/${id}: del lado ${lado}, su tarifa (${ref.idTarifa}) no regía el ${op.fecha}.`);
      }
    });
  },
}];
