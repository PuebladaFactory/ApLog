import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { ConId } from 'src/app/interfaces/conId';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { EntidadMovimientoFin, SentidoFin } from 'src/app/interfaces/movimiento-fin';
import { fechaBaseAntiguedad } from 'src/app/shared/utils/cuentas-finanzas.util';
import { comprobanteDeInforme, fechaComprobanteLegible } from 'src/app/shared/utils/factura-electronica.util';
import { diasEntreONulo } from 'src/app/shared/utils/fecha.util';
import { normalizarValoresFinancieros, redondear2, sentidoDeEntidadLiq } from 'src/app/shared/utils/finanzas.util';
import {
  TipoDocumentoConDeuda, numeroDeDocumento, tipoDocumentoDeContraparte,
} from 'src/app/shared/utils/movimiento-fin.util';

/** Los documentos abiertos que se pueden imputar desde un movimiento (B5b) —
 *  util PURO para los modales de registrar un cobro o pago, imputar un saldo y
 *  registrar un ajuste: InformeLiq facturados con saldo para las tres
 *  entidades del informe, comprobantes externos vigentes con saldo para un
 *  proveedor externo (una cuenta tiene documentos de una sola colección,
 *  §10.5). Las reglas las vuelve a aplicar el servicio en su transacción
 *  (validarDocumentoImputable): esto sólo arma la lista. */

export interface FilaDocumentoImputable {
  tipo: TipoDocumentoConDeuda;
  id: string;
  numero: string;
  periodo: string;          // legible
  fecha: string;            // legible: la de la factura (o la del comprobante)
  /** Tipo y número de la factura de un InformeLiq, distinto por origen
   *  (etiquetaComprobante, B7). null en un comprobante externo: su número ya
   *  es `numero`. */
  comprobante: string | null;
  fechaOrden: string;       // 'YYYY-MM-DD': desde cuándo envejece; ordena
  dias: number | null;
  sentido: SentidoFin;
  total: number;
  saldo: number;
}

export function filaDeInforme(liq: ConId<InformeLiqNuevo>, periodo: string, hoy: string): FilaDocumentoImputable {
  const vf = normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total);
  const base = fechaBaseAntiguedad(liq);
  return {
    tipo: 'informeLiq', id: liq.idInfLiq, numero: numeroDeDocumento({ tipo: 'informeLiq', id: liq.idInfLiq, liq }),
    periodo, fecha: fechaComprobanteLegible(base), comprobante: comprobanteDeInforme(liq), fechaOrden: base, dias: diasEntreONulo(base, hoy),
    sentido: sentidoDeEntidadLiq(liq.tipo), total: vf.total, saldo: vf.saldo,
  };
}

export function filaDeComprobante(c: ConId<ComprobanteExterno>, hoy: string): FilaDocumentoImputable {
  return {
    tipo: 'comprobanteExterno', id: c.idComprobante,
    numero: numeroDeDocumento({ tipo: 'comprobanteExterno', id: c.idComprobante, comprobante: c }),
    periodo: `${c.periodo.slice(5, 7)}/${c.periodo.slice(0, 4)}`, fecha: fechaComprobanteLegible(c.fecha), comprobante: null,
    fechaOrden: c.fecha, dias: diasEntreONulo(c.fecha, hoy), sentido: c.sentido,
    total: redondear2(c.valores.total), saldo: redondear2(c.valoresFinancieros?.saldo ?? 0),
  };
}

/** Los documentos abiertos de la entidad, de la colección que le corresponde,
 *  con saldo, del más antiguo al más nuevo. `sentido`: sólo los de ese
 *  sentido —un pago imputa egresos, un cobro ingresos—, o null para todos
 *  (un ajuste toma el sentido del documento). `periodoInforme`: el texto del
 *  período de un informe (lo da InformeLiqFactoryService). */
export function documentosAbiertosDe(
  entidad: Pick<EntidadMovimientoFin, 'tipo' | 'id'>,
  informes: ConId<InformeLiqNuevo>[],
  comprobantes: ConId<ComprobanteExterno>[],
  periodoInforme: (liq: ConId<InformeLiqNuevo>) => string,
  hoy: string,
  sentido: SentidoFin | null,
): FilaDocumentoImputable[] {
  const tipo = tipoDocumentoDeContraparte(entidad.tipo);
  let filas: FilaDocumentoImputable[];
  switch (tipo) {
    case 'informeLiq':
      filas = informes
        .filter(l => l.estado === 'facturado' && l.tipo === entidad.tipo && l.entidad.id === entidad.id)
        .map(l => filaDeInforme(l, periodoInforme(l), hoy));
      break;
    case 'comprobanteExterno':
      filas = comprobantes
        .filter(c => c.estado === 'vigente' && c.entidad.id === entidad.id)
        .map(c => filaDeComprobante(c, hoy));
      break;
    default:
      return tipo satisfies never;
  }
  return filas
    .filter(f => f.saldo > 0 && (sentido === null || f.sentido === sentido))
    .sort((a, b) => a.fechaOrden.localeCompare(b.fechaOrden));
}
