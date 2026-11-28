import { Component, OnDestroy, OnInit } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, takeUntil } from 'rxjs';
import Swal from 'sweetalert2';
import { ComprobanteExterno, ETIQUETA_TIPO_COMPROBANTE_EXTERNO } from 'src/app/interfaces/comprobante-externo';
import { ConId } from 'src/app/interfaces/conId';
import { AccionListado, ColumnaListado, EventoAccionListado, OrdenListado } from 'src/app/interfaces/tabla-listado';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { ComprobanteExternoService } from 'src/app/servicios/comprobantes-externos/comprobante-externo.service';
import { FinanzasConsultaService } from 'src/app/servicios/finanzas-nueva/finanzas-consulta.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import {
  ETIQUETA_ESTADO_FINANCIERO_COMPROBANTE, FiltrosComprobantesExternos, filtrarComprobantes, numeroLegible,
  validarRangoPeriodos,
} from 'src/app/shared/utils/comprobante-externo-form.util';
import { fechaComprobanteLegible } from 'src/app/shared/utils/factura-electronica.util';
import { ComprobanteExternoAltaComponent, ModoComprobanteExterno } from '../modales/comprobante-externo-alta/comprobante-externo-alta.component';
import { GestionCategoriasComprobanteComponent } from '../modales/gestion-categorias-comprobante/gestion-categorias-comprobante.component';

type Fila = ConId<ComprobanteExterno>;

interface Opcion {
  id: string;
  etiqueta: string;
}

/** Finanzas → Comprobantes externos (frente comprobantes y pagos a
 *  proveedores externos, B4b): carga, listado, edición y anulación de los
 *  comprobantes de los proveedores externos. **Todavía no se pagan** (B5):
 *  sin acciones ni columnas de pago; el estado financiero se muestra porque
 *  es la columna que B5 hace viva.
 *
 *  - Arranca lo que usa: la carga por rango de ComprobanteExternoService
 *    (`cargarPeriodos`), y los listeners de ProveedorExternoService y
 *    CategoriaComprobanteService. HomeComponent no abre ninguno ('user' no
 *    lee 'finanzas').
 *  - La consulta es por rango de PERÍODO (no la colección entera); categoría,
 *    proveedor y anulados se filtran en memoria. Filtros recordados en la
 *    sesión (FinanzasConsultaService.filtrosComprobantesExternos).
 *  - El botón "Categorías" es el segundo acceso al mismo modal de B3, oculto
 *    sin finanzas.editar. */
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
  errorRango: string | null = null;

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
  ) {}

  get filtros(): FiltrosComprobantesExternos {
    return this.consulta.filtrosComprobantesExternos;
  }

  ngOnInit(): void {
    this.proveedorExternoService.init();
    this.categoriaComprobanteService.init();
    this.desde = this.filtros.desde;
    this.hasta = this.filtros.hasta;
    this.comprobanteService.cargarPeriodos(this.filtros.desde, this.filtros.hasta);

    this.comprobanteService.comprobantes$
      .pipe(takeUntil(this.destroy$))
      .subscribe(comprobantes => {
        this.comprobantes = comprobantes;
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

  /** Cambio de un mes: si el rango es válido, lo recuerda y relanza la
   *  consulta; si no, muestra el error y deja la consulta anterior. */
  onRango(): void {
    this.errorRango = validarRangoPeriodos(this.desde, this.hasta);
    if (this.errorRango) return;
    if (this.desde === this.filtros.desde && this.hasta === this.filtros.hasta) return;
    this.filtros.desde = this.desde;
    this.filtros.hasta = this.hasta;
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

  private aplicarFiltros(): void {
    this.filtrados = filtrarComprobantes(this.comprobantes, this.filtros);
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
