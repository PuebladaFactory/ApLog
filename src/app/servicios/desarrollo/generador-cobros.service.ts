import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from 'src/environments/environment';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { ConId } from 'src/app/interfaces/conId';
import { EntidadMovimientoFin, MedioMovimientoFin, MovimientoFin } from 'src/app/interfaces/movimiento-fin';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { LimpiezaDemoService } from 'src/app/servicios/desarrollo/limpieza-demo.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { finDeMes, sumarDias } from 'src/app/shared/utils/fecha.util';
import { FinanzasConsultaService } from 'src/app/servicios/finanzas-nueva/finanzas-consulta.service';
import { MovimientoFinService } from 'src/app/servicios/finanzas-nueva/movimiento-fin.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { Azar } from 'src/app/shared/utils/azar.util';
import { fechaBaseAntiguedad } from 'src/app/shared/utils/cuentas-finanzas.util';
import { nombreEntidadRef } from 'src/app/shared/utils/entidad-informe.util';
import { normalizarValoresFinancieros, redondear2 } from 'src/app/shared/utils/finanzas.util';
import { DatosMovimientoFin } from 'src/app/shared/utils/movimiento-fin.util';

/** G4b: qué genera una corrida. 'anticipos' va ANTES del Generador de
 *  circuito (anticipos sin imputar, fechados dentro del mes de las
 *  operaciones); 'cobros' va DESPUÉS (imputa esos anticipos y registra
 *  cobros y pagos sobre lo facturado). */
export type ModoCobros = 'anticipos' | 'cobros';

export interface ParametrosCobros {
  modo: ModoCobros;
  desde: string;               // 'YYYY-MM' — solo modo 'anticipos' (primer mes, inclusive)
  hasta: string;               // 'YYYY-MM' — solo modo 'anticipos' (último mes, inclusive)
  semilla: number;
  pctMorosos: number;          // clientes: facturas que no se cobran nunca (0..1)
  pctAtrasados: number;        // clientes: se cobran a 61–120 días en vez de 30–60 (0..1)
  pctParciales: number;        // clientes, de lo que se cobra: primero 40–80 %, el resto 20–40 días después (0..1)
  pctRetencion: number;        // cobros con retención de IIBB del 2,5 % (0..1)
  pctSaldoAFavor: number;      // cobros completos que pagan de más (1–5 %): queda saldo a favor (0..1)
  pctPagosPendientes: number;  // choferes/proveedores: facturas que todavía no se pagan (0..1)
  pctAnticipos: number;        // modo 'anticipos': por chofer/proveedor y mes con operaciones, prob. de un anticipo (0..1)
}

/** Porcentajes de cada modo (los demás se ignoran en esa corrida). */
export type ClavePctCobros = Exclude<keyof ParametrosCobros, 'modo' | 'desde' | 'hasta' | 'semilla'>;

export const PARAMETROS_COBROS_POR_DEFECTO: Omit<ParametrosCobros, 'modo' | 'desde' | 'hasta' | 'semilla'> = {
  pctMorosos: 0.05,
  pctAtrasados: 0.15,
  pctParciales: 0.10,
  pctRetencion: 0.30,
  pctSaldoAFavor: 0.05,
  pctPagosPendientes: 0.03,
  pctAnticipos: 0.25,
};

/** Un anticipo o préstamo con saldo sin imputar, con lo que el plan todavía
 *  no le asignó a ningún informe. */
interface AnticipoDisponible {
  mov: ConId<MovimientoFin>;
  disponible: number;
}

/** Un movimiento que el plan va a registrar. */
export interface MovimientoPlaneado {
  etiqueta: string;
  total: number;                  // Σ medios
  datos: DatosMovimientoFin;
}

/** Un anticipo que el plan va a imputar a un informe facturado
 *  (MovimientoFinService.imputarSaldo), antes de cobrar o pagar el resto. */
export interface ImputacionPlaneada {
  etiqueta: string;
  idMovimiento: string;
  idInfLiq: string;
  importe: number;
}

export interface ResumenCobros {
  facturadosCliente: number;      // InformeLiq de clientes facturados con saldo (entrada)
  facturadosPago: number;         // ídem choferes/proveedores
  cobros: number;
  totalCobrado: number;
  conRetencion: number;
  parciales: number;              // facturas cobradas en dos partes (o con la segunda todavía pendiente)
  conSaldoAFavor: number;
  pagos: number;
  totalPagado: number;
  imputacionesAnticipo: number;   // modo 'cobros': anticipo/préstamo × informe imputados con imputarSaldo
  totalImputadoAnticipos: number;
  anticipos: number;
  totalAnticipos: number;
  gruposAnticipo: number;         // modo 'anticipos': chofer/proveedor × mes con operaciones evaluados
  quedanAbiertosCliente: number;  // facturas de clientes que quedan con saldo (morosas, no vencidas o parciales)
  quedanAbiertosPago: number;     // ídem choferes/proveedores
}

export interface PlanCobros {
  parametros: ParametrosCobros;
  hoy: string;
  movimientos: MovimientoPlaneado[];
  imputaciones: ImputacionPlaneada[];   // solo modo 'cobros'; se aplican antes de los movimientos
  resumen: ResumenCobros;
}

export interface ErrorCobros {
  movimiento: string;
  mensaje: string;
}

export interface ResultadoCobros {
  idLote: string;
  registrados: number;
  imputados: number;              // imputaciones de anticipos aplicadas
  errores: ErrorCobros[];
}

/** Generador de COBROS Y PAGOS de prueba (solo DEMO, rol dev) — Frente
 *  Finanzas G2. Sobre los InformeLiq FACTURADOS con saldo (lo que dejó el
 *  Generador de circuito) registra movimientos con la función REAL
 *  (MovimientoFinService.registrar), con fechas realistas respecto de la
 *  fecha de la factura y nunca futuras. Dos modos (G4b):
 *   - 'anticipos' (ANTES del Generador de circuito): por chofer/proveedor y
 *     mes del rango con InformeOp, con probabilidad pctAnticipos, un
 *     anticipo entre el día 5 y el 25 del mes (nunca futuro) por el 10–25 %
 *     del total de ese mes (redondeo $ 1.000), sin imputar. El circuito no
 *     los toca: factura las liquidaciones por el total.
 *   - 'cobros' (DESPUÉS del circuito). Antes de cobrar o pagar un informe
 *     facturado, si la entidad tiene anticipos o préstamos con saldo sin
 *     imputar y fecha ≤ la del cobro/pago, los imputa a ese informe
 *     (MovimientoFinService.imputarSaldo, el camino real; del más viejo al
 *     más nuevo, por el menor entre lo disponible y el saldo) y cobra o paga
 *     sólo el resto. LIMITACIÓN: imputarSaldo fecha la imputación con el
 *     día de hoy y no recibe la fecha a propósito (un parámetro así, llegado
 *     a la UI, permitiría retrodatar una imputación real). En demo, un
 *     anticipo imputado tiene fecha de hoy sobre una factura de meses atrás.
 *   - Clientes: cobro a 30–60 días; una parte se atrasa (61–120) y otra no
 *     se cobra (morosos). Algunos en dos partes, algunos con retención de
 *     IIBB, algunos pagan de más (saldo a favor). Medio: transferencia o
 *     e-cheq. Lo que caería después de hoy queda abierto (antigüedad real).
 *   - Choferes/proveedores: pago a 2–10 días de su factura (transferencia o
 *     efectivo); unos pocos quedan pendientes.
 *  Un movimiento por factura (o dos si es parcial). Se registran en orden de
 *  fecha (la numeración RC/OPG queda cronológica). Reproducible: misma
 *  semilla + mismos datos = mismo plan. NO es idempotente: correrlo dos
 *  veces cobra lo que quedó abierto; para rehacer, Limpieza de demo y
 *  regenerar. Lote en `generacionesPrueba` (tipo 'anticipos' o 'cobros').
 *  Diseño: claude/diseno-finanzas.md (G2). */
@Injectable({ providedIn: 'root' })
export class GeneradorCobrosService {

  private db = inject(DbFirestoreService);
  private consulta = inject(FinanzasConsultaService);
  private movimientos = inject(MovimientoFinService);
  private usuarioSesion = inject(UsuarioSesionService);

  private readonly COL_LOTES = 'generacionesPrueba';
  private readonly MAX_MESES = 12;
  private readonly ORDEN_TIPOS = ['cliente', 'chofer', 'proveedor'];
  private readonly BANCOS = ['Banco Nación', 'Banco Provincia', 'Banco Galicia', 'Banco Santander', 'BBVA', 'Banco Macro'];
  private readonly OBSERVACION = 'Generado por el Generador de cobros y pagos (demo).';

  esEntornoDemo(): boolean {
    return environment.firebase.projectId === LimpiezaDemoService.PROYECTO_DEMO;
  }

  /** Arma el plan en memoria. Solo lee; no escribe nada. */
  async planificar(p: ParametrosCobros): Promise<PlanCobros> {
    this.verificarEntorno();
    this.validarParametros(p);

    const azar = new Azar(p.semilla);
    const hoy = toISODateString(new Date());
    if (p.modo === 'anticipos') return this.planificarAnticipos(p, azar, hoy);
    const abiertos = (await firstValueFrom(this.consulta.observarInformesAbiertos()))
      .sort((a, b) =>
        this.ORDEN_TIPOS.indexOf(a.tipo) - this.ORDEN_TIPOS.indexOf(b.tipo) ||
        nombreEntidadRef(a.entidad).localeCompare(nombreEntidadRef(b.entidad)) ||
        (a.numeroInterno ?? '').localeCompare(b.numeroInterno ?? '') ||
        a.idInfLiq.localeCompare(b.idInfLiq));
    const facturados = abiertos.filter(l => l.estado === 'facturado');
    const disponibles = this.anticiposDisponibles(await firstValueFrom(this.consulta.observarMovimientosConSaldo()));

    const movimientos: MovimientoPlaneado[] = [];
    const imputaciones: ImputacionPlaneada[] = [];
    const r = this.resumenVacio();

    for (const liq of facturados) {
      const saldoFacturado = normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total).saldo;
      if (!(saldoFacturado > 0)) continue;
      const fechaFactura = liq.factura?.fecha ?? fechaBaseAntiguedad(liq);
      const entidad = this.entidadDe(liq);
      const nro = liq.numeroInterno ?? liq.idInfLiq;

      if (liq.tipo === 'cliente') {
        r.facturadosCliente++;
        const sorteo = azar.siguiente();
        if (sorteo < p.pctMorosos) {
          r.quedanAbiertosCliente++;
          continue;
        }
        const dias = sorteo < p.pctMorosos + p.pctAtrasados ? azar.entero(61, 120) : azar.entero(30, 60);
        const fecha = sumarDias(fechaFactura, dias);
        if (fecha > hoy) {
          r.quedanAbiertosCliente++;
          continue;
        }
        const saldo = this.imputarAnticipos(liq, entidad, fecha, saldoFacturado, disponibles, imputaciones, r);
        if (!(saldo > 0)) continue;

        if (azar.chance(p.pctParciales)) {
          r.parciales++;
          const primera = redondear2(saldo * azar.entero(40, 80) / 100);
          movimientos.push(this.cobro(entidad, fecha, primera, [{ idDocumento: liq.idInfLiq, importe: primera }], azar, p, r,
            `Cobro parcial ${nro}`));
          const fecha2 = sumarDias(fecha, azar.entero(20, 40));
          if (fecha2 > hoy) {
            r.quedanAbiertosCliente++;
            continue;
          }
          const resto = redondear2(saldo - primera);
          movimientos.push(this.cobro(entidad, fecha2, resto, [{ idDocumento: liq.idInfLiq, importe: resto }], azar, p, r,
            `Cobro del resto ${nro}`));
          continue;
        }

        let total = saldo;
        if (azar.chance(p.pctSaldoAFavor)) {
          total = redondear2(saldo * (1 + azar.entero(1, 5) / 100));
          r.conSaldoAFavor++;
        }
        movimientos.push(this.cobro(entidad, fecha, total, [{ idDocumento: liq.idInfLiq, importe: saldo }], azar, p, r,
          `Cobro ${nro}`));
      } else {
        r.facturadosPago++;
        if (azar.chance(p.pctPagosPendientes)) {
          r.quedanAbiertosPago++;
          continue;
        }
        const fecha = sumarDias(fechaFactura, azar.entero(2, 10));
        if (fecha > hoy) {
          r.quedanAbiertosPago++;
          continue;
        }
        const saldo = this.imputarAnticipos(liq, entidad, fecha, saldoFacturado, disponibles, imputaciones, r);
        if (!(saldo > 0)) continue;
        movimientos.push({
          etiqueta: `Pago ${nro} — ${entidad.razonSocial}`,
          total: saldo,
          datos: this.datos('pago', entidad, fecha, 'normal', this.mediosPago(saldo, azar),
            [{ idDocumento: liq.idInfLiq, importe: saldo }]),
        });
        r.pagos++;
        r.totalPagado += saldo;
      }
    }

    return this.armarPlan(p, hoy, movimientos, r, imputaciones);
  }

  /** Anticipos y préstamos vigentes con saldo sin imputar, por entidad
   *  (`tipo|id`), del más viejo al más nuevo (fecha, número). El saldo a
   *  favor de un cobro que pagó de más (concepto 'normal') no entra: este
   *  paso reproduce la aplicación de un anticipo, no la de un saldo a favor.
   *  `disponible` es una copia que el plan va descontando. */
  private anticiposDisponibles(movs: ConId<MovimientoFin>[]): Map<string, AnticipoDisponible[]> {
    const porEntidad = new Map<string, AnticipoDisponible[]>();
    const ordenados = movs
      .filter(m => m.concepto === 'anticipo' || m.concepto === 'prestamo')
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero));
    for (const mov of ordenados) {
      const clave = `${mov.entidad.tipo}|${mov.entidad.id}`;
      const item = { mov, disponible: redondear2(mov.sinImputar) };
      const lista = porEntidad.get(clave);
      if (lista) lista.push(item); else porEntidad.set(clave, [item]);
    }
    return porEntidad;
  }

  /** Planifica la imputación al informe `liq` de los anticipos de la entidad
   *  con fecha ≤ `fecha` (el día en que se salda la factura), del más viejo
   *  al más nuevo, por el menor entre lo disponible y el saldo que queda.
   *  Descuenta de `disponibles` y devuelve el saldo que queda por cobrar o
   *  pagar. */
  private imputarAnticipos(
    liq: ConId<InformeLiqNuevo>,
    entidad: EntidadMovimientoFin,
    fecha: string,
    saldo: number,
    disponibles: Map<string, AnticipoDisponible[]>,
    imputaciones: ImputacionPlaneada[],
    r: ResumenCobros,
  ): number {
    let resto = saldo;
    for (const a of disponibles.get(`${entidad.tipo}|${entidad.id}`) ?? []) {
      if (!(resto > 0)) break;
      if (!(a.disponible > 0) || a.mov.fecha > fecha) continue;
      const importe = redondear2(Math.min(a.disponible, resto));
      a.disponible = redondear2(a.disponible - importe);
      resto = redondear2(resto - importe);
      imputaciones.push({
        etiqueta: `Imputación de ${a.mov.numero} a ${liq.numeroInterno ?? liq.idInfLiq} — ${entidad.razonSocial}`,
        idMovimiento: a.mov.idMovimiento,
        idInfLiq: liq.idInfLiq,
        importe,
      });
      r.imputacionesAnticipo++;
      r.totalImputadoAnticipos += importe;
    }
    return resto;
  }

  /** G4b — modo 'anticipos': por chofer/proveedor × mes del rango con
   *  InformeOp (cualquier estado salvo anulado), con probabilidad
   *  pctAnticipos, un anticipo sin imputar entre el día 5 y el 25 del mes
   *  (en el mes en curso, hasta hoy; meses futuros no) por el 10–25 % del
   *  total del mes, redondeado a $ 1.000. Orden determinista (tipo, nombre,
   *  id, mes). */
  private async planificarAnticipos(p: ParametrosCobros, azar: Azar, hoy: string): Promise<PlanCobros> {
    const desde = `${p.desde}-01`;
    const hasta = finDeMes(p.hasta);
    const informes = (await this.db.consultarPorRango<InformeOpNuevo>('informesOp', 'fecha', desde, hasta))
      .filter(i => i.tipo !== 'cliente' && i.estado !== 'anulado');

    const grupos = new Map<string, InformeOpNuevo[]>();
    for (const inf of informes) {
      const clave = `${inf.tipo}|${inf.entidad.id}|${inf.fecha.slice(0, 7)}`;
      const lista = grupos.get(clave);
      if (lista) lista.push(inf); else grupos.set(clave, [inf]);
    }
    const ordenados = [...grupos.values()].sort((a, b) =>
      this.ORDEN_TIPOS.indexOf(a[0].tipo) - this.ORDEN_TIPOS.indexOf(b[0].tipo) ||
      nombreEntidadRef(a[0].entidad).localeCompare(nombreEntidadRef(b[0].entidad)) ||
      a[0].entidad.id.localeCompare(b[0].entidad.id) ||
      a[0].fecha.slice(0, 7).localeCompare(b[0].fecha.slice(0, 7)));

    const movimientos: MovimientoPlaneado[] = [];
    const r = this.resumenVacio();
    const mesHoy = hoy.slice(0, 7);
    const diaHoy = Number(hoy.slice(8, 10));
    for (const lista of ordenados) {
      const mes = lista[0].fecha.slice(0, 7);
      if (mes > mesHoy) continue;
      r.gruposAnticipo++;
      if (!azar.chance(p.pctAnticipos)) continue;
      const diaMax = mes === mesHoy ? Math.min(25, diaHoy) : 25;
      const dia = azar.entero(Math.min(5, diaMax), diaMax);
      const fecha = `${mes}-${String(dia).padStart(2, '0')}`;
      const totalMes = lista.reduce((acc, i) => acc + (i.valores?.total ?? 0), 0);
      const importe = Math.max(1000, Math.round(totalMes * azar.entero(10, 25) / 100 / 1000) * 1000);
      const entidad = this.entidadDe(lista[0]);
      movimientos.push({
        etiqueta: `Anticipo ${mes} — ${entidad.razonSocial}`,
        total: importe,
        datos: this.datos('pago', entidad, fecha, 'anticipo', this.mediosPago(importe, azar), []),
      });
      r.anticipos++;
      r.totalAnticipos += importe;
    }
    return this.armarPlan(p, hoy, movimientos, r);
  }

  /** Orden de registro por fecha (numeración cronológica; estable) y
   *  totales redondeados. */
  private armarPlan(
    p: ParametrosCobros, hoy: string, movimientos: MovimientoPlaneado[], r: ResumenCobros,
    imputaciones: ImputacionPlaneada[] = [],
  ): PlanCobros {
    const ordenados = movimientos
      .map((m, i) => ({ m, i }))
      .sort((a, b) => a.m.datos.fecha.localeCompare(b.m.datos.fecha) || a.i - b.i)
      .map(x => x.m);
    return {
      parametros: { ...p },
      hoy,
      movimientos: ordenados,
      imputaciones,
      resumen: {
        ...r,
        totalCobrado: redondear2(r.totalCobrado),
        totalPagado: redondear2(r.totalPagado),
        totalImputadoAnticipos: redondear2(r.totalImputadoAnticipos),
        totalAnticipos: redondear2(r.totalAnticipos),
      },
    };
  }

  private resumenVacio(): ResumenCobros {
    return {
      facturadosCliente: 0, facturadosPago: 0, cobros: 0, totalCobrado: 0, conRetencion: 0, parciales: 0,
      conSaldoAFavor: 0, pagos: 0, totalPagado: 0, imputacionesAnticipo: 0, totalImputadoAnticipos: 0,
      anticipos: 0, totalAnticipos: 0, gruposAnticipo: 0, quedanAbiertosCliente: 0, quedanAbiertosPago: 0,
    };
  }

  /** Ejecuta el plan (lo vuelve a armar con los mismos parámetros): primero
   *  las imputaciones de anticipos con MovimientoFinService.imputarSaldo,
   *  después los movimientos con MovimientoFinService.registrar, uno por uno.
   *  Las imputaciones van primero porque el cobro o pago planeado es por el
   *  saldo que dejan. Los errores se registran y se sigue con el próximo. */
  async ejecutar(p: ParametrosCobros, alAvanzar: (mensaje: string) => void): Promise<ResultadoCobros> {
    this.verificarEntorno();
    alAvanzar('Armando el plan…');
    const plan = await this.planificar(p);

    const idLote = this.db.generarId(this.COL_LOTES);
    const errores: ErrorCobros[] = [];
    const idsMovimientos: string[] = [];
    let imputados = 0;

    await this.db.commitBatch([{
      coleccion: this.COL_LOTES,
      id: idLote,
      modo: 'crear',
      data: {
        tipo: plan.parametros.modo === 'anticipos' ? 'anticipos' : 'cobros',
        estado: 'en curso',
        usuario: this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido',
        inicio: new Date().toISOString(),
        fin: null,
        parametros: plan.parametros,
        resumenPlan: plan.resumen,
        registrados: 0,
        imputados: 0,
        errores: [],
        idsMovimientos: [],
      },
    }]);

    let estado: 'completo' | 'con errores' | 'interrumpido' = 'completo';
    try {
      const ni = plan.imputaciones.length;
      for (let k = 0; k < ni; k++) {
        const imp = plan.imputaciones[k];
        alAvanzar(`Imputación ${k + 1}/${ni}: ${imp.etiqueta}`);
        const res = await this.movimientos.imputarSaldo(imp.idMovimiento, [{ idDocumento: imp.idInfLiq, importe: imp.importe }]);
        if (res.exito) imputados++;
        else errores.push({ movimiento: imp.etiqueta, mensaje: res.mensaje });
      }
      const n = plan.movimientos.length;
      for (let k = 0; k < n; k++) {
        const m = plan.movimientos[k];
        alAvanzar(`${k + 1}/${n}: ${m.datos.fecha} — ${m.etiqueta}`);
        const res = await this.movimientos.registrar(m.datos);
        if (res.exito && res.objeto) idsMovimientos.push(res.objeto.idMovimiento);
        else errores.push({ movimiento: `${m.datos.fecha} ${m.etiqueta}`, mensaje: res.mensaje });
      }
      if (errores.length > 0) estado = 'con errores';
    } catch (e: any) {
      estado = 'interrumpido';
      errores.push({ movimiento: '', mensaje: `Generación interrumpida: ${e?.message ?? e}` });
    }

    // Registro final del lote (best-effort: lo importante ya se escribió).
    try {
      await this.db.commitBatch([{
        coleccion: this.COL_LOTES,
        id: idLote,
        modo: 'actualizar',
        data: {
          estado,
          fin: new Date().toISOString(),
          registrados: idsMovimientos.length,
          imputados,
          errores: errores.slice(0, 200),
          idsMovimientos,
        },
      }]);
    } catch (e) {
      console.error('No se pudo actualizar el lote del generador de cobros', idLote, e);
    }

    return { idLote, registrados: idsMovimientos.length, imputados, errores };
  }

  // ---------------------------------------------------------------------------
  // Armado de movimientos
  // ---------------------------------------------------------------------------

  private cobro(
    entidad: EntidadMovimientoFin,
    fecha: string,
    total: number,
    imputaciones: DatosMovimientoFin['imputaciones'],
    azar: Azar,
    p: ParametrosCobros,
    r: ResumenCobros,
    etiqueta: string,
  ): MovimientoPlaneado {
    const conRetencion = azar.chance(p.pctRetencion);
    if (conRetencion) r.conRetencion++;
    r.cobros++;
    r.totalCobrado += total;
    return {
      etiqueta: `${etiqueta} — ${entidad.razonSocial}`,
      total,
      datos: this.datos('cobro', entidad, fecha, 'normal', this.mediosCobro(total, fecha, conRetencion, azar), imputaciones),
    };
  }

  private datos(
    tipo: 'cobro' | 'pago',
    entidad: EntidadMovimientoFin,
    fecha: string,
    concepto: DatosMovimientoFin['concepto'],
    medios: MedioMovimientoFin[],
    imputaciones: DatosMovimientoFin['imputaciones'],
  ): DatosMovimientoFin {
    return { tipo, entidad, fecha, concepto, medios, imputaciones, observaciones: this.OBSERVACION };
  }

  /** Transferencia (85 %) o e-cheq a 15–45 días; con retención de IIBB del
   *  2,5 % si corresponde. Σ medios = total. */
  private mediosCobro(total: number, fecha: string, conRetencion: boolean, azar: Azar): MedioMovimientoFin[] {
    const medios: MedioMovimientoFin[] = [];
    const retencion = conRetencion ? redondear2(total * 0.025) : 0;
    const principal = redondear2(total - retencion);
    const banco = azar.elegir(this.BANCOS);
    if (azar.chance(0.85)) {
      medios.push({
        tipo: 'transferencia', importe: principal, referencia: String(azar.entero(10000000, 99999999)),
        banco, fechaCobro: null, retencion: null,
      });
    } else {
      medios.push({
        tipo: 'echeq', importe: principal, referencia: String(azar.entero(10000000, 99999999)),
        banco, fechaCobro: sumarDias(fecha, azar.entero(15, 45)), retencion: null,
      });
    }
    if (conRetencion) {
      medios.push({
        tipo: 'retencion', importe: retencion, referencia: '', banco: null, fechaCobro: null,
        retencion: { impuesto: 'iibb', jurisdiccion: 'Buenos Aires', certificado: String(azar.entero(100000, 999999)) },
      });
    }
    return medios;
  }

  /** Transferencia (90 %) o efectivo. */
  private mediosPago(total: number, azar: Azar): MedioMovimientoFin[] {
    if (azar.chance(0.9)) {
      return [{
        tipo: 'transferencia', importe: total, referencia: String(azar.entero(10000000, 99999999)),
        banco: azar.elegir(this.BANCOS), fechaCobro: null, retencion: null,
      }];
    }
    return [{ tipo: 'efectivo', importe: total, referencia: '', banco: null, fechaCobro: null, retencion: null }];
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  /** Entidad del movimiento desde un InformeLiq o un InformeOp (mismo
   *  `tipo` y `entidad`). */
  private entidadDe(doc: Pick<InformeLiqNuevo, 'tipo' | 'entidad'> | Pick<InformeOpNuevo, 'tipo' | 'entidad'>): EntidadMovimientoFin {
    return {
      tipo: doc.tipo,
      id: doc.entidad.id,
      razonSocial: nombreEntidadRef(doc.entidad),
      cuit: Number(doc.entidad.cuit) || 0,
    };
  }

  private validarParametros(p: ParametrosCobros): void {
    const pcts = [
      p.pctMorosos, p.pctAtrasados, p.pctParciales, p.pctRetencion, p.pctSaldoAFavor,
      p.pctPagosPendientes, p.pctAnticipos,
    ];
    if (pcts.some(x => !(x >= 0 && x <= 1))) throw new Error('Los porcentajes tienen que estar entre 0 y 1.');
    if (p.pctMorosos + p.pctAtrasados > 1) throw new Error('Morosos + atrasados no pueden superar 1.');
    if (!Number.isInteger(p.semilla)) throw new Error('La semilla tiene que ser un número entero.');
    if (p.modo !== 'anticipos' && p.modo !== 'cobros') throw new Error(`Modo inválido: '${p.modo}'.`);
    if (p.modo === 'anticipos') {
      const formato = /^\d{4}-(0[1-9]|1[0-2])$/;
      if (!formato.test(p.desde) || !formato.test(p.hasta)) throw new Error('Meses inválidos (YYYY-MM).');
      if (p.desde > p.hasta) throw new Error('"Desde" no puede ser posterior a "hasta".');
      const [a1, m1] = p.desde.split('-').map(Number);
      const [a2, m2] = p.hasta.split('-').map(Number);
      if ((a2 - a1) * 12 + (m2 - m1) + 1 > this.MAX_MESES) throw new Error(`El rango no puede superar ${this.MAX_MESES} meses.`);
    }
  }

  private verificarEntorno(): void {
    if (!this.esEntornoDemo()) {
      throw new Error(`Generador de cobros bloqueado: el proyecto es '${environment.firebase.projectId}', no demo.`);
    }
    // Affordance de rol SIN contraparte en permisos (spec 2.12, clase 3): escribe
    // colecciones reales, no 'desarrollo'. Su protección real es la guarda de
    // projectId de arriba, no un permiso.
    if (!this.usuarioSesion.esRol('dev')) {
      throw new Error('Generador de cobros bloqueado: requiere rol dev.');
    }
  }
}
