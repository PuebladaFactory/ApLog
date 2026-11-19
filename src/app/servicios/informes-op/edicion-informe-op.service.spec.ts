import { TestBed } from '@angular/core/testing';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion, Valores } from 'src/app/interfaces/operacion';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { EntradaEdicionInformeOp, ResultadoEdicionInformeOp } from 'src/app/interfaces/edicion-informe-op';
import { EdicionInformeOpService } from './edicion-informe-op.service';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { REF, op } from 'src/app/shared/utils/cierre-op.fixtures';

/**
 * EdicionInformeOpService.calcular (frente vigencia de tarifas, bloque 2 (e)).
 *
 * Los esperados NO salen de correr el servicio: están derivados a mano de
 * InformeOpEditorComponent.confirmar tal como estaba antes de la extracción
 * (el commit anterior a este bloque), paso por paso, y del motor
 * (ValoresTarifaService.armarValoresNuevos / calcularLado / calcularKmAdicional,
 * ValoresOpCliente/ChoferService). Cada número dice de dónde sale.
 *
 * El motor corre DE VERDAD: ValoresTarifaService real sobre un TarifarioService
 * simulado que sólo devuelve la versión sembrada por id (getTarifaPorId), y un
 * ChoferService simulado con el chofer directo. No se mockea el cálculo.
 */

/** General sembrada, con números enteros para que las cuentas a mano sean exactas. */
const TARIFA = {
  idTarifa: 't1', nivel: 'general', nombre: 'General', modoTarifacion: 'categoria',
  kmDistancia: { primerSector: 50, sectoresSiguientes: 10 },
  acompanianteACobrar: 100, acompanianteAPagar: 80,
  secciones: [{
    orden: 1, nombre: 'Única',
    categorias: [{
      orden: 1, nombre: 'Chico', aCobrar: 1000, aPagar: 800,
      adicionalKmACobrar: { primerSector: 50, sectoresSiguientes: 20 },
      adicionalKmAPagar: { primerSector: 40, sectoresSiguientes: 15 },
    }],
  }],
};

/** valoresNuevos GUARDADO en la operación vieja. A propósito no coincide con
 *  lo que daría el motor: así el lado conservado se distingue del recalculado. */
const GUARDADO: Valores = {
  cliente: { acompValor: 0, kmAdicional: 50, tarifaBase: 1000, aCobrar: 1050, adExtraValor: 0 },
  chofer: { acompValor: 0, kmAdicional: 40, tarifaBase: 800, aPagar: 1240, adExtraValor: 0 },
};

/** La operación cerrada antes de editar (km 60, sin acompañante). */
function operacionVieja(): ConId<Operacion> {
  return {
    ...op({
      km: 60,
      observaciones: 'obs vieja',
      hojaRuta: 'HR-1',
      valoresNuevos: structuredClone(GUARDADO),
      multiplicadorCliente: 1,
      multiplicadorChofer: 1.5,
      informeOpCliente: 'infCl',
      informeOpChofer: 'infCh',
      estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } },
    }),
    id: 'op1',
  } as ConId<Operacion>;
}

/** Lo que arma InformeOpEditorComponent.armarOperacionEditada con el form:
 *  km 75, 2 acompañantes, adicional extra 30 / 20, observaciones nuevas. */
function operacionEditada(cambios: Partial<Operacion> = {}): ConId<Operacion> {
  return {
    ...structuredClone(operacionVieja()),
    km: 75,
    acompaniante: true,
    acompanianteCant: 2,
    observaciones: 'obs nueva',
    hojaRuta: 'HR-2',
    adExtra: { concepto: 'Peaje', valorCliente: 30, valorChofer: 20 },
    ...cambios,
  };
}

function informe(tipo: 'cliente' | 'chofer', estado: InformeOpNuevo['estado'], montoContraparte: number): ConId<InformeOpNuevo> {
  const id = tipo === 'cliente' ? 'infCl' : 'infCh';
  return {
    id, idInfOp: id, idOperacion: 'op1', tipo,
    entidad: { id: tipo === 'cliente' ? 'cl1' : 'ch1' } as any,
    fecha: '2026-11-10',
    valores: { tarifaBase: 1, acompaniante: 0, kmMonto: 0, total: 1 },
    datosOperacion: {
      km: 60, vehiculo: { id: 'v1' } as any, chofer: { id: 'ch1' } as any,
      tarifaAplicada: REF, datosEventual: null, observaciones: 'obs vieja', hojaRuta: 'HR-1',
    },
    estado,
    bloqueadoPorContraparte: false,
    contraParte: { idInfOp: tipo === 'cliente' ? 'infCh' : 'infCl', monto: montoContraparte, entidad: {} as any },
    idInfLiq: estado === 'activo' ? null : 'liq1',
    observacionInforme: 'nota vieja',
  } as ConId<InformeOpNuevo>;
}

// ── Cuentas a mano (motor sobre operacionEditada: km 75, 2 acompañantes,
//    adExtra 30/20, multiplicadores 1 y 1,5) ──
// calcularKmAdicional(km 75, P 50, S 10): 75 > 50 → primerSector + (ceil((75-50)/10) - 1) × sectoresSiguientes
//   = primerSector + (ceil(2,5) - 1) × siguientes = primerSector + 2 × siguientes
//   cliente: 50 + 2 × 20 = 90 ;  chofer: 40 + 2 × 15 = 70
// acompValor = acompañante × cantidad: cliente 100 × 2 = 200 ; chofer 80 × 2 = 160
// aCobrar = tarifaBase × multCliente + km + acomp + adExtra = 1000 × 1 + 90 + 200 + 30 = 1320
// aPagar  = tarifaBase × multChofer  + km + acomp + adExtra = 800 × 1,5 + 70 + 160 + 20 = 1450
const RECALC_CLIENTE = { acompValor: 200, kmAdicional: 90, tarifaBase: 1000, aCobrar: 1320, adExtraValor: 30 };
const RECALC_CHOFER = { acompValor: 160, kmAdicional: 70, tarifaBase: 800, aPagar: 1450, adExtraValor: 20 };
// Valores del InformeOp (ValoresOpCliente/ChoferService): tarifaBase × multiplicador,
// total = tarifaBase + acompañante + km + adExtra; tarifaBaseManual lo agrega confirmar.
const INF_CLIENTE = { tarifaBase: 1000, acompaniante: 200, kmMonto: 90, adExtra: 30, total: 1320, tarifaBaseManual: null };
const INF_CHOFER = { tarifaBase: 1200, acompaniante: 160, kmMonto: 70, adExtra: 20, total: 1450, tarifaBaseManual: null };

describe('EdicionInformeOpService.calcular (bloque 2 (e) — mismo resultado que el confirmar del editor)', () => {
  let servicio: EdicionInformeOpService;

  beforeEach(() => {
    const tarifario = {
      getTarifaPorId: (id: string) => (id === 't1' ? TARIFA : undefined),
      getTarifaEspecialPorId: () => undefined,
      getTarifaGeneralVigente: () => TARIFA,
    } as unknown as TarifarioService;
    const choferes = { getChoferPorId: () => ({ contratacion: { tipo: 'directo' } }) } as unknown as ChoferService;
    TestBed.configureTestingModule({
      providers: [{ provide: ValoresTarifaService, useValue: new ValoresTarifaService(tarifario, choferes) }],
    });
    servicio = TestBed.inject(EdicionInformeOpService);
  });

  /** La entrada tal como la arma hoy InformeOpEditorComponent.confirmar. */
  function entrada(
    lado: 'cliente' | 'chofer',
    estadoContraparte: InformeOpNuevo['estado'] | null,
    cambios: Partial<Operacion> = {},
  ): EntradaEdicionInformeOp {
    const otro = lado === 'cliente' ? 'chofer' : 'cliente';
    const contraparte = estadoContraparte ? informe(otro, estadoContraparte, 777) : null;
    return {
      operacionVieja: operacionVieja(),
      operacionEditada: operacionEditada(cambios),
      ladoEditado: lado,
      informeEditado: { ...informe(lado, 'activo', 999), observacionInforme: 'nota nueva' },
      contraparte,
      ladosConservados: servicio.ladosConservadosPorContraparte(contraparte, lado),
    };
  }

  function ok(r: ResultadoEdicionInformeOp | { error: string }): ResultadoEdicionInformeOp {
    if ('error' in r) throw new Error('calcular devolvió error: ' + r.error);
    return r;
  }

  /** datosOperacion que arma confirmar: los del InformeOp previo con km,
   *  observaciones y hojaRuta de la op recalculada (tarifaAplicada: REF, la misma). */
  const DATOS_NUEVOS = jasmine.objectContaining({ km: 75, observaciones: 'obs nueva', hojaRuta: 'HR-2', tarifaAplicada: REF });

  describe('lado cliente', () => {
    it('contraparte activo: recalcula los dos lados y sincroniza la contraparte completa', () => {
      const r = ok(servicio.calcular(entrada('cliente', 'activo')));
      // confirmar: sin reposición (estado === 'activo') → valoresNuevos = los dos recalculados.
      expect(r.operacion.valoresNuevos).toEqual({ cliente: RECALC_CLIENTE, chofer: RECALC_CHOFER });
      // informeEditado: valores propios (cliente), datosOperacion actualizado,
      // observacionInforme del form, contraParte.monto = total de la contraparte (1450).
      expect(r.informeEditado.valores).toEqual(INF_CLIENTE);
      expect(r.informeEditado.datosOperacion).toEqual(DATOS_NUEVOS);
      expect(r.informeEditado.observacionInforme).toBe('nota nueva');
      expect(r.informeEditado.contraParte.monto).toBe(1450);
      // contraparte 'completo': valores del chofer y contraParte.monto = total propio (1320).
      expect(r.contraparte!.sync).toBe('completo');
      expect(r.contraparte!.idInfOp).toBe('infCh');
      const contra = r.contraparte!.informe as ConId<InformeOpNuevo>;
      expect(contra.valores).toEqual(INF_CHOFER);
      expect(contra.datosOperacion).toEqual(DATOS_NUEVOS);
      expect(contra.contraParte.monto).toBe(1320);
      expect(contra.estado).toBe('activo');
      // bloque 2 (d): la contraparte activa no está en ningún InformeLiq; su
      // monto previo es el que traía (777).
      expect(r.contraparte!.idInfLiq).toBeNull();
      expect(r.contraparte!.montoPrevio).toBe(777);
    });

    for (const estado of ['proforma', 'liquidado'] as const) {
      it(`contraparte ${estado}: el lado chofer vuelve a lo guardado y la contraparte sólo recibe el monto`, () => {
        const r = ok(servicio.calcular(entrada('cliente', estado)));
        // confirmar: estado !== 'activo' → valoresNuevos.chofer = { ...operacion.valoresNuevos.chofer }.
        expect(r.operacion.valoresNuevos).toEqual({ cliente: RECALC_CLIENTE, chofer: GUARDADO.chofer });
        expect(r.informeEditado.valores).toEqual(INF_CLIENTE);
        // contraParte.monto del editado queda como estaba (999): la contraparte no cambió su total.
        expect(r.informeEditado.contraParte.monto).toBe(999);
        // 'soloMonto' con el total propio (1320).
        expect(r.contraparte).toEqual({ idInfOp: 'infCh', sync: 'soloMonto', informe: { contraParte: { monto: 1320 } }, idInfLiq: 'liq1', montoPrevio: 777 });
      });
    }

    it('contraparte anulado: también repone el lado chofer y no devuelve contraparte', () => {
      const r = ok(servicio.calcular(entrada('cliente', 'anulado')));
      // confirmar: 'anulado' !== 'activo' → hay reposición; después ninguna rama → contraparte null.
      expect(r.operacion.valoresNuevos).toEqual({ cliente: RECALC_CLIENTE, chofer: GUARDADO.chofer });
      expect(r.informeEditado.contraParte.monto).toBe(999);
      expect(r.contraparte).toBeNull();
    });

    it('con tarifaBaseManual: la base manual reemplaza a la de la tarifa y viaja en el InformeOp', () => {
      const r = ok(servicio.calcular(entrada('cliente', 'activo', { tarifaBaseManualCliente: 1100 })));
      // armarValoresNuevos: tarifaBaseCliente = 1100; aCobrar = 1100 × 1 + 90 + 200 + 30 = 1420.
      expect(r.operacion.valoresNuevos!.cliente).toEqual({ ...RECALC_CLIENTE, tarifaBase: 1100, aCobrar: 1420 });
      expect(r.operacion.valoresNuevos!.chofer).toEqual(RECALC_CHOFER);
      // confirmar: tarifaBaseManual = operacionRecalculada.tarifaBaseManualCliente.
      expect(r.informeEditado.valores).toEqual({ ...INF_CLIENTE, tarifaBase: 1100, total: 1420, tarifaBaseManual: 1100 });
      expect(r.informeEditado.contraParte.monto).toBe(1450);
      expect((r.contraparte!.informe as ConId<InformeOpNuevo>).contraParte.monto).toBe(1420);
    });
  });

  describe('lado chofer', () => {
    it('contraparte activo: recalcula los dos lados y sincroniza la contraparte completa', () => {
      const r = ok(servicio.calcular(entrada('chofer', 'activo')));
      expect(r.operacion.valoresNuevos).toEqual({ cliente: RECALC_CLIENTE, chofer: RECALC_CHOFER });
      expect(r.informeEditado.valores).toEqual(INF_CHOFER);
      expect(r.informeEditado.datosOperacion).toEqual(DATOS_NUEVOS);
      expect(r.informeEditado.contraParte.monto).toBe(1320);
      expect(r.contraparte!.sync).toBe('completo');
      expect(r.contraparte!.idInfOp).toBe('infCl');
      const contra = r.contraparte!.informe as ConId<InformeOpNuevo>;
      expect(contra.valores).toEqual(INF_CLIENTE);
      expect(contra.contraParte.monto).toBe(1450);
    });

    for (const estado of ['proforma', 'liquidado'] as const) {
      it(`contraparte ${estado}: el lado cliente vuelve a lo guardado y la contraparte sólo recibe el monto`, () => {
        const r = ok(servicio.calcular(entrada('chofer', estado)));
        // confirmar: valoresNuevos.cliente = { ...operacion.valoresNuevos.cliente }.
        expect(r.operacion.valoresNuevos).toEqual({ cliente: GUARDADO.cliente, chofer: RECALC_CHOFER });
        expect(r.informeEditado.valores).toEqual(INF_CHOFER);
        expect(r.informeEditado.contraParte.monto).toBe(999);
        expect(r.contraparte).toEqual({ idInfOp: 'infCl', sync: 'soloMonto', informe: { contraParte: { monto: 1450 } }, idInfLiq: 'liq1', montoPrevio: 777 });
      });
    }

    it('contraparte anulado: repone el lado cliente y no devuelve contraparte', () => {
      const r = ok(servicio.calcular(entrada('chofer', 'anulado')));
      expect(r.operacion.valoresNuevos).toEqual({ cliente: GUARDADO.cliente, chofer: RECALC_CHOFER });
      expect(r.contraparte).toBeNull();
    });

    it('con tarifaBaseManual y contraparte en proforma', () => {
      const r = ok(servicio.calcular(entrada('chofer', 'proforma', { tarifaBaseManualChofer: 900 })));
      // armarValoresNuevos: tarifaBaseChofer = 900; aPagar = 900 × 1,5 + 70 + 160 + 20 = 1600.
      expect(r.operacion.valoresNuevos).toEqual({
        cliente: GUARDADO.cliente,
        chofer: { ...RECALC_CHOFER, tarifaBase: 900, aPagar: 1600 },
      });
      // ValoresOpChoferService: tarifaBase 900 × 1,5 = 1350; total 1350 + 160 + 70 + 20 = 1600.
      expect(r.informeEditado.valores).toEqual({ ...INF_CHOFER, tarifaBase: 1350, total: 1600, tarifaBaseManual: 900 });
      expect(r.contraparte).toEqual({ idInfOp: 'infCl', sync: 'soloMonto', informe: { contraParte: { monto: 1600 } }, idInfLiq: 'liq1', montoPrevio: 777 });
    });
  });

  describe('bordes de confirmar', () => {
    it('sin contraparte (no se encontró): recalcula los dos lados y no devuelve contraparte', () => {
      const r = ok(servicio.calcular(entrada('cliente', null)));
      // confirmar: `if (this.contraparte && ...)` → ni reposición ni sincronización.
      expect(r.operacion.valoresNuevos).toEqual({ cliente: RECALC_CLIENTE, chofer: RECALC_CHOFER });
      expect(r.informeEditado.contraParte.monto).toBe(999);
      expect(r.contraparte).toBeNull();
    });

    it('operación vieja sin valoresNuevos: no hay qué reponer aunque la contraparte esté congelada', () => {
      const e = entrada('cliente', 'proforma');
      e.operacionVieja.valoresNuevos = null;
      const r = ok(servicio.calcular(e));
      // confirmar: la reposición exige `this.operacion.valoresNuevos`.
      expect(r.operacion.valoresNuevos).toEqual({ cliente: RECALC_CLIENTE, chofer: RECALC_CHOFER });
    });

    it('tarifa que no está en memoria: el mismo error que mostraba el Swal', () => {
      const ref = { ...REF, idTarifa: 'no-existe' };
      const r = servicio.calcular(entrada('cliente', 'activo', { tarifaAplicadaCliente: ref, tarifaAplicadaChofer: ref }));
      // calcularCierre: calcularLado → null → valoresNuevos null, sin errores →
      // confirmar: erroresCalculo.join(' — ') || 'La operación no tiene tarifa resuelta.'
      expect(r).toEqual({ error: 'La operación no tiene tarifa resuelta.' });
    });

    it('no muta la operación vieja ni la editada; operacionVieja vuelve tal cual', () => {
      const e = entrada('cliente', 'proforma');
      const vieja = structuredClone(e.operacionVieja);
      const editada = structuredClone(e.operacionEditada);
      const r = ok(servicio.calcular(e));
      expect(e.operacionVieja).toEqual(vieja);
      expect(e.operacionEditada).toEqual(editada);
      expect(r.operacionVieja).toBe(e.operacionVieja);
      expect(r.operacion.valoresNuevos!.chofer).not.toBe(e.operacionVieja.valoresNuevos!.chofer);
    });
  });

  describe('ladosConservadosPorContraparte (la condición de reposición de confirmar)', () => {
    it('la contraparte no activa se conserva; activa o ausente, ninguna', () => {
      expect(servicio.ladosConservadosPorContraparte(informe('chofer', 'activo', 0), 'cliente')).toEqual([]);
      expect(servicio.ladosConservadosPorContraparte(informe('chofer', 'proforma', 0), 'cliente')).toEqual(['chofer']);
      expect(servicio.ladosConservadosPorContraparte(informe('chofer', 'liquidado', 0), 'cliente')).toEqual(['chofer']);
      expect(servicio.ladosConservadosPorContraparte(informe('chofer', 'anulado', 0), 'cliente')).toEqual(['chofer']);
      expect(servicio.ladosConservadosPorContraparte(informe('cliente', 'proforma', 0), 'chofer')).toEqual(['cliente']);
      expect(servicio.ladosConservadosPorContraparte(null, 'cliente')).toEqual([]);
    });
  });
});
