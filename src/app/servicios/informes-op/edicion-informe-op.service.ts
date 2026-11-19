import { Injectable, inject } from '@angular/core';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { InformeOpNuevo, Valores as ValoresInformeOp } from 'src/app/interfaces/informe-op-nuevo';
import {
  EntradaEdicionInformeOp, LadoEdicionInformeOp, ResultadoContraparteEdicion, ResultadoEdicionInformeOp,
} from 'src/app/interfaces/edicion-informe-op';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { ValoresOpClienteService } from 'src/app/servicios/valores-op/valores-op-cliente/valores-op-cliente.service';
import { ValoresOpChoferService } from 'src/app/servicios/valores-op/valores-op-chofer/valores-op-chofer.service';
import { componerValores } from 'src/app/shared/utils/recalculo-vigencia.util';

/** El cálculo de la edición de un InformeOp, fuera del componente (frente
 *  vigencia de tarifas, bloque 2 (e)): es el cuerpo que tenía
 *  InformeOpEditorComponent.confirmar desde calcularCierre en adelante. No
 *  escribe: devuelve el resultado que persisten InformeOpService.editar o
 *  InformeLiqService.editarInformeOp. Un servicio y no un factory porque
 *  necesita el motor y los servicios de valores. */
@Injectable({ providedIn: 'root' })
export class EdicionInformeOpService {
  private valoresTarifa = inject(ValoresTarifaService);
  private valoresOpCliente = inject(ValoresOpClienteService);
  private valoresOpChofer = inject(ValoresOpChoferService);

  /** Los lados que conserva el gesto manual: el de la contraparte cuando no
   *  está 'activo' (proforma, liquidado o anulado). Sus InformeOp no cambian,
   *  así que el lado contrario de valoresNuevos vuelve al de la op original —
   *  km y acompañantes son de la op y calcularCierre recalcula los DOS lados.
   *  Así op.valoresNuevos (fuente de los resúmenes) refleja lo que realmente
   *  está liquidado. Sin contraparte, ninguno. */
  ladosConservadosPorContraparte(
    contraparte: ConId<InformeOpNuevo> | null,
    ladoEditado: LadoEdicionInformeOp,
  ): LadoEdicionInformeOp[] {
    if (!contraparte || contraparte.estado === 'activo') return [];
    return [ladoEditado === 'cliente' ? 'chofer' : 'cliente'];
  }

  calcular(entrada: EntradaEdicionInformeOp): ResultadoEdicionInformeOp | { error: string } {
    const { operacionVieja, ladoEditado, contraparte, ladosConservados } = entrada;
    const esLadoCliente = ladoEditado === 'cliente';

    const { op: opRecalculada, errores: erroresCalculo } = this.valoresTarifa.calcularCierre(structuredClone(entrada.operacionEditada));
    // calcularCierre() muta y devuelve la MISMA referencia que se le pasa
    // (el clon de operacionEditada, que sí tiene id) — su firma pública solo
    // tipa Operacion (sin id) porque el service es compartido con flujos que
    // no siempre parten de un ConId. El cast es seguro acá porque sabemos que
    // es el mismo objeto, no uno nuevo.
    // TODO: si el service se vuelve a tocar por otra razón, evaluar hacerlo
    // genérico (calcularCierre<T extends Operacion>(op: T): {op: T, ...})
    // para que el tipado refleje la garantía real en vez de parchear acá.
    const operacionRecalculada = opRecalculada as ConId<Operacion>;
    if (erroresCalculo.length > 0 || !operacionRecalculada.valoresNuevos) {
      return { error: erroresCalculo.join(' — ') || 'La operación no tiene tarifa resuelta.' };
    }

    // Lados conservados (ver ladosConservadosPorContraparte): vuelven al
    // valoresNuevos de la op original.
    if (ladosConservados.length > 0 && operacionVieja.valoresNuevos) {
      const recalculados = (['cliente', 'chofer'] as LadoEdicionInformeOp[]).filter(l => !ladosConservados.includes(l));
      operacionRecalculada.valoresNuevos = componerValores(operacionVieja.valoresNuevos, operacionRecalculada.valoresNuevos, recalculados);
    }

    // Valores de los InformeOp con el MISMO criterio que el cierre
    // (ValoresOpCliente/ChoferService: tarifaBase × multiplicador, total =
    // suma de componentes). No mutan la op (operacionRecalculada es un clon:
    // operacionVieja no se toca).
    const valoresCliente: ValoresInformeOp = {
      ...this.valoresOpCliente.calcularValoresCliente(operacionRecalculada),
      tarifaBaseManual: operacionRecalculada.tarifaBaseManualCliente ?? null,
    };
    const valoresChofer: ValoresInformeOp = {
      ...this.valoresOpChofer.calcularValoresChofer(operacionRecalculada),
      tarifaBaseManual: operacionRecalculada.tarifaBaseManualChofer ?? null,
    };

    const valoresPropios = esLadoCliente ? valoresCliente : valoresChofer;
    const totalPropio = valoresPropios.total;

    // datosOperacion: la tarifaAplicada de cada lado sale de la operación
    // (0.3 — el recálculo por vigencia la re-apunta). En el gesto manual es
    // la misma que traía el InformeOp: la referencia no cambia después del
    // cierre, y el InformeOp la copió de la op al crearse.
    const informeEditado: ConId<InformeOpNuevo> = {
      ...entrada.informeEditado,
      valores: valoresPropios,
      datosOperacion: {
        ...entrada.informeEditado.datosOperacion,
        km: operacionRecalculada.km,
        observaciones: operacionRecalculada.observaciones,
        hojaRuta: operacionRecalculada.hojaRuta,
        tarifaAplicada: this.tarifaAplicadaDe(operacionRecalculada, ladoEditado),
      },
    };

    let contraparteResultado: ResultadoContraparteEdicion | null = null;

    if (contraparte) {
      if (contraparte.estado === 'activo') {
        const valoresContra = esLadoCliente ? valoresChofer : valoresCliente;
        const totalContra = valoresContra.total;

        const informeContraCompleto: ConId<InformeOpNuevo> = {
          ...contraparte,
          valores: valoresContra,
          datosOperacion: {
            ...contraparte.datosOperacion,
            km: operacionRecalculada.km,
            observaciones: operacionRecalculada.observaciones,
            hojaRuta: operacionRecalculada.hojaRuta,
            tarifaAplicada: this.tarifaAplicadaDe(operacionRecalculada, esLadoCliente ? 'chofer' : 'cliente'),
          },
          contraParte: { ...contraparte.contraParte, monto: totalPropio },
        };

        informeEditado.contraParte = { ...informeEditado.contraParte, monto: totalContra };
        contraparteResultado = {
          idInfOp: contraparte.idInfOp, sync: 'completo', informe: informeContraCompleto,
          idInfLiq: contraparte.idInfLiq, montoPrevio: contraparte.contraParte?.monto ?? 0,
        };

      } else if (contraparte.estado === 'proforma' || contraparte.estado === 'liquidado') {
        contraparteResultado = {
          idInfOp: contraparte.idInfOp,
          sync: 'soloMonto',
          informe: { contraParte: { monto: totalPropio } },
          idInfLiq: contraparte.idInfLiq,
          montoPrevio: contraparte.contraParte?.monto ?? 0,
        };
        // informeEditado.contraParte.monto queda igual — la contraparte no cambió su total.
      }
      // 'anulado' → contraparteResultado queda null, informeEditado.contraParte queda igual.
    }

    return {
      operacionVieja,
      operacion: operacionRecalculada,
      informeEditado,
      contraparte: contraparteResultado,
    };
  }

  private tarifaAplicadaDe(op: Operacion, lado: LadoEdicionInformeOp) {
    return lado === 'cliente' ? op.tarifaAplicadaCliente : op.tarifaAplicadaChofer;
  }
}
