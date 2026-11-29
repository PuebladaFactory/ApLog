import { Injectable, inject } from '@angular/core';
import { Transaction } from '@angular/fire/firestore';
import { Anulacion } from 'src/app/interfaces/anulacion';
import { ComprobanteExterno } from 'src/app/interfaces/comprobante-externo';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import {
  EntidadMovimientoFin, ImputacionFin, MovimientoFin, OrigenImputacionFin, TipoMovimientoFin,
} from 'src/app/interfaces/movimiento-fin';
import { Resultado } from 'src/app/interfaces/resultado';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { InformeLiqService } from 'src/app/servicios/informes-liq/informe-liq.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { NumeradorService } from 'src/app/servicios/numerador/numerador.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { aplicarImporteComprobante, estadoFinancieroComprobanteDe } from 'src/app/shared/utils/comprobante-externo.util';
import {
  aplicarImporte, estadoFinancieroDe, normalizarValoresFinancieros, redondear2, totalMedios,
} from 'src/app/shared/utils/finanzas.util';
import {
  DatosAjusteFin, DatosCierreSaldo, DatosDevolucion, DatosMovimientoFin, DocumentoConDeuda, ETIQUETA_MOTIVO_AJUSTE,
  ETIQUETA_TIPO_MOVIMIENTO, ImputacionSolicitada, acumuladoComprobanteDeMovimiento, acumularImputaciones,
  acumuladoDeMovimiento, armarAjuste, armarCierreSaldo, armarDevolucion, armarImputacionComprobante,
  armarImputacion, armarMovimiento, imputacionSobreMovimiento, normalizarCierreSaldo, normalizarDatosAjuste, numeroDeDocumento,
  normalizarDatosMovimiento, normalizarDevolucion, normalizarSolicitudes, quitarImputacionesDe, repartirReversiones,
  reversionesDe,
  sentidoDeDocumento, tipoDevolucionDe, tipoDocumentoDeContraparte, validarAnulable, validarCierreSaldo,
  validarDatosAjuste, validarDatosMovimiento, validarDevolucion, validarDocumentoImputable, validarImporteAjuste,
  validarImputacionSaldo,
} from 'src/app/shared/utils/movimiento-fin.util';

export interface ResultadoMovimientoFin {
  idMovimiento: string;
  numero: string;
}

/** Dueño de los movimientos de Finanzas (colección `movimientosFin`):
 *  cobros (RC), pagos (OPG), ajustes (AJ, F7a), anulación e imputación de
 *  saldos. Cada gesto es UNA transacción
 *  (commitEnTransaccion) con su log: movimiento + InformeLiq imputados
 *  (valoresFinancieros / estadoFinanciero, escritos con la pieza de
 *  InformeLiqService) + numerador + registroLog.
 *  Por contrato con Facturación, solo se imputa a InformeLiq 'facturado'.
 *  Diseño: claude/diseno-finanzas.md §4.2, §4.3, §9. */
@Injectable({ providedIn: 'root' })
export class MovimientoFinService {

  private db = inject(DbFirestoreService);
  private numerador = inject(NumeradorService);
  private logRegistro = inject(LogRegistroService);
  private informeLiqServ = inject(InformeLiqService);
  private usuarioSesion = inject(UsuarioSesionService);

  private readonly COLECCION = 'movimientosFin';
  private readonly COL_LIQ = 'informesLiq';
  /** Mismo valor que ComprobanteExternoService.COLECCION; constante propia,
   *  como COL_LIQ, para no inyectar el servicio sólo por el nombre. */
  private readonly COL_COMP = 'comprobantesExternos';

  /** Registra un cobro (cliente) o un pago (chofer/proveedor). Transacción:
   *  lee el numerador y cada InformeLiq imputado (facturado, de la entidad,
   *  con saldo suficiente); escribe el movimiento, los valores financieros
   *  de cada informe (totalCobrado, saldo, estadoFinanciero), el numerador
   *  y un log COBRAR / PAGAR. Lo no imputado queda en `sinImputar` (saldo a
   *  favor / anticipo). */
  async registrar(d: DatosMovimientoFin): Promise<Resultado<ResultadoMovimientoFin>> {
    const datos = normalizarDatosMovimiento(d);
    const error = validarDatosMovimiento(datos, toISODateString(new Date()));
    if (error) return { exito: false, mensaje: error };

    // Afuera del callback: puede reintentarse y tiene que ser puro.
    const idMovimiento = this.db.generarId(this.COLECCION);
    const fechaRegistro = new Date().toISOString();
    const usuario = this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido';
    const accion = datos.tipo === 'cobro' ? 'COBRAR' : 'PAGAR';
    const etiqueta = datos.tipo === 'cobro' ? 'Cobro' : 'Pago';
    const concepto = datos.concepto === 'anticipo' ? ' (anticipo)' : datos.concepto === 'prestamo' ? ' (préstamo)' : '';

    try {
      const numero = await this.db.commitEnTransaccion<string>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const n = await this.numerador.leerProximoNumeroMovimientoFin(tx, datos.tipo);
        const leidos = await Promise.all(datos.imputaciones.map(async imp => ({
          imp,
          doc: await this.leerDocumento(tx, datos.entidad, imp.idDocumento),
        })));
        // — fin de lecturas —

        escrituras.push(n.escritura);
        const imputaciones: ImputacionFin[] = [];
        for (const { imp, doc } of leidos) {
          if (!doc) throw new Error(this.noExiste(datos.entidad, imp.idDocumento));
          validarDocumentoImputable(doc, datos.tipo, datos.entidad);
          // tira Error si supera el saldo
          imputaciones.push(this.imputarDocumento(escrituras, doc, datos.tipo, imp.importe, datos.fecha, 'directa'));
        }

        const movimiento = armarMovimiento({ datos, numero: n.numero, fechaRegistro, usuario, imputaciones });
        escrituras.push({ coleccion: this.COLECCION, id: idMovimiento, modo: 'crear', data: movimiento });

        await this.logRegistro.agregarAlBatch(
          escrituras, accion, this.COLECCION, idMovimiento,
          `${etiqueta}${concepto} ${n.numero} — ${datos.entidad.tipo} ${datos.entidad.razonSocial} — ` +
          `$ ${movimiento.total.toFixed(2)} — ${imputaciones.length} comprobante(s)` +
          (movimiento.sinImputar > 0 ? ` — sin imputar $ ${movimiento.sinImputar.toFixed(2)}` : ''),
          null,
        );

        return { escrituras, resultado: n.numero };
      });

      return {
        exito: true,
        mensaje: `${etiqueta} ${numero} registrado por $ ${totalMedios(datos.medios).toFixed(2)}.`,
        objeto: { idMovimiento, numero },
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        accion, this.COLECCION, idMovimiento, `Error al registrar ${etiqueta.toLowerCase()}: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `No se pudo registrar el ${etiqueta.toLowerCase()}: ${e?.message ?? e}` };
    }
  }

  /** Registra un AJUSTE (F7a): baja el saldo de comprobantes facturados de
   *  la entidad sin mover dinero (incobrable, bonificación, redondeo, otro).
   *  Transacción: lee el numerador AJ y cada InformeLiq (facturado, de la
   *  entidad, con saldo suficiente; incobrable = saldo completo); a cada
   *  informe le suma el importe a totalAjustado y recalcula saldo y
   *  estadoFinanciero ('incobrable' si el motivo lo es); escribe el ajuste
   *  (sin medios, nada sin imputar), el numerador y un log AJUSTAR. Se
   *  revierte con anular(), como cualquier movimiento. */
  async registrarAjuste(d: DatosAjusteFin): Promise<Resultado<ResultadoMovimientoFin>> {
    const datos = normalizarDatosAjuste(d);
    const error = validarDatosAjuste(datos, toISODateString(new Date()));
    if (error) return { exito: false, mensaje: error };

    // Afuera del callback: puede reintentarse y tiene que ser puro.
    const idMovimiento = this.db.generarId(this.COLECCION);
    const fechaRegistro = new Date().toISOString();
    const usuario = this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido';
    const motivo = ETIQUETA_MOTIVO_AJUSTE[datos.motivo];

    try {
      const r = await this.db.commitEnTransaccion<{ numero: string; total: number }>(async (tx) => {
        const escrituras: EscrituraBatch[] = [];

        const n = await this.numerador.leerProximoNumeroMovimientoFin(tx, 'ajuste');
        const leidos = await Promise.all(datos.imputaciones.map(async imp => ({
          imp,
          doc: await this.leerDocumento(tx, datos.entidad, imp.idDocumento),
        })));
        // — fin de lecturas —

        escrituras.push(n.escritura);
        const imputaciones: ImputacionFin[] = [];
        for (const { imp, doc } of leidos) {
          if (!doc) throw new Error(this.noExiste(datos.entidad, imp.idDocumento));
          validarDocumentoImputable(doc, 'ajuste', datos.entidad);
          // B5b: un incobrable es plata que no vamos a cobrar — sólo sobre un
          // documento ingreso, sea cual sea el lado que declaró el caller.
          if (datos.motivo === 'incobrable' && sentidoDeDocumento(doc) !== 'ingreso') {
            throw new Error(`${this.saldoDocumento(doc).numero} es un egreso: un incobrable sólo va sobre lo que nos deben.`);
          }
          const { saldo, numero } = this.saldoDocumento(doc);
          const errorImporte = validarImporteAjuste(datos.motivo, saldo, imp.importe, numero);
          if (errorImporte) throw new Error(errorImporte);
          // tira Error si supera el saldo
          imputaciones.push(this.imputarDocumento(
            escrituras, doc, 'ajuste', imp.importe, datos.fecha, 'directa', datos.motivo === 'incobrable',
          ));
        }

        const ajuste = armarAjuste({ datos, numero: n.numero, fechaRegistro, usuario, imputaciones });
        escrituras.push({ coleccion: this.COLECCION, id: idMovimiento, modo: 'crear', data: ajuste });

        await this.logRegistro.agregarAlBatch(
          escrituras, 'AJUSTAR', this.COLECCION, idMovimiento,
          `Ajuste (${motivo.toLowerCase()}) ${n.numero} — ${datos.entidad.tipo} ${datos.entidad.razonSocial} — ` +
          `$ ${ajuste.total.toFixed(2)} — ${imputaciones.map(i => i.numeroDocumento).join(', ')}` +
          (datos.observaciones ? ` — ${datos.observaciones}` : ''),
          null,
        );

        return { escrituras, resultado: { numero: n.numero, total: ajuste.total } };
      });

      return {
        exito: true,
        mensaje: `Ajuste ${r.numero} (${motivo.toLowerCase()}) registrado por $ ${r.total.toFixed(2)}.`,
        objeto: { idMovimiento, numero: r.numero },
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'AJUSTAR', this.COLECCION, idMovimiento, `Error al registrar el ajuste: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `No se pudo registrar el ajuste: ${e?.message ?? e}` };
    }
  }

  /** Cierra (todo o parte de) el saldo sin imputar de un cobro o pago con
   *  un AJUSTE (F7b): anticipo o préstamo que no se recupera (incobrable,
   *  por el saldo completo), saldo a favor de un cliente que no se usa
   *  (redondeo / otro). Transacción: numerador AJ + movimiento original
   *  (vigente, con saldo); escribe el AJ (imputado al original), suma al
   *  original la imputación espejo (origen 'cierre') que le baja el
   *  sinImputar, y un log AJUSTAR. Se revierte anulando el AJ. */
  async cerrarSaldo(idMovimiento: string, d: DatosCierreSaldo): Promise<Resultado<ResultadoMovimientoFin>> {
    const datos = normalizarCierreSaldo(d);
    const hoy = toISODateString(new Date());

    // Afuera del callback: puede reintentarse y tiene que ser puro.
    const idAjuste = this.db.generarId(this.COLECCION);
    const fechaRegistro = new Date().toISOString();
    const usuario = this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido';

    try {
      const r = await this.db.commitEnTransaccion<{ numero: string; origen: string }>(async (tx) => {
        const n = await this.numerador.leerProximoNumeroMovimientoFin(tx, 'ajuste');
        const mov = await this.db.leerEnTransaccion<MovimientoFin>(tx, this.COLECCION, idMovimiento);
        // — fin de lecturas —
        if (!mov) throw new Error(`No existe el movimiento ${idMovimiento}.`);
        const error = validarCierreSaldo(mov, datos, hoy);
        if (error) throw new Error(error);

        const ajuste = armarCierreSaldo({
          mov, idMovimientoOrigen: idMovimiento, datos, numero: n.numero, fechaRegistro, usuario,
        });
        const espejo = imputacionSobreMovimiento(
          { id: idAjuste, numero: n.numero, total: ajuste.total }, mov.sinImputar, ajuste.total, datos.fecha, 'cierre',
        );
        const escrituras: EscrituraBatch[] = [
          n.escritura,
          { coleccion: this.COLECCION, id: idAjuste, modo: 'crear', data: ajuste },
          { coleccion: this.COLECCION, id: idMovimiento, modo: 'actualizar', data: acumularImputaciones(mov, [espejo]) },
        ];

        await this.logRegistro.agregarAlBatch(
          escrituras, 'AJUSTAR', this.COLECCION, idAjuste,
          `Cierre de saldo (${ETIQUETA_MOTIVO_AJUSTE[datos.motivo].toLowerCase()}) ${n.numero} — ` +
          `${mov.entidad.tipo} ${mov.entidad.razonSocial} — $ ${ajuste.total.toFixed(2)} del saldo sin imputar de ${mov.numero}` +
          (datos.observaciones ? ` — ${datos.observaciones}` : ''),
          null,
        );

        return { escrituras, resultado: { numero: n.numero, origen: mov.numero } };
      });

      return {
        exito: true,
        mensaje: `Ajuste ${r.numero} registrado: se cerraron $ ${datos.importe.toFixed(2)} del saldo de ${r.origen}.`,
        objeto: { idMovimiento: idAjuste, numero: r.numero },
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'AJUSTAR', this.COLECCION, idAjuste, `Error al cerrar el saldo de ${idMovimiento}: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `No se pudo cerrar el saldo: ${e?.message ?? e}` };
    }
  }

  /** Devolución (F7b) contra el saldo sin imputar de un cobro o pago: al
   *  cliente que pagó de más se le PAGA (OPG); el chofer / proveedor que
   *  devuelve un adelanto genera un COBRO (RC). Transacción: numerador del
   *  tipo inverso + movimiento original (vigente, con saldo); escribe la
   *  devolución (un medio, imputada al original), la imputación espejo en el
   *  original (origen 'devolucion') y un log PAGAR / COBRAR. Se revierte
   *  anulando la devolución. */
  async registrarDevolucion(idMovimiento: string, d: DatosDevolucion): Promise<Resultado<ResultadoMovimientoFin>> {
    const datos = normalizarDevolucion(d);
    const hoy = toISODateString(new Date());

    // Afuera del callback: puede reintentarse y tiene que ser puro.
    const idDevolucion = this.db.generarId(this.COLECCION);
    const fechaRegistro = new Date().toISOString();
    const usuario = this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido';

    try {
      const r = await this.db.commitEnTransaccion<{ numero: string; origen: string; accion: 'COBRAR' | 'PAGAR' }>(async (tx) => {
        const mov = await this.db.leerEnTransaccion<MovimientoFin>(tx, this.COLECCION, idMovimiento);
        if (!mov) throw new Error(`No existe el movimiento ${idMovimiento}.`);
        const tipo = tipoDevolucionDe(mov.tipo);
        const n = await this.numerador.leerProximoNumeroMovimientoFin(tx, tipo);
        // — fin de lecturas —
        const error = validarDevolucion(mov, datos, hoy);
        if (error) throw new Error(error);

        const devolucion = armarDevolucion({
          mov, idMovimientoOrigen: idMovimiento, datos, numero: n.numero, fechaRegistro, usuario,
        });
        const espejo = imputacionSobreMovimiento(
          { id: idDevolucion, numero: n.numero, total: devolucion.total }, mov.sinImputar, devolucion.total, datos.fecha, 'devolucion',
        );
        const escrituras: EscrituraBatch[] = [
          n.escritura,
          { coleccion: this.COLECCION, id: idDevolucion, modo: 'crear', data: devolucion },
          { coleccion: this.COLECCION, id: idMovimiento, modo: 'actualizar', data: acumularImputaciones(mov, [espejo]) },
        ];

        const accion = tipo === 'cobro' ? 'COBRAR' : 'PAGAR';
        await this.logRegistro.agregarAlBatch(
          escrituras, accion, this.COLECCION, idDevolucion,
          `Devolución ${n.numero} — ${mov.entidad.tipo} ${mov.entidad.razonSocial} — $ ${devolucion.total.toFixed(2)} ` +
          `contra el saldo sin imputar de ${mov.numero}` + (datos.observaciones ? ` — ${datos.observaciones}` : ''),
          null,
        );

        return { escrituras, resultado: { numero: n.numero, origen: mov.numero, accion } };
      });

      return {
        exito: true,
        mensaje: `Devolución ${r.numero} registrada por $ ${datos.medio.importe.toFixed(2)} contra el saldo de ${r.origen}.`,
        objeto: { idMovimiento: idDevolucion, numero: r.numero },
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'PAGAR', this.COLECCION, idDevolucion, `Error al registrar la devolución contra ${idMovimiento}: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `No se pudo registrar la devolución: ${e?.message ?? e}` };
    }
  }

  /** Anula un movimiento ENTERO (F10: no se edita; motivo obligatorio).
   *  Transacción: relee el movimiento (vigente, sin compensaciones) y cada
   *  InformeLiq imputado; a cada informe le devuelve lo que este movimiento
   *  le imputó (lo resta del acumulado — totalCobrado; totalAjustado en un
   *  ajuste — y recalcula saldo y estadoFinanciero), y lo mismo a cada
   *  comprobante externo (totalPagado / totalAjustado); marca el movimiento
   *  'anulado' con quién, cuándo y por qué (conserva número, medios e
   *  imputaciones como registro) y agrega un log ANULAR con diff.
   *  El saldo sin imputar de un movimiento anulado deja de contar: las
   *  consultas filtran por estado 'vigente'. */
  async anular(idMovimiento: string, motivo: string): Promise<Resultado<void>> {
    const motivoLimpio = (motivo ?? '').trim();
    if (!motivoLimpio) return { exito: false, mensaje: 'Falta el motivo de la anulación.' };

    // Afuera del callback: puede reintentarse y tiene que ser puro.
    const usuario = this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido';
    const fecha = new Date().toISOString();

    try {
      const r = await this.db.commitEnTransaccion<{ numero: string; comprobantes: number }>(async (tx) => {
        const mov = await this.db.leerEnTransaccion<MovimientoFin>(tx, this.COLECCION, idMovimiento);
        if (!mov) throw new Error(`No existe el movimiento ${idMovimiento}.`);
        const error = validarAnulable(mov);
        if (error) throw new Error(error);

        const reversiones = reversionesDe(mov.imputaciones ?? []);
        // Reparto exhaustivo por tipo de documento (PE-16): un tipo nuevo no compila sin su rama.
        const reparto = repartirReversiones(reversiones);
        const leidos = await Promise.all(reparto.informeLiq.map(async rev => ({
          rev,
          liq: await this.db.leerEnTransaccion<InformeLiqNuevo>(tx, this.COL_LIQ, rev.idDocumento),
        })));
        // F7b: un cierre de saldo o una devolución apuntan a OTRO movimiento.
        const originales = await Promise.all(reparto.movimientoFin.map(async rev => ({
          rev,
          orig: await this.db.leerEnTransaccion<MovimientoFin>(tx, this.COLECCION, rev.idDocumento),
        })));
        // B5a: el comprobante externo recupera su saldo, como el informe.
        const comprobantes = await Promise.all(reparto.comprobanteExterno.map(async rev => ({
          rev,
          comp: await this.db.leerEnTransaccion<ComprobanteExterno>(tx, this.COL_COMP, rev.idDocumento),
        })));
        // — fin de lecturas —

        const escrituras: EscrituraBatch[] = [];
        const acumulado = acumuladoDeMovimiento(mov.tipo);
        for (const { rev, liq } of leidos) {
          if (!liq) throw new Error(`No existe el informe de liquidación ${rev.numeroDocumento}. Anulación abortada.`);
          if (liq.estado !== 'facturado') {
            throw new Error(
              `El informe ${rev.numeroDocumento} está en estado '${liq.estado}' (se esperaba 'facturado'). Anulación abortada.`,
            );
          }
          const vfAntes = normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total);
          const vf = aplicarImporte(vfAntes, acumulado, -rev.importe);   // tira Error si el acumulado quedaría negativo
          this.informeLiqServ.agregarEscrituraInformeLiqParcial(escrituras, rev.idDocumento, {
            valoresFinancieros: vf,
            estadoFinanciero: estadoFinancieroDe(vf, liq.estadoFinanciero),
          });
        }

        // Un comprobante con importes aplicados no se puede anular (rechazoAnulacion,
        // B4a): uno anulado con esta imputación es una inconsistencia y aborta.
        const acumuladoComp = acumuladoComprobanteDeMovimiento(mov.tipo);
        for (const { rev, comp } of comprobantes) {
          if (!comp) throw new Error(`No existe el comprobante externo ${rev.numeroDocumento}. Anulación abortada.`);
          if (comp.estado !== 'vigente') {
            throw new Error(`El comprobante ${rev.numeroDocumento} está anulado (se esperaba 'vigente'). Anulación abortada.`);
          }
          const vf = aplicarImporteComprobante(comp.valoresFinancieros, acumuladoComp, -rev.importe);
          escrituras.push({
            coleccion: this.COL_COMP, id: rev.idDocumento, modo: 'actualizar',
            data: { valoresFinancieros: vf, estadoFinanciero: estadoFinancieroComprobanteDe(vf, comp.estadoFinanciero) },
          });
        }

        // F7b: el movimiento original recupera su saldo sin imputar.
        for (const { rev, orig } of originales) {
          if (!orig) throw new Error(`No existe el movimiento ${rev.numeroDocumento}. Anulación abortada.`);
          escrituras.push({
            coleccion: this.COLECCION, id: rev.idDocumento, modo: 'actualizar',
            data: quitarImputacionesDe(orig, { tipo: 'movimientoFin', id: idMovimiento }),
          });
        }

        const anulacion: Anulacion = { motivo: motivoLimpio, usuario, fecha };
        escrituras.push({
          coleccion: this.COLECCION, id: idMovimiento, modo: 'actualizar',
          data: { estado: 'anulado', anulacion },
        });

        await this.logRegistro.agregarAlBatch(
          escrituras, 'ANULAR', this.COLECCION, idMovimiento,
          `Anulación del ${ETIQUETA_TIPO_MOVIMIENTO[mov.tipo].toLowerCase()} ${mov.numero} — ` +
          `${mov.entidad.tipo} ${mov.entidad.razonSocial} — $ ${mov.total.toFixed(2)} — motivo: ${motivoLimpio} — ` +
          `${reversiones.length} comprobante(s) recuperan saldo`,
          mov,
        );

        return { escrituras, resultado: { numero: mov.numero, comprobantes: reversiones.length } };
      });

      return {
        exito: true,
        mensaje: `Movimiento ${r.numero} anulado.` +
          (r.comprobantes > 0 ? ` ${r.comprobantes} comprobante(s) recuperaron su saldo.` : ''),
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'ANULAR', this.COLECCION, idMovimiento, `Error al anular el movimiento: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `No se pudo anular: ${e?.message ?? e}` };
    }
  }

  /** Aplica el saldo sin imputar de un cobro o pago (saldo a favor del
   *  cliente, anticipo o préstamo) a comprobantes facturados de la MISMA
   *  entidad. Transacción: relee el movimiento (vigente, con saldo) y cada
   *  InformeLiq (facturado, de la entidad, con saldo); a cada informe le
   *  suma el importe a totalCobrado y recalcula saldo y estadoFinanciero;
   *  agrega al movimiento las imputaciones (origen 'saldo', fecha = hoy) y
   *  recalcula totalImputado / sinImputar; log IMPUTAR. Si después se anula
   *  el movimiento, anular() revierte también estas imputaciones. */
  async imputarSaldo(idMovimiento: string, solicitudes: ImputacionSolicitada[]): Promise<Resultado<void>> {
    const pedidas = normalizarSolicitudes(solicitudes);
    if (pedidas.length === 0) return { exito: false, mensaje: 'Elegí al menos un comprobante.' };

    // Afuera del callback: puede reintentarse y tiene que ser puro.
    const fecha = toISODateString(new Date());

    try {
      const r = await this.db.commitEnTransaccion<{ numero: string; importe: number; comprobantes: number; sinImputar: number }>(
        async (tx) => {
          const mov = await this.db.leerEnTransaccion<MovimientoFin>(tx, this.COLECCION, idMovimiento);
          if (!mov) throw new Error(`No existe el movimiento ${idMovimiento}.`);
          const error = validarImputacionSaldo(mov, pedidas);
          if (error) throw new Error(error);

          const leidos = await Promise.all(pedidas.map(async imp => ({
            imp,
            doc: await this.leerDocumento(tx, mov.entidad, imp.idDocumento),
          })));
          // — fin de lecturas —

          const escrituras: EscrituraBatch[] = [];
          const nuevas: ImputacionFin[] = [];
          for (const { imp, doc } of leidos) {
            if (!doc) throw new Error(this.noExiste(mov.entidad, imp.idDocumento));
            validarDocumentoImputable(doc, mov.tipo, mov.entidad);
            // tira Error si supera el saldo
            nuevas.push(this.imputarDocumento(escrituras, doc, mov.tipo, imp.importe, fecha, 'saldo'));
          }

          const campos = acumularImputaciones(mov, nuevas);
          escrituras.push({ coleccion: this.COLECCION, id: idMovimiento, modo: 'actualizar', data: campos });

          const importe = redondear2(nuevas.reduce((acc, i) => acc + i.importe, 0));
          await this.logRegistro.agregarAlBatch(
            escrituras, 'IMPUTAR', this.COLECCION, idMovimiento,
            `Imputación de saldo del ${ETIQUETA_TIPO_MOVIMIENTO[mov.tipo].toLowerCase()} ${mov.numero} — ` +
            `${mov.entidad.tipo} ${mov.entidad.razonSocial} — $ ${importe.toFixed(2)} a ${nuevas.length} comprobante(s) — ` +
            `queda sin imputar $ ${campos.sinImputar.toFixed(2)}`,
          );

          return {
            escrituras,
            resultado: { numero: mov.numero, importe, comprobantes: nuevas.length, sinImputar: campos.sinImputar },
          };
        },
      );

      return {
        exito: true,
        mensaje: `Se imputaron $ ${r.importe.toFixed(2)} de ${r.numero} a ${r.comprobantes} comprobante(s).` +
          (r.sinImputar > 0 ? ` Quedan $ ${r.sinImputar.toFixed(2)} sin imputar.` : ''),
      };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'IMPUTAR', this.COLECCION, idMovimiento, `Error al imputar saldo: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `No se pudo imputar: ${e?.message ?? e}` };
    }
  }

  // ---------------------------------------------------------------------------
  // El documento que imputa un movimiento (B5b): un InformeLiq o un
  // comprobante externo, según la contraparte
  // ---------------------------------------------------------------------------

  /** Lee en la transacción el documento `id` que imputa un movimiento de
   *  `entidad`. La colección sale de la contraparte (tipoDocumentoDeContraparte):
   *  una cuenta tiene documentos de una sola colección. */
  private async leerDocumento(tx: Transaction, entidad: EntidadMovimientoFin, id: string): Promise<DocumentoConDeuda | null> {
    const tipo = tipoDocumentoDeContraparte(entidad.tipo);
    switch (tipo) {
      case 'informeLiq': {
        const liq = await this.db.leerEnTransaccion<InformeLiqNuevo>(tx, this.COL_LIQ, id);
        return liq ? { tipo, id, liq } : null;
      }
      case 'comprobanteExterno': {
        const comprobante = await this.db.leerEnTransaccion<ComprobanteExterno>(tx, this.COL_COMP, id);
        return comprobante ? { tipo, id, comprobante } : null;
      }
      default:
        return tipo satisfies never;
    }
  }

  private noExiste(entidad: EntidadMovimientoFin, id: string): string {
    return tipoDocumentoDeContraparte(entidad.tipo) === 'informeLiq'
      ? `No existe el informe de liquidación ${id}.`
      : `No existe el comprobante externo ${id}.`;
  }

  /** Saldo actual y número del documento, para los mensajes y las reglas del
   *  ajuste. */
  private saldoDocumento(doc: DocumentoConDeuda): { saldo: number; numero: string } {
    switch (doc.tipo) {
      case 'informeLiq':
        return {
          saldo: normalizarValoresFinancieros(doc.liq.valoresFinancieros, doc.liq.valores.total).saldo,
          numero: numeroDeDocumento(doc),
        };
      case 'comprobanteExterno':
        return { saldo: redondear2(doc.comprobante.valoresFinancieros.saldo), numero: numeroDeDocumento(doc) };
      default:
        return doc satisfies never;
    }
  }

  /** Imputa `importe` al documento desde un movimiento de `tipoMovimiento`:
   *  empuja la escritura parcial de sus valores financieros y devuelve el
   *  snapshot de la imputación. Es el ÚNICO camino que mueve el saldo de un
   *  documento al imputar: aplicarImporte (informe) y aplicarImporteComprobante
   *  (comprobante externo), que tiran Error si el saldo quedaría negativo.
   *  `incobrable`: el ajuste con ese motivo deja el documento 'incobrable'. */
  private imputarDocumento(
    escrituras: EscrituraBatch[],
    doc: DocumentoConDeuda,
    tipoMovimiento: TipoMovimientoFin,
    importe: number,
    fecha: string,
    origen: OrigenImputacionFin,
    incobrable = false,
  ): ImputacionFin {
    switch (doc.tipo) {
      case 'informeLiq': {
        const vfAntes = normalizarValoresFinancieros(doc.liq.valoresFinancieros, doc.liq.valores.total);
        const vf = aplicarImporte(vfAntes, acumuladoDeMovimiento(tipoMovimiento), importe);
        this.informeLiqServ.agregarEscrituraInformeLiqParcial(escrituras, doc.id, {
          valoresFinancieros: vf,
          estadoFinanciero: incobrable ? 'incobrable' : estadoFinancieroDe(vf, doc.liq.estadoFinanciero),
        });
        return armarImputacion(doc.liq, doc.id, vfAntes, importe, fecha, origen);
      }
      case 'comprobanteExterno': {
        const vfAntes = doc.comprobante.valoresFinancieros;
        const vf = aplicarImporteComprobante(vfAntes, acumuladoComprobanteDeMovimiento(tipoMovimiento), importe);
        escrituras.push({
          coleccion: this.COL_COMP, id: doc.id, modo: 'actualizar',
          data: {
            valoresFinancieros: vf,
            estadoFinanciero: incobrable ? 'incobrable' : estadoFinancieroComprobanteDe(vf, doc.comprobante.estadoFinanciero),
          },
        });
        return armarImputacionComprobante(doc.comprobante, doc.id, vfAntes, importe, fecha, origen);
      }
      default:
        return doc satisfies never;
    }
  }
}
