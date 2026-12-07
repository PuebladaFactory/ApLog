import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { PerfilFacturacionForm } from './perfil-facturacion.util';

/* Casos de los perfiles de facturación (frente tipos de factura, B3) que
 * corren IGUAL en los tres factories (Cliente, Chofer y Proveedor): cada spec
 * llama a `casosPerfilesFacturacion` con su factory. Un solo juego de casos en
 * vez de tres copias; cada factory queda cubierto por separado (si uno deja de
 * llamar a la validación, falla su spec, no el de los otros). */

/** CUIT válidos (dígito verificador correcto) y uno inválido. */
export const CUIT_RI = '30-71234567-1';
export const CUIT_MONO = '20-12345678-6';
export const CUIT_OTRO = '27-33333333-9';
export const CUIT_DV_INVALIDO = '30-71234567-2';

export const fila = (cambios: Partial<PerfilFacturacionForm> = {}): PerfilFacturacionForm => ({
  cuit: CUIT_RI, razonSocial: 'Transportes Sur S.A.', condicionIva: 'responsable_inscripto', ...cambios,
});

/** El caso real: el mismo proveedor factura A con una razón social y C con otra. */
export const DOS_PERFILES: PerfilFacturacionForm[] = [
  fila(),
  fila({ cuit: CUIT_MONO, razonSocial: ' Juan Pérez ', condicionIva: 'monotributo' }),
];

type ConPerfiles = { perfilesFacturacion?: PerfilFacturacion[] };

export interface OperacionesFactory {
  /** Alta con estas filas (el resto de los datos, válidos). */
  crear(perfiles: PerfilFacturacionForm[]): ConPerfiles;
  /** Edición de un documento cuyos perfiles guardados son `guardados`
   *  (`undefined`: documento anterior al frente, sin el campo). */
  editar(guardados: PerfilFacturacion[] | undefined, perfiles: PerfilFacturacionForm[]): ConPerfiles;
}

export function casosPerfilesFacturacion(op: OperacionesFactory): void {

  describe('perfiles de facturación (TF-12)', () => {

    it('sin perfiles es válido y escribe [] (no undefined)', () => {
      expect(op.crear([]).perfilesFacturacion).toEqual([]);
    });

    it('guarda los perfiles normalizados: CUIT como number y razón social recortada', () => {
      expect(op.crear(DOS_PERFILES).perfilesFacturacion).toEqual([
        { cuit: 30712345671, razonSocial: 'Transportes Sur S.A.', condicionIva: 'responsable_inscripto' },
        { cuit: 20123456786, razonSocial: 'Juan Pérez', condicionIva: 'monotributo' },
      ]);
    });

    it('editar un documento sin el campo escribe [] cuando no se cargó ninguno', () => {
      expect(op.editar(undefined, []).perfilesFacturacion).toEqual([]);
    });

    it('editar reemplaza los perfiles guardados por los del formulario (quitar uno)', () => {
      const guardados: PerfilFacturacion[] = [
        { cuit: 30712345671, razonSocial: 'Transportes Sur S.A.', condicionIva: 'responsable_inscripto' },
        { cuit: 20123456786, razonSocial: 'Juan Pérez', condicionIva: 'monotributo' },
      ];
      expect(op.editar(guardados, [fila()]).perfilesFacturacion).toEqual([guardados[0]]);
    });

    describe('reglas (alta y edición)', () => {
      const gestos: [string, (p: PerfilFacturacionForm[]) => ConPerfiles][] = [
        ['alta', p => op.crear(p)],
        ['edición', p => op.editar([], p)],
      ];
      for (const [gesto, aplicar] of gestos) {

        it(`${gesto}: razón social vacía o sólo espacios → rechazo`, () => {
          expect(() => aplicar([fila({ razonSocial: '' })])).toThrowError(/Perfil de facturación 1: falta la razón social/);
          expect(() => aplicar([fila(), fila({ cuit: CUIT_MONO, razonSocial: '   ' })]))
            .toThrowError(/Perfil de facturación 2: falta la razón social/);
        });

        it(`${gesto}: CUIT con dígito verificador inválido, incompleto o vacío → rechazo`, () => {
          expect(() => aplicar([fila({ cuit: CUIT_DV_INVALIDO })])).toThrowError(/el CUIT no es válido/);
          expect(() => aplicar([fila({ cuit: '30-7123456' })])).toThrowError(/el CUIT no es válido/);
          expect(() => aplicar([fila({ cuit: '' })])).toThrowError(/el CUIT no es válido/);
        });

        it(`${gesto}: CUIT repetido dentro de la entidad → rechazo (es la identidad, aunque se tipee distinto)`, () => {
          expect(() => aplicar([fila(), fila({ cuit: '30712345671', razonSocial: 'Otra S.R.L.', condicionIva: 'monotributo' })]))
            .toThrowError(/Perfil de facturación 2: el CUIT 30-71234567-1 está repetido/);
        });

        it(`${gesto}: condición de IVA fuera del catálogo o sin elegir → rechazo`, () => {
          expect(() => aplicar([fila({ condicionIva: 'consumidor_final' as never })]))
            .toThrowError(/condición de IVA inválida/);
          expect(() => aplicar([fila({ condicionIva: '' })])).toThrowError(/condición de IVA inválida/);
        });

        it(`${gesto}: las cuatro condiciones del catálogo y CUIT distintos son válidos`, () => {
          const perfiles = op.crear([
            fila({ condicionIva: 'responsable_inscripto' }),
            fila({ cuit: CUIT_MONO, condicionIva: 'monotributo' }),
            fila({ cuit: CUIT_OTRO, condicionIva: 'exento' }),
            fila({ cuit: '30-70000001-6', condicionIva: 'no_categorizado' }),
          ]).perfilesFacturacion;
          expect(perfiles?.map(p => p.condicionIva)).toEqual(['responsable_inscripto', 'monotributo', 'exento', 'no_categorizado']);
          expect(aplicar([fila(), fila({ cuit: CUIT_MONO })]).perfilesFacturacion?.length).toBe(2);
        });
      }
    });
  });
}
