import { TIPOS_COMPROBANTE } from 'src/app/constantes/tipos-comprobante';
import { CondicionIvaContraparte } from 'src/app/interfaces/configuracion-empresa';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { letraComprobante, tratamientoIva } from './factura-electronica.util';

/** Utils PUROS de la declaración que arma el usuario al vincular una factura
 *  (frente tipos de factura, B5b; TF-1, TF-2, TF-3, TF-13, TF-14). El modal
 *  los usa para la preselección; la validación es la de
 *  `validarFacturaContraInforme`. */

// ---------------------------------------------------------------------------
// La entidad viva del informe y sus perfiles (TF-14, patrón puente)
// ---------------------------------------------------------------------------

/** Lo que el modal necesita de un Cliente, Chofer o Proveedor vivo. El CUIT
 *  de la entidad no: ése lo compara la validación contra el snapshot del
 *  informe (`liq.entidad.cuit`), como siempre. */
export interface EntidadConPerfiles {
  id: string;
  condFiscal?: string;
  perfilesFacturacion?: PerfilFacturacion[];
}

/** Los catálogos en memoria, tal como los dan los getters síncronos
 *  (`getClientesActuales`, `getChoferesActuales`, `getProveedoresActuales`). */
export interface EntidadesVivas {
  clientes: readonly EntidadConPerfiles[];
  choferes: readonly EntidadConPerfiles[];
  proveedores: readonly EntidadConPerfiles[];
}

/** La entidad viva a la que apunta el informe: `InformeLiqNuevo.entidad` es
 *  el snapshot del alta de la operación, y los perfiles están en la entidad
 *  viva. Busca SÓLO en el catálogo del tipo del informe y por su id: la
 *  comparación de CUIT nunca es una búsqueda global (TF-13). null si no está
 *  en memoria (dada de baja, o el catálogo no cargó). */
export function entidadVivaDelInforme(
  liq: Pick<InformeLiqNuevo, 'tipo' | 'entidad'>,
  vivas: EntidadesVivas,
): EntidadConPerfiles | null {
  const lista = liq.tipo === 'cliente' ? vivas.clientes : liq.tipo === 'chofer' ? vivas.choferes : vivas.proveedores;
  return lista.find(e => e.id === liq.entidad.id) ?? null;
}

/** Los perfiles de la entidad del informe ([] si no tiene o no está viva). */
export function perfilesDeLaEntidad(
  liq: Pick<InformeLiqNuevo, 'tipo' | 'entidad'>,
  vivas: EntidadesVivas,
): PerfilFacturacion[] {
  return entidadVivaDelInforme(liq, vivas)?.perfilesFacturacion ?? [];
}

/** El perfil cuyo CUIT es el del comprobante (`cuitDelComprobante`: receptor
 *  en cliente, emisor en chofer y proveedor). Es identificación, no
 *  expectativa: puede salir del QR sin circularidad. null si ninguno. */
export function preseleccionarPerfil(
  perfiles: readonly PerfilFacturacion[],
  cuitComprobante: string,
): PerfilFacturacion | null {
  if (cuitComprobante === '') return null;
  return perfiles.find(p => String(p.cuit) === cuitComprobante) ?? null;
}

// ---------------------------------------------------------------------------
// El tipo esperado (TF-2): una preselección, no una regla
// ---------------------------------------------------------------------------

/** La letra que se espera según la condición de IVA de la contraparte. Es una
 *  PRESELECCIÓN: el usuario la cambia. No es una matriz fiscal:
 *  - del lado chofer/proveedor, la contraparte emite: Responsable Inscripto
 *    factura A a Vantruck; Monotributista, C;
 *  - del lado cliente emite Vantruck, y la letra depende también de la
 *    condición de la empresa (`DatosEmpresa.condicionIva`). Se simplifica al
 *    mismo mapa porque hoy no hay clientes monotributistas (TF-3).
 *  Exento y no categorizado no dan letra: sin expectativa. */
const LETRA_POR_CONDICION: Readonly<Record<CondicionIvaContraparte, 'A' | 'C' | null>> = {
  responsable_inscripto: 'A',
  monotributo: 'C',
  exento: null,
  no_categorizado: null,
};

/** Si el comprobante del QR no tiene equivalente con la letra esperada. */
const FACTURA_POR_LETRA: Readonly<Record<'A' | 'C', number>> = { A: 1, C: 11 };

/** `condFiscal` es texto libre heredado ("Responsable Inscripto - Factura A",
 *  "Monotributista - Factura C"). Sólo se LEE para el default (TF-16): no se
 *  migra ni se limpia. null si no se reconoce. */
export function condicionDeCondFiscal(condFiscal: string | null | undefined): CondicionIvaContraparte | null {
  const t = (condFiscal ?? '').toLowerCase();
  if (t.includes('responsable inscripto')) return 'responsable_inscripto';
  if (t.includes('monotribut')) return 'monotributo';
  if (t.includes('exento')) return 'exento';
  return null;
}

export type OrigenTipoEsperado = 'perfil' | 'condFiscal' | 'comprobante';

export interface TipoEsperado {
  tipo: number;
  origen: OrigenTipoEsperado;
}

/** El tipo que se precarga como declarado. **La letra nunca sale del QR**: si
 *  saliera, `tipoOk` compararía el comprobante contra sí mismo. En orden:
 *  1. la `condicionIva` del perfil seleccionado;
 *  2. si la entidad no tiene perfiles, su `condFiscal`;
 *  3. si no, el tipo del propio comprobante: sin expectativa, `tipoOk` da
 *     verdadero, que es lo correcto (TF-21).
 *  De la letra esperada se toma el mismo documento que el comprobante (Nota de
 *  Crédito A esperada C → Nota de Crédito C), para no avisar una discrepancia
 *  de clase que nadie declaró; si no hay equivalente, la Factura de esa letra. */
export function tipoEsperado(params: {
  perfil: PerfilFacturacion | null;
  perfilesDeLaEntidad: readonly PerfilFacturacion[];
  condFiscal: string | null | undefined;
  tipoComprobante: number;
}): TipoEsperado {
  const { perfil, perfilesDeLaEntidad, condFiscal, tipoComprobante } = params;
  if (perfil) {
    const letra = LETRA_POR_CONDICION[perfil.condicionIva] ?? null;
    if (letra) return { tipo: equivalenteConLetra(tipoComprobante, letra), origen: 'perfil' };
  } else if (perfilesDeLaEntidad.length === 0) {
    const condicion = condicionDeCondFiscal(condFiscal);
    const letra = condicion ? LETRA_POR_CONDICION[condicion] : null;
    if (letra) return { tipo: equivalenteConLetra(tipoComprobante, letra), origen: 'condFiscal' };
  }
  return { tipo: tipoComprobante, origen: 'comprobante' };
}

/** El código del mismo documento con otra letra, por la descripción del
 *  catálogo ("Nota de Crédito A" → "Nota de Crédito C"). Si no hay, la
 *  Factura de esa letra. */
function equivalenteConLetra(codigo: number, letra: 'A' | 'C'): number {
  if (letraComprobante(codigo) === letra) return codigo;
  const descripcion = TIPOS_COMPROBANTE.find(t => t.codigo === codigo)?.descripcion;
  if (descripcion && letraComprobante(codigo) !== null) {
    const buscada = descripcion.replace(/(^|\s)[ABCM](?=\s|$)/, `$1${letra}`);
    const equivalente = TIPOS_COMPROBANTE.find(t => t.descripcion === buscada);
    if (equivalente) return equivalente.codigo;
  }
  return FACTURA_POR_LETRA[letra];
}

// ---------------------------------------------------------------------------
// El bloque fiscal (TF-3, TF-7)
// ---------------------------------------------------------------------------

/** Si el modal ofrece el bloque fiscal para el tipo declarado: con 'conIva' y
 *  con null (sin decisión). El null lo ofrece a propósito: el catálogo tiene 41
 *  de los 98 códigos oficiales, y esconder el bloque en un comprobante que sí
 *  lleva IVA dejaría `valoresFinancieros.total` en la base y la cuenta
 *  corriente corta por el IVA, en silencio. Sólo 'sinIva' lo esconde. */
export function ofreceBloqueFiscal(tipoComprobante: number): boolean {
  return tratamientoIva(tipoComprobante) !== 'sinIva';
}

/** La condición de IVA que se propone al ofrecer crear un perfil desde el
 *  comprobante (TF-13): A o M → Responsable Inscripto, C → Monotributista.
 *  '' (que elija el usuario) en cualquier otro caso. Preselección, no regla. */
export function condicionSugeridaParaPerfil(tipoComprobante: number): CondicionIvaContraparte | '' {
  const letra = letraComprobante(tipoComprobante);
  if (letra === 'A' || letra === 'M') return 'responsable_inscripto';
  if (letra === 'C') return 'monotributo';
  return '';
}
