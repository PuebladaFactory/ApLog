import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, firstValueFrom, takeUntil } from 'rxjs';
import Swal from 'sweetalert2';
import {
  ConceptoMovimientoFin, EntidadMovimientoFin, ImpuestoRetencionFin, TipoMedioFin,
} from 'src/app/interfaces/movimiento-fin';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { ClienteService } from 'src/app/servicios/clientes/cliente.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { FinanzasConsultaService } from 'src/app/servicios/finanzas-nueva/finanzas-consulta.service';
import { MovimientoFinService } from 'src/app/servicios/finanzas-nueva/movimiento-fin.service';
import { InformeLiqFactoryService } from 'src/app/servicios/informes-liq/informe-liq-factory.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import { CuentaEntidadFin, LadoCuenta } from 'src/app/shared/utils/cuentas-finanzas.util';
import { FilaDocumentoImputable, documentosAbiertosDe } from 'src/app/shared/utils/documentos-imputables.util';
import { ETIQUETA_TIPO_ENTIDAD } from 'src/app/shared/utils/exportacion-finanzas.util';
import { distribuirFifo, esCero, esEntidadLiq, redondear2, TOLERANCIA_IMPORTE } from 'src/app/shared/utils/finanzas.util';
import {
  DatosMovimientoFin, ETIQUETA_MEDIO, normalizarDatosMovimiento, tipoDocumentoDeContraparte, validarDatosMovimiento,
} from 'src/app/shared/utils/movimiento-fin.util';

/** Comprobante abierto de la entidad: InformeLiq facturado con saldo o, para
 *  un proveedor externo, comprobante externo vigente con saldo (B5b). */
type FilaComprobante = FilaDocumentoImputable & {
  importe: number;          // a imputar en este movimiento
};

/** Medio en edición (todos los campos presentes; se normaliza al guardar). */
interface MedioForm {
  tipo: TipoMedioFin;
  importe: number | null;
  referencia: string;
  banco: string;
  fechaCobro: string;
  impuesto: ImpuestoRetencionFin;
  jurisdiccion: string;
  certificado: string;
}

interface OpcionEntidad {
  clave: string;
  entidad: EntidadMovimientoFin;
}

/** Finanzas — registrar un cobro (cliente) o un pago (chofer/proveedor).
 *  Entrada: `cuenta` (desde la fila de Cuentas) o, si es null, se elige la
 *  entidad del lado `lado` (sirve para un anticipo a quien todavía no tiene
 *  comprobantes abiertos). Un proveedor externo (B5b) puede recibir un pago o
 *  hacernos un cobro: con él el tipo de movimiento lo decide el gesto (`lado`),
 *  aun con `cuenta`, y se listan sus comprobantes abiertos de ese sentido.
 *  Para las tres entidades del informe, con `cuenta` manda el lado de la
 *  cuenta, como siempre. Arma DatosMovimientoFin, valida con el mismo util
 *  que el servicio (validarDatosMovimiento) y llama a
 *  MovimientoFinService.registrar, que revalida todo en su transacción.
 *  Cierra con el resultado si registró; si falla, queda abierto. */
@Component({
  selector: 'app-registrar-movimiento',
  standalone: false,
  templateUrl: './registrar-movimiento.component.html',
  styleUrl: './registrar-movimiento.component.scss',
})
export class RegistrarMovimientoComponent implements OnInit, OnDestroy {

  @Input() cuenta: CuentaEntidadFin | null = null;
  @Input() lado: LadoCuenta = 'cobrar';

  readonly hoy = toISODateString(new Date());
  readonly etiquetaMedio = ETIQUETA_MEDIO;
  readonly etiquetaTipo = ETIQUETA_TIPO_ENTIDAD;
  readonly tiposMedio: TipoMedioFin[] = ['transferencia', 'efectivo', 'cheque', 'echeq', 'retencion', 'otro'];
  readonly impuestos: { valor: ImpuestoRetencionFin; etiqueta: string }[] = [
    { valor: 'ganancias', etiqueta: 'Ganancias' },
    { valor: 'iibb', etiqueta: 'Ingresos Brutos' },
    { valor: 'iva', etiqueta: 'IVA' },
    { valor: 'suss', etiqueta: 'SUSS' },
  ];

  opciones: OpcionEntidad[] = [];
  claveElegida = '';
  entidad: EntidadMovimientoFin | null = null;

  fecha = this.hoy;
  concepto: ConceptoMovimientoFin = 'normal';
  filas: FilaComprobante[] = [];
  medios: MedioForm[] = [this.medioNuevo()];
  observaciones = '';

  cargando = false;
  guardando = false;
  error = '';

  private destroy$ = new Subject<void>();

  constructor(
    public activeModal: NgbActiveModal,
    private consulta: FinanzasConsultaService,
    private movimientos: MovimientoFinService,
    private factory: InformeLiqFactoryService,
    private clienteService: ClienteService,
    private choferService: ChoferService,
    private proveedorService: ProveedorService,
    private proveedorExternoService: ProveedorExternoService,
  ) {}

  async ngOnInit(): Promise<void> {
    if (this.cuenta) {
      // Las tres entidades del informe tienen un solo gesto: el de su lado. Un
      // proveedor externo tiene los dos, y el que se eligió viene en `lado`.
      if (esEntidadLiq(this.cuenta.tipo)) {
        this.lado = this.cuenta.lado;
        await this.elegirEntidad({
          tipo: this.cuenta.tipo,
          id: this.cuenta.idEntidad,
          razonSocial: this.cuenta.nombre,
          cuit: this.cuenta.cuit,
        });
      } else {
        await this.elegirEntidad(await this.entidadExterna(this.cuenta));
      }
    } else {
      // El catálogo de proveedores externos no lo arranca HomeComponent: se
      // arranca acá (idempotente) y las opciones se rearman cuando llega.
      this.opciones = this.armarOpciones();
      this.proveedorExternoService.init();
      this.proveedorExternoService.proveedores$
        .pipe(takeUntil(this.destroy$))
        .subscribe(() => (this.opciones = this.armarOpciones()));
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ---------------------------------------------------------------------------
  // Derivados
  // ---------------------------------------------------------------------------

  get esCobro(): boolean {
    return this.lado === 'cobrar';
  }

  get titulo(): string {
    return this.esCobro ? 'Registrar cobro' : 'Registrar pago';
  }

  /** La entidad elegida es un proveedor externo: comprobantes externos en vez
   *  de informes (B5b). */
  get esExterna(): boolean {
    return !!this.entidad && !esEntidadLiq(this.entidad.tipo);
  }

  /** El tipo entre paréntesis en la lista de entidades: nada para un cliente;
   *  el de siempre para un chofer o un proveedor. */
  sufijoOpcion(entidad: EntidadMovimientoFin): string {
    if (entidad.tipo === 'cliente') return '';
    return esEntidadLiq(entidad.tipo) ? ` (${entidad.tipo})` : ' (proveedor externo)';
  }

  get totalMedios(): number {
    return redondear2(this.medios.reduce((acc, m) => acc + (Number(m.importe) || 0), 0));
  }

  get totalImputado(): number {
    if (this.concepto !== 'normal') return 0;
    return redondear2(this.filas.reduce((acc, f) => acc + (Number(f.importe) || 0), 0));
  }

  get sinImputar(): number {
    const v = redondear2(this.totalMedios - this.totalImputado);
    return esCero(v) ? 0 : v;
  }

  get totalSaldos(): number {
    return redondear2(this.filas.reduce((acc, f) => acc + f.saldo, 0));
  }

  /** Error de validación en vivo (mismo util que el servicio + saldo por fila). */
  get errorValidacion(): string | null {
    if (!this.entidad) return 'Elegí la entidad.';
    const excedida = this.concepto === 'normal'
      ? this.filas.find(f => (Number(f.importe) || 0) - f.saldo > TOLERANCIA_IMPORTE)
      : undefined;
    if (excedida) return `El importe del comprobante ${excedida.numero} supera su saldo.`;
    return validarDatosMovimiento(normalizarDatosMovimiento(this.armarDatos()!), this.hoy);
  }

  get puedeConfirmar(): boolean {
    return !this.cargando && !this.guardando && this.errorValidacion === null;
  }

  // ---------------------------------------------------------------------------
  // Gestos
  // ---------------------------------------------------------------------------

  async onEntidadElegida(clave: string): Promise<void> {
    this.claveElegida = clave;
    const opcion = this.opciones.find(o => o.clave === clave);
    if (opcion) await this.elegirEntidad(opcion.entidad);
  }

  onConcepto(concepto: ConceptoMovimientoFin): void {
    this.concepto = concepto;
    if (concepto !== 'normal') this.filas.forEach(f => (f.importe = 0));
  }

  /** Check de la fila: marcado = saldar el comprobante; desmarcado = 0. */
  alternarFila(fila: FilaComprobante, marcada: boolean): void {
    fila.importe = marcada ? fila.saldo : 0;
  }

  /** Reparte el total de los medios entre los comprobantes, del más antiguo
   *  al más nuevo (distribuirFifo). */
  repartir(): void {
    const importes = distribuirFifo(this.totalMedios, this.filas.map(f => f.saldo));
    this.filas.forEach((f, i) => (f.importe = importes[i]));
  }

  agregarMedio(): void {
    this.medios.push(this.medioNuevo());
  }

  quitarMedio(i: number): void {
    if (this.medios.length > 1) this.medios.splice(i, 1);
  }

  async confirmar(): Promise<void> {
    if (!this.puedeConfirmar || !this.entidad) return;
    this.error = '';

    const avisoSaldo = this.concepto === 'normal' && this.sinImputar > 0
      ? `<p class="text-warning">Quedan <b>$ ${this.sinImputar.toFixed(2)}</b> sin imputar: se registran como saldo a favor.</p>`
      : '';
    const r = await Swal.fire({
      title: `¿${this.titulo}?`,
      html:
        `<p>${this.entidad.razonSocial} — total <b>$ ${this.totalMedios.toFixed(2)}</b>` +
        (this.concepto === 'normal' ? `, imputado a ${this.filas.filter(f => f.importe > 0).length} comprobante(s).` : ` (${this.concepto}).`) +
        `</p>${avisoSaldo}`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Registrar',
      cancelButtonText: 'Volver',
    });
    if (!r.isConfirmed) return;

    this.guardando = true;
    try {
      const res = await this.movimientos.registrar(this.armarDatos()!);
      if (!res.exito) {
        this.error = res.mensaje;
        return;
      }
      await Swal.fire({ icon: 'success', title: res.objeto?.numero ?? '', text: res.mensaje, timer: 2500 });
      this.activeModal.close(res.objeto);
    } finally {
      this.guardando = false;
    }
  }

  cancelar(): void {
    this.activeModal.dismiss();
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  /** El snapshot de un proveedor externo lleva su RAZÓN SOCIAL, que es como
   *  Finanzas identifica a una entidad, y la cuenta lo muestra por su nombre
   *  comercial: se lee la entidad una vez, al crear el movimiento (como
   *  armarOpciones, que también usa la entidad viva). Si no se puede leer,
   *  queda el nombre de la cuenta. */
  private async entidadExterna(cuenta: CuentaEntidadFin): Promise<EntidadMovimientoFin> {
    const base: EntidadMovimientoFin = { tipo: cuenta.tipo, id: cuenta.idEntidad, razonSocial: cuenta.nombre, cuit: cuenta.cuit };
    try {
      const e = await this.consulta.obtenerEntidad(cuenta.tipo, cuenta.idEntidad);
      return e ? { ...base, razonSocial: e.razonSocial || cuenta.nombre, cuit: e.cuit ?? 0 } : base;
    } catch {
      return base;
    }
  }

  private async elegirEntidad(entidad: EntidadMovimientoFin): Promise<void> {
    this.entidad = entidad;
    this.filas = [];
    this.error = '';
    this.cargando = true;
    try {
      // La colección sale de la contraparte (una cuenta tiene documentos de una
      // sola colección); sólo los del sentido del gesto: un pago imputa egresos.
      const deInformes = tipoDocumentoDeContraparte(entidad.tipo) === 'informeLiq';
      const [informes, comprobantes] = await Promise.all([
        deInformes ? firstValueFrom(this.consulta.observarInformesAbiertos()) : Promise.resolve([]),
        deInformes ? Promise.resolve([]) : firstValueFrom(this.consulta.observarComprobantesAbiertos()),
      ]);
      this.filas = documentosAbiertosDe(
        entidad, informes, comprobantes, l => this.factory.textoPeriodo(l.periodo), this.hoy,
        this.esCobro ? 'ingreso' : 'egreso',
      ).map(f => ({ ...f, importe: 0 }));
    } catch (e: any) {
      this.error = `No se pudieron leer los comprobantes: ${e?.message ?? e}`;
    } finally {
      this.cargando = false;
    }
  }

  private armarDatos(): DatosMovimientoFin | null {
    if (!this.entidad) return null;
    return {
      // El tipo que el usuario está registrando (el lado del modal; con cuenta,
      // el de la cuenta), no el que deduce la contraparte: un proveedor externo
      // no tiene sentido propio. Lo contrastan validarDatosMovimiento y, contra
      // cada documento, validarDocumentoImputable.
      tipo: this.esCobro ? 'cobro' : 'pago',
      entidad: this.entidad,
      fecha: this.fecha,
      concepto: this.concepto,
      medios: this.medios.map(m => ({
        tipo: m.tipo,
        importe: Number(m.importe) || 0,
        referencia: m.referencia,
        banco: m.banco || null,
        fechaCobro: m.fechaCobro || null,
        retencion: m.tipo === 'retencion'
          ? { impuesto: m.impuesto, jurisdiccion: m.jurisdiccion || null, certificado: m.certificado }
          : null,
      })),
      imputaciones: this.concepto === 'normal'
        ? this.filas
            .filter(f => (Number(f.importe) || 0) > 0)
            .map(f => ({ idDocumento: f.id, importe: Number(f.importe) }))
        : [],
      observaciones: this.observaciones,
    };
  }

  /** Entidades del lado: clientes activos (cobro) o choferes DIRECTOS y
   *  proveedores activos (pago; el chofer de un proveedor se paga vía el
   *  proveedor), y de los dos lados los proveedores externos activos (B5b: se
   *  les paga y nos pueden pagar). Desde los servicios en memoria. El snapshot
   *  del proveedor externo lleva su razón social, que es como Finanzas
   *  identifica a una entidad. */
  private armarOpciones(): OpcionEntidad[] {
    const opciones: OpcionEntidad[] = [];
    if (this.esCobro) {
      for (const c of this.clienteService.getClientesActuales().filter(x => x.activo)) {
        opciones.push({ clave: `cliente_${c.id}`, entidad: { tipo: 'cliente', id: c.id, razonSocial: c.razonSocial, cuit: c.cuit } });
      }
    } else {
      for (const ch of this.choferService.getChoferesActuales().filter(x => x.activo && x.contratacion?.tipo === 'directo')) {
        opciones.push({
          clave: `chofer_${ch.id}`,
          entidad: {
            tipo: 'chofer', id: ch.id,
            razonSocial: `${ch.datosPersonales.apellido} ${ch.datosPersonales.nombre}`,
            cuit: ch.datosPersonales.cuit,
          },
        });
      }
      for (const p of this.proveedorService.getProveedoresActuales().filter(x => x.activo)) {
        opciones.push({ clave: `proveedor_${p.id}`, entidad: { tipo: 'proveedor', id: p.id, razonSocial: p.razonSocial, cuit: p.cuit } });
      }
    }
    for (const p of this.proveedorExternoService.getProveedoresExternosActuales().filter(x => x.activo)) {
      opciones.push({
        clave: `proveedorExterno_${p.idProveedorExterno}`,
        entidad: { tipo: 'proveedorExterno', id: p.idProveedorExterno, razonSocial: p.razonSocial, cuit: p.cuit ?? 0 },
      });
    }
    return opciones.sort((a, b) => a.entidad.razonSocial.localeCompare(b.entidad.razonSocial));
  }

  private medioNuevo(): MedioForm {
    return {
      tipo: 'transferencia', importe: null, referencia: '', banco: '', fechaCobro: '',
      impuesto: 'ganancias', jurisdiccion: '', certificado: '',
    };
  }
}
