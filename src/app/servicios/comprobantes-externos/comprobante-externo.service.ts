import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject, merge } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { Anulacion } from 'src/app/interfaces/anulacion';
import {
  ComprobanteExterno, ETIQUETA_TIPO_COMPROBANTE_EXTERNO,
} from 'src/app/interfaces/comprobante-externo';
import { ConId } from 'src/app/interfaces/conId';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import {
  ComprobanteExternoFactoryService, ComprobanteExternoFormData, ResueltosComprobante,
} from 'src/app/servicios/comprobantes-externos/comprobante-externo-factory.service';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import { SesionInvalidaService } from 'src/app/servicios/usuario-sesion/sesion-invalida.service';
import { UsuarioSesionService } from 'src/app/servicios/usuario-sesion/usuario-sesion.service';
import { buscarDuplicado, rechazoAnulacion, valoresIguales } from 'src/app/shared/utils/comprobante-externo.util';
import { numeroLegible } from 'src/app/shared/utils/comprobante-externo-form.util';

/** Comprobantes de proveedores externos (`comprobantesExternos`, módulo de
 *  reglas 'finanzas'). Frente comprobantes y pagos a proveedores externos, B4a.
 *
 *  - Lectura: listener por RANGO de períodos ('YYYY-MM'), no la colección
 *    entera: el histórico crece con el volumen; lo abierto, no (§9.1). Rango
 *    sobre un solo campo → índice simple automático, sin índice compuesto.
 *    NO lo arranca HomeComponent ('user' no lee 'finanzas'): lo arranca la
 *    pantalla de B4b. Como OperacionService.cargarOperaciones: cada carga
 *    reemplaza el estado y corta la anterior (`cancelarRango$`), y si cambió
 *    el usuario vacía antes de volver a consultar (bloque 2c del eje de sesión).
 *  - Escritura: un gesto por intención (crear, editar, anular), cada uno
 *    atómico con su log adentro. Editar y anular son transaccionales: deciden
 *    sobre el documento RELEÍDO (los acumulados que mueve B5), no sobre la
 *    copia de la pantalla.
 *  - Patrón puente: resuelve proveedor externo, categoría y vehículo contra
 *    sus servicios y le pasa las entidades al factory.
 *  - Unicidad (entidad + tipo + letra + punto de venta + número): consulta puntual de los
 *    comprobantes de la entidad, no el estado en memoria, que sólo tiene el
 *    rango cargado. Fuera de la transacción (el SDK web no consulta adentro de
 *    una): dos altas simultáneas del mismo número en dos pestañas no se frenan
 *    entre sí.
 *  - Sin papelera: se anula entero y conserva su número (como movimientosFin). */
@Injectable({ providedIn: 'root' })
export class ComprobanteExternoService implements OnDestroy {

  static readonly COLECCION = 'comprobantesExternos';

  private _comprobantes$ = new BehaviorSubject<ConId<ComprobanteExterno>[]>([]);
  public comprobantes$ = this._comprobantes$.asObservable();

  private destroy$ = new Subject<void>();
  private cancelarRango$ = new Subject<void>();
  /** uid de la sesión con la que se cargó el estado (bloque 2c). */
  private uidComprobantes: string | null = null;

  constructor(
    private db: DbFirestoreService,
    private logRegistro: LogRegistroService,
    private sesionInvalida: SesionInvalidaService,
    private usuarioSesion: UsuarioSesionService,
    private factory: ComprobanteExternoFactoryService,
    private proveedoresExternos: ProveedorExternoService,
    private categorias: CategoriaComprobanteService,
    private choferes: ChoferService,
  ) {}

  /** Comprobantes con desde ≤ periodo ≤ hasta ('YYYY-MM'), vigentes y
   *  anulados. Reemplaza lo cargado antes. */
  cargarPeriodos(desde: string, hasta: string): void {
    this.cancelarRango$.next();
    // Bloque 2c (eje de sesión): si cambió el usuario, vaciar antes de volver a
    // consultar. Si la consulta nueva falla, no emite y quedaría a la vista lo
    // del usuario anterior.
    const uid = this.usuarioSesion.getUsuarioActual()?.uid ?? null;
    if (uid !== this.uidComprobantes) {
      this._comprobantes$.next([]);
      this.uidComprobantes = uid;
    }
    this.db.observarPorRango<ComprobanteExterno>(ComprobanteExternoService.COLECCION, 'periodo', desde, hasta)
      .pipe(this.sesionInvalida.vigilar(), takeUntil(merge(this.destroy$, this.cancelarRango$)))
      .subscribe({
        next: docs => this._comprobantes$.next(docs.map(d => ({ ...d, idComprobante: d.id }))),
        error: err => console.error('ComprobanteExternoService: error en el listener de comprobantesExternos', err),
      });
  }

  /** Lo cargado por `cargarPeriodos`, sin suscribirse. */
  getComprobantesActuales(): ConId<ComprobanteExterno>[] {
    return this._comprobantes$.getValue();
  }

  /** Alta. Devuelve el id nuevo. */
  async crear(data: ComprobanteExternoFormData): Promise<string> {
    const coleccion = ComprobanteExternoService.COLECCION;
    const id = this.db.generarId(coleccion);
    const usuario = this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido';
    try {
      const comprobante = this.factory.crearComprobante(data, this.resolver(data), usuario);
      await this.exigirUnico(comprobante, null);
      const { idComprobante, ...paraGuardar } = comprobante;
      const escrituras: EscrituraBatch[] = [{ coleccion, id, data: paraGuardar, modo: 'crear' }];
      await this.logRegistro.agregarAlBatch(
        escrituras, 'ALTA', coleccion, id, `Alta de ${this.describir(comprobante)}`, null,
      );
      await this.db.commitBatch(escrituras);
      return id;
    } catch (e: any) {
      await this.logRegistro.registrarError('ALTA', coleccion, id, `Error al dar de alta el comprobante: ${e?.message ?? e}`);
      throw e;
    }
  }

  /** Edición. Transacción: relee el comprobante y decide sobre lo releído
   *  (vigente; sin cambiar importes si tiene pagos o ajustes aplicados).
   *  Escritura parcial: no toca estado, anulación ni usuario, y los valores
   *  financieros sólo si cambiaron los importes. */
  async editar(idComprobante: string, data: ComprobanteExternoFormData): Promise<void> {
    const coleccion = ComprobanteExternoService.COLECCION;
    const resueltos = this.resolver(data);
    try {
      // Unicidad antes de la transacción (consulta): contra la identidad nueva.
      const vista = await this.db.getById<ComprobanteExterno>(coleccion, idComprobante);
      if (!vista) throw new Error(`No existe el comprobante ${idComprobante}.`);
      await this.exigirUnico(
        this.factory.editarComprobante({ ...vista, idComprobante }, data, resueltos), idComprobante,
      );

      await this.db.commitEnTransaccion<void>(async (tx) => {
        const leido = await this.db.leerEnTransaccion<ComprobanteExterno>(tx, coleccion, idComprobante);
        if (!leido) throw new Error(`No existe el comprobante ${idComprobante}.`);
        const original = { ...leido, idComprobante };
        const editado = this.factory.editarComprobante(original, data, resueltos);
        const {
          idComprobante: _id, estado, anulacion, usuario, valoresFinancieros, estadoFinanciero, ...campos
        } = editado;
        const cambiaronValores = !valoresIguales(leido.valores, editado.valores);
        const escrituras: EscrituraBatch[] = [{
          coleccion, id: idComprobante, modo: 'actualizar',
          data: cambiaronValores ? { ...campos, valoresFinancieros, estadoFinanciero } : campos,
        }];
        await this.logRegistro.agregarAlBatch(
          escrituras, 'EDITAR', coleccion, idComprobante, `Edición de ${this.describir(editado)}`, leido,
        );
        return { escrituras, resultado: undefined };
      });
    } catch (e: any) {
      await this.logRegistro.registrarError('EDITAR', coleccion, idComprobante, `Error al editar el comprobante: ${e?.message ?? e}`);
      throw e;
    }
  }

  /** Anulación (no baja): conserva el documento y su número, con quién,
   *  cuándo y por qué. Transacción: la guarda (vigente, sin pagos ni ajustes
   *  aplicados) se evalúa sobre el documento releído. */
  async anular(idComprobante: string, motivo: string): Promise<void> {
    const coleccion = ComprobanteExternoService.COLECCION;
    const motivoLimpio = (motivo ?? '').trim();
    if (!motivoLimpio) throw new Error('Falta el motivo de la anulación.');
    // Afuera del callback: puede reintentarse y tiene que ser puro.
    const usuario = this.usuarioSesion.getUsuarioActual()?.email ?? 'Desconocido';
    const fecha = new Date().toISOString();
    try {
      await this.db.commitEnTransaccion<void>(async (tx) => {
        const leido = await this.db.leerEnTransaccion<ComprobanteExterno>(tx, coleccion, idComprobante);
        if (!leido) throw new Error(`No existe el comprobante ${idComprobante}.`);
        const rechazo = rechazoAnulacion(leido);
        if (rechazo) throw new Error(rechazo);
        const anulacion: Anulacion = { motivo: motivoLimpio, usuario, fecha };
        const escrituras: EscrituraBatch[] = [{
          coleccion, id: idComprobante, modo: 'actualizar', data: { estado: 'anulado', anulacion },
        }];
        await this.logRegistro.agregarAlBatch(
          escrituras, 'ANULAR', coleccion, idComprobante,
          `Anulación de ${this.describir(leido)} — motivo: ${motivoLimpio}`, leido,
        );
        return { escrituras, resultado: undefined };
      });
    } catch (e: any) {
      await this.logRegistro.registrarError('ANULAR', coleccion, idComprobante, `Error al anular el comprobante: ${e?.message ?? e}`);
      throw e;
    }
  }

  // ---- Privados ----

  /** Patrón puente. */
  private resolver(data: ComprobanteExternoFormData): ResueltosComprobante {
    const vehiculo = data.idVehiculo ? this.choferes.getVehiculoPorId(data.idVehiculo) : null;
    return {
      entidad: this.proveedoresExternos.getProveedorExternoPorId(data.idEntidad),
      categoria: this.categorias.getCategoriaPorId(data.idCategoria),
      vehiculo: vehiculo === null ? null : vehiculo ? { idVehiculo: vehiculo.id, dominio: vehiculo.dominio } : undefined,
    };
  }

  /** Rechaza si la entidad ya tiene otro comprobante vigente con la misma
   *  clave (comprobante-externo.util, `buscarDuplicado`). */
  private async exigirUnico(c: ComprobanteExterno, excluirId: string | null): Promise<void> {
    const deLaEntidad = await this.db.getByField<ComprobanteExterno>(
      ComprobanteExternoService.COLECCION, 'entidad.id', c.entidad.id,
    );
    const otro = buscarDuplicado(c, deLaEntidad.map(d => ({ ...d.data, idComprobante: d.id })), excluirId);
    if (otro) {
      throw new Error(`Ya está cargado: ${this.describir(otro)} (período ${otro.periodo}).`);
    }
  }

  private describir(
    c: Pick<ComprobanteExterno, 'tipoComprobante' | 'letra' | 'puntoVenta' | 'numero' | 'entidad' | 'valores'>,
  ): string {
    const numero = numeroLegible(c);
    return `${ETIQUETA_TIPO_COMPROBANTE_EXTERNO[c.tipoComprobante].toLowerCase()}${numero ? ' ' + numero : ''} — ` +
      `${c.entidad.nombreComercial} — $ ${c.valores.total.toFixed(2)}`;
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
