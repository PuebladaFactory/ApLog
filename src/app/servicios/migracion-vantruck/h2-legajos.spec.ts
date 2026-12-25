import { LegajoDoc, TITULOS_LEGACY } from './h2-legajos.util';
import { prepararLegajos } from './h2-legajos.service';
import { prepararArchivos } from './h9-archivos.service';
import { COLECCION_ARCHIVOS } from './h9-archivos.util';
import {
  aplicar, ArchivosDoble, base, Base, cargarMapeo, Doc, documentacion, imagen, legajo, lector, URL_BASE,
} from './h9-h2-legajos.fixtures';
import { problemasDelPlan } from './validacion-plan.util';

const HOY = '2026-12-25';
const LICENCIA_ID = encodeURIComponent('legajos/ch1/lic.pdf');

/** Cambia la base, corre H9 de verdad (con dobles), aplica `despues` y prepara H2. */
async function plan(cambiar: (b: Base, a: ArchivosDoble) => void = () => {}, despues: (b: Base) => void = () => {}) {
  const b = base();
  const archivos = new ArchivosDoble();
  cambiar(b, archivos);
  const h9 = await prepararArchivos(lector(b), cargarMapeo, archivos);
  const previo = await h9.trabajoPrevio?.({ alAvanzar: () => {}, renovarSesion: () => {} });
  aplicar(b, [...h9.escrituras, ...(previo?.escrituras ?? [])]);
  despues(b);
  const p = await prepararLegajos(lector(b), cargarMapeo, HOY);
  const doc = (id: string) => p.escrituras.find(e => e.coleccion === 'legajos' && e.id === id)?.data as LegajoDoc;
  return { b, archivos, p, doc };
}

/** Lo que avisa la base sana: el legajo que se elimina. */
const AVISO_ELIMINADO = jasmine.stringMatching(/^legajos\/l4: .*Se elimina, con 1 entradas/);

describe('H2 — legajos al modelo nuevo', () => {
  it('el caso sano: conteos, modos y ningún bloqueo', async () => {
    const { p } = await plan();
    expect(p.bloqueos).toEqual([]);
    expect(p.avisos as unknown[]).toEqual([AVISO_ELIMINADO]);
    expect(problemasDelPlan(p.escrituras)).toEqual([]);
    expect(p.conteos).toEqual({
      legajos: 3, legajosDeRecreados: 1, legajosEliminados: 1, choferesSinLegajo: 0,
      legajosConDocumentacion: 2, legajosSinDocumentacion: 1,
      entradas: 3, entradasVacias: 0, conVencimiento: 2, sinVencimiento: 1,
      estado_enFecha: 1, estado_porVencer: 0, estado_vencido: 1, estado_sinVto: 1,
      imagenesDeStorage: 4, imagenesEnCloudinary: 0, categoriasCreadas: 13, categoriasExistentes: 0,
    });
  });

  it('la forma exacta del legajo: sin campos viejos, con las URL de Storage', async () => {
    const { archivos, doc } = await plan();
    const urlDni = await archivos.urlDescarga('legajos/ch1/dni 1.jpg');
    expect(doc('l1')).toEqual({
      idChofer: 'ch1',
      documentacion: [
        {
          idCategoria: 'mig_categoria_dni', titulo: 'DNI', fechaVto: null, estado: 'sinVto',
          imagenes: [{ nombre: 'frente', url: urlDni }, { nombre: 'dorso', url: urlDni }],
        },
        {
          idCategoria: 'mig_categoria_licencia', titulo: 'Licencia', fechaVto: '2027-06-30', estado: 'enFecha',
          imagenes: [{ nombre: 'lic.pdf', url: await archivos.urlDescarga('legajos/ch1/lic.pdf') }],
        },
      ],
      visible: true,
    });
    expect(doc('l2')).toEqual({ idChofer: 'ch2', documentacion: [], visible: false });
  });

  it('el de un chofer recreado queda no visible', async () => {
    const { doc } = await plan();
    expect(doc('l3')).toEqual(jasmine.objectContaining({ idChofer: 'mig_chofer_2900', visible: false }));
  });

  it('el que no resuelve se elimina', async () => {
    const { p } = await plan();
    expect(p.escrituras.filter(e => e.modo === 'eliminar')).toEqual([
      { coleccion: 'legajos', id: 'l4', data: null, modo: 'eliminar' },
    ]);
  });

  it('lo aplicado verifica bien, y un segundo H2 se frena', async () => {
    const { b, p } = await plan();
    aplicar(b, p.escrituras);
    expect(await p.verificar()).toEqual([]);
    expect(Object.keys(b['legajos']).sort()).toEqual(['l1', 'l2', 'l3']);
    const otra = await prepararLegajos(lector(b), cargarMapeo, HOY);
    expect(otra.bloqueos).toEqual([jasmine.stringContaining('ya parecen migrados')]);
    expect(otra.escrituras).toEqual([]);
  });

  describe('categorías', () => {
    const categorias = (p: { escrituras: { coleccion: string; id: string; data: unknown; modo: string }[] }) =>
      p.escrituras.filter(e => e.coleccion === 'categoriasDocumentacion');

    it('crea las 13 en orden, activas', async () => {
      const { p } = await plan();
      expect(categorias(p).map(e => e.data as Doc)).toEqual(
        TITULOS_LEGACY.map((nombre, orden) => ({ nombre, activa: true, orden })));
      expect(categorias(p)[5].id).toBe('mig_categoria_art_acc_personales');
      expect(categorias(p).every(e => e.modo === 'crear')).toBeTrue();
    });

    it('usa la que ya existe, y las nuevas siguen su orden', async () => {
      const { p, doc } = await plan(b => {
        b['categoriasDocumentacion']['cat9'] = { nombre: ' licencia ', activa: true, orden: 7 };
      });
      expect(p.conteos).toEqual(jasmine.objectContaining({ categoriasCreadas: 12, categoriasExistentes: 1 }));
      expect(doc('l1').documentacion[1]).toEqual(jasmine.objectContaining({ idCategoria: 'cat9', titulo: 'Licencia' }));
      expect((categorias(p)[0].data as Doc)['orden']).toBe(8);
    });

    it('el cruce ignora mayúsculas, tildes y espacios; el título queda como estaba', async () => {
      const { p, doc } = await plan(b => {
        b['legajos']['l2'] = legajo(2002, [documentacion(' TITULO', null), documentacion('cédula', null), documentacion('Libreta  sanitaria', null)]);
      });
      expect(p.bloqueos).toEqual([]);
      expect(doc('l2').documentacion.map(d => [d.idCategoria, d.titulo])).toEqual([
        ['mig_categoria_titulo', ' TITULO'], ['mig_categoria_cedula', 'cédula'],
        ['mig_categoria_libreta_sanitaria', 'Libreta  sanitaria'],
      ]);
    });
  });

  describe('la entrada vacía', () => {
    const casos: [string, Doc][] = [
      ['título null', { titulo: null, fechaVto: null, imagenes: [] }],
      ['título ausente, sin los otros campos', {}],
      ['título en blanco y fecha de texto vacío', { titulo: '  ', fechaVto: '', imagenes: null }],
      ['sinVto falso: no es un dato', { titulo: null, fechaVto: null, sinVto: false, imagenes: [] }],
    ];
    for (const [caso, vacia] of casos) {
      it(`se descarta con aviso y conteo: ${caso}`, async () => {
        const { b, p, doc } = await plan(x => { x['legajos']['l2'] = legajo(2002, [vacia, documentacion('DNI', null)]); });
        expect(p.bloqueos).toEqual([]);
        expect(doc('l2').documentacion.map(d => d.titulo)).toEqual(['DNI']);
        expect(p.conteos).toEqual(jasmine.objectContaining({ entradas: 4, entradasVacias: 1, sinVencimiento: 2 }));
        const propios = p.avisos.filter(a => a.startsWith('legajos/l2'));
        expect(propios).toEqual([jasmine.stringMatching(/documentacion\[0\] no tiene título, imágenes ni fecha .*Se descarta/) as unknown as string]);
        aplicar(b, p.escrituras);
        expect(await p.verificar()).toEqual([]);
      });
    }

    it('un legajo con sólo una vacía queda sin documentación', async () => {
      const { p, doc } = await plan(b => { b['legajos']['l2'] = legajo(2002, [{ titulo: null }]); });
      expect(doc('l2').documentacion).toEqual([]);
      expect(p.conteos).toEqual(jasmine.objectContaining({ legajosConDocumentacion: 2, legajosSinDocumentacion: 1 }));
    });

    const conDato: [string, Doc][] = [
      ['fecha', { titulo: null, fechaVto: '2027-01-01', sinVto: false, imagenes: [] }],
      ['imágenes', { titulo: null, fechaVto: null, sinVto: true, imagenes: [imagen('suelta.jpg')] }],
    ];
    for (const [dato, entrada] of conDato) {
      it(`sin título pero con ${dato}: bloqueo`, async () => {
        const { p } = await plan(b => { b['legajos']['l2'] = legajo(2002, [entrada]); });
        expect(p.bloqueos).toEqual(['Título de documentación desconocido: "", en 1 entradas.']);
        expect(p.conteos['entradasVacias']).toBe(0);
      });
    }

    it('con título y sin nada más no es una entrada vacía', async () => {
      const { p, doc } = await plan(b => { b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null)]); });
      expect(doc('l2').documentacion.length).toBe(1);
      expect(p.conteos['entradasVacias']).toBe(0);
    });
  });

  it('noCopiable: conserva la URL de Cloudinary, con aviso, y verifica bien', async () => {
    const { b, p, doc } = await plan((_, a) => { a.respuestas = { 'lic.pdf': [{ codigo: 401 }] }; });
    expect(p.bloqueos).toEqual([]);
    expect(doc('l1').documentacion[1].imagenes[0].url).toBe(`${URL_BASE}lic.pdf`);
    expect(p.avisos).toContain(jasmine.stringContaining('H9 no la pudo copiar (el origen respondió 401)') as unknown as string);
    expect(p.conteos).toEqual(jasmine.objectContaining({ imagenesDeStorage: 3, imagenesEnCloudinary: 1 }));
    aplicar(b, p.escrituras);
    expect(await p.verificar()).toEqual([]);
  });

  describe('bloqueos', () => {
    const conDocs = (...docs: unknown[]) => (b: Base) => { b['legajos']['l2'] = legajo(2002, docs); };
    const casos: [string, RegExp, (b: Base) => void][] = [
      ['un legajo ya migrado', /ya parecen migrados/, b => { b['legajos']['l2'] = legajo('ch2', []); }],
      ['dos legajos del mismo chofer', /mismo chofer \(ch2\)/, b => { b['legajos']['l5'] = legajo(2002, []); }],
      ['el chofer no existe', /no existe en choferes/, b => { delete b['choferes']['ch2']; }],
      ['documentacion no es un arreglo', /no es un arreglo/, b => { b['legajos']['l2'] = legajo(2002, null); }],
      ['fecha inválida', /no es una fecha válida \("2027-02-30"\)/, conDocs(documentacion('DNI', '2027-02-30'))],
      ['fecha que falta', /no es una fecha válida \(null\)/, conDocs(documentacion('DNI', null, [], { sinVto: false }))],
      ['fecha en milisegundos', /no es una fecha válida/, conDocs(documentacion('DNI', 1800000000000))],
      ['título desconocido, con su cantidad', /desconocido: "Carnet", en 2 entradas/, conDocs(documentacion('Carnet', null), documentacion('Carnet', null))],
      ['dos de la misma categoría', /tiene 2 documentaciones de la categoría mig_categoria_titulo/, conDocs(documentacion('Título', null), documentacion('titulo', null))],
      ['imagen fuera de la tabla', /no está en la tabla de H9/, b => { delete b[COLECCION_ARCHIVOS][LICENCIA_ID]; }],
      ['fila de otra URL', /no está en la tabla de H9/, b => { b[COLECCION_ARCHIVOS][LICENCIA_ID]['urlOrigen'] = 'otra'; }],
      ['fila copiada sin URL', /no es válida/, b => { b[COLECCION_ARCHIVOS][LICENCIA_ID]['url'] = null; }],
      ['categorías repetidas', /tienen el mismo nombre/, b => {
        b['categoriasDocumentacion'] = { a: { nombre: 'DNI', activa: true, orden: 0 }, b: { nombre: 'dni', activa: true, orden: 1 } };
      }],
      ['el id derivado ya está con otro nombre', /ya existe con otro nombre/, b => {
        b['categoriasDocumentacion'] = { mig_categoria_dni: { nombre: 'Otra', activa: true, orden: 0 } };
      }],
    ];
    for (const [caso, motivo, cambiar] of casos) {
      it(caso, async () => {
        const { p } = await plan(undefined, cambiar);
        expect(p.bloqueos.length).toBe(1);
        expect(p.bloqueos[0]).toMatch(motivo);
      });
    }

    it('sin mapeo', async () => {
      const p = await prepararLegajos(lector(base()), async () => { throw new Error('Ejecutá H0.'); }, HOY);
      expect(p.bloqueos).toEqual(['Ejecutá H0.']);
    });
  });

  describe('avisos', () => {
    const casos: [string, RegExp, (b: Base) => void][] = [
      ['sinVto con fecha', /sinVto es verdadero y trae fecha/, b => {
        b['legajos']['l2'] = legajo(2002, [documentacion('DNI', '2027-01-01', [], { sinVto: true })]);
      }],
      ['campo desconocido del legajo', /campo desconocido "extra"/, b => { b['legajos']['l2']['extra'] = 1; }],
      ['campo desconocido de la documentación', /campo desconocido "documentacion\[0\]\.extra"/, b => {
        b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [], { extra: 1 })]);
      }],
      ['visible ausente', /visible ausente: queda true/, b => { delete b['legajos']['l2']['visible']; }],
      ['un chofer sin legajo', /choferes\/ch3: no tiene legajo/, b => { b['choferes']['ch3'] = {}; }],
      ['una categoría inactiva', /no está activa/, b => {
        b['categoriasDocumentacion'] = { a: { nombre: 'DNI', activa: false, orden: 0 } };
      }],
    ];
    for (const [caso, motivo, cambiar] of casos) {
      it(caso, async () => {
        const { p } = await plan(undefined, cambiar);
        expect(p.bloqueos).toEqual([]);
        const propios = p.avisos.filter(a => !a.startsWith('legajos/l4'));
        expect(propios.length).toBe(1);
        expect(propios[0]).toMatch(motivo);
      });
    }

    it('una imagen con el nombre ausente o un campo de más', async () => {
      const { p } = await plan(b => {
        b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [{ url: `${URL_BASE}x.jpg`, peso: 3 }, imagen('y.jpg')])]);
      });
      expect(p.bloqueos).toEqual([]);
      expect(p.avisos.join('\n')).toMatch(/imagenes\[0\]\.nombre ausente/);
      expect(p.avisos.join('\n')).toMatch(/campo desconocido "documentacion\[0\]\.imagenes\[0\]\.peso"/);
    });
  });

  it('la verificación detecta cada diferencia', async () => {
    const casos: [RegExp, (b: Base) => void][] = [
      [/legajos\/l2: no está en la base/, b => { delete b['legajos']['l2']; }],
      [/legajos\/l4: está en la base y no en el plan/, b => { b['legajos']['l4'] = { idChofer: 'ch1' }; }],
      [/legajos\/l2: distinto de lo planeado/, b => { b['legajos']['l2']['visible'] = true; }],
      [/su chofer \("ch2"\) no existe/, b => { delete b['choferes']['ch2']; }],
      [/categoría que no existe/, b => { delete b['categoriasDocumentacion']['mig_categoria_dni']; }],
      [/imagen fuera de Storage/, b => {
        (b['legajos']['l3']['documentacion'] as { imagenes: Doc[] }[])[0].imagenes[0]['url'] = `${URL_BASE}seg.png`;
      }],
    ];
    for (const [motivo, romper] of casos) {
      const { b, p } = await plan();
      aplicar(b, p.escrituras);
      romper(b);
      expect((await p.verificar()).join('\n')).toMatch(motivo);
    }
  });
});
