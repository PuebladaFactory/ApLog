import { Component, OnDestroy, OnInit } from '@angular/core';
import Swal from 'sweetalert2';
import { merge, Subject, takeUntil } from 'rxjs';
import { ConIdType } from 'src/app/interfaces/conId';
import { Cliente } from 'src/app/interfaces/cliente';
import { Tarifa } from 'src/app/interfaces/tarifa';
import { ClienteService } from 'src/app/servicios/clientes/cliente.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { deltaTarifa, textoAumentoTarifa } from 'src/app/shared/utils/historial-tarifa.util';
import { LineaVigenteHoy, avisoEncadenaSobreProgramada, motivoSinBajaProgramada } from 'src/app/shared/utils/vigencia-tarifa.util';
import { hoyNegocio } from 'src/app/shared/utils/fecha.util';
import { TarifaFormData } from 'src/app/servicios/tarifario/tarifa-factory.service';
import { TarifaGuardadoService } from 'src/app/servicios/tarifario/tarifa-guardado.service';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { RecalculoVigenciaService } from 'src/app/servicios/operaciones/recalculo-vigencia.service';
import { abrirRecalculoVigencia } from '../modal-recalculo-vigencia/modal-recalculo-vigencia.component';

@Component({
  selector: 'app-tarifas-personalizada',
  templateUrl: './tarifas-personalizada.component.html',
  styleUrls: ['./tarifas-personalizada.component.scss'],
  standalone: false,
})
export class TarifasPersonalizadaComponent implements OnInit, OnDestroy {

  clientes: ConIdType<Cliente>[] = [];
  clienteSeleccionado: ConIdType<Cliente> | null = null;
  /** Un linaje por cabeza (frente vigencia de tarifas, punto 1): se muestra
   *  la vigente hoy con la marca de la programada; tarifaSeleccionada (la que
   *  se edita, aumenta y da de baja) es la cabeza. Sin programadas, las dos
   *  son la misma. */
  tarifas: LineaVigenteHoy<ConIdType<Tarifa>>[] = [];
  lineaSeleccionada: LineaVigenteHoy<ConIdType<Tarifa>> | null = null;
  /** En el viewer: true muestra la programada en vez de la vigente hoy. */
  verProgramada = false;
  modo: 'listado' | 'viewer' | 'form' | 'aumento' | 'duplicar' | 'historial' = 'listado';
  tarifaSeleccionada: ConIdType<Tarifa> | null = null;
  historial: ConIdType<Tarifa>[] = [];
  tarifaHistorialSeleccionada: ConIdType<Tarifa> | null = null;
  clienteDestino: ConIdType<Cliente> | null = null;
  puedeEditar = false;
  /** "Operaciones desalineadas" y el panel del recálculo: `tarifas.editar`, el
   *  mismo permiso que versionar (bloque 4). */
  puedeRecalcular = false;
  guardando = false;

  private destroy$ = new Subject<void>();
  private cambioCliente$ = new Subject<void>();

  constructor(
    private clienteService: ClienteService,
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

    // No se filtra por activo (getActivos()): ese campo es una preferencia de
    // visibilidad del tablero de asignaciones, no un criterio de si la entidad
    // puede tener tarifa. clientes$ ya excluye las dadas de baja (removed de
    // Firestore) — ver auditoría del 16/09/2026.
    this.clienteService.clientes$
      .pipe(takeUntil(this.destroy$))
      .subscribe(clientes => {
        this.clientes = clientes
          .filter(c => c.tarifasHabilitadas.some(t => t.nivel === 'personalizada'))
          .sort((a, b) => a.razonSocial.localeCompare(b.razonSocial, 'es', { sensitivity: 'base' }));
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.cambioCliente$.complete();
  }

  /** Suscribe this.tarifas a las personalizadas vigentes del cliente dado,
   *  cortando cualquier suscripción anterior (cambio de cliente propio o
   *  destino de un Duplicar). Factorizado porque seleccionarCliente() y
   *  onDuplicarGuardado() necesitan hacer exactamente esto. */
  private suscribirTarifasDe(cliente: ConIdType<Cliente>): void {
    this.cambioCliente$.next();
    this.tarifarioService.tarifas$
      .pipe(takeUntil(merge(this.destroy$, this.cambioCliente$)))
      .subscribe(() => {
        this.tarifas = this.tarifarioService.getLineasPersonalizadasHoy(cliente.idCliente);
      });
  }

  /** (change) crudo del <select>, mismo patrón que selectProvincia/selectMunicipio
   *  en los -alta.component.ts (parámetro `any` para no pelear con strictTemplates). */
  seleccionarCliente(e: any): void {
    const idCliente: string = e.target.value;
    const cliente = this.clientes.find(c => c.idCliente === idCliente) ?? null;
    this.clienteSeleccionado = cliente;
    this.lineaSeleccionada = null;
    this.tarifaSeleccionada = null;
    this.historial = [];
    this.tarifaHistorialSeleccionada = null;
    this.modo = 'listado';

    if (!cliente) {
      this.cambioCliente$.next();
      this.tarifas = [];
      return;
    }

    this.suscribirTarifasDe(cliente);
  }

  modoTarifacionLabel(t: ConIdType<Tarifa>): string {
    return t.modoTarifacion === 'km' ? 'Por km' : 'Por categoría';
  }

  ver(linea: LineaVigenteHoy<ConIdType<Tarifa>>): void {
    this.lineaSeleccionada = linea;
    this.tarifaSeleccionada = linea.cabeza;
    this.verProgramada = false;
    this.modo = 'viewer';
  }

  volverAlListado(): void {
    this.lineaSeleccionada = null;
    this.tarifaSeleccionada = null;
    this.modo = 'listado';
  }

  nuevaTarifa(): void {
    this.lineaSeleccionada = null;
    this.tarifaSeleccionada = null;
    this.modo = 'form';
  }

  /** La que se ve en el viewer: la vigente hoy, o la programada si se pidió.
   *  También es la plantilla de "Duplicar" (se duplica lo que se está viendo). */
  get tarifaMostrada(): ConIdType<Tarifa> | null {
    if (!this.lineaSeleccionada) return this.tarifaSeleccionada;
    return this.verProgramada ? this.lineaSeleccionada.cabeza : this.lineaSeleccionada.vigenteHoy;
  }

  /** Aviso del form y del aumento: encadenan sobre la programada, no sobre la
   *  que se ve. */
  get avisoEncadena(): string | null {
    return avisoEncadenaSobreProgramada(this.lineaSeleccionada?.marca ?? null);
  }

  /** Motivo por el que "Dar de baja" está deshabilitado (0.8: la baja de una
   *  cabeza programada se rechaza), o null. */
  get motivoSinBaja(): string | null {
    return this.tarifaSeleccionada ? motivoSinBajaProgramada(this.tarifaSeleccionada, hoyNegocio()) : null;
  }

  editar(): void {
    if (!this.tarifaSeleccionada) return;
    this.modo = 'form';
  }

  async onGuardado(formData: TarifaFormData): Promise<void> {
    this.guardando = true;
    const anterior = this.tarifaSeleccionada;
    const idNueva = await this.tarifaGuardadoService.guardarTarifa(formData, anterior);
    this.guardando = false;
    if (idNueva) {
      this.modo = 'listado';
      if (anterior) this.ofrecerRecalculo(idNueva);
    }
  }

  onCancelarForm(): void {
    this.modo = this.tarifaSeleccionada ? 'viewer' : 'listado';
  }

  aumentar(): void {
    if (!this.tarifaSeleccionada) return;
    this.modo = 'aumento';
  }

  async onAumentoGuardado(formData: TarifaFormData): Promise<void> {
    this.guardando = true;
    const idNueva = await this.tarifaGuardadoService.guardarTarifa(formData, this.tarifaSeleccionada, 'Aumento aplicado');
    this.guardando = false;
    if (idNueva) {
      this.modo = 'listado';
      this.ofrecerRecalculo(idNueva);
    }
  }

  /** "Operaciones desalineadas" (frente vigencia de tarifas, bloque 4): el
   *  panel del recálculo, desde la versión que se está viendo. */
  abrirRecalculo(idVersion: string): void {
    abrirRecalculoVigencia(this.modalService, idVersion, 'personalizada');
  }

  /** Después de guardar una versión nueva: si el alcance no da vacío, abre el
   *  panel con ese alcance (sale encima del Swal de éxito, que se cierra
   *  primero). Si no se puede calcular, avisa y se puede abrir a mano. */
  private async ofrecerRecalculo(idNueva: string): Promise<void> {
    try {
      if (!(await this.tarifarioService.esperarEnMemoria(idNueva, 'personalizada'))) {
        throw new Error('la versión nueva todavía no llegó');
      }
      const alcance = await this.recalculoVigencia.calcularAlcance(idNueva, 'personalizada');
      if (alcance.abiertas.length + alcance.cerradas.length + alcance.excluidas.length === 0) return;
      abrirRecalculoVigencia(this.modalService, idNueva, 'personalizada', alcance);
    } catch (e: unknown) {
      Swal.fire('Operaciones desalineadas', `No se pudo revisar qué operaciones alcanza la versión nueva (${e instanceof Error ? e.message : e}). Se puede abrir desde "Operaciones desalineadas".`, 'warning');
    }
  }

  onAumentoCancelado(): void {
    this.modo = 'viewer';
  }

  /** Incluye al cliente actual — duplicar al mismo cliente es un flujo válido
   *  (crea un linaje nuevo e independiente, sin tocar el original) desde el
   *  ajuste del 10/09/2026. El `.html` avisa cuando se elige el mismo cliente
   *  vigente. */
  get clientesParaDuplicar(): ConIdType<Cliente>[] {
    return this.clientes;
  }

  get duplicandoAlMismoCliente(): boolean {
    return this.clienteDestino?.idCliente === this.clienteSeleccionado?.idCliente;
  }

  duplicar(): void {
    if (!this.tarifaSeleccionada) return;
    this.clienteDestino = null;
    this.modo = 'duplicar';
  }

  seleccionarClienteDestino(e: any): void {
    const idCliente: string = e.target.value;
    this.clienteDestino = this.clientesParaDuplicar.find(c => c.idCliente === idCliente) ?? null;
  }

  async onDuplicarGuardado(formData: TarifaFormData): Promise<void> {
    if (!this.clienteDestino) return;
    this.guardando = true;
    const ok = await this.tarifaGuardadoService.guardarTarifa(formData, null);
    this.guardando = false;
    if (!ok) return;

    const destino = this.clienteDestino;
    this.clienteSeleccionado = destino;
    this.clienteDestino = null;
    this.lineaSeleccionada = null;
    this.tarifaSeleccionada = null;
    this.modo = 'listado';
    this.suscribirTarifasDe(destino);
  }

  onDuplicarCancelado(): void {
    this.clienteDestino = null;
    this.modo = 'viewer';
  }

  /** Baja definitiva sin reemplazo — para cuando la tarifa ya no debería ser
   *  candidata en operaciones nuevas (ej. la entidad cambió de modoTarifacion
   *  y esta quedó obsoleta) pero no es "una versión más" de sí misma, así que
   *  no corresponde nuevaVersionTarifa(). La confirmación deja explícito que
   *  es irreversible — no hay "reactivar". */
  async darDeBaja(): Promise<void> {
    if (!this.tarifaSeleccionada || this.motivoSinBaja) return;
    const respuesta = await Swal.fire({
      title: 'Dar de baja esta tarifa',
      html: 'Esta acción es <strong>definitiva</strong> y no se puede deshacer. La tarifa dejará de estar disponible como opción para operaciones nuevas.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Sí, dar de baja',
      cancelButtonText: 'Cancelar',
    });
    if (!respuesta.isConfirmed) return;

    this.guardando = true;
    const ok = await this.tarifaGuardadoService.darDeBajaTarifa(this.tarifaSeleccionada);
    this.guardando = false;
    if (ok) {
      this.lineaSeleccionada = null;
      this.tarifaSeleccionada = null;
      this.modo = 'listado';
    }
  }

  /** Historial del LINAJE de la tarifa que se está viendo — reconstruye la
   *  cadena de versiones siguiendo versionAnteriorId hacia atrás desde
   *  tarifaSeleccionada (que siempre es la cabeza de su linaje, programada
   *  incluida, ya que solo
   *  se llega acá desde el viewer). Un cliente puede tener a lo sumo 1
   *  tarifa personalizada vigente (a diferencia de Especial), pero igual se
   *  camina el linaje por versionAnteriorId en vez de listar todo lo del
   *  cliente, por las dudas de que haya más de un linaje histórico (uno dado
   *  de baja y otro creado después, por ejemplo). */
  verHistorial(): void {
    const vigente = this.tarifaSeleccionada;
    if (!vigente) return;
    const propias = this.tarifarioService.getTarifasActuales()
      .filter(t => t.nivel === 'personalizada' && t.idEntidadDueño === vigente.idEntidadDueño);
    const porId = new Map(propias.map(t => [t.idTarifa, t]));
    const cadena: ConIdType<Tarifa>[] = [vigente];
    let actual: ConIdType<Tarifa> = vigente;
    while (actual.versionAnteriorId) {
      const anterior = porId.get(actual.versionAnteriorId);
      if (!anterior) break;
      cadena.push(anterior);
      actual = anterior;
    }
    this.historial = cadena;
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
    this.modo = 'viewer';
    this.tarifaHistorialSeleccionada = null;
  }

  /** Helpers del historial (shared/utils/historial-tarifa.util — TC-P1),
   *  expuestos para el template. */
  readonly deltaPersonalizada = deltaTarifa;
  readonly textoAumento = textoAumentoTarifa;
}
