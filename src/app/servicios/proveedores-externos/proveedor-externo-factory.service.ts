import { Injectable } from '@angular/core';
import { CategoriaComprobante } from 'src/app/interfaces/categoria-comprobante';
import { Direccion } from 'src/app/interfaces/chofer';
import { CondicionIvaContraparte } from 'src/app/interfaces/configuracion-empresa';
import {
  ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO, PeriodicidadProveedorExterno, ProveedorExterno,
} from 'src/app/interfaces/proveedor-externo';
import { CONDICIONES_IVA_CONTRAPARTE, cuitValido } from 'src/app/shared/utils/datos-empresa.util';

/** Lo que manda el modal de alta/edición. `cuit` llega como lo tipea el
 *  usuario (con o sin guiones; vacío = sin CUIT); los textos opcionales se
 *  guardan recortados ('' si vacíos). `direccion` llega con '' en lo que no
 *  se cargó. */
export interface ProveedorExternoFormData {
  nombreComercial: string;
  razonSocial: string;
  cuit: string;
  condicionIva: CondicionIvaContraparte;
  idCategoria: string;
  periodicidad: PeriodicidadProveedorExterno;
  direccion: Direccion;
  telefono: string;
  email: string;
  contacto: string;
  observaciones: string;
}

/** La categoría ya resuelta por quien llama (patrón puente): el factory no
 *  inyecta CategoriaComprobanteService. */
export type CategoriaResuelta = Pick<CategoriaComprobante, 'idCategoria' | 'nombre' | 'activa'>;

/** Construye y valida un ProveedorExterno. No toca la base ni inyecta otros
 *  servicios (invariante de los factories). Tira Error con un mensaje para
 *  el usuario si los datos no son válidos. */
@Injectable({ providedIn: 'root' })
export class ProveedorExternoFactoryService {

  crearProveedorExterno(data: ProveedorExternoFormData, categoria: CategoriaResuelta | undefined): ProveedorExterno {
    this.validar(data, categoria, null);
    return {
      idProveedorExterno: '',
      ...this.campos(data, categoria!),
      activo: true,
    };
  }

  /** Conserva el id y el `activo` del original: la edición no da de baja ni
   *  reactiva (eso son gestos propios del servicio). */
  editarProveedorExterno(
    original: ProveedorExterno,
    data: ProveedorExternoFormData,
    categoria: CategoriaResuelta | undefined,
  ): ProveedorExterno {
    this.validar(data, categoria, original);
    return {
      idProveedorExterno: original.idProveedorExterno,
      ...this.campos(data, categoria!),
      activo: original.activo,
    };
  }

  /** Dígitos del CUIT como número (sin guiones ni espacios); null si no
   *  se cargó ninguno: el CUIT es opcional. */
  cuitDe(texto: string | null | undefined): number | null {
    const digitos = String(texto ?? '').replace(/\D/g, '');
    return digitos ? Number(digitos) : null;
  }

  /** Dirección recortada; null si no tiene ningún dato. Puede quedar
   *  parcial: lo que no se cargó queda en ''. */
  direccionDe(d: Direccion | null | undefined): Direccion | null {
    const direccion: Direccion = {
      provincia: (d?.provincia ?? '').trim(),
      municipio: (d?.municipio ?? '').trim(),
      localidad: (d?.localidad ?? '').trim(),
      domicilio: (d?.domicilio ?? '').trim(),
    };
    return Object.values(direccion).some(v => v !== '') ? direccion : null;
  }

  /** `categoria` = snapshot del `nombre` de la categoría AL GUARDAR (PE-8). */
  private campos(data: ProveedorExternoFormData, categoria: CategoriaResuelta): Omit<ProveedorExterno, 'idProveedorExterno' | 'activo'> {
    return {
      nombreComercial: data.nombreComercial.trim(),
      razonSocial: data.razonSocial.trim(),
      cuit: this.cuitDe(data.cuit),
      condicionIva: data.condicionIva,
      idCategoria: categoria.idCategoria,
      categoria: categoria.nombre,
      periodicidad: data.periodicidad,
      direccion: this.direccionDe(data.direccion),
      telefono: this.texto(data.telefono),
      email: this.texto(data.email),
      contacto: this.texto(data.contacto),
      observaciones: this.texto(data.observaciones),
    };
  }

  /** Una categoría desactivada no se puede elegir; sí se conserva al editar
   *  un proveedor que ya la tenía (desactivarla no obliga a recategorizar). */
  private validar(
    data: ProveedorExternoFormData,
    categoria: CategoriaResuelta | undefined,
    original: ProveedorExterno | null,
  ): void {
    if (!data.nombreComercial?.trim()) throw new Error('Falta el nombre comercial.');
    if (!data.razonSocial?.trim()) throw new Error('Falta la razón social.');
    const cuit = this.cuitDe(data.cuit);
    if (cuit !== null && !cuitValido(cuit)) {
      throw new Error('El CUIT no es válido (11 dígitos con su dígito verificador).');
    }
    if (!CONDICIONES_IVA_CONTRAPARTE.includes(data.condicionIva)) throw new Error('Condición de IVA inválida.');
    if (!(data.periodicidad in ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO)) throw new Error('Periodicidad inválida.');
    if (!data.idCategoria) throw new Error('Falta la categoría.');
    if (!categoria || categoria.idCategoria !== data.idCategoria) {
      throw new Error('La categoría elegida no existe.');
    }
    const conservaLaSuya = original !== null && original.idCategoria === categoria.idCategoria;
    if (!categoria.activa && !conservaLaSuya) {
      throw new Error(`La categoría "${categoria.nombre}" está desactivada.`);
    }
    const email = data.email?.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('El email no tiene un formato válido.');
  }

  private texto(valor: string | null | undefined): string {
    return (valor ?? '').trim();
  }
}
