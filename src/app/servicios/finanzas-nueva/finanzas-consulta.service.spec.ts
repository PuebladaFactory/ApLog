import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { TipoContraparteFin } from 'src/app/interfaces/movimiento-fin';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { InformeLiqConsultaService } from 'src/app/servicios/informes-liq/informe-liq-consulta.service';
import { FinanzasConsultaService } from './finanzas-consulta.service';

describe('FinanzasConsultaService (B6)', () => {
  let leidos: string[];
  let consultas: string[];
  let porId: Record<string, Record<string, unknown>>;
  let servicio: FinanzasConsultaService;

  beforeEach(() => {
    leidos = [];
    consultas = [];
    porId = {
      choferes: { h1: { datosPersonales: { apellido: 'Pérez', nombre: 'Juan', cuit: 20111111112 }, activo: true } },
      clientes: { c1: { razonSocial: 'Cliente SA', cuit: 30111111118, activo: true } },
      proveedores: { p1: { razonSocial: 'Proveedor SRL', cuit: 30222222229, activo: false } },
      proveedoresExternos: { x1: { nombreComercial: 'YPF', razonSocial: 'YPF S.A.', cuit: 30546689979, activo: true } },
    };
    TestBed.configureTestingModule({
      providers: [
        FinanzasConsultaService,
        {
          provide: DbFirestoreService,
          useValue: {
            getById: async (coleccion: string, id: string) => {
              leidos.push(`${coleccion}/${id}`);
              return porId[coleccion]?.[id] ?? null;
            },
            observarPorCampo: (coleccion: string, campo: string, valor: string) => {
              consultas.push(`${coleccion}.${campo}==${valor}`);
              return of([]);
            },
            observarMayorQue: (coleccion: string, campo: string, valor: number) => {
              consultas.push(`${coleccion}.${campo}>${valor}`);
              return of([
                { id: 'v', estado: 'vigente', valoresFinancieros: { saldo: 10 } },
                { id: 'a', estado: 'anulado', valoresFinancieros: { saldo: 10 } },
              ]);
            },
          },
        },
        { provide: InformeLiqConsultaService, useValue: {} },
      ],
    });
    servicio = TestBed.inject(FinanzasConsultaService);
  });

  describe('obtenerEntidad: mapeo explícito por tipo', () => {

    it('resuelve cada tipo contra su propia colección', async () => {
      expect(await servicio.obtenerEntidad('chofer', 'h1')).toEqual({ nombre: 'Pérez Juan', razonSocial: 'Pérez Juan', cuit: 20111111112, activo: true });
      expect(await servicio.obtenerEntidad('cliente', 'c1')).toEqual({ nombre: 'Cliente SA', razonSocial: 'Cliente SA', cuit: 30111111118, activo: true });
      expect(await servicio.obtenerEntidad('proveedor', 'p1')).toEqual({
        nombre: 'Proveedor SRL', razonSocial: 'Proveedor SRL', cuit: 30222222229, activo: false,
      });
      expect(await servicio.obtenerEntidad('proveedorExterno', 'x1')).toEqual({
        nombre: 'YPF', razonSocial: 'YPF S.A.', cuit: 30546689979, activo: true,
      });
      expect(leidos).toEqual(['choferes/h1', 'clientes/c1', 'proveedores/p1', 'proveedoresExternos/x1']);
    });

    it('null si el documento no existe', async () => {
      expect(await servicio.obtenerEntidad('proveedorExterno', 'nada')).toBeNull();
    });

    it('un tipo desconocido falla visible, sin leer ninguna colección', async () => {
      await expectAsync(servicio.obtenerEntidad('desconocido' as TipoContraparteFin, 'p1'))
        .toBeRejectedWithError(/Tipo de contraparte desconocido: desconocido/);
      expect(leidos).toEqual([]);
    });
  });

  describe('consultas de la cuenta', () => {

    it('los comprobantes abiertos: saldo > 0 sobre un solo campo, y los anulados se descartan en memoria', async () => {
      const abiertos = await firstValueFrom(servicio.observarComprobantesAbiertos());
      expect(consultas).toEqual(['comprobantesExternos.valoresFinancieros.saldo>0']);
      expect(abiertos.map(c => [c.id, c.idComprobante])).toEqual([['v', 'v']]);
    });

    it('la cuenta de un proveedor externo consulta comprobantes y movimientos, no informes', async () => {
      await firstValueFrom(servicio.observarCuentaEntidad('proveedorExterno', 'x1'));
      expect(consultas).toEqual(['comprobantesExternos.entidad.id==x1', 'movimientosFin.entidad.id==x1']);
    });

    it('la cuenta de un cliente consulta informes y movimientos, no comprobantes', async () => {
      await firstValueFrom(servicio.observarCuentaEntidad('cliente', 'c1'));
      expect(consultas).toEqual(['informesLiq.entidad.id==c1', 'movimientosFin.entidad.id==c1']);
    });
  });
});
