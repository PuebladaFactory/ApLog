/* Herramientas de la migración a Vantruck — H5, los importes que no son los de su tarifa (RD30): puro.
 *
 * Al recalcular, `ValoresTarifaService` toma la tarifa base de `tarifaBaseManual*` si está, en una
 * eventual de `datosTarifaEventual`, y si no, del precio de la referencia. Donde la base migrada no es
 * ese precio, H5 la deja en el lugar que el motor mira. Acá está qué mira el motor: lo usan el armado y
 * la verificación.
 *
 * Protege la base. Los km y el acompañante se vuelven a calcular siempre. */

import { Operacion } from 'src/app/interfaces/operacion';
import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { Lado, TOLERANCIA } from './h5-valores.util';
import { DocLegado } from './mapeo-ids.util';
import { esMapa, Mapa } from './valores-legados.util';

type DatosOperacion = Omit<Operacion, 'idOperacion'>;

const mapas = (v: unknown): Mapa[] => (Array.isArray(v) ? v.filter(esMapa) : []);

/** Por qué la base no es el precio: es el de otra versión del linaje, el de la columna que
 *  correspondía cuando se hizo, o ninguno de ésos. */
export const ORIGENES = ['posterior', 'anterior', 'contratacion', 'ninguna'] as const;
export type OrigenBase = typeof ORIGENES[number];

export class PreciosTarifa {
  private readonly tarifas: Map<string, Mapa>;
  /** idTarifa → las que la tienen de `versionAnteriorId`. */
  private readonly sucesoras = new Map<string, string[]>();

  /** `tarifas`: los documentos de `tarifas` y de `tarifasEspeciales`. */
  constructor(tarifas: readonly DocLegado[]) {
    this.tarifas = new Map(tarifas.map(d => [d.id, d.data]));
    for (const { id, data } of tarifas) {
      const anterior = data['versionAnteriorId'];
      if (typeof anterior === 'string') this.sucesoras.set(anterior, [...(this.sucesoras.get(anterior) ?? []), id]);
    }
  }

  /** El precio de la categoría de `ref` en la columna del lado, como lo elige
   *  `ValoresTarifaService.calcularLado`. H4 carga todas las tarifas por categoría, ninguna por km. */
  precio(ref: RefTarifaAplicada, lado: Lado, deProveedor: boolean, idTarifa = ref.idTarifa): number | null {
    const seccion = mapas(this.tarifas.get(idTarifa)?.['secciones']).find(s => s['orden'] === ref.seccion);
    const categoria = mapas(seccion?.['categorias']).find(c => c['orden'] === ref.categoria);
    const valor = ref.nivel === 'especial' ? categoria?.['valor']
      : lado === 'cliente' ? categoria?.['aCobrar']
      : (deProveedor ? categoria?.['aPagarProveedor'] : undefined) ?? categoria?.['aPagar'];
    return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
  }

  /** De dónde sale una base que no es el precio que tomaría el motor. */
  origen(ref: RefTarifaAplicada, lado: Lado, deProveedor: boolean, base: number): OrigenBase {
    const coincide = (id: string) => {
      const precio = this.precio(ref, lado, deProveedor, id);
      return precio !== null && !difieren(precio, base);
    };
    if (coincide(ref.idTarifa)) return 'contratacion';
    if (this.recorrer(ref.idTarifa, id => this.sucesoras.get(id) ?? []).some(coincide)) return 'posterior';
    const anteriores = (id: string) => [this.tarifas.get(id)?.['versionAnteriorId']].filter((x): x is string => typeof x === 'string');
    return this.recorrer(ref.idTarifa, anteriores).some(coincide) ? 'anterior' : 'ninguna';
  }

  private recorrer(desde: string, siguientes: (id: string) => string[]): string[] {
    const vistos = new Set([desde]);
    for (const id of vistos) for (const s of siguientes(id)) vistos.add(s);
    vistos.delete(desde);
    return [...vistos];
  }
}

export const difieren = (a: number, b: number): boolean => Math.abs(a - b) > TOLERANCIA;

/** Qué choferes son HOY de un proveedor. El motor mira al chofer vivo y no el snapshot de la
 *  operación, que sólo usa si el chofer no está. */
export class ContratacionActual {
  private readonly tipos: Map<string, unknown>;

  constructor(choferes: readonly DocLegado[]) {
    this.tipos = new Map(choferes.map(d => [d.id, esMapa(d.data['contratacion']) ? d.data['contratacion']['tipo'] : undefined]));
  }

  esDeProveedor(op: Pick<DatosOperacion, 'chofer' | 'proveedor'>): boolean {
    const tipo = this.tipos.get(op.chofer.id);
    return tipo === undefined ? op.proveedor !== null : tipo === 'proveedor';
  }
}

export const multiplicadorDe = (op: DatosOperacion, lado: Lado): number => (lado === 'cliente' ? op.multiplicadorCliente : op.multiplicadorChofer);
const baseManualDe = (op: DatosOperacion, lado: Lado) => (lado === 'cliente' ? op.tarifaBaseManualCliente : op.tarifaBaseManualChofer);

/** La tarifa base que tomaría el motor si recalculara ese lado. null: no tiene de dónde. */
export function baseDelMotor(op: DatosOperacion, lado: Lado, precios: PreciosTarifa, contratacion: ContratacionActual): number | null {
  if (op.datosTarifaEventual) return op.datosTarifaEventual[lado].valor;
  const manual = baseManualDe(op, lado);
  if (manual !== undefined && manual !== null) return manual;
  const ref = lado === 'cliente' ? op.tarifaAplicadaCliente : op.tarifaAplicadaChofer;
  return ref && precios.precio(ref, lado, contratacion.esDeProveedor(op));
}

/** Si tiene una tarifa base manual cargada, también en una eventual. */
export function tieneBaseManual(op: DatosOperacion, lado: Lado): boolean {
  const manual = baseManualDe(op, lado);
  return manual !== undefined && manual !== null;
}

/** Si un recálculo dejaría la tarifa base de ese lado como está. Sin valores o en multiplicador 0 no hay nada que proteger. */
export function estaProtegida(op: DatosOperacion, lado: Lado, precios: PreciosTarifa, contratacion: ContratacionActual): boolean {
  if (multiplicadorDe(op, lado) === 0 || !op.valoresNuevos?.[lado]) return true;
  const base = baseDelMotor(op, lado, precios, contratacion);
  return base !== null && !difieren(base, op.valoresNuevos[lado].tarifaBase);
}

/** Lo que haría que un recálculo cambie la tarifa base de un lado. */
export function problemasDeProteccion(op: DatosOperacion, precios: PreciosTarifa, contratacion: ContratacionActual): string[] {
  const problemas: string[] = [];
  for (const lado of ['cliente', 'chofer'] as const) {
    if (op.datosTarifaEventual && tieneBaseManual(op, lado)) {
      problemas.push(`lado ${lado}: es eventual y tiene tarifa base manual, que el motor no mira`);
    }
    if (!estaProtegida(op, lado, precios, contratacion)) {
      problemas.push(`lado ${lado}: su tarifa base no está protegida, un recálculo la cambiaría`);
    }
  }
  return problemas;
}
