import { FormBuilder } from '@angular/forms';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { BehaviorSubject } from 'rxjs';
import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { LineaImpuesto } from 'src/app/interfaces/valores-fiscales';
import { ConId } from 'src/app/interfaces/conId';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { ComprobanteExternoFactoryService } from 'src/app/servicios/comprobantes-externos/comprobante-externo-factory.service';
import { ComprobanteExternoService } from 'src/app/servicios/comprobantes-externos/comprobante-externo.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import { ComprobanteExternoAltaComponent, ModoComprobanteExterno } from './comprobante-externo-alta.component';

/** El componente se instancia directo (sin TestBed ni template): todo lo que
 *  se prueba acá es la lógica de la clase sobre el FormGroup. La de armado
 *  pura vive en comprobante-externo-form.util y tiene su propio spec. */
describe('ComprobanteExternoAltaComponent', () => {

  const proveedores = [
    { idProveedorExterno: 'ypf', nombreComercial: 'YPF Ruta 8', razonSocial: 'YPF S.A.', cuit: 30546689979,
      idCategoria: 'com', periodicidad: 'eventual', activo: true },
    { idProveedorExterno: 'biz', nombreComercial: 'Destefano', razonSocial: 'Bizers S.R.L.', cuit: 30709357847,
      idCategoria: 'seg', periodicidad: 'mensual', activo: true },
    { idProveedorExterno: 'pan', nombreComercial: 'Axion', razonSocial: 'PAN AMERICAN ENERGY SL S.ARG', cuit: 30695542476,
      idCategoria: 'com', periodicidad: 'eventual', activo: true },
    { idProveedorExterno: 'viejo', nombreComercial: 'Inactivo', razonSocial: 'X', cuit: null,
      idCategoria: 'com', periodicidad: 'eventual', activo: false },
  ];
  const categorias = [
    { idCategoria: 'com', nombre: 'Combustible', activa: true, orden: 0 },
    { idCategoria: 'seg', nombre: 'Seguros', activa: true, orden: 1 },
  ];

  const proveedorService = {
    proveedores$: new BehaviorSubject(proveedores),
    getProveedoresExternosActuales: () => proveedores,
    getProveedorExternoPorId: (id: string) => proveedores.find(p => p.idProveedorExterno === id),
  };
  const categoriaService = {
    categorias$: new BehaviorSubject(categorias),
    getCategoriasActivas: () => categorias.filter(c => c.activa),
  };
  const choferService = { getVehiculosActuales: () => [{ idVehiculo: 'v1', dominio: 'AB123CD' }] };

  function crear(modo: ModoComprobanteExterno = 'alta', item: ConId<ComprobanteExterno> | null = null): ComprobanteExternoAltaComponent {
    const c = new ComprobanteExternoAltaComponent(
      new FormBuilder(),
      {} as NgbActiveModal,
      {} as ComprobanteExternoService,
      proveedorService as unknown as ProveedorExternoService,
      categoriaService as unknown as CategoriaComprobanteService,
      choferService as unknown as ChoferService,
    );
    c.fromParent = { modo, item };
    c.ngOnInit();
    return c;
  }

  /** Un comprobante guardado, armado con el factory real. */
  function guardado(cambios: Partial<ComprobanteExterno> = {}): ConId<ComprobanteExterno> {
    const c = crear();
    llenar(c, { neto: 100, impuestos: [{ tipo: 'iva', detalle: '', alicuota: 21, importe: 21 }], total: 121 });
    const comprobante = new ComprobanteExternoFactoryService().crearComprobante(c.armarDatos(), {
      entidad: { idProveedorExterno: 'ypf', nombreComercial: 'YPF Ruta 8', activo: true },
      categoria: { idCategoria: 'com', nombre: 'Combustible', activa: true },
      vehiculo: null,
    }, 'admin@x.com');
    c.ngOnDestroy();
    return { ...comprobante, id: 'c1', idComprobante: 'c1', ...cambios };
  }

  /** Carga en el formulario lo que un usuario tipearía de una factura A. Sin
   *  identidad, una de prueba (no la de ninguna factura real). */
  function llenar(
    c: ComprobanteExternoAltaComponent,
    valores: { neto: number; impuestos: LineaImpuesto[]; total: number },
    identidad: { idEntidad?: string; puntoVenta?: string; numero?: string; fecha?: string } = {},
  ): void {
    c.form.patchValue({
      tipoComprobante: 'factura', letra: 'A',
      puntoVenta: identidad.puntoVenta ?? '00001', numero: identidad.numero ?? '00000001',
      fecha: identidad.fecha ?? '2026-12-02',
    });
    c.form.get('idEntidad')!.setValue(identidad.idEntidad ?? 'ypf');
    c.form.patchValue({ neto: valores.neto, total: valores.total });
    valores.impuestos.forEach((l, i) => {
      c.agregarLinea();
      c.impuestos.at(i).patchValue(l);
    });
  }

  describe('identificación según el tipo de comprobante', () => {

    it('factura: letra, punto de venta y número obligatorios, en dígitos', () => {
      const c = crear();
      c.form.patchValue({ letra: null, puntoVenta: '', numero: '' });
      expect(c.form.get('letra')!.hasError('required')).toBeTrue();
      expect(c.form.get('puntoVenta')!.hasError('required')).toBeTrue();
      c.form.patchValue({ puntoVenta: '000003', numero: 'A-00003-00010167' });
      expect(c.form.get('puntoVenta')!.hasError('pattern')).toBeTrue();
      expect(c.form.get('numero')!.hasError('pattern')).toBeTrue();
    });

    it('sin comprobante: la letra se vacía y se deshabilita; punto de venta y número pasan a opcionales', () => {
      const c = crear();
      c.form.get('tipoComprobante')!.setValue('sinComprobante');
      expect(c.form.get('letra')!.disabled).toBeTrue();
      expect(c.form.get('letra')!.value).toBeNull();
      c.form.patchValue({ puntoVenta: '', numero: '' });
      expect(c.form.get('puntoVenta')!.valid).toBeTrue();
      expect(c.form.get('numero')!.valid).toBeTrue();
      // Volver a factura la vuelve a pedir.
      c.form.get('tipoComprobante')!.setValue('factura');
      expect(c.form.get('letra')!.enabled).toBeTrue();
      expect(c.form.get('letra')!.hasError('required')).toBeTrue();
    });

    it('recibo: punto de venta sin número se marca en el formulario, sin esperar al guardado', () => {
      const c = crear();
      c.form.get('tipoComprobante')!.setValue('recibo');
      c.form.patchValue({ puntoVenta: '0001', numero: '' });
      expect(c.form.hasError('puntoVentaSinNumero')).toBeTrue();
      c.form.patchValue({ numero: '123' });
      expect(c.form.hasError('puntoVentaSinNumero')).toBeFalse();
    });
  });

  describe('valores por defecto', () => {

    it('el período se propone desde la fecha y la sigue, salvo que el usuario lo haya cambiado', () => {
      const c = crear();
      c.form.get('fecha')!.setValue('2026-12-02');
      expect(c.form.get('periodo')!.value).toBe('2026-12');
      c.form.get('periodo')!.setValue('2026-11');
      c.form.get('fecha')!.setValue('2026-12-05');
      expect(c.form.get('periodo')!.value).toBe('2026-11');
    });

    it('al elegir el proveedor: razón social y CUIT editables, su categoría y la naturaleza por periodicidad', () => {
      const c = crear();
      c.form.get('idEntidad')!.setValue('biz');
      expect(c.form.get('razonSocial')!.value).toBe('Bizers S.R.L.');
      expect(c.form.get('razonSocial')!.enabled).toBeTrue();
      expect(c.form.get('idCategoria')!.value).toBe('seg');
      expect(c.form.get('naturaleza')!.value).toBe('abono');
      c.form.get('idEntidad')!.setValue('ypf');
      expect(c.form.get('cuit')!.value).toBe('30-54668997-9');
      expect(c.form.get('naturaleza')!.value).toBe('eventual');
    });

    it('sentido: nota de crédito propone ingreso, sigue editable, y volver a factura propone egreso', () => {
      const c = crear();
      const sentido = c.form.get('sentido')!;
      c.form.get('tipoComprobante')!.setValue('notaCredito');
      expect(sentido.value).toBe('ingreso');
      expect(sentido.enabled).toBeTrue();
      sentido.setValue('egreso');      // el caso raro: el usuario lo corrige
      c.form.get('tipoComprobante')!.setValue('notaDebito');
      expect(sentido.value).toBe('egreso');
      c.form.get('tipoComprobante')!.setValue('notaCredito');
      expect(sentido.value).toBe('ingreso');
      c.form.get('tipoComprobante')!.setValue('factura');
      expect(sentido.value).toBe('egreso');
      // La nota de débito sola no lo cambia.
      c.form.get('tipoComprobante')!.setValue('notaDebito');
      expect(sentido.value).toBe('egreso');
    });

    it('con importes aplicados el sentido está bloqueado: cambiar a nota de crédito no lo toca', () => {
      const c = crear('edicion', guardado({ valoresFinancieros: { total: 121, totalPagado: 21, totalAjustado: 0, saldo: 100 } }));
      c.form.get('tipoComprobante')!.setValue('notaCredito');
      expect(c.form.get('sentido')!.value).toBe('egreso');
    });

    it('el sentido arranca en egreso, y el proveedor inactivo no se ofrece', () => {
      const c = crear();
      expect(c.form.get('sentido')!.value).toBe('egreso');
      expect(c.proveedores.map(p => p.id)).not.toContain('viejo');
    });
  });

  describe('líneas de impuesto', () => {

    it('IVA exige una alícuota del select; ITC no lleva; al pasar a IVA una alícuota fuera del juego se vacía', () => {
      const c = crear();
      c.agregarLinea();
      const linea = c.impuestos.at(0);
      expect(c.modoAlicuotaDe(0)).toBe('select');
      expect(linea.get('alicuota')!.hasError('required')).toBeTrue();
      linea.patchValue({ tipo: 'itc' });
      expect(linea.get('alicuota')!.disabled).toBeTrue();
      linea.patchValue({ tipo: 'percepcionIibb', alicuota: 3 });
      expect(linea.get('alicuota')!.valid).toBeTrue();
      linea.patchValue({ tipo: 'iva' });
      expect(linea.get('alicuota')!.value).toBeNull();
    });

    it('alícuota de IVA que no es la de la aritmética: avisa, pero no bloquea el guardado', () => {
      const c = crear();
      llenar(c, { neto: 1000, impuestos: [{ tipo: 'iva', detalle: '', alicuota: 10.5, importe: 210 }], total: 1210 });
      expect(c.avisoIva).toMatch(/da 21 %, no 10,5 %/);
      expect(c.form.valid).toBeTrue();
      expect(c.cuadre.cierra).toBeTrue();
      c.impuestos.at(0).patchValue({ alicuota: 21 });
      expect(c.avisoIva).toBeNull();
    });

    it('se agregan y se quitan líneas', () => {
      const c = crear();
      c.agregarLinea();
      c.agregarLinea();
      expect(c.impuestos.length).toBe(2);
      c.quitarLinea(0);
      expect(c.impuestos.length).toBe(1);
    });

    it('la suma y la diferencia en vivo, contra el total tipeado', () => {
      const c = crear();
      llenar(c, { neto: 100, impuestos: [{ tipo: 'iva', detalle: '', alicuota: 21, importe: 21 }], total: 130 });
      expect(c.cuadre.suma).toBe(121);
      expect(c.cuadre.diferencia).toBe(9);
      expect(c.armarDatos().valores.total).toBe(130);
    });
  });

  describe('edición con importes aplicados (guardas de B4a)', () => {

    const bloqueables = ['idEntidad', 'sentido', 'neto', 'impuestos', 'total'];

    it('con un pago aplicado: importes, proveedor y sentido deshabilitados, con el motivo', () => {
      const c = crear('edicion', guardado({
        valoresFinancieros: { total: 121, totalPagado: 21, totalAjustado: 0, saldo: 100 }, estadoFinanciero: 'parcial',
      }));
      expect(c.bloqueadoPorImportes).toBeTrue();
      for (const control of bloqueables) expect(c.form.get(control)!.disabled).withContext(control).toBeTrue();
      expect(c.impuestos.at(0).get('importe')!.disabled).toBeTrue();
      expect(c.puedeEditarLineas).toBeFalse();
      // El resto se edita, y lo bloqueado viaja igual (getRawValue).
      expect(c.form.get('observaciones')!.enabled).toBeTrue();
      expect(c.form.get('razonSocial')!.enabled).toBeTrue();
      expect(c.armarDatos().valores.total).toBe(121);
      expect(c.armarDatos().idEntidad).toBe('ypf');
    });

    it('con un ajuste aplicado, igual', () => {
      const c = crear('edicion', guardado({ valoresFinancieros: { total: 121, totalPagado: 0, totalAjustado: 1, saldo: 120 } }));
      for (const control of bloqueables) expect(c.form.get(control)!.disabled).withContext(control).toBeTrue();
    });

    it('sin importes aplicados, todo se edita', () => {
      const c = crear('edicion', guardado());
      expect(c.bloqueadoPorImportes).toBeFalse();
      for (const control of bloqueables) expect(c.form.get(control)!.enabled).withContext(control).toBeTrue();
    });
  });

  describe('edición y vista', () => {

    it('carga el comprobante sin pisarlo con los defaults del proveedor, y muestra los snapshots en los selects', () => {
      const c = crear('edicion', guardado({
        entidad: { id: 'ypf', nombreComercial: 'YPF (como se llamaba)', razonSocial: 'Otra S.A.', cuit: null },
        categoria: 'Combustible viejo', idVehiculo: 'v9', vehiculo: 'ZZ999ZZ',
      }));
      expect(c.form.get('razonSocial')!.value).toBe('Otra S.A.');
      expect(c.proveedores.find(p => p.id === 'ypf')!.etiqueta).toBe('YPF (como se llamaba)');
      expect(c.categorias.find(x => x.id === 'com')!.etiqueta).toBe('Combustible viejo');
      expect(c.vehiculos.find(v => v.id === 'v9')!.etiqueta).toBe('ZZ999ZZ (dado de baja)');
      expect(c.impuestos.length).toBe(1);
    });

    it('vista: el formulario entero deshabilitado', () => {
      const c = crear('vista', guardado());
      expect(c.form.disabled).toBeTrue();
      expect(c.puedeEditarLineas).toBeFalse();
    });
  });

  // -------------------------------------------------------------------------
  // Las tres facturas reales del cliente (§5.1), tipeadas en el formulario y
  // pasadas por el factory real: si alguna no se pudiera cargar con esta
  // pantalla, falla acá.
  // -------------------------------------------------------------------------
  describe('las tres facturas reales se cargan con el formulario', () => {

    const linea = (tipo: LineaImpuesto['tipo'], importe: number, alicuota: number | null = null, detalle = ''): LineaImpuesto =>
      ({ tipo, detalle, alicuota, importe });

    // Todo sale de los PDFs de las facturas: identidad, fechas, razón social,
    // CUIT e importes. El período: Bizers lo declara ("MED Nov 2026"); en YPF y
    // Pan American no figura, y el que propone el formulario (el mes de la fecha)
    // es el que se carga.
    const facturas = [
      {
        nombre: 'YPF', idEntidad: 'ypf', razonSocial: 'YPF S.A.', cuit: '30-54668997-9',
        puntoVenta: '1420', numero: '00395653', fecha: '2026-10-31', periodo: '2026-10', vencimiento: '2026-11-16',
        valores: {
          neto: 22628.85,
          impuestos: [linea('iva', 4752.05, 21), linea('percepcionIva', 678.87, 3), linea('percepcionIibb', 678.87, 3, 'Capital Federal')],
          total: 28738.64,
        },
      },
      {
        nombre: 'Bizers', idEntidad: 'biz', razonSocial: 'Bizers S.R.L.', cuit: '30-70935784-7',
        puntoVenta: '00003', numero: '00010167', fecha: '2026-11-02', periodo: '2026-11', vencimiento: '2026-11-16',
        valores: { neto: 468000, impuestos: [linea('iva', 23400, 5)], total: 491400 },
      },
      {
        nombre: 'Pan American', idEntidad: 'pan', razonSocial: 'PAN AMERICAN ENERGY SL S.ARG', cuit: '30-69554247-6',
        puntoVenta: '8813', numero: '00012233', fecha: '2026-11-10', periodo: '2026-11', vencimiento: '2026-11-17',
        valores: {
          neto: 237891.45,
          impuestos: [
            linea('iva', 49957.20, 21), linea('percepcionIibb', 2378.91, 1, 'Mendoza'), linea('percepcionIva', 7136.74),
            linea('itc', 38966.86), linea('co2', 4441.25),
          ],
          total: 340772.41,
        },
      },
    ];

    for (const f of facturas) {
      it(`${f.nombre} (A ${f.puntoVenta}-${f.numero}): el formulario es válido, cuadra en vivo y el factory la acepta tal cual`, () => {
        const c = crear();
        llenar(c, f.valores, { idEntidad: f.idEntidad, puntoVenta: f.puntoVenta, numero: f.numero, fecha: f.fecha });
        // Razón social y CUIT precargados desde el proveedor coinciden con los de la factura.
        expect([c.form.get('razonSocial')!.value, c.form.get('cuit')!.value]).toEqual([f.razonSocial, f.cuit]);
        // Las tres fechas: la del comprobante, el período propuesto desde ella, y el vencimiento.
        expect(c.form.get('periodo')!.value).toBe(f.periodo);
        c.form.patchValue({ vencimiento: f.vencimiento });
        expect(c.form.valid).withContext(JSON.stringify(c.form.errors)).toBeTrue();
        expect(c.cuadre.cierra).toBeTrue();
        expect(c.avisoIva).toBeNull();
        const p = proveedores.find(x => x.idProveedorExterno === f.idEntidad)!;
        const comprobante = new ComprobanteExternoFactoryService().crearComprobante(c.armarDatos(), {
          entidad: p,
          categoria: { ...categorias.find(x => x.idCategoria === p.idCategoria)!, activa: true },
          vehiculo: null,
        }, 'admin@x.com');
        expect(comprobante.valores).toEqual(f.valores);
        expect([comprobante.puntoVenta, comprobante.numero]).toEqual([f.puntoVenta, f.numero]);
        expect([comprobante.fecha, comprobante.periodo, comprobante.vencimiento]).toEqual([f.fecha, f.periodo, f.vencimiento]);
        expect(comprobante.entidad.razonSocial).toBe(p.razonSocial);
        c.ngOnDestroy();
      });
    }
  });
});
