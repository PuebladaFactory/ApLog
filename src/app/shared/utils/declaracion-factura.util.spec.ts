import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import {
  EntidadesVivas, condicionDeCondFiscal, condicionSugeridaParaPerfil, entidadVivaDelInforme, ofreceBloqueFiscal,
  perfilesDeLaEntidad, preseleccionarPerfil, tipoEsperado,
} from './declaracion-factura.util';
import { cuitDelComprobante, tratamientoIva } from './factura-electronica.util';
import { perfilesConAgregado } from './perfil-facturacion.util';

describe('declaracion-factura.util (B5b)', () => {

  const CUIT_EMISOR = 30712345671;      // dígito verificador válido
  const CUIT_RECEPTOR = 20123456786;    // dígito verificador válido
  const RI = (cuit: number, razonSocial = 'Transportes Sur S.A.'): PerfilFacturacion =>
    ({ cuit, razonSocial, condicionIva: 'responsable_inscripto' });
  const MONO = (cuit: number, razonSocial = 'Juan Pérez'): PerfilFacturacion =>
    ({ cuit, razonSocial, condicionIva: 'monotributo' });

  type LiqRef = Pick<InformeLiqNuevo, 'tipo' | 'entidad'>;
  const liq = (tipo: InformeLiqNuevo['tipo'], id: string): LiqRef =>
    ({ tipo, entidad: { id } }) as unknown as LiqRef;

  describe('tipoEsperado: la letra sale de la condición de IVA, nunca del QR', () => {

    it('perfil Responsable Inscripto → Factura A, aunque el comprobante sea una C', () => {
      const t = tipoEsperado({ perfil: RI(CUIT_EMISOR), perfilesDeLaEntidad: [RI(CUIT_EMISOR)], condFiscal: '', tipoComprobante: 11 });
      expect(t).toEqual({ tipo: 1, origen: 'perfil' });
    });

    it('perfil Monotributista → Factura C, aunque el comprobante sea una A', () => {
      const t = tipoEsperado({ perfil: MONO(CUIT_EMISOR), perfilesDeLaEntidad: [MONO(CUIT_EMISOR)], condFiscal: '', tipoComprobante: 1 });
      expect(t).toEqual({ tipo: 11, origen: 'perfil' });
    });

    it('toma el mismo documento con la letra esperada: Nota de Crédito A, esperada C → Nota de Crédito C', () => {
      expect(tipoEsperado({ perfil: MONO(CUIT_EMISOR), perfilesDeLaEntidad: [MONO(CUIT_EMISOR)], condFiscal: '', tipoComprobante: 3 }).tipo)
        .toBe(13);
      // FCE: Factura de Crédito electrónica MiPyMEs (FCE) C → A
      expect(tipoEsperado({ perfil: RI(CUIT_EMISOR), perfilesDeLaEntidad: [RI(CUIT_EMISOR)], condFiscal: '', tipoComprobante: 211 }).tipo)
        .toBe(201);
    });

    it('sin equivalente con esa letra (Factura de exportación) → la Factura de la letra esperada', () => {
      expect(tipoEsperado({ perfil: RI(CUIT_EMISOR), perfilesDeLaEntidad: [RI(CUIT_EMISOR)], condFiscal: '', tipoComprobante: 19 }).tipo)
        .toBe(1);
    });

    it('si la entidad no tiene perfiles, de su condFiscal (sólo se lee)', () => {
      expect(tipoEsperado({ perfil: null, perfilesDeLaEntidad: [], condFiscal: 'Responsable Inscripto - Factura A', tipoComprobante: 11 }))
        .toEqual({ tipo: 1, origen: 'condFiscal' });
      expect(tipoEsperado({ perfil: null, perfilesDeLaEntidad: [], condFiscal: 'Monotributista - Factura C', tipoComprobante: 1 }))
        .toEqual({ tipo: 11, origen: 'condFiscal' });
    });

    it('con perfiles pero ninguno elegido, condFiscal NO se usa: el tipo del comprobante, sin expectativa', () => {
      const t = tipoEsperado({
        perfil: null, perfilesDeLaEntidad: [RI(CUIT_RECEPTOR)], condFiscal: 'Monotributista - Factura C', tipoComprobante: 1,
      });
      expect(t).toEqual({ tipo: 1, origen: 'comprobante' });
    });

    it('sin perfil ni condFiscal reconocible → el tipo del comprobante (tipoOk trivial, TF-21)', () => {
      expect(tipoEsperado({ perfil: null, perfilesDeLaEntidad: [], condFiscal: '', tipoComprobante: 6 }))
        .toEqual({ tipo: 6, origen: 'comprobante' });
      expect(tipoEsperado({ perfil: null, perfilesDeLaEntidad: [], condFiscal: undefined, tipoComprobante: 6 }))
        .toEqual({ tipo: 6, origen: 'comprobante' });
    });

    it('perfil exento → sin letra esperada: el tipo del comprobante', () => {
      const exento: PerfilFacturacion = { cuit: CUIT_EMISOR, razonSocial: 'Fundación', condicionIva: 'exento' };
      expect(tipoEsperado({ perfil: exento, perfilesDeLaEntidad: [exento], condFiscal: '', tipoComprobante: 6 }))
        .toEqual({ tipo: 6, origen: 'comprobante' });
    });

    it('condicionDeCondFiscal reconoce los textos heredados y nada más', () => {
      expect(condicionDeCondFiscal('Responsable Inscripto - Factura A')).toBe('responsable_inscripto');
      expect(condicionDeCondFiscal('Monotributista - Factura C')).toBe('monotributo');
      expect(condicionDeCondFiscal('')).toBeNull();
      expect(condicionDeCondFiscal(undefined)).toBeNull();
      expect(condicionDeCondFiscal('Elegir Cond. Fiscal')).toBeNull();
    });
  });

  describe('preselección del perfil por CUIT del comprobante', () => {
    const qr = { cuit: CUIT_EMISOR, nroDocRec: CUIT_RECEPTOR };

    it('cliente: por el RECEPTOR', () => {
      const perfiles = [RI(CUIT_EMISOR, 'Emisor'), RI(CUIT_RECEPTOR, 'Receptor')];
      expect(preseleccionarPerfil(perfiles, cuitDelComprobante('cliente', qr))?.razonSocial).toBe('Receptor');
    });

    for (const tipo of ['chofer', 'proveedor'] as const) {
      it(`${tipo}: por el EMISOR`, () => {
        const perfiles = [RI(CUIT_EMISOR, 'Emisor'), RI(CUIT_RECEPTOR, 'Receptor')];
        expect(preseleccionarPerfil(perfiles, cuitDelComprobante(tipo, qr))?.razonSocial).toBe('Emisor');
      });
    }

    it('sin coincidencia → null; un QR sin receptor no matchea nada', () => {
      expect(preseleccionarPerfil([RI(CUIT_RECEPTOR)], String(CUIT_EMISOR))).toBeNull();
      expect(preseleccionarPerfil([RI(CUIT_RECEPTOR)], cuitDelComprobante('cliente', { cuit: CUIT_EMISOR }))).toBeNull();
    });

    // TF-13: la búsqueda es sobre los perfiles de la entidad del informe, nunca global.
    describe('sólo la entidad del informe', () => {
      const vivas: EntidadesVivas = {
        clientes: [{ id: 'c1', perfilesFacturacion: [RI(CUIT_RECEPTOR, 'Perfil del cliente c1')] }],
        choferes: [],
        proveedores: [
          { id: 'p1', condFiscal: 'Monotributista - Factura C', perfilesFacturacion: [] },
          { id: 'p2', perfilesFacturacion: [RI(CUIT_EMISOR, 'Perfil de OTRO proveedor')] },
        ],
      };

      it('un perfil con ese CUIT en otra entidad no se preselecciona', () => {
        const perfiles = perfilesDeLaEntidad(liq('proveedor', 'p1'), vivas);
        expect(perfiles).toEqual([]);
        expect(preseleccionarPerfil(perfiles, String(CUIT_EMISOR))).toBeNull();
      });

      it('mismo id en otro catálogo no cuenta: el informe de proveedor no ve a los clientes', () => {
        expect(perfilesDeLaEntidad(liq('proveedor', 'c1'), vivas)).toEqual([]);
      });

      it('la entidad del informe sí', () => {
        expect(perfilesDeLaEntidad(liq('proveedor', 'p2'), vivas).map(p => p.razonSocial)).toEqual(['Perfil de OTRO proveedor']);
        expect(entidadVivaDelInforme(liq('proveedor', 'p1'), vivas)?.condFiscal).toBe('Monotributista - Factura C');
      });

      it('entidad que no está en memoria → sin perfiles', () => {
        expect(entidadVivaDelInforme(liq('chofer', 'x'), vivas)).toBeNull();
        expect(perfilesDeLaEntidad(liq('chofer', 'x'), vivas)).toEqual([]);
      });
    });
  });

  describe('ofreceBloqueFiscal: conIva y null sí, sinIva no', () => {
    it('conIva (A, B, M, FCE A) → ofrece', () => {
      for (const codigo of [1, 6, 51, 201]) expect(ofreceBloqueFiscal(codigo)).withContext(String(codigo)).toBeTrue();
    });

    it('sinIva (C, exportación, bienes usados) → no ofrece', () => {
      for (const codigo of [11, 211, 19, 30]) expect(ofreceBloqueFiscal(codigo)).withContext(String(codigo)).toBeFalse();
    });

    it('null (código fuera del catálogo) → ofrece: esconderlo cortaría la cuenta por el IVA en silencio', () => {
      expect(tratamientoIva(63)).toBeNull();     // precondición: Liquidación A no está en el catálogo
      expect(ofreceBloqueFiscal(63)).toBeTrue();
      expect(ofreceBloqueFiscal(999)).toBeTrue();
    });
  });

  describe('condicionSugeridaParaPerfil', () => {
    it('A y M → Responsable Inscripto; C → Monotributista; el resto, que elija', () => {
      expect(condicionSugeridaParaPerfil(1)).toBe('responsable_inscripto');
      expect(condicionSugeridaParaPerfil(51)).toBe('responsable_inscripto');
      expect(condicionSugeridaParaPerfil(11)).toBe('monotributo');
      expect(condicionSugeridaParaPerfil(6)).toBe('');
      expect(condicionSugeridaParaPerfil(19)).toBe('');
    });
  });

  describe('perfilesConAgregado (el perfil creado desde la vinculación, TF-13)', () => {
    it('agrega al final sin mutar los actuales, con la razón social recortada', () => {
      const actuales = [RI(CUIT_RECEPTOR)];
      const r = perfilesConAgregado(actuales, { cuit: CUIT_EMISOR, razonSocial: '  Bizers S.R.L. ', condicionIva: 'responsable_inscripto' });
      expect(r.map(p => p.razonSocial)).toEqual(['Transportes Sur S.A.', 'Bizers S.R.L.']);
      expect(actuales.length).toBe(1);
    });

    it('sin perfiles previos (campo ausente) también', () => {
      expect(perfilesConAgregado(undefined, MONO(CUIT_EMISOR)).length).toBe(1);
    });

    it('un CUIT que ya tiene perfil → error con mensaje', () => {
      expect(() => perfilesConAgregado([RI(CUIT_EMISOR)], MONO(CUIT_EMISOR)))
        .toThrowError('Ya hay un perfil de facturación con el CUIT 30-71234567-1.');
    });

    it('las reglas de TF-12 siguen valiendo: sin razón social o con CUIT inválido → error', () => {
      expect(() => perfilesConAgregado([], { cuit: CUIT_EMISOR, razonSocial: ' ', condicionIva: 'monotributo' })).toThrowError(/razón social/);
      expect(() => perfilesConAgregado([], { cuit: 30712345678, razonSocial: 'X', condicionIva: 'monotributo' })).toThrowError(/CUIT/);
    });
  });
});
