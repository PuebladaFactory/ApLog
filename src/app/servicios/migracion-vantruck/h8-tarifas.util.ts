/* H8 — H, el tarifario: puro. Los linajes se revisan con las mismas reglas que H4 (`problemasDeLinajes`). */

import { Chofer } from 'src/app/interfaces/chofer';
import { RefTarifaHabilitada, validarTarifasHabilitadas } from 'src/app/interfaces/tarifa-habilitada';
import { Tarifa } from 'src/app/interfaces/tarifa';
import { TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { diasEntre } from 'src/app/shared/utils/fecha.util';
import { intervalosDeVigencia, IntervaloVigencia, vigentesEnFecha } from 'src/app/shared/utils/vigencia-tarifa.util';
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

interface FueraDeVigencia extends IntervaloVigencia {
  lado: typeof LADOS[number];
  coleccion: Coleccion;
  idTarifa: string;
  /** `sinClasificar`: ninguna fecha cae en su intervalo, así que no es ni anterior ni posterior. */
  tipo: 'anterior' | 'reemplazada' | 'sinClasificar';
}

function tipoDe({ inicio, fin }: IntervaloVigencia, fecha: string): FueraDeVigencia['tipo'] {
  if (fin !== null && fin <= inicio) return 'sinClasificar';
  if (fecha < inicio) return 'anterior';
  return fin !== null && fecha >= fin ? 'reemplazada' : 'sinClasificar';
}

/** Las referencias de una operación cuya versión no regía en su fecha. Cada una tiene un solo tipo, y lo
 *  informa un solo control. La versión que no existe la informa `referencias.operaciones`. */
function fueraDeVigencia(base: BaseLeida, op: OperacionLeida): FueraDeVigencia[] {
  return LADOS.flatMap((lado): FueraDeVigencia[] => {
    const ref = lado === 'cliente' ? op.tarifaAplicadaCliente : op.tarifaAplicadaChofer;
    if (!ref) return [];
    const coleccion = ref.nivel === 'especial' ? 'tarifasEspeciales' : 'tarifas';
    const intervalo = base.una(`intervalos/${coleccion}`, () => intervalosDeVigencia(versionesDe(base, coleccion))).get(ref.idTarifa);
    const vigentes = base.una(`vigentes/${coleccion}/${op.fecha}`, () =>
      new Set(vigentesEnFecha(versionesDe(base, coleccion), op.fecha).map(v => v.idTarifa)));
    if (!intervalo || vigentes.has(ref.idTarifa)) return [];
    return [{ ...intervalo, lado, coleccion, idTarifa: ref.idTarifa, tipo: tipoDe(intervalo, op.fecha) }];
  });
}

/** Las referencias anteriores al inicio de una misma versión. */
interface GrupoAnterior {
  donde: string;
  inicio: string;
  referencias: number;
  operaciones: Set<string>;
  hasta: string;
  /** La más alejada del inicio: su fecha es también el comienzo del rango. */
  alejada: { id: string; fecha: string; dias: number };
}

const cuantas = (n: number, una: string, varias: string): string => `${n} ${n === 1 ? una : varias}`;
const enOperaciones = (referencias: number, operaciones: number): string =>
  `${cuantas(referencias, 'referencia', 'referencias')} en ${cuantas(operaciones, 'operación', 'operaciones')}`;

function informarAnteriores(rev: Revision, grupos: readonly GrupoAnterior[]): void {
  if (grupos.length === 0) return;
  const referencias = grupos.reduce((n, g) => n + g.referencias, 0);
  const operaciones = new Set(grupos.flatMap(g => [...g.operaciones]));
  rev.aviso(`En total, ${enOperaciones(referencias, operaciones.size)}, de ${cuantas(grupos.length, 'versión', 'versiones')}: anteriores al inicio de su versión.`);
  // Primero la que tiene la operación más alejada: la pantalla muestra sólo los primeros problemas.
  for (const g of [...grupos].sort((a, b) => b.alejada.dias - a.alejada.dias || a.donde.localeCompare(b.donde))) {
    rev.aviso(`${g.donde}: empieza el ${g.inicio}; ${enOperaciones(g.referencias, g.operaciones.size)}, del ${g.alejada.fecha} al ${g.hasta}. `
      + `La más alejada es operaciones/${g.alejada.id}, del ${g.alejada.fecha}: ${cuantas(g.alejada.dias, 'día', 'días')} antes.`);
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
  // Aviso y no error: H5 conservó la versión con la que se hizo cada operación, aunque empezara después (RD24).
  id: 'tarifas.vigencia', grupo: 'Tarifas', titulo: 'Ninguna operación es anterior al inicio de su versión', verificaciones: ['V1'],
  colecciones: ['operaciones', ...COLECCIONES],
  revisar(base, rev) {
    const grupos = new Map<string, GrupoAnterior>();
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      for (const { tipo, lado, coleccion, idTarifa, inicio, fin } of fueraDeVigencia(base, op)) {
        const donde = `${coleccion}/${idTarifa}`;
        if (tipo === 'sinClasificar') {
          rev.error(`operaciones/${id}: del lado ${lado}, su tarifa (${donde}) no regía el ${op.fecha}, y no es anterior ni posterior: va del ${inicio} al ${fin ?? 'presente'}.`);
        }
        if (tipo !== 'anterior') continue;
        const alejada = { id, fecha: op.fecha, dias: diasEntre(op.fecha, inicio) };
        const nombre = String(base.porId(coleccion).get(idTarifa)?.['nombre'] ?? '');
        const g = grupos.get(donde)
          ?? { donde: nombre ? `${donde} (${nombre})` : donde, inicio, referencias: 0, operaciones: new Set<string>(), hasta: op.fecha, alejada };
        g.referencias++;
        g.operaciones.add(id);
        if (op.fecha > g.hasta) g.hasta = op.fecha;
        if (alejada.dias > g.alejada.dias) g.alejada = alejada;
        grupos.set(donde, g);
      }
    });
    informarAnteriores(rev, [...grupos.values()]);
  },
}, {
  // Aviso y no error: la app las deja así al cargar una versión que rige desde antes de operaciones ya hechas,
  // hasta que se recalculan ("Operaciones desalineadas"). Recién migrado se espera 0. La versión dada de baja sin
  // otra que la reemplace también tiene fin, y entra acá.
  id: 'tarifas.reemplazadas', grupo: 'Tarifas', titulo: 'Ninguna operación usa una versión que ya estaba reemplazada en su fecha', verificaciones: ['V1'],
  colecciones: ['operaciones', ...COLECCIONES],
  revisar(base, rev) {
    rev.porCada<OperacionLeida>('operaciones', operacionesDe(base), (id, op) => {
      for (const { tipo, lado, coleccion, idTarifa, fin } of fueraDeVigencia(base, op)) {
        if (tipo === 'reemplazada') rev.aviso(`operaciones/${id}: del lado ${lado}, su tarifa (${coleccion}/${idTarifa}) dejó de regir el ${fin}, y la operación es del ${op.fecha}.`);
      }
    });
  },
}];
