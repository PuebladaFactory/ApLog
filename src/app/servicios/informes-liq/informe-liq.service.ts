import { Injectable, inject } from '@angular/core';
import { Transaction } from '@angular/fire/firestore';
import { Observable, map } from 'rxjs';
import { ConId } from 'src/app/interfaces/conId';
import { Resultado } from 'src/app/interfaces/resultado';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { EstadoOp, Operacion } from 'src/app/interfaces/operacion';
import {
  DeclaracionFactura, DescuentoLiq, FacturaLiq, FacturaVinculada, InformeLiqNuevo, InformeLiqSnapshot, PeriodoLiq, ReversionLiq,
} from 'src/app/interfaces/informe-liq-nuevo';
import { StorageArchivosService } from 'src/app/servicios/storage-archivos/storage-archivos.service';
import {
  CargaManualComprobante, DatosQrAfip, claveComprobanteQr, claveDeFactura, datosDeCargaManual, decodificarQrAfip,
  descripcionTipoComprobante, etiquetaComprobante, facturaDesdeQr, facturaManual, facturaSinComprobante,
  listarDiscrepancias, numeroComprobante, totalFacturado, validarFacturaContraInforme,
} from 'src/app/shared/utils/factura-electronica.util';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { NumeradorService } from 'src/app/servicios/numerador/numerador.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { OperacionFactoryService } from 'src/app/servicios/operaciones/operacion-factory.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { nombreEntidadRef } from 'src/app/shared/utils/entidad-informe.util';
import { errorTotalLiq, estadoFinancieroDe } from 'src/app/shared/utils/finanzas.util';
import { esFechaNegocio } from 'src/app/shared/utils/fecha.util';
import { ResultadoEdicionInformeOp } from 'src/app/interfaces/edicion-informe-op';
import { InformeLiqFactoryService } from './informe-liq-factory.service';
import {
  CAMPOS_DE_LA_EDICION, camposQueDifieren, etiquetaOp, mensajeContraparteCambio, mensajeOperacionCambio,
  syncEsperadoContraparte, tomarDelInformeReleido,
} from 'src/app/shared/utils/cierre-op.util';

/** Lo que manda la UI para crear un InformeLiqNuevo (borrador o emitido).
 *  Solo ids de InformeOp: los datos se releen frescos dentro de la
 *  transacción — la copia en memoria de la pantalla no es fuente de verdad. */
export interface DatosLiquidacion {
  tipo: 'cliente' | 'chofer' | 'proveedor';
  idsInformesOp: string[];
  periodo: PeriodoLiq;
  descuentos: DescuentoLiq[];
  columnas: string[];
  observaciones: string;
  // G4: fecha de emisión ('YYYY-MM-DD') para cargar con fecha pasada
  // (generadores de demo; migración de históricos). La UI NO la manda:
  // sin ella = hoy. Con ella: fin del período ≤ fecha ≤ hoy.
  fechaEmision?: string;
}

export interface ResultadoLiquidacion {
  idInfLiq: string;
  numeroInterno: string | null;     // null si se creó un borrador
}

/** Campos editables de un InformeLiqNuevo (borrador o emitido). Período y
 *  composición NO son editables. Solo se aplican los que vienen definidos. */
export interface CambiosDatosLiq {
  descuentos?: DescuentoLiq[];
  observaciones?: string;
  columnas?: string[];
}

/** Lado de la operación que representa un InformeLiq — el proveedor usa el
 *  flag 'chofer' de EstadoOp (mismo criterio que el camino viejo). */
type Lado = 'cliente' | 'chofer';

/** Dueño de InformeLiqNuevo (colección `informesLiq`). Orquesta el ciclo de
 *  vida del informe de liquidación y las transiciones que arrastra sobre los
 *  InformeOp que lo componen, sus contrapartes y las Operaciones.
 *  Camino paralelo a LiquidacionService (modelo viejo, sin tocar).
 *  Finanzas no usa un agregado por entidad: los saldos viven en
 *  valoresFinancieros del informe y la cuenta se calcula al consultar
 *  (diseno-finanzas.md F2). */
@Injectable({ providedIn: 'root' })
export class InformeLiqService {

  private db = inject(DbFirestoreService);
  private factory = inject(InformeLiqFactoryService);
  private informeOpServ = inject(InformeOpService);
  private operacionFactory = inject(OperacionFactoryService);
  private numerador = inject(NumeradorService);
  private logRegistro = inject(LogRegistroService);
  private usuarioSesion = inject(UsuarioSesionService);
  private storageArchivos = inject(StorageArchivosService);

  private readonly COLECCION = 'informesLiq';
  private readonly COL_INFORMES_OP = 'informesOp';
  private readonly COL_OPERACIONES = 'operaciones';
  private readonly COL_SNAPSHOTS = 'informesLiqSnapshots';
  private readonly COL_FACTURAS = 'facturasVinculadas';

  /** Tope de InformeOp por liquidación: hasta 3 escrituras por InformeOp
   *  (InformeOp + Operación + contraparte) + InformeLiq + numerador + log
   *  deben entrar en el límite de 500 escrituras de una transacción. */
  static readonly MAX_INFORMES_OP = 150;

  // =====================================================================
  // LECTURAS
  // =====================================================================

  async obtenerPorId(idInfLiq: string): Promise<ConId<InformeLiqNuevo> | null> {
    const data = await this.db.getById<InformeLiqNuevo>(this.COLECCION, idInfLiq);
    return data ? { ...data, id: idInfLiq, idInfLiq } : null;
  }

  /** InformeOp vigentes del informe (link inverso idInfLiq). */
  obtenerInformesOp(idInfLiq: string): Promise<ConId<InformeOpNuevo>[]> {
    return this.informeOpServ.obtenerPorInformeLiq(idInfLiq);
  }

  /** InformeOp de un informe REVERTIDO, desde su copia congelada
   *  (informesLiqSnapshots/{idInfLiq}). null si no hay copia. Agrega `id`
   *  (= idInfOp) para que la UI los trate igual que los vivos. */
  async obtenerSnapshotInformesOp(idInfLiq: string): Promise<ConId<InformeOpNuevo>[] | null> {
    const snap = await this.db.getById<InformeLiqSnapshot>(this.COL_SNAPSHOTS, idInfLiq);
    if (!snap) return null;
    return snap.informesOp
      .map(inf => ({ ...inf, id: inf.idInfOp }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  }

  /** URL de descarga del PDF de la factura a partir del path guardado en
   *  facturaUrl (se resuelve al abrir: respeta la sesión y las reglas). */
  obtenerUrlFactura(path: string): Promise<string> {
    return this.storageArchivos.urlDescarga(path);
  }

  /** Borradores en vivo (todas las entidades y tipos), más recientes
   *  primero. Una sola igualdad (estado) → sin índice compuesto. */
  observarBorradores(): Observable<ConId<InformeLiqNuevo>[]> {
    return this.db.observarPorCampo<InformeLiqNuevo>(this.COLECCION, 'estado', 'borrador').pipe(
      map(items => items
        .map(i => ({ ...i, idInfLiq: i.id }))
        .sort((a, b) => b.fechaCreacion.localeCompare(a.fechaCreacion))),
    );
  }

  // =====================================================================
  // HELPERS DE ESCRITURA (síncronos, divididos por mecanismo)
  // =====================================================================

  /** Documento completo — alta (modo 'crear') o reemplazo. Strippea
   *  idInfLiq/id (factory.toFirestore). No commitea. */
  agregarEscrituraInformeLiqCompleto(
    escrituras: EscrituraBatch[],
    informe: InformeLiqNuevo,
    modo: 'crear' | 'reemplazar' = 'reemplazar',
  ): void {
    escrituras.push({ coleccion: this.COLECCION, id: informe.idInfLiq, data: this.factory.toFirestore(informe), modo });
  }

  /** Campos sueltos — notación de punto para anidados. No commitea. */
  agregarEscrituraInformeLiqParcial(escrituras: EscrituraBatch[], idInfLiq: string, campos: Record<string, any>): void {
    escrituras.push({ coleccion: this.COLECCION, id: idInfLiq, data: campos, modo: 'actualizar' });
  }

  /** Borrado físico — solo para borradores (eliminarBorrador). No commitea. */
  agregarEliminacionInformeLiq(escrituras: EscrituraBatch[], idInfLiq: string): void {
    escrituras.push({ coleccion: this.COLECCION, id: idInfLiq, data: null, modo: 'eliminar' });
  }

  /** Copia congelada de los InformeOp al revertir (doc id = idInfLiq).
   *  No commitea. */
  agregarEscrituraSnapshot(escrituras: EscrituraBatch[], idInfLiq: string, snapshot: InformeLiqSnapshot): void {
    escrituras.push({ coleccion: this.COL_SNAPSHOTS, id: idInfLiq, data: snapshot, modo: 'crear' });
  }

  // =====================================================================
  // ORQUESTADORES
  // =====================================================================

  /** Crea un InformeLiqNuevo en 'borrador' (ex proforma). InformeOp
   *  activo → proforma; contraparte bloqueada si el lado no es cliente;
   *  Operación estado.proforma.<lado> = true. Sin número interno. */
  crearBorrador(d: DatosLiquidacion): Promise<Resultado<ResultadoLiquidacion>> {
    return this.crearNuevo(d, 'borrador');
  }

  /** Crea un InformeLiqNuevo directamente 'emitido'. InformeOp activo →
   *  liquidado; Operación estado.liquidacion.<lado> = true (ciclo
   *  'liquidada' si el otro lado ya estaba liquidado). Reserva número
   *  interno dentro de la misma transacción. */
  emitir(d: DatosLiquidacion): Promise<Resultado<ResultadoLiquidacion>> {
    return this.crearNuevo(d, 'emitido');
  }

  /** Borrador → emitido sobre el MISMO documento. InformeOp proforma →
   *  liquidado (idInfLiq no cambia); contraparte desbloqueada; Operación
   *  proforma.<lado> = false, liquidacion.<lado> = true (+ ciclo). Reserva
   *  número interno. valoresFinancieros se recalcula desde valores.total
   *  (puede haber cambiado por edición del borrador). */
  async emitirBorrador(idInfLiq: string): Promise<Resultado<ResultadoLiquidacion>> {
    const fecha = toISODateString(new Date());
    try {
      const numeroInterno = await this.db.commitEnTransaccion<string>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const liq = await this.leerBorrador(tx, idInfLiq);
        const informes = await this.leerInformesOp(tx, liq.informesOp);
        this.validarInformesDelBorrador(informes, idInfLiq);
        const operaciones = await this.leerOperaciones(tx, informes);
        const { numeroInterno, escritura } = await this.numerador.leerProximoNumeroInterno(tx, liq.tipo);
        // — fin de lecturas —

        const valores = liq.valores;
        const errTotal = errorTotalLiq(valores.total);
        if (errTotal) throw new Error(errTotal);
        const vf = this.factory.recalcularValoresFinancieros(liq.valoresFinancieros, valores.total);

        escrituras.push(escritura);
        this.agregarEscrituraInformeLiqParcial(escrituras, idInfLiq, {
          estado: 'emitido',
          numeroInterno,
          fechaEmision: fecha,
          valoresFinancieros: vf,
          estadoFinanciero: estadoFinancieroDe(vf),
        });

        const lado = this.lado(liq.tipo);
        for (const inf of informes) {
          this.informeOpServ.agregarEscrituraInformeOpParcial(escrituras, inf.idInfOp, { estado: 'liquidado' });
          if (liq.tipo !== 'cliente' && inf.contraParte?.idInfOp) {
            this.informeOpServ.agregarEscrituraInformeOpParcial(escrituras, inf.contraParte.idInfOp, {
              bloqueadoPorContraparte: false,
            });
          }
          const op = operaciones.get(inf.idOperacion)!;
          this.operacionFactory.agregarEscrituraOperacionParcial(escrituras, inf.idOperacion, this.camposLiquidacion(op.estado, lado));
        }

        await this.logRegistro.agregarAlBatch(
          escrituras, 'EMITIR', this.COLECCION, idInfLiq,
          `Emisión de borrador — ${numeroInterno} — ${liq.tipo} ${nombreEntidadRef(liq.entidad)} — ${informes.length} InformeOp — ${this.factory.textoPeriodo(liq.periodo)}`,
          liq,
        );

        return { escrituras, resultado: numeroInterno };
      });

      return {
        exito: true,
        mensaje: `Liquidación ${numeroInterno} emitida correctamente.`,
        objeto: { idInfLiq, numeroInterno },
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'EMITIR', this.COLECCION, idInfLiq, `Error al emitir borrador ${idInfLiq}: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `Error al emitir el borrador: ${e?.message ?? e}` };
    }
  }

  /** Elimina un borrador (delete físico — nunca tuvo número ni efecto
   *  financiero; la traza queda en registroLog). InformeOp proforma → activo
   *  con idInfLiq = null; contraparte desbloqueada; Operación
   *  proforma.<lado> = false. */
  async eliminarBorrador(idInfLiq: string): Promise<Resultado<void>> {
    try {
      await this.db.commitEnTransaccion<void>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const liq = await this.leerBorrador(tx, idInfLiq);
        const informes = await this.leerInformesOp(tx, liq.informesOp);
        this.validarInformesDelBorrador(informes, idInfLiq);
        const operaciones = await this.leerOperaciones(tx, informes);
        // — fin de lecturas —

        const lado = this.lado(liq.tipo);
        for (const inf of informes) {
          this.informeOpServ.agregarEscrituraInformeOpParcial(escrituras, inf.idInfOp, {
            estado: 'activo',
            idInfLiq: null,
          });
          if (liq.tipo !== 'cliente' && inf.contraParte?.idInfOp) {
            this.informeOpServ.agregarEscrituraInformeOpParcial(escrituras, inf.contraParte.idInfOp, {
              bloqueadoPorContraparte: false,
            });
          }
          if (!operaciones.has(inf.idOperacion)) {
            throw new Error(`Operación ${inf.idOperacion} no encontrada.`);
          }
          this.operacionFactory.agregarEscrituraOperacionParcial(escrituras, inf.idOperacion, {
            [`estado.proforma.${lado}`]: false,
          });
        }

        this.agregarEliminacionInformeLiq(escrituras, idInfLiq);
        await this.logRegistro.agregarAlBatch(
          escrituras, 'BAJA', this.COLECCION, idInfLiq,
          `Eliminación de borrador — ${liq.tipo} ${nombreEntidadRef(liq.entidad)} — ${informes.length} InformeOp — ${this.factory.textoPeriodo(liq.periodo)}`,
        );

        return { escrituras, resultado: undefined };
      });

      return { exito: true, mensaje: 'Borrador eliminado correctamente.' };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'BAJA', this.COLECCION, idInfLiq, `Error al eliminar borrador ${idInfLiq}: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `Error al eliminar el borrador: ${e?.message ?? e}` };
    }
  }

  /** Edita descuentos / observaciones / columnas de un InformeLiq en
   *  'borrador' o 'emitido'. Una transacción: relee el informe.
   *   - descuentos → valores (descuentoTotal, total) y
   *     valoresFinancieros (sin pisar lo imputado).
   *   - CF-8: el total no puede quedar negativo.
   *  Log EDITAR con diff. */
  async editarDatos(idInfLiq: string, cambios: CambiosDatosLiq): Promise<Resultado<void>> {
    try {
      const huboCambios = await this.db.commitEnTransaccion<boolean>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const data = await this.db.leerEnTransaccion<InformeLiqNuevo>(tx, this.COLECCION, idInfLiq);
        if (!data) throw new Error(`No existe el informe de liquidación ${idInfLiq}.`);
        if (data.estado !== 'borrador' && data.estado !== 'emitido') {
          throw new Error(`El informe está en estado '${data.estado}' y no se puede editar.`);
        }
        const liq: ConId<InformeLiqNuevo> = { ...data, id: idInfLiq, idInfLiq };
        // — fin de lecturas —

        const campos: Record<string, any> = {};
        const emitido = liq.estado === 'emitido';

        if (cambios.descuentos !== undefined) {
          const descuentos = cambios.descuentos;
          const valores = this.factory.recalcularTotal(liq.valores, descuentos);
          const errTotal = errorTotalLiq(valores.total);
          if (errTotal) throw new Error(errTotal);
          const vf = this.factory.recalcularValoresFinancieros(liq.valoresFinancieros, valores.total);

          campos['descuentos'] = descuentos.map(d => ({ concepto: d.concepto, valor: d.valor }));
          campos['valores.descuentoTotal'] = valores.descuentoTotal;
          campos['valores.total'] = valores.total;
          campos['valoresFinancieros'] = vf;
          if (emitido) campos['estadoFinanciero'] = estadoFinancieroDe(vf, liq.estadoFinanciero);
        }
        if (cambios.observaciones !== undefined) campos['observaciones'] = cambios.observaciones;
        if (cambios.columnas !== undefined) campos['columnas'] = [...cambios.columnas];

        if (Object.keys(campos).length === 0) return { escrituras: [], resultado: false };

        this.agregarEscrituraInformeLiqParcial(escrituras, idInfLiq, campos);
        const { id, idInfLiq: _omit, ...anterior } = liq as any;
        await this.logRegistro.agregarAlBatch(
          escrituras, 'EDITAR', this.COLECCION, idInfLiq,
          `Edición de datos del informe de liquidación — ${liq.tipo} ${nombreEntidadRef(liq.entidad)}`,
          anterior,
        );
        return { escrituras, resultado: true };
      });
      return { exito: true, mensaje: huboCambios ? 'Informe actualizado correctamente.' : 'Sin cambios.' };
    } catch (e: any) {
      await this.logRegistro.registrarError('EDITAR', this.COLECCION, idInfLiq, `Error al editar datos: ${e?.message ?? e}`);
      return { exito: false, mensaje: `Error al guardar: ${e?.message ?? e}` };
    }
  }

  /** Edita un InformeOp que está DENTRO de un InformeLiq ('proforma' o
   *  'liquidado'), en una transacción
   *  (docs/disenos/editar-informe-op-en-liquidacion.md, §3).
   *
   *  Relee cuatro documentos (EIL-2): el InformeOp editado, el InformeLiq —con
   *  el idInfLiq de la COPIA del editor, que es la liquidación que el detalle
   *  mostraba; con el del releído, G2 sería una tautología—, la Operación y la
   *  contraparte. Decide con rechazoEdicionEnLiquidacion sobre lo releído
   *  (EIL-4); un rechazo vuelve como Resultado con el texto tal cual, sin
   *  escribir nada.
   *
   *  Escribe con InformeOpService.armarEscriturasEdicion (Operación parcial,
   *  InformeOp, contraparte, logs por pieza, resúmenes, comisiones y el
   *  increment del totalContraParte del InformeLiq de la contraparte), con:
   *   - `anteriores` releídos, siempre (EIL-3): sin ellos agregarAlBatch lee
   *     con getById, fuera de la transacción, sin que nada avise;
   *   - estado, idInfLiq y bloqueadoPorContraparte de los dos InformeOp
   *     tomados del releído (EIL-5, tomarDelInformeReleido): el armador los
   *     escribe enteros, y la copia del editor puede tenerlos viejos.
   *  Y suma el InformeLiq propio por valor ABSOLUTO sobre el releído (EIL-10):
   *  los cuatro totales base y el totalContraParte propio más el delta
   *  editado − InformeOp releído, el total con sus descuentos y
   *  valoresFinancieros sin pisar lo imputado; con la liquidación 'emitido',
   *  también estadoFinanciero (EIL-8: en borrador es un literal, lo deriva
   *  emitirBorrador). Todo rechazo pasa por registrarError, una vez, afuera
   *  de la transacción (adentro dejaría una entrada por reintento). */
  async editarInformeOp(
    resultado: ResultadoEdicionInformeOp,
    msj: string = 'Edición de InformeOp en liquidación',
  ): Promise<Resultado<void>> {
    const editado = resultado.informeEditado;
    const idInfOp = editado.idInfOp;

    try {
      const rechazo = await this.db.commitEnTransaccion<string | null>(async (tx) => {
        // — Lecturas (EIL-2), todas en la transacción —
        const infActual = await this.informeOpServ.leerEnTransaccion(tx, idInfOp);
        const idLiqAncla = editado.idInfLiq;
        const liqLeida = idLiqAncla
          ? await this.db.leerEnTransaccion<InformeLiqNuevo>(tx, this.COLECCION, idLiqAncla)
          : null;
        const liq: ConId<InformeLiqNuevo> | null = liqLeida && idLiqAncla
          ? { ...liqLeida, id: idLiqAncla, idInfLiq: idLiqAncla }
          : null;
        const idOperacion = resultado.operacionVieja.idOperacion;
        const opLeida = await this.db.leerEnTransaccion<Operacion>(tx, 'operaciones', idOperacion);
        const actual: Operacion | null = opLeida ? { ...opLeida, idOperacion } : null;
        const idContra = editado.contraParte?.idInfOp;
        const contraActual = idContra ? await this.informeOpServ.leerEnTransaccion(tx, idContra) : null;
        // — fin de lecturas —

        const motivo = this.rechazoEdicionEnLiquidacion(resultado, infActual, liq, actual, contraActual);
        if (motivo) return { escrituras: [], resultado: motivo };
        // Después de las guardas, los tres existen.
        const infRel = infActual!;
        const liqRel = liq!;
        const opRel = actual!;

        // EIL-5: lo que el editor no posee, del releído. La contraparte en
        // 'completo' también se escribe entera; en 'soloMonto', sólo su monto
        // y el delta del InformeLiq de la contraparte (conContraparteReleida).
        const contraparte = resultado.contraparte;
        const conReleidos: ResultadoEdicionInformeOp = {
          ...resultado,
          informeEditado: tomarDelInformeReleido(editado, infRel),
          contraparte: contraparte?.sync === 'completo' && contraActual
            ? { ...contraparte, informe: tomarDelInformeReleido(contraparte.informe as ConId<InformeOpNuevo>, contraActual) }
            : contraparte,
        };
        const escrituras = await this.informeOpServ.armarEscriturasEdicion(
          contraparte?.sync === 'soloMonto' ? this.informeOpServ.conContraparteReleida(conReleidos, contraActual) : conReleidos,
          msj, 'porPieza',
          { operacion: opRel, informeEditado: infRel, contraparte: contraActual },
        );

        // — InformeLiq propio: absoluto sobre el releído (EIL-10) —
        const d = {
          tarifaBase: (editado.valores.tarifaBase ?? 0) - (infRel.valores.tarifaBase ?? 0),
          acompaniante: (editado.valores.acompaniante ?? 0) - (infRel.valores.acompaniante ?? 0),
          kmMonto: (editado.valores.kmMonto ?? 0) - (infRel.valores.kmMonto ?? 0),
          adExtra: (editado.valores.adExtra ?? 0) - (infRel.valores.adExtra ?? 0),
          contraParte: (editado.contraParte?.monto ?? 0) - (infRel.contraParte?.monto ?? 0),
        };
        const valores = this.factory.recalcularTotal({
          ...liqRel.valores,
          totalTarifaBase: liqRel.valores.totalTarifaBase + d.tarifaBase,
          totalAcompaniante: liqRel.valores.totalAcompaniante + d.acompaniante,
          totalKmMonto: liqRel.valores.totalKmMonto + d.kmMonto,
          totalAdExtra: liqRel.valores.totalAdExtra + d.adExtra,
          totalContraParte: liqRel.valores.totalContraParte + d.contraParte,
        }, liqRel.descuentos);
        const errTotal = errorTotalLiq(valores.total);
        if (errTotal) return { escrituras: [], resultado: errTotal };
        const vf = this.factory.recalcularValoresFinancieros(liqRel.valoresFinancieros, valores.total);

        const campos: Record<string, unknown> = {
          'valores.totalTarifaBase': valores.totalTarifaBase,
          'valores.totalAcompaniante': valores.totalAcompaniante,
          'valores.totalKmMonto': valores.totalKmMonto,
          'valores.totalAdExtra': valores.totalAdExtra,
          'valores.total': valores.total,
          'valores.totalContraParte': valores.totalContraParte,
          'valoresFinancieros.total': vf.total,
          'valoresFinancieros.saldo': vf.saldo,
        };
        // EIL-8: estadoFinanciero es derivado sólo a partir de 'emitido'.
        if (liqRel.estado === 'emitido') campos['estadoFinanciero'] = estadoFinancieroDe(vf, liqRel.estadoFinanciero);
        this.agregarEscrituraInformeLiqParcial(escrituras, liqRel.idInfLiq, campos);
        const { id: _i1, idInfLiq: _l1, ...anteriorLiq } = liqRel as any;
        await this.logRegistro.agregarAlBatch(
          escrituras, 'EDITAR', this.COLECCION, liqRel.idInfLiq,
          `Recálculo por edición del informe ${idInfOp} — ${liqRel.tipo} ${nombreEntidadRef(liqRel.entidad)}`,
          anteriorLiq,
        );
        return { escrituras, resultado: null };
      });

      if (rechazo) {
        await this.logRegistro.registrarError(
          'EDITAR', 'informesOp', idInfOp, `Edición de InformeOp en liquidación rechazada: ${rechazo}`,
        );
        return { exito: false, mensaje: rechazo };
      }
      return { exito: true, mensaje: 'Informe editado y liquidación recalculada correctamente.' };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'EDITAR', 'informesOp', idInfOp, `Error al editar InformeOp en liquidación: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `Error al guardar la edición: ${e?.message ?? e}` };
    }
  }

  /** Guardas de editarInformeOp sobre lo releído (EIL-4, EIL-6), en este
   *  orden: G1 → G2 → G3 → G4 → G5. Devuelve el texto del rechazo (EIL-7) o
   *  null. Un solo método a propósito: un solo blanco para la mutación.
   *  No se portan de InformeOpService.rechazoEdicion R1 (la operación puede
   *  estar 'liquidada'), R4a/R4b (complemento exacto de este gesto) ni R4c
   *  (la bandera puede estar en true dentro de una liquidación). */
  private rechazoEdicionEnLiquidacion(
    resultado: ResultadoEdicionInformeOp,
    infActual: InformeOpNuevo | null,
    liq: ConId<InformeLiqNuevo> | null,
    actual: Operacion | null,
    contraActual: InformeOpNuevo | null,
  ): string | null {
    const { informeEditado, operacionVieja, contraparte } = resultado;

    // G1 — inexistente: inconsistencia de datos, no carrera (nada elimina un InformeOp).
    if (!infActual) return `El informe de operación ${informeEditado.idInfOp} ya no existe. No se guardó nada.`;
    // G1 — sigue dentro de una liquidación.
    if (infActual.estado !== 'proforma' && infActual.estado !== 'liquidado') {
      return `El informe de operación salió de la liquidación mientras lo editabas (ahora está '${infActual.estado}'), ` +
        'así que no se guardó nada. Editalo desde el listado de informes.';
    }
    // G2 — sigue en la liquidación del ancla. Antes que G3: si se fue a otra
    // y la del ancla quedó 'revertido', el mensaje útil es éste.
    if (infActual.idInfLiq !== informeEditado.idInfLiq) {
      return 'El informe de operación pasó a otra liquidación mientras lo editabas, así que no se guardó nada. ' +
        'Volvé a abrirlo desde la liquidación nueva.';
    }
    // G3 — inexistente: inconsistencia (eliminarBorrador libera sus InformeOp: lo agarra G1).
    if (!liq) return `No existe el informe de liquidación ${informeEditado.idInfLiq}.`;
    // G3 — sigue en 'borrador' o 'emitido'. Arregla el síntoma 1.
    if (liq.estado === 'facturado') {
      return `La liquidación ${liq.numeroInterno} se facturó mientras editabas el informe, así que no se guardó nada. ` +
        'Para corregir el informe hay que desvincular la factura primero.';
    }
    if (liq.estado !== 'borrador' && liq.estado !== 'emitido') {
      return `La liquidación ${liq.numeroInterno} pasó a '${liq.estado}' mientras editabas el informe, así que no se guardó nada.`;
    }
    // G4 — la operación no cambió (R2 de rechazoEdicion). Inexistente:
    // inconsistencia, con el texto de InformeOpService.editar más el "No se
    // guardó nada." de sus hermanos.
    if (!actual) return `La operación ${etiquetaOp(operacionVieja)} ya no existe. No se guardó nada.`;
    const distintos = camposQueDifieren(operacionVieja, actual, CAMPOS_DE_LA_EDICION);
    if (distintos.length > 0) return mensajeOperacionCambio(actual, distintos);
    // G5 — el modo de escritura de la contraparte sigue correspondiendo a su estado.
    const syncResultado = contraparte?.sync ?? null;
    if (syncEsperadoContraparte(contraActual) !== syncResultado) {
      return mensajeContraparteCambio(informeEditado.contraParte?.idInfOp, syncResultado, contraActual);
    }
    return null;
  }

  /** Revierte un InformeLiq EMITIDO (gesto de Facturación). Transacción:
   *  relee el informe (debe seguir 'emitido', sin nada cobrado ni ajustado), sus
   *  InformeOp (deben estar 'liquidado' y apuntar a este informe) y las
   *  Operaciones. Escribe:
   *   - InformeLiq: estado 'revertido' + reversion {motivo, usuario, fecha}.
   *     Conserva número, valores y composición (registro histórico).
   *   - Copia congelada de los InformeOp (informesLiqSnapshots/{idInfLiq}).
   *   - InformeOp (este lado): liquidado → activo, idInfLiq = null.
   *   - Operación: liquidacion.<lado> = false; ciclo 'liquidada' → 'cerrada'.
   *  La contraparte no cambia. Un log REVERTIR con diff. No toca
   *  movimientosFin. valoresFinancieros queda con el saldo igual al total
   *  (valoresFinancierosRevertido).
   *  Presupuesto: 2 por InformeOp + informe + copia + log (≤ 303). */
  async revertirEmitido(idInfLiq: string, motivo: string): Promise<Resultado<void>> {
    const motivoLimpio = (motivo ?? '').trim();
    if (!motivoLimpio) return { exito: false, mensaje: 'El motivo de la reversión es obligatorio.' };

    // Afuera del callback (puede reintentarse y tiene que ser puro).
    const reversion: ReversionLiq = {
      motivo: motivoLimpio,
      usuario: this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido',
      fecha: new Date().toISOString(),
    };

    try {
      const numero = await this.db.commitEnTransaccion<string | null>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const liq = await this.leerEmitido(tx, idInfLiq);
        if ((liq.valoresFinancieros?.totalCobrado ?? 0) !== 0) {
          throw new Error(
            `La liquidación ${liq.numeroInterno} tiene importes cobrados/pagados imputados: no se puede revertir.`,
          );
        }
        // Guarda DEFENSIVA: hoy es inalcanzable. Un ajuste solo se imputa a un
        // informe 'facturado' (validarDocumentoImputable en registrarAjuste) y la
        // única salida de 'facturado' (desvincularFactura) ya exige
        // totalAjustado === 0, así que un emitido no puede tener ajustes. Va igual
        // porque si ese invariante se rompe el daño no tiene vuelta: anular()
        // exige 'facturado', y un ajuste sobre un revertido no lo quita ningún
        // camino.
        if ((liq.valoresFinancieros?.totalAjustado ?? 0) !== 0) {
          throw new Error(
            `La liquidación ${liq.numeroInterno} tiene ajustes de Finanzas imputados: anulalos antes de revertir.`,
          );
        }
        const informes = await this.leerInformesOp(tx, liq.informesOp);
        this.validarInformesDelEmitido(informes, idInfLiq);
        const operaciones = await this.leerOperaciones(tx, informes);
        // — fin de lecturas —

        const vf = this.factory.valoresFinancierosRevertido(liq.valoresFinancieros, liq.valores.total);
        this.agregarEscrituraInformeLiqParcial(escrituras, idInfLiq, {
          estado: 'revertido',
          reversion,
          valoresFinancieros: vf,
          estadoFinanciero: estadoFinancieroDe(vf, liq.estadoFinanciero),
        });
        this.agregarEscrituraSnapshot(escrituras, idInfLiq, {
          fecha: reversion.fecha,
          informesOp: informes.map(({ id, ...inf }) => inf as InformeOpNuevo),
        });

        const lado = this.lado(liq.tipo);
        for (const inf of informes) {
          this.informeOpServ.agregarEscrituraInformeOpParcial(escrituras, inf.idInfOp, {
            estado: 'activo',
            idInfLiq: null,
          });
          const op = operaciones.get(inf.idOperacion)!;
          this.operacionFactory.agregarEscrituraOperacionParcial(
            escrituras, inf.idOperacion, this.camposReversion(op.estado, lado),
          );
        }

        const { id: _i, idInfLiq: _l, ...anterior } = liq as any;
        await this.logRegistro.agregarAlBatch(
          escrituras, 'REVERTIR', this.COLECCION, idInfLiq,
          `Reversión de liquidación ${liq.numeroInterno} — ${liq.tipo} ${nombreEntidadRef(liq.entidad)} — ` +
          `${informes.length} InformeOp vuelven a 'activo' — ${this.factory.textoPeriodo(liq.periodo)} — motivo: ${motivoLimpio}`,
          anterior,
        );

        return { escrituras, resultado: liq.numeroInterno };
      });

      return {
        exito: true,
        mensaje: `Liquidación ${numero} revertida. Sus informes vuelven a estar disponibles para liquidar.`,
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'REVERTIR', this.COLECCION, idInfLiq, `Error al revertir ${idInfLiq}: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `Error al revertir la liquidación: ${e?.message ?? e}` };
    }
  }

  /** Vincula la factura electrónica (PDF con QR de AFIP) a un InformeLiq
   *  EMITIDO → 'facturado' (gesto de Facturación). Decodifica el QR (puro) y
   *  sigue el camino común de `vincularComprobante`. La validación (importe,
   *  CUIT, tipo) se recalcula con el informe fresco y la `declaracion` del
   *  usuario, y queda en factura.validacion; confirmar discrepancias es
   *  responsabilidad de la UI, antes de llamar (D8). La declaración es
   *  obligatoria (DeclaracionFactura).
   *  TODO Finanzas: 'facturado' es el estado que habilita cobros/pagos. */
  async vincularFactura(
    idInfLiq: string,
    archivo: File,
    textoQr: string,
    declaracion: DeclaracionFactura,
  ): Promise<Resultado<void>> {
    let qr: DatosQrAfip;
    try {
      qr = decodificarQrAfip(textoQr);
    } catch (e: any) {
      return { exito: false, mensaje: e?.message ?? String(e) };
    }
    return this.vincularComprobante(idInfLiq, {
      archivo,
      clave: claveComprobanteQr(qr),
      comprobante: `${descripcionTipoComprobante(qr.tipoCmp)} ${numeroComprobante({ puntoVenta: qr.ptoVta, numero: qr.nroCmp })}`,
      armarFactura: (liq, vinculadaPor, fechaVinculacion) => facturaDesdeQr(
        qr, textoQr, declaracion, validarFacturaContraInforme(qr, liq, declaracion), liq.valores.total,
        vinculadaPor, fechaVinculacion,
      ),
    });
  }

  /** Vincula una factura que existe en papel pero cuyo QR no se pudo leer:
   *  los datos se tipean (D9, frente tipos de factura B6). Mismo camino que el
   *  QR —PDF a Storage, validación con la declaración, índice de unicidad—, con
   *  `origen: 'manual'` y `qrData: ''`. La carga se revalida acá
   *  (`datosDeCargaManual`): no se confía en el formulario. La validación es
   *  autodeclarada (TF-8). */
  async vincularFacturaManual(
    idInfLiq: string,
    archivo: File,
    carga: CargaManualComprobante,
    declaracion: DeclaracionFactura,
  ): Promise<Resultado<void>> {
    let datos: DatosQrAfip;
    try {
      datos = datosDeCargaManual(carga);
    } catch (e: any) {
      return { exito: false, mensaje: e?.message ?? String(e) };
    }
    return this.vincularComprobante(idInfLiq, {
      archivo,
      // Escribe el índice como el QR: sin él, la misma factura de papel se
      // vincularía dos veces. La clave es la que daría su QR.
      clave: claveComprobanteQr(datos),
      comprobante: `${descripcionTipoComprobante(datos.tipoCmp)} ${numeroComprobante({ puntoVenta: datos.ptoVta, numero: datos.nroCmp })} (cargada a mano)`,
      armarFactura: (liq, vinculadaPor, fechaVinculacion) => facturaManual(
        datos, declaracion, validarFacturaContraInforme(datos, liq, declaracion), liq.valores.total,
        vinculadaPor, fechaVinculacion,
      ),
    });
  }

  /** Factura un InformeLiq EMITIDO sin comprobante (TF-9): la liquidación en
   *  negro. Queda 'facturado' —cerrado para Finanzas (TF-10)— con el miembro
   *  'sinComprobante': sin PDF y sin documento de unicidad (no hay clave), con
   *  `fecha` = `fechaEmision` (TF-11) e importe = la base. */
  async facturarSinComprobante(idInfLiq: string): Promise<Resultado<void>> {
    return this.vincularComprobante(idInfLiq, {
      archivo: null,
      clave: null,
      comprobante: 'Sin comprobante',
      armarFactura: (liq, vinculadaPor, fechaVinculacion) => facturaSinComprobante(liq, vinculadaPor, fechaVinculacion),
    });
  }

  /** El camino común de los tres gestos de facturar un emitido.
   *  1. Pre-chequeos con lecturas sueltas (informe 'emitido', comprobante no
   *     vinculado si hay clave): sólo para no subir un PDF que se va a rechazar.
   *  2. Sube el PDF a Storage (facturas/{idInfLiq}/…), si hay archivo —
   *     reversible primero.
   *  3. Transacción: relee el informe (sigue 'emitido') y, si hay clave,
   *     facturasVinculadas/{clave} (unicidad atómica); arma la factura con el
   *     informe fresco; escribe informe (estado, factura, facturaUrl = PATH o
   *     null, y el total facturado en valoresFinancieros — TF-6), crea el doc
   *     de unicidad si hay clave, y un log FACTURAR con diff.
   *  4. Si la transacción falla, borra el PDF subido (best-effort). */
  private async vincularComprobante(idInfLiq: string, p: {
    archivo: File | null;
    clave: string | null;
    comprobante: string;
    armarFactura: (liq: ConId<InformeLiqNuevo>, vinculadaPor: string, fechaVinculacion: string) => FacturaLiq;
  }): Promise<Resultado<void>> {
    const { archivo, clave, comprobante } = p;

    // 1. Pre-chequeos (no protegidos: la regla real es la de la transacción)
    const previo = await this.obtenerPorId(idInfLiq);
    if (!previo) return { exito: false, mensaje: `No existe el informe de liquidación ${idInfLiq}.` };
    if (previo.estado !== 'emitido') {
      return { exito: false, mensaje: `El informe está en estado '${previo.estado}': solo se factura un informe emitido.` };
    }
    if (clave !== null) {
      const yaVinculada = await this.db.getById<FacturaVinculada>(this.COL_FACTURAS, clave);
      if (yaVinculada) {
        return {
          exito: false,
          mensaje: `El comprobante ${comprobante} ya está vinculado a la liquidación ${yaVinculada.numeroInterno ?? yaVinculada.idInfLiq}.`,
        };
      }
    }

    // Fuera del callback de la transacción (puede reintentarse y tiene que ser puro).
    const vinculadaPor = this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido';
    const fechaVinculacion = new Date().toISOString();

    // 2. PDF a Storage (sin comprobante no hay PDF)
    let path: string | null = null;
    if (archivo) {
      try {
        path = await this.storageArchivos.subirYObtenerPath(archivo, `facturas/${idInfLiq}`);
      } catch (e: any) {
        return { exito: false, mensaje: `No se pudo subir el PDF de la factura: ${e?.message ?? e}` };
      }
    }

    // 3. Transacción
    try {
      const numero = await this.db.commitEnTransaccion<string | null>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const liq = await this.leerEmitido(tx, idInfLiq);
        if (clave !== null) {
          const vinculada = await this.db.leerEnTransaccion<FacturaVinculada>(tx, this.COL_FACTURAS, clave);
          if (vinculada) {
            throw new Error(
              `El comprobante ${comprobante} ya está vinculado a la liquidación ${vinculada.numeroInterno ?? vinculada.idInfLiq}.`,
            );
          }
        }
        // — fin de lecturas —

        const factura = p.armarFactura(liq, vinculadaPor, fechaVinculacion);
        // TF-6: valoresFinancieros.total pasa a ser el total facturado (base +
        // Σ impuestos), sin pisar lo imputado; valores.total sigue siendo la base.
        // estadoFinanciero no se escribe, a propósito: vincular y desvincular no
        // lo administran (B5a del frente tipos de factura lo sacó de acá). Lo
        // derivan los gestos que mueven el total de un emitido: editarDatos y
        // editarInformeOp (EIL-8 de docs/disenos/editar-informe-op-en-liquidacion.md).
        const vf = this.factory.recalcularValoresFinancieros(liq.valoresFinancieros, totalFacturado(factura.fiscal));

        this.agregarEscrituraInformeLiqParcial(escrituras, idInfLiq, {
          estado: 'facturado',
          factura,
          facturaUrl: path,
          valoresFinancieros: vf,
        });
        if (clave !== null) {
          const indice: FacturaVinculada = { idInfLiq, numeroInterno: liq.numeroInterno, fechaVinculacion };
          escrituras.push({ coleccion: this.COL_FACTURAS, id: clave, data: indice, modo: 'crear' });
        }

        const discrepancias = listarDiscrepancias(factura.validacion);
        const que = factura.origen === 'sinComprobante'
          ? `Liquidación ${liq.numeroInterno} facturada sin comprobante`
          : `Factura ${comprobante} vinculada a la liquidación ${liq.numeroInterno}`;
        const { id: _i, idInfLiq: _l, ...anterior } = liq as any;
        await this.logRegistro.agregarAlBatch(
          escrituras, 'FACTURAR', this.COLECCION, idInfLiq,
          `${que} — ${liq.tipo} ${nombreEntidadRef(liq.entidad)}` +
          (discrepancias.length > 0 ? ` — vinculada con discrepancias (${discrepancias.join(', ')})` : ''),
          anterior,
        );

        return { escrituras, resultado: liq.numeroInterno };
      });

      return {
        exito: true,
        mensaje: clave === null && !archivo
          ? `La liquidación ${numero} pasó a facturada, sin comprobante.`
          : `Factura ${comprobante} vinculada. La liquidación ${numero} pasó a facturada.`,
      };
    } catch (e: any) {
      // 4. Compensación: el PDF subido queda huérfano si la transacción falla.
      if (path !== null) {
        try {
          await this.storageArchivos.eliminarPorUrl(path);
        } catch {
          // best-effort
        }
      }
      await this.logRegistro.registrarError(
        'FACTURAR', this.COLECCION, idInfLiq, `Error al facturar ${idInfLiq} (${comprobante}): ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `Error al vincular la factura: ${e?.message ?? e}` };
    }
  }

  /** Desvincula la factura de un InformeLiq FACTURADO → vuelve a 'emitido'
   *  (gesto de Facturación). Transacción: relee el informe (sigue
   *  'facturado', sin nada cobrado — D3); limpia factura y facturaUrl,
   *  devuelve valoresFinancieros.total a la base (revierte TF-6) y borra el
   *  doc de unicidad (el comprobante queda libre para vincularse bien). El PDF se CONSERVA en Storage (D18): su path queda en el diff
   *  del log DESVINCULAR. Motivo obligatorio (va en el detalle del log). */
  async desvincularFactura(idInfLiq: string, motivo: string): Promise<Resultado<void>> {
    const motivoLimpio = (motivo ?? '').trim();
    if (!motivoLimpio) return { exito: false, mensaje: 'El motivo de la desvinculación es obligatorio.' };

    try {
      const numero = await this.db.commitEnTransaccion<string | null>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const liq = await this.leerFacturado(tx, idInfLiq);
        if ((liq.valoresFinancieros?.totalCobrado ?? 0) !== 0) {
          throw new Error(
            `La liquidación ${liq.numeroInterno} tiene importes cobrados/pagados imputados: no se puede desvincular la factura.`,
          );
        }
        // F7a: un ajuste (incobrable, bonificación…) también ata el informe a
        // Finanzas: primero se anula el ajuste.
        if ((liq.valoresFinancieros?.totalAjustado ?? 0) !== 0) {
          throw new Error(
            `La liquidación ${liq.numeroInterno} tiene ajustes de Finanzas imputados: anulalos antes de desvincular la factura.`,
          );
        }
        if (!liq.factura) {
          throw new Error(`Inconsistencia: la liquidación ${liq.numeroInterno} está facturada pero no tiene factura.`);
        }
        // — fin de lecturas —

        // TF-8: un 'sinComprobante' no tiene clave ni documento de unicidad,
        // así que no hay índice que borrar. 'manual' sí lo tiene (B6).
        const clave = claveDeFactura(liq.factura);
        const comprobante = etiquetaComprobante(liq.factura);

        // Revierte TF-6: sin factura, lo que se debe es la base. Igual que al
        // vincular, estadoFinanciero no se escribe.
        const vf = this.factory.recalcularValoresFinancieros(liq.valoresFinancieros, liq.valores.total);

        this.agregarEscrituraInformeLiqParcial(escrituras, idInfLiq, {
          estado: 'emitido',
          factura: null,
          facturaUrl: null,
          valoresFinancieros: vf,
        });
        // Borrar un doc que no existe no falla: no hace falta leerlo antes.
        if (clave !== null) {
          escrituras.push({ coleccion: this.COL_FACTURAS, id: clave, data: null, modo: 'eliminar' });
        }

        const { id: _i, idInfLiq: _l, ...anterior } = liq as any;
        await this.logRegistro.agregarAlBatch(
          escrituras, 'DESVINCULAR', this.COLECCION, idInfLiq,
          `Factura ${comprobante} desvinculada de la liquidación ${liq.numeroInterno} — vuelve a 'emitido' — ` +
          `el PDF se conserva en Storage (${liq.facturaUrl ?? 'sin path'}) — motivo: ${motivoLimpio}`,
          anterior,
        );

        return { escrituras, resultado: liq.numeroInterno };
      });

      return { exito: true, mensaje: `Factura desvinculada. La liquidación ${numero} volvió a emitida.` };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'DESVINCULAR', this.COLECCION, idInfLiq, `Error al desvincular factura de ${idInfLiq}: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `Error al desvincular la factura: ${e?.message ?? e}` };
    }
  }

  // =====================================================================
  // INTERNOS
  // =====================================================================

  /** Alta común de crearBorrador / emitir. */
  private async crearNuevo(
    d: DatosLiquidacion,
    modo: 'borrador' | 'emitido',
  ): Promise<Resultado<ResultadoLiquidacion>> {
    const error = this.validarDatos(d);
    if (error) return { exito: false, mensaje: error };

    // Afuera del callback: el callback puede reintentarse y tiene que ser puro.
    const hoy = toISODateString(new Date());
    const errorFecha = this.validarFechaEmision(d, hoy);
    if (errorFecha) return { exito: false, mensaje: errorFecha };
    const fecha = d.fechaEmision ?? hoy;
    const idInfLiq = this.db.generarId(this.COLECCION);
    const accion = modo === 'borrador' ? 'Borrador' : 'Emisión';

    try {
      const numeroInterno = await this.db.commitEnTransaccion<string | null>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const informes = await this.leerInformesOp(tx, d.idsInformesOp);
        this.validarInformesParaLiquidar(informes, d);
        const operaciones = await this.leerOperaciones(tx, informes);
        let numero: string | null = null;
        if (modo === 'emitido') {
          const n = await this.numerador.leerProximoNumeroInterno(tx, d.tipo);
          numero = n.numeroInterno;
          escrituras.push(n.escritura);
        }
        // — fin de lecturas —

        const informeLiq = this.factory.crear(idInfLiq, {
          tipo: d.tipo,
          entidad: informes[0].entidad,
          periodo: d.periodo,
          informesOp: informes,
          descuentos: d.descuentos,
          columnas: d.columnas,
          observaciones: d.observaciones,
          modo,
          numeroInterno: numero,
          fecha,
        });
        const errTotal = errorTotalLiq(informeLiq.valores.total);
        if (errTotal) throw new Error(errTotal);
        this.agregarEscrituraInformeLiqCompleto(escrituras, informeLiq, 'crear');

        const lado = this.lado(d.tipo);
        for (const inf of informes) {
          this.informeOpServ.agregarEscrituraInformeOpParcial(escrituras, inf.idInfOp, {
            estado: modo === 'borrador' ? 'proforma' : 'liquidado',
            idInfLiq,
          });
          // Solo el borrador bloquea a la contraparte (mismo criterio asimétrico
          // que el camino viejo: solo el lado chofer/proveedor anota al cliente).
          if (modo === 'borrador' && d.tipo !== 'cliente' && inf.contraParte?.idInfOp) {
            this.informeOpServ.agregarEscrituraInformeOpParcial(escrituras, inf.contraParte.idInfOp, {
              bloqueadoPorContraparte: true,
            });
          }
          const op = operaciones.get(inf.idOperacion)!;
          this.operacionFactory.agregarEscrituraOperacionParcial(
            escrituras, inf.idOperacion,
            modo === 'borrador' ? { [`estado.proforma.${lado}`]: true } : this.camposLiquidacion(op.estado, lado),
          );
        }

        // Borrador → 'ALTA'. Emisión directa → 'EMITIR' (misma acción que
        // emitirBorrador: para el usuario, "emitir" es asignar número). Con
        // `anterior = null`: documento nuevo, no hay estado previo que diffear
        // (y así no se hace una lectura fuera de la transacción).
        await this.logRegistro.agregarAlBatch(
          escrituras, modo === 'borrador' ? 'ALTA' : 'EMITIR', this.COLECCION, idInfLiq,
          `${accion} de liquidación${numero ? ` ${numero}` : ''} — ${d.tipo} ${nombreEntidadRef(informeLiq.entidad)} — ${informes.length} InformeOp — ${this.factory.textoPeriodo(d.periodo)}`,
          null,
        );

        return { escrituras, resultado: numero };
      });

      return {
        exito: true,
        mensaje: modo === 'borrador'
          ? 'Borrador creado correctamente.'
          : `Liquidación ${numeroInterno} emitida correctamente.`,
        objeto: { idInfLiq, numeroInterno },
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        modo === 'borrador' ? 'ALTA' : 'EMITIR', this.COLECCION, idInfLiq, `Error en ${accion.toLowerCase()} de liquidación: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `Error al procesar la liquidación: ${e?.message ?? e}` };
    }
  }

  /** Validación previa, sin lecturas. Devuelve el mensaje de error o null. */
  private validarDatos(d: DatosLiquidacion): string | null {
    const n = d.idsInformesOp.length;
    if (n === 0) return 'No hay informes seleccionados para liquidar.';
    if (n > InformeLiqService.MAX_INFORMES_OP) {
      return `Una liquidación admite hasta ${InformeLiqService.MAX_INFORMES_OP} informes (seleccionados: ${n}).`;
    }
    if (new Set(d.idsInformesOp).size !== n) return 'La selección contiene informes repetidos.';
    if (!Number.isInteger(d.periodo.mes) || d.periodo.mes < 1 || d.periodo.mes > 12) return 'Período inválido (mes).';
    if (!Number.isInteger(d.periodo.anio)) return 'Período inválido (año).';
    return null;
  }

  /** G4: fecha de emisión explícita (opcional). Formato real 'YYYY-MM-DD',
   *  no anterior al fin del período ni posterior a hoy. Mensaje o null. */
  private validarFechaEmision(d: DatosLiquidacion, hoy: string): string | null {
    if (d.fechaEmision === undefined) return null;
    const f = d.fechaEmision;
    if (!esFechaNegocio(f)) return `Fecha de emisión inválida: '${f}' (se espera YYYY-MM-DD).`;
    const fin = this.factory.ventanaPeriodo(d.periodo).hasta;
    if (f < fin) return `La fecha de emisión (${f}) no puede ser anterior al fin del período (${fin}).`;
    if (f > hoy) return `La fecha de emisión (${f}) no puede ser posterior a hoy (${hoy}).`;
    return null;
  }

  /** Reglas de negocio sobre los InformeOp RELEÍDOS en la transacción, para
   *  crear un informe nuevo: todos 'activo', sin bloqueo por contraparte, del
   *  tipo pedido, de UNA sola entidad, dentro de la ventana del período y con
   *  operaciones distintas. Tira Error (aborta la transacción). */
  private validarInformesParaLiquidar(informes: ConId<InformeOpNuevo>[], d: DatosLiquidacion): void {
    const { desde, hasta } = this.factory.ventanaPeriodo(d.periodo);
    const idEntidad = informes[0].entidad.id;
    const ops = new Set<string>();

    for (const inf of informes) {
      if (inf.estado !== 'activo') {
        throw new Error(`El informe ${inf.idInfOp} está en estado '${inf.estado}' (se esperaba 'activo'). Actualizá la pantalla.`);
      }
      if (inf.bloqueadoPorContraparte) {
        throw new Error(`El informe ${inf.idInfOp} está bloqueado por una proforma de la contraparte.`);
      }
      if (inf.tipo !== d.tipo) {
        throw new Error(`El informe ${inf.idInfOp} es de tipo '${inf.tipo}' (se esperaba '${d.tipo}').`);
      }
      if (inf.entidad.id !== idEntidad) {
        throw new Error('La selección mezcla informes de distintas entidades.');
      }
      if (inf.fecha < desde || inf.fecha > hasta) {
        throw new Error(`El informe del ${inf.fecha} está fuera del período ${this.factory.textoPeriodo(d.periodo)}.`);
      }
      if (ops.has(inf.idOperacion)) {
        throw new Error(`La operación ${inf.idOperacion} aparece más de una vez en la selección.`);
      }
      ops.add(inf.idOperacion);
    }
  }

  /** Reglas sobre los InformeOp de un borrador existente: siguen en
   *  'proforma' y apuntando a este informe. */
  private validarInformesDelBorrador(informes: ConId<InformeOpNuevo>[], idInfLiq: string): void {
    for (const inf of informes) {
      if (inf.estado !== 'proforma' || inf.idInfLiq !== idInfLiq) {
        throw new Error(
          `Inconsistencia: el informe ${inf.idInfOp} está en '${inf.estado}' con idInfLiq '${inf.idInfLiq}' (se esperaba 'proforma' en ${idInfLiq}).`,
        );
      }
    }
  }

  /** Lee el InformeLiq dentro de la transacción y exige estado 'borrador'. */
  private async leerBorrador(tx: Transaction, idInfLiq: string): Promise<ConId<InformeLiqNuevo>> {
    const data = await this.db.leerEnTransaccion<InformeLiqNuevo>(tx, this.COLECCION, idInfLiq);
    if (!data) throw new Error(`No existe el informe de liquidación ${idInfLiq}.`);
    if (data.estado !== 'borrador') {
      throw new Error(`El informe ${idInfLiq} está en estado '${data.estado}' (se esperaba 'borrador').`);
    }
    return { ...data, id: idInfLiq, idInfLiq };
  }

  /** Lee el InformeLiq dentro de la transacción y exige estado 'emitido'. */
  private async leerEmitido(tx: Transaction, idInfLiq: string): Promise<ConId<InformeLiqNuevo>> {
    const data = await this.db.leerEnTransaccion<InformeLiqNuevo>(tx, this.COLECCION, idInfLiq);
    if (!data) throw new Error(`No existe el informe de liquidación ${idInfLiq}.`);
    if (data.estado !== 'emitido') {
      throw new Error(`El informe ${data.numeroInterno ?? idInfLiq} está en estado '${data.estado}' (se esperaba 'emitido').`);
    }
    return { ...data, id: idInfLiq, idInfLiq };
  }

  /** Lee el InformeLiq dentro de la transacción y exige estado 'facturado'. */
  private async leerFacturado(tx: Transaction, idInfLiq: string): Promise<ConId<InformeLiqNuevo>> {
    const data = await this.db.leerEnTransaccion<InformeLiqNuevo>(tx, this.COLECCION, idInfLiq);
    if (!data) throw new Error(`No existe el informe de liquidación ${idInfLiq}.`);
    if (data.estado !== 'facturado') {
      throw new Error(`El informe ${data.numeroInterno ?? idInfLiq} está en estado '${data.estado}' (se esperaba 'facturado').`);
    }
    return { ...data, id: idInfLiq, idInfLiq };
  }

  /** Reglas sobre los InformeOp de un emitido: siguen en 'liquidado' y
   *  apuntando a este informe. */
  private validarInformesDelEmitido(informes: ConId<InformeOpNuevo>[], idInfLiq: string): void {
    for (const inf of informes) {
      if (inf.estado !== 'liquidado' || inf.idInfLiq !== idInfLiq) {
        throw new Error(
          `Inconsistencia: el informe ${inf.idInfOp} está en '${inf.estado}' con idInfLiq '${inf.idInfLiq}' (se esperaba 'liquidado' en ${idInfLiq}).`,
        );
      }
    }
  }

  /** Relee cada InformeOp por id dentro de la transacción (agrega idInfOp —
   *  patrón ConId). Aborta si falta alguno. */
  private async leerInformesOp(tx: Transaction, ids: string[]): Promise<ConId<InformeOpNuevo>[]> {
    return Promise.all(ids.map(async (id) => {
      const data = await this.db.leerEnTransaccion<InformeOpNuevo>(tx, this.COL_INFORMES_OP, id);
      if (!data) throw new Error(`No existe el informe ${id}.`);
      return { ...data, id, idInfOp: id };
    }));
  }

  /** Relee las Operaciones de los InformeOp POR ID DE DOCUMENTO (idOperacion
   *  no se persiste en el body — por eso no se busca por campo). */
  private async leerOperaciones(tx: Transaction, informes: ConId<InformeOpNuevo>[]): Promise<Map<string, Operacion>> {
    const ids = [...new Set(informes.map(i => i.idOperacion))];
    const mapa = new Map<string, Operacion>();
    await Promise.all(ids.map(async (id) => {
      const data = await this.db.leerEnTransaccion<Operacion>(tx, this.COL_OPERACIONES, id);
      if (!data) throw new Error(`Operación ${id} no encontrada.`);
      mapa.set(id, { ...data, idOperacion: id });
    }));
    return mapa;
  }

  private lado(tipo: 'cliente' | 'chofer' | 'proveedor'): Lado {
    return tipo === 'cliente' ? 'cliente' : 'chofer';
  }

  /** Campos de Operación al quedar liquidado un lado (directo o desde
   *  borrador): proforma.<lado> = false, liquidacion.<lado> = true, y
   *  ciclo 'liquidada' si el otro lado ya estaba liquidado. */
  private camposLiquidacion(estado: EstadoOp, lado: Lado): Record<string, any> {
    const otro: Lado = lado === 'cliente' ? 'chofer' : 'cliente';
    const campos: Record<string, any> = {
      [`estado.proforma.${lado}`]: false,
      [`estado.liquidacion.${lado}`]: true,
    };
    if (estado.liquidacion[otro]) campos['estado.ciclo'] = 'liquidada';
    return campos;
  }

  /** Campos de Operación al revertir la liquidación de un lado:
   *  liquidacion.<lado> = false, y ciclo 'liquidada' → 'cerrada'. */
  private camposReversion(estado: EstadoOp, lado: Lado): Record<string, any> {
    const campos: Record<string, any> = { [`estado.liquidacion.${lado}`]: false };
    if (estado.ciclo === 'liquidada') campos['estado.ciclo'] = 'cerrada';
    return campos;
  }
}
