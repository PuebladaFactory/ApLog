import { LectorLegado, patenteNormalizada, telefonoLegado } from './valores-legados.util';

describe('telefonoLegado', () => {
  it('limpio, con separadores o con + inicial: número', () => {
    expect(telefonoLegado('1144445555')).toBe(1144445555);
    expect(telefonoLegado(' (011) 4444-5555 ')).toBe(1144445555);
    expect(telefonoLegado('+54 9 11 4444.5555')).toBe(5491144445555);
    expect(telefonoLegado('02477 155-123456')).toBe(2477155123456);
    expect(telefonoLegado(1144445555)).toBe(1144445555);
  });

  it('vacío: 0', () => {
    for (const v of ['', '   ', '-', '0']) expect(telefonoLegado(v)).toBe(0);
  });

  it('dos números o letras: null, nunca los dígitos juntos ni NaN', () => {
    for (const v of [
      '1144445555 / 1166667777', '1144445555 1166667777', '4444-5555 4444-6666', '4444555 4446666',
      '444555-666777', '11 4444 5555 11 6666 7777', '1144445555 int 3', 'no tiene', '11+44445555',
    ]) {
      expect(telefonoLegado(v)).withContext(v).toBeNull();
    }
  });
});

describe('LectorLegado', () => {
  function crear(data: Record<string, unknown>) {
    const avisos: string[] = [];
    return { avisos, l: new LectorLegado(data, 'choferes/c1 (Prueba)', avisos) };
  }

  it('un campo presente y del tipo esperado no avisa', () => {
    const { l, avisos } = crear({ t: '', b: false, n: null, x: ['a'], tel: '' });
    expect([l.texto('t'), l.booleano('b', true), l.booleanoONulo('n'), l.textos('x'), l.telefono('tel')])
      .toEqual(['', false, null, ['a'], 0]);
    expect(avisos).toEqual([]);
  });

  it('ausente o de otro tipo: valor por defecto y aviso con entidad, campo y valor original', () => {
    const { l, avisos } = crear({ t: 45, tel: 'casa' });
    expect(l.texto('t')).toBe('');
    expect(l.booleano('b', true)).toBeTrue();
    expect(l.telefono('tel')).toBe(0);
    expect(avisos.length).toBe(3);
    expect(avisos[0]).toContain('choferes/c1 (Prueba): t');
    expect(avisos[0]).toContain('45');
    expect(avisos[1]).toContain('b ausente');
    expect(avisos[2]).toContain('"casa"');
  });

  it('opcional: ausente no avisa, de otro tipo sí', () => {
    const { l, avisos } = crear({ b: 3 });
    expect(l.texto('t', true)).toBe('');
    expect(avisos).toEqual([]);
    expect(l.texto('b', true)).toBe('');
    expect(avisos.length).toBe(1);
  });

  it('un elemento que no es del tipo no se copia y se avisa', () => {
    const { l, avisos } = crear({ m: [{ a: 1 }, 'x'], t: ['a', 7] });
    expect(l.mapas('m').map(m => m.posicion)).toEqual([0]);
    expect(l.textos('t')).toEqual(['a']);
    expect(avisos.length).toBe(2);
  });

  it('un campo desconocido se avisa con su ruta', () => {
    const { l, avisos } = crear({ d: { calle: 'x', raro: 1 } });
    l.mapa('d')!.revisarCampos(['calle']);
    expect(avisos.length).toBe(1);
    expect(avisos[0]).toContain('"d.raro"');
  });
});

it('patenteNormalizada: mayúsculas, sin espacios, puntos ni guiones', () => {
  expect(patenteNormalizada(' aa-111.bb ')).toBe('AA111BB');
  expect(patenteNormalizada(null)).toBe('');
});
