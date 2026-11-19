import { Component, HostListener, Input, OnInit } from '@angular/core';
import { NgbActiveModal, NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import Swal from 'sweetalert2';
import { NivelTarifa } from 'src/app/interfaces/tarifa';
import {
  AlcanceRecalculo, EstadoRecalculoOp, OpExcluida, ResultadoRecalculoOp, ResumenTandaRecalculo,
} from 'src/app/interfaces/recalculo-vigencia';
import { RecalculoVigenciaService } from 'src/app/servicios/operaciones/recalculo-vigencia.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { fechaLegible } from 'src/app/shared/utils/fecha.util';
import { colaRecalculo } from 'src/app/shared/utils/recalculo-vigencia.util';
import {
  FilaRecalculo, alcanceRestante, filasRecalculo, resumenMotivosRecalculo, subtituloRecalculo, sumaDiferencias,
  textoEventuales, tituloRecalculo,
} from './modal-recalculo-vigencia.util';

/** Abre el panel. Mientras ejecuta no se puede cerrar (beforeDismiss lee
 *  `ejecutando`, como el modal del cierre en lote). `alcanceInicial`: el que
 *  ya calculó quien lo abre (al guardar una versión, para no abrirlo vacío). */
export function abrirRecalculoVigencia(
  modalService: NgbModal,
  idVersion: string,
  nivel: NivelTarifa,
  alcanceInicial: AlcanceRecalculo | null = null,
): NgbModalRef {
  const modalRef: NgbModalRef = modalService.open(ModalRecalculoVigenciaComponent, {
    size: 'xl',
    scrollable: true,
    beforeDismiss: () => !(modalRef.componentInstance as ModalRecalculoVigenciaComponent).ejecutando,
  });
  const panel = modalRef.componentInstance as ModalRecalculoVigenciaComponent;
  panel.idVersion = idVersion;
  panel.nivel = nivel;
  panel.alcanceInicial = alcanceInicial;
  return modalRef;
}

/** Panel del recálculo por vigencia (frente vigencia de tarifas, bloque 4;
 *  diseño: docs/disenos/vigencia-de-tarifas-y-recalculo.md, "Bloque 4"). Molde:
 *  ModalCierreLoteComponent. Tres fases:
 *  - 'revision': el alcance (RecalculoVigenciaService.calcularAlcance) en tres
 *    grupos —abiertas, cerradas con sus avisos, excluidas con el motivo—, la
 *    línea de las eventuales y el selector de la versión desde la que se
 *    alinea (las del linaje).
 *  - 'ejecutando': una tanda (ejecutarTanda), progreso i de N, Detener,
 *    beforeunload; no se puede cerrar.
 *  - 'resultado': recalculadas, con falla, omitidas y sin procesar. Si quedan
 *    operaciones, "Continuar con las siguientes N" REUSA el alcance (descuenta
 *    las procesadas, alcanceRestante) en vez de recalcularlo: la autoridad es
 *    el coordinador, que relee cada operación, así que un alcance con minutos
 *    no puede producir una escritura equivocada, y recalcularlo cuesta todo
 *    el rango otra vez. "Recalcular el alcance" lo vuelve a leer a pedido.
 *  El resumen no se guarda: cada operación dejó su EDITAR. */
@Component({
  selector: 'app-modal-recalculo-vigencia',
  standalone: false,
  templateUrl: './modal-recalculo-vigencia.component.html',
  styleUrls: ['./modal-recalculo-vigencia.component.scss'],
})
export class ModalRecalculoVigenciaComponent implements OnInit {
  @Input() idVersion!: string;
  @Input() nivel!: NivelTarifa;
  @Input() alcanceInicial: AlcanceRecalculo | null = null;

  /** Las versiones del linaje, por fecha: el selector de "desde". */
  versiones: { idTarifa: string; vigenciaDesde: string; texto: string }[] = [];
  idSeleccionada = '';

  /** El alcance leído y lo que queda de él (sin las procesadas). */
  alcance: AlcanceRecalculo | null = null;
  pendiente: AlcanceRecalculo | null = null;
  private procesadas = new Set<string>();
  calculando = false;
  errorAlcance: string | null = null;

  filasAbiertas: FilaRecalculo[] = [];
  filasCerradas: FilaRecalculo[] = [];

  fase: 'revision' | 'ejecutando' | 'resultado' = 'revision';
  procesadasTanda = 0;
  totalTanda = 0;
  resultados: ResultadoRecalculoOp[] = [];
  resumen: ResumenTandaRecalculo | null = null;
  detenerPedido = false;

  readonly tamanioTanda = RecalculoVigenciaService.TAMANIO_TANDA;

  constructor(
    public activeModal: NgbActiveModal,
    private recalculo: RecalculoVigenciaService,
    private tarifario: TarifarioService,
  ) {}

  ngOnInit(): void {
    this.versiones = this.tarifario.getLinaje(this.idVersion, this.nivel)
      .map(v => ({
        idTarifa: v.idTarifa,
        vigenciaDesde: String(v.vigenciaDesde).slice(0, 10),
        texto: `${v.nombre} — desde ${fechaLegible(String(v.vigenciaDesde).slice(0, 10))}${v.activo ? '' : ' (reemplazada)'}`,
      }))
      .sort((a, b) => a.vigenciaDesde.localeCompare(b.vigenciaDesde));
    this.idSeleccionada = this.idVersion;
    if (this.alcanceInicial) {
      this.usarAlcance(this.alcanceInicial);
    } else {
      this.calcular();
    }
  }

  get ejecutando(): boolean {
    return this.fase === 'ejecutando';
  }

  /** Molde: ModalCierreLoteComponent. */
  @HostListener('window:beforeunload', ['$event'])
  avisarSiEjecutando(evento: BeforeUnloadEvent): void {
    if (this.ejecutando) {
      evento.preventDefault();
      evento.returnValue = '';
    }
  }

  get titulo(): string {
    return this.alcance ? tituloRecalculo(this.alcance.nombreTarifa, this.alcance.desde) : 'Operaciones desalineadas';
  }

  get subtitulo(): string {
    return this.alcance ? subtituloRecalculo(this.alcance.desde, this.versiones.map(v => v.vigenciaDesde)) : '';
  }

  get textoEventuales(): string | null {
    return this.alcance ? textoEventuales(this.alcance.eventualesConAcompaniante) : null;
  }

  get excluidas(): OpExcluida[] {
    return this.alcance?.excluidas ?? [];
  }

  get resumenExcluidas(): string {
    return this.alcance ? resumenMotivosRecalculo(this.alcance.excluidasPorMotivo) : '';
  }

  /** Cuántas quedan por recalcular y cuántas entran en la próxima tanda. */
  get pendientes(): number {
    return this.pendiente ? colaRecalculo(this.pendiente).length : 0;
  }

  get cantidadTanda(): number {
    return Math.min(this.pendientes, this.tamanioTanda);
  }

  onCambioVersion(e: any): void {
    this.idSeleccionada = e.target.value;
    this.calcular();
  }

  /** Lee el alcance (de nuevo): vuelve a la revisión. */
  async calcular(): Promise<void> {
    if (this.ejecutando) return;
    this.calculando = true;
    this.errorAlcance = null;
    try {
      this.usarAlcance(await this.recalculo.calcularAlcance(this.idSeleccionada, this.nivel));
    } catch (e: unknown) {
      this.alcance = null;
      this.pendiente = null;
      this.errorAlcance = e instanceof Error ? e.message : String(e);
    } finally {
      this.calculando = false;
    }
  }

  private usarAlcance(alcance: AlcanceRecalculo): void {
    this.alcance = alcance;
    this.procesadas = new Set();
    this.resultados = [];
    this.resumen = null;
    this.fase = 'revision';
    this.actualizarPendiente();
  }

  private actualizarPendiente(): void {
    this.pendiente = this.alcance ? alcanceRestante(this.alcance, this.procesadas) : null;
    const vigenciaDe = (id: string) => this.versiones.find(v => v.idTarifa === id)?.vigenciaDesde ?? null;
    this.filasAbiertas = filasRecalculo(this.pendiente?.abiertas ?? [], vigenciaDe);
    this.filasCerradas = filasRecalculo(this.pendiente?.cerradas ?? [], vigenciaDe);
  }

  /** Confirmación y primera tanda. */
  async ejecutar(): Promise<void> {
    if (!this.pendiente || this.cantidadTanda === 0 || this.fase !== 'revision') return;
    const tanda = colaRecalculo(this.pendiente).slice(0, this.tamanioTanda);
    const suma = sumaDiferencias(tanda);
    const monto = (n: number) => `${n >= 0 ? '+' : '-'}$ ${Math.abs(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const n = tanda.length;
    const confirmacion = await Swal.fire({
      title: `¿Recalcular ${n} ${n === 1 ? 'operación' : 'operaciones'}?`,
      html: (this.pendientes > n
        ? `Van en tandas de ${this.tamanioTanda}: ahora ${n} de ${this.pendientes}; después podés seguir con las siguientes.<br>`
        : `Tanda de ${n} (tamaño de tanda: ${this.tamanioTanda}).<br>`) +
        `Diferencia total de esta tanda — cliente: <b>${monto(suma.cliente)}</b>, chofer: <b>${monto(suma.chofer)}</b>.<br>` +
        'Cada operación queda con la versión que rige en su fecha. No se deshace con un botón: para volver, hay que cargar otra versión.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: `Recalcular ${n}`,
      cancelButtonText: 'Cancelar',
    });
    if (!confirmacion.isConfirmed) return;
    await this.correrTanda();
  }

  /** "Continuar con las siguientes N": la tanda siguiente del MISMO alcance,
   *  sin las ya procesadas y sin volver a leerlo. */
  async continuar(): Promise<void> {
    if (this.fase !== 'resultado' || this.cantidadTanda === 0) return;
    await this.correrTanda();
  }

  private async correrTanda(): Promise<void> {
    const pendiente = this.pendiente!;
    this.fase = 'ejecutando';
    this.totalTanda = Math.min(colaRecalculo(pendiente).length, this.tamanioTanda);
    this.procesadasTanda = 0;
    this.resultados = [];
    this.resumen = null;
    this.detenerPedido = false;
    try {
      this.resumen = await this.recalculo.ejecutarTanda(pendiente, {
        alAvanzar: (i, _n, resultado) => {
          this.procesadasTanda = i;
          this.resultados = [...this.resultados, resultado];
        },
        detener: () => this.detenerPedido,
      });
      this.resultados = this.resumen.resultados;
    } finally {
      this.resultados.filter(r => r.estado !== 'sinProcesar').forEach(r => this.procesadas.add(r.op.idOperacion));
      this.actualizarPendiente();
      this.fase = 'resultado';
    }
  }

  detener(): void {
    this.detenerPedido = true;
  }

  delEstado(estado: EstadoRecalculoOp): ResultadoRecalculoOp[] {
    return this.resultados.filter(r => r.estado === estado);
  }

  get porcentaje(): number {
    return this.totalTanda === 0 ? 0 : Math.round((this.procesadasTanda / this.totalTanda) * 100);
  }

  numero(r: ResultadoRecalculoOp | OpExcluida): string | number {
    return r.op.numeroOperacion ?? r.op.idOperacion;
  }

  fecha(r: ResultadoRecalculoOp | OpExcluida): string {
    return fechaLegible(r.op.fecha);
  }

  chofer(r: ResultadoRecalculoOp | OpExcluida): string {
    return r.op.chofer ? `${r.op.chofer.apellido} ${r.op.chofer.nombre}` : '';
  }

  cerrar(): void {
    if (this.ejecutando) return;
    this.activeModal.close(this.fase === 'resultado' ? 'ejecutado' : undefined);
  }
}
