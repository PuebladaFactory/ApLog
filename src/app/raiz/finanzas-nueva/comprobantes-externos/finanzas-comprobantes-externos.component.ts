import { Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, takeUntil } from 'rxjs';
import Swal from 'sweetalert2';
import { ComprobanteExterno, ETIQUETA_TIPO_COMPROBANTE_EXTERNO } from 'src/app/interfaces/comprobante-externo';
import { ConId } from 'src/app/interfaces/conId';
import { AccionListado, ColumnaListado, EventoAccionListado, OrdenListado } from 'src/app/interfaces/tabla-listado';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { ComprobanteExternoService } from 'src/app/servicios/comprobantes-externos/comprobante-externo.service';
import { FinanzasConsultaService } from 'src/app/servicios/finanzas-nueva/finanzas-consulta.service';
import { FinanzasExportService, FormatoExportacionFin } from 'src/app/servicios/finanzas-nueva/finanzas-export.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import {
  ETIQUETA_ESTADO_FINANCIERO_COMPROBANTE, FiltrosComprobantesExternos, filtrarComprobantes, numeroLegible,
  validarRangoPeriodos,
} from 'src/app/shared/utils/comprobante-externo-form.util';
import {
  armarLibroComprobantesExternos, armarLibroInformeComprobantesExcel, armarLibroInformeComprobantesPdf,
} from 'src/app/shared/utils/exportacion-finanzas.util';
import { fechaComprobanteLegible } from 'src/app/shared/utils/factura-electronica.util';
import { TablaListadoComponent } from 'src/app/shared/tabla/tabla-listado/tabla-listado.component';
import {
  FiltroNaturaleza, FiltroRespaldoFiscal, FiltrosInformeComprobantes, InformeComprobantes, armarInforme,
  excesoRangoInforme,
} from 'src/app/shared/utils/informe-comprobantes-externos.util';
import { ComprobanteExternoAltaComponent, ModoComprobanteExterno } from '../modales/comprobante-externo-alta/comprobante-externo-alta.component';
import { GestionCategoriasComprobanteComponent } from '../modales/gestion-categorias-comprobante/gestion-categorias-comprobante.component';

type Fila = ConId<ComprobanteExterno>;

interface Opcion {
  id: string;
  etiqueta: string;
}

type VistaComprobantes = 'listado' | 'informe';

/** Finanzas → Comprobantes externos (frente comprobantes y pagos a
 *  proveedores externos, B4b): carga, listado, edición y anulación de los
 *  comprobantes de los proveedores externos. Se pagan desde la cuenta del
 *  proveedor (B5b); acá se muestra su estado financiero.
 *
 *  - Arranca lo que usa: la carga por rango de ComprobanteExternoService
 *    (`cargarPeriodos`), y los listeners de ProveedorExternoService y
 *    CategoriaComprobanteService. HomeComponent no abre ninguno ('user' no
 *    lee 'finanzas').
 *  - La consulta es por rango de PERÍODO (no la colección entera); categoría,
 *    proveedor y anulados se filtran en memoria. Filtros recordados en la
 *    sesión (FinanzasConsultaService.filtrosComprobantesExternos).
 *  - El botón "Categorías" es el segundo acceso al mismo modal de B3, oculto
 *    sin finanzas.editar.
 *  - Dos vistas (B7), alternadas acá y no como pestañas del shell: el
 *    listado y el informe por categoría y período. Cada una con su rango
 *    (el del informe, por defecto los últimos 12 meses) y sus filtros,
 *    recordados en la sesión. ComprobanteExternoService tiene un solo rango
 *    cargado: al cambiar de vista se consulta el de la vista activa. El
 *    informe lo arma `armarInforme` (informe-comprobantes-externos.util), en
 *    memoria. */
@Component({
  selector: 'app-finanzas-comprobantes-externos',
  standalone: false,
  templateUrl: './finanzas-comprobantes-externos.component.html',
})
export class FinanzasComprobantesExternosComponent implements OnInit, OnDestroy {

  comprobantes: Fila[] = [];
  filtrados: Fila[] = [];
  proveedores: Opcion[] = [];
  categorias: Opcion[] = [];
  procesando = false;
  exportando = false;
  errorRango: string | null = null;

  /** La tabla del listado: de ahí salen las filas EN EL ORDEN que se ve (F57). */
  @ViewChild(TablaListadoComponent) tabla?: TablaListadoComponent<Fila>;

  /** El informe de la vista Informe (B7), armado en memoria. */
  informe: InformeComprobantes | null = null;
  /** Vehículos vistos en los comprobantes cargados (filtro del informe). Se
   *  acumulan entre rangos: un vehículo elegido no desaparece del select. */
  vehiculos: Opcion[] = [];
  private vehiculosVistos = new Map<string, string>();

  /** Valores de los inputs de mes (pasan a los filtros sólo si el rango es válido). */
  desde = '';
  hasta = '';

  readonly ordenInicial: OrdenListado = { key: 'fecha', asc: false };
  readonly trackComprobante = (c: Fila) => c.idComprobante;

  readonly columnas: ColumnaListado<Fila>[] = [
    { key: 'fecha', label: 'Fecha', valor: c => fechaComprobanteLegible(c.fecha), orden: c => c.fecha },
    { key: 'periodo', label: 'Período', valor: c => c.periodo, orden: c => c.periodo },
    {
      key: 'comprobante', label: 'Comprobante',
      valor: c => `${ETIQUETA_TIPO_COMPROBANTE_EXTERNO[c.tipoComprobante]} ${numeroLegible(c)}`.trim(),
      orden: c => `${c.tipoComprobante} ${numeroLegible(c)}`,
    },
    { key: 'proveedor', label: 'Proveedor externo', valor: c => c.entidad.nombreComercial, orden: c => c.entidad.nombreComercial },
    { key: 'categoria', label: 'Categoría', valor: c => c.categoria, orden: c => c.categoria },
    { key: 'total', label: 'Total', tipo: 'moneda', valor: c => c.valores.total, orden: c => c.valores.total },
    {
      key: 'estado', label: 'Estado', align: 'center',
      valor: c => (c.estado === 'anulado' ? 'Anulado' : ETIQUETA_ESTADO_FINANCIERO_COMPROBANTE[c.estadoFinanciero]),
      orden: c => (c.estado === 'anulado' ? 'zz' : c.estadoFinanciero),
      clase: c => (c.estado === 'anulado' ? 'text-muted text-decoration-line-through' : ''),
    },
  ];

  readonly acciones: AccionListado<Fila>[] = [
    { id: 'ver', label: 'Ver', clase: 'btn-outline-primary' },
    { id: 'editar', label: 'Editar', clase: 'btn-outline-primary', permiso: 'finanzas.editar', visible: c => c.estado === 'vigente' },
    { id: 'anular', label: 'Anular', clase: 'btn-outline-danger', permiso: 'finanzas.anular', visible: c => c.estado === 'vigente' },
  ];

  private destroy$ = new Subject<void>();

  constructor(
    private comprobanteService: ComprobanteExternoService,
    private proveedorExternoService: ProveedorExternoService,
    private categoriaComprobanteService: CategoriaComprobanteService,
    private consulta: FinanzasConsultaService,
    private modalService: NgbModal,
    private exportServ: FinanzasExportService,
  ) {}

  get filtros(): FiltrosComprobantesExternos {
    return this.consulta.filtrosComprobantesExternos;
  }

  get filtrosInforme(): FiltrosInformeComprobantes {
    return this.consulta.filtrosInformeComprobantes;
  }

  get vista(): VistaComprobantes {
    return this.consulta.vistaComprobantesExternos;
  }

  /** El rango (recordado) de la vista activa. */
  private get rangoVista(): { desde: string; hasta: string } {
    return this.vista === 'informe' ? this.filtrosInforme : this.filtros;
  }

  ngOnInit(): void {
    this.proveedorExternoService.init();
    this.categoriaComprobanteService.init();
    this.cargarRangoDeLaVista();

    this.comprobanteService.comprobantes$
      .pipe(takeUntil(this.destroy$))
      .subscribe(comprobantes => {
        this.comprobantes = comprobantes;
        this.actualizarVehiculos();
        this.aplicarFiltros();
      });
    // Los filtros de proveedor y categoría ofrecen todos (también inactivos):
    // filtran lo ya cargado, no eligen para cargar.
    this.proveedorExternoService.proveedores$
      .pipe(takeUntil(this.destroy$))
      .subscribe(proveedores => {
        this.proveedores = proveedores
          .map(p => ({ id: p.idProveedorExterno, etiqueta: p.nombreComercial }))
          .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
      });
    this.categoriaComprobanteService.categorias$
      .pipe(takeUntil(this.destroy$))
      .subscribe(categorias => {
        this.categorias = categorias
          .map(c => ({ id: c.idCategoria, etiqueta: c.nombre }))
          .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  cambiarVista(vista: VistaComprobantes): void {
    if (vista === this.vista) return;
    this.consulta.vistaComprobantesExternos = vista;
    this.cargarRangoDeLaVista();
  }

  /** Lleva los inputs de mes al rango recordado de la vista activa y lo
   *  consulta (reemplaza lo cargado). */
  private cargarRangoDeLaVista(): void {
    const r = this.rangoVista;
    this.desde = r.desde;
    this.hasta = r.hasta;
    this.errorRango = null;
    this.comprobanteService.cargarPeriodos(r.desde, r.hasta);
  }

  /** Cambio de un mes: si el rango es válido, lo recuerda (en el de la vista
   *  activa) y relanza la consulta; si no, muestra el error y deja la
   *  consulta anterior. El informe tiene además un tope de meses. */
  onRango(): void {
    this.errorRango = validarRangoPeriodos(this.desde, this.hasta)
      ?? (this.vista === 'informe' ? excesoRangoInforme(this.desde, this.hasta) : null);
    if (this.errorRango) return;
    const r = this.rangoVista;
    if (this.desde === r.desde && this.hasta === r.hasta) return;
    r.desde = this.desde;
    r.hasta = this.hasta;
    this.comprobanteService.cargarPeriodos(this.desde, this.hasta);
  }

  onCategoria(id: string): void {
    this.filtros.idCategoria = id;
    this.aplicarFiltros();
  }

  onProveedor(id: string): void {
    this.filtros.idEntidad = id;
    this.aplicarFiltros();
  }

  onVerAnulados(ver: boolean): void {
    this.filtros.verAnulados = ver;
    this.aplicarFiltros();
  }

  onRespaldo(valor: FiltroRespaldoFiscal): void {
    this.filtrosInforme.respaldo = valor;
    this.aplicarFiltros();
  }

  onNaturaleza(valor: FiltroNaturaleza): void {
    this.filtrosInforme.naturaleza = valor;
    this.aplicarFiltros();
  }

  onProveedorInforme(id: string): void {
    this.filtrosInforme.idEntidad = id;
    this.aplicarFiltros();
  }

  onVehiculo(id: string): void {
    this.filtrosInforme.idVehiculo = id;
    this.aplicarFiltros();
  }

  private aplicarFiltros(): void {
    this.filtrados = filtrarComprobantes(this.comprobantes, this.filtros);
    // Mientras se consulta el rango nuevo, lo cargado puede ser el de la otra
    // vista: armarInforme sólo toma los períodos de su propio rango.
    this.informe = armarInforme(this.comprobantes, this.filtrosInforme);
  }

  private actualizarVehiculos(): void {
    for (const c of this.comprobantes) {
      if (c.idVehiculo) this.vehiculosVistos.set(c.idVehiculo, c.vehiculo || c.idVehiculo);
    }
    this.vehiculos = [...this.vehiculosVistos]
      .map(([id, etiqueta]) => ({ id, etiqueta }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
  }

  /** Excel / PDF del listado: lo que muestra la tabla (rango, filtros y
   *  orden), como el resto de Finanzas (B8). */
  async exportar(formato: FormatoExportacionFin): Promise<void> {
    if (this.exportando) return;
    this.exportando = true;
    try {
      const filas = this.tabla?.filas ?? this.filtrados;
      const etiquetas = {
        categoria: this.categorias.find(c => c.id === this.filtros.idCategoria)?.etiqueta ?? '',
        proveedor: this.proveedores.find(p => p.id === this.filtros.idEntidad)?.etiqueta ?? '',
      };
      await this.exportServ.descargar(
        armarLibroComprobantesExternos(filas, this.filtros, etiquetas, toISODateString(new Date())), formato,
      );
    } catch (e: any) {
      console.error('Error al exportar Comprobantes externos', e);
      Swal.fire('Error', `No se pudo exportar: ${e?.message ?? e}`, 'error');
    } finally {
      this.exportando = false;
    }
  }

  /** Excel / PDF del informe por categoría (B8). Los dos formatos NO tienen
   *  la misma forma a propósito: el Excel es la pantalla tal cual y el PDF
   *  parte total y neto en dos tablas (ver armarLibroInformeComprobantesPdf). */
  async exportarInforme(formato: FormatoExportacionFin): Promise<void> {
    if (this.exportando || !this.informe) return;
    this.exportando = true;
    try {
      const contexto = {
        filtros: this.filtrosInforme,
        proveedor: this.proveedores.find(p => p.id === this.filtrosInforme.idEntidad)?.etiqueta ?? '',
        vehiculo: this.vehiculos.find(v => v.id === this.filtrosInforme.idVehiculo)?.etiqueta ?? '',
        hoy: toISODateString(new Date()),
      };
      const libro = formato === 'excel'
        ? armarLibroInformeComprobantesExcel(this.informe, contexto)
        : armarLibroInformeComprobantesPdf(this.informe, contexto);
      await this.exportServ.descargar(libro, formato);
    } catch (e: any) {
      console.error('Error al exportar el informe de comprobantes externos', e);
      Swal.fire('Error', `No se pudo exportar: ${e?.message ?? e}`, 'error');
    } finally {
      this.exportando = false;
    }
  }

  onAccion(ev: EventoAccionListado<Fila>): void {
    if (ev.id === 'ver') this.abrirModal('vista', ev.item);
    else if (ev.id === 'editar') this.abrirModal('edicion', ev.item);
    else if (ev.id === 'anular') this.anular(ev.item);
  }

  abrirModal(modo: ModoComprobanteExterno, comprobante?: Fila): void {
    const modalRef = this.modalService.open(ComprobanteExternoAltaComponent, {
      windowClass: 'myCustomModalClass',
      centered: true,
      size: 'xl',
      scrollable: true,
      backdrop: modo === 'vista' ? true : 'static',
      keyboard: modo === 'vista',
    });
    modalRef.componentInstance.fromParent = { modo, item: comprobante ?? null };
    modalRef.result.catch(() => {});
  }

  abrirCategorias(): void {
    const modalRef = this.modalService.open(GestionCategoriasComprobanteComponent, {
      windowClass: 'myCustomModalClass',
      centered: true,
      size: 'lg',
    });
    modalRef.result.then(() => {}, () => {});
  }

  async anular(c: Fila): Promise<void> {
    const res = await Swal.fire({
      title: `¿Anular ${ETIQUETA_TIPO_COMPROBANTE_EXTERNO[c.tipoComprobante].toLowerCase()} ${numeroLegible(c)}?`.replace(/ \?$/, '?'),
      html:
        `<p><b>${c.entidad.nombreComercial}</b> — período ${c.periodo}</p>` +
        `<p>El comprobante queda <b>anulado</b> con su número y deja de contar. No se puede deshacer: ` +
        `si estaba mal cargado, cargalo de nuevo.</p>`,
      icon: 'warning',
      input: 'textarea',
      inputLabel: 'Motivo de la anulación',
      inputPlaceholder: 'Obligatorio',
      inputValidator: (valor) => (!valor?.trim() ? 'Ingresá el motivo' : null),
      showCancelButton: true,
      confirmButtonText: 'Anular',
      cancelButtonText: 'Volver',
    });
    if (!res.isConfirmed) return;
    this.procesando = true;
    try {
      await this.comprobanteService.anular(c.idComprobante, String(res.value));
      this.procesando = false;
      Swal.fire('Confirmado', 'El comprobante fue anulado.', 'success');
    } catch (e: any) {
      this.procesando = false;
      Swal.fire('Error', e?.message ?? String(e), 'error');
    }
  }
}
