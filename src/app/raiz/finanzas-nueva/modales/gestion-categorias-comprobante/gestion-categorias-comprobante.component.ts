import { Component, OnDestroy, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, takeUntil } from 'rxjs';
import Swal from 'sweetalert2';
import { CategoriaComprobante } from 'src/app/interfaces/categoria-comprobante';
import { ConIdType } from 'src/app/interfaces/conId';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';

/** ABM del catálogo de categorías de comprobante (frente comprobantes y
 *  pagos a proveedores externos, B3). Molde: GestionCategoriasDocumentacion-
 *  Component de Legajos. Lo abre un botón de la pantalla de proveedores
 *  externos, oculto sin `finanzas.editar` (en B4 suma una segunda entrada
 *  desde comprobantes). Quien lo abre ya arrancó
 *  CategoriaComprobanteService.init(). */
@Component({
  selector: 'app-gestion-categorias-comprobante',
  templateUrl: './gestion-categorias-comprobante.component.html',
  styleUrls: ['./gestion-categorias-comprobante.component.scss'],
  standalone: false,
})
export class GestionCategoriasComprobanteComponent implements OnInit, OnDestroy {
  categorias: ConIdType<CategoriaComprobante>[] = [];
  nombreNuevaCategoria: string = '';
  private destroy$ = new Subject<void>();

  constructor(
    public activeModal: NgbActiveModal,
    private categoriaComprobanteService: CategoriaComprobanteService,
    private permisosService: PermisosService,
  ) {}

  /** Input editable de nombre o texto plano (mismo criterio que el molde:
   *  la columna Nombre necesita su rama de sólo lectura). */
  get puedeEditar(): boolean {
    return this.permisosService.puede('finanzas', 'editar');
  }

  ngOnInit(): void {
    // TODAS, activas e inactivas (a diferencia de getCategoriasActivas(),
    // que usan los combos), ordenadas por orden.
    this.categoriaComprobanteService.categorias$
      .pipe(takeUntil(this.destroy$))
      .subscribe(data => {
        this.categorias = [...data].sort((a, b) => a.orden - b.orden);
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  async agregarCategoria(): Promise<void> {
    const nombre = this.nombreNuevaCategoria.trim();
    if (!nombre) {
      return this.mensajeError('El nombre no puede estar vacío');
    }
    if (this.existeOtraActiva(nombre, null)) {
      return this.mensajeError('Ya existe una categoría activa con ese nombre');
    }
    await this.ejecutar(() => this.categoriaComprobanteService.crearCategoria(nombre));
    this.nombreNuevaCategoria = '';
  }

  /** Disparado en (blur) del input de nombre. Solo escribe si el valor
   *  realmente cambió — evita updates/logs vacíos en cada blur sin edición real. */
  async onBlurNombre(categoria: ConIdType<CategoriaComprobante>, valorInput: string): Promise<void> {
    const nombre = valorInput.trim();
    if (nombre === categoria.nombre) {
      return;
    }
    if (!nombre) {
      return this.mensajeError('El nombre no puede estar vacío');
    }
    if (this.existeOtraActiva(nombre, categoria.idCategoria)) {
      return this.mensajeError('Ya existe una categoría activa con ese nombre');
    }
    await this.ejecutar(() => this.categoriaComprobanteService.editarNombreCategoria(categoria.idCategoria, nombre));
  }

  async toggleActiva(categoria: ConIdType<CategoriaComprobante>): Promise<void> {
    if (!categoria.activa && this.existeOtraActiva(categoria.nombre, categoria.idCategoria)) {
      return this.mensajeError('Ya existe una categoría activa con ese nombre');
    }
    await this.ejecutar(() => categoria.activa
      ? this.categoriaComprobanteService.desactivarCategoria(categoria.idCategoria)
      : this.categoriaComprobanteService.reactivarCategoria(categoria.idCategoria));
  }

  async moverArriba(categoria: ConIdType<CategoriaComprobante>): Promise<void> {
    const index = this.categorias.findIndex(c => c.idCategoria === categoria.idCategoria);
    if (index <= 0) return;
    const anterior = this.categorias[index - 1];
    // Intercambiar orden entre categoria y anterior
    await this.ejecutar(async () => {
      await this.categoriaComprobanteService.actualizarOrden(categoria.idCategoria, anterior.orden);
      await this.categoriaComprobanteService.actualizarOrden(anterior.idCategoria, categoria.orden);
    });
  }

  async moverAbajo(categoria: ConIdType<CategoriaComprobante>): Promise<void> {
    const index = this.categorias.findIndex(c => c.idCategoria === categoria.idCategoria);
    if (index === -1 || index >= this.categorias.length - 1) return;
    const siguiente = this.categorias[index + 1];
    await this.ejecutar(async () => {
      await this.categoriaComprobanteService.actualizarOrden(categoria.idCategoria, siguiente.orden);
      await this.categoriaComprobanteService.actualizarOrden(siguiente.idCategoria, categoria.orden);
    });
  }

  private existeOtraActiva(nombre: string, excluirId: string | null): boolean {
    return this.categorias.some(
      c => c.activa && c.idCategoria !== excluirId && c.nombre.trim().toLowerCase() === nombre.toLowerCase()
    );
  }

  private async ejecutar(fn: () => Promise<unknown>): Promise<void> {
    try {
      await fn();
    } catch (e: any) {
      this.mensajeError(`No se pudo guardar: ${e?.message ?? e}`);
    }
  }

  private mensajeError(msj: string): void {
    Swal.fire({ icon: 'error', text: msj });
  }
}
