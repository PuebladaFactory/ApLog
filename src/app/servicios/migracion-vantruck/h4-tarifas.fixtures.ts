/* Base sintética de los specs de H4: tarifas del modelo viejo. Ningún dato real. */

import { EntradaMapeo, TipoMapeo } from './mapeo-ids.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { Base, Doc } from './h9-h2-legajos.fixtures';

export const HOY = '2026-12-25';

/** Un idTarifa viejo: el instante de esa hora de Argentina. */
export const idDe = (fecha: string, hora = '12:00:00'): number => Date.parse(`${fecha}T${hora}-03:00`);

export const km = (primerSector: number, sectoresSiguientes: number): Doc => ({ primerSector, sectoresSiguientes });

/** [orden, nombre, valor, adicional del primer tramo, de los siguientes]. */
export type Carga = [number, string, number | null, number?, number?];

/** Una versión General o Especial vieja. */
export function version(idTarifa: number, cargas: Carga[], extra: Doc = {}, acompaniante = 100, distancia = km(50, 10)): Doc {
  return {
    idTarifa, fecha: 'no se usa', tipo: {}, idCliente: 0, idChofer: 0, idProveedor: 0,
    adicionales: { acompaniante, KmDistancia: distancia },
    cargasGenerales: cargas.map(([orden, nombre, valor, p = 0, s = 0]) => ({ orden, nombre, valor, adicionalKm: km(p, s) })),
    ...extra,
  };
}

/** Una versión Personalizada vieja de una sección "Reparto" con dos categorías. */
export function personalizada(idTarifa: number, aCobrar: number | null, aPagar: number, extra: Doc = {}): Doc {
  return {
    idTarifa, idCliente: 1001, tipo: { personalizada: true }, resumen: 'x',
    secciones: [{
      orden: 1, descripcion: 'Reparto', categorias: [
        { orden: 1, nombre: 'Corta', aCobrar, aPagar, nuevoACobrar: 0, nuevoAPagar: 0, adicionalKmACobrar: km(30, 3), adicionalKmAPagar: km(20, 2) },
        { orden: 2, nombre: 'Larga', aCobrar: 900, aPagar: 700, adicionalKmACobrar: km(60, 6), adicionalKmAPagar: km(40, 4) },
      ],
    }],
    ...extra,
  };
}

export const CLIENTE_V1 = idDe('2025-01-10');
export const CLIENTE_V2 = idDe('2025-03-10');
export const CHOFER_V1 = idDe('2025-01-10', '12:05:00');
export const CHOFER_V2 = idDe('2025-03-10', '18:00:00');
export const CHOFER_V3 = idDe('2025-06-01');
export const PROVEEDOR_V1 = idDe('2025-02-01');
export const ESP_CLIENTE = idDe('2025-04-01');
export const ESP_CHOFER = idDe('2025-04-05');
export const PERS_V1 = idDe('2025-02-10');
export const PERS_V2 = idDe('2025-05-10');

const habilitada = (nivel: string): Doc => ({ tarifasHabilitadas: [{ nivel }] });

/** General: cliente cambia el 10/03, chofer el 10/03 y el 01/06, proveedor empieza el 01/02.
 *  c1 con Personalizada, c2 con Especial, c3 general; ch1 directo, ch2 de proveedor. */
export function base(): Base {
  return {
    historialTarifasGralCliente: { a: version(CLIENTE_V1, [[1, 'viejo', 1000, 100, 10], [2, 'viejo', 2000, 200, 20]], {}, 100) },
    tarifasGralCliente: { b: version(CLIENTE_V2, [[1, 'Utilitario', 1100, 110, 11], [2, 'Chasis', 2200, 220, 22]], {}, 110) },
    historialTarifasGralChofer: {
      a: version(CHOFER_V1, [[1, 'viejo', 800, 80, 8], [2, 'viejo', 1600, 160, 16]], {}, 80),
      b: version(CHOFER_V2, [[1, 'viejo', 850, 85, 8], [2, 'viejo', 1700, 170, 17]], {}, 85),
    },
    tarifasGralChofer: { c: version(CHOFER_V3, [[1, 'Utilitario', 900, 90, 9], [2, 'Chasis', 1800, 180, 18]], {}, 90) },
    tarifasGralProveedor: { a: version(PROVEEDOR_V1, [[1, 'x', 950, 95, 9], [2, 'x', 1900, 190, 19]], {}, 90) },
    tarifasEspCliente: { a: version(ESP_CLIENTE, [[1, 'x', 1050, 55, 5]], { idCliente: 1002 }, 70, km(100, 25)) },
    historialTarifasPersCliente: { a: personalizada(PERS_V1, 500, 400) },
    tarifasPersCliente: {
      b: personalizada(PERS_V2, 600, 450, { adKmboolean: true, adicionales: { acompaniante: 0, KmDistancia: km(80, 20) } }),
    },
    clientes: {
      c1: { razonSocial: 'Cliente Uno', ...habilitada('personalizada') },
      c2: { razonSocial: 'Cliente Dos', ...habilitada('especial') },
      c3: { razonSocial: 'Cliente Tres', ...habilitada('general') },
    },
    choferes: {
      ch1: { datosPersonales: { apellido: 'Uno', nombre: 'Chofer' }, ...habilitada('general') },
      ch2: { datosPersonales: { apellido: 'Dos', nombre: 'Chofer' }, tarifasHabilitadas: null },
    },
    proveedores: { p1: { razonSocial: 'Proveedor Uno', ...habilitada('general') } },
    operaciones: {},
  };
}

export async function cargarMapeo(): Promise<MapeoIds> {
  const entradas: Record<TipoMapeo, EntradaMapeo[]> = {
    cliente: [{ legado: '1001', id: 'c1' }, { legado: '1002', id: 'c2' }, { legado: '1003', id: 'c3' }],
    chofer: [{ legado: '2001', id: 'ch1' }, { legado: '2002', id: 'ch2' }],
    proveedor: [{ legado: '3001', id: 'p1' }],
    operacion: [{ legado: '9001', id: 'o1' }, { legado: '9002', id: 'o2', descartada: 'posteriorALaReferencia' }],
  };
  return new MapeoIds({
    idCorrida: 'c', fechaReferencia: HOY, instante: '', trozos: 1, conteos: {},
    entradasPorTipo: { cliente: 3, chofer: 2, proveedor: 1, operacion: 2 },
  }, entradas);
}
