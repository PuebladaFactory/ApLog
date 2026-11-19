import { Component, OnDestroy, OnInit } from '@angular/core';
import Swal from 'sweetalert2';
import { merge, Subject, takeUntil } from 'rxjs';
import { ConIdType } from 'src/app/interfaces/conId';
import { Cliente } from 'src/app/interfaces/cliente';
import { Chofer } from 'src/app/interfaces/chofer';
import { Proveedor } from 'src/app/interfaces/proveedor';
import { EntidadTipo } from 'src/app/interfaces/tarifa';
import { TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { ClienteService } from 'src/app/servicios/clientes/cliente.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { deltaTarifaEspecial, textoAumentoTarifa } from 'src/app/shared/utils/historial-tarifa.util';
import { LineaVigenteHoy, avisoEncadenaSobreProgramada, motivoSinBajaProgramada } from 'src/app/shared/utils/vigencia-tarifa.util';
import { hoyNegocio } from 'src/app/shared/utils/fecha.util';
import { TarifaEspecialFormData } from 'src/app/servicios/tarifario/tarifa-especial-factory.service';
import { TarifaGuardadoService } from 'src/app/servicios/tarifario/tarifa-guardado.service';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { RecalculoVigenciaService } from 'src/app/servicios/operaciones/recalculo-vigencia.service';
import { abrirRecalculoVigencia } from '../modal-recalculo-vigencia/modal-recalculo-vigencia.component';

interface EntidadOpcion {
  id: string;
  nombre: string;
}

@Component({
  selector: 'app-tarifas-especial',
  templateUrl: './tarifas-especial.component.html',
  styleUrls: ['./tarifas-especial.component.scss'],
  standalone: false,
})
export class TarifasEspecialComponent implements OnInit, OnDestroy {

  entidadTipo: EntidadTipo = 'cliente';
  clientesHabilitados: ConIdType<Cliente>[] = [];
  choferesHabilitados: ConIdType<Chofer>[] = [];
  proveedoresHabilitados: ConIdType<Proveedor>[] = [];
  /** Sin filtrar por capacidad — para resolver nombres de alcance en el
   *  listado/viewer (una tarifa especial de chofer/proveedor puede tener
   *  alcance acotado a CUALQUIER cliente, no solo los habilitados para
   *  'especial'). */
  clientesTodos: ConIdType<Cliente>[] = [];

  entidadSeleccionada: EntidadOpcion | null = null;
  /** Un linaje por cabeza (frente vigencia de tarifas, punto 1): se muestra
   *  la vigente hoy con la marca de la programada; tarifaSeleccionada (la que
   *  se edita, aumenta y da de baja) es la cabeza. Sin programadas, las dos
   *  son la misma. */
  tarifas: LineaVigenteHoy<ConIdType<TarifaEspecial>>[] = [];
  lineaSeleccionada: LineaVigenteHoy<ConIdType<TarifaEspecial>> | null = null;
  /** En el viewer: true muestra la programada en vez de la vigente hoy. */
  verProgramada = false;
  modo: 'listado' | 'viewer' | 'form' | 'aumento' | 'duplicar' | 'historial' = 'listado';
  tarifaSeleccionada: ConIdType<TarifaEspecial> | null = null;
  historial: ConIdType<TarifaEspecial>[] = [];
  tarifaHistorialSeleccionada: ConIdType<TarifaEspecial> | null = null;
  entidadDestino: EntidadOpcion | null = null;
  puedeEditar = false;
  /** "Operaciones desalineadas" y el panel del recálculo: `tarifas.editar`, el
   *  mismo permiso que versionar (bloque 4). */
  puedeRecalcular = false;
  guardando = false;

  private destroy$ = new Subject<void>();
  private cambioEntidad$ = new Subject<void>();

  constructor(
    private clienteService: ClienteService,
    private choferService: ChoferService,
    private proveedorService: ProveedorService,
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

    // No se filtra por activo (getActivos()) en ninguno de los 3: ese campo es
    // una preferencia de visibilidad del tablero de asignaciones, no un
    // criterio de si la entidad puede tener tarifa especial. Los observables
    // sin filtrar ya excluyen las dadas de baja (removed de Firestore) — ver
    // auditoría del 16/09/2026.
    this.clienteService.clientes$
      .pipe(takeUntil(this.destroy$))
      .subscribe(clientes => {
        this.clientesTodos = clientes;
        this.clientesHabilitados = clientes.filter(c => c.tarifasHabilitadas.some(t => t.nivel === 'especial'));
      });

    this.choferService.choferes$
      .pipe(takeUntil(this.destroy$))
      .subscribe(choferes => {
        // Choferes de proveedor tienen tarifasHabilitadas === null (heredan
        // del proveedor, no pueden tener especial propia) — se excluyen acá.
        this.choferesHabilitados = choferes.filter(c => c.tarifasHabilitadas !== null && c.tarifasHabilitadas.some(t => t.nivel === 'especial'));
      });

    this.proveedorService.proveedores$
      .pipe(takeUntil(this.destroy$))
      .subscribe(proveedores => {
        this.proveedoresHabilitados = proveedores.filter(p => p.tarifasHabilitadas.some(t => t.nivel === 'especial'));
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.cambioEntidad$.complete();
  }

  get opcionesEntidad(): EntidadOpcion[] {
    if (this.entidadTipo === 'cliente') {
      return [...this.clientesHabilitados]
        .sort((a, b) => a.razonSocial.localeCompare(b.razonSocial, 'es', { sensitivity: 'base' }))
        .map(c => ({ id: c.idCliente, nombre: c.razonSocial }));
    }
    if (this.entidadTipo === 'chofer') {
      return [...this.choferesHabilitados]
        .sort((a, b) => {
          const porApellido = a.datosPersonales.apellido.localeCompare(b.datosPersonales.apellido, 'es', { sensitivity: 'base' });
          if (porApellido !== 0) return porApellido;
          return a.datosPersonales.nombre.localeCompare(b.datosPersonales.nombre, 'es', { sensitivity: 'base' });
        })
        .map(c => ({ id: c.idChofer, nombre: `${c.datosPersonales.apellido}, ${c.datosPersonales.nombre}` }));
    }
    return [...this.proveedoresHabilitados]
      .sort((a, b) => a.razonSocial.localeCompare(b.razonSocial, 'es', { sensitivity: 'base' }))
      .map(p => ({ id: p.idProveedor, nombre: p.razonSocial }));
  }

  /** Mismo entidadTipo que la entidad actual (no tiene sentido duplicar el
   *  parche de una columna a otra). Incluye a la entidad actual — duplicar a
   *  la misma entidad es un flujo válido (crea un linaje nuevo e
   *  independiente, sin tocar el original) desde el ajuste del 10/09/2026.
   *  El `.html` avisa cuando se elige la misma entidad vigente. */
  get opcionesEntidadDestino(): EntidadOpcion[] {
    return this.opcionesEntidad;
  }

  get duplicandoALaMismaEntidad(): boolean {
    return this.entidadDestino?.id === this.entidadSeleccionada?.id;
  }

  onCambioEntidadTipo(e: any): void {
    this.entidadTipo = e.target.value as EntidadTipo;
    this.entidadSeleccionada = null;
    this.lineaSeleccionada = null;
    this.tarifaSeleccionada = null;
    this.historial = [];
    this.tarifaHistorialSeleccionada = null;
    this.modo = 'listado';
    this.cambioEntidad$.next();
    this.tarifas = [];
  }

  private suscribirTarifasDe(idEntidad: string): void {
    this.cambioEntidad$.next();
    this.tarifarioService.tarifasEspeciales$
      .pipe(takeUntil(merge(this.destroy$, this.cambioEntidad$)))
      .subscribe(() => {
        this.tarifas = this.tarifarioService.getLineasEspecialesHoy(idEntidad);
      });
  }

  seleccionarEntidad(e: any): void {
    const id: string = e.target.value;
    const entidad = this.opcionesEntidad.find(o => o.id === id) ?? null;
    this.entidadSeleccionada = entidad;
    this.lineaSeleccionada = null;
    this.tarifaSeleccionada = null;
    this.historial = [];
    this.tarifaHistorialSeleccionada = null;
    this.modo = 'listado';

    if (!entidad) {
      this.cambioEntidad$.next();
      this.tarifas = [];
      return;
    }

    this.suscribirTarifasDe(entidad.id);
  }

  /** Nombre a mostrar para tarifa.alcance cuando es 'entidadCliente' —
   *  resuelto acá porque el viewer/form no inyectan ClienteService. */
  nombreClientePorId(idCliente: string): string | null {
    return this.clientesTodos.find(c => c.idCliente === idCliente)?.razonSocial ?? null;
  }

  ver(linea: LineaVigenteHoy<ConIdType<TarifaEspecial>>): void {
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
  get tarifaMostrada(): ConIdType<TarifaEspecial> | null {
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

  async onGuardado(formData: TarifaEspecialFormData): Promise<void> {
    this.guardando = true;
    const anterior = this.tarifaSeleccionada;
    const idNueva = await this.tarifaGuardadoService.guardarTarifaEspecial(formData, anterior);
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

  async onAumentoGuardado(formData: TarifaEspecialFormData): Promise<void> {
    this.guardando = true;
    const idNueva = await this.tarifaGuardadoService.guardarTarifaEspecial(formData, this.tarifaSeleccionada, 'Aumento aplicado');
    this.guardando = false;
    if (idNueva) {
      this.modo = 'listado';
      this.ofrecerRecalculo(idNueva);
    }
  }

  /** "Operaciones desalineadas" (frente vigencia de tarifas, bloque 4): el
   *  panel del recálculo, desde la versión que se está viendo. */
  abrirRecalculo(idVersion: string): void {
    abrirRecalculoVigencia(this.modalService, idVersion, 'especial');
  }

  /** Después de guardar una versión nueva: si el alcance no da vacío, abre el
   *  panel con ese alcance (sale encima del Swal de éxito, que se cierra
   *  primero). Si no se puede calcular, avisa y se puede abrir a mano. */
  private async ofrecerRecalculo(idNueva: string): Promise<void> {
    try {
      if (!(await this.tarifarioService.esperarEnMemoria(idNueva, 'especial'))) {
        throw new Error('la versión nueva todavía no llegó');
      }
      const alcance = await this.recalculoVigencia.calcularAlcance(idNueva, 'especial');
      if (alcance.abiertas.length + alcance.cerradas.length + alcance.excluidas.length === 0) return;
      abrirRecalculoVigencia(this.modalService, idNueva, 'especial', alcance);
    } catch (e: unknown) {
      Swal.fire('Operaciones desalineadas', `No se pudo revisar qué operaciones alcanza la versión nueva (${e instanceof Error ? e.message : e}). Se puede abrir desde "Operaciones desalineadas".`, 'warning');
    }
  }

  onAumentoCancelado(): void {
    this.modo = 'viewer';
  }

  duplicar(): void {
    if (!this.tarifaSeleccionada) return;
    this.entidadDestino = null;
    this.modo = 'duplicar';
  }

  seleccionarEntidadDestino(e: any): void {
    const id: string = e.target.value;
    this.entidadDestino = this.opcionesEntidadDestino.find(o => o.id === id) ?? null;
  }

  async onDuplicarGuardado(formData: TarifaEspecialFormData): Promise<void> {
    if (!this.entidadDestino) return;
    this.guardando = true;
    const ok = await this.tarifaGuardadoService.guardarTarifaEspecial(formData, null);
    this.guardando = false;
    if (!ok) return;

    const destino = this.entidadDestino;
    this.entidadSeleccionada = destino;
    this.entidadDestino = null;
    this.lineaSeleccionada = null;
    this.tarifaSeleccionada = null;
    this.modo = 'listado';
    this.suscribirTarifasDe(destino.id);
  }

  onDuplicarCancelado(): void {
    this.entidadDestino = null;
    this.modo = 'viewer';
  }

  /** Baja definitiva sin reemplazo — mismo criterio que
   *  TarifasPersonalizadaComponent.darDeBaja(): irreversible, sin reactivar. */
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
    const ok = await this.tarifaGuardadoService.darDeBajaTarifaEspecial(this.tarifaSeleccionada);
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
   *  se llega acá desde el viewer). No confundir con la pestaña "Historial"
   *  (TarifasHistorialComponent): esa muestra TODOS los linajes de Especial
   *  (y Personalizada) de una entidad; esto muestra solo el linaje puntual
   *  de la tarifa que se estaba viendo — una entidad puede tener varias
   *  tarifas especiales vigentes a la vez (distinto alcance), cada una con
   *  su propio linaje independiente. */
  verHistorial(): void {
    const vigente = this.tarifaSeleccionada;
    if (!vigente) return;
    const propias = this.tarifarioService.getTarifasEspecialesActuales()
      .filter(t => t.idEntidadDueño === vigente.idEntidadDueño && t.entidadTipo === vigente.entidadTipo);
    const porId = new Map(propias.map(t => [t.idTarifa, t]));
    const cadena: ConIdType<TarifaEspecial>[] = [vigente];
    let actual: ConIdType<TarifaEspecial> = vigente;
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

  verVersionHistorial(t: ConIdType<TarifaEspecial>): void {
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
  readonly deltaEspecial = deltaTarifaEspecial;
  readonly textoAumento = textoAumentoTarifa;
}
