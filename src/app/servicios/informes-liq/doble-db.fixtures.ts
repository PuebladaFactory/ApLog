/* Doble en memoria de DbFirestoreService para los specs que corren gestos reales. Lo valida
 * informe-liq.service.editar-informe-op.spec.ts (B3a). Regla: un `increment` se afirma sobre lo
 * commiteado (`isEqual`), nunca sobre la base. */

import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';

/** Un FieldValue del SDK (increment, arrayUnion…). Hay que detectarlo ANTES de
 *  clonar: structuredClone lo convierte en un objeto plano sin `isEqual` (B3a,
 *  medido). Los datos leídos de Firestore nunca traen funciones. */
export function esFieldValue(v: unknown): boolean {
  return !!v && typeof v === 'object' && typeof (v as { isEqual?: unknown }).isEqual === 'function';
}

function esObjetoPlano(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v) && !esFieldValue(v);
}

/** Base en memoria por 'coleccion/id'. */
export type Base = Record<string, Record<string, any>>;

export interface DobleDb {
  base: Base;
  /** Lo commiteado por cada transacción que terminó, en orden. */
  commits: EscrituraBatch[][];
  /** 'coleccion/id:campo' de cada FieldValue que el doble NO aplicó (no puede
   *  sumarlo sin leer la propiedad minificada del SDK). La base conserva el
   *  valor anterior en ese campo: se afirma sobre `commits`, no sobre la base. */
  fieldValuesNoAplicados: string[];
  /** Lectura fuera de la transacción: cuenta y devuelve lo guardado. */
  getById: jasmine.Spy;
  servicio: Pick<DbFirestoreService, 'getById' | 'generarId' | 'leerEnTransaccion' | 'commitEnTransaccion'>;
}

export function crearDobleDb(): DobleDb {
  let n = 0;
  const base: Base = {};
  const commits: EscrituraBatch[][] = [];
  const fieldValuesNoAplicados: string[] = [];

  const tieneFieldValue = (v: unknown): boolean =>
    esFieldValue(v) || (!!v && typeof v === 'object' && Object.values(v as object).some(tieneFieldValue));
  const clonarDato = (v: unknown, donde: string): unknown => {
    if (tieneFieldValue(v)) throw new Error(`Doble: FieldValue fuera de 'actualizar'/'fusionar' (${donde}).`);
    return structuredClone(v);
  };

  /** 'actualizar': claves con punto, cada una sobre su camino; no toca hermanos. */
  const actualizar = (destino: Base, clave: string, data: Record<string, unknown>): void => {
    if (!destino[clave]) throw new Error(`Doble: 'actualizar' sobre ${clave}, que no existe (update de Firestore falla).`);
    const doc = destino[clave];
    for (const [k, v] of Object.entries(data)) {
      if (esFieldValue(v)) { fieldValuesNoAplicados.push(`${clave}:${k}`); continue; }
      const partes = k.split('.');
      let nodo = doc;
      partes.slice(0, -1).forEach(p => {
        if (!esObjetoPlano(nodo[p])) nodo[p] = {};
        nodo = nodo[p];
      });
      nodo[partes[partes.length - 1]] = structuredClone(v);
    }
  };

  /** 'fusionar' (set con merge): objetos anidados, merge en profundidad; una
   *  clave con punto se guarda literal, como en Firestore. */
  const fusionarEn = (destino: Record<string, any>, data: Record<string, unknown>, ruta: string): void => {
    for (const [k, v] of Object.entries(data)) {
      if (esFieldValue(v)) { fieldValuesNoAplicados.push(`${ruta}:${k}`); continue; }
      if (esObjetoPlano(v)) {
        if (!esObjetoPlano(destino[k])) destino[k] = {};
        fusionarEn(destino[k], v, `${ruta}.${k}`);
      } else {
        destino[k] = structuredClone(v);
      }
    }
  };

  const aplicar = (destino: Base, e: EscrituraBatch): void => {
    const clave = `${e.coleccion}/${e.id}`;
    switch (e.modo) {
      case 'crear':
      case 'reemplazar':
        destino[clave] = clonarDato(e.data, clave) as Record<string, any>;
        return;
      case 'eliminar':
        delete destino[clave];
        return;
      case 'actualizar':
        actualizar(destino, clave, e.data);
        return;
      case 'fusionar':
        destino[clave] ??= {};
        fusionarEn(destino[clave], e.data, clave);
        return;
    }
  };

  const getById = jasmine.createSpy('getById (lectura FUERA de la transacción)').and.callFake(
    async (col: string, id: string) => (base[`${col}/${id}`] ? structuredClone(base[`${col}/${id}`]) : null),
  );

  const servicio = {
    getById,
    generarId: () => `gen${++n}`,
    leerEnTransaccion: async (_tx: unknown, col: string, id: string) =>
      (base[`${col}/${id}`] ? structuredClone(base[`${col}/${id}`]) : null),
    /** Corre `armar` una vez y aplica sus escrituras todo o nada: se aplican
     *  sobre una copia de la base y se reemplaza al final, así que una que
     *  falle (un 'actualizar' sobre un documento inexistente) no deja nada. */
    commitEnTransaccion: async (armar: (tx: unknown) => Promise<{ escrituras: EscrituraBatch[]; resultado: unknown }>) => {
      const { escrituras, resultado } = await armar({});
      if (escrituras.length > 500) throw new Error(`Doble: ${escrituras.length} escrituras superan el límite de 500.`);
      const copia: Base = structuredClone(base);
      const antes = fieldValuesNoAplicados.length;
      try {
        escrituras.forEach(e => aplicar(copia, e));
      } catch (err) {
        fieldValuesNoAplicados.length = antes;
        throw err;
      }
      Object.keys(base).forEach(k => delete base[k]);
      Object.assign(base, copia);
      commits.push(escrituras);
      return resultado;
    },
  } as unknown as DobleDb['servicio'];

  return { base, commits, fieldValuesNoAplicados, getById, servicio };
}
