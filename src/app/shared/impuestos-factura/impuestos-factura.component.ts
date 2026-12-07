import { Component, Input } from '@angular/core';
import { FormArray, FormControl, FormGroup, Validators } from '@angular/forms';
import {
  ALICUOTAS_IVA, ETIQUETA_TIPO_IMPUESTO, LineaImpuesto, TipoImpuesto,
} from 'src/app/interfaces/valores-fiscales';
import {
  CuadreTotales, LineaImpuestoForm, ModoAlicuota, avisoAlicuotaIva, cuadreTotales, llevaDetalle, modoAlicuota,
  valoresDelFormulario,
} from 'src/app/shared/utils/valores-fiscales.util';

/** Una línea del bloque fiscal en el formulario. */
export type LineaImpuestoGrupo = FormGroup<{
  tipo: FormControl<TipoImpuesto>;
  detalle: FormControl<string>;
  alicuota: FormControl<number | string | null>;
  importe: FormControl<number | null>;
}>;

export type LineasImpuestoArray = FormArray<LineaImpuestoGrupo>;

/** Las líneas de impuesto de una factura vinculada (frente tipos de factura,
 *  B5b; TF-7). **Sólo las líneas:** la base viene del informe y el total del
 *  comprobante, y entran como inputs para mostrar el cuadre. Por eso no es una
 *  copia del formulario del comprobante externo (ComprobanteExternoAltaComponent),
 *  que administra neto, líneas y total tipeado: se solapan sólo en el editor de
 *  líneas. Consolidar ese editor viejo sobre éste queda como deuda.
 *
 *  El `FormArray` es del caller (lo crea `crearArray()`), igual que el editor
 *  de perfiles. El aviso de alícuota (`avisoAlicuotaIva`) se muestra sólo con
 *  `ivaDiscriminado`; ni el aviso ni el cuadre bloquean (D8). */
@Component({
  selector: 'app-impuestos-factura',
  templateUrl: './impuestos-factura.component.html',
  styleUrls: ['./impuestos-factura.component.scss'],
  standalone: false,
})
export class ImpuestosFacturaComponent {

  @Input({ required: true }) lineas!: LineasImpuestoArray;
  /** La base del informe (valores.total). */
  @Input({ required: true }) base!: number;
  /** El importe del comprobante (QR). */
  @Input({ required: true }) total!: number;
  /** Si el tipo declarado discrimina el IVA (A, M): habilita el aviso de alícuota. */
  @Input() ivaDiscriminado = false;

  readonly alicuotasIva = ALICUOTAS_IVA;
  readonly tiposImpuesto = Object.entries(ETIQUETA_TIPO_IMPUESTO) as [TipoImpuesto, string][];
  readonly llevaDetalle = llevaDetalle;

  static crearArray(): LineasImpuestoArray {
    return new FormArray<LineaImpuestoGrupo>([]);
  }

  /** Una línea nueva: IVA, que pide la alícuota del select. */
  static crearLinea(l?: LineaImpuesto): LineaImpuestoGrupo {
    const grupo: LineaImpuestoGrupo = new FormGroup({
      tipo: new FormControl<TipoImpuesto>(l?.tipo ?? 'iva', { nonNullable: true, validators: [Validators.required] }),
      detalle: new FormControl(l?.detalle ?? '', { nonNullable: true }),
      alicuota: new FormControl<number | string | null>(l?.alicuota ?? null),
      importe: new FormControl<number | null>(l?.importe ?? null, { validators: [Validators.required] }),
    });
    ImpuestosFacturaComponent.aplicarModo(grupo, false);
    return grupo;
  }

  /** Las líneas tal como van a la declaración, normalizadas por el mismo
   *  `valoresDelFormulario` del comprobante externo (lo que el tipo de impuesto
   *  no lleva se descarta). */
  static valores(lineas: LineasImpuestoArray): LineaImpuesto[] {
    return valoresDelFormulario({
      neto: 0,
      impuestos: lineas.getRawValue() as LineaImpuestoForm[],
      total: 0,
    }).impuestos;
  }

  /** Qué pide la alícuota según el tipo de impuesto: del select (IVA,
   *  obligatoria), opcional, o ninguna (monto fijo, deshabilitada). */
  private static aplicarModo(grupo: LineaImpuestoGrupo, cambioDeTipo: boolean): void {
    const tipo = grupo.controls.tipo.value;
    const alicuota = grupo.controls.alicuota;
    const modo = modoAlicuota(tipo);
    if (modo === 'ninguna') {
      alicuota.setValue(null, { emitEvent: false });
      alicuota.clearValidators();
      alicuota.disable({ emitEvent: false });
    } else {
      if (alicuota.disabled) alicuota.enable({ emitEvent: false });
      if (modo === 'select') {
        // Una alícuota tipeada para otro impuesto no vale para el IVA: se elige.
        if (cambioDeTipo && !ALICUOTAS_IVA.includes(alicuota.value as number)) alicuota.setValue(null, { emitEvent: false });
        alicuota.setValidators(Validators.required);
      } else {
        alicuota.clearValidators();
      }
    }
    alicuota.updateValueAndValidity({ emitEvent: false });
    if (!llevaDetalle(tipo)) grupo.controls.detalle.setValue('', { emitEvent: false });
  }

  get cuadre(): CuadreTotales {
    return cuadreTotales({ neto: this.base, impuestos: ImpuestosFacturaComponent.valores(this.lineas), total: this.total });
  }

  get avisoIva(): string | null {
    if (!this.ivaDiscriminado) return null;
    return avisoAlicuotaIva({ neto: this.base, impuestos: ImpuestosFacturaComponent.valores(this.lineas), total: this.total });
  }

  modoAlicuotaDe(i: number): ModoAlicuota {
    return modoAlicuota(this.lineas.at(i).controls.tipo.value);
  }

  lineaConError(i: number, control: 'alicuota' | 'importe'): boolean {
    const c = this.lineas.at(i).controls[control];
    return c.invalid && (c.touched || c.dirty);
  }

  alCambiarTipo(i: number): void {
    ImpuestosFacturaComponent.aplicarModo(this.lineas.at(i), true);
  }

  agregarLinea(): void {
    this.lineas.push(ImpuestosFacturaComponent.crearLinea());
  }

  quitarLinea(i: number): void {
    this.lineas.removeAt(i);
  }
}
