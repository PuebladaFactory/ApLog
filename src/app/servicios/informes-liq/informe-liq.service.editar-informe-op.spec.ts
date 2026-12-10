import { TestBed } from '@angular/core/testing';
import { Firestore, increment } from '@angular/fire/firestore';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { NumeradorService } from 'src/app/servicios/numerador/numerador.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import { StorageArchivosService } from 'src/app/servicios/storage-archivos/storage-archivos.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { ConId } from 'src/app/interfaces/conId';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { Operacion } from 'src/app/interfaces/operacion';
import { ResultadoContraparteEdicion, ResultadoEdicionInformeOp } from 'src/app/interfaces/edicion-informe-op';
import { op } from 'src/app/shared/utils/cierre-op.fixtures';
import { errorTotalLiq } from 'src/app/shared/utils/finanzas.util';
import { InformeLiqService } from './informe-liq.service';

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

// ---------------------------------------------------------------------------
// B3b — el gesto sobre el doble validado. Los increment se afirman sobre
// doble.commits, nunca sobre la base (B3a: el doble no los aplica).
// ---------------------------------------------------------------------------

const VALORES_OP = {
  cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: 1000, adExtraValor: 0 },
  chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 800, aPagar: 800, adExtraValor: 0 },
};

/** La operación de un informe liquidado de los dos lados. */
function operacion(km: number): ConId<Operacion> {
  return {
    ...op({
      km,
      valoresNuevos: structuredClone(VALORES_OP),
      informeOpCliente: 'infCl', informeOpChofer: 'infCh',
      estado: { ciclo: 'cerrada', liquidacion: { cliente: true, chofer: false }, proforma: { cliente: false, chofer: false } },
    }),
    id: 'op1',
  } as ConId<Operacion>;
}

function informe(
  id: 'infCl' | 'infCh', tarifaBase: number, montoContra: number, cambios: Partial<InformeOpNuevo> = {},
): ConId<InformeOpNuevo> {
  const cliente = id === 'infCl';
  return {
    id, idInfOp: id, idOperacion: 'op1', tipo: cliente ? 'cliente' : 'chofer',
    entidad: { id: cliente ? 'cl1' : 'ch1' } as InformeOpNuevo['entidad'], fecha: '2026-11-10',
    valores: { tarifaBase, acompaniante: 0, kmMonto: 0, adExtra: 0, total: tarifaBase } as InformeOpNuevo['valores'],
    datosOperacion: {} as InformeOpNuevo['datosOperacion'],
    estado: cliente ? 'liquidado' : 'activo', bloqueadoPorContraparte: false,
    contraParte: { idInfOp: cliente ? 'infCh' : 'infCl', monto: montoContra, entidad: {} as InformeOpNuevo['entidad'] },
    idInfLiq: cliente ? 'liq1' : null, observacionInforme: '',
    ...cambios,
  };
}

/** Liquidación de cliente emitida: tarifa base 1000, un ajuste de −100. */
function liquidacion(cambios: Partial<InformeLiqNuevo> = {}): Partial<InformeLiqNuevo> {
  return {
    tipo: 'cliente', entidad: { id: 'cl1', razonSocial: 'Cliente', cuit: 1 } as InformeLiqNuevo['entidad'],
    estado: 'emitido', numeroInterno: 'LQCL-00000007', informesOp: ['infCl'],
    valores: {
      totalTarifaBase: 1000, totalAcompaniante: 0, totalKmMonto: 0, totalAdExtra: 0,
      descuentoTotal: -100, total: 900, totalContraParte: 800,
    } as InformeLiqNuevo['valores'],
    descuentos: [{ concepto: 'Ajuste', valor: -100 }],
    valoresFinancieros: { total: 900, totalCobrado: 0, totalAjustado: 0, saldo: 900 },
    estadoFinanciero: 'pendiente',
    ...cambios,
  };
}


describe('InformeLiqService.editarInformeOp — en transacción (B3b)', () => {
  let doble: DobleDb;
  let servicio: InformeLiqService;
  let registrarError: jasmine.Spy;

  /** La base como la dejó la liquidación: infCl liquidado en liq1 (tarifa
   *  base 1000, espejo 800), infCh activo (800, espejo 1000), la operación. */
  function sembrar(c: {
    infCl?: Partial<InformeOpNuevo>; infCh?: Partial<InformeOpNuevo>; liq?: Partial<InformeLiqNuevo>;
  } = {}): void {
    const { id: _a, idInfOp: _b, ...cl } = informe('infCl', 1000, 800, c.infCl);
    const { id: _c, idInfOp: _d, ...ch } = informe('infCh', 800, 1000, c.infCh);
    const { id: _e, idOperacion: _f, ...o } = operacion(50);
    doble.base['informesOp/infCl'] = cl;
    doble.base['informesOp/infCh'] = ch;
    doble.base['operaciones/op1'] = o;
    doble.base['informesLiq/liq1'] = liquidacion(c.liq);
  }

  /** Lo que devuelve el editor: km 50 → 60, tarifa base del cliente 1000 →
   *  1200, chofer 800 → 850; la contraparte (activa) completa. */
  function resultado(c: {
    copia?: Partial<InformeOpNuevo>; contra?: Partial<InformeOpNuevo>; contraparte?: ResultadoContraparteEdicion | null;
  } = {}): ResultadoEdicionInformeOp {
    const contraparte: ResultadoContraparteEdicion | null = c.contraparte !== undefined ? c.contraparte : {
      idInfOp: 'infCh', sync: 'completo', informe: informe('infCh', 850, 1200, c.contra),
      idInfLiq: null, montoPrevio: 1000,
    };
    return {
      operacionVieja: operacion(50), operacion: operacion(60),
      informeEditado: informe('infCl', 1200, 850, c.copia),
      contraparte,
    };
  }

  const liq1 = () => doble.base['informesLiq/liq1'];
  const escrituraLiq1 = () => doble.commits[0].find(e => e.coleccion === 'informesLiq' && e.id === 'liq1')!;

  beforeEach(() => {
    doble = crearDobleDb();
    configurarModulo(doble);
    servicio = TestBed.inject(InformeLiqService);
    registrarError = spyOn(TestBed.inject(LogRegistroService), 'registrarError').and.resolveTo();
  });

  describe('camino feliz (emitido)', () => {
    it('totales absolutos sobre la relectura, valoresFinancieros y estadoFinanciero derivado', async () => {
      sembrar({ liq: { estadoFinanciero: 'cobrado' } });   // desfasado a propósito: tiene que derivarse
      const r = await servicio.editarInformeOp(resultado(), 'msj');
      expect(r).toEqual({ exito: true, mensaje: 'Informe editado y liquidación recalculada correctamente.' });
      expect(liq1()['valores']).toEqual({
        totalTarifaBase: 1200, totalAcompaniante: 0, totalKmMonto: 0, totalAdExtra: 0,
        descuentoTotal: -100, total: 1100, totalContraParte: 850,
      });
      expect(liq1()['valoresFinancieros']).toEqual({ total: 1100, totalCobrado: 0, totalAjustado: 0, saldo: 1100 });
      expect(liq1()['estadoFinanciero']).toBe('pendiente');
      expect(escrituraLiq1().modo).toBe('actualizar');
      expect(doble.base['informesOp/infCl']['valores']['tarifaBase']).toBe(1200);
      expect(doble.base['operaciones/op1']['km']).toBe(60);
      expect(registrarError).not.toHaveBeenCalled();
    });

    it('la base del delta es el InformeOp RELEÍDO, no la copia del editor', async () => {
      // Entre la copia (1000) y el guardado, el informe y la liquidación pasaron a 1100.
      sembrar({
        infCl: { valores: { tarifaBase: 1100, acompaniante: 0, kmMonto: 0, adExtra: 0, total: 1100 } as InformeOpNuevo['valores'] },
        liq: {
          valores: { totalTarifaBase: 1100, totalAcompaniante: 0, totalKmMonto: 0, totalAdExtra: 0, descuentoTotal: -100, total: 1000, totalContraParte: 800 } as InformeLiqNuevo['valores'],
          valoresFinancieros: { total: 1000, totalCobrado: 0, totalAjustado: 0, saldo: 1000 },
        },
      });
      await servicio.editarInformeOp(resultado(), 'msj');
      // 1100 + (1200 − 1100), no 1100 + (1200 − 1000).
      expect(liq1()['valores']['totalTarifaBase']).toBe(1200);
      expect(liq1()['valores']['total']).toBe(1100);
    });

    it('no pisa lo imputado: el saldo descuenta lo cobrado y lo ajustado', async () => {
      sembrar({ liq: { valoresFinancieros: { total: 900, totalCobrado: 300, totalAjustado: 100, saldo: 500 } } });
      await servicio.editarInformeOp(resultado(), 'msj');
      expect(liq1()['valoresFinancieros']).toEqual({ total: 1100, totalCobrado: 300, totalAjustado: 100, saldo: 700 });
      expect(liq1()['estadoFinanciero']).toBe('parcial');
    });
  });

  describe('estadoFinanciero (EIL-8)', () => {
    it("el total baja a 0: queda 'cobrado'", async () => {
      sembrar();
      await servicio.editarInformeOp(resultado({
        copia: { valores: { tarifaBase: 100, acompaniante: 0, kmMonto: 0, adExtra: 0, total: 100 } as InformeOpNuevo['valores'] },
      }), 'msj');
      expect(liq1()['valores']['total']).toBe(0);
      expect(liq1()['valoresFinancieros']['saldo']).toBe(0);
      expect(liq1()['estadoFinanciero']).toBe('cobrado');
    });

    it("el total sube desde 0: vuelve a 'pendiente' (la dirección que importa)", async () => {
      sembrar({
        infCl: { valores: { tarifaBase: 100, acompaniante: 0, kmMonto: 0, adExtra: 0, total: 100 } as InformeOpNuevo['valores'] },
        liq: {
          valores: { totalTarifaBase: 100, totalAcompaniante: 0, totalKmMonto: 0, totalAdExtra: 0, descuentoTotal: -100, total: 0, totalContraParte: 800 } as InformeLiqNuevo['valores'],
          valoresFinancieros: { total: 0, totalCobrado: 0, totalAjustado: 0, saldo: 0 },
          estadoFinanciero: 'cobrado',
        },
      });
      await servicio.editarInformeOp(resultado(), 'msj');
      expect(liq1()['valores']['total']).toBe(1100);
      expect(liq1()['estadoFinanciero']).toBe('pendiente');
    });

    it("en 'borrador' no se escribe estadoFinanciero", async () => {
      sembrar({ infCl: { estado: 'proforma' }, liq: { estado: 'borrador', numeroInterno: null as unknown as string } });
      const r = await servicio.editarInformeOp(resultado({ copia: { estado: 'proforma' } }), 'msj');
      expect(r.exito).toBeTrue();
      expect('estadoFinanciero' in escrituraLiq1().data).toBeFalse();
      expect(liq1()['estadoFinanciero']).toBe('pendiente');
      expect(liq1()['valores']['total']).toBe(1100);
    });

    it('un documento sin estadoFinanciero se deriva igual (EIL-9)', async () => {
      sembrar();
      delete liq1()['estadoFinanciero'];
      await servicio.editarInformeOp(resultado(), 'msj');
      expect(liq1()['estadoFinanciero']).toBe('pendiente');
    });
  });

  describe('las guardas (EIL-4), con su texto (EIL-7)', () => {
    /** Corre el gesto y afirma un rechazo sin ninguna escritura. */
    async function rechaza(res: ResultadoEdicionInformeOp = resultado()): Promise<string> {
      const antes = structuredClone(doble.base);
      const r = await servicio.editarInformeOp(res, 'msj');
      expect(r.exito).toBeFalse();
      expect(doble.commits).toEqual([[]]);
      expect(doble.base).toEqual(antes);
      expect(registrarError).toHaveBeenCalledTimes(1);
      return r.mensaje;
    }

    it('G1, inexistente (inconsistencia): su propio texto, con el id', async () => {
      sembrar();
      delete doble.base['informesOp/infCl'];
      expect(await rechaza()).toBe('El informe de operación infCl ya no existe. No se guardó nada.');
    });

    it("G1: el informe salió de la liquidación (borrador eliminado: 'activo')", async () => {
      sembrar({ infCl: { estado: 'activo', idInfLiq: null } });
      expect(await rechaza()).toBe(
        "El informe de operación salió de la liquidación mientras lo editabas (ahora está 'activo'), " +
        'así que no se guardó nada. Editalo desde el listado de informes.',
      );
    });

    it("G1 es la única red cuando el informe sigue apuntando al ancla: 'anulado' con idInfLiq intacto (B5)", async () => {
      // Dato inconsistente a propósito: G2 no lo ve (el id coincide), así que
      // sin G1 el gesto escribiría sobre un informe anulado.
      sembrar({ infCl: { estado: 'anulado', idInfLiq: 'liq1' } });
      expect(await rechaza()).toBe(
        "El informe de operación salió de la liquidación mientras lo editabas (ahora está 'anulado'), " +
        'así que no se guardó nada. Editalo desde el listado de informes.',
      );
    });

    it("G2: el informe pasó a otra liquidación y la del ancla quedó 'revertido': sale G2, no G3", async () => {
      sembrar({ infCl: { estado: 'proforma', idInfLiq: 'liq2' }, liq: { estado: 'revertido' } });
      expect(await rechaza()).toBe(
        'El informe de operación pasó a otra liquidación mientras lo editabas, así que no se guardó nada. ' +
        'Volvé a abrirlo desde la liquidación nueva.',
      );
    });

    it('G3, inexistente (inconsistencia): el texto de siempre', async () => {
      sembrar();
      delete doble.base['informesLiq/liq1'];
      expect(await rechaza()).toBe('No existe el informe de liquidación liq1.');
    });

    it('G3a: la liquidación se facturó con el editor abierto (la carrera del síntoma 1)', async () => {
      sembrar({ liq: { estado: 'facturado' } });
      expect(await rechaza()).toBe(
        'La liquidación LQCL-00000007 se facturó mientras editabas el informe, así que no se guardó nada. ' +
        'Para corregir el informe hay que desvincular la factura primero.',
      );
    });

    it("G3b: la liquidación pasó a otro estado ('revertido')", async () => {
      sembrar({ liq: { estado: 'revertido' } });
      expect(await rechaza()).toBe(
        "La liquidación LQCL-00000007 pasó a 'revertido' mientras editabas el informe, así que no se guardó nada.",
      );
    });

    it('G4, operación inexistente (inconsistencia): el texto de InformeOpService.editar', async () => {
      sembrar();
      delete doble.base['operaciones/op1'];
      expect(await rechaza()).toBe('La operación 101 ya no existe. No se guardó nada.');
    });

    it('G4: la operación cambió con el editor abierto (mensajeOperacionCambio)', async () => {
      sembrar();
      doble.base['operaciones/op1']['km'] = 55;
      expect(await rechaza()).toBe('La operación 101 cambió desde que la abriste (km). Volvé a abrirla para ver los cambios.');
    });

    it('G4 no salta por las banderas de estado que escribe Liquidación', async () => {
      sembrar();
      doble.base['operaciones/op1']['estado'] = {
        ciclo: 'liquidada', liquidacion: { cliente: true, chofer: true }, proforma: { cliente: false, chofer: false },
      };
      expect((await servicio.editarInformeOp(resultado(), 'msj')).exito).toBeTrue();
    });

    it('G5: la contraparte pasó a un borrador con el editor abierto (el texto extraído en B1)', async () => {
      sembrar({ infCh: { estado: 'proforma', idInfLiq: 'liqCh' } });
      expect(await rechaza()).toBe(
        'La contraparte (InformeOp infCh) cambió de estado desde que abriste el editor ' +
        "(estaba 'activo', ahora 'proforma'). Volvé a abrirlo para ver los cambios.",
      );
    });

    it('errorTotalLiq: un total negativo rechaza sin escribir, con su texto', async () => {
      sembrar();
      const mensaje = await rechaza(resultado({
        copia: { valores: { tarifaBase: 0, acompaniante: 0, kmMonto: 0, adExtra: 0, total: 0 } as InformeOpNuevo['valores'] },
      }));
      expect(mensaje).toBe(errorTotalLiq(-100)!);
    });
  });

  describe('EIL-5: lo que el editor no posee sale del releído', () => {
    it("borrador emitido con el editor abierto: copia 'proforma', releído 'liquidado' → escribe 'liquidado'", async () => {
      sembrar({ infCl: { estado: 'liquidado' } });
      const r = await servicio.editarInformeOp(resultado({ copia: { estado: 'proforma' } }), 'msj');
      expect(r.exito).toBeTrue();
      expect(doble.base['informesOp/infCl']['estado']).toBe('liquidado');
      expect(doble.base['informesOp/infCl']['idInfLiq']).toBe('liq1');
    });

    it('bloqueadoPorContraparte del releído, en las dos direcciones', async () => {
      sembrar({ infCl: { bloqueadoPorContraparte: true } });
      await servicio.editarInformeOp(resultado({ copia: { bloqueadoPorContraparte: false } }), 'msj');
      expect(doble.base['informesOp/infCl']['bloqueadoPorContraparte']).toBeTrue();

      doble.commits.length = 0;
      sembrar({ infCl: { bloqueadoPorContraparte: false } });
      await servicio.editarInformeOp(resultado({ copia: { bloqueadoPorContraparte: true } }), 'msj');
      expect(doble.base['informesOp/infCl']['bloqueadoPorContraparte']).toBeFalse();
    });

    it("la contraparte en 'completo' también: su bandera del releído, lo demás de la copia", async () => {
      sembrar({ infCh: { bloqueadoPorContraparte: false } });
      await servicio.editarInformeOp(resultado({ contra: { bloqueadoPorContraparte: true } }), 'msj');
      const ch = doble.base['informesOp/infCh'];
      expect(ch['bloqueadoPorContraparte']).toBeFalse();
      expect(ch['contraParte']['monto']).toBe(1200);
      expect(ch['valores']['tarifaBase']).toBe(850);
    });
  });

  describe('lecturas y escrituras', () => {
    it('EIL-3: getById en cero durante todo el gesto (los EDITAR salen de lo releído)', async () => {
      sembrar();
      await servicio.editarInformeOp(resultado(), 'msj');
      expect(doble.getById).not.toHaveBeenCalled();
      const logs = doble.commits[0].filter(e => e.coleccion === 'registroLog').map(e => [e.data.coleccion, e.data.idObjet]);
      expect(logs).toEqual([['operaciones', 'op1'], ['informesOp', 'infCl'], ['informesOp', 'infCh'], ['informesLiq', 'liq1']]);
    });

    it("contraparte en 'soloMonto': su monto parcial y el increment del InformeLiq de la contraparte (sobre commits)", async () => {
      sembrar({ infCh: { estado: 'proforma', idInfLiq: 'liqCh', contraParte: { idInfOp: 'infCl', monto: 1000, entidad: {} as InformeOpNuevo['entidad'] } } });
      doble.base['informesLiq/liqCh'] = { valores: { totalContraParte: 1000 } };
      const r = await servicio.editarInformeOp(resultado({
        contraparte: { idInfOp: 'infCh', sync: 'soloMonto', informe: { contraParte: { monto: 1200 } }, idInfLiq: 'liqCh', montoPrevio: 999 },
      }), 'msj');
      expect(r.exito).toBeTrue();
      expect(doble.getById).not.toHaveBeenCalled();
      expect(doble.base['informesOp/infCh']['contraParte']['monto']).toBe(1200);
      expect(doble.base['informesOp/infCh']['estado']).toBe('proforma');
      const delta = doble.commits[0].find(e => e.coleccion === 'informesLiq' && e.id === 'liqCh')!;
      // Δ con el monto releído (1000), no con el montoPrevio del editor (999).
      expect((delta.data['valores.totalContraParte'] as { isEqual(o: unknown): boolean }).isEqual(increment(200))).toBeTrue();
      expect(doble.fieldValuesNoAplicados).toContain('informesLiq/liqCh:valores.totalContraParte');
    });

    it('una excepción del armado vuelve como error con el prefijo de siempre y pasa por registrarError', async () => {
      sembrar();
      const r = resultado();
      r.operacion.valoresNuevos = null;
      const res = await servicio.editarInformeOp(r, 'msj');
      expect(res.exito).toBeFalse();
      expect(res.mensaje).toMatch(/^Error al guardar la edición: /);
      expect(doble.commits).toEqual([]);
      expect(registrarError).toHaveBeenCalledTimes(1);
    });
  });
});
