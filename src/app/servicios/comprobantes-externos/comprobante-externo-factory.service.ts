import { Injectable } from '@angular/core';
import {
  ComprobanteExterno, ETIQUETA_NATURALEZA_COMPROBANTE, ETIQUETA_TIPO_COMPROBANTE_EXTERNO, LETRAS_COMPROBANTE,
  LetraComprobante, NaturalezaComprobante, TipoComprobanteExterno, ValoresComprobante,
} from 'src/app/interfaces/comprobante-externo';
import { SentidoFin } from 'src/app/interfaces/movimiento-fin';
import { ALICUOTAS_IVA, ETIQUETA_TIPO_IMPUESTO, LineaImpuesto } from 'src/app/interfaces/valores-fiscales';
import { ProveedorExterno } from 'src/app/interfaces/proveedor-externo';
import { CategoriaResuelta } from 'src/app/servicios/proveedores-externos/proveedor-externo-factory.service';
import {
  LARGO_NUMERO_COMPROBANTE, LARGO_PUNTO_VENTA, TIPOS_COMPROBANTE_FISCALES, tieneImportesAplicados,
  valoresFinancierosIniciales, valoresIguales,
} from 'src/app/shared/utils/comprobante-externo.util';
import { cuitValido } from 'src/app/shared/utils/datos-empresa.util';
import { esFechaNegocio } from 'src/app/shared/utils/fecha.util';
import { redondear2 } from 'src/app/shared/utils/finanzas.util';
import { rechazoTotales } from 'src/app/shared/utils/valores-fiscales.util';

/** Lo que manda el formulario (B4b). `idEntidad` elige el proveedor externo;
 *  `razonSocial` y `cuit` son los del comprobante (PE-11), que la UI precarga
 *  con los de la entidad y el usuario puede cambiar. `cuit` llega como se
 *  tipea (vacío = sin CUIT); `vencimiento` vacío = sin vencimiento;
 *  `idVehiculo` '' = no aplica. */
export interface ComprobanteExternoFormData {
  tipoComprobante: TipoComprobanteExterno;
  letra: LetraComprobante | null;
  puntoVenta: string;
  numero: string;
  sentido: SentidoFin;
  idEntidad: string;
  razonSocial: string;
  cuit: string;
  fecha: string;
  periodo: string;
  vencimiento: string | null;
  idCategoria: string;
  naturaleza: NaturalezaComprobante;
  idVehiculo: string;
  valores: ValoresComprobante;
  observaciones: string;
}

/** Las entidades ya resueltas por quien llama (patrón puente): el factory no
 *  inyecta servicios. `undefined` = el id no se encontró; `vehiculo: null` =
 *  el formulario no eligió vehículo. Al editar sólo se usan las que el usuario
 *  cambió: las demás conservan el snapshot del comprobante. */
export interface ResueltosComprobante {
  entidad: Pick<ProveedorExterno, 'idProveedorExterno' | 'nombreComercial' | 'activo'> | undefined;
  categoria: CategoriaResuelta | undefined;
  vehiculo: { idVehiculo: string; dominio: string } | null | undefined;
}

/** Tipos fiscales (letra, punto de venta y número obligatorios): la lista
 *  vive en comprobante-externo.util, la comparte el formulario. */
const CON_LETRA = TIPOS_COMPROBANTE_FISCALES;

const SOLO_DIGITOS = /^\d+$/;

const PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Construye y valida un ComprobanteExterno. No toca la base ni inyecta otros
 *  servicios (invariante de los factories). Tira Error con un mensaje para el
 *  usuario si los datos no son válidos. La unicidad NO es de acá (necesita la
 *  base): la resuelve el servicio con `buscarDuplicado`. */
@Injectable({ providedIn: 'root' })
export class ComprobanteExternoFactoryService {

  /** Nace vigente, 'pendiente', con saldo = total y sin nada aplicado. */
  crearComprobante(data: ComprobanteExternoFormData, resueltos: ResueltosComprobante, usuario: string): ComprobanteExterno {
    const campos = this.campos(data, resueltos, null);
    return {
      idComprobante: '',
      ...campos,
      valoresFinancieros: valoresFinancierosIniciales(campos.valores.total),
      estadoFinanciero: 'pendiente',
      estado: 'vigente',
      anulacion: null,
      usuario,
    };
  }

  /** Conserva id, estado, anulación y usuario del original, y los snapshots
   *  de lo que el usuario no cambió (ver `campos`). Con pagos o ajustes
   *  aplicados no se pueden cambiar los `valores` (desfasaría el saldo), la
   *  entidad (el pago quedaría imputado a la cuenta de otro) ni el `sentido`
   *  (lo dejaría del lado contrario): el resto de los campos sí. Hoy esas tres
   *  guardas no se disparan (B5 no existe); van antes que el riesgo. Sin
   *  importes aplicados, un cambio de valores rehace los valores financieros
   *  desde el total nuevo. */
  editarComprobante(
    original: ComprobanteExterno,
    data: ComprobanteExternoFormData,
    resueltos: ResueltosComprobante,
  ): ComprobanteExterno {
    if (original.estado !== 'vigente') throw new Error('Un comprobante anulado no se edita.');
    const campos = this.campos(data, resueltos, original);
    const cambiaronValores = !valoresIguales(original.valores, campos.valores);
    if (tieneImportesAplicados(original.valoresFinancieros)) {
      const conAplicados = 'El comprobante tiene pagos o ajustes aplicados: no se ';
      if (cambiaronValores) throw new Error(conAplicados + 'pueden cambiar sus importes.');
      if (campos.entidad.id !== original.entidad.id) throw new Error(conAplicados + 'puede cambiar el proveedor externo.');
      if (campos.sentido !== original.sentido) throw new Error(conAplicados + 'puede cambiar el sentido.');
    }
    return {
      idComprobante: original.idComprobante,
      ...campos,
      valoresFinancieros: cambiaronValores
        ? valoresFinancierosIniciales(campos.valores.total)
        : original.valoresFinancieros,
      estadoFinanciero: cambiaronValores ? 'pendiente' : original.estadoFinanciero,
      estado: original.estado,
      anulacion: original.anulacion,
      usuario: original.usuario,
    };
  }

  /** Dígitos del CUIT como número; null si no se cargó ninguno. */
  cuitDe(texto: string | null | undefined): number | null {
    const digitos = String(texto ?? '').replace(/\D/g, '');
    return digitos ? Number(digitos) : null;
  }

  /** Importes redondeados a centavos; el invariante se valida sobre esto. */
  valoresDe(v: ValoresComprobante): ValoresComprobante {
    return {
      neto: redondear2(v.neto),
      impuestos: (v.impuestos ?? []).map(l => ({
        tipo: l.tipo,
        detalle: (l.detalle ?? '').trim(),
        alicuota: l.alicuota ?? null,
        importe: redondear2(l.importe),
      })),
      total: redondear2(v.total),
    };
  }

  // ---- Privados ----

  /** Los campos que vienen del formulario, con los snapshots:
   *  - La razón social y el CUIT son los recibidos (PE-11), nunca los de la
   *    entidad viva.
   *  - Nombre comercial, categoría y vehículo se congelan AL CREAR. Al editar
   *    NO se vuelven a tomar: el comprobante es un documento histórico, y
   *    refrescarlos reclasificaría solo un gasto viejo (el informe por
   *    categoría cambiaría sin que nadie lo pidiera). Sólo se re-congela lo que
   *    el usuario cambia explícitamente (otra entidad, otra categoría, otro
   *    vehículo). */
  private campos(
    data: ComprobanteExternoFormData,
    resueltos: ResueltosComprobante,
    original: ComprobanteExterno | null,
  ): Omit<ComprobanteExterno, 'idComprobante' | 'valoresFinancieros' | 'estadoFinanciero' | 'estado' | 'anulacion' | 'usuario'> {
    this.validarIdentidad(data);
    const entidad = this.entidadValida(data, resueltos, original);
    const categoria = this.categoriaValida(data, resueltos, original);
    const vehiculo = this.vehiculoValido(data, resueltos, original);
    this.validarFechas(data);
    const valores = this.valoresValidos(data.valores);
    const cuit = this.cuitDe(data.cuit);
    return {
      tipoComprobante: data.tipoComprobante,
      letra: data.letra ?? null,
      puntoVenta: (data.puntoVenta ?? '').trim(),
      numero: (data.numero ?? '').trim(),
      sentido: data.sentido,
      entidad: {
        id: entidad.id,
        nombreComercial: entidad.nombreComercial,
        razonSocial: data.razonSocial.trim(),
        cuit,
      },
      fecha: data.fecha,
      periodo: data.periodo,
      vencimiento: data.vencimiento || null,
      idCategoria: categoria.idCategoria,
      categoria: categoria.nombre,
      naturaleza: data.naturaleza,
      idVehiculo: vehiculo.idVehiculo,
      vehiculo: vehiculo.dominio,
      valores,
      observaciones: (data.observaciones ?? '').trim(),
    };
  }

  private validarIdentidad(data: ComprobanteExternoFormData): void {
    if (!(data.tipoComprobante in ETIQUETA_TIPO_COMPROBANTE_EXTERNO)) throw new Error('Tipo de comprobante inválido.');
    const letra = data.letra ?? null;
    if (letra !== null && !LETRAS_COMPROBANTE.includes(letra)) throw new Error('Letra de comprobante inválida.');
    if (CON_LETRA.includes(data.tipoComprobante) && letra === null) {
      throw new Error(`Una ${ETIQUETA_TIPO_COMPROBANTE_EXTERNO[data.tipoComprobante].toLowerCase()} lleva letra.`);
    }
    if (data.tipoComprobante === 'sinComprobante' && letra !== null) {
      throw new Error('Sin comprobante no hay letra.');
    }
    const puntoVenta = (data.puntoVenta ?? '').trim();
    const numero = (data.numero ?? '').trim();
    if (CON_LETRA.includes(data.tipoComprobante)) {
      if (!puntoVenta) throw new Error('Falta el punto de venta del comprobante.');
      if (!numero) throw new Error('Falta el número del comprobante.');
      if (!SOLO_DIGITOS.test(puntoVenta) || puntoVenta.length > LARGO_PUNTO_VENTA) {
        throw new Error(`El punto de venta son hasta ${LARGO_PUNTO_VENTA} dígitos.`);
      }
      if (!SOLO_DIGITOS.test(numero) || numero.length > LARGO_NUMERO_COMPROBANTE) {
        throw new Error(`El número del comprobante son hasta ${LARGO_NUMERO_COMPROBANTE} dígitos.`);
      }
    } else if (puntoVenta && !numero) {
      throw new Error('Hay punto de venta pero falta el número del comprobante.');
    }
    if (data.sentido !== 'egreso' && data.sentido !== 'ingreso') throw new Error('Sentido inválido.');
    if (!(data.naturaleza in ETIQUETA_NATURALEZA_COMPROBANTE)) throw new Error('Naturaleza inválida.');
    if (!data.razonSocial?.trim()) throw new Error('Falta la razón social.');
    const cuit = this.cuitDe(data.cuit);
    if (cuit !== null && !cuitValido(cuit)) {
      throw new Error('El CUIT no es válido (11 dígitos con su dígito verificador).');
    }
  }

  /** Al editar sin cambiar de entidad, conserva el nombre comercial
   *  congelado (aunque hoy esté inactiva o se llame distinto). Elegir otra, o
   *  crear: tiene que existir y estar activa, y se congela su nombre actual. */
  private entidadValida(
    data: ComprobanteExternoFormData,
    resueltos: ResueltosComprobante,
    original: ComprobanteExterno | null,
  ): { id: string; nombreComercial: string } {
    if (!data.idEntidad) throw new Error('Falta el proveedor externo.');
    if (original !== null && original.entidad.id === data.idEntidad) {
      return { id: original.entidad.id, nombreComercial: original.entidad.nombreComercial };
    }
    const entidad = resueltos.entidad;
    if (!entidad || entidad.idProveedorExterno !== data.idEntidad) throw new Error('El proveedor externo elegido no existe.');
    if (!entidad.activo) throw new Error(`El proveedor externo ${entidad.nombreComercial} está inactivo.`);
    return { id: entidad.idProveedorExterno, nombreComercial: entidad.nombreComercial };
  }

  /** Mismo criterio que la entidad: sin cambiar de categoría, conserva el
   *  nombre congelado (aunque hoy esté desactivada o renombrada); elegir otra
   *  exige que exista y esté activa, y congela su nombre actual. */
  private categoriaValida(
    data: ComprobanteExternoFormData,
    resueltos: ResueltosComprobante,
    original: ComprobanteExterno | null,
  ): Pick<CategoriaResuelta, 'idCategoria' | 'nombre'> {
    if (!data.idCategoria) throw new Error('Falta la categoría.');
    if (original !== null && original.idCategoria === data.idCategoria) {
      return { idCategoria: original.idCategoria, nombre: original.categoria };
    }
    const categoria = resueltos.categoria;
    if (!categoria || categoria.idCategoria !== data.idCategoria) throw new Error('La categoría elegida no existe.');
    if (!categoria.activa) throw new Error(`La categoría "${categoria.nombre}" está desactivada.`);
    return categoria;
  }

  /** Opcional (PE-15). Sin cambiar de vehículo, conserva el dominio
   *  congelado (aunque se haya dado de baja o cambiado de dominio); elegir otro
   *  exige que exista. */
  private vehiculoValido(
    data: ComprobanteExternoFormData,
    resueltos: ResueltosComprobante,
    original: ComprobanteExterno | null,
  ): { idVehiculo: string; dominio: string } {
    if (!data.idVehiculo) return { idVehiculo: '', dominio: '' };
    if (original !== null && original.idVehiculo === data.idVehiculo) {
      return { idVehiculo: original.idVehiculo, dominio: original.vehiculo };
    }
    const vehiculo = resueltos.vehiculo;
    if (vehiculo && vehiculo.idVehiculo === data.idVehiculo) return { idVehiculo: vehiculo.idVehiculo, dominio: vehiculo.dominio };
    throw new Error('El vehículo elegido no existe.');
  }

  private validarFechas(data: ComprobanteExternoFormData): void {
    if (!esFechaNegocio(data.fecha)) throw new Error('La fecha del comprobante no es válida.');
    if (!PERIODO.test(data.periodo ?? '')) throw new Error('El período no es válido (AAAA-MM).');
    if (data.vencimiento && !esFechaNegocio(data.vencimiento)) throw new Error('La fecha de vencimiento no es válida.');
  }

  /** Importes y bloque fiscal, y al final el invariante de totales. */
  private valoresValidos(v: ValoresComprobante): ValoresComprobante {
    if (!v) throw new Error('Faltan los importes.');
    const valores = this.valoresDe(v);
    if (!Number.isFinite(valores.neto) || valores.neto < 0) throw new Error('El neto no es válido.');
    if (!Number.isFinite(valores.total) || valores.total <= 0) throw new Error('El total tiene que ser mayor que cero.');
    valores.impuestos.forEach((l, i) => this.validarLinea(l, i + 1));
    const rechazo = rechazoTotales(valores);
    if (rechazo) throw new Error(rechazo);
    return valores;
  }

  private validarLinea(l: LineaImpuesto, n: number): void {
    if (!(l.tipo in ETIQUETA_TIPO_IMPUESTO)) throw new Error(`Impuesto ${n}: tipo inválido.`);
    if (!Number.isFinite(l.importe) || l.importe < 0) throw new Error(`Impuesto ${n}: el importe no es válido.`);
    if (l.alicuota !== null && (!Number.isFinite(l.alicuota) || l.alicuota < 0 || l.alicuota > 100)) {
      throw new Error(`Impuesto ${n}: la alícuota no es válida.`);
    }
    if (l.tipo === 'iva' && (l.alicuota === null || !ALICUOTAS_IVA.includes(l.alicuota))) {
      throw new Error(`Impuesto ${n}: la alícuota de IVA tiene que ser una de ${ALICUOTAS_IVA.join(' / ')} %.`);
    }
  }
}
