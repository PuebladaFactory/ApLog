import { Operacion } from 'src/app/interfaces/operacion';
import { OperacionService } from 'src/app/servicios/operaciones/operacion.service';
import { MotivoRechazoCierre } from 'src/app/shared/utils/cierre-op.util';
import { motor, op } from 'src/app/shared/utils/cierre-op.fixtures';

/** OperacionService sin inyección: rechazoCierre y validarCierre sólo usan el
 *  motor de valores (ValoresTarifaService), que va real con el tarifario en
 *  memoria simulado (cierre-op.fixtures). */
function operacionServicioDePrueba(valores = motor()): OperacionService {
  const serv = Object.create(OperacionService.prototype) as OperacionService;
  Object.assign(serv, { valoresTarifaServ: valores });
  return serv;
}

/** Operación cuyo valoresNuevos es el de su recálculo: pasa 1.1. */
function calculada(cambios: Partial<Operacion> = {}, valores = motor()): Operacion {
  const o = op(cambios);
  valores.calcularCierre(o);
  return o;
}

describe('OperacionService.validarCierre: envoltorio de rechazoCierre (cierre en lote, bloque 5)', () => {

  /** Una fila por motivo, con el texto EXACTO que devolvía validarCierre antes
   *  del bloque 5 (cuando devolvía texto directamente). Si alguna fila falla,
   *  el cierre individual cambió de mensaje. */
  const casos: { motivo: MotivoRechazoCierre; armar: () => { o: Operacion; valores?: ReturnType<typeof motor> }; textoDeAntes: string }[] = [
    {
      motivo: 'noAbierta',
      armar: () => ({ o: calculada({ estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } } }) }),
      textoDeAntes: "La operación 101 ya no está abierta (ciclo 'cerrada').",
    },
    {
      motivo: 'enLiquidacion',
      armar: () => ({ o: calculada({ estado: { ciclo: 'abierta', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: true } } }) }),
      textoDeAntes: 'La operación 101 está en una liquidación o en un borrador de liquidación: no se puede cerrar.',
    },
    {
      motivo: 'resumenProcesado',
      armar: () => ({ o: calculada({ resumenProcesado: true }) }),
      textoDeAntes: 'La operación 101 ya fue procesada en resúmenes.',
    },
    {
      motivo: 'numeroInvalido',
      armar: () => {
        const o = calculada();
        delete (o as Partial<Operacion>).km;
        return { o };
      },
      textoDeAntes: 'La operación 101 no tiene un número válido en: km. Abrila, completalo y guardala antes de cerrar.',
    },
    {
      motivo: 'sinValores',
      armar: () => ({ o: op({ tarifaAplicadaChofer: null }) }),
      textoDeAntes: 'La operación no tiene valoresNuevos calculados — no se puede facturar (tarifa no resuelta al alta/cierre)',
    },
    {
      motivo: 'valoresNoFinitos',
      armar: () => ({ o: op(), valores: motor(NaN) }),
      textoDeAntes: 'Los valores calculados de la operación 101 no son números válidos (cliente.tarifaBase, cliente.aCobrar). ' +
        'Revisá su tarifa antes de cerrarla.',
    },
    {
      motivo: 'valoresDesfasados',
      armar: () => {
        const o = calculada({ km: 10 });
        o.km = 200;
        return { o };
      },
      textoDeAntes: 'Los valores guardados de la operación 101 no coinciden con los de su tarifa. ' +
        'Abrila desde el tablero, revisala y guardala antes de cerrar.',
    },
  ];

  for (const caso of casos) {
    it(`${caso.motivo}: el envoltorio devuelve el texto de antes y el motivo tipado es ${caso.motivo}`, () => {
      const { o, valores } = caso.armar();
      const serv = operacionServicioDePrueba(valores);
      expect(serv.rechazoCierre(o)?.motivo).toBe(caso.motivo);
      expect(serv.validarCierre(o)).toBe(caso.textoDeAntes);
      expect(serv.validarCierre(o)).toBe(serv.rechazoCierre(o)?.mensaje ?? null);
    });
  }

  it('una operación cerrable: los dos devuelven null', () => {
    const serv = operacionServicioDePrueba();
    const o = calculada({ km: 87 });
    expect(serv.rechazoCierre(o)).toBeNull();
    expect(serv.validarCierre(o)).toBeNull();
  });

  it('el orden de los chequeos es el de antes: ciclo antes que números, números antes que el recálculo', () => {
    const serv = operacionServicioDePrueba();
    const cerradaSinKm = calculada({ estado: { ciclo: 'cerrada', liquidacion: { cliente: false, chofer: false }, proforma: { cliente: false, chofer: false } } });
    delete (cerradaSinKm as Partial<Operacion>).km;
    expect(serv.rechazoCierre(cerradaSinKm)?.motivo).toBe('noAbierta');

    const sinKmYDesfasada = calculada({ km: 10 });
    sinKmYDesfasada.km = NaN;
    expect(serv.rechazoCierre(sinKmYDesfasada)?.motivo).toBe('numeroInvalido');
  });
});
