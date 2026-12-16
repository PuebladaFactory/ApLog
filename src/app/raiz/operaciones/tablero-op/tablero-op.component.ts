import { Component, OnDestroy, OnInit } from '@angular/core';
import { filter, Subject, takeUntil } from 'rxjs';
import { ConId } from 'src/app/interfaces/conId';
import { EstadoOp, Operacion } from 'src/app/interfaces/operacion';
import { DateRange, DateRangeService, toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { ModalDetalleOpComponent } from '../modal-detalle-op/modal-detalle-op.component';
import { BajaObjetoComponent } from 'src/app/shared/modales/baja-objeto/baja-objeto.component';
import { OperacionService } from 'src/app/servicios/operaciones/operacion.service';
import Swal from 'sweetalert2';
import { FormatoNumericoService } from 'src/app/servicios/formato-numerico/formato-numerico.service';
import { OperacionesExportService } from 'src/app/servicios/operaciones/operaciones-export.service';
import { CargaAsignacionComponent } from '../carga-asignacion/carga-asignacion.component';
import { NivelTarifa } from 'src/app/interfaces/tarifa';
import { EtiquetaNivelTarifaPipe } from 'src/app/shared/pipes/etiqueta-nivel-tarifa.pipe';
import { ClaseNivelTarifaPipe } from 'src/app/shared/pipes/clase-nivel-tarifa.pipe';
import { etiquetaEstadoOp } from 'src/app/shared/utils/estado-op.util';
import { nivelLadoOp } from 'src/app/shared/utils/nivel-tarifa-op.util';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';
import { instanteLegible } from 'src/app/shared/utils/fecha.util';
import { CierreLoteService } from 'src/app/servicios/operaciones/cierre-lote.service';
import { ValidacionLote } from 'src/app/interfaces/cierre-lote';
import { Resultado } from 'src/app/interfaces/resultado';
import {
  alternarSeleccion, podarSeleccion, preseleccionMarcadas, seleccionVisible,
} from 'src/app/shared/utils/cierre-lote.util';
import { ModalCierreLoteComponent } from '../modal-cierre-lote/modal-cierre-lote.component';

// =====================
// MODELOS
// =====================
interface OpRow {
  indice: number;
  fecha: string;
  estado: string;
  idOperacion: string;
  cliente: string;
  idCliente: string;
  chofer: string;
  idChofer: string;
  categoria: string;
  patente: string;
  acomp: string;
  tarifa: string;
  tarifaBadges: { clase: string; etiqueta: string }[];
  aCobrar: string;      // formateado
  aPagar: string;       // formateado
  aCobrarNum: number;   // numérico real
  aPagarNum: number;    // numérico real
  hojaRuta: string | number | null;
  proveedor: string;
  observaciones: string | null;
  _raw: ConId<Operacion>;
  [key: string]: any;
}
interface FiltrosState {
  textoGlobal: string | null;
  columnas: Record<string,string>;
  clienteId: string | null;
  choferId: string | null;
  principal: 'cliente'|'chofer'|null;
  sortCampo: string | null;
  sortDir: 'asc'|'desc'|null;
}



// =====================
// COMPONENTE
// =====================

@Component({
  selector: 'app-tablero-op-v2',
  standalone: false,
  templateUrl: './tablero-op.component.html',
  styleUrls: ['./tablero-op.component.scss'],
})
export class TableroOpComponent implements OnInit, OnDestroy {

  private destroy$ = new Subject<void>();

  private readonly etiquetaNivelTarifaPipe = new EtiquetaNivelTarifaPipe();
  private readonly claseNivelTarifaPipe = new ClaseNivelTarifaPipe();

  operacionesPeriodo: ConId<Operacion>[] = [];
  operacionesVista: OpRow[] = [];
  opSeleccionada!: ConId<Operacion> | null;

  columnasDisponibles = [
    'estado','fecha','idOperacion','cliente','chofer','categoria','patente',
    'acomp','tarifa','aCobrar','aPagar','hojaRuta','proveedor','observaciones'
  ];

  columnasVisibles: string[] = [];

  filtros: FiltrosState = {
    textoGlobal: null,
    columnas: {},
    clienteId: null,
    choferId: null,
    principal: null,
    sortCampo: null,
    sortDir: null
  };

  clientesDropdown: any[] = [];
  choferesDropdown: any[] = [];

  clienteSeleccionado: string | null = null;
  choferSeleccionado: string | null = null;

  private readonly STORAGE_FILTROS_KEY = 'tablero_op_filtros_v2';
  private STORAGE_RANGE_KEY = 'tablero_op_range_v1';

  // UI estado
  columnasDropdownOpen = false;


  isLoading = false;

  // Marca "lista para cerrar" (cierre en lote, bloque 4). El botón de la fila
  // se gatea con *appPermiso="'operaciones.cerrar'"; sin ese permiso la fila
  // muestra sólo el indicador, sin gesto. marcando: filas con el pedido en
  // curso, para no mandarlo dos veces.
  readonly puedeMarcar: boolean;
  marcando = new Set<string>();

  // Modo selección del cierre en lote (bloque 6). Molde:
  // LiquidacionNuevaComponent (Set de ids, toggle, getter que intersecta con
  // lo visible). Fuera del modo, nada de esto se ve ni cambia el tablero.
  modoSeleccion = false;
  seleccion = new Set<string>();
  readonly MAX = CierreLoteService.MAX_OPERACIONES_LOTE;
  /** Aviso visible del pie: tope alcanzado o marcadas recortadas. */
  avisoSeleccion: string | null = null;

  fechaDesde:any;
  fechaHasta:any;



// -----------------------------
// STATE COLUMNAS
// -----------------------------


columnWidths: Record<string, number> = {};
private STORAGE_COL_WIDTH_KEY = 'tablero_op_colwidth_v1';

private resizingCol: string | null = null;
private resizeStartX = 0;
private resizeStartWidth = 0;

  constructor(
    private dateRange: DateRangeService,
    private modalService: NgbModal,
    private operacionService: OperacionService,
    private formatoNum: FormatoNumericoService,
    private operacionesExport: OperacionesExportService,
    permisos: PermisosService,
    private cierreLote: CierreLoteService,
  ) {
    this.puedeMarcar = permisos.puede('operaciones', 'cerrar');
  }

  // =====================
  // INIT
  // =====================

  ngOnInit(): void {

    this.cargarColumnasVisibles();
    this.cargarFiltrosDeStorage();
    this.restaurarRangoPropio();

    this.loadColumnWidths();
    this.dateRange.range$
      .pipe(
        filter((r): r is DateRange => r !== null),
        takeUntil(this.destroy$))
      .subscribe(r => {
        this.isLoading = true;
        localStorage.setItem(
          this.STORAGE_RANGE_KEY,
          JSON.stringify({
            desde: r.desde.toISOString(),
            hasta: r.hasta.toISOString(),
            tipo: r.tipo
          })
        );
        const desde = toISODateString(r.desde);
        const hasta = toISODateString(r.hasta);
        this.fechaDesde = desde;
        this.fechaHasta = hasta;
        // Cierre en lote: el rango nuevo reemplaza las operaciones enteras, así
        // que la selección anterior ya no se refiere a nada. Se limpia (no se
        // poda ni se vuelve a preseleccionar).
        this.seleccion = new Set();
        this.avisoSeleccion = null;
        
        this.operacionService.cargarOperaciones(desde, hasta, 'desc');
      });

      this.operacionService.operaciones$
        .pipe(takeUntil(this.destroy$))
        .subscribe(ops => {
          this.operacionesPeriodo = ops;
          this.rebuildDropdownsBase();
          this.syncFiltroLabels();
          this.aplicarFiltros();
          // Misma carga, otra emisión: se podan las que dejaron de estar abiertas.
          if (this.modoSeleccion) this.seleccion = podarSeleccion(this.seleccion, ops);
          setTimeout(() => { this.isLoading = false; }, 500);
        });

  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private restaurarRangoPropio() {
    const s = localStorage.getItem(this.STORAGE_RANGE_KEY);
    if (!s) return;

    const r = JSON.parse(s);

    this.dateRange.setRange({
      desde: new Date(r.desde),
      hasta: new Date(r.hasta),
      tipo: r.tipo
    });
  }

  private loadColumnWidths() {
    const s = localStorage.getItem(this.STORAGE_COL_WIDTH_KEY);
    if (s) this.columnWidths = JSON.parse(s);
    }


  private saveColumnWidths() {
    localStorage.setItem(
    this.STORAGE_COL_WIDTH_KEY,
    JSON.stringify(this.columnWidths)
    );
  }

// ===================== MAPEO =====================

  private mapOp(op: ConId<Operacion>, i:number): OpRow {
    const aCobrarNum = op.valoresNuevos?.cliente.aCobrar ?? 0;
    const aPagarNum  = op.valoresNuevos?.chofer.aPagar ?? 0;
    const tarifaBadges = this.getTarifaBadges(op);

    return {
      indice: i+1,
      fecha: op.fecha,
      estado: this.getEstadoLabel(op.estado),
      idOperacion: op.idOperacion,
      cliente: op.cliente.razonSocial,
      idCliente: op.cliente.id,
      chofer: `${op.chofer.apellido} ${op.chofer.nombre}`,
      idChofer: op.chofer.id,
      categoria: this.getCategoria(op),
      patente: op.vehiculo.dominio,
      acomp: op.acompaniante ? 'Sí':'No',
      tarifa: tarifaBadges.map(b => b.etiqueta).join(' / '),
      tarifaBadges,
      aCobrar: `$${this.formatoNum.convertirAValorFormateado(aCobrarNum)}`,
      aPagar: `$${this.formatoNum.convertirAValorFormateado(aPagarNum)}`,
      aCobrarNum,
      aPagarNum,
      hojaRuta: op.hojaRuta,
      proveedor: op.proveedor?.razonSocial ?? 'No',
      observaciones: op.observaciones,
      _raw: op
    };
  }

 // ===================== FILTROS =====================

  aplicarFiltros() {
    let data = this.operacionesPeriodo.map((o,i)=>this.mapOp(o,i));

    if (this.filtros.clienteId) {
      data = data.filter(r=>r.idCliente === this.filtros.clienteId);
    }

    if (this.filtros.choferId) {
      data = data.filter(r=>r.idChofer === this.filtros.choferId);
    }

    for (const c in this.filtros.columnas) {
      const v = this.filtros.columnas[c];
      if (!v) continue;

      if (c === 'aCobrar') {
        const num = Number(v.replace(',', '.'));
        if (!isNaN(num)) {
          data = data.filter(r => r.aCobrarNum === num);
          continue;
        }
      }

      if (c === 'aPagar') {
        const num = Number(v.replace(',', '.'));
        if (!isNaN(num)) {
          data = data.filter(r => r.aPagarNum === num);
          continue;
        }
      }

      data = data.filter(r =>
        String(r[c]).toLowerCase().includes(v.toLowerCase())
      );
    }

    if (this.filtros.textoGlobal) {
      const t = this.filtros.textoGlobal.toLowerCase();
      data = data.filter(r =>
        Object.values(r).some(v =>
          String(v).toLowerCase().includes(t)
        )
      );
    }

    if (this.filtros.sortCampo) {
      const c = this.filtros.sortCampo;
      const d = this.filtros.sortDir === 'asc' ? 1 : -1;

      data.sort((a,b)=>{

        if (c === 'aCobrar') return (a.aCobrarNum - b.aCobrarNum) * d;
        if (c === 'aPagar')  return (a.aPagarNum  - b.aPagarNum)  * d;

        const v1 = a[c];
        const v2 = b[c];
        if (v1==null) return 1;
        if (v2==null) return -1;
        if (v1>v2) return d;
        if (v1<v2) return -d;
        return 0;
      });
    }

    this.operacionesVista = data;
    this.rebuildDropdownsDesdeFiltradas();
    this.guardarFiltrosEnStorage();
  }

  private guardarFiltrosEnStorage() {
    const data = {
      filtros: this.filtros,
      clienteSeleccionado: this.clienteSeleccionado,
      choferSeleccionado: this.choferSeleccionado
    };

    localStorage.setItem(
      this.STORAGE_FILTROS_KEY,
      JSON.stringify(data)
    );
  }

  private cargarFiltrosDeStorage() {
    const s = localStorage.getItem(this.STORAGE_FILTROS_KEY);
    if (!s) return;

    try {
      const data = JSON.parse(s);

      this.filtros = {
        ...this.filtros,
        ...data.filtros
      };

      this.clienteSeleccionado = data.clienteSeleccionado ?? null;
      this.choferSeleccionado = data.choferSeleccionado ?? null;

    } catch {
      localStorage.removeItem(this.STORAGE_FILTROS_KEY);
    }
  }

  limpiarFiltrosTotales() {

    this.filtros = {
      textoGlobal: null,
      columnas: {},
      clienteId: null,
      choferId: null,
      principal: null,
      sortCampo: null,
      sortDir: null
    };

    this.clienteSeleccionado = null;
    this.choferSeleccionado = null;

    localStorage.removeItem(this.STORAGE_FILTROS_KEY);

    this.rebuildDropdownsBase();
    this.aplicarFiltros();
  }

  onFiltroColumna(col:string, val:string) {
    if (val) this.filtros.columnas[col] = val;
    else delete this.filtros.columnas[col];

    this.aplicarFiltros();
  }

  private syncFiltroLabels() {

    if (this.filtros.clienteId) {
      this.clienteSeleccionado =
        this.clientesDropdown.find(c =>
          c.idCliente === this.filtros.clienteId
        ) ?? null;
    }

    if (this.filtros.choferId) {
      this.choferSeleccionado =
        this.choferesDropdown.find(c =>
          c.idChofer === this.filtros.choferId
        ) ?? null;
    }
  }




  // ===================== SORT =====================

  sortBy(col:string) {
    if (this.filtros.sortCampo !== col) {
      this.filtros.sortCampo = col;
      this.filtros.sortDir = 'asc';
    } else if (this.filtros.sortDir === 'asc') {
      this.filtros.sortDir = 'desc';
    } else {
      this.filtros.sortCampo = null;
      this.filtros.sortDir = null;
    }
    this.aplicarFiltros();
  }


// ===================== COLUMNAS UI =====================

  toggleColumnasDropdown() {
    this.columnasDropdownOpen = !this.columnasDropdownOpen;
  }

  isColVisible(c:string) {
    return this.columnasVisibles.includes(c);
  }

  toggleCol(c:string) {
    const i = this.columnasVisibles.indexOf(c);
    if (i>=0) this.columnasVisibles.splice(i,1);
    else this.columnasVisibles.push(c);
    localStorage.setItem('op_cols', JSON.stringify(this.columnasVisibles));
  }

  private cargarColumnasVisibles() {
    const s = localStorage.getItem('op_cols');
    this.columnasVisibles = s ? JSON.parse(s) : [
      'estado','fecha','cliente','chofer','categoria','aCobrar','aPagar','hojaRuta','observaciones'
    ];
  }

  // ===================== ANCHOS =====================


  getColWidth(col:string): string | null {
    const map: Record<string,string> = {
    estado: '9rem',
    fecha: '11rem',
    cliente: '15rem',
    chofer: '15rem',
    idOperacion: '12rem',
    categoria: '10rem',
    hojaRuta: '12rem',
    aCobrar: '10rem',
    aPagar: '12rem',
    observaciones: '10rem'
    };
    return map[col] ?? null;
  }


  // ===================== FILTROS CRUZADOS UI =====================

  seleccionarCliente(id: string | null) {
    this.clienteSeleccionado = id;
    this.filtros.clienteId = id;
    if (id) this.filtros.principal = 'cliente';
    this.aplicarFiltros();
  }

  seleccionarChofer(id: string | null) {
    this.choferSeleccionado = id;
    this.filtros.choferId = id;
    if (id) this.filtros.principal = 'chofer';
    this.aplicarFiltros();
  }

  limpiarFiltrosCruzados() {
    this.clienteSeleccionado = null;
    this.choferSeleccionado = null;
    this.filtros.clienteId = null;
    this.filtros.choferId = null;
    this.filtros.principal = null;
    this.rebuildDropdownsBase();
    this.aplicarFiltros();
  }

  private rebuildDropdownsBase() {
    const mapC = new Map<string,string>();
    const mapCh = new Map<string,string>();

    for (const o of this.operacionesPeriodo) {
      mapC.set(o.cliente.id, o.cliente.razonSocial);
      mapCh.set(o.chofer.id, `${o.chofer.apellido} ${o.chofer.nombre}`);
    }

    this.clientesDropdown = [...mapC.entries()].map(([id,n])=>({id,n}));
    this.choferesDropdown = [...mapCh.entries()].map(([id,n])=>({id,n}));

    this.clientesDropdown = [...mapC.entries()]
      .map(([id,n]) => ({id,n}))
      .sort((a,b) =>
        a.n.localeCompare(b.n, 'es', { sensitivity: 'base' })
      );

    this.choferesDropdown = [...mapCh.entries()]
      .map(([id,n]) => ({id,n}))
      .sort((a,b) =>
        a.n.localeCompare(b.n, 'es', { sensitivity: 'base' })
    );


  }

  private rebuildDropdownsDesdeFiltradas() {
    if (this.filtros.principal === 'cliente' && this.filtros.clienteId) {
      const set = new Map<string,string>();
      for (const r of this.operacionesVista) {
        set.set(r.idChofer, r.chofer);
      }
      this.choferesDropdown = [...set.entries()].map(([id,n])=>({id,n}));
    }

    if (this.filtros.principal === 'chofer' && this.filtros.choferId) {
      const set = new Map<string,string>();
      for (const r of this.operacionesVista) {
        set.set(r.idCliente, r.cliente);
      }
      this.clientesDropdown = [...set.entries()].map(([id,n])=>({id,n}));
    }
  }



  // ===================== BADGES ESTADO =====================

  private getEstadoLabel(e: EstadoOp): string {
    // Única definición, compartida con el informe Excel (estado-op.util).
    return etiquetaEstadoOp(e);
  }

  getEstadoBadgeClass(estado: string) {
    switch (estado) {
      case 'Abierta':     return 'ms-2 align-middle badge rounded-pill bg-success';
      case 'Cerrada':     return 'ms-2 align-middle badge rounded-pill bg-danger';
      case 'Proforma CL': return 'ms-2 align-middle badge rounded-pill bg-warning text-dark';
      case 'Proforma CH': return 'ms-2 align-middle badge rounded-pill bg-warning text-dark';
      case 'Liq CL':      return 'ms-2 align-middle badge rounded-pill bg-info text-dark';
      case 'Liq CH':      return 'ms-2 align-middle badge rounded-pill bg-secondary';
      case 'Liquidada':   return 'ms-2 align-middle badge rounded-pill bg-primary';
      default:            return 'ms-2 align-middle badge rounded-pill bg-light text-secondary';
    }
  }

  // ===================== HEADERS LABEL =====================

  headerLabel(col:string): string {
    const map: Record<string,string> = {
      aCobrar: 'A Cobrar',
      aPagar: 'A Pagar',
      hojaRuta: 'Hoja Ruta'
    };

    if (map[col]) return map[col];
    return col.charAt(0).toUpperCase() + col.slice(1);
  }

  // ===================== TOOLTIP DE CELDA =====================

  /** Texto del `title` de una celda de datos (UX-4): el valor entero, para
   *  verlo cuando `.text-truncate` lo corta. Vacío en `estado` y `tarifa`,
   *  que muestran badges y no texto. Única política del tooltip: si cambia
   *  (algunas columnas, sólo con texto escondido), se cambia acá. */
  tituloCelda(row: OpRow, col: string): string {
    if (col === 'estado' || col === 'tarifa') return '';
    const valor: unknown = row[col];
    return valor === null || valor === undefined ? '' : String(valor);
  }

  // ===================== HELPERS =====================

  getCategoria(op: Operacion): string {
    // TODO: refactor Tablero — la categoría ya está en op.vehiculo (RefVehiculo).
    return op.vehiculo.categoria.nombre ?? 'Sin categoría';
  }

  private badgeDeNivel(nivel: NivelTarifa | null): { clase: string; etiqueta: string } {
    return {
      clase: this.claseNivelTarifaPipe.transform(nivel),
      etiqueta: this.etiquetaNivelTarifaPipe.transform(nivel),
    };
  }

  /** Un solo badge si cliente y chofer tienen el mismo nivel aplicado (caso
   *  normal de Eventual/Personalizada, o General/Especial coincidentes);
   *  dos badges — cliente primero, chofer después — cuando difieren (caso
   *  real posible en General/Especial). */
  getTarifaBadges(op: Operacion): { clase: string; etiqueta: string }[] {
    const nivelCliente = nivelLadoOp(op, 'cliente');
    const nivelChofer = nivelLadoOp(op, 'chofer');

    if (nivelCliente === nivelChofer) {
      return [this.badgeDeNivel(nivelCliente)];
    }
    return [this.badgeDeNivel(nivelCliente), this.badgeDeNivel(nivelChofer)];
  }

  // -----------------------------
// WIDTH GETTER
// -----------------------------


getColWidthPx(col: string): number {
  if (this.columnWidths[col]) return this.columnWidths[col];


  switch (col) {
    case 'estado': return 95;
    case 'fecha': return 110;    
    case 'proveedor':
    case 'tarifa': 
    case 'aCobrar':
    case 'aPagar': return 120;
    case 'hojaRuta': return 100;
    case 'categoria':
    case 'observaciones': return 115;
    case 'acciones': return 260;
    case 'idOperacion': return 160;
    case 'patente': 
    case 'acomp': return 90;
    default: return 180;
  }
}


getColWidthStyle(col: string) {
  return { width: this.getColWidthPx(col) + 'px' };
}


// -----------------------------
// RESIZE LOGIC
// -----------------------------


startResize(event: MouseEvent, col: string) {
  event.preventDefault();
  event.stopPropagation();


  this.resizingCol = col;
  this.resizeStartX = event.clientX;
  this.resizeStartWidth = this.getColWidthPx(col);


  document.addEventListener('mousemove', this.onResizeMove);
  document.addEventListener('mouseup', this.onResizeEnd);
}


onResizeMove = (event: MouseEvent) => {
  if (!this.resizingCol) return;


  const delta = event.clientX - this.resizeStartX;
  const newWidth = Math.max(70, this.resizeStartWidth + delta);


  this.columnWidths[this.resizingCol] = newWidth;
};


onResizeEnd = () => {
  if (!this.resizingCol) return;


  this.saveColumnWidths();
  this.resizingCol = null;


  document.removeEventListener('mousemove', this.onResizeMove);
  document.removeEventListener('mouseup', this.onResizeEnd);
};

  // ===================== ACCIONES =====================

  seleccionarOp(idOp:string){    
    let op = this.operacionesPeriodo.find(o=>{return o.idOperacion === idOp});
    if(op){
      return op
    } else {
      return null
    }  
  }
  
  abrirModalDetalle(idOp:string, accion: 'vista' | 'editar' | 'cerrar') {
  // emitir evento o abrir modal
    this.opSeleccionada = this.seleccionarOp(idOp);
    this.modalDetalle(accion);
  }

  eliminar(idOp:string) {
    this.opSeleccionada = this.seleccionarOp(idOp);
    Swal.fire({
              title: "¿Desea dar de baja la operación?",
              //text: "No se podrá revertir esta acción",
              icon: "warning",
              showCancelButton: true,
              confirmButtonColor: "#3085d6",
              cancelButtonColor: "#d33",
              confirmButtonText: "Confirmar",
              cancelButtonText: "Cancelar"
            }).then((result) => {
              if (result.isConfirmed) {
                this.openModalBaja();    
              }
            }); 
  }

  modalDetalle(modo: 'vista' | 'editar' | 'cerrar'){
    {
      const modalRef = this.modalService.open(ModalDetalleOpComponent, {
        windowClass: 'myCustomModalClass',
        centered: true,
        size: 'lg',
      });

      modalRef.componentInstance.op = this.opSeleccionada;
      modalRef.componentInstance.modo = modo;
      modalRef.result.then(
        (result) => {

        },
        (reason) => {}
      );
    }
  }

  async openModalBaja(){
    {
      const modalRef = this.modalService.open(BajaObjetoComponent, {
        windowClass: 'myCustomModalClass',
        centered: true,
        scrollable: true, 
        size: 'sm',     
      });   

      let info = {
        modo: "operaciones",
        item: this.opSeleccionada,
      }  
      ////////////////console.log()(info); */
      
      modalRef.componentInstance.fromParent = info;
      try {
        const motivo = await modalRef.result;
        if (!motivo) return;
        if (this.opSeleccionada) {
          this.isLoading = true;
          const resultado = await this.operacionService.bajaOperacion(this.opSeleccionada, motivo);
          this.isLoading = false;

          if (!resultado.exito) {
            await Swal.fire({ icon: 'error', title: 'No se pudo dar de baja', text: resultado.mensaje });
            return;
          }
          await Swal.fire({ icon: 'success', title: 'Operación eliminada', text: resultado.mensaje });
        }

      } catch (e) {
        console.warn("El modal fue cancelado o falló:", e);
      }

    }
  }

  modalCargaMultiple(){
    {
      
      const modalRef = this.modalService.open(CargaAsignacionComponent, {
        windowClass: "modal-super-xl",
        centered: true,
        size: "xl",
        backdrop: true,
      });      

      /* let info = {
        modo: modo,
        item: this.opEditar,
      }  */

      
      //modalRef.componentInstance.fromParent = info;
      modalRef.result.then(
        (result) => {
          
        },
        (reason) => {}
      );
    }
  }

  /** Informe Excel del tablero, por la fachada del camino nuevo. Exporta LO QUE
   *  SE VE: operacionesVista son las filas con los filtros aplicados y en el
   *  orden de la pantalla (antes bajaba operacionesPeriodo, todo el rango, sin
   *  filtros). El spinner se apaga ANTES de cualquier Swal: el overlay lo tapa. */
  async descargarOp(): Promise<void> {
    if (this.operacionesVista.length === 0) {
      Swal.fire({
        icon: 'info',
        title: 'No hay operaciones para exportar',
        text: 'Con los filtros actuales no queda ninguna operación en el tablero.',
      });
      return;
    }

    let error: unknown = null;
    this.isLoading = true;
    try {
      await this.operacionesExport.descargar({
        desde: this.fechaDesde,
        hasta: this.fechaHasta,
        operaciones: this.operacionesVista.map(r => r._raw),
        filtros: this.descripcionFiltros(),
      });
    } catch (e) {
      error = e;
    } finally {
      this.isLoading = false;
    }

    if (error) {
      Swal.fire({
        icon: 'error',
        title: 'No se pudo generar el informe',
        text: (error as Error)?.message ?? String(error),
      });
    }
  }

  /** Filtros activos en texto, para el subtítulo del archivo. El nombre de la
   *  entidad sale de las filas visibles (los dropdowns se reconstruyen según el
   *  filtro principal y pueden no tener el id buscado). */
  private descripcionFiltros(): string[] {
    const textos: string[] = [];

    if (this.filtros.clienteId) {
      const fila = this.operacionesVista.find(r => r.idCliente === this.filtros.clienteId);
      textos.push(`Cliente: ${fila?.cliente ?? this.filtros.clienteId}`);
    }
    if (this.filtros.choferId) {
      const fila = this.operacionesVista.find(r => r.idChofer === this.filtros.choferId);
      textos.push(`Chofer: ${fila?.chofer ?? this.filtros.choferId}`);
    }
    for (const [col, valor] of Object.entries(this.filtros.columnas)) {
      if (valor) textos.push(`${this.headerLabel(col)}: "${valor}"`);
    }
    if (this.filtros.textoGlobal) {
      textos.push(`Búsqueda: "${this.filtros.textoGlobal}"`);
    }

    return textos;
  }


  // --- VISIBILIDAD DE ACCIONES POR ESTADO ---

  puedeEditar(op: any): boolean {
    // 'Cerrada' habilitado a partir del frente de Documentación (adjuntos reales,
    // Cowork) — dentro del modal todo lo demás sigue bloqueado por ciclo==='abierta'
    // (puedeEditarDetalleCompleto/puedeEditarKmYMultiplicadores/puedeEditarAdExtraConcepto/
    // adExtraValor en operacion-valor-lado); lo único editable en una op cerrada es
    // la documentación adjunta. Liquidada/Proforma quedan afuera a propósito.
    return op.estado === 'Abierta' || op.estado === 'Cerrada';
  }


  /** Por el ciclo del documento, no por la etiqueta (cierre en lote, bloque
   *  4): el lote y la marca dependen de este predicado. Hoy coinciden — una
   *  abierta nunca tiene banderas de proforma ni de liquidación —, así que el
   *  cambio es de robustez, no de conjunto. */
  puedeCerrar(row: OpRow): boolean {
    return row._raw.estado.ciclo === 'abierta';
  }

  // ===================== CIERRE EN LOTE: SELECCIÓN (bloque 6) =====================

  /** Entra al modo selección y preselecciona las abiertas MARCADAS de lo
   *  visible (hasta el tope). No toca filtros, orden ni anchos. */
  entrarModoSeleccion(): void {
    const { seleccion, recortadas } = preseleccionMarcadas(this.operacionesVista.map(r => r._raw), this.MAX);
    this.seleccion = seleccion;
    this.modoSeleccion = true;
    this.avisoSeleccion = recortadas > 0
      ? `Hay ${recortadas} operaciones marcadas más que no se preseleccionaron: el lote admite hasta ${this.MAX}.`
      : null;
  }

  /** Sale del modo y vacía la selección. */
  salirModoSeleccion(): void {
    this.modoSeleccion = false;
    this.seleccion = new Set();
    this.avisoSeleccion = null;
  }

  /** Tilda o destilda una fila. Tildar más que el tope se rechaza con un
   *  aviso en el pie; el checkbox vuelve a su estado real. */
  alternarSeleccionFila(row: OpRow, evento: Event): void {
    const resultado = alternarSeleccion(this.seleccion, row._raw, this.MAX);
    if (resultado === 'tope') {
      this.avisoSeleccion = `El lote admite hasta ${this.MAX} operaciones: destildá alguna para sumar otra.`;
    } else if (resultado !== 'noCerrable') {
      this.avisoSeleccion = null;
    }
    (evento.target as HTMLInputElement).checked = this.seleccion.has(row.idOperacion);
  }

  /** Sobre lo que vale la acción: selección ∩ visible ∩ abierta. */
  get seleccionados(): ConId<Operacion>[] {
    return seleccionVisible(this.seleccion, this.operacionesVista.map(r => r._raw));
  }

  get abiertasVisibles(): number {
    return this.operacionesVista.filter(r => this.puedeCerrar(r)).length;
  }

  /** Seleccionadas que el filtro actual esconde: no entran al lote. */
  get seleccionadasOcultas(): number {
    return this.seleccion.size - this.seleccionados.length;
  }

  /** Valida la selección y abre la revisión. Si la validación falla (la
   *  consulta de InformeOp), se muestra el error y la revisión NO se abre:
   *  nunca se trata lo desconocido como cerrable. */
  async revisarCierreLote(): Promise<void> {
    const seleccion = this.seleccionados;
    if (seleccion.length === 0) return;
    const abiertasDelFiltro = this.operacionesVista.map(r => r._raw).filter(op => op.estado?.ciclo === 'abierta');

    let validacion: ValidacionLote;
    this.isLoading = true;
    try {
      validacion = await this.cierreLote.validar(seleccion, abiertasDelFiltro);
    } catch (e: unknown) {
      this.isLoading = false;
      Swal.fire({
        icon: 'error',
        title: 'No se pudo revisar el lote',
        text: `No se pudo comprobar qué operaciones se pueden cerrar: ${e instanceof Error ? e.message : String(e)}`,
      });
      return;
    }
    this.isLoading = false;

    // Mientras el lote corre, el modal no se cierra por backdrop ni Escape
    // (bloque 7): sólo Detener. beforeDismiss lee el estado del componente.
    // Sin `centered`: centrado verticalmente, el modal reparte su crecimiento
    // arriba y abajo mientras el lote agrega filas, y el Detener se mueve.
    // Anclado arriba crece sólo hacia abajo (y con `scrollable`, hasta el alto
    // de la pantalla).
    const modalRef: NgbModalRef = this.modalService.open(ModalCierreLoteComponent, {
      size: 'xl',
      scrollable: true,
      beforeDismiss: () => !(modalRef.componentInstance as ModalCierreLoteComponent).ejecutando,
    });
    modalRef.componentInstance.validacion = validacion;
    // Después de ejecutar, se sale del modo selección; con "Volver" se sigue en él.
    modalRef.result.then(
      (resultado) => { if (resultado === 'ejecutado') this.salirModoSeleccion(); },
      () => {},
    );
  }

  // ===================== MARCA "LISTA PARA CERRAR" =====================

  /** Una marca sólo significa algo sobre una abierta: la de una cerrada
   *  documenta quién la declaró lista y no interviene en nada (ver
   *  docs/disenos/cierre-en-lote.md, "La marca"), así que no se muestra. */
  estaMarcada(row: OpRow): boolean {
    return this.puedeCerrar(row) && row._raw.listaParaCerrar != null;
  }

  tituloMarca(row: OpRow): string {
    const marca = row._raw.listaParaCerrar;
    if (!this.estaMarcada(row) || !marca) return 'Marcar como lista para cerrar';
    return `Lista para cerrar: marcada por ${marca.usuario} el ${instanteLegible(marca.instante)}`;
  }

  /** Gesto suelto: escritura parcial del campo, sin abrir el modal. Sin
   *  confirmación (se deshace con otro clic) y sin aviso de éxito: la fila
   *  cambia sola con la emisión del listener. */
  async alternarMarca(row: OpRow): Promise<void> {
    if (!this.puedeCerrar(row) || this.marcando.has(row.idOperacion)) return;
    const marcar = !this.estaMarcada(row);
    this.marcando.add(row.idOperacion);
    let resultado: Resultado<void>;
    try {
      resultado = await this.operacionService.marcarListaParaCerrar(row.idOperacion, marcar);
    } finally {
      // finally, no después del await: si el servicio lanza, la fila tiene que salir
      // de marcando igual; si no, queda el spinner girando y el botón apagado.
      this.marcando.delete(row.idOperacion);
    }
    if (!resultado.exito) {
      Swal.fire({
        icon: 'error',
        title: marcar ? 'No se pudo marcar la operación' : 'No se pudo quitar la marca',
        text: resultado.mensaje,
      });
    }
  }


  puedeEliminar(op: any): boolean {
    //console.log("op", op);
    
    return op.estado === 'Abierta';
  }

}
