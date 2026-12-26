/* Herramientas de la migración a Vantruck — H6, el control de plata: puro.
 *
 * Se corre dos veces: al preparar, contra lo armado, y al verificar, contra lo releído. Las sumas
 * van en centavos enteros. */

import { Agrupador } from './h5-operaciones.util';
import { Lado, LADOS, TOLERANCIA } from './h5-valores.util';
import { idInformeLiq } from './ids-derivados.util';
import { DocLegado } from './mapeo-ids.util';
import { esMapa, Mapa } from './valores-legados.util';

type Doc = Readonly<{ id: string; data: object }>;

const campo = (data: object, ...ruta: string[]): unknown => ruta.reduce<unknown>((v, k) => (esMapa(v) ? v[k] : undefined), data as Mapa);
const importe = (v: unknown): number => (typeof v === 'number' ? v : NaN);
const centavos = (v: unknown): number => Math.round(importe(v) * 100);
const legible = (enCentavos: number): string => (enCentavos / 100).toFixed(2);

function sumarEn(sumas: Map<string, number>, clave: string, cuanto: number): void {
  sumas.set(clave, (sumas.get(clave) ?? 0) + cuanto);
}

/** El `total` de cada liquidación contra el de su documento viejo, uno por uno y por tipo. */
export function problemasDeTotales(resumenLiq: readonly DocLegado[], proforma: readonly DocLegado[], informesLiq: readonly Doc[]): string[] {
  const distintos = new Agrupador('liquidación(es)');
  const antes = new Map<string, number>();
  const despues = new Map<string, number>();
  const nuevos = new Map(informesLiq.map(d => [d.id, d.data]));
  for (const [coleccion, docs] of [['resumenLiq', resumenLiq], ['proforma', proforma]] as const) {
    for (const { id, data } of docs) {
      const total = campo(data, 'valores', 'total');
      sumarEn(antes, `${coleccion} de ${String(data['tipo'])}`, centavos(total));
      const nuevo = nuevos.get(idInformeLiq(id));
      if (!nuevo || campo(nuevo, 'valores', 'total') !== total) distintos.agregar(`Su total no es el de ${coleccion}`, id);
    }
  }
  for (const { data } of informesLiq) {
    const coleccion = campo(data, 'estado') === 'borrador' ? 'proforma' : 'resumenLiq';
    sumarEn(despues, `${coleccion} de ${String(campo(data, 'tipo'))}`, centavos(campo(data, 'valores', 'total')));
  }
  const problemas = distintos.lineas();
  for (const clave of new Set([...antes.keys(), ...despues.keys()])) {
    const [a, d] = [antes.get(clave) ?? 0, despues.get(clave) ?? 0];
    if (a !== d) problemas.push(`Suma de total, ${clave}: era ${legible(a)} y queda ${legible(d)}.`);
  }
  return problemas;
}

/** Por qué una liquidación no cierra. Vacío: cierra. */
export function fallasDeCierre(data: object): string[] {
  const valor = (k: string) => importe(campo(data, 'valores', k));
  const descuentos = campo(data, 'descuentos');
  const renglones = Array.isArray(descuentos) ? (descuentos as unknown[]).reduce<number>((acc, d) => acc + importe(esMapa(d) ? d['valor'] : undefined), 0) : NaN;
  const subtotales = valor('totalTarifaBase') + valor('totalAcompaniante') + valor('totalKmMonto') + valor('totalAdExtra');
  const fallas: string[] = [];
  if (!(Math.abs(subtotales + renglones - valor('total')) <= TOLERANCIA)) fallas.push('Sus subtotales y sus renglones no dan su total');
  if (!(Math.abs(renglones - valor('descuentoTotal')) <= TOLERANCIA)) fallas.push('Su descuentoTotal no es la suma de sus renglones');
  return fallas;
}

/** Cada liquidación vigente cierra: sus subtotales más sus renglones dan su total, y su descuentoTotal es la
 *  suma de los renglones (RD7, RD32). Las revertidas conservan los valores de su documento viejo. */
export function problemasDeCierre(informesLiq: readonly Doc[]): string[] {
  const noCierran = new Agrupador('liquidación(es)');
  for (const { id, data } of informesLiq) {
    if (campo(data, 'estado') === 'revertido') continue;
    for (const falla of fallasDeCierre(data)) noCierran.agregar(falla, id);
  }
  return noCierran.lineas();
}

/** Los totales de los InformeOp contra lo cobrado y lo pagado de las operaciones no abiertas, y contra
 *  los montos de sus contrapartes. */
export function problemasDeInformesOp(operaciones: readonly Doc[], informesOp: readonly Doc[]): string[] {
  const distintos = new Agrupador();
  const sumas = new Map<string, number>();
  const totales = new Map<string, unknown>();
  for (const { id, data } of operaciones) {
    if (campo(data, 'estado', 'ciclo') === 'abierta') continue;
    for (const lado of LADOS) {
      const total = campo(data, 'valoresNuevos', lado, lado === 'cliente' ? 'aCobrar' : 'aPagar');
      totales.set(`${lado}/${id}`, total);
      sumarEn(sumas, `operaciones/${lado}`, centavos(total));
    }
  }
  /** Los que cierran con un centavo de diferencia: es lo que la suma puede correrse. */
  const margen: Record<Lado, number> = { cliente: 0, chofer: 0 };
  for (const { data } of informesOp) {
    const lado: Lado = campo(data, 'tipo') === 'cliente' ? 'cliente' : 'chofer';
    const total = campo(data, 'valores', 'total');
    const idOperacion = String(campo(data, 'idOperacion'));
    const deLaOperacion = totales.get(`${lado}/${idOperacion}`);
    if (!(Math.abs(importe(total) - importe(deLaOperacion)) <= TOLERANCIA)) {
      distintos.agregar(`El total de su InformeOp del lado ${lado} no es su ${lado === 'cliente' ? 'aCobrar' : 'aPagar'}`, idOperacion);
    } else if (centavos(total) !== centavos(deLaOperacion)) margen[lado]++;
    sumarEn(sumas, `informes/${lado}`, centavos(total));
    sumarEn(sumas, `contraparte/${lado === 'cliente' ? 'chofer' : 'cliente'}`, centavos(campo(data, 'contraParte', 'monto')));
  }
  const problemas = distintos.lineas();
  for (const lado of LADOS) {
    const [ops, informes, contraparte] = ['operaciones', 'informes', 'contraparte'].map(k => sumas.get(`${k}/${lado}`) ?? 0);
    if (!(Math.abs(informes - ops) <= margen[lado])) {
      problemas.push(`Suma del lado ${lado}: los InformeOp dan ${legible(informes)} y las operaciones ${legible(ops)}.`);
    }
    if (informes !== contraparte) {
      problemas.push(`Suma del lado ${lado}: los InformeOp dan ${legible(informes)} y los montos de sus contrapartes ${legible(contraparte)}.`);
    }
  }
  return problemas;
}
