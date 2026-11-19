import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, takeUntil } from 'rxjs';
import { ConIdType } from 'src/app/interfaces/conId';
import { Tarifa } from 'src/app/interfaces/tarifa';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { deltaTarifa, textoAumentoTarifa } from 'src/app/shared/utils/historial-tarifa.util';
import { LineaVigenteHoy, avisoEncadenaSobreProgramada } from 'src/app/shared/utils/vigencia-tarifa.util';
import { TarifaFormData } from 'src/app/servicios/tarifario/tarifa-factory.service';
import { TarifaGuardadoService } from 'src/app/servicios/tarifario/tarifa-guardado.service';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';
import Swal from 'sweetalert2';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { RecalculoVigenciaService } from 'src/app/servicios/operaciones/recalculo-vigencia.service';
import { abrirRecalculoVigencia } from '../modal-recalculo-vigencia/modal-recalculo-vigencia.component';

@Component({
  selector: 'app-tarifas-general',
  templateUrl: './tarifas-general.component.html',
  styleUrls: ['./tarifas-general.component.scss'],
  standalone: false,
})
export class TarifasGeneralComponent implements OnInit, OnDestroy {

  /** La General vista hoy (frente vigencia de tarifas, punto 1): se muestra
   *  la vigente hoy (tarifaVigente) con la marca de la programada; "Editar" y
   *  "Aumentar" encadenan sobre la cabeza. Sin programada son la misma. */
  linea: LineaVigenteHoy<ConIdType<Tarifa>> | null = null;
  tarifaVigente: ConIdType<Tarifa> | null = null;
  /** En la vista: true muestra la programada en vez de la vigente hoy. */
  verProgramada = false;
  modo: 'vista' | 'form' | 'aumento' | 'historial' = 'vista';
  puedeEditar = false;
  /** "Operaciones desalineadas" y el panel del recálculo: `tarifas.editar`, el
   *  mismo permiso que versionar (bloque 4). */
  puedeRecalcular = false;
  guardando = false;

  historial: ConIdType<Tarifa>[] = [];
  tarifaHistorialSeleccionada: ConIdType<Tarifa> | null = null;

  private destroy$ = new Subject<void>();

  constructor(
    private tarifarioService: TarifarioService,
    private tarifaGuardadoService: TarifaGuardadoService,
    private permisosService: PermisosService,
    private modalService: NgbModal,
    private recalculoVigencia: RecalculoVigenciaService,
  ) {}

  ngOnInit(): void {
    // Escritura de tarifas: una tarifa nueva es 'crear'; editar o aumentar
    // crea la versión nueva y desactiva la anterior (update) en la misma
    // transacción (TarifarioService.versionarEnTransaccion), así que el gesto
    // necesita las dos acciones.
    this.puedeEditar = this.permisosService.puede('tarifas', 'agregar') && this.permisosService.puede('tarifas', 'editar');
    this.puedeRecalcular = this.permisosService.puede('tarifas', 'editar');

    this.tarifarioService.tarifas$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.linea = this.tarifarioService.getLineaGeneralHoy();
        this.tarifaVigente = this.linea?.vigenteHoy ?? null;
        if (this.linea?.marca?.tipo !== 'programada') { this.verProgramada = false; }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Sobre qué versión se encadenan "Editar" y "Aumentar": la cabeza. */
  get cabeza(): ConIdType<Tarifa> | null {
    return this.linea?.cabeza ?? null;
  }

  /** La que se ve en la vista: la vigente hoy, o la programada si se pidió. */
  get tarifaMostrada(): ConIdType<Tarifa> | null {
    return this.verProgramada ? this.cabeza : this.tarifaVigente;
  }

  /** Aviso del form: encadena sobre la programada, no sobre la que se ve. */
  get avisoEncadena(): string | null {
    return avisoEncadenaSobreProgramada(this.linea?.marca ?? null);
  }

  crear(): void {
    this.modo = 'form';
  }

  editar(): void {
    if (!this.cabeza) return;
    this.modo = 'form';
  }

  async onGuardado(formData: TarifaFormData): Promise<void> {
    this.guardando = true;
    const anterior = this.cabeza;
    const idNueva = await this.tarifaGuardadoService.guardarTarifa(formData, anterior);
    this.guardando = false;
    if (idNueva) {
      this.modo = 'vista';
      if (anterior) this.ofrecerRecalculo(idNueva);
    }
  }

  cancelar(): void {
    this.modo = 'vista';
  }

  aumentar(): void {
    if (!this.cabeza) return;
    this.modo = 'aumento';
  }

  async onAumentoGuardado(formData: TarifaFormData): Promise<void> {
    this.guardando = true;
    const idNueva = await this.tarifaGuardadoService.guardarTarifa(formData, this.cabeza, 'Aumento aplicado');
    this.guardando = false;
    if (idNueva) {
      this.modo = 'vista';
      this.ofrecerRecalculo(idNueva);
    }
  }

  /** "Operaciones desalineadas" (frente vigencia de tarifas, bloque 4): el
   *  panel del recálculo, desde la versión que se está viendo. */
  abrirRecalculo(idVersion: string): void {
    abrirRecalculoVigencia(this.modalService, idVersion, 'general');
  }

  /** Después de guardar una versión nueva: si el alcance no da vacío, abre el
   *  panel con ese alcance (sale encima del Swal de éxito, que se cierra
   *  primero). Si no se puede calcular, avisa y se puede abrir a mano. */
  private async ofrecerRecalculo(idNueva: string): Promise<void> {
    try {
      if (!(await this.tarifarioService.esperarEnMemoria(idNueva, 'general'))) {
        throw new Error('la versión nueva todavía no llegó');
      }
      const alcance = await this.recalculoVigencia.calcularAlcance(idNueva, 'general');
      if (alcance.abiertas.length + alcance.cerradas.length + alcance.excluidas.length === 0) return;
      abrirRecalculoVigencia(this.modalService, idNueva, 'general', alcance);
    } catch (e: unknown) {
      Swal.fire('Operaciones desalineadas', `No se pudo revisar qué operaciones alcanza la versión nueva (${e instanceof Error ? e.message : e}). Se puede abrir desde "Operaciones desalineadas".`, 'warning');
    }
  }

  onAumentoCancelado(): void {
    this.modo = 'vista';
  }

  /** General es singleton — un solo linaje posible, no hace falta reconstruir
   *  nada vía versionAnteriorId, alcanza con listar todas las versiones de
   *  nivel 'general' ordenadas por fecha (más reciente primero). Empate de
   *  fecha (solo debería darse con datos de prueba) se resuelve poniendo la
   *  vigente primero. */
  verHistorial(): void {
    this.historial = this.tarifarioService.getTarifasActuales()
      .filter(t => t.nivel === 'general')
      .sort((a, b) => {
        const porFecha = b.vigenciaDesde.localeCompare(a.vigenciaDesde);
        if (porFecha !== 0) return porFecha;
        if (a.activo !== b.activo) return a.activo ? -1 : 1;
        return 0;
      });
    this.tarifaHistorialSeleccionada = null;
    this.modo = 'historial';
  }

  verVersionHistorial(t: ConIdType<Tarifa>): void {
    this.tarifaHistorialSeleccionada = t;
  }

  volverDesdeVersion(): void {
    this.tarifaHistorialSeleccionada = null;
  }

  volverDesdeHistorial(): void {
    this.modo = 'vista';
    this.tarifaHistorialSeleccionada = null;
  }

  /** Helpers del historial (shared/utils/historial-tarifa.util — TC-P1),
   *  expuestos para el template. */
  readonly deltaGeneral = deltaTarifa;
  readonly textoAumento = textoAumentoTarifa;
}
