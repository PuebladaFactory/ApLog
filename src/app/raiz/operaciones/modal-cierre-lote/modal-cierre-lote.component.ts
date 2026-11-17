import { Component, HostListener, Input, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import Swal from 'sweetalert2';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import {
  AvisoCierre, EstadoCierreEnLote, OpCerrable, ResultadoCierreEnLote, ResumenEjecucionLote, SeleccionLote,
  ValidacionLote,
} from 'src/app/interfaces/cierre-lote';
import { CierreLoteService } from 'src/app/servicios/operaciones/cierre-lote.service';
import {
  ETIQUETA_AVISO, armarSeleccionLote, contarAvisos, resumenMotivos,
} from 'src/app/shared/utils/cierre-lote.util';
import { fechaLegible } from 'src/app/shared/utils/fecha.util';

/** Revisión y ejecución del cierre en lote (frente cierre en lote, bloques 6
 *  y 7). Tres fases:
 *  - 'revision': recibe la validación ya hecha (CierreLoteService.validar
 *    corre en tablero-op antes de abrir: si falla, no se abre) y muestra los
 *    cuatro grupos —1. se cierran, marcadas; 2. se cierran, sin marcar (sólo
 *    con el tilde del grupo); 3. no se pueden cerrar; 4. abiertas sin marcar
 *    no seleccionadas—. Ningún aviso deshabilita nada. "Cerrar N operaciones"
 *    le entrega `seleccionLote` a CierreLoteService.ejecutar.
 *  - 'ejecutando': progreso i de N con el resultado de cada operación,
 *    Detener, aviso de beforeunload; el modal no se puede cerrar (lo impide
 *    el beforeDismiss con que lo abre tablero-op, que lee `ejecutando`).
 *  - 'resultado': cerradas, fallidas, omitidas y sin procesar, con su
 *    motivo. "Cerrar" cierra el modal con 'ejecutado'. No sobrevive al
 *    cierre del modal: cada cierre dejó su CERRAR en registroLog. */
@Component({
  selector: 'app-modal-cierre-lote',
  standalone: false,
  templateUrl: './modal-cierre-lote.component.html',
  styleUrls: ['./modal-cierre-lote.component.scss'],
})
export class ModalCierreLoteComponent implements OnInit {
  @Input() validacion!: ValidacionLote;

  /** Tildadas de los grupos 1 y 2. Arrancan todas: vienen de la selección. */
  tildadas = new Set<string>();
  /** Tilde del grupo 2: sin él, ninguna sin marcar entra al lote. */
  incluirSinMarcar = false;
  /** Aviso cuyo chip del resumen se tocó: resalta esas filas. */
  avisoResaltado: AvisoCierre | null = null;

  fase: 'revision' | 'ejecutando' | 'resultado' = 'revision';
  /** Progreso de la ejecución: i de n. */
  procesadas = 0;
  total = 0;
  /** Resultados a medida que llegan (en ejecución) o completos (al terminar). */
  resultados: ResultadoCierreEnLote[] = [];
  resumen: ResumenEjecucionLote | null = null;
  detenerPedido = false;

  readonly etiquetaAviso = ETIQUETA_AVISO;

  constructor(
    public activeModal: NgbActiveModal,
    private cierreLote: CierreLoteService,
  ) {}

  ngOnInit(): void {
    this.tildadas = new Set([
      ...this.validacion.cerrablesMarcadas,
      ...this.validacion.cerrablesSinMarcar,
    ].map(c => c.op.idOperacion));
  }

  get ejecutando(): boolean {
    return this.fase === 'ejecutando';
  }

  /** Molde: GeneradorOperacionesComponent. */
  @HostListener('window:beforeunload', ['$event'])
  avisarSiEjecutando(evento: BeforeUnloadEvent): void {
    if (this.ejecutando) {
      evento.preventDefault();
      evento.returnValue = '';
    }
  }

  get resumenAvisosMarcadas(): { aviso: AvisoCierre; cantidad: number }[] {
    return contarAvisos(this.validacion.cerrablesMarcadas);
  }

  get resumenAvisosSinMarcar(): { aviso: AvisoCierre; cantidad: number }[] {
    return contarAvisos(this.validacion.cerrablesSinMarcar);
  }

  get resumenRechazos(): string {
    return resumenMotivos(this.validacion.rechazosPorMotivo);
  }

  /** Lo que se le entrega al lote. */
  get seleccionLote(): SeleccionLote {
    return armarSeleccionLote(
      this.validacion.cerrablesMarcadas, this.validacion.cerrablesSinMarcar,
      this.tildadas, this.incluirSinMarcar,
    );
  }

  get cantidadACerrar(): number {
    const s = this.seleccionLote;
    return s.marcadas.length + s.sinMarcar.length;
  }

  /** Confirmación y ejecución. Cerrar no se deshace (sólo baja y
   *  restauración), así que se confirma una vez más con la cantidad. */
  async cerrarLote(): Promise<void> {
    const seleccion = this.seleccionLote;
    const n = seleccion.marcadas.length + seleccion.sinMarcar.length;
    if (n === 0 || this.fase !== 'revision') return;

    const confirmacion = await Swal.fire({
      title: `¿Cerrar ${n} ${n === 1 ? 'operación' : 'operaciones'}?`,
      text: 'Cerrar no se deshace: la única vuelta atrás es dar de baja y restaurar.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: `Cerrar ${n}`,
      cancelButtonText: 'Cancelar',
    });
    if (!confirmacion.isConfirmed) return;

    this.fase = 'ejecutando';
    this.total = n;
    this.procesadas = 0;
    this.resultados = [];
    this.detenerPedido = false;
    try {
      this.resumen = await this.cierreLote.ejecutar(seleccion, {
        alAvanzar: (i, _n, resultado) => {
          this.procesadas = i;
          this.resultados = [...this.resultados, resultado];
        },
        detener: () => this.detenerPedido,
      });
      this.resultados = this.resumen.resultados;
    } finally {
      this.fase = 'resultado';
    }
  }

  detener(): void {
    this.detenerPedido = true;
  }

  delEstado(estado: EstadoCierreEnLote): ResultadoCierreEnLote[] {
    return this.resultados.filter(r => r.estado === estado);
  }

  get porcentaje(): number {
    return this.total === 0 ? 0 : Math.round((this.procesadas / this.total) * 100);
  }

  alternar(c: OpCerrable): void {
    const id = c.op.idOperacion;
    if (this.tildadas.has(id)) this.tildadas.delete(id);
    else this.tildadas.add(id);
  }

  etiquetaDeAviso(aviso: AvisoCierre): string {
    return ETIQUETA_AVISO[aviso];
  }

  resaltar(aviso: AvisoCierre): void {
    this.avisoResaltado = this.avisoResaltado === aviso ? null : aviso;
  }

  numero(op: ConId<Operacion>): string | number {
    return op.numeroOperacion ?? op.idOperacion;
  }

  fecha(op: Operacion): string {
    return fechaLegible(op.fecha);
  }

  chofer(op: Operacion): string {
    return `${op.chofer.apellido} ${op.chofer.nombre}`;
  }

  volver(): void {
    if (this.ejecutando) return;
    this.activeModal.dismiss();
  }

  /** Cierra el modal después de ejecutar: tablero-op sale del modo selección. */
  terminar(): void {
    this.activeModal.close('ejecutado');
  }
}
