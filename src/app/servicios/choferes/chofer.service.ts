import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subject, merge } from 'rxjs';
import { map, takeUntil } from 'rxjs/operators';
import { Chofer, Vehiculo } from 'src/app/interfaces/chofer';
import { Legajo } from 'src/app/interfaces/legajo';
import { ConIdType } from 'src/app/interfaces/conId';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { PapeleraService } from 'src/app/servicios/papelera/papelera.service';
import { LegajoService } from 'src/app/servicios/legajos/legajo.service';
import { ChoferFactoryService, ChoferFormData } from 'src/app/servicios/choferes/chofer-factory.service';
import { SesionInvalidaService } from 'src/app/servicios/usuario-sesion/sesion-invalida.service';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { Resultado } from 'src/app/interfaces/resultado';
import { formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import { perfilesConAgregado } from 'src/app/shared/utils/perfil-facturacion.util';

@Injectable({ providedIn: 'root' })
export class ChoferService implements OnDestroy {

  private _choferes$ = new BehaviorSubject<ConIdType<Chofer>[]>([]);
  public choferes$ = this._choferes$.asObservable();

  private _vehiculos$ = new BehaviorSubject<ConIdType<Vehiculo>[]>([]);
  public vehiculos$ = this._vehiculos$.asObservable();

  private destroy$ = new Subject<void>();
  // Bloque 2c (eje de sesión): corta las suscripciones de init() al
  // re-iniciar. El destroy$ de un servicio root no se dispara nunca.
  private reinicio$ = new Subject<void>();

  constructor(
    private db: DbFirestoreService,
    private logRegistro: LogRegistroService,
    private papeleraService: PapeleraService,
    private legajoService: LegajoService,
    private choferFactoryService: ChoferFactoryService,
    private sesionInvalida: SesionInvalidaService,
  ) {}

  /** Compara dos vehículos ya normalizados a forma Firestore campo por campo (sin
   *  recursión en objetos anidados) — evita la sensibilidad al orden de claves de
   *  comparar los objetos completos con JSON.stringify. Mismo criterio que
   *  LogRegistroService.diffCampos. */
  private vehiculosIguales(a: any, b: any): boolean {
    const campos = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const campo of campos) {
      if (JSON.stringify(a[campo]) !== JSON.stringify(b[campo])) return false;
    }
    return true;
  }

  /** Reconcilia vehículos existentes en Firestore vs. la lista nueva del formulario,
   *  por `dominio` — única clave de negocio estable que tiene Vehiculo hoy (no hay
   *  persistencia por id estable: cada guardado reconstruye la lista completa). Los
   *  idénticos (mismo dominio, mismos datos) se excluyen sin escritura ni log. El
   *  resto (agregados, sacados, o mismo dominio con datos distintos) se resuelve como
   *  baja del doc viejo + alta de uno nuevo — mismo comportamiento que ya tenía el
   *  módulo antes de esta consolidación, ahora aplicado selectivamente. Pública:
   *  reusada por ProveedorService (dueño de `vehiculoToFirestore`, ver ese método). */
  reconciliarVehiculos(
    existentes: { id: string; data: Vehiculo }[],
    nuevos: ConIdType<Vehiculo>[],
  ): { aEliminar: { id: string }[]; aCrear: ConIdType<Vehiculo>[] } {
    const aEliminar: { id: string }[] = [];
    const aCrear: ConIdType<Vehiculo>[] = [];

    for (const ex of existentes) {
      const match = nuevos.find(n => n.dominio === ex.data.dominio);
      const identico = !!match && this.vehiculosIguales(this.vehiculoToFirestore(match), ex.data);
      if (!identico) aEliminar.push({ id: ex.id });
    }
    for (const nuevo of nuevos) {
      const match = existentes.find(ex => ex.data.dominio === nuevo.dominio);
      const identico = !!match && this.vehiculosIguales(this.vehiculoToFirestore(nuevo), match.data);
      if (!identico) aCrear.push(nuevo);
    }
    return { aEliminar, aCrear };
  }

  init(): void {
    // Bloque 2c (eje de sesión): cerrar lo anterior, vaciar y volver a
    // suscribir. Sin esto, un usuario que entra en la misma pestaña ve los
    // datos del anterior (un listener que muere con error no emite, y el
    // último valor queda), y cada recreación de HomeComponent sumaba
    // listeners sin cerrar los viejos.
    this.reinicio$.next();
    this._choferes$.next([]);
    this._vehiculos$.next([]);
    this.db.getAllStateChanges<Chofer>('choferes')
      .pipe(this.sesionInvalida.vigilar(), takeUntil(merge(this.destroy$, this.reinicio$)))
      .subscribe(changes => {
        let current = this._choferes$.getValue();
        changes.forEach(change => {
          const { type, ...dato } = change;
          const chofer = { ...dato, idChofer: dato.id } as ConIdType<Chofer>;
          if (type === 'added' && !current.some(c => c.idChofer === chofer.idChofer)) {
            current = [...current, chofer];
          } else if (type === 'modified') {
            current = current.map(c => c.idChofer === chofer.idChofer ? chofer : c);
          } else if (type === 'removed') {
            current = current.filter(c => c.idChofer !== chofer.idChofer);
          }
        });
        this._choferes$.next(current);
      });

    this.db.getAllStateChanges<Vehiculo>('vehiculos')
      .pipe(this.sesionInvalida.vigilar(), takeUntil(merge(this.destroy$, this.reinicio$)))
      .subscribe(changes => {
        let current = this._vehiculos$.getValue();
        changes.forEach(change => {
          const { type, ...dato } = change;
          const vehiculo = { ...dato, idVehiculo: dato.id } as ConIdType<Vehiculo>;
          if (type === 'added' && !current.some(v => v.idVehiculo === vehiculo.idVehiculo)) {
            current = [...current, vehiculo];
          } else if (type === 'modified') {
            current = current.map(v => v.idVehiculo === vehiculo.idVehiculo ? vehiculo : v);
          } else if (type === 'removed') {
            current = current.filter(v => v.idVehiculo !== vehiculo.idVehiculo);
          }
        });
        this._vehiculos$.next(current);
      });
  }

  getActivos(): Observable<ConIdType<Chofer>[]> {
    return this.choferes$.pipe(
      map(choferes => choferes.filter(c => c.activo))
    );
  }

  getVehiculosPorChofer(idChofer: string): Observable<ConIdType<Vehiculo>[]> {
    return this.vehiculos$.pipe(
      map(vs => vs.filter(v =>
        v.asignadoA.tipo === 'chofer' && v.asignadoA.idChofer === idChofer
      ))
    );
  }

  getVehiculosPorProveedor(idProveedor: string): Observable<ConIdType<Vehiculo>[]> {
    return this.vehiculos$.pipe(
      map(vs => vs.filter(v =>
        v.asignadoA.tipo === 'proveedor' && v.asignadoA.idProveedor === idProveedor
      ))
    );
  }

  vehiculoToFirestore(vehiculo: ConIdType<Vehiculo>): Omit<Vehiculo, 'idVehiculo'> {
    // Excluimos id y type (metadata de ConIdType) e idVehiculo
    // (se almacena solo como ID del documento, no como campo)
    const { idVehiculo, id, type, ...resto } = vehiculo as any;
    return resto;
  }

  /** Reusada por ProveedorService (delegación, mismo patrón que vehiculoToFirestore /
   *  getVehiculosPorProveedor) para armar el objeto de papelera del legajo en la
   *  cascada de baja de Proveedor. */
  legajoToFirestore(legajo: ConIdType<Legajo>): Omit<Legajo, 'idLegajo'> {
    const { idLegajo, id, type, ...resto } = legajo as any;
    return resto;
  }

  toFirestore(chofer: ConIdType<Chofer>): Omit<Chofer, 'idChofer'> {
    // Excluimos id y type (metadata de ConIdType) e idChofer 
    // (se almacena solo como ID del documento, no como campo)
    const { idChofer, id, type, ...resto } = chofer as any;
    return resto;
  }

  async guardarChoferConVehiculos(
    chofer: ConIdType<Chofer>,
    vehiculos: ConIdType<Vehiculo>[],
    modo: 'alta' | 'edicion',
  ): Promise<void> {
    const apellido = chofer.datosPersonales.apellido;
    const nombre = chofer.datosPersonales.nombre;
    const choferParaGuardar = this.toFirestore(chofer);

    if (modo === 'alta') {
      // Batch único: chofer + vehículos + legajo, con un log por cada escritura real
      // (granularidad de auditoría preservada, ver "Frente Log" en CLAUDE.md).
      const escrituras: EscrituraBatch[] = [];

      const idChofer = this.db.generarId('choferes');
      escrituras.push({ coleccion: 'choferes', id: idChofer, data: choferParaGuardar, modo: 'crear' });
      await this.logRegistro.agregarAlBatch(
        escrituras, 'ALTA', 'choferes', idChofer, `Alta de Chofer ${apellido} ${nombre}`,
      );

      for (const vehiculo of vehiculos) {
        const idVehiculo = this.db.generarId('vehiculos');
        const vehiculoParaGuardar = {
          ...this.vehiculoToFirestore(vehiculo),
          asignadoA: { tipo: 'chofer', idChofer },
        };
        escrituras.push({ coleccion: 'vehiculos', id: idVehiculo, data: vehiculoParaGuardar, modo: 'crear' });
        await this.logRegistro.agregarAlBatch(
          escrituras, 'ALTA', 'vehiculos', idVehiculo,
          `Alta de Vehículo ${vehiculo.dominio} - Chofer ${apellido} ${nombre}`,
        );
      }

      const escrituraLegajo = this.legajoService.prepararLegajoVacio(idChofer);
      escrituras.push(escrituraLegajo);
      await this.logRegistro.agregarAlBatch(
        escrituras, 'ALTA', 'legajos', escrituraLegajo.id, `Alta de Legajo (chofer ${idChofer})`,
      );

      try {
        await this.db.commitBatch(escrituras);
      } catch (e: any) {
        await this.logRegistro.registrarError(
          'ALTA', 'choferes', idChofer,
          `Error en alta de Chofer ${apellido} ${nombre} (chofer + vehículos + legajo): ${e?.message ?? e}`,
        );
        throw e;
      }

    } else {
      // Batch único: chofer + reconciliación de vehículos, con un log por cada
      // escritura real. Los vehículos idénticos (mismo dominio, mismos datos) se
      // excluyen del batch — sin escritura, sin log.
      const escrituras: EscrituraBatch[] = [
        { coleccion: 'choferes', id: chofer.idChofer, data: choferParaGuardar, modo: 'reemplazar' },
      ];
      await this.logRegistro.agregarAlBatch(
        escrituras, 'EDITAR', 'choferes', chofer.idChofer, `Chofer Editado ${apellido} ${nombre}`,
      );

      const vehiculosEnFirestore = await this.db.getByField<Vehiculo>(
        'vehiculos',
        'asignadoA.idChofer',
        chofer.idChofer,
      );
      const { aEliminar, aCrear } = this.reconciliarVehiculos(vehiculosEnFirestore, vehiculos);

      for (const v of aEliminar) {
        escrituras.push({ coleccion: 'vehiculos', id: v.id, data: null, modo: 'eliminar' });
        await this.logRegistro.agregarAlBatch(
          escrituras, 'BAJA', 'vehiculos', v.id, `Vehículo eliminado - Chofer ${apellido} ${nombre}`,
        );
      }
      for (const vehiculo of aCrear) {
        const idVehiculo = this.db.generarId('vehiculos');
        const vehiculoParaGuardar = this.vehiculoToFirestore(vehiculo);
        escrituras.push({ coleccion: 'vehiculos', id: idVehiculo, data: vehiculoParaGuardar, modo: 'crear' });
        await this.logRegistro.agregarAlBatch(
          escrituras, 'ALTA', 'vehiculos', idVehiculo,
          `Alta de Vehículo ${vehiculo.dominio} - Chofer ${apellido} ${nombre}`,
        );
      }

      try {
        await this.db.commitBatch(escrituras);
      } catch (e: any) {
        await this.logRegistro.registrarError(
          'EDITAR', 'choferes', chofer.idChofer,
          `Error al editar Chofer ${apellido} ${nombre} (chofer + vehículos): ${e?.message ?? e}`,
        );
        throw e;
      }
    }
  }

  async altaChofer(data: ChoferFormData, vehiculos: ConIdType<Vehiculo>[]): Promise<void> {
    const chofer = this.choferFactoryService.crearChofer(data) as ConIdType<Chofer>;
    await this.guardarChoferConVehiculos(chofer, vehiculos, 'alta');
  }

  async editarChofer(
    original: ConIdType<Chofer>,
    data: ChoferFormData,
    vehiculos: ConIdType<Vehiculo>[],
  ): Promise<void> {
    const choferEditado = {
      ...this.choferFactoryService.editarChofer(original, data),
      id: original.id,
      type: original.type,
    } as ConIdType<Chofer>;
    await this.guardarChoferConVehiculos(choferEditado, vehiculos, 'edicion');
  }

  async eliminarChoferConVehiculos(
    chofer: ConIdType<Chofer>,
    motivo: string,
  ): Promise<void> {
    const apellido = chofer.datosPersonales.apellido;
    const nombre = chofer.datosPersonales.nombre;

    // 1. Obtener vehículos del chofer desde memoria
    const vehiculos = this._vehiculos$.getValue().filter(v =>
      v.asignadoA.tipo === 'chofer' && v.asignadoA.idChofer === chofer.idChofer
    );

    // 2. Leer y preparar (sin escribir) la baja del legajo
    const bajaLegajo = await this.legajoService.prepararBajaLegajoDeChofer(chofer.idChofer);

    // 3. Batch único: baja de chofer + vehículos + legajo + evento de papelera
    // (referencia, ver PapeleraService), con un log por cada escritura real
    // (granularidad de auditoría preservada, ver "Frente Papelera" en CLAUDE.md).
    const escrituras: EscrituraBatch[] = [
      { coleccion: 'choferes', id: chofer.idChofer, data: null, modo: 'eliminar' },
    ];
    for (const vehiculo of vehiculos) {
      escrituras.push({ coleccion: 'vehiculos', id: vehiculo.idVehiculo, data: null, modo: 'eliminar' });
    }
    if (bajaLegajo) {
      escrituras.push(bajaLegajo.escritura);
    }

    this.papeleraService.prepararBajaEnBatch(escrituras, motivo, [
      { coleccion: 'choferes', id: chofer.idChofer, data: this.toFirestore(chofer), principal: true },
      ...vehiculos.map(v => ({
        coleccion: 'vehiculos', id: v.idVehiculo, data: this.vehiculoToFirestore(v), principal: false,
      })),
      ...(bajaLegajo ? [{
        coleccion: 'legajos', id: bajaLegajo.legajo.id, data: this.legajoToFirestore(bajaLegajo.legajo), principal: false,
      }] : []),
    ]);

    await this.logRegistro.agregarAlBatch(
      escrituras, 'BAJA', 'choferes', chofer.idChofer, `Baja de Chofer ${apellido} ${nombre}`,
    );
    for (const vehiculo of vehiculos) {
      await this.logRegistro.agregarAlBatch(
        escrituras, 'BAJA', 'vehiculos', vehiculo.idVehiculo,
        `Vehículo eliminado por baja de Chofer ${apellido} ${nombre}`,
      );
    }
    if (bajaLegajo) {
      await this.logRegistro.agregarAlBatch(
        escrituras, 'BAJA', 'legajos', bajaLegajo.legajo.id,
        `Legajo eliminado por baja de Chofer ${apellido} ${nombre}`,
      );
    }

    try {
      await this.db.commitBatch(escrituras);
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'BAJA', 'choferes', chofer.idChofer,
        `Error en baja de Chofer ${apellido} ${nombre} (chofer + vehículos + legajo): ${e?.message ?? e}`,
      );
      throw e;
    }
  }

  async restaurarChofer(idEvento: string): Promise<void> {
    const escrituras: EscrituraBatch[] = [];
    const { evento, objetos } = await this.papeleraService.prepararRestauracionEnBatch(escrituras, idEvento);
    if (evento.coleccionPrincipal !== 'choferes') {
      throw new Error(
        `El evento de papelera ${idEvento} no corresponde a Chofer (coleccionPrincipal: ${evento.coleccionPrincipal}).`,
      );
    }

    for (const objeto of objetos) {
      escrituras.push({ coleccion: objeto.coleccion, id: objeto.idOriginal, data: objeto.data, modo: 'crear' });
    }

    const principal = objetos.find(o => o.principal)!;
    await this.logRegistro.agregarAlBatch(
      escrituras, 'RESTAURAR', 'choferes', principal.idOriginal,
      `Chofer ${principal.idOriginal} restaurado desde papelera`,
    );
    for (const objeto of objetos.filter(o => !o.principal && o.coleccion === 'vehiculos')) {
      await this.logRegistro.agregarAlBatch(
        escrituras, 'RESTAURAR', 'vehiculos', objeto.idOriginal,
        `Vehículo ${objeto.idOriginal} restaurado por restauración de Chofer ${principal.idOriginal}`,
      );
    }
    for (const objeto of objetos.filter(o => !o.principal && o.coleccion === 'legajos')) {
      await this.logRegistro.agregarAlBatch(
        escrituras, 'RESTAURAR', 'legajos', objeto.idOriginal,
        `Legajo ${objeto.idOriginal} restaurado por restauración de Chofer ${principal.idOriginal}`,
      );
    }

    try {
      await this.db.commitBatch(escrituras);
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'RESTAURAR', 'choferes', principal.idOriginal,
        `Error al restaurar Chofer ${principal.idOriginal} (chofer + vehículos + legajo): ${e?.message ?? e}`,
      );
      throw e;
    }
  }

  verificarCuitDuplicado(cuit: number): ConIdType<Chofer> | null {
    const choferes = this._choferes$.getValue();
    return choferes.find(c => c.datosPersonales.cuit === cuit) ?? null;
  }

  /** Devuelve el array actual de choferes sin suscribirse. */
  getChoferesActuales(): ConIdType<Chofer>[] {
    return this._choferes$.getValue();
  }

  /** Devuelve el chofer con ese id desde memoria, o undefined si no está (p. ej. en papelera). */
  getChoferPorId(id: string): ConIdType<Chofer> | undefined {
    return this.getChoferesActuales().find(c => c.id === id);
  }

  /** Devuelve el array actual de vehículos sin suscribirse. */
  getVehiculosActuales(): ConIdType<Vehiculo>[] {
    return this._vehiculos$.getValue();
  }

  /** Devuelve el vehículo con ese id desde memoria, o undefined si no está. */
  getVehiculoPorId(id: string): ConIdType<Vehiculo> | undefined {
    return this._vehiculos$.getValue().find(v => v.id === id);
  }

  /** Resuelve la contratación del chofer por id. undefined si el chofer no está en memoria. */
  getTipoContratacion(idChofer: string): 'directo' | 'proveedor' | undefined {
    return this.getChoferPorId(idChofer)?.contratacion.tipo;
  }

  /** Devuelve los choferes de un proveedor desde memoria (síncrono).
   *  Para poblar el selector de chofer pendiente en operaciones-editor. */
  getChoferesPorProveedor(idProveedor: string): ConIdType<Chofer>[] {
    return this.getChoferesActuales().filter(c =>
      c.contratacion.tipo === 'proveedor' &&
      c.contratacion.idProveedor === idProveedor
    );
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Agrega un perfil de facturación desde la vinculación de una factura
   *  (frente tipos de factura, B5b; TF-13, TF-14). Gesto propio, aparte y
   *  previo a la vinculación: no entra en la transacción de Facturación. Relee
   *  la entidad en una transacción para no pisar un perfil agregado en el medio,
   *  y escribe sólo `perfilesFacturacion` (escritura parcial) con su EDITAR. */
  async agregarPerfilFacturacion(id: string, perfil: PerfilFacturacion): Promise<Resultado<void>> {
    try {
      await this.db.commitEnTransaccion<void>(async (tx) => {
        const actual = await this.db.leerEnTransaccion<Chofer>(tx, 'choferes', id);
        if (!actual) throw new Error('No existe el registro: puede haber sido dado de baja.');
        const perfilesFacturacion = perfilesConAgregado(actual.perfilesFacturacion, perfil);
        const escrituras: EscrituraBatch[] = [
          { coleccion: 'choferes', id, data: { perfilesFacturacion }, modo: 'actualizar' },
        ];
        await this.logRegistro.agregarAlBatch(
          escrituras, 'EDITAR', 'choferes', id,
          `Perfil de facturación agregado a Chofer ${actual.datosPersonales?.apellido ?? ''} ${actual.datosPersonales?.nombre ?? ''} desde Facturación: ` +
          `${perfil.razonSocial.trim()} (CUIT ${formatearCuit(perfil.cuit)})`,
          actual,
        );
        return { escrituras, resultado: undefined };
      });
      return { exito: true, mensaje: `Perfil ${perfil.razonSocial.trim()} agregado.` };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'EDITAR', 'choferes', id, `Error al agregar perfil de facturación: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `No se pudo agregar el perfil de facturación: ${e?.message ?? e}` };
    }
  }
}
