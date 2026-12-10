import { TestBed } from '@angular/core/testing';
import { Firestore, increment } from '@angular/fire/firestore';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { NumeradorService } from 'src/app/servicios/numerador/numerador.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import { StorageArchivosService } from 'src/app/servicios/storage-archivos/storage-archivos.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';

/**
 * InformeLiqService.editarInformeOp en transacción
 * (docs/disenos/editar-informe-op-en-liquidacion.md).
 *
 * B3a: el doble en memoria de DbFirestoreService, validado por sí mismo antes
 * de juzgar nada. B3b corre el gesto real (InformeLiqService con el armador
 * real de InformeOpService y LogRegistroService real) sobre este doble.
 *
 * Por qué un doble nuevo y no uno de los tres que ya existen: el de
 * informe-liq.service.spec mergea plano (no entiende notación de punto) y
 * stubea InformeOpService; el de informe-op.service.armar-edicion graba las
 * escrituras sin aplicarlas, y B3b necesita afirmar sobre los documentos que
 * quedan; el de operacion.service.recalculo-vigencia aplica la notación de
 * punto pero saltea los increment en silencio e ignora 'fusionar'. Éste toma
 * el aplicador de puntos del tercero y la red de getById del segundo.
 */

/** Un FieldValue del SDK (increment, arrayUnion…). Hay que detectarlo ANTES de
 *  clonar: structuredClone lo convierte en un objeto plano sin `isEqual` (B3a,
 *  medido). Los datos leídos de Firestore nunca traen funciones. */
function esFieldValue(v: unknown): boolean {
  return !!v && typeof v === 'object' && typeof (v as { isEqual?: unknown }).isEqual === 'function';
}

function esObjetoPlano(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v) && !esFieldValue(v);
}

/** Base en memoria por 'coleccion/id'. */
type Base = Record<string, Record<string, any>>;

interface DobleDb {
  base: Base;
  /** Lo commiteado por cada transacción que terminó, en orden. */
  commits: EscrituraBatch[][];
  /** 'coleccion/id:campo' de cada FieldValue que el doble NO aplicó (no puede
   *  sumarlo sin leer la propiedad minificada del SDK). La base conserva el
   *  valor anterior en ese campo: se afirma sobre `commits`, no sobre la base. */
  fieldValuesNoAplicados: string[];
  /** Lectura fuera de la transacción: cuenta y devuelve lo guardado. */
  getById: jasmine.Spy;
  servicio: Pick<DbFirestoreService, 'getById' | 'generarId' | 'leerEnTransaccion' | 'commitEnTransaccion'>;
}

function crearDobleDb(): DobleDb {
  let n = 0;
  const base: Base = {};
  const commits: EscrituraBatch[][] = [];
  const fieldValuesNoAplicados: string[] = [];

  const tieneFieldValue = (v: unknown): boolean =>
    esFieldValue(v) || (!!v && typeof v === 'object' && Object.values(v as object).some(tieneFieldValue));
  const clonarDato = (v: unknown, donde: string): unknown => {
    if (tieneFieldValue(v)) throw new Error(`Doble: FieldValue fuera de 'actualizar'/'fusionar' (${donde}).`);
    return structuredClone(v);
  };

  /** 'actualizar': claves con punto, cada una sobre su camino; no toca hermanos. */
  const actualizar = (destino: Base, clave: string, data: Record<string, unknown>): void => {
    if (!destino[clave]) throw new Error(`Doble: 'actualizar' sobre ${clave}, que no existe (update de Firestore falla).`);
    const doc = destino[clave];
    for (const [k, v] of Object.entries(data)) {
      if (esFieldValue(v)) { fieldValuesNoAplicados.push(`${clave}:${k}`); continue; }
      const partes = k.split('.');
      let nodo = doc;
      partes.slice(0, -1).forEach(p => {
        if (!esObjetoPlano(nodo[p])) nodo[p] = {};
        nodo = nodo[p];
      });
      nodo[partes[partes.length - 1]] = structuredClone(v);
    }
  };

  /** 'fusionar' (set con merge): objetos anidados, merge en profundidad; una
   *  clave con punto se guarda literal, como en Firestore. */
  const fusionarEn = (destino: Record<string, any>, data: Record<string, unknown>, ruta: string): void => {
    for (const [k, v] of Object.entries(data)) {
      if (esFieldValue(v)) { fieldValuesNoAplicados.push(`${ruta}:${k}`); continue; }
      if (esObjetoPlano(v)) {
        if (!esObjetoPlano(destino[k])) destino[k] = {};
        fusionarEn(destino[k], v, `${ruta}.${k}`);
      } else {
        destino[k] = structuredClone(v);
      }
    }
  };

  const aplicar = (destino: Base, e: EscrituraBatch): void => {
    const clave = `${e.coleccion}/${e.id}`;
    switch (e.modo) {
      case 'crear':
      case 'reemplazar':
        destino[clave] = clonarDato(e.data, clave) as Record<string, any>;
        return;
      case 'eliminar':
        delete destino[clave];
        return;
      case 'actualizar':
        actualizar(destino, clave, e.data);
        return;
      case 'fusionar':
        destino[clave] ??= {};
        fusionarEn(destino[clave], e.data, clave);
        return;
    }
  };

  const getById = jasmine.createSpy('getById (lectura FUERA de la transacción)').and.callFake(
    async (col: string, id: string) => (base[`${col}/${id}`] ? structuredClone(base[`${col}/${id}`]) : null),
  );

  const servicio = {
    getById,
    generarId: () => `gen${++n}`,
    leerEnTransaccion: async (_tx: unknown, col: string, id: string) =>
      (base[`${col}/${id}`] ? structuredClone(base[`${col}/${id}`]) : null),
    /** Corre `armar` una vez y aplica sus escrituras todo o nada: se aplican
     *  sobre una copia de la base y se reemplaza al final, así que una que
     *  falle (un 'actualizar' sobre un documento inexistente) no deja nada. */
    commitEnTransaccion: async (armar: (tx: unknown) => Promise<{ escrituras: EscrituraBatch[]; resultado: unknown }>) => {
      const { escrituras, resultado } = await armar({});
      if (escrituras.length > 500) throw new Error(`Doble: ${escrituras.length} escrituras superan el límite de 500.`);
      const copia: Base = structuredClone(base);
      const antes = fieldValuesNoAplicados.length;
      try {
        escrituras.forEach(e => aplicar(copia, e));
      } catch (err) {
        fieldValuesNoAplicados.length = antes;
        throw err;
      }
      Object.keys(base).forEach(k => delete base[k]);
      Object.assign(base, copia);
      commits.push(escrituras);
      return resultado;
    },
  } as unknown as DobleDb['servicio'];

  return { base, commits, fieldValuesNoAplicados, getById, servicio };
}

/** Módulo de prueba con el doble: LogRegistroService real con un usuario no
 *  dev (para que el log se escriba y su lectura implícita se vea). */
function configurarModulo(doble: DobleDb): void {
  TestBed.configureTestingModule({
    providers: [
      { provide: Firestore, useValue: {} },
      { provide: DbFirestoreService, useValue: doble.servicio },
      { provide: UsuarioSesionService, useValue: { esRol: () => false, getUsuarioActual: () => ({ uid: 'u1', email: 'u@demo' }) } },
      { provide: ProveedorService, useValue: {} },
      { provide: NumeradorService, useValue: {} },
      { provide: StorageArchivosService, useValue: {} },
    ],
  });
}

describe('InformeLiqService.editarInformeOp — el doble en memoria (B3a: validado antes de juzgar nada)', () => {
  let doble: DobleDb;
  const commit = (escrituras: EscrituraBatch[]) =>
    doble.servicio.commitEnTransaccion(async () => ({ escrituras, resultado: null }));

  beforeEach(() => {
    doble = crearDobleDb();
    configurarModulo(doble);
    doble.base['informesLiq/liq1'] = {
      estado: 'emitido',
      valores: { totalTarifaBase: 100, descuentoTotal: -10, total: 90, totalContraParte: 70 },
      valoresFinancieros: { total: 90, totalCobrado: 0, totalAjustado: 0, saldo: 90 },
      estadoFinanciero: 'pendiente',
    };
  });

  describe("1. 'actualizar' con notación de punto", () => {
    it("'valores.total' aterriza en valores.total, no como clave literal con punto", async () => {
      await commit([{ coleccion: 'informesLiq', id: 'liq1', modo: 'actualizar', data: { 'valores.total': 120 } }]);
      const liq = doble.base['informesLiq/liq1'];
      expect(liq['valores']['total']).toBe(120);
      expect('valores.total' in liq).toBeFalse();
    });

    it('un campo anidado no pisa a sus hermanos', async () => {
      await commit([{
        coleccion: 'informesLiq', id: 'liq1', modo: 'actualizar',
        data: { 'valores.total': 120, 'valoresFinancieros.saldo': 120, estadoFinanciero: 'parcial' },
      }]);
      const liq = doble.base['informesLiq/liq1'];
      expect(liq['valores']).toEqual({ totalTarifaBase: 100, descuentoTotal: -10, total: 120, totalContraParte: 70 });
      expect(liq['valoresFinancieros']).toEqual({ total: 90, totalCobrado: 0, totalAjustado: 0, saldo: 120 });
      expect(liq['estadoFinanciero']).toBe('parcial');
      expect(liq['estado']).toBe('emitido');
    });

    it("'actualizar' sobre un documento inexistente falla y no aplica nada de la transacción", async () => {
      await expectAsync(commit([
        { coleccion: 'informesLiq', id: 'liq1', modo: 'actualizar', data: { 'valores.total': 1 } },
        { coleccion: 'informesLiq', id: 'noExiste', modo: 'actualizar', data: { 'valores.total': 1 } },
      ])).toBeRejectedWithError(/no existe/);
      expect(doble.base['informesLiq/liq1']['valores']['total']).toBe(90);
      expect(doble.commits).toEqual([]);
    });
  });

  it("2. 'reemplazar' reemplaza el documento entero (lo que no trae, desaparece)", async () => {
    doble.base['informesOp/inf1'] = { estado: 'liquidado', idInfLiq: 'liq1', bloqueadoPorContraparte: false, observacionInforme: 'x' };
    await commit([{ coleccion: 'informesOp', id: 'inf1', modo: 'reemplazar', data: { estado: 'proforma', idInfLiq: 'liq1' } }]);
    expect(doble.base['informesOp/inf1']).toEqual({ estado: 'proforma', idInfLiq: 'liq1' });
  });

  describe("3. 'fusionar' e increment", () => {
    it('medido: structuredClone(increment) NO lanza; da un objeto plano sin isEqual (un valor falso que no incrementa)', () => {
      const clonado = structuredClone(increment(5)) as unknown as Record<string, unknown>;
      expect(Object.getPrototypeOf(clonado)).toBe(Object.prototype);
      expect(clonado['_methodName']).toBe('increment');
      expect(typeof clonado['isEqual']).toBe('undefined');
      expect(esFieldValue(clonado)).toBeFalse();
      expect(esFieldValue(increment(5))).toBeTrue();
    });

    it("'fusionar' mergea en profundidad y crea el documento si no existe", async () => {
      doble.base['resumenesOp/r1'] = { metricas: { cantidad: 3, total: 300 }, clave: 'r1' };
      await commit([
        { coleccion: 'resumenesOp', id: 'r1', modo: 'fusionar', data: { metricas: { total: 400 } } },
        { coleccion: 'resumenesOp', id: 'r2', modo: 'fusionar', data: { clave: 'r2', metricas: { cantidad: 1 } } },
      ]);
      expect(doble.base['resumenesOp/r1']).toEqual({ metricas: { cantidad: 3, total: 400 }, clave: 'r1' });
      expect(doble.base['resumenesOp/r2']).toEqual({ clave: 'r2', metricas: { cantidad: 1 } });
    });

    it('un increment no se aplica ni se guarda como objeto plano: el campo conserva su valor y queda anotado', async () => {
      doble.base['resumenesOp/r1'] = { metricas: { cantidad: 3, total: 300 } };
      const escrituras: EscrituraBatch[] = [
        { coleccion: 'informesLiq', id: 'liq1', modo: 'actualizar', data: { 'valores.totalContraParte': increment(30) } },
        { coleccion: 'resumenesOp', id: 'r1', modo: 'fusionar', data: { metricas: { total: increment(50), cantidad: 4 } } },
      ];
      await commit(escrituras);
      expect(doble.base['informesLiq/liq1']['valores']['totalContraParte']).toBe(70);
      expect(doble.base['resumenesOp/r1']['metricas']).toEqual({ cantidad: 4, total: 300 });
      expect(doble.fieldValuesNoAplicados).toEqual([
        'informesLiq/liq1:valores.totalContraParte', 'resumenesOp/r1.metricas:total',
      ]);
      // Regla para B3b: el increment se afirma sobre lo commiteado.
      expect((doble.commits[0][0].data['valores.totalContraParte'] as { isEqual(o: unknown): boolean })
        .isEqual(increment(30))).toBeTrue();
    });

    it("un increment en 'reemplazar' o 'crear' lanza (Firestore no lo admite ahí)", async () => {
      await expectAsync(commit([{ coleccion: 'informesOp', id: 'x', modo: 'reemplazar', data: { n: increment(1) } }]))
        .toBeRejectedWithError(/FieldValue/);
    });
  });

  it('4. un cambio sembrado entre la copia del editor y el commit es lo que la transacción relee', async () => {
    const copiaDelEditor = structuredClone(doble.base['informesLiq/liq1']);
    // Concurrente: alguien factura la liquidación con el editor abierto.
    doble.base['informesLiq/liq1']['estado'] = 'facturado';
    let leido: Record<string, any> | null = null;
    await doble.servicio.commitEnTransaccion(async (tx: unknown) => {
      leido = await doble.servicio.leerEnTransaccion<Record<string, any>>(tx as never, 'informesLiq', 'liq1');
      leido!['estado'] = 'mutado por el caller';
      return { escrituras: [], resultado: null };
    });
    expect(copiaDelEditor['estado']).toBe('emitido');
    expect(leido!['estado']).toBe('mutado por el caller');
    // La lectura es un clon: mutarla no toca la base.
    expect(doble.base['informesLiq/liq1']['estado']).toBe('facturado');
  });

  describe('5. una lectura fuera de la transacción es visible (la red de EIL-3)', () => {
    const escritura: EscrituraBatch = { coleccion: 'informesLiq', id: 'liq1', modo: 'actualizar', data: { 'valores.total': 120 } };

    it('agregarAlBatch real SIN anterior lee con getById, y el doble lo cuenta', async () => {
      const escrituras = [escritura];
      await TestBed.inject(LogRegistroService).agregarAlBatch(escrituras, 'EDITAR', 'informesLiq', 'liq1', 'msj');
      expect(doble.getById).toHaveBeenCalledOnceWith('informesLiq', 'liq1');
      expect(escrituras.length).toBe(2);   // la entrada de log, con el diff de lo leído
    });

    it('agregarAlBatch real CON anterior no lee: getById en cero', async () => {
      const escrituras = [escritura];
      await TestBed.inject(LogRegistroService).agregarAlBatch(
        escrituras, 'EDITAR', 'informesLiq', 'liq1', 'msj', structuredClone(doble.base['informesLiq/liq1']),
      );
      expect(doble.getById).not.toHaveBeenCalled();
      expect(escrituras.length).toBe(2);
    });
  });
});
