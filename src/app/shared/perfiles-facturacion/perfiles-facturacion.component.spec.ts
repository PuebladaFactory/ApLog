import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { CuitFormatDirective } from 'src/app/shared/directives/cuit-format.directive';
import { PerfilesFacturacionArray, PerfilesFacturacionComponent } from './perfiles-facturacion.component';

/** Host mínimo: el FormArray vive dentro del `form` de la entidad, como en
 *  ClienteAltaComponent, ChoferesAltaComponent y ProveedoresAltaComponent. */
@Component({
  template: `<app-perfiles-facturacion [perfiles]="perfiles"></app-perfiles-facturacion>`,
  standalone: false,
})
class HostComponent {
  form = new FormGroup({ perfilesFacturacion: PerfilesFacturacionComponent.crearArray() });
  get perfiles(): PerfilesFacturacionArray {
    return this.form.get('perfilesFacturacion') as PerfilesFacturacionArray;
  }
}

describe('PerfilesFacturacionComponent', () => {

  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const el = () => fixture.nativeElement as HTMLElement;
  const botones = (texto: string) =>
    Array.from(el().querySelectorAll('button')).filter(b => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(texto));

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ReactiveFormsModule],
      declarations: [HostComponent, PerfilesFacturacionComponent, CuitFormatDirective],
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('sin perfiles: el array vacío es válido y lo dice', () => {
    expect(host.form.valid).toBeTrue();
    expect(el().textContent).toContain('Sin perfiles de facturación.');
  });

  it('cargar, agregar y quitar filas; valores() devuelve las filas del formulario', () => {
    PerfilesFacturacionComponent.cargar(host.perfiles, [
      { cuit: 30712345671, razonSocial: 'Transportes Sur S.A.', condicionIva: 'responsable_inscripto' },
    ]);
    fixture.detectChanges();
    expect(el().querySelectorAll('input[formcontrolname="cuit"]').length).toBe(1);
    expect(PerfilesFacturacionComponent.valores(host.perfiles)).toEqual([
      { cuit: '30-71234567-1', razonSocial: 'Transportes Sur S.A.', condicionIva: 'responsable_inscripto' },
    ]);

    botones('Agregar perfil')[0].click();
    fixture.detectChanges();
    expect(host.perfiles.length).toBe(2);
    expect(host.form.valid).toBeFalse();   // la fila nueva está vacía

    botones('Quitar el perfil 2')[0].click();
    fixture.detectChanges();
    expect(host.perfiles.length).toBe(1);
    expect(host.form.valid).toBeTrue();
  });

  it('modo vista: form.disable() deshabilita las filas y esconde agregar y quitar', () => {
    PerfilesFacturacionComponent.cargar(host.perfiles, [
      { cuit: 30712345671, razonSocial: 'Transportes Sur S.A.', condicionIva: 'responsable_inscripto' },
    ]);
    host.form.disable();
    fixture.detectChanges();
    expect(botones('Agregar perfil').length).toBe(0);
    expect(botones('Quitar').length).toBe(0);
    expect((el().querySelector('input[formcontrolname="cuit"]') as HTMLInputElement).disabled).toBeTrue();
    // Con la fila deshabilitada, valores() la sigue devolviendo.
    expect(PerfilesFacturacionComponent.valores(host.perfiles).length).toBe(1);
  });

  it('aviso en vivo: dígito verificador y CUIT repetido', () => {
    host.perfiles.push(PerfilesFacturacionComponent.crearFila());
    const cuit = host.perfiles.at(0).controls.cuit;
    cuit.setValue('30-71234567-2');
    expect(cuit.hasError('cuitVerificador')).toBeTrue();
    cuit.setValue('30-71234567-1');
    expect(cuit.valid).toBeTrue();

    host.perfiles.push(PerfilesFacturacionComponent.crearFila());
    host.perfiles.at(1).controls.cuit.setValue('30-71234567-1');
    fixture.detectChanges();
    expect(host.perfiles.hasError('cuitRepetido')).toBeTrue();
    expect(el().textContent).toContain('Hay dos perfiles con el mismo CUIT');
  });
});
