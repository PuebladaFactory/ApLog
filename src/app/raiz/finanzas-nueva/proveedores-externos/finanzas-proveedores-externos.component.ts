import { Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, takeUntil } from 'rxjs';
import Swal from 'sweetalert2';
import { ConIdType } from 'src/app/interfaces/conId';
import {
  ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO, ProveedorExterno,
} from 'src/app/interfaces/proveedor-externo';
import { AccionListado, ColumnaListado, EnlaceListado, EventoAccionListado, OrdenListado } from 'src/app/interfaces/tabla-listado';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import { FinanzasExportService, FormatoExportacionFin } from 'src/app/servicios/finanzas-nueva/finanzas-export.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { TablaListadoComponent } from 'src/app/shared/tabla/tabla-listado/tabla-listado.component';
import { armarLibroProveedoresExternos } from 'src/app/shared/utils/exportacion-finanzas.util';
import { formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import { enlaceCuenta } from '../enlace-cuenta';
import { GestionCategoriasComprobanteComponent } from '../modales/gestion-categorias-comprobante/gestion-categorias-comprobante.component';
import { ProveedorExternoAltaComponent } from '../modales/proveedor-externo-alta/proveedor-externo-alta.component';

type Fila = ConIdType<ProveedorExterno>;
type FiltroEstado = 'activos' | 'inactivos' | 'todos';

/** Finanzas → Proveedores externos (frente comprobantes y pagos a
 *  proveedores externos, B3): ABM de la entidad. Es una contraparte de
 *  Finanzas con cuenta desde B6: la razón social es el acceso a su cuenta,
 *  como en el resto de las pestañas (los movimientos sobre ella, B5b).
 *  Arranca los dos listeners que usa (ProveedorExternoService y
 *  CategoriaComprobanteService): HomeComponent no los abre porque 'user' no
 *  lee 'finanzas'. El botón "Categorías" abre el ABM del catálogo, oculto
 *  sin finanzas.editar. */
@Component({
  selector: 'app-finanzas-proveedores-externos',
  standalone: false,
  templateUrl: './finanzas-proveedores-externos.component.html',
})
export class FinanzasProveedoresExternosComponent implements OnInit, OnDestroy {

  proveedores: Fila[] = [];
  filtrados: Fila[] = [];
  filtroEstado: FiltroEstado = 'activos';
  procesando = false;
  exportando = false;

  /** La tabla: de ahí salen las filas EN EL ORDEN que se ve (F57). */
  @ViewChild(TablaListadoComponent) tabla?: TablaListadoComponent<Fila>;

  readonly ordenInicial: OrdenListado = { key: 'nombreComercial', asc: true };
  readonly trackProveedor = (p: Fila) => p.idProveedorExterno;

  readonly columnas: ColumnaListado<Fila>[] = [
    // Las dos columnas que nombran al proveedor llevan a su cuenta: la razón social, como
    // en el resto de Finanzas (es lo que guarda el snapshot de un movimiento), y el nombre
    // comercial, que es como lo conoce el usuario. Mismo destino y mismo origen.
    {
      key: 'nombreComercial', label: 'Nombre comercial', valor: p => p.nombreComercial, orden: p => p.nombreComercial,
      enlace: p => this.enlaceCuenta(p),
    },
    {
      key: 'razonSocial', label: 'Razón social', valor: p => p.razonSocial, orden: p => p.razonSocial,
      enlace: p => this.enlaceCuenta(p),
    },
    { key: 'cuit', label: 'CUIT', valor: p => (p.cuit !== null ? formatearCuit(p.cuit) : '—'), orden: p => String(p.cuit ?? '') },
    { key: 'categoria', label: 'Categoría por defecto', valor: p => p.categoria, orden: p => p.categoria },
    {
      key: 'periodicidad', label: 'Periodicidad',
      valor: p => ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO[p.periodicidad], orden: p => p.periodicidad,
    },
    {
      key: 'estado', label: 'Estado', valor: p => (p.activo ? 'Activo' : 'Inactivo'), orden: p => (p.activo ? 0 : 1),
      align: 'center', clase: p => (p.activo ? 'text-success' : 'text-muted'),
    },
  ];

  readonly acciones: AccionListado<Fila>[] = [
    { id: 'ver', label: 'Ver', clase: 'btn-outline-primary' },
    { id: 'editar', label: 'Editar', clase: 'btn-outline-primary', permiso: 'finanzas.editar', visible: p => p.activo },
    { id: 'desactivar', label: 'Desactivar', clase: 'btn-outline-danger', permiso: 'finanzas.editar', visible: p => p.activo },
    { id: 'reactivar', label: 'Reactivar', clase: 'btn-outline-success', permiso: 'finanzas.editar', visible: p => !p.activo },
  ];

  private destroy$ = new Subject<void>();

  private enlaceCuenta(p: Fila): EnlaceListado {
    return enlaceCuenta('proveedorExterno', p.idProveedorExterno, 'proveedores-externos');
  }

  constructor(
    private proveedorExternoService: ProveedorExternoService,
    private categoriaComprobanteService: CategoriaComprobanteService,
    private modalService: NgbModal,
    private exportServ: FinanzasExportService,
  ) {}

  ngOnInit(): void {
    this.proveedorExternoService.init();
    this.categoriaComprobanteService.init();
    this.proveedorExternoService.proveedores$
      .pipe(takeUntil(this.destroy$))
      .subscribe(proveedores => {
        this.proveedores = proveedores;
        this.aplicarFiltro();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  cambiarFiltro(valor: FiltroEstado): void {
    this.filtroEstado = valor;
    this.aplicarFiltro();
  }

  private aplicarFiltro(): void {
    this.filtrados = this.proveedores.filter(p =>
      this.filtroEstado === 'todos' ? true : this.filtroEstado === 'activos' ? p.activo : !p.activo);
  }

  /** Excel / PDF de lo que muestra la tabla (filtro y orden), como el resto
   *  de Finanzas (B8). */
  async exportar(formato: FormatoExportacionFin): Promise<void> {
    if (this.exportando) return;
    this.exportando = true;
    try {
      const filas = this.tabla?.filas ?? this.filtrados;
      await this.exportServ.descargar(
        armarLibroProveedoresExternos(filas, this.filtroEstado, toISODateString(new Date())), formato,
      );
    } catch (e: any) {
      console.error('Error al exportar Proveedores externos', e);
      Swal.fire('Error', `No se pudo exportar: ${e?.message ?? e}`, 'error');
    } finally {
      this.exportando = false;
    }
  }

  onAccion(ev: EventoAccionListado<Fila>): void {
    if (ev.id === 'ver') this.abrirModal('vista', ev.item);
    else if (ev.id === 'editar') this.abrirModal('edicion', ev.item);
    else if (ev.id === 'desactivar') this.desactivar(ev.item);
    else if (ev.id === 'reactivar') this.reactivar(ev.item);
  }

  abrirModal(modo: 'alta' | 'edicion' | 'vista', proveedor?: Fila): void {
    const modalRef = this.modalService.open(ProveedorExternoAltaComponent, {
      windowClass: 'myCustomModalClass',
      centered: true,
      size: 'lg',
    });
    modalRef.componentInstance.fromParent = { modo, item: proveedor ?? null };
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

  async desactivar(proveedor: Fila): Promise<void> {
    const res = await Swal.fire({
      title: `¿Desactivar a ${proveedor.nombreComercial}?`,
      text: 'Deja de ofrecerse para cargar comprobantes. Lo ya cargado se conserva. Se puede reactivar.',
      icon: 'warning',
      input: 'text',
      inputPlaceholder: 'Motivo',
      inputValidator: (valor) => (!valor?.trim() ? 'Ingresá el motivo' : null),
      showCancelButton: true,
      confirmButtonText: 'Desactivar',
      cancelButtonText: 'Cancelar',
    });
    if (!res.isConfirmed) return;
    await this.ejecutar(
      () => this.proveedorExternoService.desactivar(proveedor.idProveedorExterno, String(res.value)),
      'El proveedor externo fue desactivado.',
    );
  }

  async reactivar(proveedor: Fila): Promise<void> {
    const res = await Swal.fire({
      title: `¿Reactivar a ${proveedor.nombreComercial}?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Reactivar',
      cancelButtonText: 'Cancelar',
    });
    if (!res.isConfirmed) return;
    await this.ejecutar(
      () => this.proveedorExternoService.reactivar(proveedor.idProveedorExterno),
      'El proveedor externo fue reactivado.',
    );
  }

  private async ejecutar(fn: () => Promise<void>, exito: string): Promise<void> {
    this.procesando = true;
    try {
      await fn();
      this.procesando = false;
      Swal.fire('Confirmado', exito, 'success');
    } catch (e: any) {
      this.procesando = false;
      Swal.fire('Error', e?.message ?? String(e), 'error');
    }
  }
}
