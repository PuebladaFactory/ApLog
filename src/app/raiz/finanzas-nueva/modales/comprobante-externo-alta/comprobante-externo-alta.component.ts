import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import {
  AbstractControl, FormArray, FormBuilder, FormGroup, ValidationErrors, ValidatorFn, Validators,
} from '@angular/forms';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, takeUntil } from 'rxjs';
import Swal from 'sweetalert2';
import { CategoriaComprobante } from 'src/app/interfaces/categoria-comprobante';
import {
  ComprobanteExterno, ETIQUETA_NATURALEZA_COMPROBANTE, ETIQUETA_TIPO_COMPROBANTE_EXTERNO, LETRAS_COMPROBANTE,
  NaturalezaComprobante, TipoComprobanteExterno,
} from 'src/app/interfaces/comprobante-externo';
import { ConId, ConIdType } from 'src/app/interfaces/conId';
import { SentidoFin } from 'src/app/interfaces/movimiento-fin';
import { ALICUOTAS_IVA, ETIQUETA_TIPO_IMPUESTO, LineaImpuesto, TipoImpuesto } from 'src/app/interfaces/valores-fiscales';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { ComprobanteExternoFormData } from 'src/app/servicios/comprobantes-externos/comprobante-externo-factory.service';
import { ComprobanteExternoService } from 'src/app/servicios/comprobantes-externos/comprobante-externo.service';
import { toISODateString } from 'src/app/servicios/fechas/date-range.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import { ValidarService } from 'src/app/servicios/validar/validar.service';
import { LARGO_NUMERO_COMPROBANTE, LARGO_PUNTO_VENTA } from 'src/app/shared/utils/comprobante-externo.util';
import {
  MOTIVO_BLOQUEO_POR_IMPORTES, controlesBloqueados, defaultsDeEntidad, periodoDeFecha, periodoPropuesto,
  reglasIdentificacion, sentidoPropuesto,
} from 'src/app/shared/utils/comprobante-externo-form.util';
import { formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import {
  CuadreTotales, ModoAlicuota, avisoAlicuotaIva, cuadreTotales, llevaDetalle, modoAlicuota, valoresDelFormulario,
} from 'src/app/shared/utils/valores-fiscales.util';

export type ModoComprobanteExterno = 'alta' | 'edicion' | 'vista';

interface Opcion {
  id: string;
  etiqueta: string;
}

/** Alta / edición / vista de un comprobante externo (frente comprobantes y
 *  pagos a proveedores externos, B4b). Reactive Forms; el bloque fiscal es
 *  un FormArray de líneas de impuesto (precedente: tarifa-form).
 *
 *  - Las reglas de B4a se hacen evidentes en el formulario, no al guardar:
 *    la letra, el punto de venta y el número se piden, se esconden o se
 *    vuelven opcionales según el tipo (`reglasIdentificacion`); la alícuota
 *    según el impuesto (`modoAlicuota`: el IVA sale de un select con las seis
 *    del juego legal).
 *  - **El total lo tipea el usuario, no lo calcula la app.** La pantalla
 *    muestra en vivo la suma y cuánto falta o sobra (`cuadreTotales`); el
 *    factory vuelve a validar el invariante al guardar.
 *  - Al elegir el proveedor externo se precargan razón social y CUIT (quedan
 *    editables: son los del comprobante, PE-11), la categoría y la naturaleza.
 *    El período se propone desde la fecha. Elegir nota de crédito propone el
 *    sentido opuesto al habitual (PE-14, `sentidoPropuesto`).
 *  - Con pagos o ajustes aplicados, los importes, el proveedor y el sentido
 *    quedan deshabilitados con el motivo (`controlesBloqueados`).
 *  - En los selects, la entidad, la categoría y el vehículo propios del
 *    comprobante se muestran con su snapshot: es lo que se conserva al
 *    editar si no se cambian (los snapshots no se refrescan).
 *  La lógica de armado vive en comprobante-externo-form.util (puro); acá
 *  sólo se aplica. Las listas salen de los servicios en memoria que arrancó
 *  la pantalla (proveedores externos, categorías) y de ChoferService
 *  (vehículos, del arranque). */
@Component({
  selector: 'app-comprobante-externo-alta',
  standalone: false,
  templateUrl: './comprobante-externo-alta.component.html',
  styleUrl: './comprobante-externo-alta.component.scss',
})
export class ComprobanteExternoAltaComponent implements OnInit, OnDestroy {

  @Input() fromParent!: { modo: ModoComprobanteExterno; item: ConId<ComprobanteExterno> | null };

  modo: ModoComprobanteExterno = 'alta';
  comprobante: ConId<ComprobanteExterno> | null = null;
  soloVista = false;
  guardando = false;
  /** Edición con pagos o ajustes aplicados (guardas de B4a). */
  bloqueadoPorImportes = false;

  form: FormGroup;
  proveedores: Opcion[] = [];
  categorias: Opcion[] = [];
  vehiculos: Opcion[] = [];

  readonly hoy = toISODateString(new Date());
  readonly motivoBloqueo = MOTIVO_BLOQUEO_POR_IMPORTES;
  readonly letras = LETRAS_COMPROBANTE;
  readonly alicuotasIva = ALICUOTAS_IVA;
  readonly tipos = Object.entries(ETIQUETA_TIPO_COMPROBANTE_EXTERNO) as [TipoComprobanteExterno, string][];
  readonly tiposImpuesto = Object.entries(ETIQUETA_TIPO_IMPUESTO) as [TipoImpuesto, string][];
  readonly naturalezas = Object.entries(ETIQUETA_NATURALEZA_COMPROBANTE) as [NaturalezaComprobante, string][];
  readonly sentidos: [SentidoFin, string][] = [
    ['egreso', 'Egreso — le debemos'],
    ['ingreso', 'Ingreso — nos debe'],
  ];
  readonly llevaDetalle = llevaDetalle;
  readonly largoPuntoVenta = LARGO_PUNTO_VENTA;
  readonly largoNumero = LARGO_NUMERO_COMPROBANTE;

  /** Fecha con la que se propuso el período por última vez. */
  private fechaAnterior = '';
  /** Tipo anterior, para proponer el sentido al entrar o salir de nota de crédito. */
  private tipoAnterior: TipoComprobanteExterno = 'factura';
  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    public activeModal: NgbActiveModal,
    private comprobanteService: ComprobanteExternoService,
    private proveedorExternoService: ProveedorExternoService,
    private categoriaComprobanteService: CategoriaComprobanteService,
    private choferService: ChoferService,
  ) {
    this.form = this.fb.group({
      tipoComprobante: ['factura' as TipoComprobanteExterno, Validators.required],
      letra: [null as string | null],
      puntoVenta: [''],
      numero: [''],
      idEntidad: ['', Validators.required],
      razonSocial: ['', [Validators.required, Validators.maxLength(80)]],
      cuit: ['', ComprobanteExternoAltaComponent.cuitOpcional],
      fecha: [this.hoy, Validators.required],
      periodo: [periodoDeFecha(this.hoy), Validators.required],
      vencimiento: [''],
      idCategoria: ['', Validators.required],
      naturaleza: ['eventual' as NaturalezaComprobante, Validators.required],
      idVehiculo: [''],
      sentido: ['egreso' as SentidoFin, Validators.required],
      neto: [null as number | null, Validators.required],
      impuestos: this.fb.array([]),
      total: [null as number | null, Validators.required],
      observaciones: ['', Validators.maxLength(500)],
    }, { validators: ComprobanteExternoAltaComponent.puntoVentaConNumero });
  }

  ngOnInit(): void {
    this.modo = this.fromParent?.modo ?? 'alta';
    this.comprobante = this.fromParent?.item ?? null;
    this.soloVista = this.modo === 'vista';

    if (this.comprobante) this.cargarComprobante(this.comprobante);
    this.fechaAnterior = this.form.get('fecha')!.value;
    this.tipoAnterior = this.form.get('tipoComprobante')!.value;
    this.aplicarReglasIdentificacion(this.form.get('tipoComprobante')!.value);

    if (this.modo === 'edicion') {
      const bloqueados = controlesBloqueados(this.comprobante);
      this.bloqueadoPorImportes = bloqueados.length > 0;
      bloqueados.forEach(c => this.form.get(c)!.disable({ emitEvent: false }));
    }
    if (this.soloVista) this.form.disable({ emitEvent: false });

    this.armarVehiculos();
    this.proveedorExternoService.proveedores$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.armarProveedores());
    this.categoriaComprobanteService.categorias$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.armarCategorias());

    this.form.get('tipoComprobante')!.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(tipo => this.alCambiarTipo(tipo));
    this.form.get('fecha')!.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(fecha => this.alCambiarFecha(fecha));
    this.form.get('idEntidad')!.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(id => this.alElegirEntidad(id));
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ---------------------------------------------------------------------------
  // Derivados
  // ---------------------------------------------------------------------------

  get titulo(): string {
    return this.modo === 'alta' ? 'Alta de comprobante externo'
      : this.modo === 'edicion' ? 'Edición de comprobante externo' : 'Comprobante externo';
  }

  get impuestos(): FormArray<FormGroup> {
    return this.form.get('impuestos') as FormArray<FormGroup>;
  }

  get reglas() {
    return reglasIdentificacion(this.form.get('tipoComprobante')!.value);
  }

  /** La suma y la diferencia en vivo, con el total TIPEADO. */
  get cuadre(): CuadreTotales {
    return cuadreTotales(valoresDelFormulario(this.form.getRawValue()));
  }

  /** Aviso, no bloqueo: la alícuota de IVA elegida no es la que implica la
   *  aritmética (una sola línea de IVA sobre el neto). Se puede guardar igual. */
  get avisoIva(): string | null {
    return avisoAlicuotaIva(valoresDelFormulario(this.form.getRawValue()));
  }

  get puedeEditarLineas(): boolean {
    return !this.soloVista && !this.bloqueadoPorImportes;
  }

  modoAlicuotaDe(i: number): ModoAlicuota {
    return modoAlicuota(this.impuestos.at(i).get('tipo')!.value);
  }

  // ---------------------------------------------------------------------------
  // Validadores
  // ---------------------------------------------------------------------------

  /** CUIT opcional: vacío es válido; si hay algo, formato xx-xxxxxxxx-x y,
   *  si el usuario lo tocó, el dígito verificador. El factory lo vuelve a
   *  validar entero. */
  static cuitOpcional(control: AbstractControl): ValidationErrors | null {
    // La guarda de `dirty` es inerte acá (el factory exige el módulo 11 desde siempre, no hay legado): va por uniformidad.
    return control.value
      ? ValidarService.cuitFormato(control) ?? ValidarService.cuitDigitoVerificador(control)
      : null;
  }

  /** Fuera de factura y notas los dos pueden ir vacíos, pero punto de venta
   *  sin número no: sin número no hay clave de unicidad. */
  static puntoVentaConNumero(g: AbstractControl): ValidationErrors | null {
    const pv = String(g.get('puntoVenta')?.value ?? '').trim();
    const numero = String(g.get('numero')?.value ?? '').trim();
    return pv && !numero ? { puntoVentaSinNumero: true } : null;
  }

  hasError(control: string, error: string): boolean {
    const c = this.form.get(control);
    return !!c && c.hasError(error) && (c.touched || c.dirty);
  }

  lineaConError(i: number, control: string): boolean {
    const c = this.impuestos.at(i).get(control);
    return !!c && c.invalid && (c.touched || c.dirty);
  }

  // ---------------------------------------------------------------------------
  // Gestos
  // ---------------------------------------------------------------------------

  agregarLinea(): void {
    if (!this.puedeEditarLineas) return;
    this.impuestos.push(this.crearLinea());
  }

  quitarLinea(i: number): void {
    if (!this.puedeEditarLineas) return;
    this.impuestos.removeAt(i);
  }

  async guardar(): Promise<void> {
    if (this.soloVista) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return this.error('Revisá los datos del comprobante.');
    }
    const cuadre = this.cuadre;
    if (!cuadre.cierra) return this.error(cuadre.mensaje!);

    const confirmacion = await Swal.fire({
      title: `¿Confirmás ${this.modo === 'alta' ? 'el alta' : 'la edición'} del comprobante?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Confirmar',
      cancelButtonText: 'Cancelar',
    });
    if (!confirmacion.isConfirmed) return;

    const datos = this.armarDatos();
    this.guardando = true;
    try {
      if (this.modo === 'alta') await this.comprobanteService.crear(datos);
      else await this.comprobanteService.editar(this.comprobante!.idComprobante, datos);
      this.guardando = false;
      await Swal.fire('Confirmado', `${this.modo === 'alta' ? 'Alta' : 'Edición'} del comprobante registrada.`, 'success');
      this.activeModal.close(true);
    } catch (e: any) {
      this.guardando = false;
      this.error(e?.message ?? String(e));
    }
  }

  /** Lo que se le pasa al servicio. `getRawValue`: los controles
   *  deshabilitados (bloqueados o escondidos) también viajan, con su valor. */
  armarDatos(): ComprobanteExternoFormData {
    const r = this.form.getRawValue();
    return {
      tipoComprobante: r.tipoComprobante,
      letra: r.letra || null,
      puntoVenta: r.puntoVenta ?? '',
      numero: r.numero ?? '',
      sentido: r.sentido,
      idEntidad: r.idEntidad,
      razonSocial: r.razonSocial ?? '',
      cuit: r.cuit ?? '',
      fecha: r.fecha,
      periodo: r.periodo,
      vencimiento: r.vencimiento || null,
      idCategoria: r.idCategoria,
      naturaleza: r.naturaleza,
      idVehiculo: r.idVehiculo ?? '',
      valores: valoresDelFormulario(r),
      observaciones: r.observaciones ?? '',
    };
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  private cargarComprobante(c: ConId<ComprobanteExterno>): void {
    this.form.patchValue({
      tipoComprobante: c.tipoComprobante,
      letra: c.letra,
      puntoVenta: c.puntoVenta,
      numero: c.numero,
      idEntidad: c.entidad.id,
      razonSocial: c.entidad.razonSocial,
      cuit: formatearCuit(c.entidad.cuit),
      fecha: c.fecha,
      periodo: c.periodo,
      vencimiento: c.vencimiento ?? '',
      idCategoria: c.idCategoria,
      naturaleza: c.naturaleza,
      idVehiculo: c.idVehiculo,
      sentido: c.sentido,
      neto: c.valores.neto,
      total: c.valores.total,
      observaciones: c.observaciones,
    }, { emitEvent: false });
    c.valores.impuestos.forEach(l => this.impuestos.push(this.crearLinea(l), { emitEvent: false }));
  }

  /** Una línea del bloque fiscal. Al cambiar el tipo de impuesto se ajusta
   *  qué pide (alícuota del select, opcional o ninguna; detalle o no). */
  private crearLinea(l?: LineaImpuesto): FormGroup {
    const grupo = this.fb.group({
      tipo: [l?.tipo ?? ('iva' as TipoImpuesto), Validators.required],
      detalle: [l?.detalle ?? ''],
      alicuota: [l?.alicuota ?? (null as number | null)],
      importe: [l?.importe ?? (null as number | null), Validators.required],
    });
    this.aplicarModoLinea(grupo, grupo.get('tipo')!.value as TipoImpuesto);
    grupo.get('tipo')!.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(tipo => this.aplicarModoLinea(grupo, tipo as TipoImpuesto, true));
    return grupo;
  }

  private aplicarModoLinea(grupo: FormGroup, tipo: TipoImpuesto, cambioDeTipo = false): void {
    const alicuota = grupo.get('alicuota')!;
    const modo = modoAlicuota(tipo);
    if (modo === 'ninguna') {
      alicuota.setValue(null, { emitEvent: false });
      alicuota.clearValidators();
      alicuota.disable({ emitEvent: false });
    } else {
      if (alicuota.disabled && this.puedeEditarLineas) alicuota.enable({ emitEvent: false });
      if (modo === 'select') {
        // Una alícuota tipeada para otro impuesto no vale para el IVA: se elige.
        if (cambioDeTipo && !ALICUOTAS_IVA.includes(alicuota.value)) alicuota.setValue(null, { emitEvent: false });
        alicuota.setValidators(Validators.required);
      } else {
        alicuota.clearValidators();
      }
    }
    alicuota.updateValueAndValidity({ emitEvent: false });
    if (!llevaDetalle(tipo)) grupo.get('detalle')!.setValue('', { emitEvent: false });
  }

  /** Letra, punto de venta y número según el tipo (reglas de B4a). */
  private aplicarReglasIdentificacion(tipo: TipoComprobanteExterno): void {
    const reglas = reglasIdentificacion(tipo);
    const letra = this.form.get('letra')!;
    const puntoVenta = this.form.get('puntoVenta')!;
    const numero = this.form.get('numero')!;

    if (reglas.letra === 'prohibida') {
      letra.setValue(null, { emitEvent: false });
      letra.disable({ emitEvent: false });
    } else if (!this.soloVista) {
      letra.enable({ emitEvent: false });
    }
    letra.setValidators(reglas.letra === 'obligatoria' ? Validators.required : null);

    const soloDigitos = (largo: number): ValidatorFn[] =>
      [Validators.required, Validators.pattern(new RegExp(`^\\d{1,${largo}}$`))];
    puntoVenta.setValidators(reglas.numeroObligatorio ? soloDigitos(LARGO_PUNTO_VENTA) : Validators.maxLength(30));
    numero.setValidators(reglas.numeroObligatorio ? soloDigitos(LARGO_NUMERO_COMPROBANTE) : Validators.maxLength(30));

    [letra, puntoVenta, numero].forEach(c => c.updateValueAndValidity({ emitEvent: false }));
    this.form.updateValueAndValidity({ emitEvent: false });
  }

  /** Reglas de identificación, y el sentido propuesto (PE-14: la nota de
   *  crédito va con el opuesto al habitual). Con importes aplicados el sentido
   *  está bloqueado y no se toca. */
  private alCambiarTipo(tipo: TipoComprobanteExterno): void {
    this.aplicarReglasIdentificacion(tipo);
    const sentido = this.form.get('sentido')!;
    if (sentido.enabled) sentido.setValue(sentidoPropuesto(tipo, this.tipoAnterior, sentido.value), { emitEvent: false });
    this.tipoAnterior = tipo;
  }

  private alCambiarFecha(fecha: string): void {
    const periodo = this.form.get('periodo')!;
    periodo.setValue(periodoPropuesto(fecha, this.fechaAnterior, periodo.value), { emitEvent: false });
    this.fechaAnterior = fecha;
  }

  /** Precarga desde el proveedor elegido. Sólo ante un cambio del usuario: al
   *  abrir una edición no se pisa nada (los snapshots no se refrescan). */
  private alElegirEntidad(id: string): void {
    const p = this.proveedorExternoService.getProveedorExternoPorId(id);
    if (!p) return;
    const d = defaultsDeEntidad(p, this.categoriaComprobanteService.getCategoriasActivas().map(c => c.idCategoria));
    this.form.patchValue({
      razonSocial: d.razonSocial,
      cuit: d.cuit,
      idCategoria: d.idCategoria || this.form.get('idCategoria')!.value,
      naturaleza: d.naturaleza,
    }, { emitEvent: false });
  }

  /** Activos, más el propio del comprobante con su snapshot (aunque esté
   *  inactivo o se haya renombrado). */
  private armarProveedores(): void {
    const propio = this.comprobante?.entidad;
    const opciones: Opcion[] = this.proveedorExternoService.getProveedoresExternosActuales()
      .filter(p => p.activo && p.idProveedorExterno !== propio?.id)
      .map(p => ({ id: p.idProveedorExterno, etiqueta: p.nombreComercial }));
    if (propio) opciones.push({ id: propio.id, etiqueta: propio.nombreComercial });
    this.proveedores = opciones.sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
  }

  private armarCategorias(): void {
    const c = this.comprobante;
    const opciones: Opcion[] = this.categoriaComprobanteService.getCategoriasActivas()
      .filter(x => x.idCategoria !== c?.idCategoria)
      .map((x: ConIdType<CategoriaComprobante>) => ({ id: x.idCategoria, etiqueta: x.nombre }));
    if (c) opciones.push({ id: c.idCategoria, etiqueta: c.categoria });
    this.categorias = opciones.sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
  }

  /** Todos los vehículos en memoria, por dominio; el del comprobante con su
   *  snapshot si ya no está (dado de baja). */
  private armarVehiculos(): void {
    const opciones: Opcion[] = this.choferService.getVehiculosActuales()
      .map(v => ({ id: v.idVehiculo, etiqueta: v.dominio }));
    const c = this.comprobante;
    if (c?.idVehiculo && !opciones.some(o => o.id === c.idVehiculo)) {
      opciones.push({ id: c.idVehiculo, etiqueta: `${c.vehiculo} (dado de baja)` });
    } else if (c?.idVehiculo) {
      opciones.forEach(o => { if (o.id === c.idVehiculo) o.etiqueta = c.vehiculo; });
    }
    this.vehiculos = opciones.sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
  }

  private error(msj: string): void {
    Swal.fire({ icon: 'error', text: msj });
  }
}
