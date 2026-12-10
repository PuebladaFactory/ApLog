import { Operacion, Valores, armarAdExtra } from 'src/app/interfaces/operacion';
import { REF, motor, op } from './cierre-op.fixtures';
import {
  CAMPOS_AJENOS_AL_CIERRE, CAMPOS_CALCULADOS_EN_LA_EDICION, CAMPOS_DE_LA_EDICION,
  CAMPOS_TOMADOS_DEL_DOCUMENTO, MENSAJE_SIN_VALORES, camposNumericosInvalidos, camposQueDifieren,
  avisosDeCierre, contarPorMotivo, marcaHeredadaSePierde, marcaResultante, mensajeInformeOpExistente,
  mensajeContraparteCambio, mensajeOperacionCambio, rechazoRecalculo, RechazoCierre, syncEsperadoContraparte,
  tomarDelDocumento, tomarDelInformeReleido, valoresNoFinitos,
} from './cierre-op.util';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { ConId } from 'src/app/interfaces/conId';

/** Lo que hace rechazoCierre en 1.1: recalcular sobre un clon y comparar. */
function recalcularYComparar(recibida: Operacion, valores = motor()): RechazoCierre | null {
  return rechazoRecalculo(recibida, valores.calcularCierre(structuredClone(recibida)));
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

  describe('rechazoRecalculo (1.1)', () => {

    it('camino del modal: recalcular() deja la op igual a su recálculo, no dispara', () => {
      // Lo que hace ModalDetalleOpComponent: sincroniza el form hacia this.op
      // y llama a calcularCierre(this.op) en cada cambio; después cierra esa op.
      const valores = motor();
      const enModal = op({ km: 87, acompaniante: true, acompanianteCant: 2, multiplicadorCliente: 1.25 });
      enModal.adExtra = armarAdExtra('Peaje', 1234.56, 999.99);
      valores.calcularCierre(enModal);

      expect(enModal.valoresNuevos).not.toBeNull();
      expect(recalcularYComparar(enModal, valores)).toBeNull();
    });

    it('camino del modal, eventual: tampoco dispara', () => {
      const valores = motor();
      const enModal = op({
        tarifaAplicadaCliente: null, tarifaAplicadaChofer: null,
        datosTarifaEventual: { cliente: { concepto: 'Viaje', valor: 5000 }, chofer: { concepto: 'Viaje', valor: 4000 } },
        acompaniante: true, acompanianteCant: 1,
      });
      valores.calcularCierre(enModal);
      expect(recalcularYComparar(enModal, valores)).toBeNull();
    });

    it('no muta el objeto recibido', () => {
      const valores = motor();
      const recibida = op({ km: 90 });
      valores.calcularCierre(recibida);
      const antes = structuredClone(recibida);
      recalcularYComparar(recibida, valores);
      expect(recibida).toEqual(antes);
    });

    it('valores guardados que quedaron viejos (km cambiado sin recalcular): rechaza mandando a abrirla', () => {
      const valores = motor();
      const guardada = op({ km: 10 });
      valores.calcularCierre(guardada);
      guardada.km = 200; // el documento cambió algo del cálculo sin pasar por el motor

      const rechazo = recalcularYComparar(guardada, valores);
      expect(rechazo?.motivo).toBe('valoresDesfasados');
      expect(rechazo?.mensaje).toBe(
        'Los valores guardados de la operación 101 no coinciden con los de su tarifa. ' +
        'Abrila desde el tablero, revisala y guardala antes de cerrar.',
      );
    });

    it('sin valores calculables (tarifa ausente en memoria): el mismo mensaje que el cierre de siempre', () => {
      const recibida = op({ tarifaAplicadaCliente: { ...REF, idTarifa: 'no-esta' } });
      expect(recalcularYComparar(recibida)).toEqual({ motivo: 'sinValores', mensaje: MENSAJE_SIN_VALORES });
    });

    it('recálculo con errores (un lado sin referencia): el mismo mensaje', () => {
      const recibida = op({ tarifaAplicadaChofer: null });
      expect(recalcularYComparar(recibida)).toEqual({ motivo: 'sinValores', mensaje: MENSAJE_SIN_VALORES });
    });

    it('recálculo con un número no finito: rechaza nombrando el campo', () => {
      const recibida = op();
      const rechazo = rechazoRecalculo(recibida, {
        op: {
          ...recibida,
          valoresNuevos: {
            cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: NaN, adExtraValor: 0 },
            chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 800, aPagar: 800, adExtraValor: 0 },
          },
        },
        errores: [],
      });
      expect(rechazo?.motivo).toBe('valoresNoFinitos');
      expect(rechazo?.mensaje).toBe(
        'Los valores calculados de la operación 101 no son números válidos (cliente.aCobrar). ' +
        'Revisá su tarifa antes de cerrarla.',
      );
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

  describe('CAMPOS_DE_LA_EDICION (bloque 2: edición contra edición)', () => {

    it('detecta cada campo de la lista', () => {
      const cambios: Record<typeof CAMPOS_DE_LA_EDICION[number], unknown> = {
        numeroOperacion: 102,
        fecha: '2026-11-11',
        km: 5,
        documentacion: [{ nombre: 'foto', url: 'u', fechaCarga: '2026-11-10T12:00:00.000Z', usuario: 'a@b' }],
        hojaRuta: 'HR',
        observaciones: 'obs',
        cliente: { id: 'cl1', razonSocial: 'Cliente', cuit: 1, comisiones: [{ idVendedor: 'v', porcentaje: 5 }] },
        chofer: { id: 'ch2', nombre: 'Ana', apellido: 'Gómez', cuit: 3 },
        vehiculo: { id: 'v2', dominio: 'AC456EF', categoria: { catOrden: 1, nombre: 'Chico' } },
        proveedor: { id: 'p1', razonSocial: 'Proveedor', cuit: 4 },
        acompaniante: true,
        acompanianteCant: 3,
        datosTarifaEventual: { cliente: { concepto: 'a', valor: 1 }, chofer: { concepto: 'b', valor: 2 } },
        tarifaAplicadaCliente: { ...REF, categoria: 2 },
        tarifaAplicadaChofer: null,
        valoresNuevos: {
          cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1, aCobrar: 1 },
          chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 1, aPagar: 1 },
        },
        multiplicadorCliente: 2,
        multiplicadorChofer: 0,
        adExtra: { concepto: 'x', valorCliente: 1, valorChofer: 1 },
        tarifaBaseManualCliente: 10,
        tarifaBaseManualChofer: 20,
        lockLiquidacion: { usuario: 'a@b', timestamp: 1 },
      };
      CAMPOS_DE_LA_EDICION.forEach(campo => {
        const otra = op({ [campo]: cambios[campo] } as Partial<Operacion>);
        expect(camposQueDifieren(op(), otra, CAMPOS_DE_LA_EDICION)).withContext(campo).toEqual([campo]);
      });
    });

    it('las tres categorías de la edición no se pisan y cubren todos los campos de una operación', () => {
      const tomados: string[] = [...CAMPOS_TOMADOS_DEL_DOCUMENTO];
      const escritos: string[] = [...CAMPOS_DE_LA_EDICION];
      const calculados: string[] = [...CAMPOS_CALCULADOS_EN_LA_EDICION];
      const todos = [...tomados, ...escritos, ...calculados];
      expect(new Set(todos).size).withContext('un campo en dos categorías').toBe(todos.length);

      const completa = op({
        resumenProcesado: false, tarifaBaseManualCliente: null, tarifaBaseManualChofer: null,
        lockLiquidacion: { usuario: 'a@b', timestamp: 1 },
        listaParaCerrar: { usuario: 'a@b', instante: '2026-11-16T12:00:00.000Z' },
      });
      const sinClasificar = Object.keys(completa).filter(c => c !== 'idOperacion' && !todos.includes(c));
      expect(sinClasificar).toEqual([]);
    });

    it('la marca es calculada: no cuenta en la comparación ni se toma del documento', () => {
      const marcada = op({ listaParaCerrar: { usuario: 'a@b', instante: '2026-11-16T12:00:00.000Z' } });
      expect(camposQueDifieren(op(), marcada, CAMPOS_DE_LA_EDICION)).toEqual([]);
      expect(tomarDelDocumento(op({ listaParaCerrar: null }), marcada).listaParaCerrar).toBeNull();
    });

    it('ignora los campos que toma del documento: una operación puesta en proforma no difiere', () => {
      const enProforma = op({
        estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: true, chofer: false } },
        resumenProcesado: true,
        informeOpCliente: 'i1',
        informeOpChofer: 'i2',
      });
      (enProforma as any).id = 'otro';
      expect(camposQueDifieren(op(), enProforma, CAMPOS_DE_LA_EDICION)).toEqual([]);
    });

    it('camino del modal: la base es la fila sin tocar, así que contra el documento sin cambios no difiere', () => {
      const documento = op({ documentacion: '' as any }); // dato viejo: '' en vez de array
      const base = documento;                              // ModalDetalleOpComponent.opOriginal
      const copia = structuredClone(base);                 // this.op del modal
      copia.documentacion = [];
      copia.km = 80;
      copia.observaciones = 'editada';
      expect(camposQueDifieren(base, structuredClone(documento), CAMPOS_DE_LA_EDICION)).toEqual([]);
      // …y si otro guardó en el medio, se detecta lo que cambió.
      const otroGuardo = structuredClone(documento);
      otroGuardo.hojaRuta = 'de otra pestaña';
      expect(camposQueDifieren(base, otroGuardo, CAMPOS_DE_LA_EDICION)).toEqual(['hojaRuta']);
    });

    it('el mensaje nombra los campos con su etiqueta', () => {
      expect(mensajeOperacionCambio(op(), ['chofer', 'observaciones']))
        .toBe('La operación 101 cambió desde que la abriste (chofer, observaciones). Volvé a abrirla para ver los cambios.');
    });
  });

  describe('tomarDelDocumento (bloque 2)', () => {

    it('toma estado, informeOp* y resumenProcesado del documento y conserva lo demás de la copia', () => {
      const copia = op({ km: 80, observaciones: 'editada' });
      const estadoDoc = {
        ciclo: 'cerrada' as const,
        liquidacion: { cliente: false, chofer: false },
        proforma: { cliente: true, chofer: false },
      };
      const documento = op({ estado: estadoDoc, informeOpCliente: 'i1', informeOpChofer: 'i2', resumenProcesado: true });

      const r = tomarDelDocumento(copia, documento);

      expect(r.estado).toEqual(estadoDoc);
      expect(r.informeOpCliente).toBe('i1');
      expect(r.informeOpChofer).toBe('i2');
      expect(r.resumenProcesado).toBeTrue();
      expect(r.km).toBe(80);
      expect(r.observaciones).toBe('editada');
    });

    it('un campo ausente en el documento queda ausente, no undefined (Firestore rechaza undefined)', () => {
      const copia = op({ resumenProcesado: false });
      const documento = op();
      delete (documento as any).resumenProcesado;
      const r = tomarDelDocumento(copia, documento);
      expect('resumenProcesado' in r).toBeFalse();
    });

    it('no muta la copia ni el documento', () => {
      const copia = op({ informeOpCliente: 'copia' });
      const documento = op({ informeOpCliente: 'doc' });
      tomarDelDocumento(copia, documento);
      expect(copia.informeOpCliente).toBe('copia');
      expect(documento.informeOpCliente).toBe('doc');
    });
  });

  describe('marcaResultante (bloque 3: tabla "Quién pone y quién borra la marca")', () => {
    const M = { usuario: 'a@b', instante: '2026-11-16T12:00:00.000Z' };
    const N = { usuario: 'c@d', instante: '2026-11-16T15:00:00.000Z' };
    const V1: Valores = {
      cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: 1000 },
      chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 800, aPagar: 800 },
    };
    const V2: Valores = {
      cliente: { acompValor: 0, kmAdicional: 200, tarifaBase: 1000, aCobrar: 1200 },
      chofer: { acompValor: 0, kmAdicional: 150, tarifaBase: 800, aPagar: 950 },
    };
    const FOTO = [{ nombre: 'foto', url: 'u', fechaCarga: '2026-11-16T18:00:00.000Z', usuario: 'a@b' }];

    it('fila 1 — el usuario la quitó: null', () => {
      const doc = op({ listaParaCerrar: M, valoresNuevos: V1 });
      const nueva = op({ listaParaCerrar: null, valoresNuevos: V1 });
      expect(marcaResultante(doc, doc, nueva)).toBeNull();
    });

    it('fila 2 — cargar datos y marcar en el mismo gesto conserva la marca nueva', () => {
      const doc = op({ listaParaCerrar: null, valoresNuevos: V1 });
      const nueva = op({ km: 140, valoresNuevos: V2, listaParaCerrar: N });
      expect(marcaResultante(doc, doc, nueva)).toEqual(N);
    });

    it('fila 2 — re-marcar sobre una marca existente deja la nueva', () => {
      const doc = op({ listaParaCerrar: M, valoresNuevos: V1 });
      const nueva = op({ km: 140, valoresNuevos: V2, listaParaCerrar: N });
      expect(marcaResultante(doc, doc, nueva)).toEqual(N);
    });

    it('fila 3 — heredada y valoresNuevos sin cambios: se conserva (aunque cambien otros datos)', () => {
      const doc = op({ listaParaCerrar: M, valoresNuevos: V1 });
      const nueva = op({ listaParaCerrar: M, valoresNuevos: V1, observaciones: 'editada' });
      expect(marcaResultante(doc, doc, nueva)).toEqual(M);
    });

    it('fila 4 — una edición que sólo toca documentacion sobre una marcada la conserva, aunque valoresNuevos cambie', () => {
      const doc = op({ listaParaCerrar: M, valoresNuevos: V1 });
      const nueva = op({ listaParaCerrar: M, valoresNuevos: V2, documentacion: FOTO });
      expect(marcaResultante(doc, doc, nueva)).toEqual(M);
    });

    it('fila 5 — heredada y valoresNuevos cambió por otro dato: null', () => {
      const doc = op({ listaParaCerrar: M, valoresNuevos: V1 });
      const nueva = op({ listaParaCerrar: M, valoresNuevos: V2, km: 140 });
      expect(marcaResultante(doc, doc, nueva)).toBeNull();
      const conFoto = op({ listaParaCerrar: M, valoresNuevos: V2, km: 140, documentacion: FOTO });
      expect(marcaResultante(doc, doc, conFoto)).withContext('documentación + km').toBeNull();
    });

    it('fila 5 — heredada y valoresNuevos cambió sin ningún dato distinto (recálculo solo): null', () => {
      const doc = op({ listaParaCerrar: M, valoresNuevos: V1 });
      const nueva = op({ listaParaCerrar: M, valoresNuevos: V2 });
      expect(marcaResultante(doc, doc, nueva)).toBeNull();
    });

    it('sin marca en ningún lado: null (ausente se lee como null)', () => {
      const sinCampo = op({ valoresNuevos: V1 });
      expect('listaParaCerrar' in sinCampo).toBeFalse();
      expect(marcaResultante(sinCampo, sinCampo, op({ valoresNuevos: V1, listaParaCerrar: null }))).toBeNull();
      expect(marcaResultante(sinCampo, sinCampo, op({ valoresNuevos: V2, km: 9 }))).toBeNull();
    });

    it('dos pestañas — otra marcó en el medio y esta edición no tocó la marca: se hereda la del documento', () => {
      const base = op({ listaParaCerrar: null, valoresNuevos: V1 });
      const doc = op({ listaParaCerrar: N, valoresNuevos: V1 });
      const nueva = op({ listaParaCerrar: null, valoresNuevos: V1, observaciones: 'editada' });
      expect(marcaResultante(base, doc, nueva)).toEqual(N);
    });

    it('dos pestañas — otra desmarcó en el medio: la copia vieja no la resucita', () => {
      const base = op({ listaParaCerrar: M, valoresNuevos: V1 });
      const doc = op({ listaParaCerrar: null, valoresNuevos: V1 });
      const nueva = op({ listaParaCerrar: M, valoresNuevos: V1, observaciones: 'editada' });
      expect(marcaResultante(base, doc, nueva)).toBeNull();
    });

    describe('marcaHeredadaSePierde (bloque 4: lo que muestra el modal)', () => {
      it('heredada y un dato del cálculo cambió: se pierde', () => {
        const base = op({ listaParaCerrar: M, valoresNuevos: V1 });
        expect(marcaHeredadaSePierde(base, op({ listaParaCerrar: M, valoresNuevos: V2, km: 140 }))).toBeTrue();
      });

      it('heredada y valoresNuevos difiere sin ningún dato distinto (el recálculo al abrir): se pierde', () => {
        const base = op({ listaParaCerrar: M, valoresNuevos: V1 });
        expect(marcaHeredadaSePierde(base, op({ listaParaCerrar: M, valoresNuevos: V2 }))).toBeTrue();
      });

      it('heredada y sólo documentacion, aunque valoresNuevos difiera: no se pierde', () => {
        const base = op({ listaParaCerrar: M, valoresNuevos: V1 });
        expect(marcaHeredadaSePierde(base, op({ listaParaCerrar: M, valoresNuevos: V2, documentacion: FOTO }))).toBeFalse();
      });

      it('heredada y valoresNuevos sin cambios: no se pierde', () => {
        const base = op({ listaParaCerrar: M, valoresNuevos: V1 });
        expect(marcaHeredadaSePierde(base, op({ listaParaCerrar: M, valoresNuevos: V1, observaciones: 'x' }))).toBeFalse();
      });

      it('el gesto tocó la marca (la quitó o puso otra): no es una pérdida', () => {
        const base = op({ listaParaCerrar: M, valoresNuevos: V1 });
        expect(marcaHeredadaSePierde(base, op({ listaParaCerrar: null, valoresNuevos: V2, km: 140 }))).toBeFalse();
        expect(marcaHeredadaSePierde(base, op({ listaParaCerrar: N, valoresNuevos: V2, km: 140 }))).toBeFalse();
      });

      it('sin marca en la base: no hay nada que perder', () => {
        const base = op({ listaParaCerrar: null, valoresNuevos: V1 });
        expect(marcaHeredadaSePierde(base, op({ listaParaCerrar: null, valoresNuevos: V2, km: 140 }))).toBeFalse();
        expect(marcaHeredadaSePierde(op({ valoresNuevos: V1 }), op({ valoresNuevos: V2, km: 140 }))).toBeFalse();
      });
    });
  });
  describe('avisosDeCierre (bloque 5: juicio, nunca bloquean)', () => {
    const FOTO = [{ nombre: 'foto', url: 'u', fechaCarga: '2026-11-16T18:00:00.000Z', usuario: 'a@b' }];
    const VALORES: Valores = {
      cliente: { acompValor: 0, kmAdicional: 0, tarifaBase: 1000, aCobrar: 1000 },
      chofer: { acompValor: 0, kmAdicional: 0, tarifaBase: 800, aPagar: 800 },
    };
    const limpia = (cambios: Partial<Operacion> = {}) => op({
      km: 120, documentacion: FOTO, adExtra: armarAdExtra('Peaje', 10, 10), valoresNuevos: VALORES, ...cambios,
    });
    const EVENTUAL = { cliente: { concepto: 'Viaje', valor: 5000 }, chofer: { concepto: 'Viaje', valor: 4000 } };

    it('una operación completa no tiene avisos', () => {
      expect(avisosDeCierre(limpia(), true)).toEqual([]);
    });

    it('cada aviso, de a uno', () => {
      expect(avisosDeCierre(limpia({ km: 0 }), true)).toEqual(['sinKm']);
      expect(avisosDeCierre(limpia({ documentacion: [] }), true)).toEqual(['sinDocumentacion']);
      expect(avisosDeCierre(limpia({ adExtra: null }), true)).toEqual(['sinAdicional']);
      expect(avisosDeCierre(limpia({ multiplicadorChofer: 0 }), true)).toEqual(['multiplicadorCero']);
      expect(avisosDeCierre(limpia({
        tarifaAplicadaCliente: null, tarifaAplicadaChofer: null,
        datosTarifaEventual: { ...EVENTUAL, chofer: { concepto: 'Viaje', valor: 0 } },
      }), true)).toEqual(['eventualValorCero']);
      expect(avisosDeCierre(limpia({ acompaniante: true, acompanianteCant: 0 }), true)).toEqual(['acompanianteSinCantidad']);
      expect(avisosDeCierre(limpia({
        tarifaAplicadaCliente: null, tarifaAplicadaChofer: null, datosTarifaEventual: EVENTUAL,
        acompaniante: true, acompanianteCant: 1,
      }), false)).toEqual(['acompEventualSinGeneral']);
      expect(avisosDeCierre(limpia({
        valoresNuevos: { ...VALORES, cliente: { ...VALORES.cliente, aCobrar: 0 } },
      }), true)).toEqual(['totalCero']);
    });

    it('la operación recién dada de alta (0 km, sin documentación, sin adicional) avisa las tres cosas', () => {
      expect(avisosDeCierre(op({ valoresNuevos: VALORES }), true)).toEqual(['sinKm', 'sinDocumentacion', 'sinAdicional']);
    });

    it('acompañante con cantidad ausente cuenta como 1 (B2): no avisa', () => {
      const sinCant = limpia({ acompaniante: true });
      delete (sinCant as Partial<Operacion>).acompanianteCant;
      expect(avisosDeCierre(sinCant, true)).toEqual([]);
    });

    it('sin General vigente sólo avisa en una eventual con acompañante', () => {
      expect(avisosDeCierre(limpia({ acompaniante: true, acompanianteCant: 1 }), false)).toEqual([]);
      expect(avisosDeCierre(limpia({
        tarifaAplicadaCliente: null, tarifaAplicadaChofer: null, datosTarifaEventual: EVENTUAL,
      }), false)).toEqual([]);
    });

    it('la marca no es un aviso', () => {
      expect(avisosDeCierre(limpia({ listaParaCerrar: null }), true)).toEqual([]);
    });
  });

  describe('contarPorMotivo y mensajeInformeOpExistente (bloque 5)', () => {
    it('cuenta sólo los motivos presentes', () => {
      expect(contarPorMotivo([
        { motivo: 'valoresDesfasados' }, { motivo: 'noAbierta' }, { motivo: 'valoresDesfasados' },
      ])).toEqual({ valoresDesfasados: 2, noAbierta: 1 });
      expect(contarPorMotivo([])).toEqual({});
    });

    it('el texto del pre-chequeo de InformeOp es el de siempre', () => {
      expect(mensajeInformeOpExistente('abc')).toBe('Ya existe un InformeOp para la operación abc.');
    });
  });

  describe('tomarDelInformeReleido (EIL-5: los campos del InformeOp que no son del editor)', () => {
    const ENTIDAD = { id: 'cl1' } as InformeOpNuevo['entidad'];
    const informe = (cambios: Partial<ConId<InformeOpNuevo>> = {}): ConId<InformeOpNuevo> => ({
      id: 'infCl', idInfOp: 'infCl', idOperacion: 'op1', tipo: 'cliente', entidad: ENTIDAD, fecha: '2026-12-01',
      valores: { tarifaBase: 100, acompaniante: 0, kmMonto: 0, adExtra: 0, total: 100 } as InformeOpNuevo['valores'],
      datosOperacion: { km: 10 } as InformeOpNuevo['datosOperacion'],
      estado: 'proforma', bloqueadoPorContraparte: false,
      contraParte: { idInfOp: 'infCh', monto: 80, entidad: ENTIDAD }, idInfLiq: 'liq1',
      observacionInforme: 'nota de la copia',
      ...cambios,
    });

    it('los tres campos salen del releído aunque la copia traiga otros valores', () => {
      const copia = informe({ estado: 'proforma', idInfLiq: 'liqVieja', bloqueadoPorContraparte: false });
      const releido = informe({ estado: 'liquidado', idInfLiq: 'liq1', bloqueadoPorContraparte: true });
      const r = tomarDelInformeReleido(copia, releido);
      expect(r.estado).toBe('liquidado');
      expect(r.idInfLiq).toBe('liq1');
      expect(r.bloqueadoPorContraparte).toBeTrue();
    });

    it('lo que el editor posee sobrevive: valores, datosOperacion, observacionInforme y contraParte.monto', () => {
      const copia = informe({
        valores: { tarifaBase: 150, acompaniante: 5, kmMonto: 20, adExtra: 0, total: 175 } as InformeOpNuevo['valores'],
        datosOperacion: { km: 42 } as InformeOpNuevo['datosOperacion'],
        observacionInforme: 'editada',
        contraParte: { idInfOp: 'infCh', monto: 90, entidad: ENTIDAD },
      });
      const releido = informe({ estado: 'liquidado' });
      const r = tomarDelInformeReleido(copia, releido);
      expect(r.valores).toEqual(copia.valores);
      expect(r.datosOperacion).toEqual(copia.datosOperacion);
      expect(r.observacionInforme).toBe('editada');
      expect(r.contraParte.monto).toBe(90);
      expect(r.idInfOp).toBe('infCl');
    });

    it('no muta ninguna de las dos entradas', () => {
      const copia = informe({ estado: 'proforma', bloqueadoPorContraparte: false });
      const releido = informe({ estado: 'liquidado', bloqueadoPorContraparte: true, observacionInforme: 'del doc' });
      const copiaAntes = structuredClone(copia);
      const releidoAntes = structuredClone(releido);
      const r = tomarDelInformeReleido(copia, releido);
      expect(copia).toEqual(copiaAntes);
      expect(releido).toEqual(releidoAntes);
      expect(r).not.toBe(copia);
    });

    it("la contraparte en sync 'completo' (un InformeOp completo, activo) pasa por la misma función", () => {
      const copiaContra = informe({
        id: 'infCh', idInfOp: 'infCh', tipo: 'chofer', estado: 'activo', idInfLiq: null,
        bloqueadoPorContraparte: true, contraParte: { idInfOp: 'infCl', monto: 175, entidad: ENTIDAD },
      });
      const releidoContra = informe({
        id: 'infCh', idInfOp: 'infCh', tipo: 'chofer', estado: 'activo', idInfLiq: null,
        bloqueadoPorContraparte: false, contraParte: { idInfOp: 'infCl', monto: 100, entidad: ENTIDAD },
      });
      const r = tomarDelInformeReleido(copiaContra, releidoContra);
      expect(r.bloqueadoPorContraparte).toBeFalse();
      expect(r.estado).toBe('activo');
      expect(r.idInfLiq).toBeNull();
      expect(r.contraParte.monto).toBe(175);
    });

    it("copia 'proforma' y releído 'liquidado' (borrador emitido con el editor abierto) devuelve 'liquidado'", () => {
      const r = tomarDelInformeReleido(informe({ estado: 'proforma' }), informe({ estado: 'liquidado' }));
      expect(r.estado).toBe('liquidado');
    });
  });

  // La regla de la contraparte de una edición de InformeOp, extraída de
  // InformeOpService.rechazoEdicion (docs/disenos/editar-informe-op-en-liquidacion.md, B1).
  describe('syncEsperadoContraparte y mensajeContraparteCambio (EIL-7)', () => {
    const contra = (estado: InformeOpNuevo['estado']) => ({ estado } as InformeOpNuevo);

    it('el sync esperado por estado: activo → completo, proforma/liquidado → soloMonto, anulado → null', () => {
      expect(syncEsperadoContraparte(contra('activo'))).toBe('completo');
      expect(syncEsperadoContraparte(contra('proforma'))).toBe('soloMonto');
      expect(syncEsperadoContraparte(contra('liquidado'))).toBe('soloMonto');
      expect(syncEsperadoContraparte(contra('anulado'))).toBeNull();
    });

    it('una contraparte inexistente espera null', () => {
      expect(syncEsperadoContraparte(null)).toBeNull();
    });

    it("el mensaje con sync 'completo' dice que estaba 'activo'", () => {
      expect(mensajeContraparteCambio('infCh', 'completo', contra('proforma'))).toBe(
        'La contraparte (InformeOp infCh) cambió de estado desde que abriste el editor ' +
        "(estaba 'activo', ahora 'proforma'). Volvé a abrirlo para ver los cambios.",
      );
    });

    it("el mensaje con sync 'soloMonto' dice que estaba 'proforma o liquidado'", () => {
      expect(mensajeContraparteCambio('infCh', 'soloMonto', contra('activo'))).toBe(
        'La contraparte (InformeOp infCh) cambió de estado desde que abriste el editor ' +
        "(estaba 'proforma o liquidado', ahora 'activo'). Volvé a abrirlo para ver los cambios.",
      );
    });

    it("el mensaje sin sync dice que estaba 'anulado'", () => {
      expect(mensajeContraparteCambio('infCh', null, contra('liquidado'))).toBe(
        'La contraparte (InformeOp infCh) cambió de estado desde que abriste el editor ' +
        "(estaba 'anulado', ahora 'liquidado'). Volvé a abrirlo para ver los cambios.",
      );
    });

    it("con la contraparte inexistente el estado actual es 'inexistente'", () => {
      expect(mensajeContraparteCambio('infCh', 'soloMonto', null)).toBe(
        'La contraparte (InformeOp infCh) cambió de estado desde que abriste el editor ' +
        "(estaba 'proforma o liquidado', ahora 'inexistente'). Volvé a abrirlo para ver los cambios.",
      );
    });
  });
});
