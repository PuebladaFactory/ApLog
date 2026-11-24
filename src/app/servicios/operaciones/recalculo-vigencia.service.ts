import { Injectable } from '@angular/core';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion, Valores } from 'src/app/interfaces/operacion';
import { NivelTarifa } from 'src/app/interfaces/tarifa';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import {
  AlcanceRecalculo, AvisoRecalculo, ContraparteEnLiquidacion, LadoPlan, LadoRecalculo, MotivoExclusionRecalculo,
  OpExcluida, OpRecalculable, OpcionesEjecucionRecalculo, ResultadoRecalculoOp, ResumenTandaRecalculo,
} from 'src/app/interfaces/recalculo-vigencia';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { OperacionService } from 'src/app/servicios/operaciones/operacion.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { InformeLiqService } from 'src/app/servicios/informes-liq/informe-liq.service';
import { ComisionVentaConsultaService } from 'src/app/servicios/vendedores/comision-venta-consulta.service';
import { etiquetaOp } from 'src/app/shared/utils/cierre-op.util';
import {
  colaRecalculo, inconsistenciaInformesRecalculo, mensajeExclusionRecalculo, textoLogRecalculo,
} from 'src/app/shared/utils/recalculo-vigencia.util';

/** Una operación recalculable del alcance, con lo que hace falta para las
 *  lecturas de la segunda pasada (sólo cerradas). */
interface Candidata {
  item: OpRecalculable;
  ladosConservados: LadoRecalculo[];
}

/** Herramienta del recálculo por vigencia (frente vigencia de tarifas, bloque
 *  3; diseño: docs/disenos/vigencia-de-tarifas-y-recalculo.md, "Servicio de la
 *  herramienta"). Molde: CierreLoteService.
 *  - calcularAlcance: qué operaciones del rango quedan desalineadas con el
 *    linaje, sin escribir nada;
 *  - ejecutarTanda: las recalcula en serie, una llamada a
 *    OperacionService.recalcularPorVigencia por operación.
 *  **La herramienta no tiene reglas propias:** las reglas del recálculo viven
 *  en OperacionService.prepararRecalculo (y la de los InformeOp en
 *  inconsistenciaInformesRecalculo), que usa también el coordinador. Si el
 *  alcance necesitara una regla que esas no tienen, falta ahí, no acá.
 *  No puede vivir en servicios/tarifario/: OperacionService ya depende de
 *  ValoresTarifaService, y la herramienta en tarifario cerraría el ciclo. */
@Injectable({ providedIn: 'root' })
export class RecalculoVigenciaService {

  /** Tamaño de TANDA, no límite de la corrida (punto 4). Fijado por la medición del
   *  2026-11-24 (docs/disenos/vigencia-de-tarifas-y-recalculo.md, punto 4): 100 cerradas
   *  tardan unos 50 s. No subirlo: las cerradas del mismo mes escriben el mismo resumen y
   *  más escrituras por segundo empeoran la contención. Bajar a 50 es cambiar esta constante. */
  static readonly TAMANIO_TANDA = 100;

  /** Fallas seguidas que cortan la tanda: una es un accidente, tres son el
   *  entorno (red, permisos, contención). Mismo criterio que el lote. */
  static readonly FALLAS_CONSECUTIVAS_CORTE = 3;

  /** Diferencia de montos que cuenta como cambio (centavos). */
  private static readonly TOLERANCIA = 0.005;

  constructor(
    private operacionServ: OperacionService,
    private tarifario: TarifarioService,
    private db: DbFirestoreService,
    private informeOpServ: InformeOpService,
    private informeLiqServ: InformeLiqService,
    private comisionConsulta: ComisionVentaConsultaService,
  ) {}

  /** El alcance de alinear el linaje de `idVersion` desde su vigenciaDesde
   *  (0.2: alinea desde una fecha, no aplica una versión). Sin escrituras.
   *  Lecturas:
   *  - la consulta del rango: operaciones con fecha >= desde, sin tope
   *    (DbFirestoreService.consultarPorRango, como RecalculoResumenesService;
   *    no usa el listener por rango de OperacionService);
   *  - el plan por operación, en memoria (OperacionService.prepararRecalculo);
   *  - para las cerradas recalculables, una lectura agrupada de sus InformeOp
   *    (InformeOpService.obtenerPorOperaciones, de a 30 ids, como
   *    CierreLoteService.validar);
   *  - una lectura por InformeLiq de contraparte distinto, para el estado del
   *    aviso 'contraparteEnLiquidacion';
   *  - para las cerradas cuyo lado cliente cambia y tienen vendedores, una
   *    lectura agrupada de sus comisiones (aviso 'comisionLiquidada').
   *  Las abiertas y las cerradas salen ordenadas por fecha (y número). */
  async calcularAlcance(idVersion: string, nivel: NivelTarifa): Promise<AlcanceRecalculo> {
    const versionesLinaje = this.tarifario.getLinaje(idVersion, nivel);
    const version = versionesLinaje.find(v => v.idTarifa === idVersion);
    if (!version) throw new Error(`La tarifa ${idVersion} no está cargada: no se puede calcular el alcance.`);
    const idsLinaje = versionesLinaje.map(v => v.idTarifa);
    const linaje = this.operacionServ.linajeParaRecalculo(idsLinaje);
    const desde = String(version.vigenciaDesde).slice(0, 10);

    const ops: ConId<Operacion>[] = (await this.db.consultarPorRango<Operacion>('operaciones', 'fecha', desde, '9999-12-31'))
      .map(d => ({ ...d, idOperacion: d.id }));

    const abiertas: OpRecalculable[] = [];
    const cerradasPendientes: Candidata[] = [];
    const excluidas: OpExcluida[] = [];
    let eventualesConAcompaniante = 0;

    for (const op of ops) {
      if (nivel === 'general' && op.datosTarifaEventual !== null && op.acompaniante) eventualesConAcompaniante++;

      const prep = this.operacionServ.prepararRecalculo(op, linaje);
      if (prep.tipo === 'yaAlineada') continue;
      if (prep.tipo === 'excluida') {
        excluidas.push({ op, motivo: prep.motivo, mensaje: prep.mensaje });
        continue;
      }

      const lados: LadoPlan[] = prep.lados.map(lado => ({
        lado,
        refActual: (lado === 'cliente' ? op.tarifaAplicadaCliente : op.tarifaAplicadaChofer)!,
        refNueva: (lado === 'cliente' ? prep.editada.tarifaAplicadaCliente : prep.editada.tarifaAplicadaChofer)!,
        totalActual: this.totalDe(op.valoresNuevos, lado),
        totalNuevo: this.totalDe(prep.editada.valoresNuevos, lado),
      }));
      const avisos: AvisoRecalculo[] = [];
      // 0.5: el lado que no se recalcula conserva lo guardado; si en seco daría
      // otro número, se informa y no se escribe.
      if (prep.ladosConservados.some(l => this.difiere(this.totalDe(op.valoresNuevos, l), this.totalDe(prep.recalculado, l)))) {
        avisos.push('otroLadoDesfasado');
      }
      const item: OpRecalculable = { op, lados, avisos, contraparteEnLiquidacion: null };
      if (op.estado?.ciclo === 'cerrada') {
        cerradasPendientes.push({ item, ladosConservados: prep.ladosConservados });
      } else {
        abiertas.push(item);
      }
    }

    const cerradas = await this.completarCerradas(cerradasPendientes, excluidas);

    const porFecha = (a: OpRecalculable, b: OpRecalculable) =>
      a.op.fecha.localeCompare(b.op.fecha) || (a.op.numeroOperacion ?? 0) - (b.op.numeroOperacion ?? 0);
    const excluidasPorMotivo: Partial<Record<MotivoExclusionRecalculo, number>> = {};
    excluidas.forEach(e => { excluidasPorMotivo[e.motivo] = (excluidasPorMotivo[e.motivo] ?? 0) + 1; });

    return {
      idsLinaje,
      nombreTarifa: version.nombre,
      desde,
      abiertas: abiertas.sort(porFecha),
      cerradas: cerradas.sort(porFecha),
      excluidas,
      excluidasPorMotivo,
      eventualesConAcompaniante,
      leidas: ops.length,
    };
  }

  /** Segunda pasada sobre las cerradas recalculables: los InformeOp de los
   *  lados a recalcular tienen que estar como dicen las banderas
   *  (inconsistenciaInformesRecalculo, la misma regla que el coordinador), y
   *  los avisos que dependen de otros documentos. Mueve a `excluidas` las
   *  inconsistentes. */
  private async completarCerradas(pendientes: Candidata[], excluidas: OpExcluida[]): Promise<OpRecalculable[]> {
    if (pendientes.length === 0) return [];
    const informes = await this.informeOpServ.obtenerPorOperaciones(pendientes.map(c => c.item.op.idOperacion));
    const porId = new Map(informes.filter(i => i.estado !== 'anulado').map(i => [i.idInfOp, i] as const));

    const cerradas: OpRecalculable[] = [];
    const contraEnLiq = new Map<OpRecalculable, string>();
    const conComision: OpRecalculable[] = [];

    for (const { item, ladosConservados } of pendientes) {
      const op = item.op;
      const informesOp: Record<LadoRecalculo, ConId<InformeOpNuevo> | null> = {
        cliente: porId.get(op.informeOpCliente) ?? null,
        chofer: porId.get(op.informeOpChofer) ?? null,
      };
      const inconsistencia = inconsistenciaInformesRecalculo(item.lados.map(l => l.lado), informesOp);
      if (inconsistencia) {
        excluidas.push({ op, motivo: 'inconsistente', mensaje: mensajeExclusionRecalculo(etiquetaOp(op), 'inconsistente', inconsistencia) });
        continue;
      }
      // La contraparte de un lado recalculado es el lado conservado: si está en
      // un InformeLiq y el total recalculado cambia, se le actualiza el monto
      // espejo y el totalContraParte de ese informe (decisión 9).
      const cambiaAlgunTotal = item.lados.some(l => this.difiere(l.totalActual, l.totalNuevo));
      for (const lado of ladosConservados) {
        const contra = informesOp[lado];
        if (contra?.idInfLiq && cambiaAlgunTotal) contraEnLiq.set(item, contra.idInfLiq);
      }
      const cliente = item.lados.find(l => l.lado === 'cliente');
      if (cliente && this.difiere(cliente.totalActual, cliente.totalNuevo) && (op.cliente?.comisiones?.length ?? 0) > 0) {
        conComision.push(item);
      }
      cerradas.push(item);
    }

    const idsLiq = [...new Set(contraEnLiq.values())];
    const liqs = new Map((await Promise.all(idsLiq.map(id => this.informeLiqServ.obtenerPorId(id))))
      .filter(l => !!l).map(l => [l!.idInfLiq, l!] as const));
    contraEnLiq.forEach((idInfLiq, item) => {
      const liq = liqs.get(idInfLiq);
      item.avisos.push('contraparteEnLiquidacion');
      item.contraparteEnLiquidacion = {
        idInfLiq,
        numeroInterno: liq?.numeroInterno ?? null,
        estado: (liq?.estado ?? 'borrador') as ContraparteEnLiquidacion['estado'],
      };
    });

    if (conComision.length > 0) {
      const comisiones = await this.comisionConsulta.obtenerPorOperaciones(conComision.map(i => i.op.idOperacion));
      const liquidadas = new Set(comisiones
        .filter(c => !c.anulada && Math.abs(c.montoLiquidado ?? 0) >= RecalculoVigenciaService.TOLERANCIA)
        .map(c => c.idOperacion));
      conComision.filter(i => liquidadas.has(i.op.idOperacion)).forEach(i => i.avisos.push('comisionLiquidada'));
    }
    return cerradas;
  }

  /** Una tanda: las primeras TAMANIO_TANDA del alcance, en serie (abiertas
   *  primero, que sólo tocan su documento, después cerradas; cada grupo por
   *  fecha ascendente, como lo deja calcularAlcance). Una llamada a
   *  OperacionService.recalcularPorVigencia por operación: la herramienta no
   *  reimplementa ni rodea ninguna regla del coordinador.
   *  Detener se consulta antes de cada operación (la que está en curso
   *  termina). FALLAS_CONSECUTIVAS_CORTE fallas seguidas cortan; una
   *  recalculada reinicia la cuenta y 'yaAlineada' cuenta como omitida: no
   *  suma ni reinicia. Lo que no se procesó de la tanda queda 'sinProcesar';
   *  `quedan`, las del alcance que no entraron en la tanda. Para seguir, el
   *  panel vuelve a calcular el alcance (punto 4): lo hecho sale alineado. */
  async ejecutarTanda(alcance: AlcanceRecalculo, opciones: OpcionesEjecucionRecalculo): Promise<ResumenTandaRecalculo> {
    const cola = colaRecalculo(alcance).map(r => r.op);
    const tanda = cola.slice(0, RecalculoVigenciaService.TAMANIO_TANDA);
    const n = tanda.length;
    const msj = textoLogRecalculo(alcance.nombreTarifa, alcance.desde);
    const resultados: ResultadoRecalculoOp[] = [];
    let fin: ResumenTandaRecalculo['fin'] = 'completo';
    let fallasSeguidas = 0;

    for (let i = 0; i < n; i++) {
      if (opciones.detener()) {
        fin = 'detenido';
        break;
      }
      if (fallasSeguidas >= RecalculoVigenciaService.FALLAS_CONSECUTIVAS_CORTE) {
        fin = 'fallasConsecutivas';
        break;
      }

      const resultado = await this.procesar(tanda[i], alcance.idsLinaje, msj);
      if (resultado.estado === 'fallo') fallasSeguidas++;
      if (resultado.estado === 'recalculada') fallasSeguidas = 0;
      resultados.push(resultado);
      opciones.alAvanzar(i + 1, n, resultado);
    }

    // El corte se decide antes de la siguiente: si la tercera falla fue la
    // última de la tanda, la tanda igual terminó completa.
    for (let i = resultados.length; i < n; i++) {
      resultados.push({ op: tanda[i], estado: 'sinProcesar' });
    }
    return { resultados, fin, quedan: cola.length - n };
  }

  private async procesar(op: ConId<Operacion>, idsLinaje: string[], msj: string): Promise<ResultadoRecalculoOp> {
    try {
      const r = await this.operacionServ.recalcularPorVigencia(op.idOperacion, idsLinaje, msj);
      if (!r.exito) return { op, estado: 'fallo', mensaje: r.mensaje };
      return r.objeto === 'yaAlineada'
        ? { op, estado: 'omitida', motivoOmision: 'yaAlineada', mensaje: 'Ya estaba alineada.' }
        : { op, estado: 'recalculada' };
    } catch (e: unknown) {
      // recalcularPorVigencia devuelve Resultado en todos sus caminos; esto es defensa.
      return { op, estado: 'fallo', mensaje: e instanceof Error ? e.message : String(e) };
    }
  }

  private totalDe(valores: Valores | null | undefined, lado: LadoRecalculo): number {
    if (!valores) return 0;
    return lado === 'cliente' ? valores.cliente.aCobrar : valores.chofer.aPagar;
  }

  private difiere(a: number, b: number): boolean {
    return Math.abs(a - b) >= RecalculoVigenciaService.TOLERANCIA;
  }
}
