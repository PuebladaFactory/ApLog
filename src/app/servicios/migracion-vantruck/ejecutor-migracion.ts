/* Herramientas de la migración a Vantruck — el ejecutor común (H0).
 *
 * Simular: guarda de acceso, preparar() de la herramienta, validación del plan y bloqueos de
 * la bitácora. Muestra conteos por colección y modo, avisos y bloqueos. NO escribe nada,
 * tampoco la bitácora.
 *
 * Ejecutar: exige una simulación previa en la sesión, sin bloqueos ni problemas, y el id
 * del proyecto escrito a mano. Vuelve a correr preparar(): si los conteos difieren de los de
 * la simulación, no escribe. Escribe 'iniciada' en la bitácora, después los lotes del tamaño
 * de la herramienta (cada uno, un `commitBatch` atómico), y al final relee y verifica. Renueva la marca de
 * actividad de la sesión en cada lote, sólo mientras dura: una ejecución larga no tiene
 * clics y la inactividad la vencería a los 30 minutos.
 *
 * Un lote que Firestore rechaza por tamaño se parte por la mitad y se reintenta: el commit es
 * atómico y el rechazo es definitivo, así que no escribió nada. Cualquier otro error corta la
 * ejecución, dice cuántas escrituras quedaron hechas y lo anota en la bitácora.
 *
 * Si el plan trae `trabajoPrevio` (H9), corre entre 'iniciada' y el primer lote. Lo que
 * devuelve se suma a las escrituras del plan y el conjunto se valida antes de escribir.
 *
 * Esta clase no conoce Angular ni Firebase: recibe sus dependencias. La envuelve
 * `EjecutorMigracionService`. Así los specs la prueban con un doble. */

import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { RolUsuario } from 'src/app/interfaces/usuario';
import { rechazoAcceso } from './guarda-acceso.util';
import { ProblemaPlan, problemasDelPlan } from './validacion-plan.util';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import {
  bloqueosPorBitacora, COLECCION_BITACORA, EntradaBitacora, EstadoEjecucion, ultimaCorrida,
} from './bitacora.util';

/** Las escrituras por lote de una herramienta que no declara `tamanioLote`. Es también el máximo:
 *  `DbFirestoreService.commitBatch` parte lo que pase de 500, y dejaría de ser atómico. */
export const TAMANIO_LOTE = 500;

function tamanioLoteDe(h: HerramientaMigracion): number {
  const n = h.tamanioLote ?? TAMANIO_LOTE;
  if (!Number.isInteger(n) || n < 1 || n > TAMANIO_LOTE) {
    throw new Error(`${h.id}: tamanioLote tiene que ser un entero entre 1 y ${TAMANIO_LOTE}, y es ${n}.`);
  }
  return n;
}

const mensajeDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Si Firestore rechazó el commit por su tamaño. El SDK puede anteponerle el código. */
export function esLoteDemasiadoGrande(e: unknown): boolean {
  return /transaction too big/i.test(mensajeDe(e));
}

export interface DependenciasEjecutor {
  proyecto: string;
  rol: () => RolUsuario | null;
  email: () => string;
  commitBatch: (escrituras: EscrituraBatch[]) => Promise<void>;
  leerColeccion: (coleccion: string) => Promise<{ id: string; data: unknown }[]>;
  /** Renueva la marca de última actividad (escribirUltimaActividad). */
  renovarSesion: () => void;
  ahora: () => Date;
}

export interface Simulacion {
  herramienta: string;
  proyecto: string;
  instante: string;
  /** "coleccion · modo" → cantidad de escrituras. */
  escrituras: Record<string, number>;
  totalEscrituras: number;
  conteos: Record<string, number>;
  avisos: string[];
  bloqueos: string[];
  problemas: ProblemaPlan[];
  /** Última corrida según la bitácora, para mostrar el estado. */
  ultima: EntradaBitacora | null;
  informe?: unknown;
}

export interface ResultadoEjecucion {
  idEjecucion: string;
  estado: EstadoEjecucion;
  /** Los commits que escribieron, sin la bitácora ni los rechazados por tamaño. */
  lotes: number;
  escrituras: number;
  problemasVerificacion: string[];
  /** Los avisos del trabajo previo. Los del plan ya los mostró la simulación. */
  avisos: string[];
}

export function resumenEscrituras(escrituras: readonly EscrituraBatch[]): Record<string, number> {
  const r: Record<string, number> = {};
  for (const e of escrituras) {
    const k = `${e.coleccion} · ${e.modo}`;
    r[k] = (r[k] ?? 0) + 1;
  }
  return r;
}

/** JSON con las claves ordenadas: compara conteos sin depender del orden de inserción. */
function firma(conteos: Record<string, number>, escrituras: Record<string, number>): string {
  const ordenar = (o: Record<string, number>) => Object.keys(o).sort().map(k => [k, o[k]]);
  return JSON.stringify({ c: ordenar(conteos), e: ordenar(escrituras) });
}

export class EjecutorMigracion {
  private readonly simulaciones = new Map<string, Simulacion>();

  constructor(private readonly deps: DependenciasEjecutor) {}

  get proyecto(): string {
    return this.deps.proyecto;
  }

  simulacionVigente(idHerramienta: string): Simulacion | null {
    return this.simulaciones.get(idHerramienta) ?? null;
  }

  descartarSimulacion(idHerramienta: string): void {
    this.simulaciones.delete(idHerramienta);
  }

  async leerBitacora(): Promise<EntradaBitacora[]> {
    const docs = await this.deps.leerColeccion(COLECCION_BITACORA);
    return docs.map(d => d.data as EntradaBitacora).filter(e => !!e && typeof e.herramienta === 'string');
  }

  async estado(h: HerramientaMigracion): Promise<EntradaBitacora | null> {
    return ultimaCorrida(h.id, await this.leerBitacora());
  }

  async simular(h: HerramientaMigracion, alAvanzar?: (m: string) => void): Promise<Simulacion> {
    this.simulaciones.delete(h.id);
    const rechazo = rechazoAcceso(this.deps.proyecto, this.deps.rol(), 'simular');
    if (rechazo) throw new Error(rechazo);
    tamanioLoteDe(h);

    const bitacora = await this.leerBitacora();
    const plan = await h.preparar(alAvanzar);
    const sim = this.armarSimulacion(h, plan, bitacora);
    this.simulaciones.set(h.id, sim);
    return sim;
  }

  async ejecutar(
    h: HerramientaMigracion,
    confirmacion: string,
    alAvanzar?: (m: string) => void,
  ): Promise<ResultadoEjecucion> {
    const rechazo = rechazoAcceso(this.deps.proyecto, this.deps.rol(), 'ejecutar');
    if (rechazo) throw new Error(rechazo);
    if ((confirmacion ?? '').trim() !== this.deps.proyecto) {
      throw new Error(`Confirmación incorrecta: escribí el id del proyecto (${this.deps.proyecto}).`);
    }
    const simulada = this.simulaciones.get(h.id);
    if (!simulada) throw new Error('Primero simulá: ejecutar exige una simulación de esta sesión.');
    if (simulada.bloqueos.length > 0 || simulada.problemas.length > 0) {
      throw new Error('La simulación tiene bloqueos o problemas: no se ejecuta.');
    }

    const tamanioLote = tamanioLoteDe(h);

    alAvanzar?.('Preparando de nuevo…');
    const bitacora = await this.leerBitacora();
    const plan = await h.preparar(alAvanzar);
    const nueva = this.armarSimulacion(h, plan, bitacora);
    if (nueva.bloqueos.length > 0 || nueva.problemas.length > 0) {
      this.simulaciones.set(h.id, nueva);
      throw new Error('Al preparar de nuevo aparecieron bloqueos o problemas: no se escribió nada. Revisá la simulación.');
    }
    if (firma(nueva.conteos, nueva.escrituras) !== firma(simulada.conteos, simulada.escrituras)) {
      this.simulaciones.set(h.id, nueva);
      throw new Error('Los conteos cambiaron desde la simulación: no se escribió nada. Revisá la simulación nueva.');
    }
    this.simulaciones.delete(h.id);

    const inicio = this.deps.ahora().toISOString();
    const idEjecucion = `${h.id}_${inicio.replace(/[:.]/g, '-')}`;
    const entrada: EntradaBitacora = {
      herramienta: h.id,
      inicio,
      fin: null,
      estado: 'iniciada',
      conteos: plan.conteos,
      email: this.deps.email(),
      proyecto: this.deps.proyecto,
    };
    await this.escribirBitacora(idEjecucion, entrada);

    let escrituras = plan.escrituras;
    let avisos: string[] = [];
    if (plan.trabajoPrevio) {
      // Si lanza, la bitácora queda 'iniciada' y no se escribió ningún lote.
      const previo = await plan.trabajoPrevio({
        alAvanzar: m => alAvanzar?.(m),
        renovarSesion: () => this.deps.renovarSesion(),
      });
      escrituras = [...plan.escrituras, ...previo.escrituras];
      avisos = previo.avisos;
      const problemas = problemasDelPlan(escrituras);
      if (problemas.length > 0) {
        const p = problemas[0];
        throw new Error(
          `El trabajo previo dejó ${problemas.length} problemas en las escrituras: no se escribió ningún lote. ` +
          `El primero: ${p.coleccion}/${p.id}${p.ruta ? ` · ${p.ruta}` : ''}: ${p.motivo}.`,
        );
      }
    }

    const total = escrituras.length;
    const lotes = await this.escribirLotes(escrituras, tamanioLote, idEjecucion, entrada, alAvanzar);
    this.deps.renovarSesion();

    alAvanzar?.('Verificando lo escrito…');
    const problemasVerificacion = await plan.verificar();
    const estado: EstadoEjecucion = problemasVerificacion.length === 0 ? 'terminada' : 'fallida';
    await this.escribirBitacora(idEjecucion, { ...entrada, estado, fin: this.deps.ahora().toISOString() });

    return { idEjecucion, estado, lotes, escrituras: total, problemasVerificacion, avisos };
  }

  /** Escribe todo, en orden, y devuelve cuántos commits hicieron falta. */
  private async escribirLotes(
    escrituras: readonly EscrituraBatch[], tamanioLote: number, idEjecucion: string, entrada: EntradaBitacora,
    alAvanzar?: (m: string) => void,
  ): Promise<number> {
    const total = escrituras.length;
    let tamanio = tamanioLote;
    let hechas = 0;
    let commits = 0;
    while (hechas < total) {
      alAvanzar?.(`Escribiendo: ${hechas} de ${total} escrituras…`);
      const lote = escrituras.slice(hechas, hechas + tamanio);
      this.deps.renovarSesion();
      try {
        await this.deps.commitBatch(lote);
      } catch (e: unknown) {
        if (lote.length > 1 && esLoteDemasiadoGrande(e)) {
          // Sigue desde la misma escritura con la mitad, que queda para los lotes siguientes.
          tamanio = Math.ceil(lote.length / 2);
          continue;
        }
        throw await this.errorDeLote(e, lote, hechas, total, idEjecucion, entrada);
      }
      hechas += lote.length;
      commits++;
    }
    return commits;
  }

  /** El error que ve el usuario cuando falla un commit. Anota en la bitácora hasta dónde llegó. */
  private async errorDeLote(
    e: unknown, lote: readonly EscrituraBatch[], hechas: number, total: number, idEjecucion: string, entrada: EntradaBitacora,
  ): Promise<Error> {
    const colecciones = [...new Set(lote.map(x => x.coleccion))].join(', ');
    const donde = esLoteDemasiadoGrande(e)
      ? `${lote[0].coleccion}/${lote[0].id} no entra en un commit ni sola`
      : `Falló al escribir en ${colecciones}`;
    const alcance = hechas === 0
      ? `No se escribió ningún documento de datos; sólo la bitácora (0 de ${total} escrituras).`
      : `Quedaron hechas ${hechas} de ${total} escrituras: la base quedó a medias.`;
    let anotacion = '';
    try {
      await this.escribirBitacora(idEjecucion, { ...entrada, escriturasHechas: hechas });
    } catch (otro: unknown) {
      anotacion = ` Tampoco se pudo anotar en la bitácora: ${mensajeDe(otro)}`;
    }
    return new Error(`${donde}: ${mensajeDe(e).replace(/\.$/, '')}. ${alcance}${anotacion}`, { cause: e });
  }

  private armarSimulacion(h: HerramientaMigracion, plan: PlanHerramienta, bitacora: EntradaBitacora[]): Simulacion {
    const escrituras = resumenEscrituras(plan.escrituras);
    return {
      herramienta: h.id,
      proyecto: this.deps.proyecto,
      instante: this.deps.ahora().toISOString(),
      escrituras,
      totalEscrituras: plan.escrituras.length,
      conteos: plan.conteos,
      avisos: plan.avisos,
      bloqueos: [...bloqueosPorBitacora(h, bitacora), ...plan.bloqueos],
      problemas: problemasDelPlan(plan.escrituras),
      ultima: ultimaCorrida(h.id, bitacora),
      informe: plan.informe,
    };
  }

  private async escribirBitacora(id: string, entrada: EntradaBitacora): Promise<void> {
    await this.deps.commitBatch([{ coleccion: COLECCION_BITACORA, id, data: entrada, modo: 'reemplazar' }]);
  }
}
