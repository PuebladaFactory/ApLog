import { Operacion, Valores, armarAdExtra } from 'src/app/interfaces/operacion';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import {
  CAMPOS_AJENOS_AL_CIERRE, MENSAJE_SIN_VALORES, camposNumericosInvalidos, camposQueDifieren,
  mensajeOperacionCambio, motivoRechazoRecalculo, valoresNoFinitos,
} from './cierre-op.util';

const REF = {
  idTarifa: 't1', nivel: 'general' as const, nombreTarifa: 'General',
  seccion: 1, nombreSeccion: 'Única', categoria: 1, nombreCategoria: 'Chico',
};

/** Operación abierta de prueba, no eventual, con tarifa General. */
function op(cambios: Partial<Operacion> = {}): Operacion {
  return {
    idOperacion: 'op1',
    numeroOperacion: 101,
    fecha: '2026-11-10',
    km: 0,
    documentacion: [],
    hojaRuta: '',
    observaciones: '',
    cliente: { id: 'cl1', razonSocial: 'Cliente', cuit: 1, comisiones: [] },
    chofer: { id: 'ch1', nombre: 'Juan', apellido: 'Pérez', cuit: 2 },
    vehiculo: { id: 'v1', dominio: 'AB123CD', categoria: { catOrden: 1, nombre: 'Chico' } },
    proveedor: null,
    acompaniante: false,
    acompanianteCant: 0,
    informeOpCliente: '',
    informeOpChofer: '',
    datosTarifaEventual: null,
    tarifaAplicadaCliente: REF,
    tarifaAplicadaChofer: REF,
    valoresNuevos: null,
    multiplicadorCliente: 1,
    multiplicadorChofer: 1,
    adExtra: null,
    estado: {
      ciclo: 'abierta',
      liquidacion: { cliente: false, chofer: false },
      proforma: { cliente: false, chofer: false },
    },
    ...cambios,
  };
}

/** Motor real (ValoresTarifaService) con el tarifario y los choferes en
 *  memoria simulados: una General con adicional por km y acompañante. */
function motor(): ValoresTarifaService {
  const tarifa = {
    idTarifa: 't1', nivel: 'general', nombre: 'General', modoTarifacion: 'distancia',
    kmDistancia: { primerSector: 50, sectoresSiguientes: 10 },
    acompanianteACobrar: 100, acompanianteAPagar: 80,
    secciones: [{
      orden: 1, nombre: 'Única',
      categorias: [{
        orden: 1, nombre: 'Chico', aCobrar: 1000.1, aPagar: 800.3,
        adicionalKmACobrar: { primerSector: 50, sectoresSiguientes: 20.7 },
        adicionalKmAPagar: { primerSector: 40, sectoresSiguientes: 15.3 },
      }],
    }],
  };
  const tarifario = {
    getTarifaPorId: (id: string) => (id === 't1' ? tarifa : undefined),
    getTarifaEspecialPorId: () => undefined,
    getTarifaGeneralVigente: () => tarifa,
  } as unknown as TarifarioService;
  const choferes = {
    getChoferPorId: () => ({ contratacion: { tipo: 'directo' } }),
  } as unknown as ChoferService;
  return new ValoresTarifaService(tarifario, choferes);
}

/** Lo que hace validarCierre en 1.1: recalcular sobre un clon y comparar. */
function rechazoRecalculo(recibida: Operacion, valores = motor()): string | null {
  return motivoRechazoRecalculo(recibida, valores.calcularCierre(structuredClone(recibida)));
}

describe('cierre-op.util', () => {

  describe('camposNumericosInvalidos (1.2)', () => {

    it('0 es válido en km y en los dos multiplicadores', () => {
      expect(camposNumericosInvalidos(op({ km: 0, multiplicadorCliente: 0, multiplicadorChofer: 0 }))).toEqual([]);
    });

    it('números finitos comunes son válidos', () => {
      expect(camposNumericosInvalidos(op({ km: 123.5, multiplicadorCliente: 1.5, multiplicadorChofer: 2 }))).toEqual([]);
    });

    it('null es inválido', () => {
      expect(camposNumericosInvalidos(op({ km: null as any }))).toEqual(['km']);
    });

    it('undefined (campo ausente) es inválido', () => {
      const o = op();
      delete (o as any).multiplicadorCliente;
      expect(camposNumericosInvalidos(o)).toEqual(['multiplicadorCliente']);
    });

    it("'' es inválido", () => {
      expect(camposNumericosInvalidos(op({ multiplicadorChofer: '' as any }))).toEqual(['multiplicadorChofer']);
    });

    it('NaN es inválido', () => {
      expect(camposNumericosInvalidos(op({ km: NaN }))).toEqual(['km']);
    });

    it('Infinity es inválido, y un string numérico también', () => {
      expect(camposNumericosInvalidos(op({ km: Infinity, multiplicadorCliente: '1' as any })))
        .toEqual(['km', 'multiplicadorCliente']);
    });
  });

  describe('valoresNoFinitos (1.2, después del recálculo)', () => {

    const valores = (): Valores => ({
      cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: 1000, adExtraValor: 0 },
      chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 800, aPagar: 800 },
    });

    it('valores finitos, con adExtraValor ausente en un lado, no dan nada', () => {
      expect(valoresNoFinitos(valores())).toEqual([]);
    });

    it('nombra cada campo no finito con su lado', () => {
      const v = valores();
      v.cliente.aCobrar = NaN;
      v.chofer.kmAdicional = undefined as any;
      expect(valoresNoFinitos(v)).toEqual(['cliente.aCobrar', 'chofer.kmAdicional']);
    });
  });

  describe('motivoRechazoRecalculo (1.1)', () => {

    it('camino del modal: recalcular() deja la op igual a su recálculo, no dispara', () => {
      // Lo que hace ModalDetalleOpComponent: sincroniza el form hacia this.op
      // y llama a calcularCierre(this.op) en cada cambio; después cierra esa op.
      const valores = motor();
      const enModal = op({ km: 87, acompaniante: true, acompanianteCant: 2, multiplicadorCliente: 1.25 });
      enModal.adExtra = armarAdExtra('Peaje', 1234.56, 999.99);
      valores.calcularCierre(enModal);

      expect(enModal.valoresNuevos).not.toBeNull();
      expect(rechazoRecalculo(enModal, valores)).toBeNull();
    });

    it('camino del modal, eventual: tampoco dispara', () => {
      const valores = motor();
      const enModal = op({
        tarifaAplicadaCliente: null, tarifaAplicadaChofer: null,
        datosTarifaEventual: { cliente: { concepto: 'Viaje', valor: 5000 }, chofer: { concepto: 'Viaje', valor: 4000 } },
        acompaniante: true, acompanianteCant: 1,
      });
      valores.calcularCierre(enModal);
      expect(rechazoRecalculo(enModal, valores)).toBeNull();
    });

    it('no muta el objeto recibido', () => {
      const valores = motor();
      const recibida = op({ km: 90 });
      valores.calcularCierre(recibida);
      const antes = structuredClone(recibida);
      rechazoRecalculo(recibida, valores);
      expect(recibida).toEqual(antes);
    });

    it('valores guardados que quedaron viejos (km cambiado sin recalcular): rechaza mandando a abrirla', () => {
      const valores = motor();
      const guardada = op({ km: 10 });
      valores.calcularCierre(guardada);
      guardada.km = 200; // el documento cambió algo del cálculo sin pasar por el motor

      const motivo = rechazoRecalculo(guardada, valores);
      expect(motivo).toContain('no coinciden con los de su tarifa');
      expect(motivo).toContain('101');
    });

    it('sin valores calculables (tarifa ausente en memoria): el mismo mensaje que el cierre de siempre', () => {
      const recibida = op({ tarifaAplicadaCliente: { ...REF, idTarifa: 'no-esta' } });
      expect(rechazoRecalculo(recibida)).toBe(MENSAJE_SIN_VALORES);
    });

    it('recálculo con errores (un lado sin referencia): el mismo mensaje', () => {
      const recibida = op({ tarifaAplicadaChofer: null });
      expect(rechazoRecalculo(recibida)).toBe(MENSAJE_SIN_VALORES);
    });

    it('recálculo con un número no finito: rechaza nombrando el campo', () => {
      const recibida = op();
      const motivo = motivoRechazoRecalculo(recibida, {
        op: {
          ...recibida,
          valoresNuevos: {
            cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: NaN, adExtraValor: 0 },
            chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 800, aPagar: 800, adExtraValor: 0 },
          },
        },
        errores: [],
      });
      expect(motivo).toContain('cliente.aCobrar');
    });
  });

  describe('camposQueDifieren (1.5)', () => {

    it('dos copias iguales no difieren', () => {
      expect(camposQueDifieren(op(), op())).toEqual([]);
    });

    it('detecta cada campo de la lista', () => {
      const cambios: Partial<Record<typeof CAMPOS_AJENOS_AL_CIERRE[number], unknown>> = {
        km: 5,
        multiplicadorCliente: 2,
        multiplicadorChofer: 0,
        acompaniante: true,
        acompanianteCant: 3,
        adExtra: { concepto: 'x', valorCliente: 1, valorChofer: 1 },
        documentacion: [{ nombre: 'foto', url: 'u', fechaCarga: '2026-11-10T12:00:00.000Z', usuario: 'a@b' }],
        hojaRuta: 'HR',
        observaciones: 'obs',
        tarifaAplicadaCliente: { ...REF, categoria: 2 },
        tarifaAplicadaChofer: null,
        tarifaBaseManualCliente: 10,
        tarifaBaseManualChofer: 20,
        datosTarifaEventual: { cliente: { concepto: 'a', valor: 1 }, chofer: { concepto: 'b', valor: 2 } },
        valoresNuevos: {
          cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1, aCobrar: 1 },
          chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 1, aPagar: 1 },
        },
        cliente: { id: 'cl1', razonSocial: 'Cliente', cuit: 1, comisiones: [{ idVendedor: 'v', porcentaje: 5 }] },
      };
      expect(Object.keys(cambios).sort()).toEqual([...CAMPOS_AJENOS_AL_CIERRE].sort());

      CAMPOS_AJENOS_AL_CIERRE.forEach(campo => {
        const otra = op({ [campo]: cambios[campo] } as Partial<Operacion>);
        expect(camposQueDifieren(op(), otra)).withContext(campo).toEqual([campo]);
      });
    });

    it('un campo ausente es igual a uno undefined', () => {
      const sinCampo = op();
      delete (sinCampo as any).tarifaBaseManualCliente;
      const conUndefined = op({ tarifaBaseManualCliente: undefined });
      expect(camposQueDifieren(sinCampo, conUndefined)).toEqual([]);
    });

    it('el orden de las claves de un map no importa', () => {
      const a = op({ adExtra: { concepto: 'x', valorCliente: 1, valorChofer: 2 } });
      const b = op({ adExtra: { valorChofer: 2, valorCliente: 1, concepto: 'x' } });
      expect(camposQueDifieren(a, b)).toEqual([]);
    });

    it('ignora los campos que el cierre posee (estado, resumenProcesado, informeOp*) y la marca', () => {
      const cerrada = op({
        estado: { ciclo: 'cerrada', liquidacion: { cliente: true, chofer: false }, proforma: { cliente: false, chofer: true } },
        resumenProcesado: true,
        informeOpCliente: 'i1',
        informeOpChofer: 'i2',
      });
      (cerrada as any).listaParaCerrar = { usuario: 'a@b', instante: '2026-11-10T12:00:00.000Z' };
      (cerrada as any).id = 'otro';
      expect(camposQueDifieren(op(), cerrada)).toEqual([]);
    });

    it('camino del generador: la base clonada antes de pisar km y adExtra coincide con el documento', () => {
      const valores = motor();
      // altaDesdeAsignacion: calcularAlta en el lugar, y escribe ese objeto.
      const creada = op();
      valores.calcularAlta(creada);
      const documento = structuredClone(creada);

      // GeneradorOperacionesService.cerrar
      const base = structuredClone(creada);
      creada.km = 140;
      creada.adExtra = armarAdExtra('Espera', 500, 300);
      valores.calcularCierre(creada);

      expect(camposQueDifieren(base, documento)).toEqual([]);
      // …y la base tomada después de las asignaciones sí diferiría: por eso se
      // clona antes.
      expect(camposQueDifieren(creada, documento)).toEqual(['km', 'adExtra', 'valoresNuevos']);
    });

    it('el mensaje nombra los campos con su etiqueta', () => {
      expect(mensajeOperacionCambio(op(), ['km', 'documentacion']))
        .toBe('La operación 101 cambió desde que la abriste (km, documentación). Volvé a abrirla para ver los cambios.');
    });
  });
});
