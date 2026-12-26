import { TestBed } from '@angular/core/testing';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { RolUsuario } from 'src/app/interfaces/usuario';
import { DependenciasEjecutor, EjecutorMigracion, esLoteDemasiadoGrande, TAMANIO_LOTE } from './ejecutor-migracion';
import { HerramientaOperacionesService } from './h5-operaciones.service';
import { HerramientaMigracion, PlanHerramienta } from './herramienta-migracion';
import { COLECCION_BITACORA, EntradaBitacora } from './bitacora.util';
import { MapeoIdsService } from './mapeo-ids.service';

/** Doble de la base: colecciones en memoria, commits contados, y un lote que puede fallar. */
class BaseDoble {
  colecciones = new Map<string, Map<string, unknown>>();
  commits: EscrituraBatch[][] = [];
  fallarEnCommit: number | null = null;

  async commitBatch(escrituras: EscrituraBatch[]): Promise<void> {
    const n = this.commits.length;
    this.commits.push(escrituras);
    if (this.fallarEnCommit === n) throw new Error('lote rechazado');
    for (const e of escrituras) {
      const col = this.colecciones.get(e.coleccion) ?? new Map<string, unknown>();
      this.colecciones.set(e.coleccion, col);
      if (e.modo === 'eliminar') col.delete(e.id);
      else col.set(e.id, structuredClone(e.data));
    }
  }

  async leer(coleccion: string): Promise<{ id: string; data: unknown }[]> {
    return [...(this.colecciones.get(coleccion) ?? new Map()).entries()].map(([id, data]) => ({ id, data }));
  }

  bitacora(): EntradaBitacora[] {
    return [...(this.colecciones.get(COLECCION_BITACORA) ?? new Map()).values()] as EntradaBitacora[];
  }

  escriturasDeNegocio(): number {
    return this.commits.flat().filter(e => e.coleccion !== COLECCION_BITACORA).length;
  }
}

function herramienta(opciones: {
  id?: string;
  dependeDe?: string[];
  reejecutable?: boolean;
  escrituras?: () => EscrituraBatch[];
  conteos?: () => Record<string, number>;
  bloqueos?: string[];
  verificar?: () => Promise<string[]>;
  trabajoPrevio?: PlanHerramienta['trabajoPrevio'];
  tamanioLote?: number;
} = {}): HerramientaMigracion & { preparadas: number } {
  const h = {
    id: opciones.id ?? 'HX',
    titulo: 'Prueba',
    paso: '0',
    dependeDe: opciones.dependeDe ?? [],
    reejecutable: opciones.reejecutable ?? true,
    tamanioLote: opciones.tamanioLote,
    ayuda: [],
    preparadas: 0,
    async preparar(): Promise<PlanHerramienta> {
      h.preparadas++;
      return {
        escrituras: (opciones.escrituras ?? (() => [{ coleccion: 'x', id: 'a', data: { v: 1 }, modo: 'reemplazar' as const }]))(),
        conteos: (opciones.conteos ?? (() => ({ n: 1 })))(),
        avisos: [],
        bloqueos: opciones.bloqueos ?? [],
        verificar: opciones.verificar ?? (async () => []),
        trabajoPrevio: opciones.trabajoPrevio,
      };
    },
  };
  return h;
}

function crear(base: BaseDoble, extra: Partial<DependenciasEjecutor> = {}, rol: RolUsuario = 'dev') {
  let reloj = Date.UTC(2026, 11, 23, 12, 0, 0);
  const renovaciones: number[] = [];
  const ejecutor = new EjecutorMigracion({
    proyecto: 'vantruck-logistics',
    rol: () => rol,
    email: () => 'dev@ejemplo.test',
    commitBatch: e => base.commitBatch(e),
    leerColeccion: c => base.leer(c),
    renovarSesion: () => renovaciones.push(base.commits.length),
    ahora: () => new Date(reloj += 1000),
    ...extra,
  });
  return { ejecutor, renovaciones };
}

const muchas = (n: number): EscrituraBatch[] =>
  Array.from({ length: n }, (_, i) => ({ coleccion: 'x', id: `d${i}`, data: { i }, modo: 'reemplazar' as const }));

describe('EjecutorMigracion — simular y ejecutar (H0)', () => {
  it('simular no escribe nada, tampoco la bitácora', async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    const sim = await ejecutor.simular(herramienta({ escrituras: () => muchas(3) }));
    expect(base.commits).toEqual([]);
    expect(sim.escrituras).toEqual({ 'x · reemplazar': 3 });
    expect(sim.totalEscrituras).toBe(3);
    expect(sim.problemas).toEqual([]);
  });

  it('la guarda corre antes de preparar: sin dev no prepara ni escribe', async () => {
    const base = new BaseDoble();
    const h = herramienta();
    const { ejecutor } = crear(base, {}, 'admin');
    await expectAsync(ejecutor.simular(h)).toBeRejectedWithError(/rol dev/);
    expect(h.preparadas).toBe(0);
  });

  it('demo: simula pero no ejecuta', async () => {
    const base = new BaseDoble();
    const h = herramienta();
    const { ejecutor } = crear(base, { proyecto: 'demoapplog' });
    await ejecutor.simular(h);
    await expectAsync(ejecutor.ejecutar(h, 'demoapplog')).toBeRejectedWithError(/sólo se puede simular/);
    expect(base.commits).toEqual([]);
  });

  it('ejecutar exige simulación previa y la confirmación escrita', async () => {
    const base = new BaseDoble();
    const h = herramienta();
    const { ejecutor } = crear(base);
    await expectAsync(ejecutor.ejecutar(h, 'vantruck-logistics')).toBeRejectedWithError(/Primero simulá/);
    await ejecutor.simular(h);
    await expectAsync(ejecutor.ejecutar(h, 'pf-logistics')).toBeRejectedWithError(/Confirmación incorrecta/);
    expect(base.commits).toEqual([]);
  });

  it('con bloqueos o problemas en la simulación, no ejecuta', async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    const conBloqueo = herramienta({ bloqueos: ['algo'] });
    await ejecutor.simular(conBloqueo);
    await expectAsync(ejecutor.ejecutar(conBloqueo, 'vantruck-logistics')).toBeRejectedWithError(/bloqueos o problemas/);
    const conNaN = herramienta({ id: 'HY', escrituras: () => [{ coleccion: 'x', id: 'a', data: { v: NaN }, modo: 'crear' }] });
    const sim = await ejecutor.simular(conNaN);
    expect(sim.problemas.length).toBe(1);
    await expectAsync(ejecutor.ejecutar(conNaN, 'vantruck-logistics')).toBeRejectedWithError(/bloqueos o problemas/);
    expect(base.commits).toEqual([]);
  });

  it('si los conteos cambiaron desde la simulación, no escribe', async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    let n = 1;
    const h = herramienta({ conteos: () => ({ n: n++ }) });
    await ejecutor.simular(h);
    await expectAsync(ejecutor.ejecutar(h, 'vantruck-logistics')).toBeRejectedWithError(/Los conteos cambiaron/);
    expect(base.commits).toEqual([]);
    // La simulación vigente pasa a ser la nueva, para mostrarla.
    expect(ejecutor.simulacionVigente(h.id)!.conteos).toEqual({ n: 2 });
  });

  it('también si cambió la cantidad de escrituras por colección y modo', async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    let n = 2;
    const h = herramienta({ escrituras: () => muchas(n++) });
    await ejecutor.simular(h);
    await expectAsync(ejecutor.ejecutar(h, 'vantruck-logistics')).toBeRejectedWithError(/Los conteos cambiaron/);
    expect(base.commits).toEqual([]);
  });

  it('ejecuta en lotes de 500, con la bitácora iniciada antes y terminada después, y renueva la sesión', async () => {
    const base = new BaseDoble();
    const { ejecutor, renovaciones } = crear(base);
    const h = herramienta({ escrituras: () => muchas(TAMANIO_LOTE * 2 + 1) });
    await ejecutor.simular(h);
    const r = await ejecutor.ejecutar(h, ' vantruck-logistics ');
    expect(r.estado).toBe('terminada');
    expect(r.lotes).toBe(3);
    // bitácora 'iniciada', 3 lotes, bitácora final
    expect(base.commits.map(c => c.length)).toEqual([1, 500, 500, 1, 1]);
    expect(base.commits[0][0].coleccion).toBe(COLECCION_BITACORA);
    expect((base.commits[0][0].data as EntradaBitacora).estado).toBe('iniciada');
    expect(base.bitacora().length).toBe(1);
    expect(base.bitacora()[0]).toEqual(jasmine.objectContaining({ herramienta: 'HX', estado: 'terminada', email: 'dev@ejemplo.test', proyecto: 'vantruck-logistics' }));
    expect(base.bitacora()[0].fin).not.toBeNull();
    expect(renovaciones).toEqual([1, 2, 3, 4]);
    // La simulación se consume: no se puede volver a ejecutar sin simular.
    await expectAsync(ejecutor.ejecutar(h, 'vantruck-logistics')).toBeRejectedWithError(/Primero simulá/);
  });

  it("si falla un lote, la bitácora queda 'iniciada' y no se sigue", async () => {
    const base = new BaseDoble();
    base.fallarEnCommit = 2; // 0: bitácora, 1: primer lote, 2: segundo lote
    const { ejecutor } = crear(base);
    const h = herramienta({ escrituras: () => muchas(TAMANIO_LOTE * 3) });
    await ejecutor.simular(h);
    await expectAsync(ejecutor.ejecutar(h, 'vantruck-logistics')).toBeRejectedWithError(/lote rechazado/);
    // La última anota en la bitácora hasta dónde llegó.
    expect(base.commits.map(c => c.length)).toEqual([1, 500, 500, 1]);
    expect(base.bitacora().map(e => e.estado)).toEqual(['iniciada']);
  });

  it("si la verificación encuentra diferencias, la bitácora queda 'fallida'", async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    const h = herramienta({ verificar: async () => ['no coincide'] });
    await ejecutor.simular(h);
    const r = await ejecutor.ejecutar(h, 'vantruck-logistics');
    expect(r.estado).toBe('fallida');
    expect(r.problemasVerificacion).toEqual(['no coincide']);
    expect(base.bitacora()[0].estado).toBe('fallida');
  });

  it('respeta las dependencias: sin la dependencia terminada, la simulación bloquea y no se ejecuta', async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    const h1 = herramienta({ id: 'H1', dependeDe: ['H0'], reejecutable: false });
    const sim = await ejecutor.simular(h1);
    expect(sim.bloqueos[0]).toContain('H0');
    await expectAsync(ejecutor.ejecutar(h1, 'vantruck-logistics')).toBeRejectedWithError(/bloqueos o problemas/);

    const h0 = herramienta({ id: 'H0' });
    await ejecutor.simular(h0);
    await ejecutor.ejecutar(h0, 'vantruck-logistics');
    expect((await ejecutor.simular(h1)).bloqueos).toEqual([]);
    expect((await ejecutor.ejecutar(h1, 'vantruck-logistics')).estado).toBe('terminada');

    // H1 no es reejecutable: la segunda vez pide restaurar el punto de control.
    expect((await ejecutor.simular(h1)).bloqueos[0]).toContain('restaurá el punto de control anterior');
  });

  it('una dependencia que se vuelve iniciada entre simular y ejecutar también frena', async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    const h0 = herramienta({ id: 'H0' });
    await ejecutor.simular(h0);
    await ejecutor.ejecutar(h0, 'vantruck-logistics');
    const h1 = herramienta({ id: 'H1', dependeDe: ['H0'] });
    await ejecutor.simular(h1);
    await base.commitBatch([{ coleccion: COLECCION_BITACORA, id: 'H0_otra', data: { herramienta: 'H0', inicio: '2099-01-01T00:00:00.000Z', fin: null, estado: 'iniciada', conteos: {}, email: '', proyecto: '' }, modo: 'reemplazar' }]);
    const antes = base.escriturasDeNegocio();
    await expectAsync(ejecutor.ejecutar(h1, 'vantruck-logistics')).toBeRejectedWithError(/bloqueos o problemas/);
    expect(base.escriturasDeNegocio()).toBe(antes);
  });
});

describe('EjecutorMigracion — el tamaño de los lotes', () => {
  const GRANDE = 'Transaction too big. Decrease transaction size.';

  /** Rechaza los lotes de datos de más de `maximo`, sin escribir nada, como Firestore. */
  class BaseConLimite extends BaseDoble {
    rechazados: number[] = [];
    constructor(private readonly maximo: number, private readonly mensaje = GRANDE) { super(); }
    override async commitBatch(escrituras: EscrituraBatch[]): Promise<void> {
      if (escrituras[0].coleccion !== COLECCION_BITACORA && escrituras.length > this.maximo) {
        this.rechazados.push(escrituras.length);
        throw new Error(this.mensaje);
      }
      await super.commitBatch(escrituras);
    }
    lotes(): EscrituraBatch[][] {
      return this.commits.filter(c => c[0].coleccion !== COLECCION_BITACORA);
    }
  }

  async function correr(base: BaseDoble, h: HerramientaMigracion, mensajes: string[] = []) {
    const { ejecutor, renovaciones } = crear(base);
    await ejecutor.simular(h);
    return { r: await ejecutor.ejecutar(h, 'vantruck-logistics', m => mensajes.push(m)), renovaciones };
  }

  async function errorDe(base: BaseDoble, h: HerramientaMigracion): Promise<Error> {
    try {
      await correr(base, h);
    } catch (e: unknown) {
      return e as Error;
    }
    throw new Error('no falló');
  }

  it('parte el que no entra: todo una sola vez, en orden, y conserva el tamaño que entró', async () => {
    const base = new BaseConLimite(30);
    const mensajes: string[] = [];
    const { r, renovaciones } = await correr(base, herramienta({ escrituras: () => muchas(230), tamanioLote: 100 }), mensajes);
    expect(base.rechazados).toEqual([100, 50]);
    expect(base.lotes().map(l => l.length)).toEqual([25, 25, 25, 25, 25, 25, 25, 25, 25, 5]);
    expect(base.lotes().flat().map(e => e.id)).toEqual(muchas(230).map(e => e.id));
    expect(r).toEqual(jasmine.objectContaining({ estado: 'terminada', lotes: 10, escrituras: 230 }));
    // Una por intento, también los rechazados, y una al final.
    expect(renovaciones.length).toBe(13);
    expect(mensajes).toContain('Escribiendo: 25 de 230 escrituras…');
    expect(base.bitacora()[0].escriturasHechas).toBeUndefined();
  });

  it('con un número impar no pierde ni repite ninguna', async () => {
    const base = new BaseConLimite(2);
    await correr(base, herramienta({ escrituras: () => muchas(7), tamanioLote: 7 }));
    expect(base.lotes().flat().map(e => e.id)).toEqual(muchas(7).map(e => e.id));
  });

  it('reconoce el error por su mensaje, con el prefijo del SDK y sin mirar mayúsculas', () => {
    expect(esLoteDemasiadoGrande(new Error(GRANDE))).toBeTrue();
    expect(esLoteDemasiadoGrande(new Error(`FirebaseError: [code=invalid-argument]: ${GRANDE.toUpperCase()}`))).toBeTrue();
    expect(esLoteDemasiadoGrande(GRANDE)).toBeTrue();
    for (const otro of [new Error('invalid-argument'), new Error('Missing or insufficient permissions.'), null, undefined]) {
      expect(esLoteDemasiadoGrande(otro)).toBeFalse();
    }
  });

  it('una sola que no entra: se nombra, y no queda en un bucle', async () => {
    const base = new BaseConLimite(0);
    const e = await errorDe(base, herramienta({ escrituras: () => muchas(8), tamanioLote: 8 }));
    expect(base.rechazados).toEqual([8, 4, 2, 1]);
    expect(e.message).toContain('x/d0 no entra en un commit ni sola');
    expect(e.message).toContain(GRANDE);
  });

  it('otro error a mitad de camino: no reintenta, dice hasta dónde llegó y lo anota', async () => {
    const base = new BaseDoble();
    base.fallarEnCommit = 3; // 0: bitácora; 1 y 2: dos lotes
    const e = await errorDe(base, herramienta({ escrituras: () => muchas(50), tamanioLote: 10 }));
    expect(e.message).toBe('Falló al escribir en x: lote rechazado. Quedaron hechas 20 de 50 escrituras: la base quedó a medias.');
    expect((e.cause as Error).message).toBe('lote rechazado');
    expect(base.commits.map(c => c.length)).toEqual([1, 10, 10, 10, 1]);
    expect(base.bitacora()).toEqual([jasmine.objectContaining({ estado: 'iniciada', fin: null, escriturasHechas: 20 })]);
  });

  it('si falla el primer lote, dice que no se escribió ninguno', async () => {
    const base = new BaseDoble();
    base.fallarEnCommit = 1;
    const e = await errorDe(base, herramienta({ escrituras: () => muchas(3) }));
    expect(e.message).toContain('No se escribió ningún documento de datos; sólo la bitácora');
    expect(e.message).not.toContain('a medias');
    expect(base.bitacora()[0]).toEqual(jasmine.objectContaining({ estado: 'iniciada', escriturasHechas: 0 }));
  });

  it('si tampoco se puede escribir la bitácora, se ve el error original', async () => {
    const base = new BaseDoble();
    const original = base.commitBatch.bind(base);
    base.commitBatch = async e => {
      if (base.commits.length === 0) return original(e);
      throw new Error(e[0].coleccion === COLECCION_BITACORA ? 'sin conexión' : 'permiso denegado');
    };
    const e = await errorDe(base, herramienta());
    expect(e.message).toMatch(/^Falló al escribir en x: permiso denegado\. /);
    expect(e.message).toContain('Tampoco se pudo anotar en la bitácora: sin conexión');
    expect(base.bitacora().map(x => x.estado)).toEqual(['iniciada']);
  });

  it('una entrada vieja, sin escriturasHechas, se lee igual', async () => {
    const base = new BaseDoble();
    const vieja: EntradaBitacora = { herramienta: 'HX', inicio: '2026-12-26T15:43:22.116Z', fin: null, estado: 'iniciada', conteos: {}, email: '', proyecto: '' };
    await base.commitBatch([{ coleccion: COLECCION_BITACORA, id: 'HX_vieja', data: vieja, modo: 'reemplazar' }]);
    const sim = await crear(base).ejecutor.simular(herramienta({ reejecutable: false }));
    expect(sim.ultima).toEqual(vieja);
    expect(sim.bloqueos[0]).toContain("quedó 'iniciada'");
  });

  it('un tamanioLote inválido no simula ni ejecuta', async () => {
    for (const tamanioLote of [0, -1, 1.5, 501, NaN]) {
      const base = new BaseDoble();
      const { ejecutor } = crear(base);
      const h = herramienta({ tamanioLote });
      await expectAsync(ejecutor.simular(h)).withContext(String(tamanioLote)).toBeRejectedWithError(/entero entre 1 y 500/);
      expect(h.preparadas).toBe(0);
      h.tamanioLote = 1;
      await ejecutor.simular(h);
      h.tamanioLote = tamanioLote;
      await expectAsync(ejecutor.ejecutar(h, 'vantruck-logistics')).toBeRejectedWithError(/entero entre 1 y 500/);
      expect(base.commits).toEqual([]);
    }
  });

  it('H5 usa lotes de 100; el máximo y el valor por defecto son 500', () => {
    TestBed.configureTestingModule({ providers: [{ provide: DbFirestoreService, useValue: {} }, { provide: MapeoIdsService, useValue: {} }] });
    expect(TestBed.inject(HerramientaOperacionesService).tamanioLote).toBe(100);
    expect(TAMANIO_LOTE).toBe(500);
  });
});

describe('EjecutorMigracion — trabajo previo', () => {
  const fila = (id: string, data: unknown = { v: 1 }): EscrituraBatch => ({ coleccion: 'y', id, data, modo: 'reemplazar' });

  it('no corre al simular', async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    const trabajoPrevio = jasmine.createSpy().and.resolveTo({ escrituras: [], avisos: [] });
    await ejecutor.simular(herramienta({ trabajoPrevio }));
    expect(trabajoPrevio).not.toHaveBeenCalled();
    expect(base.commits).toEqual([]);
  });

  it("corre una vez, después de 'iniciada' y antes del primer lote; suma sus escrituras y sus avisos", async () => {
    const base = new BaseDoble();
    const { ejecutor, renovaciones } = crear(base);
    const mensajes: string[] = [];
    let commitsAlCorrer = -1;
    let estadoAlCorrer = '';
    const h = herramienta({
      trabajoPrevio: async ctx => {
        commitsAlCorrer = base.commits.length;
        estadoAlCorrer = base.bitacora()[0].estado;
        ctx.alAvanzar('copiando');
        ctx.renovarSesion();
        return { escrituras: [fila('f1'), fila('f2')], avisos: ['ojo'] };
      },
    });
    await ejecutor.simular(h);
    const r = await ejecutor.ejecutar(h, 'vantruck-logistics', m => mensajes.push(m));
    expect(commitsAlCorrer).toBe(1);
    expect(estadoAlCorrer).toBe('iniciada');
    expect(renovaciones).toEqual([1, 1, 2]);
    expect(mensajes).toContain('copiando');
    expect(r).toEqual(jasmine.objectContaining({ estado: 'terminada', escrituras: 3, lotes: 1, avisos: ['ojo'] }));
    expect(base.commits[1].map(e => `${e.coleccion}/${e.id}`)).toEqual(['x/a', 'y/f1', 'y/f2']);
  });

  it("un problema en sus escrituras no escribe ningún lote: queda 'iniciada'", async () => {
    for (const mala of [fila('f1', { v: undefined }), { ...fila('a'), coleccion: 'x' }]) {
      const base = new BaseDoble();
      const { ejecutor } = crear(base);
      const h = herramienta({ trabajoPrevio: async () => ({ escrituras: [mala], avisos: [] }) });
      await ejecutor.simular(h);
      await expectAsync(ejecutor.ejecutar(h, 'vantruck-logistics')).toBeRejectedWithError(/no se escribió ningún lote/);
      expect(base.escriturasDeNegocio()).toBe(0);
      expect(base.bitacora().map(e => e.estado)).toEqual(['iniciada']);
    }
  });

  it("si lanza, no se escribe ningún lote y queda 'iniciada'", async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    const h = herramienta({ trabajoPrevio: async () => { throw new Error('faltan 2 archivos'); } });
    await ejecutor.simular(h);
    await expectAsync(ejecutor.ejecutar(h, 'vantruck-logistics')).toBeRejectedWithError(/faltan 2 archivos/);
    expect(base.escriturasDeNegocio()).toBe(0);
    expect(base.bitacora().map(e => e.estado)).toEqual(['iniciada']);
  });

  it('sin trabajo previo, el resultado no trae avisos', async () => {
    const base = new BaseDoble();
    const { ejecutor } = crear(base);
    const h = herramienta();
    await ejecutor.simular(h);
    expect((await ejecutor.ejecutar(h, 'vantruck-logistics')).avisos).toEqual([]);
  });
});
