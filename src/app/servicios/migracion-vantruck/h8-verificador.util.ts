/* Herramientas de la migración a Vantruck — H8, el verificador del modelo nuevo: puro.
 *
 * Revisa la base entera contra las reglas del modelo, sin comparar con lo que armó ninguna herramienta.
 * Con un control en 'error' no hay switch. Un 'aviso' hay que mirarlo y no lo detiene.
 *
 * Fuera de H8, porque desde el destino no se pueden revisar: V2 (la contratación original), V9 (el Excel),
 * V11, V12 y V13 (manuales). H6b y H7 suman sus controles cuando existan: los de H6b, en
 * `h8-liquidaciones.util`; los de la apertura de saldos, en `h8-finanzas.util`. */

import { CONTROLES_COMISIONES, CONTROLES_REPORTES } from './h8-reportes.util';
import { ConteoH8, conteosDe, COLECCIONES_CONTADAS } from './h8-conteos.util';
import { BaseLeida, Control, Lectura, PUEDEN_ESTAR_VACIAS, ResultadoControl, Revision } from './h8-control.util';
import { CONTROLES_COMPLETITUD, CONTROLES_CORRIDAS } from './h8-corridas.util';
import { CONTROLES_FINANZAS } from './h8-finanzas.util';
import { CONTROLES_INFORMES_OP } from './h8-informes-op.util';
import { CONTROLES_LIQUIDACIONES } from './h8-liquidaciones.util';
import { CONTROLES_NUMERADORES } from './h8-numeradores.util';
import { CONTROLES_OPERACIONES } from './h8-operaciones.util';
import { CONTROLES_REFERENCIAS } from './h8-referencias.util';
import { CONTROLES_TARIFAS } from './h8-tarifas.util';

export type { ConteoH8 } from './h8-conteos.util';
export type { EstadoControl, HerramientaRegistrada, ResultadoControl } from './h8-control.util';

export const CONTROLES: readonly Control[] = [
  ...CONTROLES_CORRIDAS,
  ...CONTROLES_COMPLETITUD,
  ...CONTROLES_REFERENCIAS,
  ...CONTROLES_OPERACIONES,
  ...CONTROLES_INFORMES_OP,
  ...CONTROLES_LIQUIDACIONES,
  ...CONTROLES_NUMERADORES,
  ...CONTROLES_TARIFAS,
  ...CONTROLES_REPORTES,
  ...CONTROLES_COMISIONES,
  ...CONTROLES_FINANZAS,
];

/** Todo lo que hay que leer, una vez cada una. */
export const COLECCIONES_H8: readonly string[] = [...new Set([...CONTROLES.flatMap(c => c.colecciones), ...COLECCIONES_CONTADAS])].sort();

export interface InformeVerificacion {
  proyecto: string;
  /** ISO UTC. */
  instante: string;
  duracionMs: number;
  conError: number;
  conAviso: number;
  controles: ResultadoControl[];
  conteos: ConteoH8[];
}

const mensajeDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Por qué no se puede correr un control: algo no se leyó, o está vacío y no tendría que estarlo. */
function impedimentos(control: Control, lecturas: ReadonlyMap<string, Lectura>): string[] {
  return control.colecciones.flatMap(c => {
    const lectura = lecturas.get(c);
    if (!lectura) return [`No se revisó: ${c} no se leyó.`];
    if ('error' in lectura) return [`No se revisó: no se pudo leer ${c} (${lectura.error}).`];
    return lectura.length === 0 && !(c in PUEDEN_ESTAR_VACIAS) ? [`No se revisó: ${c} está vacía.`] : [];
  });
}

function correr(control: Control, lecturas: ReadonlyMap<string, Lectura>, base: BaseLeida): ResultadoControl {
  const rev = new Revision();
  for (const i of impedimentos(control, lecturas)) rev.error(i);
  if (rev.errores.length === 0) {
    try {
      control.revisar(base, rev);
      if (rev.revisados === 0 && rev.errores.length === 0 && control.sinElementos === undefined) rev.error('No se revisó: no encontró ningún elemento.');
    } catch (e: unknown) {
      rev.error(`El control falló y no terminó de revisar: ${mensajeDe(e)}`);
    }
  }
  const { id, grupo, titulo, verificaciones } = control;
  return {
    id, grupo, titulo, verificaciones: [...verificaciones],
    estado: rev.errores.length > 0 ? 'error' : rev.avisos.length > 0 ? 'aviso' : 'ok',
    revisados: rev.revisados,
    problemas: [...rev.errores, ...rev.avisos.map(a => `(aviso) ${a}`)],
  };
}

/** Corre todos, también si uno falla. `antesDeCada` se espera antes de cada control: ahí se cede el hilo. */
export async function correrControles(
  controles: readonly Control[], lecturas: ReadonlyMap<string, Lectura>, base: BaseLeida,
  antesDeCada: (control: Control, orden: number) => Promise<void> = async () => {},
): Promise<{ controles: ResultadoControl[]; conteos: ConteoH8[] }> {
  const resultados: ResultadoControl[] = [];
  for (const [i, control] of controles.entries()) {
    await antesDeCada(control, i + 1);
    resultados.push(correr(control, lecturas, base));
  }
  return { controles: resultados, conteos: conteosDe(lecturas) };
}
