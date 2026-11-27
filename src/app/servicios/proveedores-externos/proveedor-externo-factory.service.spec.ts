import { ProveedorExterno } from 'src/app/interfaces/proveedor-externo';
import {
  CategoriaResuelta, ProveedorExternoFactoryService, ProveedorExternoFormData,
} from './proveedor-externo-factory.service';

describe('ProveedorExternoFactoryService', () => {
  const factory = new ProveedorExternoFactoryService();

  // 30-71234567-1: CUIT con dígito verificador válido (módulo 11).
  const CUIT_VALIDO = '30-71234567-1';
  const seguros: CategoriaResuelta = { idCategoria: 'seg', nombre: 'Seguros', activa: true };
  const vieja: CategoriaResuelta = { idCategoria: 'vie', nombre: 'Categoría vieja', activa: false };

  function datos(cambios: Partial<ProveedorExternoFormData> = {}): ProveedorExternoFormData {
    return {
      nombreComercial: '  Destefano ', razonSocial: ' Bizers S.R.L.', cuit: CUIT_VALIDO,
      condicionIva: 'responsable_inscripto', idCategoria: 'seg', periodicidad: 'mensual',
      direccion: { provincia: '', municipio: '', localidad: '', domicilio: '' },
      telefono: ' 1154776234 ', email: '', contacto: '   ', observaciones: '',
      ...cambios,
    };
  }

  describe('construcción', () => {

    it('alta: textos recortados, CUIT numérico, opcionales vacíos en \'\', activo', () => {
      const p = factory.crearProveedorExterno(datos(), seguros);
      expect(p).toEqual({
        idProveedorExterno: '',
        nombreComercial: 'Destefano',
        razonSocial: 'Bizers S.R.L.',
        cuit: 30712345671,
        condicionIva: 'responsable_inscripto',
        idCategoria: 'seg',
        categoria: 'Seguros',
        periodicidad: 'mensual',
        direccion: null,
        telefono: '1154776234',
        email: '',
        contacto: '',
        observaciones: '',
        activo: true,
      });
    });

    it('edición: conserva el id y el activo del original', () => {
      const original: ProveedorExterno = { ...factory.crearProveedorExterno(datos(), seguros), idProveedorExterno: 'p1', activo: false };
      const editado = factory.editarProveedorExterno(original, datos({ nombreComercial: 'Destefano Hnos' }), seguros);
      expect(editado.idProveedorExterno).toBe('p1');
      expect(editado.activo).toBeFalse();
      expect(editado.nombreComercial).toBe('Destefano Hnos');
    });
  });

  describe('snapshot de la categoría (PE-8)', () => {

    it('congela el nombre de la categoría al guardar, junto al id', () => {
      const p = factory.crearProveedorExterno(datos(), seguros);
      expect(p.idCategoria).toBe('seg');
      expect(p.categoria).toBe('Seguros');
    });

    it('al editar, toma el nombre que la categoría tiene en ese momento', () => {
      const original: ProveedorExterno = { ...factory.crearProveedorExterno(datos(), seguros), idProveedorExterno: 'p1' };
      const renombrada: CategoriaResuelta = { ...seguros, nombre: 'Seguros y pólizas' };
      expect(factory.editarProveedorExterno(original, datos(), renombrada).categoria).toBe('Seguros y pólizas');
    });

    it('el snapshot no queda atado al objeto de la categoría', () => {
      const categoria: CategoriaResuelta = { ...seguros };
      const p = factory.crearProveedorExterno(datos(), categoria);
      categoria.nombre = 'Renombrada después';
      expect(p.categoria).toBe('Seguros');
    });
  });

  describe('CUIT opcional', () => {

    it('sin CUIT se crea bien, con cuit null', () => {
      expect(factory.crearProveedorExterno(datos({ cuit: '' }), seguros).cuit).toBeNull();
      expect(factory.crearProveedorExterno(datos({ cuit: '  ' }), seguros).cuit).toBeNull();
    });

    it('un CUIT presente sigue validando el dígito verificador', () => {
      expect(() => factory.crearProveedorExterno(datos({ cuit: '30-71234567-2' }), seguros)).toThrowError(/CUIT/);
      expect(factory.crearProveedorExterno(datos({ cuit: CUIT_VALIDO }), seguros).cuit).toBe(30712345671);
    });

    it('al editar se puede quitar el CUIT', () => {
      const original: ProveedorExterno = { ...factory.crearProveedorExterno(datos(), seguros), idProveedorExterno: 'p1' };
      expect(factory.editarProveedorExterno(original, datos({ cuit: '' }), seguros).cuit).toBeNull();
    });
  });

  describe('dirección (reusa Direccion, opcional)', () => {

    it('sin ningún dato: null', () => {
      expect(factory.crearProveedorExterno(datos(), seguros).direccion).toBeNull();
      expect(factory.crearProveedorExterno(
        datos({ direccion: { provincia: ' ', municipio: '', localidad: '', domicilio: '  ' } }), seguros,
      ).direccion).toBeNull();
    });

    it('parcial: se guarda con lo que hay, recortado, y lo que falta en blanco', () => {
      const p = factory.crearProveedorExterno(
        datos({ direccion: { provincia: ' Buenos Aires ', municipio: '', localidad: '', domicilio: 'Av. Siempre Viva 742 ' } }), seguros,
      );
      expect(p.direccion).toEqual({ provincia: 'Buenos Aires', municipio: '', localidad: '', domicilio: 'Av. Siempre Viva 742' });
    });

    it('completa: se guarda entera', () => {
      const direccion = { provincia: 'Buenos Aires', municipio: 'La Plata', localidad: 'City Bell', domicilio: 'Calle 1 123' };
      expect(factory.crearProveedorExterno(datos({ direccion }), seguros).direccion).toEqual(direccion);
    });
  });

  describe('condición de IVA (CondicionIvaContraparte)', () => {

    it('acepta los cuatro valores de la unión ancha', () => {
      for (const c of ['responsable_inscripto', 'monotributo', 'exento', 'no_categorizado'] as const) {
        expect(factory.crearProveedorExterno(datos({ condicionIva: c }), seguros).condicionIva).toBe(c);
      }
    });

    it('rechaza cualquier otro: el camelCase viejo y consumidor final', () => {
      for (const c of ['responsableInscripto', 'consumidor_final', 'consumidorFinal', '']) {
        const data = { ...datos(), condicionIva: c } as unknown as ProveedorExternoFormData;
        expect(() => factory.crearProveedorExterno(data, seguros)).toThrowError(/IVA/);
      }
    });
  });

  describe('validaciones', () => {

    it('rechaza nombre comercial o razón social vacíos', () => {
      expect(() => factory.crearProveedorExterno(datos({ nombreComercial: '  ' }), seguros)).toThrowError(/nombre comercial/);
      expect(() => factory.crearProveedorExterno(datos({ razonSocial: '' }), seguros)).toThrowError(/razón social/);
    });

    it('rechaza un CUIT con dígito verificador incorrecto o incompleto', () => {
      expect(() => factory.crearProveedorExterno(datos({ cuit: '30-71234567-2' }), seguros)).toThrowError(/CUIT/);
      expect(() => factory.crearProveedorExterno(datos({ cuit: '30-7111111' }), seguros)).toThrowError(/CUIT/);
    });

    it('rechaza una categoría que no existe o que no es la elegida', () => {
      expect(() => factory.crearProveedorExterno(datos(), undefined)).toThrowError(/no existe/);
      expect(() => factory.crearProveedorExterno(datos({ idCategoria: 'otra' }), seguros)).toThrowError(/no existe/);
      expect(() => factory.crearProveedorExterno(datos({ idCategoria: '' }), seguros)).toThrowError(/Falta la categoría/);
    });

    it('una categoría desactivada no se puede elegir en un alta', () => {
      expect(() => factory.crearProveedorExterno(datos({ idCategoria: 'vie' }), vieja)).toThrowError(/desactivada/);
    });

    it('al editar, se conserva la categoría propia aunque esté desactivada, pero no se puede pasar a otra desactivada', () => {
      const conVieja: ProveedorExterno = { ...factory.crearProveedorExterno(datos(), seguros), idProveedorExterno: 'p1', idCategoria: 'vie' };
      expect(factory.editarProveedorExterno(conVieja, datos({ idCategoria: 'vie' }), vieja).categoria).toBe('Categoría vieja');
      const conSeguros: ProveedorExterno = { ...factory.crearProveedorExterno(datos(), seguros), idProveedorExterno: 'p2' };
      expect(() => factory.editarProveedorExterno(conSeguros, datos({ idCategoria: 'vie' }), vieja)).toThrowError(/desactivada/);
    });

    it('rechaza un email mal formado; vacío está permitido', () => {
      expect(() => factory.crearProveedorExterno(datos({ email: 'sin-arroba' }), seguros)).toThrowError(/email/);
      expect(factory.crearProveedorExterno(datos({ email: ' a@b.com ' }), seguros).email).toBe('a@b.com');
    });
  });
});
