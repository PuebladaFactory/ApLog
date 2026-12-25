import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { InformeEntidades } from './h1-entidades.util';
import { prepararEntidades } from './h1-entidades.service';
import { prepararMapeo } from './h0-mapeo.service';
import { COLECCION_MAPEO, leerMapeo } from './mapeo-ids-persistencia.util';
import { problemasDelPlan } from './validacion-plan.util';

/* La base del modelo viejo, sintética y en memoria. El mapeo lo arma H0 de verdad. */
type Doc = Record<string, any>;
type Base = Record<string, Record<string, Doc>>;

const direccion = () => ({ provincia: 'P', municipio: 'M', localidad: 'L', domicilio: 'D 1' });
const tipo = (...activos: string[]) => ({
  general: activos.includes('general'), especial: activos.includes('especial'),
  eventual: activos.includes('eventual'), personalizada: activos.includes('personalizada'),
});
const contacto = (telefono: unknown = '11 4444-5555') =>
  ({ puesto: 'Compras', apellido: 'Uno', nombre: 'Dos', telefono, email: 'c@ejemplo.test' });
const vehiculo = (dominio: string, catOrden = 1): Doc => ({
  dominio, marca: 'Marca', modelo: 'Modelo', tipoCombustible: ['gasoil'],
  categoria: { catOrden, nombre: 'texto tipeado' }, segSat: true, satelital: 'Sat',
  tarjetaCombustible: true, refrigeracion: null, publicidad: false,
});
const empresa = (razonSocial: string): Doc => ({
  razonSocial, cuit: 30111111118, condFiscal: 'RI', direccionFiscal: direccion(),
  direccionOperativa: direccion(), contactos: [contacto()], tarifaTipo: tipo('general'),
  tarifaAsignada: true, idTarifa: 170, type: 'added',
});
const chofer = (idChofer: number, idProveedor = 0, vehiculos: Doc[] = [vehiculo('AAA111')]): Doc => ({
  idChofer, idProveedor, nombre: 'Nombre', apellido: `Apellido${idChofer}`, cuit: 20111111112,
  fechaNac: '1980-05-10', email: 'x@ejemplo.test', celularContacto: '1144445555', celularEmergencia: '',
  contactoEmergencia: 'Alguien', direccion: direccion(), condFiscal: 'Monotributo', vehiculo: vehiculos,
  tarifaTipo: tipo('general'), tarifaAsignada: false, idTarifa: 0, id: 'x', type: 'added',
  activo: true, visible: true,
});
const operacion = (idOperacion: number, ch: Doc, patenteChofer: string, fecha = '2025-06-10'): Doc =>
  ({ idOperacion, fecha, cliente: { idCliente: 1001 }, chofer: ch, patenteChofer });
/** El chofer embebido en una operación: sin algunos campos y con otros de más. */
const snapshot = (idChofer: number, idProveedor = 0, vehiculos?: Doc[]): Doc => {
  const { condFiscal, activo, visible, ...resto } = chofer(idChofer, idProveedor, vehiculos);
  return { ...resto, hojaDeRuta: '1', observaciones: '', tEventual: false };
};
const general = (nombres = ['Mini', 'Maxi']) => ({ cargasGenerales: nombres.map((nombre, i) => ({ orden: i + 1, nombre, valor: 1 })) });

function base(): Base {
  return {
    clientes: {
      cli1: { ...empresa('Cliente Uno'), idCliente: 1001, activo: true, vendedor: [5001, 5002] },
      cli2: { ...empresa('Cliente Dos'), idCliente: 1002, activo: false, visible: false, contactos: [] },
    },
    proveedores: { pr1: { ...empresa('Proveedor Uno'), idProveedor: 3001 } },
    choferes: {
      ch1: chofer(2001, 0, [vehiculo('AAA111'), vehiculo('AAA111', 2)]),
      ch2: chofer(2002, 3001, [vehiculo('BBB222')]),
    },
    vendedores: {
      v1: {
        idVendedor: 5001, activo: true, asignaciones: [{ idAsignacion: 1, idCliente: 1001, porcentaje: 60 }],
        datosPersonales: { nombre: 'Ana', apellido: 'Venta', cuit: '27111111114', celular: '1144445555', mail: 'v@ejemplo.test' },
      },
      v2: {
        idVendedor: 5002, activo: true, asignaciones: [{ idAsignacion: 2, idCliente: 1001, porcentaje: 40 }],
        datosPersonales: { nombre: 'Leo', apellido: 'Venta', cuit: '20-22222222-3', celular: '', mail: '' },
      },
    },
    vehiculos: {},
    operaciones: {
      op1: operacion(9001, chofer(2001), 'AAA111'),
      // Dos choferes borrados: uno directo y uno de proveedor.
      op2: operacion(9002, snapshot(2900, 0, [vehiculo('CCC-333')]), 'CCC333'),
      op3: operacion(9003, snapshot(2901, 3001, [vehiculo('DDD444'), vehiculo('EEE555', 2)]), 'ddd 444'),
    },
    tarifasGralChofer: { g1: general() },
    tarifasGralCliente: { g2: general() },
    tarifasGralProveedor: { g3: general() },
  };
}

function lector(b: Base) {
  return async (c: string) => Object.entries(b[c] ?? {}).map(([id, data]) => ({ id, data: structuredClone(data) }));
}

function aplicar(b: Base, escrituras: EscrituraBatch[]) {
  for (const e of escrituras) {
    b[e.coleccion] ??= {};
    if (e.modo === 'eliminar') delete b[e.coleccion][e.id];
    else b[e.coleccion][e.id] = structuredClone(e.data);
  }
}

async function correrH0(b: Base) {
  aplicar(b, (await prepararMapeo(lector(b), '2026-12-25', '2026-12-25T12:00:00.000Z')).escrituras);
}

const preparar = (b: Base) =>
  prepararEntidades(lector(b), async () => leerMapeo(await lector(b)(COLECCION_MAPEO)));

/** Cambia la base, corre H0 y prepara H1. */
async function plan(cambiar: (b: Base) => void = () => {}) {
  const b = base();
  cambiar(b);
  await correrH0(b);
  const p = await preparar(b);
  const doc = (coleccion: string, id: string) =>
    p.escrituras.find(e => e.coleccion === coleccion && e.id === id)?.data as Doc;
  return { b, p, doc, informe: p.informe as InformeEntidades };
}

describe('H1 — entidades y vehículos', () => {
  describe('el caso sano', () => {
    it('sin bloqueos, avisos ni problemas de plan; todo en modo reemplazar', async () => {
      const { p } = await plan();
      expect(p.bloqueos).toEqual([]);
      expect(p.avisos).toEqual([]);
      expect(problemasDelPlan(p.escrituras)).toEqual([]);
      expect(p.escrituras.every(e => e.modo === 'reemplazar')).toBeTrue();
      expect(p.conteos).toEqual({
        clientes: 2, choferes: 2, choferesRecreados: 2, proveedores: 1, vendedores: 2,
        vehiculosDeChofer: 2, vehiculosDeProveedor: 1, vehiculosDeRecreados: 3, nombresDeCategoria: 2,
        clientesConComisiones: 1, asignaciones: 2,
        clientes_personalizada: 0, clientes_especial: 0, clientes_general: 2, clientes_eventual: 0,
        choferes_especial: 0, choferes_general: 2, choferes_eventual: 0, choferes_heredaDelProveedor: 2,
        proveedores_especial: 0, proveedores_general: 1, proveedores_eventual: 0,
        documentosAEscribir: 15,
      });
      expect(p.escrituras.length).toBe(15);
    });

    it('cliente: la forma exacta de la interfaz, con las comisiones de sus dos vendedores', async () => {
      const { doc } = await plan();
      expect(doc('clientes', 'cli1')).toEqual({
        razonSocial: 'Cliente Uno', cuit: 30111111118, condFiscal: 'RI',
        direccionFiscal: direccion(), direccionOperativa: direccion(),
        contactos: [{ ...contacto(), telefono: 1144445555 }],
        tarifasHabilitadas: [{ nivel: 'general' }], perfilesFacturacion: [], vendedor: [],
        comisionesVenta: [{ idVendedor: 'v1', porcentaje: 60 }, { idVendedor: 'v2', porcentaje: 40 }],
        activo: true, visible: true,
      });
      expect(doc('clientes', 'cli2')).toEqual(jasmine.objectContaining({ comisionesVenta: [], activo: false, visible: false }));
    });

    it('proveedor: sin vendedor ni comisionesVenta, activo', async () => {
      const { doc } = await plan();
      expect(doc('proveedores', 'pr1')).toEqual({
        razonSocial: 'Proveedor Uno', cuit: 30111111118, condFiscal: 'RI',
        direccionFiscal: direccion(), direccionOperativa: direccion(),
        contactos: [{ ...contacto(), telefono: 1144445555 }],
        tarifasHabilitadas: [{ nivel: 'general' }], perfilesFacturacion: [], activo: true, visible: true,
      });
    });

    it('chofer directo y de proveedor', async () => {
      const { doc } = await plan();
      expect(doc('choferes', 'ch1')).toEqual({
        datosPersonales: {
          nombre: 'Nombre', apellido: 'Apellido2001', cuit: 20111111112, fechaNac: '1980-05-10',
          email: 'x@ejemplo.test', celularContacto: 1144445555, celularEmergencia: 0,
          contactoEmergencia: 'Alguien', direccion: direccion(),
        },
        condFiscal: 'Monotributo', contratacion: { tipo: 'directo' },
        tarifasHabilitadas: [{ nivel: 'general' }], perfilesFacturacion: [], activo: true, visible: true,
      });
      expect(doc('choferes', 'ch2')).toEqual(jasmine.objectContaining({
        contratacion: { tipo: 'proveedor', idProveedor: 'pr1' }, tarifasHabilitadas: null,
      }));
    });

    it('vendedor: la forma de VendedorService.normalizar', async () => {
      const { doc } = await plan();
      expect(doc('vendedores', 'v2')).toEqual({
        datosPersonales: { nombre: 'Leo', apellido: 'Venta', cuit: 20222222223, celular: '', email: '' }, activo: true,
      });
      expect(doc('vendedores', 'v1')['datosPersonales'].email).toBe('v@ejemplo.test');
    });

    it('chofer recreado: desde la operación, inactivo, no visible y con el id del mapeo', async () => {
      const { doc, informe } = await plan();
      expect(doc('choferes', 'mig_chofer_2900')).toEqual({
        ...doc('choferes', 'ch1'),
        datosPersonales: { ...doc('choferes', 'ch1')['datosPersonales'], apellido: 'Apellido2900' },
        condFiscal: '', activo: false, visible: false,
      });
      expect(informe.choferesRecreados.map(c => [c.legado, c.vehiculos, c.patentesSinVehiculo]))
        .toEqual([['2900', ['CCC-333'], []], ['2901', ['DDD444', 'EEE555'], []]]);
    });

    it('activo y visible ausentes: true, sin aviso', async () => {
      const { p, doc } = await plan(b => { delete b['choferes']['ch1']['activo']; delete b['choferes']['ch1']['visible']; });
      expect(doc('choferes', 'ch1')).toEqual(jasmine.objectContaining({ activo: true, visible: true }));
      expect(p.avisos).toEqual([]);
    });
  });

  describe('vehículos', () => {
    it('el dueño: el chofer si es directo, su proveedor si es de proveedor, y lo mismo en un recreado', async () => {
      const { doc } = await plan();
      const duenio = (id: string) => doc('vehiculos', id)['asignadoA'];
      expect(duenio('mig_vehiculo_ch1_0')).toEqual({ tipo: 'chofer', idChofer: 'ch1' });
      expect(duenio('mig_vehiculo_ch2_0')).toEqual({ tipo: 'proveedor', idProveedor: 'pr1' });
      expect(duenio('mig_vehiculo_mig_chofer_2900_0')).toEqual({ tipo: 'chofer', idChofer: 'mig_chofer_2900' });
      expect(duenio('mig_vehiculo_mig_chofer_2901_1')).toEqual({ tipo: 'proveedor', idProveedor: 'pr1' });
    });

    it('dos con la misma patente en un chofer son dos documentos; la categoría toma el nombre por orden', async () => {
      const { doc } = await plan();
      const { categoria, ...resto } = vehiculo('AAA111');
      expect(doc('vehiculos', 'mig_vehiculo_ch1_0')).toEqual({
        ...resto, categoria: { catOrden: 1, nombre: 'Mini' }, asignadoA: { tipo: 'chofer', idChofer: 'ch1' },
      });
      expect(doc('vehiculos', 'mig_vehiculo_ch1_1')['dominio']).toBe('AAA111');
      expect(doc('vehiculos', 'mig_vehiculo_ch1_1')['categoria']).toEqual({ catOrden: 2, nombre: 'Maxi' });
    });

    it('dos corridas sobre la misma base dan el mismo plan, con los mismos ids', async () => {
      const b = base();
      await correrH0(b);
      const [p1, p2] = [await preparar(b), await preparar(b)];
      expect(p2.escrituras).toEqual(p1.escrituras);
      expect(p2.conteos).toEqual(p1.conteos);
    });

    it('sin dominio: aviso', async () => {
      const { p } = await plan(b => { b['choferes']['ch1']['vehiculo'][0].dominio = ' '; });
      expect(p.avisos.length).toBe(1);
      expect(p.avisos[0]).toContain('vehiculo[0] sin dominio');
    });
  });

  describe('teléfonos', () => {
    it('dos números o letras: 0 y aviso con el texto original; nunca NaN', async () => {
      const { p, doc } = await plan(b => {
        b['choferes']['ch1']['celularContacto'] = '1144445555 / 1166667777';
        b['choferes']['ch1']['celularEmergencia'] = 'no tiene';
        b['clientes']['cli1']['contactos'] = [contacto('11 5555-6666'), contacto('int. 4')];
      });
      const dp = doc('choferes', 'ch1')['datosPersonales'];
      expect([dp.celularContacto, dp.celularEmergencia]).toEqual([0, 0]);
      expect(doc('clientes', 'cli1')['contactos'].map((c: Doc) => c['telefono'])).toEqual([1155556666, 0]);
      expect(p.avisos.length).toBe(3);
      expect(p.avisos.some(a => a.includes('celularContacto') && a.includes('1144445555 / 1166667777'))).toBeTrue();
      expect(p.avisos.some(a => a.includes('clientes/cli1 (Cliente Uno)') && a.includes('contactos[1].telefono') && a.includes('int. 4'))).toBeTrue();
      expect(problemasDelPlan(p.escrituras)).toEqual([]);
    });
  });

  describe('pre-condiciones: el plan sale vacío', () => {
    async function conBase(cambiar: (b: Base) => void) {
      const b = base();
      await correrH0(b);
      cambiar(b);
      const p = await preparar(b);
      expect(p.escrituras).toEqual([]);
      return p.bloqueos;
    }

    it('vehiculos con documentos', async () => {
      expect((await conBase(b => { b['vehiculos']['x'] = {}; }))[0]).toContain('vehiculos tiene 1');
    });

    it('un chofer con datosPersonales, o cualquier entidad con tarifasHabilitadas', async () => {
      expect(await conBase(b => { b['choferes']['ch1']['datosPersonales'] = {}; })).toEqual([jasmine.stringContaining('choferes: 1')]);
      for (const c of ['clientes', 'choferes', 'proveedores']) {
        const b = await conBase(x => { Object.values(x[c])[0]['tarifasHabilitadas'] = null; });
        expect(b).toEqual([jasmine.stringContaining(`${c}: 1 documentos ya parecen migrados`)]);
      }
    });

    it('sobre su propia salida', async () => {
      const b = base();
      await correrH0(b);
      aplicar(b, (await preparar(b)).escrituras);
      const p = await preparar(b);
      expect(p.escrituras).toEqual([]);
      expect(p.bloqueos.some(x => x.includes('ya parecen migrados'))).toBeTrue();
    });

    it('sin mapeo', async () => {
      expect((await conBase(b => { b[COLECCION_MAPEO] = {}; }))[0]).toContain('Ejecutá H0');
    });

    it('un documento que el mapeo no tiene, uno que falta y uno con otro id', async () => {
      const nuevo = await conBase(b => { b['clientes']['cli3'] = { ...empresa('Tres'), idCliente: 1003 }; });
      expect(nuevo.length).toBe(2);
      expect(nuevo[0]).toContain('clientes/cli3');
      expect(nuevo[1]).toContain('3 documentos y 2 entradas');
      expect(await conBase(b => { delete b['choferes']['ch2']; })).toEqual([jasmine.stringContaining('1 documentos y 2 entradas')]);
      expect(await conBase(b => {
        b['proveedores']['otro'] = b['proveedores']['pr1'];
        delete b['proveedores']['pr1'];
      })).toEqual([jasmine.stringContaining('resuelve a pr1')]);
    });
  });

  describe('bloqueos', () => {
    const casos: [string, (b: Base) => void, string][] = [
      ['cuit que no es un entero positivo', b => { b['clientes']['cli1']['cuit'] = '30111111118'; }, 'el cuit no es un entero positivo'],
      ['cuit de vendedor sin dígitos', b => { b['vendedores']['v1']['datosPersonales'].cuit = ''; }, 'el cuit no es un entero positivo'],
      ['proveedor con personalizada', b => { b['proveedores']['pr1']['tarifaTipo'] = tipo('personalizada'); }, "da 'personalizada'"],
      ['chofer con personalizada', b => { b['choferes']['ch1']['tarifaTipo'] = tipo('personalizada'); }, "da 'personalizada'"],
      ['idProveedor que no resuelve', b => { b['choferes']['ch1']['idProveedor'] = 3999; }, 'no es 0 ni resuelve'],
      ['idProveedor ausente', b => { delete b['choferes']['ch1']['idProveedor']; }, 'no es 0 ni resuelve'],
      ['asignación a un cliente que no resuelve', b => { b['vendedores']['v1']['asignaciones'][0].idCliente = 1999; }, 'cliente que no resuelve'],
      ['porcentaje 0', b => { b['vendedores']['v1']['asignaciones'][0].porcentaje = 0; }, 'fuera de (0, 100]'],
      ['porcentaje 101', b => { b['vendedores']['v1']['asignaciones'][0].porcentaje = 101; }, 'fuera de (0, 100]'],
      ['porcentaje texto', b => { b['vendedores']['v1']['asignaciones'][0].porcentaje = '5'; }, 'fuera de (0, 100]'],
      ['el mismo vendedor dos veces en un cliente', b => {
        b['vendedores']['v1']['asignaciones'] = [1, 2].map(idAsignacion => ({ idAsignacion, idCliente: 1001, porcentaje: 5 }));
      }, 'dos veces asignado'],
      ['suma mayor que 100', b => { b['vendedores']['v1']['asignaciones'][0].porcentaje = 61; }, 'suman 101'],
      ['vendedor inactivo con asignaciones', b => { b['vendedores']['v1']['activo'] = false; }, 'está inactivo'],
      ['tarifasGralChofer vacía', b => { b['tarifasGralChofer'] = {}; }, 'tiene 0 documentos'],
      ['tarifasGralChofer con dos', b => { b['tarifasGralChofer']['g9'] = general(); }, 'tiene 2 documentos'],
      ['orden repetido', b => { b['tarifasGralChofer']['g1']['cargasGenerales'][1].orden = 1; }, 'orden 1 repetido'],
      ['catOrden sin categoría', b => { b['choferes']['ch1']['vehiculo'][0].categoria.catOrden = 9; }, 'catOrden 9'],
      ['recreado sin vehiculo[] en su operación', b => { b['operaciones']['op2']['chofer'].vehiculo = 'x'; }, 'no trae vehiculo[]'],
    ];
    for (const [nombre, cambiar, texto] of casos) {
      it(nombre, async () => {
        const { p } = await plan(cambiar);
        expect(p.bloqueos.some(x => x.includes(texto))).withContext(p.bloqueos.join('\n')).toBeTrue();
      });
    }

    it('recreado cuya operación fuente no existe', async () => {
      const b = base();
      await correrH0(b);
      delete b['operaciones']['op2'];
      expect((await preparar(b)).bloqueos).toEqual([jasmine.stringContaining('operaciones/op2) no existe')]);
    });

    it('sin tabla de categorías, un solo bloqueo y no uno por vehículo', async () => {
      const { p } = await plan(b => { b['tarifasGralChofer'] = {}; });
      expect(p.bloqueos.length).toBe(1);
    });

    it('vendedor inactivo sin asignaciones, y suma de exactamente 100: no bloquean', async () => {
      const { p } = await plan(b => {
        b['vendedores']['v3'] = { ...structuredClone(b['vendedores']['v2']), idVendedor: 5003, activo: false, asignaciones: [] };
      });
      expect(p.bloqueos).toEqual([]);
    });
  });

  describe('avisos', () => {
    const casos: [string, (b: Base) => void, string][] = [
      ['campo del modelo ausente', b => { delete b['clientes']['cli1']['condFiscal']; }, 'condFiscal ausente'],
      ['campo de otro tipo', b => { b['choferes']['ch1']['email'] = 7; }, 'email con un valor inesperado (7)'],
      ['dirección ausente', b => { delete b['proveedores']['pr1']['direccionFiscal']; }, 'direccionFiscal ausente'],
      ['fecha de nacimiento sin interpretar', b => { b['choferes']['ch1']['fechaNac'] = '10/05/1980'; }, 'fechaNac no se puede interpretar'],
      ['campo desconocido', b => { b['choferes']['ch1']['clave rara'] = 'x'; }, 'campo desconocido "clave rara"'],
      ['campo desconocido en un vehículo', b => { b['choferes']['ch1']['vehiculo'][0].color = 'rojo'; }, 'campo desconocido "vehiculo[0].color"'],
      ['cliente.vendedor no coincide', b => { b['clientes']['cli1']['vendedor'] = [5001]; }, 'no coincide con las asignaciones'],
      ['cliente.vendedor sin asignaciones', b => { b['clientes']['cli2']['vendedor'] = [5001]; }, 'no coincide con las asignaciones'],
      ['otra General nombra distinto el mismo orden', b => { b['tarifasGralCliente']['g2'] = general(['Mini', 'Furgón']); }, 'la categoría de orden 2'],
    ];
    for (const [nombre, cambiar, texto] of casos) {
      it(nombre, async () => {
        const { p } = await plan(cambiar);
        expect(p.avisos.length).withContext(p.avisos.join('\n')).toBe(1);
        expect(p.avisos[0]).toContain(texto);
        expect(p.bloqueos).toEqual([]);
      });
    }

    it('patentes de un recreado que no están entre sus vehículos, con la cantidad; las descartadas no cuentan', async () => {
      const { p, informe } = await plan(b => {
        b['operaciones']['op4'] = operacion(8001, snapshot(2900, 0, [vehiculo('FFF666')]), 'fff-666', '2025-01-10');
        b['operaciones']['op5'] = operacion(8002, snapshot(2900, 0, [vehiculo('FFF666')]), 'FFF666', '2025-01-11');
        b['operaciones']['op6'] = operacion(8003, snapshot(2900), 'GGG777', '2012-01-01');
      });
      expect(p.avisos.length).toBe(1);
      expect(p.avisos[0]).toContain('FFF666 (2 operaciones)');
      expect(informe.choferesRecreados[0].patentesSinVehiculo).toEqual([{ patente: 'FFF666', operaciones: 2 }]);
    });
  });

  describe('tarifas habilitadas', () => {
    it('cada nivel, y el informe lista lo que no es general', async () => {
      const { p, doc, informe } = await plan(b => {
        b['clientes']['cli1']['tarifaTipo'] = tipo('personalizada');
        b['clientes']['cli2']['tarifaTipo'] = tipo('eventual');
        b['choferes']['ch1']['tarifaTipo'] = tipo('especial');
        b['choferes']['ch2']['tarifaTipo'] = tipo('especial');
      });
      expect(doc('clientes', 'cli1')['tarifasHabilitadas']).toEqual([{ nivel: 'personalizada' }]);
      expect(doc('clientes', 'cli2')['tarifasHabilitadas']).toEqual([{ nivel: 'eventual' }]);
      expect(doc('choferes', 'ch1')['tarifasHabilitadas']).toEqual([{ nivel: 'especial' }]);
      expect(doc('choferes', 'ch2')['tarifasHabilitadas']).toBeNull();
      expect(informe.nivelesARevisar).toEqual({
        clientes: { personalizada: [{ id: 'cli1', nombre: 'Cliente Uno' }], eventual: [{ id: 'cli2', nombre: 'Cliente Dos' }] },
        choferes: { especial: [{ id: 'ch1', nombre: 'Apellido2001 Nombre' }] },
        proveedores: {},
      });
      expect(informe.choferesDeProveedorConOtroNivel.map(c => [c.id, c.nivelViejo])).toEqual([['ch2', 'especial']]);
      expect(p.bloqueos).toEqual([]);
      expect(p.avisos).toEqual([]);
    });

    it('más de un nivel en true, o ninguno: aviso', async () => {
      const varios = await plan(b => { b['clientes']['cli1']['tarifaTipo'] = tipo('general', 'especial'); });
      expect(varios.p.avisos).toEqual([jasmine.stringContaining('más de un nivel en true (general, especial)')]);
      expect(varios.doc('clientes', 'cli1')['tarifasHabilitadas']).toEqual([{ nivel: 'especial' }]);
      const ninguno = await plan(b => { b['clientes']['cli1']['tarifaTipo'] = tipo(); });
      expect(ninguno.p.avisos).toEqual([jasmine.stringContaining('ningún nivel en true')]);
      expect(ninguno.doc('clientes', 'cli1')['tarifasHabilitadas']).toEqual([{ nivel: 'general' }]);
    });
  });

  describe('verificación', () => {
    async function trasEscribir(alterar: (b: Base) => void) {
      const { b, p } = await plan();
      aplicar(b, p.escrituras);
      alterar(b);
      return p.verificar();
    }

    it('lo escrito tal cual da bien', async () => {
      expect(await trasEscribir(() => {})).toEqual([]);
    });

    it('un documento de más, uno de menos y un campo distinto', async () => {
      expect(await trasEscribir(b => { b['clientes']['otro'] = {}; })).toEqual([jasmine.stringContaining('clientes/otro: está en la base')]);
      expect(await trasEscribir(b => { delete b['vendedores']['v1']; })).toEqual([jasmine.stringContaining('vendedores/v1: no está')]);
      expect(await trasEscribir(b => { b['clientes']['cli1']['cuit'] = 1; })).toEqual([jasmine.stringContaining('distinto de lo planeado en cuit')]);
    });

    it('un campo que se quita, un vehículo de un chofer de proveedor y referencias que no existen', async () => {
      expect((await trasEscribir(b => { b['choferes']['ch1']['idTarifa'] = 1; })).some(x => x.includes('conserva campos'))).toBeTrue();
      expect((await trasEscribir(b => {
        b['vehiculos']['mig_vehiculo_ch2_0']['asignadoA'] = { tipo: 'chofer', idChofer: 'ch2' };
      })).some(x => x.includes('es de un chofer de proveedor'))).toBeTrue();
      const sinProveedor = await trasEscribir(b => { delete b['proveedores']['pr1']; });
      expect(sinProveedor.some(x => x.includes('choferes/ch2: su proveedor'))).toBeTrue();
      expect(sinProveedor.some(x => x.includes('vehiculos/mig_vehiculo_ch2_0: su dueño'))).toBeTrue();
      expect((await trasEscribir(b => { delete b['choferes']['ch1']; })).some(x => x.includes('mig_vehiculo_ch1_0: su chofer'))).toBeTrue();
    });
  });
});
