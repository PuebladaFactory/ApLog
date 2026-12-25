import { nuloSiNoExiste } from './archivos-migracion.service';
import { prepararArchivos, TOPE_COPIAS } from './h9-archivos.service';
import { COLECCION_ARCHIVOS, destinoDeArchivo, enParalelo, FilaArchivo } from './h9-archivos.util';
import {
  aplicar, ArchivosDoble, base, Base, cargarMapeo, documentacion, imagen, legajo, lector, URL_BASE,
} from './h9-h2-legajos.fixtures';
import { problemasDelPlan } from './validacion-plan.util';

const DNI = 'legajos/ch1/dni 1.jpg';
const LICENCIA = 'legajos/ch1/lic.pdf';
const SEGURO = 'legajos/mig_chofer_2900/seg.png';

async function preparar(cambiar: (b: Base, a: ArchivosDoble) => void = () => {}) {
  const b = base();
  const archivos = new ArchivosDoble();
  cambiar(b, archivos);
  const p = await prepararArchivos(lector(b), cargarMapeo, archivos);
  return { b, archivos, p };
}

/** Corre el trabajo previo y aplica todo, como el ejecutor. */
async function ejecutar(b: Base, archivos: ArchivosDoble) {
  const p = await prepararArchivos(lector(b), cargarMapeo, archivos);
  expect(p.bloqueos).toEqual([]);
  let renovaciones = 0;
  const previo = await p.trabajoPrevio!({ alAvanzar: () => {}, renovarSesion: () => renovaciones++ });
  const escrituras = [...p.escrituras, ...previo.escrituras];
  expect(problemasDelPlan(escrituras)).toEqual([]);
  aplicar(b, escrituras);
  const filas = Object.values(b[COLECCION_ARCHIVOS]) as unknown as FilaArchivo[];
  return { p, previo, renovaciones, fila: (path: string) => filas.find(f => f.path === path), filas };
}

describe('H9 — archivos de los legajos', () => {
  describe('preparar', () => {
    it('junta los de los choferes del mapeo, recreados incluidos; no descarga ni sube', async () => {
      const { p, archivos } = await preparar();
      expect(p.bloqueos).toEqual([]);
      expect(p.avisos).toEqual([]);
      expect(p.escrituras).toEqual([]);
      expect(p.conteos).toEqual({
        legajos: 3, legajosFuera: 1, entradas: 4, archivosDistintos: 3, yaCopiados: 0, aCopiar: 3,
        origenSinRespuesta: 0, origenSinTamanio: 0, mbACopiar: 0,
        tipoImagen: 2, tipoPdf: 1, tipoOtro: 0, filasABorrar: 0,
      });
      expect(archivos.descargas).toEqual([]);
      expect(archivos.subidas).toEqual([]);
    });

    it('cuenta los errores del origen por código y aparte los que no responden', async () => {
      const { p } = await preparar((_, a) => {
        a.respuestas = { 'dni%201.jpg': [{ codigo: 404 }], 'lic.pdf': ['red'], 'seg.png': [{ bytes: 3 * 1024 * 1024 }] };
      });
      expect(p.bloqueos).toEqual([]);
      expect(p.conteos).toEqual(jasmine.objectContaining({ origenError404: 1, origenSinRespuesta: 1, mbACopiar: 3 }));
      expect(p.avisos).toEqual([jasmine.stringContaining('el origen responde 404')]);
    });

    it('un error de Storage que no es "no existe" corta con su mensaje', async () => {
      await expectAsync(preparar((_, a) => { a.errorMetadatos = new Error('sin permiso'); }))
        .toBeRejectedWithError(/No se pudo consultar .* en Storage: sin permiso/);
    });

    it('nuloSiNoExiste: sólo object-not-found es null', async () => {
      const conCodigo = (code: string) => async () => { throw Object.assign(new Error(code), { code }); };
      expect(await nuloSiNoExiste(conCodigo('storage/object-not-found'))).toBeNull();
      expect(await nuloSiNoExiste(async () => 5)).toBe(5);
      await expectAsync(nuloSiNoExiste(conCodigo('storage/unauthorized'))).toBeRejected();
      await expectAsync(nuloSiNoExiste(conCodigo('storage/retry-limit-exceeded'))).toBeRejected();
    });

    const bloqueos: [string, RegExp, (b: Base, a: ArchivosDoble) => void][] = [
      ['dos URL con el mismo destino', /distintas y dan el mismo destino/, b => {
        b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [
          imagen('a/foto.jpg'), imagen('b/foto.jpg'),
        ])]);
      }],
      ['otro host', /no es https de res.cloudinary.com/, b => {
        b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [{ nombre: 'n', url: 'https://otro.test/foto.jpg' }])]);
      }],
      ['http', /no es https/, b => {
        b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [{ nombre: 'n', url: 'http://res.cloudinary.com/foto.jpg' }])]);
      }],
      ['sin URL', /sin URL/, b => { b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [{ nombre: 'n' }])]); }],
      ['un nombre con barra', /nombre de archivo válido/, b => {
        b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [imagen('a%2Fb.jpg')])]);
      }],
      ['idChofer de texto', /ya parecen migrados/, b => { b['legajos']['l2'] = legajo('ch2', []); }],
      ['documentación con idCategoria', /ya parecen migrados/, b => {
        b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [], { idCategoria: 'c' })]);
      }],
      ['sin legajos', /está vacía/, b => { b['legajos'] = {}; }],
      ['en Storage hay otro archivo en ese destino', /no se copió de su URL/, (_, a) => {
        a.storage.set(LICENCIA, { bytes: 3, contentType: null, urlOrigen: `${URL_BASE}otro/lic.pdf` });
      }],
      ['en Storage está vacío', /está vacío/, (_, a) => {
        a.storage.set(LICENCIA, { bytes: 0, contentType: null, urlOrigen: `${URL_BASE}lic.pdf` });
      }],
    ];
    for (const [caso, motivo, cambiar] of bloqueos) {
      it(`bloquea: ${caso}`, async () => {
        const { p } = await preparar(cambiar);
        expect(p.bloqueos.length).toBe(1);
        expect(p.bloqueos[0]).toMatch(motivo);
      });
    }

    it('avisa un nombre sin extensión', async () => {
      const { p } = await preparar(b => { b['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, [imagen('foto')])]); });
      expect(p.bloqueos).toEqual([]);
      expect(p.avisos).toEqual([jasmine.stringContaining('no tiene extensión')]);
    });

    it('un "%" mal formado queda como está', () => {
      expect(destinoDeArchivo('ch1', `${URL_BASE}50%.jpg`)).toEqual({ path: 'legajos/ch1/50%.jpg' });
    });
  });

  describe('ejecutar', () => {
    it('copia los que faltan, los registra y verifica bien', async () => {
      const { b, archivos } = await preparar();
      const { p, previo, renovaciones, fila, filas } = await ejecutar(b, archivos);
      expect([...archivos.subidas].sort()).toEqual([DNI, LICENCIA, SEGURO]);
      expect(renovaciones).toBe(3);
      expect(previo.avisos).toEqual([]);
      expect(filas.length).toBe(3);
      expect(fila(DNI)).toEqual({
        urlOrigen: `${URL_BASE}dni%201.jpg`, path: DNI, estado: 'copiado', url: await archivos.urlDescarga(DNI),
        codigoHttp: 200, contentType: 'image/jpeg', bytes: 3,
      });
      expect(await p.verificar()).toEqual([]);
    });

    it('el ya copiado se saltea y se registra igual; la fila que no corresponde se borra', async () => {
      const { b, archivos } = await preparar((b0, a) => {
        a.storage.set(LICENCIA, { bytes: 7, contentType: 'application/pdf', urlOrigen: `${URL_BASE}lic.pdf` });
        b0[COLECCION_ARCHIVOS]['vieja'] = { path: 'legajos/x/y.jpg' };
      });
      const { p, fila, filas } = await ejecutar(b, archivos);
      expect(p.conteos).toEqual(jasmine.objectContaining({ yaCopiados: 1, aCopiar: 2, filasABorrar: 1 }));
      expect(archivos.descargas).not.toContain(`${URL_BASE}lic.pdf`);
      expect([...archivos.subidas].sort()).toEqual([DNI, SEGURO]);
      expect(fila(LICENCIA)).toEqual(jasmine.objectContaining({ estado: 'copiado', codigoHttp: null, bytes: 7 }));
      expect(filas.length).toBe(3);
      expect(await p.verificar()).toEqual([]);
    });

    it('red, 5xx, 429, vacío y tamaño distinto se reintentan y se recuperan', async () => {
      for (const paso of ['red', { codigo: 503 }, { codigo: 429 }, { contenido: '' }, { bytes: 99 }] as const) {
        const { b, archivos } = await preparar((_, a) => { a.respuestas = { 'lic.pdf': [{}, paso, {}] }; });
        archivos.descargas.push(`${URL_BASE}lic.pdf`); // el primer paso es el HEAD
        const { fila } = await ejecutar(b, archivos);
        expect(fila(LICENCIA)?.estado).toBe('copiado');
        expect(archivos.esperas).toEqual([1000]);
      }
    });

    it('lo que sigue fallando se lista al final, y al reejecutar sólo va lo que falta', async () => {
      const { b, archivos } = await preparar((_, a) => {
        a.respuestas = { 'lic.pdf': ['red'], 'seg.png': [{ contenido: '' }] };
      });
      await expectAsync(ejecutar(b, archivos)).toBeRejectedWithError(
        /No se pudieron copiar 2 de 3 archivos.*lic\.pdf: sin respuesta.*seg\.png: .*vacío/);
      expect(archivos.descargas.filter(u => u.endsWith('lic.pdf')).length).toBe(3);
      expect([...archivos.esperas].sort()).toEqual([1000, 1000, 4000, 4000]);
      expect(archivos.subidas).toEqual([DNI]);
      expect(b[COLECCION_ARCHIVOS]).toEqual({});

      archivos.respuestas = {};
      const { p, filas } = await ejecutar(b, archivos);
      expect(p.conteos).toEqual(jasmine.objectContaining({ yaCopiados: 1, aCopiar: 2 }));
      expect(archivos.subidas.filter(s => s === DNI).length).toBe(1);
      expect(filas.length).toBe(3);
    });

    it('404: noCopiable con su código, sin reintentar, con aviso', async () => {
      const { b, archivos } = await preparar((_, a) => { a.respuestas = { 'lic.pdf': [{ codigo: 404 }] }; });
      const { p, previo, fila } = await ejecutar(b, archivos);
      expect(archivos.descargas.filter(u => u.endsWith('lic.pdf')).length).toBe(1);
      expect(fila(LICENCIA)).toEqual(jasmine.objectContaining({ estado: 'noCopiable', url: null, codigoHttp: 404, bytes: null }));
      expect(previo.avisos).toEqual([jasmine.stringContaining('respondió 404')]);
      expect(await p.verificar()).toEqual([]);
    });

    it('una subida que falla se anota; sin permiso corta', async () => {
      const uno = await preparar((_, a) => { a.errorSubida = { [LICENCIA]: new Error('cuota') }; });
      await expectAsync(ejecutar(uno.b, uno.archivos)).toBeRejectedWithError(/copiar 1 de 3 .*falló la subida \(cuota\)/);
      const sinPermiso = Object.assign(new Error('prohibido'), { code: 'storage/unauthorized' });
      const dos = await preparar((_, a) => { a.errorSubida = { [LICENCIA]: sinPermiso }; });
      await expectAsync(ejecutar(dos.b, dos.archivos)).toBeRejectedWithError('prohibido');
    });

    it('respeta el tope de copias simultáneas', async () => {
      const { b, archivos } = await preparar(b0 => {
        b0['legajos']['l2'] = legajo(2002, [documentacion('DNI', null, Array.from({ length: 12 }, (_, i) => imagen(`f${i}.jpg`)))]);
      });
      await ejecutar(b, archivos);
      expect(archivos.maximoSimultaneas).toBe(TOPE_COPIAS);
    });
  });

  it('la verificación detecta una fila que falta, una de más, y un archivo ausente o de otro tamaño', async () => {
    const { b, archivos } = await preparar();
    const { p } = await ejecutar(b, archivos);
    const id = encodeURIComponent(DNI);
    const fila = b[COLECCION_ARCHIVOS][id];
    delete b[COLECCION_ARCHIVOS][id];
    b[COLECCION_ARCHIVOS]['otra'] = fila;
    archivos.storage.delete(LICENCIA);
    archivos.storage.get(SEGURO)!.bytes = 1;
    const problemas = (await p.verificar()).join('\n');
    expect(problemas).toMatch(/sin fila/);
    expect(problemas).toMatch(/no corresponde a ningún archivo/);
    expect(problemas).toMatch(/lic\.pdf: figura copiado y no está en Storage/);
    expect(problemas).toMatch(/seg\.png: tiene 1 bytes en Storage y 3/);
  });

  it('enParalelo: conserva el orden, y con un error no empieza más tareas', async () => {
    expect(await enParalelo([3, 1, 2], 2, async n => n * 2)).toEqual([6, 2, 4]);
    let empezadas = 0;
    await expectAsync(enParalelo([1, 2, 3, 4, 5], 2, async n => {
      empezadas++;
      if (n === 1) throw new Error('no');
    })).toBeRejectedWithError('no');
    expect(empezadas).toBeLessThan(5);
  });
});
