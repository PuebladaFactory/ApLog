import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject, merge } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { CategoriaComprobante } from 'src/app/interfaces/categoria-comprobante';
import { ConIdType } from 'src/app/interfaces/conId';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { SesionInvalidaService } from 'src/app/servicios/usuario-sesion/sesion-invalida.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';

/** Catálogo de categorías de comprobante (`categoriasComprobante`, módulo de
 *  reglas 'finanzas'). Molde: CategoriaDocumentacionService.
 *
 *  Diferencia con el molde en `init()`: a CategoriaDocumentacionService lo
 *  arranca HomeComponent para todos los roles; a éste NO, porque 'user' no lee
 *  'finanzas' (invariante-rutas.spec.ts, MODULOS_ARRANQUE). Lo arrancan las
 *  pantallas de Finanzas que usan el catálogo (proveedores externos, en B3),
 *  así que sigue el patrón de los servicios que llaman varios componentes
 *  (NoDisponibilidadService, VendedorService): idempotente dentro de una
 *  sesión, y si cambió el usuario o el listener murió, corta, vacía y vuelve
 *  a suscribir.
 *
 *  ABM: GestionCategoriasComprobanteComponent (B3), abierto desde la
 *  pantalla de proveedores externos. Spec:
 *  docs/disenos/comprobantes-y-pagos-a-proveedores-externos.md. */
@Injectable({ providedIn: 'root' })
export class CategoriaComprobanteService implements OnDestroy {

  static readonly COLECCION = 'categoriasComprobante';

  private _categorias$ = new BehaviorSubject<ConIdType<CategoriaComprobante>[]>([]);
  public categorias$ = this._categorias$.asObservable();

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
  ) {}

  // ---- Escritura simple con log en el mismo batch ----

  private async escribirConLog(
    accion: 'ALTA' | 'EDITAR' | 'BAJA' | 'RESTAURAR',
    id: string,
    modo: 'crear' | 'actualizar',
    data: any,
    msj: string,
    anterior?: CategoriaComprobante,
  ): Promise<void> {
    const coleccion = CategoriaComprobanteService.COLECCION;
    const escrituras: EscrituraBatch[] = [{ coleccion, id, data, modo }];
    // `anterior`: el estado en memoria, para que el diff del EDITAR no relea el documento.
    await this.logRegistro.agregarAlBatch(escrituras, accion, coleccion, id, msj, anterior);
    try {
      await this.db.commitBatch(escrituras);
    } catch (e: any) {
      await this.logRegistro.registrarError(accion, coleccion, id, `Error: ${e?.message ?? e}`);
      throw e;
    }
  }

  init(): void {
    // Bloque 2c (eje de sesión): idempotente DENTRO de una sesión, porque lo
    // van a llamar varias pantallas. Si cambió el usuario (o el listener
    // murió), cerrar lo anterior, vaciar y volver a suscribir: si no, el
    // usuario nuevo ve el catálogo que cargó el anterior.
    const uid = this.usuarioSesion.getUsuarioActual()?.uid ?? null;
    if (this.iniciado && uid === this.uidIniciado) return;
    this.reinicio$.next();
    this._categorias$.next([]);
    this.iniciado = true;
    this.uidIniciado = uid;
    this.db.getAllStateChanges<CategoriaComprobante>(CategoriaComprobanteService.COLECCION)
      .pipe(this.sesionInvalida.vigilar(), takeUntil(merge(this.destroy$, this.reinicio$)))
      .subscribe({
        next: changes => {
          let current = this._categorias$.getValue();
          changes.forEach(change => {
            const { type, ...dato } = change;
            const categoria = { ...dato, idCategoria: dato.id } as ConIdType<CategoriaComprobante>;
            if (type === 'added' && !current.some(c => c.idCategoria === categoria.idCategoria)) {
              current = [...current, categoria];
            } else if (type === 'modified') {
              current = current.map(c => c.idCategoria === categoria.idCategoria ? categoria : c);
            } else if (type === 'removed') {
              current = current.filter(c => c.idCategoria !== categoria.idCategoria);
            }
          });
          this._categorias$.next(current);
        },
        error: err => {
          this.iniciado = false;
          console.error('CategoriaComprobanteService: error en el listener de categoriasComprobante', err);
        },
      });
  }

  /** Todas, activas e inactivas (el ABM las muestra todas). */
  getCategoriasActuales(): ConIdType<CategoriaComprobante>[] {
    return this._categorias$.getValue();
  }

  /** Las activas, ordenadas por `orden`: lo que ofrecen los combos. */
  getCategoriasActivas(): ConIdType<CategoriaComprobante>[] {
    return this.getCategoriasActuales()
      .filter(c => c.activa)
      .sort((a, b) => a.orden - b.orden);
  }

  getCategoriaPorId(id: string): ConIdType<CategoriaComprobante> | undefined {
    return this.getCategoriasActuales().find(c => c.idCategoria === id);
  }

  private exigir(idCategoria: string): ConIdType<CategoriaComprobante> {
    const categoria = this.getCategoriaPorId(idCategoria);
    if (!categoria) {
      throw new Error(`No se encontró la categoría de comprobante ${idCategoria}`);
    }
    return categoria;
  }

  /** Alta al final del orden. Devuelve el id nuevo. */
  async crearCategoria(nombre: string): Promise<string> {
    const ordenMax = this.getCategoriasActuales().reduce((max, c) => Math.max(max, c.orden), -1);
    const paraGuardar: Omit<CategoriaComprobante, 'idCategoria'> = {
      nombre,
      activa: true,
      orden: ordenMax + 1,
    };
    const id = this.db.generarId(CategoriaComprobanteService.COLECCION);
    await this.escribirConLog('ALTA', id, 'crear', paraGuardar, `Alta de categoría de comprobante ${nombre}`);
    return id;
  }

  async editarNombreCategoria(idCategoria: string, nuevoNombre: string): Promise<void> {
    const categoria = this.exigir(idCategoria);
    await this.escribirConLog(
      'EDITAR', categoria.idCategoria, 'actualizar', { nombre: nuevoNombre },
      `Categoría de comprobante renombrada a "${nuevoNombre}"`, categoria,
    );
  }

  async actualizarOrden(idCategoria: string, nuevoOrden: number): Promise<void> {
    const categoria = this.exigir(idCategoria);
    await this.escribirConLog(
      'EDITAR', categoria.idCategoria, 'actualizar', { orden: nuevoOrden },
      `Orden de categoría de comprobante actualizado: ${categoria.nombre}`, categoria,
    );
  }

  /** Baja lógica: deja de ofrecerse en los combos; lo que ya la usa conserva
   *  su snapshot. */
  async desactivarCategoria(idCategoria: string): Promise<void> {
    const categoria = this.exigir(idCategoria);
    if (!categoria.activa) throw new Error(`La categoría de comprobante ${categoria.nombre} ya está desactivada.`);
    await this.escribirConLog(
      'BAJA', categoria.idCategoria, 'actualizar', { activa: false },
      `Categoría de comprobante desactivada: ${categoria.nombre}`,
    );
  }

  async reactivarCategoria(idCategoria: string): Promise<void> {
    const categoria = this.exigir(idCategoria);
    if (categoria.activa) throw new Error(`La categoría de comprobante ${categoria.nombre} ya está activa.`);
    await this.escribirConLog(
      'RESTAURAR', categoria.idCategoria, 'actualizar', { activa: true },
      `Categoría de comprobante reactivada: ${categoria.nombre}`,
    );
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
