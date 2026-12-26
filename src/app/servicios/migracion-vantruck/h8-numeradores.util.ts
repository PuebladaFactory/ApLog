/* H8 — G, los numeradores: puro.
 *
 * Las series son las de `NumeradorService`. Un numerador atrasado repite números en la próxima alta. */

import { PREFIJO_MOVIMIENTO_FIN } from 'src/app/interfaces/movimiento-fin';
import { ID_NUMERADOR } from './h5-operaciones.util';
import { PREFIJO_SERIE } from './h6-liquidaciones.util';
import { Control } from './h8-control.util';
import { ID_NUMERADOR_VENTA } from './h10-comisiones.util';
import { valorLegible } from './valores-legados.util';

interface OrigenDeNumeros {
  coleccion: string;
  campo: string;
  /** La serie que le corresponde a un documento de esa colección. */
  serie: (data: Readonly<Record<string, unknown>>) => string;
}

const ORIGENES: readonly OrigenDeNumeros[] = [
  { coleccion: 'operaciones', campo: 'numeroOperacion', serie: () => ID_NUMERADOR },
  { coleccion: 'informesLiq', campo: 'numeroInterno', serie: d => PREFIJO_SERIE[d['tipo'] as keyof typeof PREFIJO_SERIE] },
  { coleccion: 'liquidacionesVenta', campo: 'numero', serie: () => ID_NUMERADOR_VENTA },
  { coleccion: 'movimientosFin', campo: 'numero', serie: d => PREFIJO_MOVIMIENTO_FIN[d['tipo'] as keyof typeof PREFIJO_MOVIMIENTO_FIN] },
];

/** El número de su serie, o null. Las operaciones lo guardan suelto; las demás, como 'LQCL-0001'. */
function numeroDe(serie: string, valor: unknown): number | null {
  if (serie === ID_NUMERADOR) return Number.isInteger(valor) ? valor as number : null;
  const partes = typeof valor === 'string' ? /^([A-Z]+)-(\d+)$/.exec(valor) : null;
  return partes && partes[1] === serie ? Number(partes[2]) : null;
}

export const CONTROLES_NUMERADORES: readonly Control[] = [{
  id: 'numeradores.maximos', grupo: 'Numeradores', titulo: 'Cada numerador está en el máximo usado de su serie, o más adelante', verificaciones: ['V1'],
  colecciones: ['numeradores', 'objetosEliminados', ...ORIGENES.map(o => o.coleccion)],
  revisar(base, rev) {
    const maximos = new Map<string, { numero: number; donde: string }>();
    for (const { coleccion, campo, serie } of ORIGENES) {
      const anotar = (donde: string, data: Readonly<Record<string, unknown>>) => {
        const valor = data[campo];
        if (valor === null || valor === undefined) return; // un borrador, o lo informa el control de esa colección
        const suya = serie(data);
        const numero = numeroDe(suya, valor);
        if (numero === null) rev.aviso(`${donde}: su ${campo} (${valorLegible(valor)}) no tiene la forma de la serie ${suya}, y no se cuenta.`);
        else if (numero > (maximos.get(suya)?.numero ?? 0)) maximos.set(suya, { numero, donde });
      };
      rev.porCada<Readonly<Record<string, unknown>>>(coleccion, base.docs(coleccion), (id, data) => anotar(`${coleccion}/${id}`, data));
      // Lo dado de baja se puede restaurar, con su número.
      for (const d of base.docs('objetosEliminados')) if (d.id.startsWith(`${coleccion}__`)) anotar(`objetosEliminados/${d.id}`, d.data);
    }
    const numeradores = base.porId('numeradores');
    for (const [serie, { numero, donde }] of maximos) {
      const ultimo = numeradores.get(serie)?.['ultimoNumero'];
      if (typeof ultimo !== 'number') rev.error(`numeradores/${serie}: no existe o no tiene ultimoNumero, y la serie llega al ${numero} (${donde}).`);
      else if (!(ultimo >= numero)) rev.error(`numeradores/${serie}: ultimoNumero es ${ultimo} y la serie llega al ${numero} (${donde}).`);
    }
  },
}];
