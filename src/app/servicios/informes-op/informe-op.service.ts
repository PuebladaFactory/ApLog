import { Injectable, inject } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { Transaction } from '@angular/fire/firestore';
import { ConId } from 'src/app/interfaces/conId';
import { Resultado } from 'src/app/interfaces/resultado';
import { Operacion } from 'src/app/interfaces/operacion';
import { InformeOpNuevo, Valores, AnulacionInformeOp } from 'src/app/interfaces/informe-op-nuevo';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { InformeOpFactoryService } from 'src/app/servicios/informes-op/informe-op-factory.service';
import { OperacionFactoryService } from 'src/app/servicios/operaciones/operacion-factory.service';
import { ResumenOpFactoryService } from 'src/app/servicios/reportes/resumenes-op/resumen-op-factory.service';
import { ComisionVentaFactoryService } from 'src/app/servicios/vendedores/comision-venta-factory.service';
import { InformeLiqFactoryService } from 'src/app/servicios/informes-liq/informe-liq-factory.service';
import {
  AnterioresEdicionInformeOp, PoliticaLogEdicion, ResultadoEdicionInformeOp,
} from 'src/app/interfaces/edicion-informe-op';
import {
  CAMPOS_DE_LA_EDICION, camposEdicionDeInformeOp, camposQueDifieren, etiquetaOp, mensajeOperacionCambio,
} from 'src/app/shared/utils/cierre-op.util';

/** Coordinador de InformeOpNuevo — construcción del PAR cliente/contraparte
 *  al cierre, consulta, edición y baja. La construcción de UN InformeOpNuevo
 *  vive en InformeOpFactoryService; este servicio arma el par con ids
 *  cruzados (generarId, sin escribir), consulta y da de baja (anular).
 *  crearPar() NO persiste — devuelve los dos objetos listos para que el
 *  caller (OperacionService.cerrarOperacion) los agregue a su propio batch
 *  atómico junto con la actualización de la Operación y los resúmenes.
 *
 *  editar() / armarEscriturasEdicion(): edición de un InformeOp; los
 *  resúmenes se ajustan con ResumenOpFactoryService.escriturasEdicion
 *  (frente Reportes) y las comisiones de venta con
 *  ComisionVentaFactoryService.escriturasEdicion (frente Vendedores). */
@Injectable({ providedIn: 'root' })
export class InformeOpService {

  private db = inject(DbFirestoreService);
  private logRegistro = inject(LogRegistroService);
  private factory = inject(InformeOpFactoryService);
  private operacionFactory = inject(OperacionFactoryService);
  private resumenOpFactory = inject(ResumenOpFactoryService);
  private comisionVentaFactory = inject(ComisionVentaFactoryService);
  private informeLiqFactory = inject(InformeLiqFactoryService);

  private readonly COLECCION = 'informesOp';

  /** Construye el par de InformeOpNuevo del cierre — cliente + contraparte
   *  (chofer o proveedor) — con ids reales pre-generados (sin escribir) y
   *  contraParte cruzada entre ambos. Pura construcción: lo único que toca
   *  Firestore es pedir los dos ids nuevos (generarId, síncrono, no
   *  escribe). */
  crearPar(
    op: ConId<Operacion>,
    valoresCliente: Valores,
    valoresOtro: Valores,
    tipoOtro: 'chofer' | 'proveedor',
  ): { informeCliente: InformeOpNuevo; informeOtro: InformeOpNuevo } {
    const idCliente = this.db.generarId(this.COLECCION);
    const idOtro = this.db.generarId(this.COLECCION);

    // entidad de la contraparte para cada lado — permite mostrar "Cliente"/
    // "Chofer" en los listados sin resolver on-demand (ver LiquidacionesOp/
    // ResumenOpLiquidadas, Chunk 2b-4).
    const entidadOtro = this.factory.resolverEntidad(op, tipoOtro);

    const informeCliente = this.factory.crear(
      idCliente, op, 'cliente', valoresCliente,
      { idInfOp: idOtro, monto: valoresOtro.total, entidad: entidadOtro },
    );
    const informeOtro = this.factory.crear(
      idOtro, op, tipoOtro, valoresOtro,
      { idInfOp: idCliente, monto: valoresCliente.total, entidad: op.cliente },
    );

    return { informeCliente, informeOtro };
  }

  /** Listener en vivo por periodo/tipo — usado por InformeOpListadoComponent
   *  y LiquidacionNuevaComponent.
   *  Trae 'activo' y 'proforma' (lo liquidado/anulado desaparece del
   *  listado). Requiere el índice compuesto tipo+estado+fecha en
   *  firestore.indexes.json. */
  observarPorPeriodo(
    desde: string,
    hasta: string,
    tipo: 'cliente' | 'chofer' | 'proveedor',
  ): Observable<ConId<InformeOpNuevo>[]> {
    return this.db.observarInformesOpPorPeriodo(
      this.COLECCION, desde, hasta, tipo, ['activo', 'proforma'],
    );
  }

  /** Listener de InformeOp ANULADOS por período/tipo (baja de su operación
   *  cerrada) — pantalla Anulados de Liquidación. Misma consulta e índice
   *  que observarPorPeriodo. */
  observarAnuladosPorPeriodo(
    desde: string,
    hasta: string,
    tipo: 'cliente' | 'chofer' | 'proveedor',
  ): Observable<ConId<InformeOpNuevo>[]> {
    return this.db.observarInformesOpPorPeriodo(this.COLECCION, desde, hasta, tipo, ['anulado']);
  }

  /** Guarda anti-duplicado del cierre — ¿ya existe algún InformeOp ACTIVO
   *  para esta operación? El caller (OperacionService.cerrarOperacion) no
   *  necesita conocer el nombre de la colección para esto. */
  async existeParaOperacion(idOperacion: string): Promise<boolean> {
    const informes = await this.obtenerPorOperacion(idOperacion);
    // Los anulados (baja de operación cerrada) no cuentan: una operación
    // restaurada desde papelera vuelve a cerrarse y genera un par nuevo.
    return informes.some(inf => inf.estado !== 'anulado');
  }

  /** Versión agrupada de existeParaOperacion, con el mismo criterio (los
   *  anulados no cuentan): de los ids recibidos, los que ya tienen algún
   *  InformeOp no anulado. Una consulta `idOperacion in` por cada 30 ids
   *  (DbFirestoreService.consultarPorIn): para 100 operaciones, 4 lecturas en
   *  vez de 100. Frente cierre en lote, bloque 5 (validación previa). */
  async idsOperacionConInforme(idsOperacion: string[]): Promise<Set<string>> {
    const informes = await this.db.consultarPorIn<InformeOpNuevo>(this.COLECCION, 'idOperacion', idsOperacion);
    return new Set(informes.filter(inf => inf.estado !== 'anulado').map(inf => inf.idOperacion));
  }

  /** Todos los InformeOp (anulados incluidos) de varias operaciones, en una
   *  consulta `idOperacion in` por cada 30 ids (DbFirestoreService.consultarPorIn,
   *  como idsOperacionConInforme). Lo usa el alcance del recálculo por vigencia
   *  (RecalculoVigenciaService.calcularAlcance). */
  async obtenerPorOperaciones(idsOperacion: string[]): Promise<ConId<InformeOpNuevo>[]> {
    if (idsOperacion.length === 0) return [];
    const informes = await this.db.consultarPorIn<InformeOpNuevo>(this.COLECCION, 'idOperacion', idsOperacion);
    return informes.map(inf => ({ ...inf, idInfOp: inf.id }));
  }

  async obtenerPorOperacion(idOperacion: string): Promise<ConId<InformeOpNuevo>[]> {
    const informes = await firstValueFrom(
      this.db.getByFieldValue<InformeOpNuevo>(this.COLECCION, 'idOperacion', idOperacion),
    );
    // idInfOp = id del documento (patrón ConId) — no viene en el body.
    return informes.map(inf => ({ ...inf, idInfOp: inf.id }));
  }

  /** InformeOp que componen un InformeLiqNuevo — link inverso
   *  InformeOpNuevo.idInfLiq. Trae solo el lado de ese informe (la
   *  contraparte tiene otro idInfLiq o null). Válido mientras el InformeLiq
   *  está vigente (borrador/emitido): al revertirse, los InformeOp vuelven a
   *  idInfLiq = null (la composición histórica queda en
   *  InformeLiqNuevo.informesOp). Ordenados por fecha ascendente, en memoria
   *  (sin índice compuesto). */
  async obtenerPorInformeLiq(idInfLiq: string): Promise<ConId<InformeOpNuevo>[]> {
    const informes = await firstValueFrom(
      this.db.getByFieldValue<InformeOpNuevo>(this.COLECCION, 'idInfLiq', idInfLiq),
    );
    return informes
      .map(inf => ({ ...inf, idInfOp: inf.id }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  }

  /** Consulta puntual por id (patrón ConId). Lo usan OperacionService,
   *  InformeLiqService e InformeOpEditorComponent (p. ej. para resolver la
   *  contraparte vía contraParte.idInfOp). */
  async obtenerPorId(idInfOp: string): Promise<ConId<InformeOpNuevo> | null> {
    const informe = await this.db.getById<InformeOpNuevo>(this.COLECCION, idInfOp);
    if (!informe) return null;
    return { id: idInfOp, ...informe, idInfOp };
  }

  /** Lectura de un InformeOp DENTRO de una transacción (patrón ConId). */
  async leerEnTransaccion(tx: Transaction, idInfOp: string): Promise<ConId<InformeOpNuevo> | null> {
    const data = await this.db.leerEnTransaccion<InformeOpNuevo>(tx, this.COLECCION, idInfOp);
    return data ? { ...data, id: idInfOp, idInfOp } : null;
  }

  /** Anulación de un InformeOp (baja de su operación cerrada): estado
   *  'anulado' + datos de la anulación. No commitea, no loguea. */
  agregarAnulacionInformeOp(
    escrituras: EscrituraBatch[],
    idInfOp: string,
    anulacion: AnulacionInformeOp,
  ): void {
    this.agregarEscrituraInformeOpParcial(escrituras, idInfOp, { estado: 'anulado', anulacion });
  }

  /** Alta del PAR de InformeOp del cierre (los que arma crearPar): dos
   *  escrituras 'crear'. Strippea idInfOp (patrón ConId: es el id del
   *  documento, no se guarda en el body). No commitea, no loguea — el caller
   *  (OperacionService.cerrarOperacion) las suma a su transacción. */
  agregarEscriturasCreacionPar(
    escrituras: EscrituraBatch[],
    informeCliente: InformeOpNuevo,
    informeOtro: InformeOpNuevo,
  ): void {
    for (const informe of [informeCliente, informeOtro]) {
      const { idInfOp, ...data } = informe;
      escrituras.push({ coleccion: this.COLECCION, id: idInfOp, data, modo: 'crear' });
    }
  }

  /** Reemplazo completo de un InformeOp — cuando el documento cambia de
   *  forma sustancial (valores/datosOperacion recalculados enteros).
   *  Strippea id/idInfOp antes de escribir (patrón ConId: no se guardan en
   *  el body, se agregan al leer). No commitea — el caller sigue con su
   *  propio db.commitBatch(escrituras). */
  agregarEscrituraInformeOpCompleto(escrituras: EscrituraBatch[], informe: ConId<InformeOpNuevo>): void {
    const { id, idInfOp, ...data } = informe as any;
    escrituras.push({ coleccion: this.COLECCION, id: informe.idInfOp, data, modo: 'reemplazar' });
  }

  /** Actualización parcial de un InformeOp — solo los campos pasados en
   *  `campos` se tocan en Firestore. Los campos anidados van en notación de
   *  punto (ej. 'contraParte.monto'), NUNCA como objeto anidado. No
   *  commitea — el caller sigue con su propio db.commitBatch(escrituras). */
  agregarEscrituraInformeOpParcial(escrituras: EscrituraBatch[], idInfOp: string, campos: Record<string, any>): void {
    escrituras.push({ coleccion: this.COLECCION, id: idInfOp, data: campos, modo: 'actualizar' });
  }

  /** Arma TODAS las escrituras de la edición de un InformeOp, sin commitear:
   *  Operación + InformeOp editado + contraparte (completo o solo
   *  contraParte.monto, según su estado — nada si está 'anulado') + logs +
   *  resúmenes de Reportes (ResumenOpFactoryService.escriturasEdicion:
   *  resta el aporte de operacionVieja y suma el de operacion, desde
   *  valoresNuevos, colección resumenesOp, sin lecturas) + el delta del
   *  valores.totalContraParte del InformeLiq de la contraparte, cuando la
   *  contraparte está en uno y sólo le cambia el monto (bloque 2 (d):
   *  InformeLiqFactoryService.escrituraDeltaContraParte, increment, sin leer
   *  el InformeLiq; en cualquier estado del informe). Pública para que
   *  otros orquestadores (ej.
   *  InformeLiqService.editarInformeOp, que además recalcula el InformeLiq)
   *  reutilicen exactamente la misma lógica y sumen sus propias escrituras
   *  antes de un único commit.
   *  `politica` (bloque 2 (f), PoliticaLogEdicion): con 'porPieza' (default,
   *  el gesto manual: editar y editarInformeOp) un EDITAR de la operación, de
   *  cada InformeOp escrito y del delta del InformeLiq de la contraparte; con
   *  unaEntrada, un solo EDITAR de la operación con el `anterior` que recibe
   *  (sin lectura). Sólo la pasa el recálculo por vigencia.
   *  `anteriores`: con 'porPieza', los documentos releídos que son el
   *  `anterior` de cada EDITAR (InformeOpService.editar los pasa: dentro de su
   *  transacción el armado no lee nada). Sin ellos, cada EDITAR lee su
   *  documento como antes (editarInformeOp).
   *  La operación se escribe PARCIAL (bloque 2 (a)): sólo
   *  CAMPOS_DE_LA_EDICION_DE_INFORME_OP (cierre-op.util); el resto del
   *  documento (estado, marca, ids de InformeOp, resumenProcesado y cualquier
   *  campo que el gesto no posee) queda como está. */
  async armarEscriturasEdicion(
    resultado: ResultadoEdicionInformeOp,
    msj: string = 'Edición de InformeOp',
    politica: PoliticaLogEdicion = 'porPieza',
    anteriores?: AnterioresEdicionInformeOp,
  ): Promise<EscrituraBatch[]> {
    const { operacionVieja, operacion, informeEditado, contraparte } = resultado;

    const escrituras: EscrituraBatch[] = [];

    this.operacionFactory.agregarEscrituraOperacionParcial(escrituras, operacion.idOperacion, camposEdicionDeInformeOp(operacion));
    this.agregarEscrituraInformeOpCompleto(escrituras, informeEditado);

    if (contraparte) {
      if (contraparte.sync === 'completo') {
        // ResultadoContraparteEdicion.informe no es un discriminated union a
        // nivel de tipos (sync y informe son campos independientes) — el
        // cast es seguro porque EdicionInformeOpService.calcular garantiza en
        // tiempo de ejecución que sync==='completo' ⟺ informe es un
        // ConId<InformeOpNuevo> completo.
        this.agregarEscrituraInformeOpCompleto(escrituras, contraparte.informe as ConId<InformeOpNuevo>);
      } else {
        const { monto } = (contraparte.informe as { contraParte: { monto: number } }).contraParte;
        this.agregarEscrituraInformeOpParcial(escrituras, contraparte.idInfOp, {
          'contraParte.monto': monto,
        });
      }
    }
    // contraparte === null (estado 'anulado'): no se toca nada de ese lado.

    // totalContraParte del InformeLiq de la contraparte (bloque 2 (d)): sólo
    // con 'soloMonto' — una contraparte 'activo' no está en ningún InformeLiq.
    const deltaContra = this.deltaTotalContraParte(contraparte);
    if (deltaContra) {
      escrituras.push(this.informeLiqFactory.escrituraDeltaContraParte(deltaContra.idInfLiq, deltaContra.delta));
    }

    if (politica !== 'porPieza') {
      await this.logRegistro.agregarAlBatch(
        escrituras, 'EDITAR', 'operaciones', operacion.idOperacion, msj,
        this.operacionFactory.opToFirestore(politica.unaEntrada.anterior),
      );
    } else {
      await this.agregarLogsPorPieza(escrituras, resultado, deltaContra, msj, anteriores);
    }

    escrituras.push(...this.resumenOpFactory.escriturasEdicion(operacionVieja, operacion));
    // Comisiones de venta: Δ de monto por vendedor del snapshot ('fusionar' +
    // increment, sin lecturas). Sin cambio del total a cobrar → nada.
    escrituras.push(...this.comisionVentaFactory.escriturasEdicion(operacionVieja, operacion));

    return escrituras;
  }

  /** Logs de la política 'porPieza' (los de antes del frente vigencia de
   *  tarifas, más el del delta de (d)). Con `anteriores`, el diff de cada
   *  EDITAR sale de ellos y no se lee nada; sin ellos, agregarAlBatch lee. */
  private async agregarLogsPorPieza(
    escrituras: EscrituraBatch[],
    resultado: ResultadoEdicionInformeOp,
    deltaContra: { idInfLiq: string; delta: number } | null,
    msj: string,
    anteriores?: AnterioresEdicionInformeOp,
  ): Promise<void> {
    const { operacion, informeEditado, contraparte } = resultado;
    await this.logRegistro.agregarAlBatch(
      escrituras, 'EDITAR', 'operaciones', operacion.idOperacion, msj,
      anteriores ? this.operacionFactory.opToFirestore(anteriores.operacion) : undefined,
    );
    await this.logRegistro.agregarAlBatch(
      escrituras, 'EDITAR', this.COLECCION, informeEditado.idInfOp, msj,
      anteriores ? this.sinIds(anteriores.informeEditado) : undefined,
    );
    if (contraparte) {
      await this.logRegistro.agregarAlBatch(
        escrituras, 'EDITAR', this.COLECCION, contraparte.idInfOp, msj,
        anteriores ? (anteriores.contraparte ? this.sinIds(anteriores.contraparte) : null) : undefined,
      );
    }
    if (deltaContra) {
      // Sin diff, con el delta en el texto: la escritura es un increment y el
      // InformeLiq no se lee (a propósito, ver escrituraDeltaContraParte), así
      // que no hay "anterior" con el que comparar. `null` (y no undefined) es
      // lo que le dice a agregarAlBatch que no lo lea.
      await this.logRegistro.agregarAlBatch(
        escrituras, 'EDITAR', 'informesLiq', deltaContra.idInfLiq,
        `Actualización de total contraparte por edición del informe ${informeEditado.idInfOp} ` +
        `(Δ ${deltaContra.delta > 0 ? '+' : '-'}$ ${Math.abs(deltaContra.delta).toFixed(2)})`,
        null,
      );
    }
  }

  /** Un InformeOp sin los campos de id que se agregan al leer (patrón ConId),
   *  para compararlo con lo que se escribe. */
  private sinIds(informe: InformeOpNuevo): Omit<InformeOpNuevo, 'idInfOp'> {
    const { id, idInfOp, ...resto } = informe as any;
    return resto;
  }

  /** El resultado con el idInfLiq y el contraParte.monto de la contraparte
   *  tomados de una lectura hecha AL GUARDAR, no de la que hizo el editor al
   *  abrirse: el delta del totalContraParte es un increment, y un montoPrevio
   *  viejo lo dejaría mal para siempre. Lo usan editar (con la relectura de
   *  su transacción) y InformeLiqService.editarInformeOp (con una lectura al
   *  guardar). Sin contraparte en el resultado, no cambia nada; sin la
   *  lectura (no existe), queda sin InformeLiq: no hay delta que escribir. */
  conContraparteReleida(
    resultado: ResultadoEdicionInformeOp,
    releida: InformeOpNuevo | null,
  ): ResultadoEdicionInformeOp {
    if (!resultado.contraparte) return resultado;
    return {
      ...resultado,
      contraparte: {
        ...resultado.contraparte,
        idInfLiq: releida?.idInfLiq ?? null,
        montoPrevio: releida?.contraParte?.monto ?? 0,
      },
    };
  }

  /** Guardas de editar sobre lo releído (bloque 2 (b)); el texto del rechazo,
   *  o null si pasa. */
  private rechazoEdicion(
    resultado: ResultadoEdicionInformeOp,
    actual: Operacion,
    infActual: InformeOpNuevo | null,
    contraActual: InformeOpNuevo | null,
  ): string | null {
    const { operacionVieja, informeEditado, contraparte } = resultado;
    if (actual.estado?.ciclo !== 'cerrada') {
      return `La operación ${etiquetaOp(actual)} ya no está cerrada (ahora '${actual.estado?.ciclo}'). ` +
        'Volvé a abrir el informe para ver los cambios.';
    }
    const distintos = camposQueDifieren(operacionVieja, actual, CAMPOS_DE_LA_EDICION);
    if (distintos.length > 0) return mensajeOperacionCambio(actual, distintos);

    // La misma compuerta que el lápiz de InformeOpListadoComponent: expone km y
    // acompañantes, así que sólo un InformeOp suelto y libre (0.4).
    if (!infActual) return `El informe ${informeEditado.idInfOp} ya no existe.`;
    const motivo = infActual.estado !== 'activo' ? `ahora está '${infActual.estado}'`
      : infActual.idInfLiq ? 'ahora está dentro de una liquidación'
      : infActual.bloqueadoPorContraparte ? 'quedó bloqueado por la proforma de su contraparte'
      : null;
    if (motivo) {
      return `El informe ${informeEditado.idInfOp} cambió desde que abriste el editor (${motivo}). ` +
        'Volvé a abrirlo para ver los cambios.';
    }

    // El modo en que se escribe la contraparte tiene que seguir correspondiendo
    // a su estado: 'completo' ⇔ 'activo', 'soloMonto' ⇔ 'proforma'/'liquidado',
    // nada ⇔ 'anulado' (o inexistente).
    const syncEsperado = !contraActual || contraActual.estado === 'anulado' ? null
      : contraActual.estado === 'activo' ? 'completo' : 'soloMonto';
    const syncResultado = contraparte?.sync ?? null;
    if (syncEsperado !== syncResultado) {
      const antes = syncResultado === 'completo' ? 'activo' : syncResultado === 'soloMonto' ? 'proforma o liquidado' : 'anulado';
      return `La contraparte (InformeOp ${informeEditado.contraParte?.idInfOp}) cambió de estado desde que abriste el editor ` +
        `(estaba '${antes}', ahora '${contraActual?.estado ?? 'inexistente'}'). Volvé a abrirlo para ver los cambios.`;
    }
    return null;
  }

  /** El delta del totalContraParte del InformeLiq de la contraparte, o null
   *  si no hay nada que corregir: contraparte sin 'soloMonto', fuera de un
   *  InformeLiq, o con el mismo monto. */
  private deltaTotalContraParte(
    contraparte: ResultadoEdicionInformeOp['contraparte'],
  ): { idInfLiq: string; delta: number } | null {
    if (contraparte?.sync !== 'soloMonto' || !contraparte.idInfLiq) return null;
    const nuevo = (contraparte.informe as { contraParte: { monto: number } }).contraParte.monto;
    const delta = nuevo - contraparte.montoPrevio;
    return delta !== 0 ? { idInfLiq: contraparte.idInfLiq, delta } : null;
  }

  /** Edita un InformeOp de forma atómica. Orquestador — vive acá porque el
   *  punto de entrada semántico es "editar un InformeOp"
   *  (InformeOpEditorComponent), aunque los campos realmente editados (km,
   *  tarifa, etc.) sean de Operación. Solo para InformeOp 'activo': uno que
   *  está dentro de un InformeLiq se edita por InformeLiqService.editarInformeOp (B3).
   *  Transacción (frente vigencia de tarifas, bloque 2 (a) y (b)): relee la
   *  operación y los dos InformeOp; rechaza si la operación ya no está
   *  cerrada, si cambió en CAMPOS_DE_LA_EDICION desde operacionVieja (edición
   *  contra edición), si el InformeOp editado ya no está 'activo', libre y
   *  sin bloqueo, o si la contraparte cambió a un estado que pide otro modo de
   *  escritura. Escribe la operación parcial (armarEscriturasEdicion) y el
   *  delta del InformeLiq de la contraparte con el monto releído
   *  (conContraparteReleida). Sin lecturas fuera de las tres: los EDITAR
   *  toman su `anterior` de lo releído. Todo rechazo pasa por registrarError. */
  async editar(
    resultado: ResultadoEdicionInformeOp,
    msj: string = 'Edición de InformeOp',
  ): Promise<Resultado<void>> {
    const { informeEditado, operacionVieja } = resultado;

    try {
      // El armado va dentro del try (bloque 2 (c)): una excepción de un
      // factory (p. ej. valoresNuevos nulo en ResumenOpFactoryService o
      // ComisionVentaFactoryService) vuelve como Resultado y pasa por
      // registrarError, en vez de escaparse al caller.
      await this.db.commitEnTransaccion<void>(async (tx) => {
        const idOperacion = operacionVieja.idOperacion;
        const opLeida = await this.db.leerEnTransaccion<Operacion>(tx, 'operaciones', idOperacion);
        if (!opLeida) throw new Error(`La operación ${etiquetaOp(operacionVieja)} ya no existe.`);
        const actual: Operacion = { ...opLeida, idOperacion };
        const infActual = await this.leerEnTransaccion(tx, informeEditado.idInfOp);
        const idContra = informeEditado.contraParte?.idInfOp;
        const contraActual = idContra ? await this.leerEnTransaccion(tx, idContra) : null;
        // — fin de lecturas —

        const rechazo = this.rechazoEdicion(resultado, actual, infActual, contraActual);
        if (rechazo) throw new Error(rechazo);

        const escrituras = await this.armarEscriturasEdicion(
          this.conContraparteReleida(resultado, contraActual), msj, 'porPieza',
          { operacion: actual, informeEditado: infActual!, contraparte: contraActual },
        );
        return { escrituras, resultado: undefined };
      });
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'EDITAR', this.COLECCION, informeEditado.idInfOp,
        `Error al editar InformeOp ${informeEditado.idInfOp}: ${e?.message ?? e}`,
      );
      const texto = String(e?.message ?? e);
      return { exito: false, mensaje: `Error al guardar la edición: ${texto}${texto.endsWith('.') ? '' : '.'}` };
    }

    return { exito: true, mensaje: `InformeOp ${informeEditado.idInfOp} editado correctamente.` };
  }
}
