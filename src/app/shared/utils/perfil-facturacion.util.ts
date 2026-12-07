import { CondicionIvaContraparte } from 'src/app/interfaces/configuracion-empresa';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { CONDICIONES_IVA_CONTRAPARTE, cuitValido, formatearCuit } from 'src/app/shared/utils/datos-empresa.util';

/** Utils PUROS de los perfiles de facturación (frente tipos de factura, B3).
 *  Los usan los factories de Cliente, Chofer y Proveedor (construir y validar)
 *  y el editor compartido (PerfilesFacturacionComponent). */

/** Una fila tal como la tiene el formulario: el CUIT como se tipea
 *  ("30-71234567-1"), la condición '' mientras no se eligió. */
export interface PerfilFacturacionForm {
  cuit: string;
  razonSocial: string;
  condicionIva: CondicionIvaContraparte | '';
}

/** Normaliza las filas del formulario (razón social recortada, CUIT sin
 *  guiones ni espacios, como number) y las valida. Devuelve siempre un array:
 *  `[]` sin filas (Firestore no acepta undefined). Tira Error con un mensaje
 *  para el usuario si alguna no es válida. */
export function perfilesFacturacionDe(filas: readonly PerfilFacturacionForm[] | null | undefined): PerfilFacturacion[] {
  const perfiles = (filas ?? []).map(f => ({
    cuit: Number(String(f.cuit ?? '').replace(/\D/g, '')),
    razonSocial: (f.razonSocial ?? '').trim(),
    condicionIva: f.condicionIva as CondicionIvaContraparte,
  }));
  validarPerfilesFacturacion(perfiles);
  return perfiles;
}

/** Las reglas de TF-12. El array vacío es válido: sin perfiles, la validación
 *  de la factura degrada al comportamiento de hoy (TF-13). A diferencia de
 *  `validarTarifasHabilitadas`, no se exige ninguna entrada.
 *  - razón social no vacía;
 *  - CUIT con dígito verificador (`cuitValido`, el de ProveedorExternoFactoryService);
 *  - CUIT único dentro de la entidad (es la identidad);
 *  - condición de IVA dentro de `CONDICIONES_IVA_CONTRAPARTE`. */
export function validarPerfilesFacturacion(perfiles: readonly PerfilFacturacion[]): void {
  const vistos = new Set<number>();
  perfiles.forEach((p, i) => {
    const n = `Perfil de facturación ${i + 1}`;
    if (!p.razonSocial?.trim()) throw new Error(`${n}: falta la razón social.`);
    if (!cuitValido(p.cuit)) throw new Error(`${n}: el CUIT no es válido (11 dígitos con su dígito verificador).`);
    if (vistos.has(p.cuit)) throw new Error(`${n}: el CUIT ${formatearCuit(p.cuit)} está repetido.`);
    vistos.add(p.cuit);
    if (!CONDICIONES_IVA_CONTRAPARTE.includes(p.condicionIva)) throw new Error(`${n}: condición de IVA inválida.`);
  });
}

/** Los perfiles de una entidad con uno más, el que se crea desde la
 *  vinculación de una factura (TF-13). Tira Error con un mensaje para el
 *  usuario si la entidad ya tiene un perfil con ese CUIT (es la identidad) o si
 *  el nuevo no es válido. No muta `actuales`. */
export function perfilesConAgregado(
  actuales: readonly PerfilFacturacion[] | null | undefined,
  nuevo: PerfilFacturacion,
): PerfilFacturacion[] {
  const lista = actuales ?? [];
  if (lista.some(p => p.cuit === nuevo.cuit)) {
    throw new Error(`Ya hay un perfil de facturación con el CUIT ${formatearCuit(nuevo.cuit)}.`);
  }
  const perfiles = [
    ...lista.map(p => ({ ...p })),
    { cuit: nuevo.cuit, razonSocial: (nuevo.razonSocial ?? '').trim(), condicionIva: nuevo.condicionIva },
  ];
  validarPerfilesFacturacion(perfiles);
  return perfiles;
}
