import { DeclaracionFactura, InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { ALICUOTAS_IVA, LineaImpuesto } from 'src/app/interfaces/valores-fiscales';
import { cuitValido } from './datos-empresa.util';
import { tipoEsperado } from './declaracion-factura.util';
import { CargaManualComprobante, DatosQrAfip, totalFacturado, tratamientoIva } from './factura-electronica.util';
import { redondear2 } from './finanzas.util';

/** La factura de prueba del Generador de circuito (frente tipos de factura,
 *  B8, TF-17). Util PURO: lo usa GeneradorCircuitoService y lo prueba
 *  factura-de-prueba.util.spec.ts.
 *
 *  Antes de B8 el generador armaba el QR con `importe = valores.total` y la
 *  letra por `liq.tipo`: toda Factura A pasaba la validación porque el importe
 *  era la base, y una prueba manual en demo era un verde falso. Ahora arma la
 *  factura como la armaría la contraparte:
 *  - **la letra** sale de lo mismo que usa el modal para el tipo esperado
 *    (`tipoEsperado`): el perfil elegido o, sin perfiles, la `condFiscal` de
 *    la entidad. Sin ninguna de las dos, Factura A (`TIPO_SIN_EXPECTATIVA`);
 *  - **el importe** sale del tratamiento del tipo (`tratamientoIva`): con IVA,
 *    base + una línea de IVA a `ALICUOTA_IVA_DE_PRUEBA`; sin IVA, la base;
 *  - **y declara el bloque fiscal** con esa misma línea, así `importeOk` da
 *    verdadero porque el invariante base + Σ impuestos = importe cierra, no
 *    porque el importe sea la base. */

export type OrigenFacturaDePrueba = 'qr' | 'manual' | 'sinComprobante';

/** Alícuota de la línea de IVA de prueba: tiene que estar en ALICUOTAS_IVA. */
export const ALICUOTA_IVA_DE_PRUEBA = 21;

/** Tipo que se usa si la entidad no tiene perfil ni `condFiscal` reconocible:
 *  sin expectativa, `tipoEsperado` devuelve el tipo que se le pasa. */
export const TIPO_SIN_EXPECTATIVA = 1;  // Factura A

export interface FacturaDePrueba {
  datos: DatosQrAfip;
  declaracion: DeclaracionFactura;
}

export interface ParametrosFacturaDePrueba {
  liq: Pick<InformeLiqNuevo, 'tipo' | 'entidad' | 'valores' | 'numeroInterno'>;
  fecha: string;                                   // 'YYYY-MM-DD'
  cuitEmpresa: number;
  perfil: PerfilFacturacion | null;                // el perfil con el que factura la entidad
  perfilesDeLaEntidad: readonly PerfilFacturacion[];
  condFiscal: string | null | undefined;
}

/** La línea de IVA de prueba sobre `base`, o [] si el tipo no lleva IVA. */
export function impuestosDePrueba(tipoComprobante: number, base: number): LineaImpuesto[] {
  if (tratamientoIva(tipoComprobante) !== 'conIva') return [];
  if (!ALICUOTAS_IVA.includes(ALICUOTA_IVA_DE_PRUEBA)) {
    throw new Error(`La alícuota de prueba ${ALICUOTA_IVA_DE_PRUEBA} no está en ALICUOTAS_IVA.`);
  }
  return [{
    tipo: 'iva', detalle: '', alicuota: ALICUOTA_IVA_DE_PRUEBA,
    importe: redondear2(base * ALICUOTA_IVA_DE_PRUEBA / 100),
  }];
}

/** Los datos del comprobante (como los traería el QR) y la declaración con
 *  que se vincula. RG 4291: `cuit` = emisor, `nroDocRec` = receptor. Del lado
 *  de la entidad va el CUIT del perfil, o el de la entidad sin perfil, así
 *  `cuitOk` compara contra lo mismo que declara. Número de comprobante =
 *  número del informe (LQCL/LQCH/LQPR son series propias): la clave de
 *  unicidad no se repite. */
export function facturaDePrueba(p: ParametrosFacturaDePrueba): FacturaDePrueba {
  const { liq, fecha, cuitEmpresa, perfil } = p;
  const { tipo } = tipoEsperado({
    perfil, perfilesDeLaEntidad: p.perfilesDeLaEntidad, condFiscal: p.condFiscal, tipoComprobante: TIPO_SIN_EXPECTATIVA,
  });
  const base = redondear2(liq.valores.total);
  const impuestos = impuestosDePrueba(tipo, base);
  const nro = Number((liq.numeroInterno ?? '').split('-')[1]) || 1;
  const esCliente = liq.tipo === 'cliente';
  const cuitEntidad = perfil?.cuit ?? (Number(liq.entidad.cuit) || 0);
  return {
    datos: {
      ver: 1,
      fecha,
      cuit: esCliente ? cuitEmpresa : cuitEntidad,
      ptoVta: esCliente ? 1 : 2,
      tipoCmp: tipo,
      nroCmp: nro,
      importe: totalFacturado({ base, impuestos }),
      moneda: 'PES',
      ctz: 1,
      tipoDocRec: 80,
      nroDocRec: esCliente ? cuitEntidad : cuitEmpresa,
      tipoCodAut: 'E',
      codAut: 70000000000000 + nro,
    },
    declaracion: { tipoComprobante: tipo, perfil, impuestos },
  };
}

/** Lo que tipearía el usuario en la carga manual con esos datos. */
export function cargaManualDePrueba(d: DatosQrAfip): CargaManualComprobante {
  return {
    tipoComprobante: d.tipoCmp,
    puntoVenta: d.ptoVta,
    numero: d.nroCmp,
    cuitEmisor: String(d.cuit),
    cuitReceptor: d.nroDocRec !== undefined ? String(d.nroDocRec) : '',
    cae: String(d.codAut),
    fecha: d.fecha,
    importe: d.importe,
  };
}

/** Si la carga manual de esos datos pasaría la validación de CUIT
 *  (rechazoCargaManual exige el dígito verificador): una entidad de demo con
 *  un CUIT inválido no puede facturarse a mano, y el generador la manda por
 *  QR. */
export function cargaManualPosible(d: DatosQrAfip): boolean {
  return cuitValido(d.cuit) && (d.nroDocRec === undefined || cuitValido(d.nroDocRec));
}

/** Un CUIT sintético válido (módulo 11) a partir de un prefijo de 2 dígitos y
 *  un número: para los perfiles de prueba. El número da los 7 dígitos
 *  siguientes al prefijo (módulo 10.000.000) y el octavo se elige para que el
 *  dígito verificador no dé 10. Números distintos (módulo 10.000.000) dan
 *  CUIT distintos. */
export function cuitSintetico(prefijo: 20 | 23 | 27 | 30 | 33, numero: number): number {
  for (let k = 0; k < 10; k++) {
    const cuerpo = `${prefijo}${String(numero % 10000000).padStart(7, '0')}${k}`;
    const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
    const suma = pesos.reduce((acc, peso, i) => acc + peso * Number(cuerpo[i]), 0);
    const resto = 11 - (suma % 11);
    if (resto === 10) continue;
    const cuit = Number(`${cuerpo}${resto === 11 ? 0 : resto}`);
    if (cuitValido(cuit)) return cuit;
  }
  throw new Error(`No se pudo armar un CUIT sintético para ${prefijo}-${numero}.`);
}

/** Los perfiles de prueba de una entidad (frente tipos de factura, B8): el
 *  camino de los perfiles necesita datos en demo. Un cliente y un chofer con
 *  dos razones sociales —el chofer, una Responsable Inscripta (A) y una
 *  monotributista (C), para que la letra salga del perfil elegido— y un
 *  proveedor con una. El primer perfil usa el CUIT de la entidad si es
 *  válido; los demás, uno sintético. */
export function perfilesDePrueba(
  tipo: InformeLiqNuevo['tipo'], nombre: string, cuitEntidad: number | null, semilla: number,
): PerfilFacturacion[] {
  const propio = cuitEntidad !== null && cuitValido(cuitEntidad) ? cuitEntidad : cuitSintetico(30, 1000000 + semilla);
  switch (tipo) {
    case 'cliente':
      return [
        { cuit: propio, razonSocial: nombre, condicionIva: 'responsable_inscripto' },
        { cuit: cuitSintetico(30, 2000000 + semilla), razonSocial: `${nombre} (segunda razón social)`, condicionIva: 'responsable_inscripto' },
      ];
    case 'chofer':
      return [
        { cuit: propio, razonSocial: nombre, condicionIva: 'responsable_inscripto' },
        { cuit: cuitSintetico(20, 3000000 + semilla), razonSocial: `${nombre} (monotributo)`, condicionIva: 'monotributo' },
      ];
    case 'proveedor':
      return [{ cuit: propio, razonSocial: nombre, condicionIva: 'responsable_inscripto' }];
  }
}
