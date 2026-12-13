import { Component, Input } from '@angular/core';
import { AbstractControl, FormArray, FormControl, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { CondicionIvaContraparte } from 'src/app/interfaces/configuracion-empresa';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { ValidarService } from 'src/app/servicios/validar/validar.service';
import { CONDICIONES_IVA_CONTRAPARTE, ETIQUETA_CONDICION_IVA, cuitDeTexto, cuitValido, formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import { PerfilFacturacionForm } from 'src/app/shared/utils/perfil-facturacion.util';

/** Una fila del editor. */
export type FilaPerfilFacturacion = FormGroup<{
  cuit: FormControl<string>;
  razonSocial: FormControl<string>;
  condicionIva: FormControl<CondicionIvaContraparte | ''>;
}>;

export type PerfilesFacturacionArray = FormArray<FilaPerfilFacturacion>;

/** Editor de los perfiles de facturación de una entidad (frente tipos de
 *  factura, B3). UN solo componente para los formularios de Cliente, Chofer y
 *  Proveedor: el `FormArray` es del formulario de la entidad (lo crea
 *  `PerfilesFacturacionComponent.crearArray()` dentro de su `form`), así que
 *  `form.disable()` en modo vista lo deshabilita también y el editor esconde
 *  agregar y quitar. Las validaciones de acá son para el aviso en vivo; las
 *  reglas las vuelve a aplicar el factory al guardar
 *  (shared/utils/perfil-facturacion.util). */
@Component({
  selector: 'app-perfiles-facturacion',
  templateUrl: './perfiles-facturacion.component.html',
  styleUrls: ['./perfiles-facturacion.component.scss'],
  standalone: false,
})
export class PerfilesFacturacionComponent {

  @Input({ required: true }) perfiles!: PerfilesFacturacionArray;

  readonly condicionesIva: [CondicionIvaContraparte, string][] =
    CONDICIONES_IVA_CONTRAPARTE.map(c => [c, ETIQUETA_CONDICION_IVA[c]]);

  /** El array vacío, con la guarda de CUIT repetido. */
  static crearArray(): PerfilesFacturacionArray {
    return new FormArray<FilaPerfilFacturacion>([], PerfilesFacturacionComponent.cuitsUnicos);
  }

  /** Reemplaza las filas por las de la entidad (edición y vista). Una entidad
   *  sin el campo (documentos anteriores al frente) queda sin filas. */
  static cargar(array: PerfilesFacturacionArray, perfiles: readonly PerfilFacturacion[] | undefined): void {
    array.clear();
    (perfiles ?? []).forEach(p => array.push(PerfilesFacturacionComponent.crearFila(p)));
  }

  /** Las filas tal como las espera el factory (con las deshabilitadas). */
  static valores(array: PerfilesFacturacionArray): PerfilFacturacionForm[] {
    return array.getRawValue();
  }

  static crearFila(p?: PerfilFacturacion): FilaPerfilFacturacion {
    return new FormGroup({
      cuit: new FormControl(p ? formatearCuit(p.cuit) : '', {
        nonNullable: true,
        validators: [Validators.required, ValidarService.cuitFormato, PerfilesFacturacionComponent.cuitConVerificador],
      }),
      razonSocial: new FormControl(p?.razonSocial ?? '', { nonNullable: true, validators: [Validators.required] }),
      condicionIva: new FormControl<CondicionIvaContraparte | ''>(p?.condicionIva ?? '', {
        nonNullable: true,
        validators: [Validators.required],
      }),
    });
  }

  /** Dígito verificador: sólo cuando el formato ya es xx-xxxxxxxx-x.
   *
   *  Es uno de DOS validadores de dígito verificador, a propósito: el otro es
   *  `ValidarService.cuitDigitoVerificador`, el de los formularios de entidad,
   *  que valida sólo con el control `dirty` (protege CUIT legados) y devuelve
   *  `cuitDigito`. Éste valida SIEMPRE: los perfiles nacieron con el frente
   *  tipos de factura y no hay ninguno legado sin validar. No reemplazarlo por
   *  el otro: el spec afirma sobre `setValue`, que deja el control pristine, y
   *  con la guarda los perfiles perderían validación. El cálculo es uno solo
   *  (`cuitDeTexto` + `cuitValido`). */
  static cuitConVerificador(control: AbstractControl): ValidationErrors | null {
    const cuit = cuitDeTexto(control.value);
    if (cuit === null) return null;
    return cuitValido(cuit) ? null : { cuitVerificador: true };
  }

  static cuitsUnicos(control: AbstractControl): ValidationErrors | null {
    const cuits = (control as PerfilesFacturacionArray).getRawValue()
      .map(f => String(f.cuit ?? '').replace(/\D/g, ''))
      .filter(c => c !== '');
    return new Set(cuits).size !== cuits.length ? { cuitRepetido: true } : null;
  }

  agregar(): void {
    this.perfiles.push(PerfilesFacturacionComponent.crearFila());
  }

  quitar(i: number): void {
    this.perfiles.removeAt(i);
  }

  errorCuit(fila: FilaPerfilFacturacion): string | null {
    const c = fila.controls.cuit;
    if (!(c.touched || c.dirty)) return null;
    if (c.hasError('required')) return 'Falta el CUIT.';
    if (c.hasError('cuitInvalido')) return 'Formato xx-xxxxxxxx-x.';
    if (c.hasError('cuitVerificador')) return 'El dígito verificador no corresponde.';
    return null;
  }
}
