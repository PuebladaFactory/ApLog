/* Herramientas de la migración a Vantruck — H5, la `RefTarifaAplicada` de cada lado: puro.
 *
 * Qué versión le toca lo dice `resolverReferencia` (RD24, RD26). Acá se completa la referencia con
 * los nombres del documento migrado. */

import { RefTarifaAplicada } from 'src/app/interfaces/ref-tarifa-aplicada';
import { DocLegado } from './mapeo-ids.util';
import { MapeoTarifas, PedidoReferencia, ReferenciaResuelta, resolverReferencia } from './mapeo-tarifas.util';
import { esMapa, Mapa } from './valores-legados.util';

export type MotivoRef = Extract<ReferenciaResuelta, { estado: 'resuelta' }>['motivo'];

export type ReferenciaArmada =
  /** `porSeccion`: la Personalizada elegida no tenía la sección y categoría, y la registrada sí. */
  | { ref: RefTarifaAplicada; motivo: MotivoRef; porSeccion: boolean }
  | { problema: string };

const mapas = (v: unknown): Mapa[] => (Array.isArray(v) ? v.filter(esMapa) : []);

export class ArmadorReferencias {
  private readonly tarifas: Map<string, Mapa>;

  /** `tarifas`: los documentos de `tarifas` y de `tarifasEspeciales`. */
  constructor(private readonly mapeo: MapeoTarifas, tarifas: readonly DocLegado[]) {
    this.tarifas = new Map(tarifas.map(d => [d.id, d.data]));
  }

  /** `celda`: la sección y la categoría de `tarifaPersonalizada`; sólo en una Personalizada. */
  armar(pedido: PedidoReferencia, celda: { seccion: number; categoria: number } | null): ReferenciaArmada {
    const r = resolverReferencia(this.mapeo, pedido);
    // El detalle puede traer la fecha: sin ella, los iguales se agrupan.
    if (r.estado === 'sinVersion') return { problema: `sin versión ${r.nivel}: ${r.detalle.replace(pedido.fecha, 'su fecha')}` };
    const ref = this.completar(r.idTarifa, r.nivel, celda?.seccion ?? null, celda?.categoria ?? pedido.catOrden);
    if (ref) return { ref, motivo: r.motivo, porSeccion: false };
    if (!celda) return { problema: `${r.idTarifa} no tiene la categoría ${pedido.catOrden}` };

    const registrada = this.registrada(pedido);
    const deRegistrada = registrada && this.completar(registrada, 'personalizada', celda.seccion, celda.categoria);
    return deRegistrada
      ? { ref: deRegistrada, motivo: 'registrada', porSeccion: true }
      : { problema: `ni ${r.idTarifa} ni la registrada tienen la sección ${celda.seccion}, categoría ${celda.categoria}` };
  }

  /** El precio de la categoría de `ref` en la columna del lado, como lo elige
   *  `ValoresTarifaService.calcularLado`. H4 carga todas las tarifas por categoría, ninguna por km. */
  precio(ref: RefTarifaAplicada, lado: 'cliente' | 'chofer', deProveedor: boolean): number | null {
    const seccion = mapas(this.tarifas.get(ref.idTarifa)?.['secciones']).find(s => s['orden'] === ref.seccion);
    const categoria = mapas(seccion?.['categorias']).find(c => c['orden'] === ref.categoria);
    const valor = ref.nivel === 'especial' ? categoria?.['valor']
      : lado === 'cliente' ? categoria?.['aCobrar']
      : (deProveedor ? categoria?.['aPagarProveedor'] : undefined) ?? categoria?.['aPagar'];
    return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
  }

  /** La versión nueva de la Personalizada que registró la operación, si es de su cliente. */
  private registrada(pedido: PedidoReferencia): string | null {
    const e = this.mapeo.entrada(pedido.idTarifaRegistrada);
    if (!e || e.familia !== 'PersCliente' || e.entidad !== pedido.cliente) return null;
    const cargada = e.descartada ? this.mapeo.entrada(e.reemplazadaPor) : e;
    return cargada && this.mapeo.versionNueva(cargada, pedido.fecha);
  }

  /** `seccion` null: la primera que tenga la categoría. */
  private completar(idTarifa: string, nivel: RefTarifaAplicada['nivel'], seccion: number | null, categoria: number): RefTarifaAplicada | null {
    const tarifa = this.tarifas.get(idTarifa);
    for (const s of mapas(tarifa?.['secciones'])) {
      if (seccion !== null && s['orden'] !== seccion) continue;
      const c = mapas(s['categorias']).find(x => x['orden'] === categoria);
      if (!c) continue;
      return {
        idTarifa, nivel, nombreTarifa: String(tarifa?.['nombre'] ?? ''),
        seccion: s['orden'] as number,
        nombreSeccion: typeof s['nombre'] === 'string' && s['nombre'] !== '' ? s['nombre'] : null,
        categoria, nombreCategoria: String(c['nombre'] ?? ''),
      };
    }
    return null;
  }
}
