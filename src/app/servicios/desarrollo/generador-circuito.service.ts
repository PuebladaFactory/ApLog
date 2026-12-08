import { Injectable, inject } from '@angular/core';
import { environment } from 'src/environments/environment';
import { ConId } from 'src/app/interfaces/conId';
import { InformeLiqNuevo, PeriodoLiq } from 'src/app/interfaces/informe-liq-nuevo';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { ConfiguracionEmpresaService } from 'src/app/servicios/configuracion/configuracion-empresa.service';
import { DbFirestoreService } from 'src/app/servicios/database/db-firestore.service';
import { LimpiezaDemoService } from 'src/app/servicios/desarrollo/limpieza-demo.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { finDeMes, sumarDias } from 'src/app/shared/utils/fecha.util';
import { InformeLiqFactoryService } from 'src/app/servicios/informes-liq/informe-liq-factory.service';
import { DatosLiquidacion, InformeLiqService } from 'src/app/servicios/informes-liq/informe-liq.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { Azar } from 'src/app/shared/utils/azar.util';
import { columnasPorTipo } from 'src/app/shared/utils/columnas-liquidacion.util';
import { cuitValido } from 'src/app/shared/utils/datos-empresa.util';
import { nombreEntidadRef } from 'src/app/shared/utils/entidad-informe.util';
import { DatosQrAfip } from 'src/app/shared/utils/factura-electronica.util';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { ClienteService } from 'src/app/servicios/clientes/cliente.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import { EntidadConPerfiles, EntidadesVivas, entidadVivaDelInforme } from 'src/app/shared/utils/declaracion-factura.util';
import {
  OrigenFacturaDePrueba, cargaManualDePrueba, cargaManualPosible, facturaDePrueba, perfilesDePrueba,
} from 'src/app/shared/utils/factura-de-prueba.util';

export type TipoLiqCircuito = 'cliente' | 'chofer' | 'proveedor';

export interface ParametrosCircuito {
  desde: string;          // 'YYYY-MM' — primer mes (inclusive)
  hasta: string;          // 'YYYY-MM' — último mes (inclusive)
  pctLiquidar: number;    // por entidad y mes: se liquida (0..1)
  pctBorrador: number;    // de lo que se liquida: queda en borrador en vez de emitirse (0..1)
  pctFacturar: number;    // de lo emitido: se le vincula una factura de prueba (0..1)
  semilla: number;
}

export const PARAMETROS_CIRCUITO_POR_DEFECTO: Omit<ParametrosCircuito, 'desde' | 'hasta' | 'semilla'> = {
  pctLiquidar: 0.9,
  pctBorrador: 0.05,
  pctFacturar: 0.85,
};

/** Una liquidación que el plan va a crear. */
export interface LiquidacionPlaneada {
  tipo: TipoLiqCircuito;
  idEntidad: string;
  nombre: string;
  periodo: PeriodoLiq;
  idsInformesOp: string[];
  totalEstimado: number;          // Σ valores.total de los InformeOp (sin ajustes)
  modo: 'emitido' | 'borrador';
  fechaEmision: string;           // G4: 'YYYY-MM-DD' — fin del período + 1..15 días (≤ hoy); en borrador, fecha de creación
  facturar: boolean;
  fechaFactura: string | null;    // 'YYYY-MM-DD' — emisión + 0..10 días (≤ hoy) — fecha del comprobante de prueba; sin comprobante: la emisión (TF-11)
  partida: boolean;               // la entidad/mes superó el tope de InformeOp y se partió
  /** B8 (TF-17): cómo se factura, con qué perfil y con qué datos de la
   *  entidad se deriva la letra. null si no se factura. */
  factura: FacturaPlaneada | null;
}

/** La factura de prueba de una liquidación (B8): el origen (los tres
 *  miembros de FacturaLiq) y lo que decide la letra (factura-de-prueba.util). */
export interface FacturaPlaneada {
  origen: OrigenFacturaDePrueba;
  perfil: PerfilFacturacion | null;
  perfilesDeLaEntidad: PerfilFacturacion[];
  condFiscal: string | null;
}

/** Perfiles de facturación que el circuito agrega a una entidad que no tiene
 *  (B8): el camino de los perfiles necesita datos en demo. */
export interface PerfilesPlaneados {
  tipo: TipoLiqCircuito;
  idEntidad: string;
  nombre: string;
  perfiles: PerfilFacturacion[];
}

export interface ResumenTipoCircuito {
  tipo: TipoLiqCircuito;
  liquidaciones: number;
  emitidas: number;
  borradores: number;
  aFacturar: number;
  informesOp: number;
  total: number;
}

export interface ResumenCircuito {
  informesActivos: number;        // InformeOp 'activo' del rango (liquidables)
  informesBloqueados: number;     // 'activo' pero bloqueados por la proforma de la contraparte (se saltean)
  grupos: number;                 // entidad × mes con InformeOp liquidables
  gruposSinLiquidar: number;      // los que el azar deja sin liquidar (pctLiquidar)
  pendientesPorFecha: number;     // G4: liquidaciones que no se generan porque la emisión caería después de hoy
  sinFacturaPorFecha: number;     // G4: emitidas que quedan sin factura porque la factura caería después de hoy
  /** B8: facturas por origen (QR, cargada a mano, sin comprobante). */
  porOrigen: Record<OrigenFacturaDePrueba, number>;
  liquidaciones: number;
  partidas: number;               // liquidaciones que salen de partir un grupo por el tope
  porTipo: ResumenTipoCircuito[];
}

export interface PlanCircuito {
  parametros: ParametrosCircuito;
  hoy: string;
  cuitEmpresa: number;            // G4: CUIT de la empresa en las facturas de prueba
  cuitEmpresaDeConfiguracion: boolean; // true: Datos de la empresa; false: el ficticio de demo
  liquidaciones: LiquidacionPlaneada[];   // en ORDEN DE EJECUCIÓN (cronológico)
  perfilesNuevos: PerfilesPlaneados[];    // B8: se agregan antes de liquidar
  resumen: ResumenCircuito;
}

export interface ErrorCircuito {
  liquidacion: string;
  mensaje: string;
}

export interface ResultadoCircuito {
  idLote: string;
  emitidas: number;
  borradores: number;
  facturadas: number;
  perfilesAgregados: number;
  errores: ErrorCircuito[];
}

/** Generador de CIRCUITO de prueba (solo DEMO, rol dev) — Frente Finanzas G1.
 *  Toma los InformeOp 'activo' de un rango de meses (los que dejaron el
 *  Generador de operaciones o la operatoria manual) y recorre lo que sigue
 *  al cierre con las FUNCIONES REALES:
 *   1. Liquidar: por entidad y mes, InformeLiqService.emitir (o crearBorrador)
 *      con todos sus InformeOp del mes; si superan el tope
 *      (InformeLiqService.MAX_INFORMES_OP), se parte por quincena y, si
 *      hace falta, en bloques del tope.
 *   2. Facturar: a una parte de lo emitido le vincula una factura de PRUEBA
 *      por los tres caminos reales (frente tipos de factura, B8, TF-17):
 *      por QR (vincularFactura: PDF mínimo generado acá + texto de QR AFIP
 *      sintético), cargada a mano (vincularFacturaManual, con los mismos
 *      datos tipeados) o sin comprobante (facturarSinComprobante). La letra
 *      sale del perfil de la entidad o de su condFiscal, el importe del
 *      tratamiento del tipo (base + IVA en una A) y la declaración trae el
 *      bloque fiscal: ver factura-de-prueba.util. Fecha = emisión + 0..10
 *      días (sin comprobante: la emisión, TF-11). Antes de liquidar agrega
 *      perfiles de facturación a una entidad por tipo que no tenga
 *      (`perfilesNuevos`). Sirve para que Finanzas tenga facturados con
 *      antigüedad realista (la antigüedad se cuenta desde la fecha de la
 *      factura).
 *  G4 (fechas realistas): cada liquidación se emite con fecha = fin del
 *  período + 1..15 días (InformeLiqService acepta `fechaEmision`); si cae
 *  después de hoy NO se genera (sus InformeOp quedan activos: "todavía no se
 *  liquidó"). Si la factura caería después de hoy, queda emitida sin
 *  factura. El plan se arma y ejecuta en orden cronológico (emitidas por
 *  fecha, borradores al final) → la numeración LQ queda en orden de fecha.
 *  Reproducible: misma semilla + mismos datos (+ mismo día) = mismo plan.
 *  `ejecutar` vuelve a armar el plan con los mismos parámetros. No es
 *  atómico en conjunto: cada liquidación/factura es un gesto real
 *  (atómico); si algo falla se registra y sigue. Los borradores van al
 *  final y, entre ellos, clientes primero (un borrador de chofer/proveedor
 *  bloquea los InformeOp del cliente de la contraparte; una emisión no).
 *  Registra el lote en `generacionesPrueba` (tipo 'circuito').
 *  Diseño: claude/diseno-finanzas.md §4.9 (F17, F18). */
@Injectable({ providedIn: 'root' })
export class GeneradorCircuitoService {

  private db = inject(DbFirestoreService);
  private informeLiqServ = inject(InformeLiqService);
  private factory = inject(InformeLiqFactoryService);
  private configEmpresa = inject(ConfiguracionEmpresaService);
  private usuarioSesion = inject(UsuarioSesionService);
  private clienteServ = inject(ClienteService);
  private choferServ = inject(ChoferService);
  private proveedorServ = inject(ProveedorService);

  private readonly COL_LOTES = 'generacionesPrueba';
  private readonly MAX_MESES = 12;
  private readonly ORDEN_TIPOS: readonly TipoLiqCircuito[] = ['cliente', 'chofer', 'proveedor'];
  /** CUIT de la empresa en las facturas de prueba (emisor de las de
   *  clientes y receptor de las de choferes/proveedores; la validación solo
   *  mira el CUIT de la entidad): el de Datos de la empresa si está cargado
   *  y es válido; si no, este ficticio (válido, mod 11). */
  private readonly CUIT_EMPRESA_DEMO = 30711111111;
  /** G4: días entre el fin del período y la emisión. */
  private readonly DIAS_EMISION = { min: 1, max: 15 };
  /** G4: días entre la emisión y la factura. */
  private readonly DIAS_FACTURA = { min: 0, max: 10 };
  private readonly OBSERVACION = 'Generada por el Generador de circuito (demo).';
  /** B8: de cada 100 facturas, cuántas a mano y cuántas sin comprobante (el
   *  resto por QR). Una a mano cuyo CUIT no pasa el módulo 11 va por QR. */
  private readonly PCT_ORIGEN = { manual: 15, sinComprobante: 15 };

  esEntornoDemo(): boolean {
    return environment.firebase.projectId === LimpiezaDemoService.PROYECTO_DEMO;
  }

  /** Arma el plan en memoria. Solo lee (InformeOp, Datos de la empresa);
   *  no escribe nada. */
  async planificar(p: ParametrosCircuito): Promise<PlanCircuito> {
    this.verificarEntorno();
    this.validarParametros(p);

    const azar = new Azar(p.semilla);
    const hoy = toISODateString(new Date());
    const desde = `${p.desde}-01`;
    const hasta = finDeMes(p.hasta);

    const todos = (await this.db.consultarPorRango<InformeOpNuevo>('informesOp', 'fecha', desde, hasta))
      .map(i => ({ ...i, idInfOp: i.id }));
    const activos = todos.filter(i => i.estado === 'activo');
    const liquidables = activos.filter(i => !i.bloqueadoPorContraparte);

    // Grupos entidad × mes, en orden determinista (tipo, nombre, id, mes).
    const grupos = new Map<string, ConId<InformeOpNuevo>[]>();
    for (const inf of liquidables) {
      const clave = `${inf.tipo}|${inf.entidad.id}|${inf.fecha.slice(0, 7)}`;
      const lista = grupos.get(clave);
      if (lista) lista.push(inf); else grupos.set(clave, [inf]);
    }
    const ordenados = [...grupos.values()]
      .map(lista => lista.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.idInfOp.localeCompare(b.idInfOp)))
      .sort((a, b) =>
        this.ORDEN_TIPOS.indexOf(a[0].tipo) - this.ORDEN_TIPOS.indexOf(b[0].tipo) ||
        nombreEntidadRef(a[0].entidad).localeCompare(nombreEntidadRef(b[0].entidad)) ||
        a[0].entidad.id.localeCompare(b[0].entidad.id) ||
        a[0].fecha.localeCompare(b[0].fecha));

    const vivas: EntidadesVivas = {
      clientes: this.clienteServ.getClientesActuales(),
      choferes: this.choferServ.getChoferesActuales(),
      proveedores: this.proveedorServ.getProveedoresActuales(),
    };
    const perfilesNuevos: PerfilesPlaneados[] = [];
    const { cuit, deConfiguracion } = await this.cuitEmpresa();

    // 1) Partes a liquidar, cada una con su fecha de emisión (fin del
    //    período + 1..15 días). Si cae después de hoy, no se genera.
    type Parte = LiquidacionPlaneada & { orden: number };
    const partesPlan: Parte[] = [];
    let gruposSinLiquidar = 0;
    let pendientesPorFecha = 0;
    let sinFacturaPorFecha = 0;
    for (const lista of ordenados) {
      if (!azar.chance(p.pctLiquidar)) {
        gruposSinLiquidar++;
        continue;
      }
      const [anio, mes] = lista[0].fecha.slice(0, 7).split('-').map(Number);
      const partes = this.partir(lista, anio, mes);
      for (const parte of partes) {
        const fin = this.factory.ventanaPeriodo(parte.periodo).hasta;
        const fechaEmision = sumarDias(fin, azar.entero(this.DIAS_EMISION.min, this.DIAS_EMISION.max));
        if (fechaEmision > hoy) {
          pendientesPorFecha++;
          continue;
        }
        const modo: LiquidacionPlaneada['modo'] = azar.chance(p.pctBorrador) ? 'borrador' : 'emitido';
        let facturar = modo === 'emitido' && azar.chance(p.pctFacturar);
        let fechaFactura: string | null = null;
        if (facturar) {
          const candidata = sumarDias(fechaEmision, azar.entero(this.DIAS_FACTURA.min, this.DIAS_FACTURA.max));
          if (candidata > hoy) {
            facturar = false;
            sinFacturaPorFecha++;
          } else {
            fechaFactura = candidata;
          }
        }
        const totalEstimado = Math.round(parte.informes.reduce((acc, i) => acc + (i.valores?.total ?? 0), 0) * 100) / 100;
        let factura: FacturaPlaneada | null = null;
        if (facturar) {
          factura = this.planearFactura(lista[0], azar, vivas, perfilesNuevos);
          if (factura.origen === 'sinComprobante') fechaFactura = fechaEmision;
        }
        partesPlan.push({
          tipo: lista[0].tipo,
          idEntidad: lista[0].entidad.id,
          nombre: nombreEntidadRef(lista[0].entidad),
          periodo: parte.periodo,
          idsInformesOp: parte.informes.map(i => i.idInfOp),
          totalEstimado,
          modo,
          fechaEmision,
          facturar,
          fechaFactura,
          partida: partes.length > 1,
          factura,
          orden: partesPlan.length,
        });
      }
    }

    // 2) Orden de ejecución: emitidas por fecha de emisión (numeración LQ
    //    cronológica); después los borradores, clientes primero (un borrador
    //    de chofer/proveedor bloquea los InformeOp del cliente). Desempate:
    //    el orden original (tipo, nombre, id, mes). Estable.
    const tipoIdx = (t: TipoLiqCircuito) => this.ORDEN_TIPOS.indexOf(t);
    partesPlan.sort((a, b) => {
      const ba = a.modo === 'borrador' ? 1 : 0;
      const bb = b.modo === 'borrador' ? 1 : 0;
      if (ba !== bb) return ba - bb;
      if (ba === 1 && a.tipo !== b.tipo) return tipoIdx(a.tipo) - tipoIdx(b.tipo);
      return a.fechaEmision.localeCompare(b.fechaEmision) || a.orden - b.orden;
    });

    const liquidaciones: LiquidacionPlaneada[] = partesPlan.map(({ orden: _o, ...l }) => l);

    return {
      parametros: { ...p },
      hoy,
      cuitEmpresa: cuit,
      cuitEmpresaDeConfiguracion: deConfiguracion,
      liquidaciones,
      perfilesNuevos,
      resumen: this.resumir(
        activos.length, activos.length - liquidables.length, grupos.size, gruposSinLiquidar,
        pendientesPorFecha, sinFacturaPorFecha, liquidaciones,
      ),
    };
  }

  /** Ejecuta el plan (lo vuelve a armar con los mismos parámetros). Por
   *  liquidación: emitir / crearBorrador y, si corresponde, vincular la
   *  factura de prueba. Los errores se registran y se sigue con la próxima. */
  async ejecutar(p: ParametrosCircuito, alAvanzar: (mensaje: string) => void): Promise<ResultadoCircuito> {
    this.verificarEntorno();
    alAvanzar('Armando el plan…');
    const plan = await this.planificar(p);

    const idLote = this.db.generarId(this.COL_LOTES);
    const errores: ErrorCircuito[] = [];
    const idsInformesLiq: string[] = [];
    let emitidas = 0;
    let borradores = 0;
    let facturadas = 0;
    let perfilesAgregados = 0;

    await this.db.commitBatch([{
      coleccion: this.COL_LOTES,
      id: idLote,
      modo: 'crear',
      data: {
        tipo: 'circuito',
        estado: 'en curso',
        usuario: this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido',
        inicio: new Date().toISOString(),
        fin: null,
        parametros: plan.parametros,
        resumenPlan: {
          liquidaciones: plan.resumen.liquidaciones,
          partidas: plan.resumen.partidas,
          gruposSinLiquidar: plan.resumen.gruposSinLiquidar,
          pendientesPorFecha: plan.resumen.pendientesPorFecha,
          sinFacturaPorFecha: plan.resumen.sinFacturaPorFecha,
          cuitEmpresa: plan.cuitEmpresa,
        },
        emitidas: 0,
        borradores: 0,
        facturadas: 0,
        errores: [],
        idsInformesLiq: [],
      },
    }]);

    let estado: 'completo' | 'con errores' | 'interrumpido' = 'completo';
    try {
      // B8: los perfiles de facturación, antes de liquidar (con el gesto real
      // de Facturación, agregarPerfilFacturacion).
      for (const pn of plan.perfilesNuevos) {
        for (const perfil of pn.perfiles) {
          alAvanzar(`Perfil de facturación: ${pn.nombre} — ${perfil.razonSocial}`);
          const r = await this.agregarPerfil(pn.tipo, pn.idEntidad, perfil);
          if (r.exito) perfilesAgregados++;
          else errores.push({ liquidacion: `${pn.tipo} ${pn.nombre} (perfil ${perfil.cuit})`, mensaje: r.mensaje });
        }
      }

      const n = plan.liquidaciones.length;
      for (let k = 0; k < n; k++) {
        const l = plan.liquidaciones[k];
        const etiqueta = `${l.tipo} ${l.nombre} · ${this.factory.textoPeriodo(l.periodo)}`;
        alAvanzar(`${k + 1}/${n}: ${l.fechaEmision} ${l.modo === 'borrador' ? 'borrador' : 'emisión'} — ${etiqueta}`);

        const datos: DatosLiquidacion = {
          tipo: l.tipo,
          idsInformesOp: l.idsInformesOp,
          periodo: l.periodo,
          descuentos: [],
          columnas: columnasPorTipo(l.tipo).filter(c => c.seleccionada).map(c => c.nombre),
          observaciones: this.OBSERVACION,
          fechaEmision: l.fechaEmision,
        };
        const res = l.modo === 'borrador'
          ? await this.informeLiqServ.crearBorrador(datos)
          : await this.informeLiqServ.emitir(datos);
        if (!res.exito || !res.objeto) {
          errores.push({ liquidacion: etiqueta, mensaje: res.mensaje });
          continue;
        }
        idsInformesLiq.push(res.objeto.idInfLiq);
        if (l.modo === 'borrador') {
          borradores++;
          continue;
        }
        emitidas++;

        if (l.facturar && l.fechaFactura && l.factura) {
          alAvanzar(`${k + 1}/${n}: factura (${l.factura.origen}) — ${etiqueta}`);
          const r = await this.facturar(res.objeto.idInfLiq, l.fechaFactura, plan.cuitEmpresa, l.factura);
          if (r) errores.push({ liquidacion: `${etiqueta} (factura)`, mensaje: r });
          else facturadas++;
        }
      }
      if (errores.length > 0) estado = 'con errores';
    } catch (e: any) {
      estado = 'interrumpido';
      errores.push({ liquidacion: '', mensaje: `Generación interrumpida: ${e?.message ?? e}` });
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
          emitidas,
          borradores,
          facturadas,
          perfilesAgregados,
          errores: errores.slice(0, 200),
          idsInformesLiq,
        },
      }]);
    } catch (e) {
      console.error('No se pudo actualizar el lote del generador de circuito', idLote, e);
    }

    return { idLote, emitidas, borradores, facturadas, perfilesAgregados, errores };
  }

  // ---------------------------------------------------------------------------
  // Factura de prueba
  // ---------------------------------------------------------------------------

  /** Vincula la factura de prueba al emitido con el gesto real de su origen
   *  (B8): vincularFactura (QR), vincularFacturaManual (los mismos datos,
   *  tipeados) o facturarSinComprobante. Devuelve el mensaje de error o null. */
  private async facturar(
    idInfLiq: string, fecha: string, cuitEmpresa: number, plan: FacturaPlaneada,
  ): Promise<string | null> {
    if (plan.origen === 'sinComprobante') {
      const res = await this.informeLiqServ.facturarSinComprobante(idInfLiq);
      return res.exito ? null : res.mensaje;
    }
    const liq = await this.informeLiqServ.obtenerPorId(idInfLiq);
    if (!liq) return `No se encontró el informe ${idInfLiq} recién emitido.`;
    const { datos, declaracion } = facturaDePrueba({
      liq, fecha, cuitEmpresa,
      perfil: plan.perfil, perfilesDeLaEntidad: plan.perfilesDeLaEntidad, condFiscal: plan.condFiscal,
    });
    const archivo = await this.pdfFactura(liq, datos);
    // La guarda del plan mira el CUIT de la entidad; ésta, los dos del comprobante.
    const res = plan.origen === 'manual' && cargaManualPosible(datos)
      ? await this.informeLiqServ.vincularFacturaManual(idInfLiq, archivo, cargaManualDePrueba(datos), declaracion)
      : await this.informeLiqServ.vincularFactura(
        idInfLiq, archivo, `https://www.afip.gob.ar/fe/qr/?p=${btoa(JSON.stringify(datos))}`, declaracion,
      );
    return res.exito ? null : res.mensaje;
  }

  /** La factura planeada de un grupo (B8). Los perfiles: los de la entidad
   *  viva, o los que el circuito le va a agregar —a la primera entidad de
   *  cada tipo que factura sin tener ninguno—. El perfil, al azar entre los
   *  suyos. El origen, por PCT_ORIGEN; una carga a mano cuyo CUIT de la
   *  entidad no pasa el módulo 11 (rechazoCargaManual lo exige) va por QR. */
  private planearFactura(
    inf: ConId<InformeOpNuevo>, azar: Azar, vivas: EntidadesVivas, perfilesNuevos: PerfilesPlaneados[],
  ): FacturaPlaneada {
    const tipo = inf.tipo as TipoLiqCircuito;
    const viva: EntidadConPerfiles | null = entidadVivaDelInforme({ tipo, entidad: inf.entidad } as Pick<InformeLiqNuevo, 'tipo' | 'entidad'>, vivas);
    let perfiles = viva?.perfilesFacturacion ?? [];
    if (perfiles.length === 0 && viva) {
      const planeados = perfilesNuevos.find(pn => pn.tipo === tipo && pn.idEntidad === inf.entidad.id);
      if (planeados) {
        perfiles = planeados.perfiles;
      } else if (!perfilesNuevos.some(pn => pn.tipo === tipo)) {
        const nombre = nombreEntidadRef(inf.entidad);
        perfiles = perfilesDePrueba(tipo, nombre, Number(inf.entidad.cuit) || null, perfilesNuevos.length + 1);
        perfilesNuevos.push({ tipo, idEntidad: inf.entidad.id, nombre, perfiles });
      }
    }
    const perfil = perfiles.length > 0 ? azar.elegir(perfiles) : null;
    const r = azar.entero(1, 100);
    let origen: OrigenFacturaDePrueba = r <= this.PCT_ORIGEN.manual ? 'manual'
      : r <= this.PCT_ORIGEN.manual + this.PCT_ORIGEN.sinComprobante ? 'sinComprobante' : 'qr';
    if (origen === 'manual' && !cuitValido(perfil?.cuit ?? (Number(inf.entidad.cuit) || null))) origen = 'qr';
    return { origen, perfil, perfilesDeLaEntidad: [...perfiles], condFiscal: viva?.condFiscal ?? null };
  }

  private agregarPerfil(tipo: TipoLiqCircuito, id: string, perfil: PerfilFacturacion) {
    switch (tipo) {
      case 'cliente': return this.clienteServ.agregarPerfilFacturacion(id, perfil);
      case 'chofer': return this.choferServ.agregarPerfilFacturacion(id, perfil);
      case 'proveedor': return this.proveedorServ.agregarPerfilFacturacion(id, perfil);
    }
  }

  /** PDF mínimo de una página que dice que es una factura de PRUEBA.
   *  Solo caracteres WinAnsi (jsPDF con Helvetica estándar). */
  private async pdfFactura(liq: InformeLiqNuevo, d: DatosQrAfip): Promise<File> {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF();
    const lineas = [
      `Tipo ${d.tipoCmp} - Punto de venta ${String(d.ptoVta).padStart(4, '0')} - Numero ${String(d.nroCmp).padStart(8, '0')}`,
      `Fecha: ${d.fecha}`,
      `CUIT emisor: ${d.cuit}`,
      `CUIT receptor: ${d.nroDocRec ?? ''}`,
      `Importe: $ ${d.importe.toFixed(2)}`,
      `CAE: ${d.codAut}`,
      `Liquidacion: ${liq.numeroInterno ?? ''} - ${nombreEntidadRef(liq.entidad)}`,
    ];
    pdf.setFontSize(16);
    pdf.text('FACTURA DE PRUEBA - DEMO', 15, 20);
    pdf.setFontSize(10);
    pdf.text('Documento generado automaticamente para pruebas. Sin validez fiscal.', 15, 28);
    pdf.setFontSize(12);
    lineas.forEach((l, i) => pdf.text(l, 15, 42 + i * 8));
    const blob = pdf.output('blob');
    return new File([blob], `factura-demo-${liq.numeroInterno ?? liq.idInfLiq}.pdf`, { type: 'application/pdf' });
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  /** G4: CUIT de Datos de la empresa si está cargado y es válido; si no, el
   *  ficticio de demo. */
  private async cuitEmpresa(): Promise<{ cuit: number; deConfiguracion: boolean }> {
    const datos = await this.configEmpresa.obtener(true);
    const cuit = datos?.cuit ?? null;
    return cuit !== null && cuitValido(cuit)
      ? { cuit, deConfiguracion: true }
      : { cuit: this.CUIT_EMPRESA_DEMO, deConfiguracion: false };
  }

  /** Parte un grupo entidad × mes que supera el tope: por quincena y, si una
   *  quincena también lo supera, en bloques del tope (mismo período). */
  private partir(
    informes: ConId<InformeOpNuevo>[],
    anio: number,
    mes: number,
  ): { periodo: PeriodoLiq; informes: ConId<InformeOpNuevo>[] }[] {
    const max = InformeLiqService.MAX_INFORMES_OP;
    if (informes.length <= max) return [{ periodo: { anio, mes, tramo: 'mes' }, informes }];
    const partes: { periodo: PeriodoLiq; informes: ConId<InformeOpNuevo>[] }[] = [];
    for (const tramo of ['1q', '2q'] as const) {
      const quincena = informes.filter(i => {
        const dia = Number(i.fecha.slice(8, 10));
        return tramo === '1q' ? dia <= 15 : dia > 15;
      });
      for (let k = 0; k < quincena.length; k += max) {
        partes.push({ periodo: { anio, mes, tramo }, informes: quincena.slice(k, k + max) });
      }
    }
    return partes;
  }

  private resumir(
    informesActivos: number,
    informesBloqueados: number,
    grupos: number,
    gruposSinLiquidar: number,
    pendientesPorFecha: number,
    sinFacturaPorFecha: number,
    liquidaciones: LiquidacionPlaneada[],
  ): ResumenCircuito {
    const porTipo = this.ORDEN_TIPOS.map(tipo => {
      const ls = liquidaciones.filter(l => l.tipo === tipo);
      return {
        tipo,
        liquidaciones: ls.length,
        emitidas: ls.filter(l => l.modo === 'emitido').length,
        borradores: ls.filter(l => l.modo === 'borrador').length,
        aFacturar: ls.filter(l => l.facturar).length,
        informesOp: ls.reduce((acc, l) => acc + l.idsInformesOp.length, 0),
        total: Math.round(ls.reduce((acc, l) => acc + l.totalEstimado, 0) * 100) / 100,
      };
    });
    return {
      informesActivos,
      informesBloqueados,
      grupos,
      gruposSinLiquidar,
      pendientesPorFecha,
      sinFacturaPorFecha,
      porOrigen: {
        qr: liquidaciones.filter(l => l.factura?.origen === 'qr').length,
        manual: liquidaciones.filter(l => l.factura?.origen === 'manual').length,
        sinComprobante: liquidaciones.filter(l => l.factura?.origen === 'sinComprobante').length,
      },
      liquidaciones: liquidaciones.length,
      partidas: liquidaciones.filter(l => l.partida).length,
      porTipo,
    };
  }

  private validarParametros(p: ParametrosCircuito): void {
    const formato = /^\d{4}-(0[1-9]|1[0-2])$/;
    if (!formato.test(p.desde) || !formato.test(p.hasta)) throw new Error('Meses inválidos (YYYY-MM).');
    if (p.desde > p.hasta) throw new Error('"Desde" no puede ser posterior a "hasta".');
    const [a1, m1] = p.desde.split('-').map(Number);
    const [a2, m2] = p.hasta.split('-').map(Number);
    const meses = (a2 - a1) * 12 + (m2 - m1) + 1;
    if (meses > this.MAX_MESES) throw new Error(`El rango no puede superar ${this.MAX_MESES} meses.`);
    const pcts = [p.pctLiquidar, p.pctBorrador, p.pctFacturar];
    if (pcts.some(x => !(x >= 0 && x <= 1))) throw new Error('Los porcentajes tienen que estar entre 0 y 1.');
    if (!Number.isInteger(p.semilla)) throw new Error('La semilla tiene que ser un número entero.');
  }

  private verificarEntorno(): void {
    if (!this.esEntornoDemo()) {
      throw new Error(`Generador de circuito bloqueado: el proyecto es '${environment.firebase.projectId}', no demo.`);
    }
    // Affordance de rol SIN contraparte en permisos (spec 2.12, clase 3): escribe
    // colecciones reales, no 'desarrollo'. Su protección real es la guarda de
    // projectId de arriba, no un permiso.
    if (!this.usuarioSesion.esRol('dev')) {
      throw new Error('Generador de circuito bloqueado: requiere rol dev.');
    }
  }
}
