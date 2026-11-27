import { TestBed } from '@angular/core/testing';
import { ConfiguracionEmpresaService } from 'src/app/servicios/configuracion/configuracion-empresa.service';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';
import { ETIQUETA_CONDICION_IVA } from 'src/app/shared/utils/datos-empresa.util';
import { DatosEmpresaComponent } from './datos-empresa.component';

/** La condición de IVA de la empresa vs. la de una contraparte (frente
 *  comprobantes y pagos a proveedores externos, B3): el mapa de etiquetas es
 *  el ancho, pero el formulario de la empresa ofrece sólo las suyas. */
describe('DatosEmpresaComponent — condiciones de IVA', () => {
  let componente: DatosEmpresaComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ConfiguracionEmpresaService, useValue: {} },
        { provide: PermisosService, useValue: { puede: () => true } },
      ],
    });
    componente = TestBed.runInInjectionContext(() => new DatosEmpresaComponent());
  });

  it('ofrece exactamente las tres condiciones de CondicionIvaEmpresa, ni una más', () => {
    expect(componente.condiciones.map(([c]) => c).sort())
      .toEqual(['exento', 'monotributo', 'responsable_inscripto']);
  });

  it('no ofrece no_categorizado aunque el mapa de etiquetas lo tenga', () => {
    expect('no_categorizado' in ETIQUETA_CONDICION_IVA).toBeTrue();
    // El tipo ya lo impide (comparar contra 'no_categorizado' no compila);
    // esto lo verifica en ejecución, sobre el valor.
    expect(componente.condiciones.map(([c]) => String(c))).not.toContain('no_categorizado');
  });

  it('cada opción lleva su etiqueta del mapa compartido', () => {
    for (const [c, etiqueta] of componente.condiciones) {
      expect(etiqueta).toBe(ETIQUETA_CONDICION_IVA[c]);
    }
  });
});
