import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FinanzasExportService, FormatoExportacionFin } from 'src/app/servicios/finanzas-nueva/finanzas-export.service';
import { armarLibroCuenta } from 'src/app/shared/utils/exportacion-finanzas.util';
import { ActivatedRoute, Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, switchMap, takeUntil } from 'rxjs';
import Swal from 'sweetalert2';
import { ComprobanteExterno, ETIQUETA_TIPO_COMPROBANTE_EXTERNO } from 'src/app/interfaces/comprobante-externo';
import { ConId } from 'src/app/interfaces/conId';
import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { EntidadMovimientoFin, SentidoFin, TipoContraparteFin } from 'src/app/interfaces/movimiento-fin';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import { AccionListado, ColumnaListado, EventoAccionListado, OrdenListado } from 'src/app/interfaces/tabla-listado';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { FinanzasConsultaService } from 'src/app/servicios/finanzas-nueva/finanzas-consulta.service';
import { MovimientoFinService } from 'src/app/servicios/finanzas-nueva/movimiento-fin.service';
import { InformeLiqFactoryService } from 'src/app/servicios/informes-liq/informe-liq-factory.service';
import { InformeLiqNuevoDetalleComponent } from 'src/app/shared/modales/informe-liq-nuevo-detalle/informe-liq-nuevo-detalle.component';
import {
  FilaComprobanteCuenta, FilaComprobanteExternoCuenta, LineaMayor, MayorCuenta, ResumenCuentaEntidad, SaldoPresentado,
  SeccionCuentaEntidad, armarComprobantesCuenta, armarComprobantesExternosCuenta, armarMayor, etiquetaSaldoAFavor,
  presentarSaldo, resumirCuentaEntidad,
} from 'src/app/shared/utils/cuenta-entidad.util';
import { CuentaEntidadFin, LadoCuenta, ladoDe, sentidoDeLado } from 'src/app/shared/utils/cuentas-finanzas.util';
import { nombreEntidadRef } from 'src/app/shared/utils/entidad-informe.util';
import { ETIQUETA_TIPO_ENTIDAD } from 'src/app/shared/utils/exportacion-finanzas.util';
import { fechaComprobanteLegible } from 'src/app/shared/utils/factura-electronica.util';
import { TRAMOS_ANTIGUEDAD, esEntidadLiq, sentidoHabitual } from 'src/app/shared/utils/finanzas.util';
import { MotivoAjusteElegible, UMBRAL_CERRAR_DIFERENCIA } from 'src/app/shared/utils/movimiento-fin.util';
import { AccionesMovimientoService } from '../acciones-movimiento.service';
import { FilaMovimiento, accionesMovimientos, columnasMovimientos } from '../listado-movimientos';
import { RegistrarMovimientoComponent } from '../modales/registrar-movimiento/registrar-movimiento.component';
import { HistoriaComprobanteComponent } from '../modales/historia-comprobante/historia-comprobante.component';
import { RegistrarAjusteComponent } from '../modales/registrar-ajuste/registrar-ajuste.component';
import { ComprobanteExternoAltaComponent } from '../modales/comprobante-externo-alta/comprobante-externo-alta.component';

type FilaComprobante = FilaComprobanteCuenta<ConId<InformeLiqNuevo>>;
type FilaComprobanteExterno = FilaComprobanteExternoCuenta<ConId<ComprobanteExterno>>;

/** Las cuatro contrapartes de Finanzas tienen cuenta (B6). El lado de toda la
 *  pantalla (`sentido`, `esLadoCobrar`, los textos del saldo, el Mayor, el
 *  Excel) es el de la cuenta entera (ResumenCuentaEntidad.lado, ladoDeCuenta),
 *  no el del tipo: una cuenta externa puede tener egresos e ingresos a la vez. */
const TIPOS_VALIDOS: readonly TipoContraparteFin[] = ['cliente', 'chofer', 'proveedor', 'proveedorExterno'];

const ETIQUETA_ESTADO: Readonly<Record<InformeLiqNuevo['estado'], string>> = {
  borrador: 'Borrador',
  emitido: 'Emitido (sin facturar)',
  facturado: 'Facturado',
  revertido: 'Revertido',
  anulado: 'Anulado',
};

/** Finanzas → Cuenta de UNA entidad (F5, ruta `finanzas/cuenta/:tipo/:id`,
 *  F39). En vivo (FinanzasConsultaService.observarCuentaEntidad): todos sus
 *  InformeLiq y movimientos.
 *  - Encabezado: facturado abierto, emitido sin facturar, saldo a favor /
 *    anticipos y saldo total (F37), antigüedad por tramos.
 *  - Comprobantes: InformeLiq (sin borradores), abiertos o todos; "Ver" abre
 *    el detalle del informe. En la cuenta de un proveedor externo (B6), sus
 *    comprobantes externos, con "Ver" solamente: Historia, Ajustar y Cerrar
 *    diferencia son movimientos, que sobre esa contraparte llegan en B5b.
 *  - Movimientos: los de la entidad, con los mismos gestos que la pestaña
 *    Movimientos (AccionesMovimientoService).
 *  - Mayor (F5b, F36/F37): cronológico con saldo acumulado, rango de fechas
 *    con saldo anterior (armarMayor). F5c: más reciente arriba por defecto
 *    (invertible), columnas Liquidado / Cobrado|Pagado, saldo legible con
 *    color (presentarSaldo) y etiqueta de color por tipo de línea.
 *  - Historia de un comprobante (F5b): HistoriaComprobanteComponent.
 *  - Registrar cobro / pago desde el encabezado.
 *  Sin documentos: nombre y CUIT desde el documento de la entidad
 *  (obtenerEntidad); si no existe, "La entidad no existe" (F5b). */
@Component({
  selector: 'app-cuenta-entidad',
  standalone: false,
  templateUrl: './cuenta-entidad.component.html',
  styleUrl: './cuenta-entidad.component.scss',
})
export class CuentaEntidadComponent implements OnInit, OnDestroy {

  tipo: TipoContraparteFin = 'cliente';
  idEntidad = '';
  nombre = '';
  cuit: number | null = null;
  /** El id no corresponde a ninguna entidad (F5b). */
  noExiste = false;

  resumen: ResumenCuentaEntidad | null = null;
  comprobantes: FilaComprobante[] = [];
  comprobantesVisibles: FilaComprobante[] = [];
  /** Cuenta de un proveedor externo (B6): sus comprobantes, como documentos y
   *  como filas. */
  documentosExternos: ConId<ComprobanteExterno>[] = [];
  comprobantesExternos: FilaComprobanteExterno[] = [];
  comprobantesExternosVisibles: FilaComprobanteExterno[] = [];
  movimientos: FilaMovimiento[] = [];
  informes: ConId<InformeLiqNuevo>[] = [];
  mayor: MayorCuenta | null = null;
  errorRangoMayor: string | null = null;
  /** Inputs de fecha del Mayor ('' = sin límite). */
  mayorDesde = '';
  mayorHasta = '';
  cargando = true;
  procesando = false;
  error: string | null = null;

  readonly hoy = toISODateString(new Date());
  readonly tramos = TRAMOS_ANTIGUEDAD;
  readonly ordenComprobantes: OrdenListado = { key: 'emision', asc: false };
  readonly ordenMovimientos: OrdenListado = { key: 'fecha', asc: false };
  readonly trackComprobante = (f: FilaComprobante) => f.liq.idInfLiq;
  readonly trackComprobanteExterno = (f: FilaComprobanteExterno) => f.comprobante.idComprobante;
  readonly etiquetaTipo = ETIQUETA_TIPO_ENTIDAD;
  readonly ordenComprobantesExternos: OrdenListado = { key: 'fecha', asc: false };
  readonly accionesComprobanteExterno: AccionListado<FilaComprobanteExterno>[] = [
    { id: 'ver', label: 'Ver', clase: 'btn-outline-primary' },
    // B5b: ajustes sobre comprobantes abiertos, como sobre los facturados.
    {
      id: 'ajustar', label: 'Ajustar', clase: 'btn-outline-info', permiso: 'finanzas.agregar',
      visible: f => f.abierto,
    },
    {
      id: 'cerrar', label: 'Cerrar diferencia', clase: 'btn-outline-secondary', permiso: 'finanzas.agregar',
      visible: f => f.abierto && f.saldo <= UMBRAL_CERRAR_DIFERENCIA,
    },
  ];
  /** Identidad de un proveedor externo para el snapshot de un movimiento: su
   *  razón social (la pantalla lo muestra por el nombre comercial). Se lee una
   *  vez por cuenta (cargarIdentidadExterna). */
  private identidadExterna: { razonSocial: string; cuit: number } | null = null;
  readonly columnasComprobanteExterno = this.armarColumnasComprobanteExterno();
  readonly trackMovimiento = (m: FilaMovimiento) => m.idMovimiento;
  readonly accionesComprobante: AccionListado<FilaComprobante>[] = [
    { id: 'ver', label: 'Ver', clase: 'btn-outline-primary' },
    { id: 'historia', label: 'Historia', clase: 'btn-outline-secondary' },
    // F7a: ajustes sobre facturados con saldo.
    {
      id: 'ajustar', label: 'Ajustar', clase: 'btn-outline-info', permiso: 'finanzas.agregar',
      visible: f => f.estado === 'facturado' && f.saldo > 0,
    },
    {
      id: 'cerrar', label: 'Cerrar diferencia', clase: 'btn-outline-secondary', permiso: 'finanzas.agregar',
      visible: f => f.estado === 'facturado' && f.saldo > 0 && f.saldo <= UMBRAL_CERRAR_DIFERENCIA,
    },
  ];
  readonly fechaLegible = fechaComprobanteLegible;
  readonly accionesMovimiento = accionesMovimientos();
  readonly columnasMovimiento = columnasMovimientos({ conEntidad: false });
  columnasComprobante: ColumnaListado<FilaComprobante>[] = [];

  exportando = false;
  private exportServ = inject(FinanzasExportService);
  private proveedorExternoService = inject(ProveedorExternoService);
  private categoriaComprobanteService = inject(CategoriaComprobanteService);

  private destroy$ = new Subject<void>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private modalService: NgbModal,
    private consulta: FinanzasConsultaService,
    private factory: InformeLiqFactoryService,
    private accionesMov: AccionesMovimientoService,
    private movimientoFin: MovimientoFinService,
  ) {}

  get filtros(): {
    seccion: SeccionCuentaEntidad; soloAbiertos: boolean; mayorDesde: string; mayorHasta: string; mayorOrden: 'desc' | 'asc';
  } {
    return this.consulta.filtrosCuentaEntidad;
  }

  /** La cuenta de un proveedor externo: comprobantes externos en vez de
   *  informes, y sin registrar cobros, pagos ni ajustes hasta B5b. */
  get esExterna(): boolean {
    return !esEntidadLiq(this.tipo);
  }

  /** El lado de la cuenta entera (ladoDeCuenta); antes de que llegue el
   *  primer dato, el habitual de la contraparte. */
  get lado(): LadoCuenta {
    return this.resumen?.lado ?? ladoDe(sentidoHabitual(this.tipo));
  }

  get sentido(): SentidoFin {
    return sentidoDeLado(this.lado);
  }

  /** La cuenta está del lado que cobra (nos deben): decide los textos de la
   *  pantalla. Sale del lado de la cuenta, no del tipo de contraparte. */
  get esLadoCobrar(): boolean {
    return this.lado === 'cobrar';
  }

  get textoSaldoAFavor(): string {
    return etiquetaSaldoAFavor(this.sentido, this.tipo);
  }

  ngOnInit(): void {
    this.mayorDesde = this.filtros.mayorDesde;
    this.mayorHasta = this.filtros.mayorHasta;
    this.route.paramMap
      .pipe(
        switchMap(params => {
          const tipo = TIPOS_VALIDOS.find(t => t === params.get('tipo'));
          this.idEntidad = params.get('id') ?? '';
          this.tipo = tipo ?? 'cliente';
          this.error = tipo && this.idEntidad ? null : 'Cuenta inválida.';
          this.columnasComprobante = this.armarColumnasComprobante();
          this.noExiste = false;
          this.identidadExterna = null;
          this.cargando = true;
          return this.consulta.observarCuentaEntidad(this.tipo, this.idEntidad);
        }),
        takeUntil(this.destroy$),
      )
      .subscribe({
        next: async ({ informes, movimientos, comprobantes }) => {
          const ref = informes[0]?.entidad;
          const comp = comprobantes[0]?.entidad;
          const mov = movimientos[0]?.entidad;
          this.nombre = ref ? nombreEntidadRef(ref) : comp ? comp.nombreComercial : (mov?.razonSocial ?? '');
          this.cuit = ref?.cuit ?? comp?.cuit ?? mov?.cuit ?? null;
          this.informes = informes;
          this.documentosExternos = comprobantes;
          this.resumen = resumirCuentaEntidad(informes, movimientos, this.hoy, this.tipo, comprobantes);
          this.comprobantes = armarComprobantesCuenta(informes, this.hoy);
          this.comprobantesExternos = armarComprobantesExternosCuenta(comprobantes, this.hoy);
          // El rótulo Cobrado / Pagado sale del lado, que recién se conoce con los datos.
          this.columnasComprobante = this.armarColumnasComprobante();
          this.movimientos = movimientos;
          this.aplicarFiltroComprobantes();
          this.recalcularMayor();
          if (!ref && !comp && !mov && !this.error) await this.buscarEntidad();
          await this.cargarIdentidadExterna();
          this.cargando = false;
        },
        error: e => {
          console.error('Error al leer la cuenta', e);
          this.error = `No se pudo leer la cuenta: ${e?.message ?? e}`;
          this.cargando = false;
        },
      });
  }

  /** Excel / PDF de la cuenta (F40, F8a): Resumen, Comprobantes (con el
   *  filtro "solo abiertos"), Mayor (rango y orden elegidos) y Movimientos. */
  async exportar(formato: FormatoExportacionFin): Promise<void> {
    if (this.exportando || !this.resumen || !this.mayor || this.noExiste) return;
    this.exportando = true;
    try {
      const libro = armarLibroCuenta({
        tipo: this.tipo,
        lado: this.lado,
        nombre: this.nombre,
        cuit: this.cuit,
        resumen: this.resumen,
        comprobantes: this.comprobantesVisibles,
        comprobantesExternos: this.comprobantesExternosVisibles,
        soloAbiertos: this.filtros.soloAbiertos,
        mayor: this.mayor,
        lineasMayor: this.lineasMayor,
        mayorDesde: this.filtros.mayorDesde,
        mayorHasta: this.filtros.mayorHasta,
        movimientos: this.movimientos,
        hoy: this.hoy,
      });
      await this.exportServ.descargar(libro, formato);
    } catch (e: any) {
      console.error('Error al exportar la cuenta', e);
      this.error = `No se pudo exportar: ${e?.message ?? e}`;
    } finally {
      this.exportando = false;
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Cuenta sin documentos: nombre y CUIT desde la entidad; si no existe,
   *  la página lo dice y no deja registrar. */
  private async buscarEntidad(): Promise<void> {
    try {
      const e = await this.consulta.obtenerEntidad(this.tipo, this.idEntidad);
      if (!e) {
        this.noExiste = true;
        return;
      }
      this.nombre = e.nombre;
      this.cuit = e.cuit;
    } catch (err: any) {
      this.error = `No se pudo leer la entidad: ${err?.message ?? err}`;
    }
  }

  /** Cambio de una fecha del Mayor: valida y recuerda en la sesión. */
  onRangoMayor(): void {
    if (this.mayorDesde && this.mayorHasta && this.mayorDesde > this.mayorHasta) {
      this.errorRangoMayor = 'La fecha "desde" es posterior a la fecha "hasta".';
      return;
    }
    this.errorRangoMayor = null;
    this.filtros.mayorDesde = this.mayorDesde;
    this.filtros.mayorHasta = this.mayorHasta;
    this.recalcularMayor();
  }

  /** F5c: líneas del Mayor en el orden elegido (el cálculo es siempre
   *  cronológico; solo cambia la presentación). */
  get lineasMayor(): LineaMayor[] {
    if (!this.mayor) return [];
    return this.filtros.mayorOrden === 'desc' ? [...this.mayor.lineas].reverse() : this.mayor.lineas;
  }

  invertirOrdenMayor(): void {
    this.filtros.mayorOrden = this.filtros.mayorOrden === 'desc' ? 'asc' : 'desc';
  }

  /** Saldo en palabras y con color según el lado (F5c). */
  presentar(saldo: number): SaldoPresentado {
    return presentarSaldo(saldo, this.sentido, this.tipo);
  }

  /** Etiqueta de color por tipo de línea del Mayor (F5c). */
  etiquetaLinea(l: LineaMayor): { texto: string; clase: string } {
    switch (l.tipo) {
      case 'liquidacion': return { texto: 'Liquidación', clase: 'bg-secondary' };
      case 'comprobante': return { texto: 'Comprobante', clase: 'bg-secondary' };
      case 'ajuste': return { texto: 'Ajuste', clase: 'bg-info text-dark' };
      default:
        if (l.concepto === 'anticipo') return { texto: 'Anticipo', clase: 'bg-warning text-dark' };
        if (l.concepto === 'prestamo') return { texto: 'Préstamo', clase: 'bg-warning text-dark' };
        if (l.concepto === 'devolucion') return { texto: 'Devolución', clase: 'bg-primary' };
        return { texto: l.tipo === 'cobro' ? 'Cobro' : 'Pago', clase: 'bg-success' };
    }
  }

  limpiarRangoMayor(): void {
    this.mayorDesde = '';
    this.mayorHasta = '';
    this.onRangoMayor();
  }

  /** Línea del Mayor: liquidación → historia; movimiento → detalle. */
  verLineaMayor(linea: MayorCuenta['lineas'][number]): void {
    if (linea.tipo === 'comprobante') {
      const c = this.documentosExternos.find(x => x.idComprobante === linea.idComprobante);
      if (c) this.abrirComprobanteExterno(c);
      return;
    }
    if (linea.tipo === 'liquidacion') {
      const liq = this.informes.find(i => i.idInfLiq === linea.idInfLiq);
      if (liq) this.abrirHistoria(liq);
      return;
    }
    const m = this.movimientos.find(x => x.idMovimiento === linea.idMovimiento);
    if (m) this.accionesMov.verDetalle(m, p => (this.procesando = p));
  }

  private recalcularMayor(): void {
    this.mayor = armarMayor(
      this.informes, this.movimientos, this.filtros.mayorDesde || null, this.filtros.mayorHasta || null,
      this.lado, this.documentosExternos,
    );
  }

  /** El comprobante externo en modo vista (el mismo modal de la pestaña
   *  Comprobantes externos). Sus selects se arman con los catálogos de
   *  proveedores y categorías, que no arranca HomeComponent: se arrancan acá
   *  (los dos init son idempotentes). */
  private abrirComprobanteExterno(c: ConId<ComprobanteExterno>): void {
    this.proveedorExternoService.init();
    this.categoriaComprobanteService.init();
    const modalRef = this.modalService.open(ComprobanteExternoAltaComponent, {
      windowClass: 'myCustomModalClass', centered: true, size: 'xl', scrollable: true,
    });
    modalRef.componentInstance.fromParent = { modo: 'vista', item: c };
    modalRef.result.catch(() => {});
  }

  private abrirHistoria(liq: ConId<InformeLiqNuevo>): void {
    const modalRef = this.modalService.open(HistoriaComprobanteComponent, {
      size: 'xl', centered: true, scrollable: true,
    });
    modalRef.componentInstance.liq = liq;
    modalRef.componentInstance.movimientos = this.movimientos;
    modalRef.result.catch(() => {});
  }

  cambiarSeccion(seccion: SeccionCuentaEntidad): void {
    this.filtros.seccion = seccion;
  }

  onSoloAbiertos(valor: boolean): void {
    this.filtros.soloAbiertos = valor;
    this.aplicarFiltroComprobantes();
  }

  get cantidadAbiertos(): number {
    return this.esExterna
      ? this.comprobantesExternos.filter(f => f.abierto).length
      : this.comprobantes.filter(f => f.abierto).length;
  }

  /** Pestaña desde la que se abrió la cuenta (?origen=…, F6a); por defecto
   *  Cuentas. Solo valores conocidos: un origen inventado vuelve a Cuentas. */
  get origen(): { ruta: string; etiqueta: string } {
    const o = this.route.snapshot.queryParamMap.get('origen');
    if (o === 'antiguedad') return { ruta: '/finanzas/antiguedad', etiqueta: 'Antigüedad' };
    if (o === 'resumen') return { ruta: '/finanzas/resumen', etiqueta: 'Resumen' };
    if (o === 'movimientos') return { ruta: '/finanzas/movimientos', etiqueta: 'Movimientos' };
    if (o === 'proveedores-externos') return { ruta: '/finanzas/proveedores-externos', etiqueta: 'Proveedores externos' };
    return { ruta: '/finanzas/cuentas', etiqueta: 'Cuentas' };
  }

  volver(): void {
    this.router.navigate([this.origen.ruta]);
  }

  /** Registrar cobro (cliente) / pago (chofer, proveedor) con la entidad fija.
   *  Un proveedor externo tiene los dos gestos (B5b: le pagamos, nos paga): el
   *  que se eligió viaja en `lado`; para las otras tres entidades es el de la
   *  cuenta. */
  registrar(lado: LadoCuenta = this.lado): void {
    if (!this.resumen || !this.nombre || this.noExiste) return;
    const cuenta: CuentaEntidadFin = {
      clave: `${this.tipo}_${this.idEntidad}`,
      tipo: this.tipo,
      idEntidad: this.idEntidad,
      nombre: this.nombre,
      cuit: this.cuit ?? 0,
      lado: this.lado,
      saldoFacturado: this.resumen.saldoFacturado,
      cantidadFacturados: this.resumen.cantidadFacturados,
      saldoMas60: 0,
      tramos: { ...this.resumen.tramos },
      diasMasAntiguo: this.resumen.diasMasAntiguo,
      // Solo para el modal de registrar (no los usa): sin cálculo de antigüedad.
      diasPromedio: null,
      saldoVencido: 0,
      cantidadCriticas: 0,
      sinFacturar: this.resumen.sinFacturar,
      cantidadSinFacturar: this.resumen.cantidadSinFacturar,
      saldoAFavor: this.resumen.saldoAFavor,
      neto: this.resumen.saldoFacturado - this.resumen.saldoAFavor,
    };
    const modalRef = this.modalService.open(RegistrarMovimientoComponent, {
      size: 'xl', centered: true, scrollable: true, backdrop: 'static', keyboard: false,
    });
    modalRef.componentInstance.cuenta = cuenta;
    modalRef.componentInstance.lado = this.esExterna ? lado : cuenta.lado;
    modalRef.result.catch(() => {});
  }

  /** Registrar ajuste (F7a): modal con los comprobantes abiertos de la cuenta
   *  (informes facturados con saldo, o comprobantes externos vigentes con
   *  saldo). Los motivos salen del lado de la cuenta (B5b). Desde una fila
   *  ("Ajustar") llega preseleccionado. */
  registrarAjuste(idInicial: string | null = null, motivoInicial: MotivoAjusteElegible | null = null): void {
    const entidad = this.entidadMovimiento();
    if (!entidad) return;
    const modalRef = this.modalService.open(RegistrarAjusteComponent, {
      size: 'xl', centered: true, scrollable: true, backdrop: 'static', keyboard: false,
    });
    modalRef.componentInstance.entidad = entidad;
    modalRef.componentInstance.lado = this.lado;
    modalRef.componentInstance.informes = this.informes;
    modalRef.componentInstance.comprobantes = this.documentosExternos;
    modalRef.componentInstance.idInicial = idInicial;
    modalRef.componentInstance.motivoInicial = motivoInicial;
    modalRef.result.catch(() => {});
  }

  /** "Cerrar diferencia" (F50): ajuste por redondeo del saldo completo de un
   *  comprobante con saldo ≤ UMBRAL_CERRAR_DIFERENCIA, sin abrir el modal. */
  async cerrarDiferencia(idDocumento: string, nro: string, saldo: number): Promise<void> {
    const entidad = this.entidadMovimiento();
    if (!entidad) return;
    const r = await Swal.fire({
      title: `¿Cerrar la diferencia de ${nro}?`,
      html: `<p>Se registra un ajuste por <b>redondeo</b> de <b>$ ${saldo.toFixed(2)}</b> y el comprobante queda saldado.</p>` +
        '<p class="small">Se revierte anulando el ajuste.</p>',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Cerrar diferencia',
      cancelButtonText: 'Volver',
    });
    if (!r.isConfirmed) return;
    this.procesando = true;
    try {
      const res = await this.movimientoFin.registrarAjuste({
        entidad,
        lado: this.lado,
        fecha: this.hoy,
        motivo: 'redondeo',
        imputaciones: [{ idDocumento, importe: saldo }],
        observaciones: `Cierre de diferencia de ${nro}`,
      });
      await Swal.fire({ icon: res.exito ? 'success' : 'error', text: res.mensaje, timer: res.exito ? 2500 : undefined });
    } finally {
      this.procesando = false;
    }
  }

  onAccionComprobante(ev: EventoAccionListado<FilaComprobante>): void {
    if (ev.id === 'historia') {
      this.abrirHistoria(ev.item.liq);
      return;
    }
    if (ev.id === 'ajustar') {
      this.registrarAjuste(ev.item.liq.idInfLiq);
      return;
    }
    if (ev.id === 'cerrar') {
      void this.cerrarDiferencia(ev.item.liq.idInfLiq, ev.item.liq.numeroInterno ?? ev.item.liq.idInfLiq, ev.item.saldo);
      return;
    }
    if (ev.id !== 'ver') return;
    const modalRef = this.modalService.open(InformeLiqNuevoDetalleComponent, {
      size: 'xl', centered: true, scrollable: true,
    });
    modalRef.componentInstance.idInfLiq = ev.item.liq.idInfLiq;
    modalRef.componentInstance.modulo = 'facturacion';
    modalRef.result.catch(() => {});
  }

  onAccionComprobanteExterno(ev: EventoAccionListado<FilaComprobanteExterno>): void {
    const id = ev.item.comprobante.idComprobante;
    if (ev.id === 'ver') this.abrirComprobanteExterno(ev.item.comprobante);
    else if (ev.id === 'ajustar') this.registrarAjuste(id);
    else if (ev.id === 'cerrar') void this.cerrarDiferencia(id, ev.item.numero || id, ev.item.saldo);
  }

  onAccionMovimiento(ev: EventoAccionListado<FilaMovimiento>): void {
    const alProcesar = (p: boolean) => (this.procesando = p);
    if (ev.id === 'ver') this.accionesMov.verDetalle(ev.item, alProcesar);
    else if (ev.id === 'imputar') this.accionesMov.imputar(ev.item);
    else if (ev.id === 'saldo') this.accionesMov.saldo(ev.item);
    else if (ev.id === 'anular') this.accionesMov.anular(ev.item, alProcesar);
  }

  /** La entidad como la guarda un movimiento (snapshot). null si la cuenta
   *  no está lista o la entidad no existe. Un proveedor externo va con su razón
   *  social (identidadExterna), no con el nombre comercial que muestra la
   *  pantalla. */
  private entidadMovimiento(): EntidadMovimientoFin | null {
    if (!this.nombre || this.noExiste || this.cargando) return null;
    const identidad = this.esExterna ? this.identidadExterna : null;
    return {
      tipo: this.tipo, id: this.idEntidad,
      razonSocial: identidad?.razonSocial ?? this.nombre, cuit: identidad?.cuit ?? this.cuit ?? 0,
    };
  }

  /** Una vez por cuenta externa: la razón social y el CUIT de la entidad,
   *  para el snapshot de los ajustes. Si no se puede leer, queda el nombre. */
  private async cargarIdentidadExterna(): Promise<void> {
    if (!this.esExterna || this.identidadExterna) return;
    try {
      const e = await this.consulta.obtenerEntidad(this.tipo, this.idEntidad);
      if (e) this.identidadExterna = { razonSocial: e.razonSocial || this.nombre, cuit: e.cuit ?? 0 };
    } catch (err) {
      console.error('No se pudo leer el proveedor externo', err);
    }
  }

  private aplicarFiltroComprobantes(): void {
    this.comprobantesVisibles = this.filtros.soloAbiertos
      ? this.comprobantes.filter(f => f.abierto)
      : this.comprobantes;
    this.comprobantesExternosVisibles = this.filtros.soloAbiertos
      ? this.comprobantesExternos.filter(f => f.abierto)
      : this.comprobantesExternos;
  }

  /** Columnas de los comprobantes de una cuenta externa (B6). Los importes van
   *  sin signo; la nota de crédito se reconoce por su tipo y su sentido. */
  private armarColumnasComprobanteExterno(): ColumnaListado<FilaComprobanteExterno>[] {
    const apagado = (f: FilaComprobanteExterno) => (f.anulado ? 'text-muted' : '');
    return [
      {
        key: 'tipo', label: 'Tipo',
        valor: f => ETIQUETA_TIPO_COMPROBANTE_EXTERNO[f.tipoComprobante] + (f.anulado ? ' · anulado' : ''),
        orden: f => f.tipoComprobante, clase: apagado,
      },
      { key: 'numero', label: 'Número', valor: f => f.numero || '—', orden: f => f.numero, clase: apagado },
      {
        key: 'fecha', label: 'Fecha', valor: f => fechaComprobanteLegible(f.fecha), orden: f => f.fecha, align: 'center',
      },
      {
        key: 'periodo', label: 'Período', valor: f => `${f.periodo.slice(5, 7)}/${f.periodo.slice(0, 4)}`,
        orden: f => f.periodo, align: 'center',
      },
      { key: 'categoria', label: 'Categoría', valor: f => f.categoria, orden: f => f.categoria },
      {
        key: 'sentido', label: 'Sentido', valor: f => (f.sentido === 'egreso' ? 'Le debemos' : 'Nos debe'),
        orden: f => f.sentido,
      },
      { key: 'total', label: 'Total', valor: f => f.total, orden: f => f.total, tipo: 'moneda' },
      { key: 'pagado', label: 'Pagado', valor: f => f.pagado, orden: f => f.pagado, tipo: 'moneda' },
      { key: 'ajustado', label: 'Ajustado', valor: f => f.ajustado, orden: f => f.ajustado, tipo: 'moneda' },
      {
        key: 'saldo', label: 'Saldo', valor: f => f.saldo, orden: f => f.saldo, tipo: 'moneda',
        clase: f => (f.abierto ? 'fw-bold' : 'text-muted'),
      },
      {
        key: 'dias', label: 'Días', valor: f => f.dias ?? '—', orden: f => f.dias ?? -1, tipo: 'numero', align: 'center',
      },
    ];
  }

  private armarColumnasComprobante(): ColumnaListado<FilaComprobante>[] {
    const apagado = (f: FilaComprobante) => (f.estado === 'revertido' || f.estado === 'anulado' ? 'text-muted' : '');
    return [
      { key: 'numero', label: 'Número', valor: f => f.liq.numeroInterno ?? '—', orden: f => f.liq.numeroInterno ?? '', clase: apagado },
      {
        key: 'periodo', label: 'Período', valor: f => this.factory.textoPeriodo(f.liq.periodo),
        orden: f => this.factory.ordenPeriodo(f.liq.periodo),
      },
      {
        key: 'estado', label: 'Estado',
        valor: f => (f.estadoFinanciero === 'incobrable' ? `${ETIQUETA_ESTADO[f.estado]} · incobrable` : ETIQUETA_ESTADO[f.estado]),
        orden: f => f.estado,
        clase: f => (f.estadoFinanciero === 'incobrable' ? 'text-danger fw-semibold' : apagado(f)),
      },
      {
        key: 'emision', label: 'Emisión', valor: f => (f.fechaEmision ? fechaComprobanteLegible(f.fechaEmision) : '—'),
        orden: f => f.fechaEmision ?? '', align: 'center',
      },
      {
        key: 'factura', label: 'Factura', valor: f => (f.fechaFactura ? fechaComprobanteLegible(f.fechaFactura) : '—'),
        orden: f => f.fechaFactura ?? '', align: 'center',
      },
      {
        // Tipo y número, distinto por origen: QR, cargada a mano o sin comprobante (B7).
        key: 'comprobante', label: 'Comprobante', valor: f => f.comprobante ?? '—', orden: f => f.comprobante ?? '',
        clase: apagado,
      },
      { key: 'total', label: 'Total', valor: f => f.total, orden: f => f.total, tipo: 'moneda' },
      {
        key: 'cobrado', label: this.esLadoCobrar ? 'Cobrado' : 'Pagado', valor: f => f.cobrado, orden: f => f.cobrado,
        tipo: 'moneda',
      },
      { key: 'ajustado', label: 'Ajustado', valor: f => f.ajustado, orden: f => f.ajustado, tipo: 'moneda' },
      {
        key: 'saldo', label: 'Saldo', valor: f => f.saldo, orden: f => f.saldo, tipo: 'moneda',
        clase: f => (f.abierto ? 'fw-bold' : 'text-muted'),
      },
      {
        key: 'dias', label: 'Días', valor: f => f.dias ?? '—', orden: f => f.dias ?? -1, tipo: 'numero', align: 'center',
        clase: f => ((f.dias ?? 0) > 60 ? 'text-danger' : ''),
      },
    ];
  }
}
