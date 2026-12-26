import { TestBed } from '@angular/core/testing';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { BaseLeida, Control, EstadoControl, Lectura, PUEDEN_ESTAR_VACIAS } from './h8-control.util';
import { baseMigrada, HERRAMIENTAS, lecturasDe, recalcularResumenes } from './h8-verificador.fixtures';
import { VerificadorMigracionService } from './h8-verificador.service';
import { COLECCIONES_H8, CONTROLES, correrControles } from './h8-verificador.util';
import { Base, Doc } from './h9-h2-legajos.fixtures';

type Cambio = (b: Base) => void;

/** Baja por un camino de puntos. */
function en(b: Base, ruta: string): Doc {
  return ruta.split('/').reduce<Doc>((nodo, k) => nodo[k] as Doc, b as unknown as Doc);
}
const poner = (ruta: string, campo: string, valor: unknown): Cambio => b => { en(b, ruta)[campo] = valor; };
const borrar = (coleccion: string, id: string): Cambio => b => { delete b[coleccion][id]; };
const varios = (...cambios: Cambio[]): Cambio => b => cambios.forEach(c => c(b));

async function verificar(cambiar: Cambio = () => {}, lecturas?: (l: Map<string, Lectura>) => void, controles: readonly Control[] = CONTROLES) {
  const b = structuredClone(await baseMigrada());
  cambiar(b);
  const leidas = lecturasDe(b);
  lecturas?.(leidas);
  const r = await correrControles(controles, leidas, new BaseLeida(leidas, HERRAMIENTAS));
  const con = (estado: EstadoControl) => r.controles.filter(c => c.estado === estado).map(c => c.id);
  return { ...r, errores: con('error'), avisos: con('aviso'), de: (id: string) => r.controles.find(c => c.id === id)! };
}

const general = (inicio: string): string => `mig_tarifa_General_${inicio}`;
/** Le cambia la versión del lado cliente a una operación, y a su InformeOp. */
const usarGeneral = (op: string, inicio: string): Cambio => b => {
  for (const ruta of [`operaciones/${op}/tarifaAplicadaCliente`, `informesOp/mig_infop_${op}_cliente/datosOperacion/tarifaAplicada`]) {
    en(b, ruta)['idTarifa'] = general(inicio);
  }
};

const CL2 = 'mig_infliq_cl2';
const INF = 'mig_infop_o1_cliente';

describe('H8 — verificador del modelo nuevo', () => {
  it('la salida de la cadena pasa sin errores ni avisos, y cada control revisó algo', async () => {
    const r = await verificar();
    expect(r.controles.flatMap(c => c.problemas)).toEqual([]);
    expect(r.controles.filter(c => c.revisados === 0).map(c => c.id)).toEqual(['finanzas.ajustes']);
    expect(r.conteos).toContain({ coleccion: 'operaciones', estado: 'abierta', cantidad: 1 });
    expect(r.conteos).toContain({ coleccion: 'informesOp', estado: null, cantidad: 20 });
  });

  it('cada id es único', () => {
    expect(new Set(CONTROLES.map(c => c.id)).size).toBe(CONTROLES.length);
  });

  describe('un dato roto por control', () => {
    /** Control, qué se rompe, qué nombra el problema, su estado, y los otros controles que ese dato también rompe. */
    const casos: [string, string, Cambio, string, EstadoControl?, string[]?][] = [
      ['corridas.terminadas', 'una corrida a medias', poner('_backup_bitacora/H5', 'estado', 'iniciada'), 'H5'],
      ['corridas.terminadas', 'una que no corrió', borrar('_backup_bitacora', 'H9'), 'H9'],
      ['completitud.mapeo', 'un proveedor del mapeo que falta', b => {
        b['proveedores']['p2'] = b['proveedores']['p1'];
        delete b['proveedores']['p1'];
      }, 'proveedores/p1', 'error', ['completitud.altas', 'referencias.operaciones', 'referencias.informesOp', 'referencias.informesLiq', 'referencias.flota', 'referencias.tableros']],
      ['completitud.descartadas', 'una descartada en la base', b => { b['operaciones']['o9'] = { fecha: '2012-01-01' }; }, 'operaciones/o9', 'error', ['operaciones.forma']],
      ['completitud.altas', 'un cliente nuevo', b => { b['clientes']['nuevo'] = structuredClone(b['clientes']['c1']); }, 'nuevo', 'aviso'],
      ['completitud.vendedores', 'un vendedor que falta', b => {
        en(b, '_backup_mapeoIds/vendedores/entradas')['5003'] = 'v3';
      }, 'vendedores/v3'],
      ['referencias.operaciones', 'un vehículo que no existe', poner('operaciones/o1/vehiculo', 'id', 'nada'), 'operaciones/o1'],
      ['referencias.operaciones', 'una categoría que no existe', b => {
        // Con base manual, la protección no depende del precio de esa categoría.
        en(b, 'operaciones/o11/tarifaAplicadaCliente')['categoria'] = 99;
        en(b, 'informesOp/mig_infop_o11_cliente/datosOperacion/tarifaAplicada')['categoria'] = 99;
      }, 'operaciones/o11'],
      ['referencias.operaciones', 'un vendedor que no existe', poner('operaciones/o1/cliente/comisiones/0', 'idVendedor', 'v9'), 'vendedores/v9', 'error', ['comisiones.recalculo']],
      ['referencias.informesOp', 'su chofer no existe', poner(`informesOp/${INF}/datosOperacion`, 'chofer', { id: 'nadie' }), INF],
      ['referencias.informesLiq', 'su entidad no existe', poner(`informesLiq/${CL2}/entidad`, 'id', 'nadie'), CL2],
      ['referencias.flota', 'un vehículo sin dueño', poner('vehiculos/mig_vehiculo_ch1_0/asignadoA', 'idChofer', 'nadie'), 'vehiculos/mig_vehiculo_ch1_0'],
      ['referencias.flota', 'un chofer de un proveedor que no existe', poner('choferes/ch2/contratacion', 'idProveedor', 'p9'), 'choferes/ch2'],
      ['referencias.flota', 'un documento sin categoría', poner('legajos/l1/documentacion/0', 'idCategoria', 'cat9'), 'legajos/l1'],
      ['referencias.tarifas', 'una versión anterior que no existe', b => {
        const id = Object.keys(b['tarifas']).find(k => k.includes('PersCliente') && !b['tarifas'][k]['versionAnteriorId'])!;
        b['tarifas'][id]['versionAnteriorId'] = 'nada';
      }, 'tarifas/nada'],
      ['referencias.ventas', 'una asignación a un vendedor que no existe', poner('clientes/c2/comisionesVenta/0', 'idVendedor', 'v9'), 'clientes/c2'],
      ['referencias.tableros', 'un item de un cliente que no existe', poner('asignaciones/2025-06-10/items/0', 'idCliente', 'nadie'), 'asignaciones/2025-06-10'],
      ['operaciones.forma', 'una en la forma vieja', b => { b['operaciones']['vieja'] = { estado: { abierta: true } }; }, 'operaciones/vieja', 'error', ['completitud.altas']],
      ['operaciones.estado', 'liquidada con un lado sin liquidar', poner('operaciones/o6/estado', 'ciclo', 'liquidada'), 'operaciones/o6'],
      ['operaciones.estado', 'abierta con resumenProcesado', poner('operaciones/o7', 'resumenProcesado', true), 'operaciones/o7'],
      ['operaciones.eventuales', 'sin tarifa de un lado', varios(
        poner('operaciones/o11', 'tarifaAplicadaCliente', null), poner('informesOp/mig_infop_o11_cliente/datosOperacion', 'tarifaAplicada', null),
      ), 'operaciones/o11', 'error', ['reportes.recalculo']],
      ['operaciones.valores', 'el adicional no explica el total', poner('operaciones/o1/valoresNuevos/cliente', 'adExtraValor', 26), 'operaciones/o1', 'error', ['reportes.recalculo']],
      ['operaciones.proteccion', 'la base no es la de su tarifa ni está protegida', poner('operaciones/o11', 'tarifaBaseManualCliente', null), 'operaciones/o11'],
      ['operaciones.tableros', 'su item, anulado', poner('asignaciones/2025-06-10/items/0', 'estado', { estado: 'anulada', motivo: '', timestamp: 1 }), 'operaciones/'],
      ['operaciones.tableros', 'un item activo de una que no existe', b => {
        const items = en(b, 'asignaciones/2025-06-10')['items'] as Doc[];
        items.push({ ...structuredClone(items[0]), idItem: 'otro', idOperacion: 'nada' });
      }, 'asignaciones/2025-06-10'],
      ['operaciones.abiertas', 'valores que no son los de su tarifa', varios(
        poner('operaciones/o7/valoresNuevos/cliente', 'kmAdicional', 10), poner('operaciones/o7/valoresNuevos/cliente', 'aCobrar', 335.5),
      ), 'operaciones/o7'],
      ['operaciones.numeracion', 'un número repetido', b => { b['operaciones']['o7']['numeroOperacion'] = b['operaciones']['o6']['numeroOperacion']; }, 'operaciones/o7'],
      ['operaciones.numeracion', 'un hueco', varios(poner('operaciones/o7', 'numeroOperacion', 15), poner('numeradores/OPER', 'ultimoNumero', 15)), 'Faltan', 'aviso'],
      ['operaciones.registrosEventuales', 'un registro de otra', b => {
        const [id] = Object.keys(b['registrosOpEventuales']);
        b['registrosOpEventuales'][id]['idOperacion'] = 'o1';
      }, 'operaciones/o6'],
      ['informesOp.pares', 'el monto de la contraparte', poner('informesOp/mig_infop_o6_cliente/contraParte', 'monto', 1), 'operaciones/o6'],
      ['informesOp.estado', 'el bloqueo', poner('informesOp/mig_infop_o5_cliente', 'bloqueadoPorContraparte', false), 'operaciones/o5'],
      ['informesOp.estado', 'la tarifa aplicada', poner(`informesOp/${INF}/datosOperacion/tarifaAplicada`, 'seccion', 7), 'operaciones/o1'],
      ['informesOp.totales', 'el total', varios(
        poner('informesOp/mig_infop_o6_cliente/valores', 'total', 1), poner('informesOp/mig_infop_o6_chofer/contraParte', 'monto', 1),
      ), 'mig_infop_o6_cliente'],
      ['informesOp.huerfanos', 'uno de más', b => {
        b['informesOp']['suelto'] = structuredClone(b['informesOp']['mig_infop_o6_cliente']);
      }, 'informesOp/suelto'],
      ['liquidaciones.composicion', 'un InformeOp en otra liquidación', poner('informesOp/mig_infop_o6_cliente', 'idInfLiq', CL2), 'mig_infop_o6_cliente'],
      ['liquidaciones.valores', 'un subtotal', varios(
        poner(`informesLiq/${CL2}/valores`, 'totalKmMonto', 0),
      ), CL2],
      ['liquidaciones.contraparte', 'el total de la contraparte', poner(`informesLiq/${CL2}/valores`, 'totalContraParte', 1), CL2],
      ['liquidaciones.financiero', 'el saldo', poner(`informesLiq/${CL2}/valoresFinancieros`, 'saldo', 1), CL2],
      ['liquidaciones.financiero', 'el estado financiero', poner(`informesLiq/${CL2}`, 'estadoFinanciero', 'cobrado'), CL2],
      ['liquidaciones.revertidas', 'un snapshot de una vigente', b => { b['informesLiqSnapshots'][CL2] = { fecha: '', informesOp: [] }; }, CL2],
      ['liquidaciones.numero', 'emitida sin fecha', poner(`informesLiq/${CL2}`, 'fechaEmision', null), CL2],
      ['liquidaciones.numerosRepetidos', 'dos con el mismo', poner(`informesLiq/${CL2}`, 'numeroInterno', 'LQCL-0001'), 'LQCL-0001', 'aviso'],
      ['numeradores.maximos', 'uno atrasado', poner('numeradores/OPER', 'ultimoNumero', 10), 'numeradores/OPER'],
      ['numeradores.maximos', 'uno que falta', borrar('numeradores', 'LVEN'), 'numeradores/LVEN'],
      ['tarifas.activas', 'dos Generales activas', b => {
        const vieja = Object.keys(b['tarifas']).filter(k => k.includes('General')).sort()[0];
        b['tarifas'][vieja]['activo'] = true;
      }, 'Generales activas'],
      ['tarifas.linajes', 'dos versiones que nacen de la misma', b => {
        const [primera, , tercera] = Object.keys(b['tarifas']).filter(k => k.includes('General')).sort();
        b['tarifas'][tercera]['versionAnteriorId'] = primera;
      }, 'se bifurca'],
      ['tarifas.habilitadas', 'eventual con otra', poner('clientes/c1', 'tarifasHabilitadas', [{ nivel: 'general' }, { nivel: 'eventual' }]), 'clientes/c1'],
      ['tarifas.habilitadas', 'propias en un chofer de proveedor', poner('choferes/ch2', 'tarifasHabilitadas', []), 'choferes/ch2'],
      ['tarifas.vigencia', 'anterior al inicio de su versión', varios(usarGeneral('o3', '2025-06-01'), b => {
        // Con base manual, la protección no depende del precio de esa versión.
        const op = b['operaciones']['o3'];
        op['tarifaBaseManualCliente'] = en(b, 'operaciones/o3/valoresNuevos/cliente')['tarifaBase'];
      }), 'operaciones/o3', 'aviso'],
      ['tarifas.reemplazadas', 'posterior al reemplazo de su versión', usarGeneral('o11', '2025-01-10'), 'operaciones/o11', 'aviso'],
      ['reportes.recalculo', 'un resumen con otra cantidad', b => {
        const [id] = Object.keys(b['resumenesOp']);
        b['resumenesOp'][id]['cantidadOps'] = 99;
      }, 'cantidadOps'],
      ['reportes.recalculo', 'un resumen que falta', b => { delete b['resumenesOp'][Object.keys(b['resumenesOp'])[0]]; }, 'resumenesOp/'],
      ['comisiones.recalculo', 'una comisión que falta', borrar('comisionesVenta', 'o3_v1'), 'o3_v1'],
      ['comisiones.saldos', 'una línea que no existe en ninguna liquidación', poner('comisionesVenta/o2_v1', 'idsLiquidacion', []), 'comisionesVenta/o2_v1'],
      ['comisiones.saldos', 'el importe de una línea', varios(
        poner('liquidacionesVenta/mig_liqventa_r2/lineas/0', 'importe', 5), poner('liquidacionesVenta/mig_liqventa_r2', 'total', 5),
      ), 'comisionesVenta/o2_v1'],
      ['finanzas.ajustes', 'un ajuste sobre una emitida', b => {
        b['movimientosFin'] = { m1: { tipo: 'ajuste', estado: 'vigente', numero: 'AJ-000001', imputaciones: [{ documento: { tipo: 'informeLiq', id: CL2 } }] } };
        b['numeradores']['AJ'] = { ultimoNumero: 1 };
      }, 'movimientosFin/m1'],
    ];

    for (const [id, que, cambiar, nombra, estado = 'error', tambien = []] of casos) {
      it(`${id}: ${que}`, async () => {
        const r = await verificar(cambiar);
        expect(r.de(id).estado).toBe(estado);
        expect(r.de(id).problemas.join('\n')).toContain(nombra);
        expect([...r.errores, ...r.avisos].sort()).toEqual([id, ...tambien].sort());
      });
    }

    it('todos los controles tienen su caso', () => {
      expect(CONTROLES.map(c => c.id).filter(id => !casos.some(c => c[0] === id))).toEqual([]);
    });
  });

  describe('las tarifas fuera de vigencia: cada referencia, en un solo control', () => {
    /** Desde cuándo rige la última General. */
    const ultimaDesde = (fecha: string): Cambio => poner(`tarifas/${general('2025-06-01')}`, 'vigenciaDesde', fecha);
    const revisar = async (cambio: Cambio) => {
      const r = await verificar(cambio);
      const de = (id: string) => r.de(id).problemas;
      return { fuera: [...r.errores, ...r.avisos], errores: r.errores, vigencia: de('tarifas.vigencia'), reemplazadas: de('tarifas.reemplazadas') };
    };

    it('el día en que empieza su versión: ninguno', async () => {
      expect((await revisar(ultimaDesde('2025-06-10'))).fuera).toEqual([]);
    });

    it('el mismo día del reemplazo: sólo reemplazadas', async () => {
      const r = await revisar(varios(ultimaDesde('2025-06-10'), usarGeneral('o11', '2025-03-10')));
      expect(r.fuera).toEqual(['tarifas.reemplazadas']);
      expect(r.reemplazadas).toEqual([
        `(aviso) operaciones/o11: del lado cliente, su tarifa (tarifas/${general('2025-03-10')}) dejó de regir el 2025-06-10, y la operación es del 2025-06-10.`,
      ]);
    });

    it('el último día antes del reemplazo: ninguno', async () => {
      const r = await revisar(varios(ultimaDesde('2025-06-11'), usarGeneral('o11', '2025-03-10')));
      expect(r.reemplazadas).toEqual([]);
      expect(r.vigencia.join()).not.toContain('operaciones/o11');
    });

    it('las anteriores, agrupadas por versión: los totales, y la más alejada', async () => {
      const contar = (b: Base, version: string) => {
        const ops = Object.entries(b['operaciones']).filter(([, op]) => (op['fecha'] as string) < '2025-06-15');
        const usos = ops.map(([, op]) => ['tarifaAplicadaCliente', 'tarifaAplicadaChofer'].filter(l => (op[l] as Doc | null)?.['idTarifa'] === version).length);
        return { referencias: usos.reduce((x, y) => x + y, 0), operaciones: usos.filter(n => n > 0).length };
      };
      let deJunio = { referencias: 0, operaciones: 0 };
      let deMarzo = deJunio;
      const r = await revisar(varios(
        ultimaDesde('2025-06-15'), poner(`tarifas/${general('2025-03-10')}`, 'vigenciaDesde', '2025-03-11'), usarGeneral('o3', '2025-06-01'),
        b => { deJunio = contar(b, general('2025-06-01')); deMarzo = contar(b, general('2025-03-10')); },
      ));
      // Hay operaciones con los dos lados en la misma versión, y o3 está en las dos versiones: en el total cuenta una vez.
      expect(deJunio.referencias).toBeGreaterThan(deJunio.operaciones);
      expect(deMarzo).toEqual({ referencias: 3, operaciones: 2 });
      expect(r.vigencia).toEqual([
        `(aviso) En total, ${deJunio.referencias + 3} referencias en ${deJunio.operaciones + 1} operaciones, de 2 versiones: anteriores al inicio de su versión.`,
        `(aviso) tarifas/${general('2025-06-01')} (General): empieza el 2025-06-15; ${deJunio.referencias} referencias en ${deJunio.operaciones} operaciones, `
          + 'del 2025-03-10 al 2025-06-10. La más alejada es operaciones/o3, del 2025-03-10: 97 días antes.',
        `(aviso) tarifas/${general('2025-03-10')} (General): empieza el 2025-03-11; 3 referencias en 2 operaciones, `
          + 'del 2025-03-10 al 2025-03-10. La más alejada es operaciones/o2, del 2025-03-10: 1 día antes.',
      ]);
      expect(r.reemplazadas).toEqual([]);
    });

    it('una versión que nunca rigió: error, y en un solo control', async () => {
      const r = await revisar(ultimaDesde('2025-03-10'));
      expect(r.fuera).toEqual(['tarifas.vigencia']);
      expect(r.errores).toEqual(['tarifas.vigencia']);
      expect(r.vigencia.every(p => p.includes('va del 2025-03-10 al 2025-03-10'))).toBeTrue();
    });
  });

  describe('lo legítimo de la app no es un error', () => {
    const inf = (b: Base, id: string): Doc => b['informesOp'][id];

    /** La baja de la cerrada o6, como la deja `bajaOperacionCerrada`. */
    const baja: Cambio = b => {
      const op = b['operaciones']['o6'];
      delete b['operaciones']['o6'];
      b['objetosEliminados'] = { operaciones__o6: op };
      b['papeleraEventos'] = { e1: { estado: 'activo' } };
      for (const lado of ['cliente', 'chofer']) inf(b, `mig_infop_o6_${lado}`)['estado'] = 'anulado';
      for (const r of Object.values(b['registrosOpEventuales'])) r['estado'] = 'anulado';
      const items = Object.values(b['asignaciones']).flatMap(t => t['items'] as Doc[]);
      items.find(i => i['idOperacion'] === 'o6')!['estado'] = { estado: 'anulada', motivo: 'x', timestamp: 1 };
      recalcularResumenes(b);
    };
    /** Y su restauración: vuelve abierta, sin InformeOp y con los valores de su tarifa. */
    const restaurar: Cambio = b => {
      const op = b['objetosEliminados']['operaciones__o6'];
      delete b['objetosEliminados']['operaciones__o6'];
      const v = (base: number, adicional: number, total: string): Doc => ({ acompValor: 0, kmAdicional: 0, tarifaBase: base, adExtraValor: adicional, [total]: base + adicional });
      b['operaciones']['o6'] = {
        ...op, informeOpCliente: '', informeOpChofer: '', resumenProcesado: false, listaParaCerrar: null,
        estado: { ciclo: 'abierta', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } },
        valoresNuevos: { cliente: v(5000, 25.5, 'aCobrar'), chofer: v(4000, 0, 'aPagar') },
      };
      const items = Object.values(b['asignaciones']).flatMap(t => t['items'] as Doc[]);
      items.find(i => i['idOperacion'] === 'o6')!['estado'] = { estado: 'activa' };
    };

    it('una cerrada dada de baja: sólo avisos, porque está en la papelera', async () => {
      const r = await verificar(baja);
      expect(r.errores).toEqual([]);
      expect(r.avisos).toEqual(['completitud.mapeo', 'referencias.informesOp']);
      expect(r.de('completitud.mapeo').problemas).toEqual(['(aviso) Mapeo, operacion 1700000000006: su documento (operaciones/o6) está en la papelera.']);
    });

    it('la misma, restaurada, con sus InformeOp anulados', async () => {
      const r = await verificar(varios(baja, restaurar));
      expect(r.controles.flatMap(c => c.problemas)).toEqual([]);
    });

    it('un resumen que quedó en cero por una baja', async () => {
      const r = await verificar(b => {
        const [id] = Object.keys(b['resumenesOp']);
        b['resumenesOp']['general_202401'] = Object.fromEntries(Object.entries(b['resumenesOp'][id]).map(([k, v]) => [k, typeof v === 'number' ? 0 : v]));
        b['resumenesOp']['general_202401']['cliente'] = {};
        b['resumenesOp']['general_202401']['chofer'] = {};
      });
      expect(r.controles.flatMap(c => c.problemas)).toEqual([]);
    });

    it('una liquidación revertida por la app, que conserva los ids de sus InformeOp', async () => {
      const r = await verificar(b => {
        const liq = b['informesLiq']['mig_infliq_cl1'];
        const fecha = '2026-12-26T12:00:00.000Z';
        b['informesLiqSnapshots']['mig_infliq_cl1'] = { fecha, informesOp: (liq['informesOp'] as string[]).map(id => ({ ...inf(b, id), idInfOp: id })) };
        Object.assign(liq, { estado: 'revertido', reversion: { motivo: 'x', usuario: 'u', fecha } });
        for (const id of liq['informesOp'] as string[]) {
          Object.assign(inf(b, id), { estado: 'activo', idInfLiq: null });
          const estado = b['operaciones'][inf(b, id)['idOperacion'] as string]['estado'] as Record<string, unknown>;
          estado['ciclo'] = 'cerrada';
          (estado['liquidacion'] as Doc)['cliente'] = false;
        }
      });
      expect(r.controles.flatMap(c => c.problemas)).toEqual([]);
    });

    it('una facturada: su total financiero es el de la factura', async () => {
      const facturar = (total: number): Cambio => b => {
        const liq = b['informesLiq'][CL2];
        const base = (liq['valores'] as Record<string, number>)['total'];
        Object.assign(liq, {
          estado: 'facturado', factura: { fiscal: { base, impuestos: [{ tipo: 'iva', alicuota: null, importe: 100 }] } },
          valoresFinancieros: { total: base + total, totalCobrado: 0, totalAjustado: 0, saldo: base + total },
        });
      };
      expect((await verificar(facturar(100))).errores).toEqual([]);
      expect((await verificar(facturar(0))).errores).toEqual(['liquidaciones.financiero']);
    });

    it('una liquidación de comisiones anulada conserva sus líneas y devuelve los saldos', async () => {
      const anular: Cambio = b => {
        b['liquidacionesVenta']['mig_liqventa_r2']['estado'] = 'anulada';
        const c = b['comisionesVenta']['o2_v1'];
        Object.assign(c, { montoLiquidado: 0, saldo: c['monto'], idsLiquidacion: [] });
      };
      expect((await verificar(anular)).controles.flatMap(c => c.problemas)).toEqual([]);
    });

    it('un vendedor asignado hoy a un cliente que no tenía: el Recálculo lo completaría, y es sólo un aviso', async () => {
      const r = await verificar(poner('clientes/c1', 'comisionesVenta', [{ idVendedor: 'v1', porcentaje: 1 }]));
      expect([r.errores, r.avisos]).toEqual([[], ['comisiones.recalculo']]);
      expect(r.de('comisiones.recalculo').problemas.join()).toContain('operaciones/o5');
    });

    it('una comisión liquidada dos veces, la segunda por un ajuste', async () => {
      const r = await verificar(b => {
        const primera = b['liquidacionesVenta']['mig_liqventa_r2'];
        const c = b['comisionesVenta']['o2_v1'];
        const linea = (primera['lineas'] as Doc[])[0];
        linea['importe'] = (linea['importe'] as number) - 10;
        primera['total'] = linea['importe'];
        b['liquidacionesVenta']['nueva'] = { ...primera, numero: 'LVEN-0003', estado: 'emitida', lineas: [{ ...linea, importe: 10, ajuste: true }], total: 10 };
        b['numeradores']['LVEN'] = { ultimoNumero: 3 };
        c['idsLiquidacion'] = ['nueva', 'mig_liqventa_r2'];
      });
      expect(r.controles.flatMap(c => c.problemas)).toEqual([]);
    });

    it('un vehículo quitado al editar la ficha: aviso si su baja está en el registro, error si no', async () => {
      const quitar = borrar('vehiculos', 'mig_vehiculo_ch1_0');
      const conRegistro = await verificar(varios(quitar, b => {
        b['registroLog'] = { l1: { action: 'BAJA', status: 'SUCCESS', coleccion: 'vehiculos', idObjet: 'mig_vehiculo_ch1_0' } };
      }));
      expect(conRegistro.errores).toEqual([]);
      expect(conRegistro.avisos).toEqual(['referencias.operaciones', 'referencias.informesOp', 'referencias.tableros']);
      expect((await verificar(quitar)).errores).toEqual(['referencias.operaciones', 'referencias.informesOp', 'referencias.tableros']);
    });

    it('la protección: base manual en una eventual y chofer que cambió de contratación, avisos; por km, nada', async () => {
      const manual = await verificar(poner('operaciones/o6', 'tarifaBaseManualCliente', 5000));
      expect([manual.errores, manual.avisos]).toEqual([[], ['operaciones.proteccion']]);

      const contratacion = await verificar(b => {
        for (const id of Object.keys(b['tarifas'])) {
          for (const s of b['tarifas'][id]['secciones'] as Doc[]) for (const c of s['categorias'] as Doc[]) c['aPagarProveedor'] = 1;
        }
        Object.assign(b['choferes']['ch1'], { contratacion: { tipo: 'proveedor', idProveedor: 'p1' }, tarifasHabilitadas: null });
      });
      expect(contratacion.de('operaciones.proteccion').problemas.some(p => p.includes('operaciones/o1: su chofer cambió de contratación'))).toBeTrue();

      const porKm = await verificar(b => {
        const { idTarifa } = b['operaciones']['o5']['tarifaAplicadaCliente'] as { idTarifa: string };
        b['tarifas'][idTarifa]['modoTarifacion'] = 'km';
        for (const s of b['tarifas'][idTarifa]['secciones'] as Doc[]) for (const c of s['categorias'] as Doc[]) c['aCobrar'] = 1;
      });
      expect(porKm.errores).toEqual([]);
    });

    it('el número de una dada de baja no es un hueco; un borrador de tablero no nombra operación', async () => {
      const r = await verificar(varios(baja, b => {
        const items = b['asignaciones']['2025-06-10']['items'] as Doc[];
        const sujeto = { tipo: 'proveedor', idProveedor: 'p1', idChofer: null, idVehiculo: null };
        items.push({ ...structuredClone(items[0]), idItem: 'uuid', idOperacion: null, sujeto });
      }));
      expect([r.de('operaciones.numeracion').problemas, r.de('operaciones.tableros').problemas, r.de('referencias.tableros').problemas]).toEqual([[], [], []]);
    });

    it('una abierta sin km todavía no se valida', async () => {
      expect((await verificar(poner('operaciones/o7', 'km', null))).errores).toEqual([]);
    });
  });

  describe('un control nunca da verde por no haber mirado', () => {
    const usan = (coleccion: string) => CONTROLES.filter(c => c.colecciones.includes(coleccion)).map(c => c.id);

    it('una colección vacía: error en los que la usan, y sólo en ellos', async () => {
      const r = await verificar(b => { b['legajos'] = {}; });
      expect(r.errores).toEqual(usan('legajos'));
      expect(r.de('referencias.flota').problemas).toEqual(['No se revisó: legajos está vacía.']);
    });

    it('las que pueden estar vacías lo están en la base de prueba, y no dan error', async () => {
      const leidas = lecturasDe(await baseMigrada());
      expect(COLECCIONES_H8.filter(c => (leidas.get(c) as readonly unknown[]).length === 0)).toEqual(Object.keys(PUEDEN_ESTAR_VACIAS).sort());
    });

    it('una lectura que falla: los que la usan, y los demás corren igual', async () => {
      const r = await verificar(undefined, l => l.set('comisionesVenta', { error: 'sin permiso' }));
      expect(r.errores).toEqual(usan('comisionesVenta'));
      expect(r.de('comisiones.saldos').problemas).toEqual(['No se revisó: no se pudo leer comisionesVenta (sin permiso).']);
      expect(r.controles.length).toBe(CONTROLES.length);
      expect(r.conteos).toContain({ coleccion: 'comisionesVenta', estado: null, cantidad: null });
    });

    const prueba = (id: string, extra: Partial<Control>): Control =>
      ({ id, grupo: 'g', titulo: 't', verificaciones: [], colecciones: ['operaciones'], revisar: () => {}, ...extra });

    it('uno que lanza y uno que no encontró nada; el siguiente corre', async () => {
      const r = await verificar(undefined, undefined, [
        prueba('lanza', { revisar: () => { throw new Error('algo'); } }),
        prueba('nada', {}),
        prueba('nada con motivo', { sinElementos: 'puede' }),
        prueba('bien', { revisar: (_, rev) => { rev.revisados++; } }),
      ]);
      expect(r.controles.map(c => [c.estado, c.problemas])).toEqual([
        ['error', ['El control falló y no terminó de revisar: algo']],
        ['error', ['No se revisó: no encontró ningún elemento.']],
        ['ok', []], ['ok', []],
      ]);
    });

    it('un documento con otra forma es un problema suyo, y los demás se revisan', async () => {
      const r = await verificar(b => { b['informesOp']['raro'] = { estado: 'activo' }; });
      expect(r.de('referencias.informesOp').revisados).toBe(21);
      expect(r.de('referencias.informesOp').problemas.every(p => p.startsWith('informesOp/raro: '))).toBeTrue();
    });

    it('todos los problemas, sin recortar', async () => {
      const r = await verificar(b => { for (let i = 0; i < 80; i++) b['operaciones'][`v${i}`] = {}; });
      expect(r.de('operaciones.forma').problemas.length).toBe(80);
    });
  });

  describe('el servicio', () => {
    async function crear(proyecto: string, rol: string) {
      const b = await baseMigrada();
      const leidas: string[] = [];
      // Cualquier otro método de DbFirestoreService, de lectura o de escritura, lanza.
      const db = new Proxy({}, {
        get: (_, metodo) => {
          if (metodo === 'ngOnDestroy') return undefined;
          return async (coleccion: string) => {
            if (metodo !== 'obtenerTodosConId') throw new Error(`DbFirestoreService.${String(metodo)} no se puede llamar`);
            leidas.push(coleccion);
            return Object.entries(b[coleccion] ?? {}).map(([id, data]) => ({ id, data }));
          };
        },
      });
      TestBed.configureTestingModule({
        providers: [{ provide: DbFirestoreService, useValue: db }, { provide: UsuarioSesionService, useValue: { getRol: () => rol } }],
      });
      const servicio = TestBed.inject(VerificadorMigracionService);
      spyOnProperty(servicio, 'proyecto').and.returnValue(proyecto);
      return { servicio, leidas, antes: structuredClone(b), b };
    }

    it('lee cada colección una vez, no escribe y no toca lo leído', async () => {
      const { servicio, leidas, antes, b } = await crear('vantruck-logistics', 'dev');
      const mensajes: string[] = [];
      localStorage.removeItem('ultimaActividad');
      const informe = await servicio.verificar(HERRAMIENTAS, m => mensajes.push(m));
      expect([informe.conError, informe.conAviso, informe.controles.length]).toEqual([0, 0, CONTROLES.length]);
      expect(leidas).toEqual([...COLECCIONES_H8]);
      expect(mensajes.length).toBe(COLECCIONES_H8.length + CONTROLES.length);
      expect(localStorage.getItem('ultimaActividad')).not.toBeNull();
      expect(b).toEqual(antes);
    });

    it('sin las herramientas de la pantalla, las corridas dan error', async () => {
      const { servicio } = await crear('vantruck-logistics', 'dev');
      expect((await servicio.verificar([])).controles[0].estado).toBe('error');
    });

    for (const [proyecto, rol] of [['pf-logistics', 'dev'], ['otro', 'dev'], ['vantruck-logistics', 'admin']]) {
      it(`${proyecto} con rol ${rol}: rechaza sin leer nada`, async () => {
        const { servicio, leidas } = await crear(proyecto, rol);
        await expectAsync(servicio.verificar(HERRAMIENTAS)).toBeRejectedWithError(/Bloqueado/);
        expect(leidas).toEqual([]);
      });
    }

    it('en demo se puede correr', async () => {
      const { servicio } = await crear('demoapplog', 'dev');
      expect((await servicio.verificar(HERRAMIENTAS)).proyecto).toBe('demoapplog');
    });
  });
});
