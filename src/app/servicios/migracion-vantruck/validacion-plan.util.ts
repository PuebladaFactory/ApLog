/* Herramientas de la migración a Vantruck (H0). Validación del plan de escrituras: puro.
 *
 * Se recorre el plan ENTERO antes de escribir el primer documento. Con un solo problema no
 * se escribe nada: el ejecutor no arranca. Cada problema dice colección, id y la ruta del
 * campo, para poder ir a buscarlo.
 *
 * Qué atrapa:
 * - `undefined`, `NaN` o `±Infinity` a cualquier profundidad, también dentro de arreglos.
 *   Firestore guarda NaN sin avisar, y los servicios viejos de migración lo producen con
 *   patrones como `Number(x) ?? 0` (el `??` no ataja NaN);
 * - un id vacío, "undefined", "null", con "/" o que Firestore no admite ("." o "..");
 * - dos escrituras sobre el mismo documento: el orden dentro de un lote decidiría cuál gana.
 *
 * Sólo recorre objetos planos y arreglos. Un valor de otra clase (Timestamp, FieldValue,
 * Date) se deja como está: su contenido no es dato del documento. */

import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';

export interface ProblemaPlan {
  coleccion: string;
  id: string;
  /** Ruta del campo con el problema ('' cuando el problema es del documento). */
  ruta: string;
  motivo: string;
}

const IDS_PROHIBIDOS = ['', 'undefined', 'null', '.', '..'];

export function motivoIdInvalido(id: unknown): string | null {
  if (typeof id !== 'string') return `id que no es texto (${id === null ? 'null' : typeof id})`;
  if (IDS_PROHIBIDOS.includes(id.trim())) return `id inválido ("${id}")`;
  if (id.includes('/')) return `id con "/" ("${id}")`;
  if (/^__.*__$/.test(id)) return `id reservado por Firestore ("${id}")`;
  return null;
}

function esObjetoPlano(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function recorrer(valor: unknown, ruta: string, alEncontrar: (ruta: string, motivo: string) => void): void {
  if (valor === undefined) {
    alEncontrar(ruta, 'undefined');
    return;
  }
  if (typeof valor === 'number') {
    if (Number.isNaN(valor)) alEncontrar(ruta, 'NaN');
    else if (!Number.isFinite(valor)) alEncontrar(ruta, String(valor));
    return;
  }
  if (Array.isArray(valor)) {
    valor.forEach((v, i) => recorrer(v, `${ruta}[${i}]`, alEncontrar));
    return;
  }
  if (esObjetoPlano(valor)) {
    for (const k of Object.keys(valor)) {
      recorrer(valor[k], ruta ? `${ruta}.${k}` : k, alEncontrar);
    }
  }
}

export function problemasDelPlan(escrituras: readonly EscrituraBatch[]): ProblemaPlan[] {
  const problemas: ProblemaPlan[] = [];
  const vistos = new Map<string, number>();

  escrituras.forEach((e, i) => {
    const coleccion = typeof e.coleccion === 'string' ? e.coleccion : String(e.coleccion);
    const id = typeof e.id === 'string' ? e.id : String(e.id);
    const anotar = (ruta: string, motivo: string) => problemas.push({ coleccion, id, ruta, motivo });

    const motivoColeccion = motivoIdInvalido(e.coleccion);
    if (motivoColeccion) anotar('', `colección: ${motivoColeccion}`);
    const motivoId = motivoIdInvalido(e.id);
    if (motivoId) anotar('', motivoId);

    const clave = `${coleccion}/${id}`;
    const anterior = vistos.get(clave);
    if (anterior !== undefined) {
      anotar('', `segunda escritura sobre el mismo documento (escrituras ${anterior + 1} y ${i + 1} del plan)`);
    } else {
      vistos.set(clave, i);
    }

    if (e.modo === 'eliminar') return;
    if (!esObjetoPlano(e.data)) {
      anotar('', `modo "${e.modo}" sin un objeto de datos`);
      return;
    }
    recorrer(e.data, '', anotar);
  });

  return problemas;
}
