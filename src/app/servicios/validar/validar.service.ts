import { Injectable } from '@angular/core';

import {
  AbstractControl,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { cuitDeTexto, cuitValido } from 'src/app/shared/utils/datos-empresa.util';
import { errorFechaNacimiento } from 'src/app/shared/utils/fecha-nacimiento.util';

@Injectable({
  providedIn: 'root',
})
export class ValidarService implements Validators {
  

  
     // Validador para solo permitir caracteres alfabéticos y especiales
  static soloLetras(control: AbstractControl): ValidationErrors | null {
    const regex = /^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s\-']*$/;
    const valid = regex.test(control.value);
    return valid ? null : { soloLetras: true };
  }

  // Validador para solo permitir números
  static soloNumeros(control: AbstractControl): ValidationErrors | null {
    const regex = /^[0-9]*$/;
    const valid = regex.test(control.value);
    return valid ? null : { soloNumeros: true };
  }

  /** Sólo el FORMATO xx-xxxxxxxx-x; no el dígito verificador (para eso,
   *  `cuitDigitoVerificador`). La clave de error sigue siendo `cuitInvalido`:
   *  las plantillas la leen como string y el compilador no lo ve. */
  static cuitFormato(control: AbstractControl): ValidationErrors | null {
    const regex = /^\d{2}-\d{8}-\d{1}$/; // 2 dígitos, guion, 8 dígitos, guion, 1 dígito
    const valid = regex.test(control.value);
    return valid ? null : { cuitInvalido: true };
  }

  /** Dígito verificador del CUIT (módulo 11), delegado en `cuitDeTexto` +
   *  `cuitValido` de datos-empresa.util: no hay otra implementación. Va DESPUÉS
   *  de `cuitFormato` y lo usan los seis formularios de entidad (cliente,
   *  chofer, proveedor, vendedor, proveedor externo, comprobante externo).
   *
   *  Es uno de DOS validadores de dígito verificador, a propósito: el otro es
   *  `PerfilesFacturacionComponent.cuitConVerificador`, que valida SIEMPRE (los
   *  perfiles no tienen legado) y devuelve `cuitVerificador`. No unificarlos:
   *  con la guarda de `dirty`, los perfiles perderían validación. Éste:
   *  - sólo valida si el control está `dirty`: una entidad cargada hace años
   *    con un CUIT que no pasa el módulo 11 tiene que poder guardarse si nadie
   *    toca el CUIT (si no, no se le podría corregir ni el teléfono);
   *  - sin 11 dígitos no opina: eso lo informa `cuitFormato`, y no hacen falta
   *    dos mensajes para el mismo problema. */
  static cuitDigitoVerificador(control: AbstractControl): ValidationErrors | null {
    if (!control.dirty) return null;
    const cuit = cuitDeTexto(control.value);
    if (cuit === null) return null;
    return cuitValido(cuit) ? null : { cuitDigito: true };
  }

  /** FI1c: fecha de nacimiento 'YYYY-MM-DD' entre 1900 y hoy. Vacío lo
   *  resuelve Validators.required. */
  static fechaNacimientoValida(control: AbstractControl): ValidationErrors | null {
    if (control.value === null || control.value === undefined || control.value === '') return null;
    return errorFechaNacimiento(control.value) ? { fechaNacimiento: true } : null;
  }

  static validarDominio(control: AbstractControl): ValidationErrors | null {
    const dominio = control.value;

    // Expresiones regulares insensibles a mayúsculas/minúsculas (flag "i")
    const formatoViejo = /^[a-zA-Z]{3}[0-9]{3}$/i; // AAA111 o aaa111
    const formatoNuevo = /^[a-zA-Z]{2}[0-9]{3}[a-zA-Z]{2}$/i; // AA111AA o aa111aa

    // Validar contra ambas expresiones
    if (dominio && !formatoViejo.test(dominio) && !formatoNuevo.test(dominio)) {
      return { dominioInvalido: true }; // Error si no cumple con ninguno
    }

    return null; // Sin errores
  }
  



   /* formato2Form = this.fb.group({                             
      dominio: ["", [Validators.required, this.validarFormato2()]],
    });*/
  
    
    
  
   /* validarFormato1(): ValidatorFn {
      return (control: AbstractControl) => {
        const patente = control.value;
        const formato1 = /^[a-zA-Z]{3}\d{3}$/;
        if (formato1.test(patente)) {
          return null; // La patente es válida para formato 1
        } else {
          return { formato1Invalido: true };
        }
      };
    }
  
    validarFormato2(): ValidatorFn {
      return (control: AbstractControl) => {
        const patente = control.value;
        const formato2 = /^[a-zA-Z]{2}\d{3}[a-zA-Z]{2}$/;
        if (formato2.test(patente)) {
          return null; // La patente es válida para formato 2
        } else {
          return { formato2Invalido: true };
        }
      };
    }*/
  }













/* valdominio(): Validator{
  return (control) => {
    const dominio = control.value;
    if ((dominio && !/^[a-zA-Z]{3}[\d]{3}$/.test(dominio) || dominio && !/^[a-zA-Z]{3}[\d]{3}$/.test(dominio))
        return {domio: true} ;     
    } else {

      return null;
      
    }; */



