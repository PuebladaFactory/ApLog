import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subject, merge } from 'rxjs';
import { map, takeUntil } from 'rxjs/operators';
import { Cliente } from 'src/app/interfaces/cliente';
import { ConIdType } from 'src/app/interfaces/conId';
import { DbFirestoreService, EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';
import { LogRegistroService } from 'src/app/servicios/log-registro/log-registro.service';
import { PapeleraService } from 'src/app/servicios/papelera/papelera.service';
import { ClienteFactoryService, ClienteFormData } from 'src/app/servicios/clientes/cliente-factory.service';
import { SesionInvalidaService } from 'src/app/servicios/usuario-sesion/sesion-invalida.service';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { Resultado } from 'src/app/interfaces/resultado';
import { formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import { perfilesConAgregado } from 'src/app/shared/utils/perfil-facturacion.util';

@Injectable({ providedIn: 'root' })
export class ClienteService implements OnDestroy {

  private _clientes$ = new BehaviorSubject<ConIdType<Cliente>[]>([]);
  public clientes$ = this._clientes$.asObservable();

  private destroy$ = new Subject<void>();
  // Bloque 2c (eje de sesión): corta las suscripciones de init() al
  // re-iniciar. El destroy$ de un servicio root no se dispara nunca.
  private reinicio$ = new Subject<void>();

  constructor(
    private db: DbFirestoreService,
    private logRegistro: LogRegistroService,
    private papeleraService: PapeleraService,
    private clienteFactoryService: ClienteFactoryService,
    private sesionInvalida: SesionInvalidaService,
  ) {}

  init(): void {
    // Bloque 2c (eje de sesión): cerrar lo anterior, vaciar y volver a
    // suscribir. Sin esto, un usuario que entra en la misma pestaña ve los
    // datos del anterior (un listener que muere con error no emite, y el
    // último valor queda), y cada recreación de HomeComponent sumaba
    // listeners sin cerrar los viejos.
    this.reinicio$.next();
    this._clientes$.next([]);
    this.db.getAllStateChanges<Cliente>('clientes')
      .pipe(this.sesionInvalida.vigilar(), takeUntil(merge(this.destroy$, this.reinicio$)))
      .subscribe(changes => {
        let current = this._clientes$.getValue();
        changes.forEach(change => {
          const { type, ...dato } = change;
          const cliente = { ...dato, idCliente: dato.id } as ConIdType<Cliente>;
          if (type === 'added' && !current.some(c => c.idCliente === cliente.idCliente)) {
            current = [...current, cliente];
          } else if (type === 'modified') {
            current = current.map(c => c.idCliente === cliente.idCliente ? cliente : c);
          } else if (type === 'removed') {
            current = current.filter(c => c.idCliente !== cliente.idCliente);
          }
        });
        this._clientes$.next(current);
      });
  }

  getActivos(): Observable<ConIdType<Cliente>[]> {
    return this.clientes$.pipe(
      map(clientes => clientes.filter(c => c.activo))
    );
  }

  verificarCuitDuplicado(cuit: number): ConIdType<Cliente> | null {
    const clientes = this._clientes$.getValue();
    return clientes.find(c => c.cuit === cuit) ?? null;
  }

  /** Devuelve el array actual de clientes sin suscribirse. */
  getClientesActuales(): ConIdType<Cliente>[] {
    return this._clientes$.getValue();
  }

  /** Devuelve el cliente con ese id desde memoria, o undefined si no está
   *  (p. ej. en papelera). Gemelo de getChoferPorId / getProveedorPorId. */
  getClientePorId(id: string): ConIdType<Cliente> | undefined {
    return this.getClientesActuales().find(c => c.id === id);
  }

  toFirestore(cliente: ConIdType<Cliente>): Omit<Cliente, 'idCliente'> {
    // Excluimos id y type (metadata de ConIdType) e idCliente
    // (se almacena solo como ID del documento, no como campo)
    const { idCliente, id, type, ...resto } = cliente as any;
    return resto;
  }

  async guardarCliente(
    cliente: ConIdType<Cliente>,
    modo: 'alta' | 'edicion',
  ): Promise<void> {
    const clienteParaGuardar = this.toFirestore(cliente);
    const nombre = cliente.razonSocial;
    const accion = modo === 'alta' ? 'ALTA' : 'EDITAR';
    const id = modo === 'alta' ? this.db.generarId('clientes') : cliente.idCliente;
    const msj = modo === 'alta' ? `Alta de Cliente ${nombre}` : `Edición de Cliente ${nombre}`;

    const escrituras: EscrituraBatch[] = [
      { coleccion: 'clientes', id, data: clienteParaGuardar, modo: modo === 'alta' ? 'crear' : 'reemplazar' },
    ];
    await this.logRegistro.agregarAlBatch(escrituras, accion, 'clientes', id, msj);
    try {
      await this.db.commitBatch(escrituras);
    } catch (e: any) {
      await this.logRegistro.registrarError(accion, 'clientes', id, `Error: ${e?.message ?? e}`);
      throw e;
    }
  }

  async altaCliente(data: ClienteFormData): Promise<void> {
    const cliente = this.clienteFactoryService.crearCliente(data) as ConIdType<Cliente>;
    await this.guardarCliente(cliente, 'alta');
  }

  async editarCliente(original: ConIdType<Cliente>, data: ClienteFormData): Promise<void> {
    // Frente Vendedores: las asignaciones (comisionesVenta) las escribe
    // VendedorService, no este form. Se toman del cliente VIVO al guardar
    // para no pisar una asignación hecha mientras el modal estaba abierto.
    const vivo = this.getClientePorId(original.id);
    const clienteEditado = {
      ...this.clienteFactoryService.editarCliente(original, data),
      ...(vivo?.comisionesVenta !== undefined ? { comisionesVenta: vivo.comisionesVenta } : {}),
      id: original.id,
      type: (original as any).type,
    } as ConIdType<Cliente>;
    await this.guardarCliente(clienteEditado, 'edicion');
  }

  async eliminarCliente(
    cliente: ConIdType<Cliente>,
    motivo: string,
  ): Promise<void> {
    const nombre = cliente.razonSocial;
    const escrituras: EscrituraBatch[] = [
      { coleccion: 'clientes', id: cliente.idCliente, data: null, modo: 'eliminar' },
    ];
    this.papeleraService.prepararBajaEnBatch(escrituras, motivo, [
      { coleccion: 'clientes', id: cliente.idCliente, data: this.toFirestore(cliente), principal: true },
    ]);
    await this.logRegistro.agregarAlBatch(
      escrituras, 'BAJA', 'clientes', cliente.idCliente, `Baja de Cliente ${nombre}`,
    );
    try {
      await this.db.commitBatch(escrituras);
    } catch (e: any) {
      await this.logRegistro.registrarError('BAJA', 'clientes', cliente.idCliente, `Error: ${e?.message ?? e}`);
      throw e;
    }
  }

  async restaurarCliente(idEvento: string): Promise<void> {
    const escrituras: EscrituraBatch[] = [];
    const { evento, objetos } = await this.papeleraService.prepararRestauracionEnBatch(escrituras, idEvento);
    if (evento.coleccionPrincipal !== 'clientes') {
      throw new Error(
        `El evento de papelera ${idEvento} no corresponde a Cliente (coleccionPrincipal: ${evento.coleccionPrincipal}).`,
      );
    }
    const principal = objetos.find(o => o.principal)!;
    escrituras.push({ coleccion: 'clientes', id: principal.idOriginal, data: principal.data, modo: 'crear' });
    await this.logRegistro.agregarAlBatch(
      escrituras, 'RESTAURAR', 'clientes', principal.idOriginal,
      `Cliente ${principal.idOriginal} restaurado desde papelera`,
    );
    try {
      await this.db.commitBatch(escrituras);
    } catch (e: any) {
      await this.logRegistro.registrarError('RESTAURAR', 'clientes', principal.idOriginal, `Error: ${e?.message ?? e}`);
      throw e;
    }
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
        const actual = await this.db.leerEnTransaccion<Cliente>(tx, 'clientes', id);
        if (!actual) throw new Error('No existe el registro: puede haber sido dado de baja.');
        const perfilesFacturacion = perfilesConAgregado(actual.perfilesFacturacion, perfil);
        const escrituras: EscrituraBatch[] = [
          { coleccion: 'clientes', id, data: { perfilesFacturacion }, modo: 'actualizar' },
        ];
        await this.logRegistro.agregarAlBatch(
          escrituras, 'EDITAR', 'clientes', id,
          `Perfil de facturación agregado a Cliente ${actual.razonSocial} desde Facturación: ` +
          `${perfil.razonSocial.trim()} (CUIT ${formatearCuit(perfil.cuit)})`,
          actual,
        );
        return { escrituras, resultado: undefined };
      });
      return { exito: true, mensaje: `Perfil ${perfil.razonSocial.trim()} agregado.` };
    } catch (e: any) {
      await this.logRegistro.registrarError(
        'EDITAR', 'clientes', id, `Error al agregar perfil de facturación: ${e?.message ?? e}`,
      );
      return { exito: false, mensaje: `No se pudo agregar el perfil de facturación: ${e?.message ?? e}` };
    }
  }
}
