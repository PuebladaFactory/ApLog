import { Component, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { FinanzasExportService, FormatoExportacionFin } from 'src/app/servicios/finanzas-nueva/finanzas-export.service';
import { TablaListadoComponent } from 'src/app/shared/tabla/tabla-listado/tabla-listado.component';
import { ETIQUETA_TIPO_ENTIDAD, armarLibroCuentas } from 'src/app/shared/utils/exportacion-finanzas.util';
import { esEntidadLiq } from 'src/app/shared/utils/finanzas.util';
import { Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { AccionListado, ColumnaListado, EventoAccionListado, OrdenListado } from 'src/app/interfaces/tabla-listado';
import { RegistrarMovimientoComponent } from '../modales/registrar-movimiento/registrar-movimiento.component';
import { enlaceCuenta } from '../enlace-cuenta';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { FinanzasConsultaService } from 'src/app/servicios/finanzas-nueva/finanzas-consulta.service';
import {
  CuentaEntidadFin, DIAS_ALERTA_ANTIGUEDAD, LadoCuenta, TotalesCuentas, totalizarCuentas,
} from 'src/app/shared/utils/cuentas-finanzas.util';

type Fila = CuentaEntidadFin;

/** Finanzas → Cuentas: una fila por entidad con saldo abierto, informes sin
 *  facturar o saldo a favor. A cobrar (clientes) / A pagar (choferes y
 *  proveedores). En vivo, calculado al consultar (FinanzasConsultaService →
 *  armarCuentas). Acciones (F3): registrar cobro/pago desde la fila o
 *  "Nuevo cobro/pago" (RegistrarMovimientoComponent). "Ver cuenta" abre la
 *  Cuenta de la entidad (F5, ruta finanzas/cuenta/:tipo/:id). */
@Component({
  selector: 'app-finanzas-cuentas',
  standalone: false,
  templateUrl: './finanzas-cuentas.component.html',
  styleUrl: './finanzas-cuentas.component.scss',
})
export class FinanzasCuentasComponent implements OnInit, OnDestroy {

  cuentas: Fila[] = [];
  filtradas: Fila[] = [];
  totales: TotalesCuentas = totalizarCuentas([]);
  columnas: ColumnaListado<Fila>[] = [];
  cargando = true;
  error: string | null = null;

  readonly hoy = toISODateString(new Date());
  readonly diasAlerta = DIAS_ALERTA_ANTIGUEDAD;
  readonly ordenInicial: OrdenListado = { key: 'nombre', asc: true };
  readonly trackCuenta = (c: Fila) => c.clave;

  readonly acciones: AccionListado<Fila>[] = [
    { id: 'cuenta', label: 'Ver cuenta', clase: 'btn-outline-primary' },
    // Las tres entidades del informe tienen el gesto de su lado; un proveedor
    // externo, los dos (B5b: le pagamos y nos paga), sea cual sea su lado.
    {
      id: 'cobrar', label: 'Registrar cobro', clase: 'btn-outline-success', permiso: 'finanzas.agregar',
      visible: c => c.lado === 'cobrar' || !esEntidadLiq(c.tipo),
    },
    {
      id: 'pagar', label: 'Registrar pago', clase: 'btn-outline-success', permiso: 'finanzas.agregar',
      visible: c => c.lado === 'pagar' || !esEntidadLiq(c.tipo),
    },
  ];

  /** La tabla: de ahí salen las filas EN EL ORDEN que se ve (F57). */
  @ViewChild(TablaListadoComponent) tabla?: TablaListadoComponent<Fila>;
  exportando = false;
  private exportServ = inject(FinanzasExportService);

  private destroy$ = new Subject<void>();

  constructor(
    private consulta: FinanzasConsultaService,
    private modalService: NgbModal,
    private router: Router,
  ) {}

  get filtros(): { lado: LadoCuenta; texto: string } {
    return this.consulta.filtrosCuentas;
  }

  ngOnInit(): void {
    this.columnas = this.armarColumnas();
    this.consulta.observarCuentas(this.hoy)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: cuentas => {
          this.cuentas = cuentas;
          this.aplicarFiltros();
          this.cargando = false;
        },
        error: e => {
          console.error('Error al leer las cuentas de Finanzas', e);
          this.error = `No se pudieron leer las cuentas: ${e?.message ?? e}`;
          this.cargando = false;
        },
      });
  }

  /** Excel / PDF de lo que muestra la tabla (lado, búsqueda y orden; F8a). */
  async exportar(formato: FormatoExportacionFin): Promise<void> {
    if (this.exportando) return;
    this.exportando = true;
    try {
      const filas = this.tabla?.filas ?? this.filtradas;
      await this.exportServ.descargar(armarLibroCuentas(filas, this.filtros.lado, this.filtros.texto, this.hoy), formato);
    } catch (e: any) {
      console.error('Error al exportar Cuentas', e);
      this.error = `No se pudo exportar: ${e?.message ?? e}`;
    } finally {
      this.exportando = false;
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  cambiarLado(lado: LadoCuenta): void {
    if (this.filtros.lado === lado) return;
    this.filtros.lado = lado;
    this.columnas = this.armarColumnas();
    this.aplicarFiltros();
  }

  onTexto(texto: string): void {
    this.filtros.texto = texto;
    this.aplicarFiltros();
  }

  aplicarFiltros(): void {
    const texto = this.filtros.texto.trim().toLowerCase();
    this.filtradas = this.cuentas.filter(c =>
      c.lado === this.filtros.lado &&
      (!texto || c.nombre.toLowerCase().includes(texto) || String(c.cuit).includes(texto)));
    this.totales = totalizarCuentas(this.filtradas);
  }

  onAccion(ev: EventoAccionListado<Fila>): void {
    if (ev.id === 'cuenta') this.router.navigate(['/finanzas/cuenta', ev.item.tipo, ev.item.idEntidad]);
    else if (ev.id === 'cobrar' || ev.id === 'pagar') this.abrirRegistro(ev.item, ev.id);
  }

  /** Abre el modal de cobro/pago. Con `cuenta` la entidad queda fija; sin
   *  ella (botón "Nuevo"), se elige del lado activo. `lado`: el gesto de la
   *  fila, que sólo decide para un proveedor externo (las otras tres entidades
   *  van con el de su cuenta). La tabla se actualiza sola por los listeners. */
  abrirRegistro(cuenta: Fila | null, lado: LadoCuenta = this.filtros.lado): void {
    const modalRef = this.modalService.open(RegistrarMovimientoComponent, {
      size: 'xl', centered: true, scrollable: true, backdrop: 'static', keyboard: false,
    });
    modalRef.componentInstance.cuenta = cuenta;
    modalRef.componentInstance.lado = lado;
    modalRef.result.catch(() => {});
  }

  private armarColumnas(): ColumnaListado<Fila>[] {
    const cobrar = this.filtros.lado === 'cobrar';
    const columnas: ColumnaListado<Fila>[] = [
      {
        key: 'nombre', label: cobrar ? 'Cliente' : 'Entidad', valor: c => c.nombre, orden: c => c.nombre,
        enlace: c => enlaceCuenta(c.tipo, c.idEntidad, 'cuentas'),
      },
    ];
    if (!cobrar) {
      columnas.push({ key: 'tipo', label: 'Tipo', valor: c => ETIQUETA_TIPO_ENTIDAD[c.tipo], orden: c => c.tipo });
    }
    columnas.push(
      { key: 'cuit', label: 'CUIT', valor: c => c.cuit, orden: c => String(c.cuit) },
      { key: 'saldoFacturado', label: 'Facturado abierto', valor: c => c.saldoFacturado, orden: c => c.saldoFacturado, tipo: 'moneda' },
      { key: 'cantidadFacturados', label: 'Comprob.', valor: c => c.cantidadFacturados, orden: c => c.cantidadFacturados, tipo: 'numero', align: 'center' },
      {
        key: 'saldoMas60', label: `+${DIAS_ALERTA_ANTIGUEDAD} días`, valor: c => c.saldoMas60, orden: c => c.saldoMas60, tipo: 'moneda',
        clase: c => (c.saldoMas60 > 0 ? 'text-danger' : ''),
      },
      {
        key: 'diasMasAntiguo', label: 'Antigüedad (días)', valor: c => c.diasMasAntiguo ?? '—', orden: c => c.diasMasAntiguo ?? -1,
        tipo: 'numero', align: 'center',
      },
      { key: 'sinFacturar', label: 'Sin facturar', valor: c => c.sinFacturar, orden: c => c.sinFacturar, tipo: 'moneda', clase: 'text-muted' },
      { key: 'saldoAFavor', label: cobrar ? 'Saldo a favor' : 'Anticipos', valor: c => c.saldoAFavor, orden: c => c.saldoAFavor, tipo: 'moneda' },
      { key: 'neto', label: 'Neto', valor: c => c.neto, orden: c => c.neto, tipo: 'moneda', clase: 'table-success' },
    );
    return columnas;
  }
}
