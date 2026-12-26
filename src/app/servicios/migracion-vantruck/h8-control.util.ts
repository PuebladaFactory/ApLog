/* Herramientas de la migración a Vantruck — H8, lo común de los controles: puro.
 *
 * Un control recibe la base ya leída (`BaseLeida`) y anota lo que encuentra en una `Revision`. Las reglas
 * que valen para todos (qué da error por no haber mirado, y que un control no corte a los demás) no están
 * acá: las aplica `correrControles`, en `h8-verificador.util`. */

import { DocLegado } from './mapeo-ids.util';

export type EstadoControl = 'ok' | 'aviso' | 'error';

export interface ResultadoControl {
  id: string;
  grupo: string;
  titulo: string;
  /** Las V del runbook que cubre. */
  verificaciones: string[];
  estado: EstadoControl;
  revisados: number;
  /** Todos, sin recortar: los errores primero, y los avisos con su marca. */
  problemas: string[];
}

export interface Control extends Pick<ResultadoControl, 'id' | 'grupo' | 'titulo' | 'verificaciones'> {
  /** Lo que lee. Si una no se pudo leer o está vacía sin motivo, el control da error y no se corre. */
  colecciones: readonly string[];
  /** Por qué puede no encontrar nada que revisar. Sin esto, 0 revisados es un error. */
  sinElementos?: string;
  revisar(base: BaseLeida, rev: Revision): void;
}

/** Las que pueden estar vacías sin que sea un problema, y por qué. Cualquier otra vacía es un error. */
export const PUEDEN_ESTAR_VACIAS: Readonly<Record<string, string>> = {
  movimientosFin: 'los movimientos los crean H7 (apertura de saldos) y la app',
  papeleraEventos: 'sólo tiene documentos si se dio de baja algo desde la app',
  objetosEliminados: 'sólo tiene documentos si se dio de baja algo desde la app',
  registroLog: 'la migración no escribe en el registro de actividad (RD13); sólo lo hace la app',
  informesLiqSnapshots: 'sólo tiene documentos si hay liquidaciones revertidas',
};

/** El resultado de leer una colección. */
export type Lectura = readonly DocLegado[] | { error: string };

export class LecturaFallida extends Error {}

export interface HerramientaRegistrada { id: string; titulo: string }

export type Ubicacion = 'existe' | 'papelera' | 'borrado' | 'ninguna';

/** La base leída, una vez por colección, con sus índices armados a medida que se piden. */
export class BaseLeida {
  private readonly armados = new Map<string, unknown>();

  /** `herramientas`: las registradas en la pantalla. */
  constructor(private readonly lecturas: ReadonlyMap<string, Lectura>, readonly herramientas: readonly HerramientaRegistrada[]) {}

  docs(coleccion: string): readonly DocLegado[] {
    const lectura = this.lecturas.get(coleccion);
    if (!lectura) throw new LecturaFallida(`${coleccion} no se leyó`);
    if ('error' in lectura) throw new LecturaFallida(`no se pudo leer ${coleccion}: ${lectura.error}`);
    return lectura;
  }

  porId(coleccion: string): ReadonlyMap<string, DocLegado['data']> {
    return this.una(`porId/${coleccion}`, () => new Map(this.docs(coleccion).map(d => [d.id, d.data])));
  }

  /** Arma algo la primera vez que se pide y lo guarda: varios controles usan los mismos índices. */
  una<T>(clave: string, armar: () => T): T {
    if (!this.armados.has(clave)) this.armados.set(clave, armar());
    return this.armados.get(clave) as T;
  }

  /** Dónde está hoy un documento. Editar una ficha y quitarle un vehículo lo borra sin pasar por la papelera:
   *  de eso queda sólo la BAJA en el registro de actividad, que no anota lo que hace el rol `dev`. */
  ubicar(coleccion: string, id: string): Ubicacion {
    if (this.porId(coleccion).has(id)) return 'existe';
    if (this.porId('objetosEliminados').has(`${coleccion}__${id}`)) return 'papelera';
    const bajas = this.una('bajas', () => new Set(this.docs('registroLog')
      .filter(({ data }) => data['action'] === 'BAJA' && data['status'] === 'SUCCESS')
      .map(({ data }) => `${String(data['coleccion'])}/${String(data['idObjet'])}`)));
    return bajas.has(`${coleccion}/${id}`) ? 'borrado' : 'ninguna';
  }
}

/** Las que consulta `ubicar` además de la propia: todo control que la use las declara. */
export const PARA_UBICAR = ['objetosEliminados', 'registroLog'] as const;

/** Lo que va encontrando un control. */
export class Revision {
  revisados = 0;
  readonly errores: string[] = [];
  readonly avisos: string[] = [];

  error(problema: string): void {
    this.errores.push(problema);
  }

  aviso(problema: string): void {
    this.avisos.push(problema);
  }

  /** Revisa los documentos uno por uno. El que tiene una forma que el control no puede leer es un error de
   *  ese documento, y sigue con el próximo. `T`, la forma que tendría que tener. */
  porCada<T>(coleccion: string, docs: Iterable<DocLegado>, revisar: (id: string, data: T) => void): void {
    for (const { id, data } of docs) {
      this.revisados++;
      try {
        revisar(id, data as T);
      } catch (e: unknown) {
        if (e instanceof LecturaFallida) throw e;
        this.error(`${coleccion}/${id}: tiene una forma inesperada (${e instanceof Error ? e.message : String(e)}).`);
      }
    }
  }

  /** `id`, guardado en `donde`, lleva a un documento de `coleccion`. */
  referencia(base: BaseLeida, donde: string, que: string, coleccion: string, id: unknown): void {
    if (typeof id !== 'string' || id === '') {
      this.error(`${donde}: no tiene ${que}.`);
      return;
    }
    switch (base.ubicar(coleccion, id)) {
      case 'existe': return;
      case 'papelera': return this.aviso(`${donde}: ${que} (${coleccion}/${id}) está en la papelera.`);
      case 'borrado': return this.aviso(`${donde}: ${que} (${coleccion}/${id}) se borró desde la app; figura en el registro de actividad.`);
      case 'ninguna': return this.error(`${donde}: ${que} (${coleccion}/${id}) no existe.`);
    }
  }
}
