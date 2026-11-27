import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject, merge } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { ConIdType } from 'src/app/interfaces/conId';
import { ProveedorExterno } from 'src/app/interfaces/proveedor-externo';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import {
  ProveedorExternoFactoryService, ProveedorExternoFormData,
} from 'src/app/servicios/proveedores-externos/proveedor-externo-factory.service';
import { SesionInvalidaService } from 'src/app/servicios/usuario-sesion/sesion-invalida.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';

/** Proveedores externos (`proveedoresExternos`, módulo de reglas 'finanzas').
 *  Frente comprobantes y pagos a proveedores externos, B3.
 *
 *  - Lectura: listener en memoria. `init()` NO lo arranca HomeComponent
 *    ('user' no lee 'finanzas'); lo arranca la pantalla de Finanzas, con el
 *    patrón de NoDisponibilidadService: idempotente dentro de una sesión, y si
 *    cambió el usuario o el listener murió, corta, vacía y vuelve a suscribir.
 *  - Escritura: un gesto por intención, cada uno con su log en el mismo batch.
 *    Alta y edición resuelven la categoría contra CategoriaComprobanteService
 *    (patrón puente) y delegan en el factory, que congela su nombre.
 *  - Baja lógica con `activo` (molde: VendedorService): desactivar = BAJA,
 *    reactivar = RESTAURAR. Sin papelera: no hay cascada, y los comprobantes
 *    (B4) guardan la identidad congelada. */
@Injectable({ providedIn: 'root' })
export class ProveedorExternoService implements OnDestroy {

  static readonly COLECCION = 'proveedoresExternos';

  private _proveedores$ = new BehaviorSubject<ConIdType<ProveedorExterno>[]>([]);
  public proveedores$ = this._proveedores$.asObservable();

  private destroy$ = new Subject<void>();
  // Bloque 2c (eje de sesión): corta la suscripción anterior al re-iniciar.
  // El destroy$ de un servicio root no se dispara nunca.
  private reinicio$ = new Subject<void>();
  private iniciado = false;
  /** uid de la sesión con la que se abrió el listener (bloque 2c). */
  private uidIniciado: string | null = null;

  constructor(
    private db: DbFirestoreService,
    private logRegistro: LogRegistroService,
    private sesionInvalida: SesionInvalidaService,
    private usuarioSesion: UsuarioSesionService,
    private factory: ProveedorExternoFactoryService,
    private categorias: CategoriaComprobanteService,
  ) {}

  init(): void {
    // Bloque 2c (eje de sesión): idempotente DENTRO de una sesión. Si cambió
    // el usuario (o el listener murió), cerrar lo anterior, vaciar y volver a
    // suscribir: si no, el usuario nuevo ve lo que cargó el anterior.
    const uid = this.usuarioSesion.getUsuarioActual()?.uid ?? null;
    if (this.iniciado && uid === this.uidIniciado) return;
    this.reinicio$.next();
    this._proveedores$.next([]);
    this.iniciado = true;
    this.uidIniciado = uid;
    this.db.getAllStateChanges<ProveedorExterno>(ProveedorExternoService.COLECCION)
      .pipe(this.sesionInvalida.vigilar(), takeUntil(merge(this.destroy$, this.reinicio$)))
      .subscribe({
        next: changes => {
          let current = this._proveedores$.getValue();
          changes.forEach(change => {
            const { type, ...dato } = change;
            const proveedor = { ...dato, idProveedorExterno: dato.id } as ConIdType<ProveedorExterno>;
            if (type === 'added' && !current.some(p => p.idProveedorExterno === proveedor.idProveedorExterno)) {
              current = [...current, proveedor];
            } else if (type === 'modified') {
              current = current.map(p => p.idProveedorExterno === proveedor.idProveedorExterno ? proveedor : p);
            } else if (type === 'removed') {
              current = current.filter(p => p.idProveedorExterno !== proveedor.idProveedorExterno);
            }
          });
          this._proveedores$.next(current);
        },
        error: err => {
          this.iniciado = false;
          console.error('ProveedorExternoService: error en el listener de proveedoresExternos', err);
        },
      });
  }

  /** Todos, activos e inactivos, sin suscribirse. */
  getProveedoresExternosActuales(): ConIdType<ProveedorExterno>[] {
    return this._proveedores$.getValue();
  }

  getProveedorExternoPorId(id: string): ConIdType<ProveedorExterno> | undefined {
    return this.getProveedoresExternosActuales().find(p => p.idProveedorExterno === id);
  }

  /** Otro proveedor externo (activo o no) con ese CUIT, o null. Sin CUIT no
   *  hay duplicado: dos proveedores sin CUIT no chocan. */
  verificarCuitDuplicado(cuit: number | null, excluirId: string | null = null): ConIdType<ProveedorExterno> | null {
    if (cuit === null) return null;
    return this.getProveedoresExternosActuales()
      .find(p => p.cuit === cuit && p.idProveedorExterno !== excluirId) ?? null;
  }

  /** Alta. Devuelve el id nuevo. Rechaza un CUIT que ya tiene otro proveedor
   *  externo (sólo si se cargó CUIT). */
  async altaProveedorExterno(data: ProveedorExternoFormData): Promise<string> {
    const proveedor = this.factory.crearProveedorExterno(data, this.categorias.getCategoriaPorId(data.idCategoria));
    this.exigirCuitLibre(proveedor.cuit, null);
    const { idProveedorExterno, ...paraGuardar } = proveedor;
    const id = this.db.generarId(ProveedorExternoService.COLECCION);
    await this.escribirConLog('ALTA', id, 'crear', paraGuardar, `Alta de Proveedor externo ${proveedor.nombreComercial}`);
    return id;
  }

  /** Edición: escritura PARCIAL de los campos del form. No toca `activo`, así
   *  que no pisa una baja o una reactivación hecha mientras el modal estaba
   *  abierto. El diff del log se arma contra el estado en memoria. */
  async editarProveedorExterno(idProveedorExterno: string, data: ProveedorExternoFormData): Promise<void> {
    const vivo = this.exigir(idProveedorExterno);
    const editado = this.factory.editarProveedorExterno(vivo, data, this.categorias.getCategoriaPorId(data.idCategoria));
    this.exigirCuitLibre(editado.cuit, idProveedorExterno);
    const { idProveedorExterno: _id, activo, ...campos } = editado;
    await this.escribirConLog(
      'EDITAR', idProveedorExterno, 'actualizar', campos,
      `Edición de Proveedor externo ${editado.nombreComercial}`, this.sinMetadatos(vivo),
    );
  }

  /** Baja lógica: deja de ofrecerse; lo que ya lo referencia conserva su
   *  snapshot. Motivo obligatorio (va al log). */
  async desactivar(idProveedorExterno: string, motivo: string): Promise<void> {
    const proveedor = this.exigir(idProveedorExterno);
    const motivoLimpio = (motivo ?? '').trim();
    if (!motivoLimpio) throw new Error('Falta el motivo de la desactivación.');
    if (!proveedor.activo) throw new Error(`El proveedor externo ${proveedor.nombreComercial} ya está inactivo.`);
    await this.escribirConLog(
      'BAJA', idProveedorExterno, 'actualizar', { activo: false },
      `Desactivación de Proveedor externo ${proveedor.nombreComercial}. Motivo: ${motivoLimpio}`,
    );
  }

  async reactivar(idProveedorExterno: string): Promise<void> {
    const proveedor = this.exigir(idProveedorExterno);
    if (proveedor.activo) throw new Error(`El proveedor externo ${proveedor.nombreComercial} ya está activo.`);
    await this.escribirConLog(
      'RESTAURAR', idProveedorExterno, 'actualizar', { activo: true },
      `Reactivación de Proveedor externo ${proveedor.nombreComercial}`,
    );
  }

  // ---- Privados ----

  private exigir(id: string): ConIdType<ProveedorExterno> {
    const proveedor = this.getProveedorExternoPorId(id);
    if (!proveedor) throw new Error(`No se encontró el proveedor externo ${id}`);
    return proveedor;
  }

  private exigirCuitLibre(cuit: number | null, excluirId: string | null): void {
    const otro = this.verificarCuitDuplicado(cuit, excluirId);
    if (otro) {
      throw new Error(`El CUIT ya está cargado en el proveedor externo ${otro.nombreComercial}` +
        `${otro.activo ? '' : ' (inactivo: se puede reactivar)'}.`);
    }
  }

  /** Sin idProveedorExterno, id ni type (metadata de ConIdType). */
  private sinMetadatos(p: ConIdType<ProveedorExterno>): Omit<ProveedorExterno, 'idProveedorExterno'> {
    const { idProveedorExterno, id, type, ...resto } = p;
    return resto;
  }

  private async escribirConLog(
    accion: 'ALTA' | 'EDITAR' | 'BAJA' | 'RESTAURAR',
    id: string,
    modo: 'crear' | 'actualizar',
    data: any,
    msj: string,
    anterior?: Omit<ProveedorExterno, 'idProveedorExterno'>,
  ): Promise<void> {
    const coleccion = ProveedorExternoService.COLECCION;
    const escrituras: EscrituraBatch[] = [{ coleccion, id, data, modo }];
    await this.logRegistro.agregarAlBatch(escrituras, accion, coleccion, id, msj, anterior);
    try {
      await this.db.commitBatch(escrituras);
    } catch (e: any) {
      await this.logRegistro.registrarError(accion, coleccion, id, `Error: ${e?.message ?? e}`);
      throw e;
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
