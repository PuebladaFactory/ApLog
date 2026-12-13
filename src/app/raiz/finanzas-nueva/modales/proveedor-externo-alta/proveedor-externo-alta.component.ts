import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, takeUntil } from 'rxjs';
import Swal from 'sweetalert2';
import { CategoriaComprobante } from 'src/app/interfaces/categoria-comprobante';
import { ConIdType } from 'src/app/interfaces/conId';
import { CondicionIvaContraparte } from 'src/app/interfaces/configuracion-empresa';
import {
  ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO, PeriodicidadProveedorExterno, ProveedorExterno,
} from 'src/app/interfaces/proveedor-externo';
import { CategoriaComprobanteService } from 'src/app/servicios/categoria-comprobante/categoria-comprobante.service';
import { DomicilioService } from 'src/app/servicios/domicilio/domicilio.service';
import { ProveedorExternoFormData } from 'src/app/servicios/proveedores-externos/proveedor-externo-factory.service';
import { ProveedorExternoService } from 'src/app/servicios/proveedores-externos/proveedor-externo.service';
import { ValidarService } from 'src/app/servicios/validar/validar.service';
import { CONDICIONES_IVA_CONTRAPARTE, ETIQUETA_CONDICION_IVA, formatearCuit } from 'src/app/shared/utils/datos-empresa.util';

/** Alta / edición / vista de un proveedor externo (frente comprobantes y
 *  pagos a proveedores externos, B3). Molde: VendedorAltaComponent. El
 *  combo de categoría se alimenta de CategoriaComprobanteService (lo arrancó
 *  la pantalla que abre el modal). La validación de negocio (CUIT con dígito
 *  verificador, categoría activa, CUIT repetido) la hacen el factory y el
 *  servicio; el form valida formato.
 *
 *  Dirección: los tres selects encadenados de las otras entidades
 *  (DomicilioService, API Georef de datos.gob.ar), una sola dirección y toda
 *  opcional (puede quedar parcial). CUIT opcional. */
@Component({
  selector: 'app-proveedor-externo-alta',
  standalone: false,
  templateUrl: './proveedor-externo-alta.component.html',
  styleUrl: './proveedor-externo-alta.component.scss',
})
export class ProveedorExternoAltaComponent implements OnInit, OnDestroy {

  @Input() fromParent!: { modo: 'alta' | 'edicion' | 'vista'; item: ConIdType<ProveedorExterno> | null };

  modo: 'alta' | 'edicion' | 'vista' = 'alta';
  proveedor: ConIdType<ProveedorExterno> | null = null;
  soloVista = false;
  guardando = false;

  form: FormGroup;
  categorias: ConIdType<CategoriaComprobante>[] = [];

  // Dirección (selects encadenados, mismo patrón que ClienteAltaComponent).
  provincias: { id: string; nombre: string }[] = [];
  municipios: { id: string; nombre: string }[] = [];
  localidades: { id: string; nombre: string }[] = [];
  provincia = '';
  municipio = '';
  localidad = '';

  readonly condicionesIva: [CondicionIvaContraparte, string][] =
    CONDICIONES_IVA_CONTRAPARTE.map(c => [c, ETIQUETA_CONDICION_IVA[c]]);
  readonly periodicidades: [PeriodicidadProveedorExterno, string][] =
    (Object.keys(ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO) as PeriodicidadProveedorExterno[])
      .map(k => [k, ETIQUETA_PERIODICIDAD_PROVEEDOR_EXTERNO[k]]);

  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    public activeModal: NgbActiveModal,
    private proveedorExternoService: ProveedorExternoService,
    private categoriaComprobanteService: CategoriaComprobanteService,
    private domicilioServ: DomicilioService,
  ) {
    this.form = this.fb.group({
      nombreComercial: ['', [Validators.required, Validators.maxLength(60)]],
      razonSocial: ['', [Validators.required, Validators.maxLength(80)]],
      cuit: ['', ProveedorExternoAltaComponent.cuitOpcional],
      condicionIva: ['responsable_inscripto', Validators.required],
      idCategoria: ['', Validators.required],
      periodicidad: ['mensual', Validators.required],
      domicilio: ['', Validators.maxLength(120)],   // calle y número: el `domicilio` de la Direccion
      telefono: ['', Validators.maxLength(30)],
      email: ['', [Validators.email, Validators.maxLength(80)]],
      contacto: ['', Validators.maxLength(60)],
      observaciones: ['', Validators.maxLength(500)],
    });
  }

  ngOnInit(): void {
    this.modo = this.fromParent?.modo ?? 'alta';
    this.proveedor = this.fromParent?.item ?? null;
    this.soloVista = this.modo === 'vista';

    if (this.proveedor) {
      const p = this.proveedor;
      this.form.patchValue({
        nombreComercial: p.nombreComercial,
        razonSocial: p.razonSocial,
        cuit: p.cuit !== null ? formatearCuit(p.cuit) : '',
        condicionIva: p.condicionIva,
        idCategoria: p.idCategoria,
        periodicidad: p.periodicidad,
        domicilio: p.direccion?.domicilio ?? '',
        telefono: p.telefono,
        email: p.email,
        contacto: p.contacto,
        observaciones: p.observaciones,
      });
    }
    if (this.soloVista) this.form.disable();

    this.provincia = this.proveedor?.direccion?.provincia ?? '';
    this.municipio = this.proveedor?.direccion?.municipio ?? '';
    this.localidad = this.proveedor?.direccion?.localidad ?? '';
    if (!this.soloVista) {
      this.domicilioServ.getProvincias().subscribe({
        next: data => { this.provincias = data.provincias; },
        error: error => { console.error('Error al obtener provincias:', error); },
      });
      // En edición, las listas de lo ya cargado, para poder cambiar sólo lo de abajo.
      this.cargarMunicipios();
      this.cargarLocalidades();
    }

    // Activas, más la del proveedor si está desactivada (se conserva al editar).
    this.categoriaComprobanteService.categorias$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        const activas = this.categoriaComprobanteService.getCategoriasActivas();
        const propia = this.proveedor
          ? this.categoriaComprobanteService.getCategoriaPorId(this.proveedor.idCategoria)
          : undefined;
        this.categorias = propia && !propia.activa ? [...activas, propia] : activas;
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get titulo(): string {
    return this.modo === 'alta' ? 'Alta de proveedor externo'
      : this.modo === 'edicion' ? 'Edición de proveedor externo' : 'Proveedor externo';
  }

  /** En vista, la categoría congelada en el proveedor (aunque se haya
   *  renombrado o desactivado después). */
  get categoriaGuardada(): string {
    return this.proveedor?.categoria ?? '';
  }

  /** CUIT opcional: vacío es válido; si hay algo, formato xx-xxxxxxxx-x y,
   *  si el usuario lo tocó, el dígito verificador. El factory lo vuelve a
   *  validar entero. */
  static cuitOpcional(control: AbstractControl): ValidationErrors | null {
    return control.value
      ? ValidarService.cuitFormato(control) ?? ValidarService.cuitDigitoVerificador(control)
      : null;
  }

  // ── Dirección ───────────────────────────────────────────────────

  selectProvincia(e: Event): void {
    this.provincia = (e.target as HTMLSelectElement).value;
    this.municipio = '';
    this.localidad = '';
    this.municipios = [];
    this.localidades = [];
    this.cargarMunicipios();
  }

  selectMunicipio(e: Event): void {
    this.municipio = (e.target as HTMLSelectElement).value;
    this.localidad = '';
    this.localidades = [];
    this.cargarLocalidades();
  }

  selectLocalidad(e: Event): void {
    this.localidad = (e.target as HTMLSelectElement).value;
  }

  private cargarMunicipios(): void {
    if (!this.provincia) return;
    this.domicilioServ.getMunicipios(this.provincia).subscribe({
      next: data => { this.municipios = data.municipios; },
      error: error => { console.error('Error al obtener municipios:', error); },
    });
  }

  private cargarLocalidades(): void {
    if (!this.municipio) return;
    this.domicilioServ.getLocalidades(this.municipio, this.provincia).subscribe({
      next: data => { this.localidades = data.localidades; },
      error: error => { console.error('Error al obtener localidades:', error); },
    });
  }

  hasError(control: string, error: string): boolean {
    const c = this.form.get(control);
    return !!c && c.hasError(error) && (c.touched || c.dirty);
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return this.error('Revisá los datos del proveedor externo.');
    }
    const confirmacion = await Swal.fire({
      title: `¿Confirmás ${this.modo === 'alta' ? 'el alta' : 'la edición'} del proveedor externo?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Confirmar',
      cancelButtonText: 'Cancelar',
    });
    if (!confirmacion.isConfirmed) return;

    const { domicilio, ...resto } = this.form.getRawValue();
    const datos: ProveedorExternoFormData = {
      ...resto,
      direccion: { provincia: this.provincia, municipio: this.municipio, localidad: this.localidad, domicilio },
    };
    this.guardando = true;
    try {
      if (this.modo === 'alta') {
        await this.proveedorExternoService.altaProveedorExterno(datos);
      } else {
        await this.proveedorExternoService.editarProveedorExterno(this.proveedor!.idProveedorExterno, datos);
      }
      this.guardando = false;
      await Swal.fire('Confirmado', `${this.modo === 'alta' ? 'Alta' : 'Edición'} del proveedor externo registrada.`, 'success');
      this.activeModal.close(true);
    } catch (e: any) {
      this.guardando = false;
      this.error(e?.message ?? String(e));
    }
  }

  private error(msj: string): void {
    Swal.fire({ icon: 'error', text: msj });
  }
}
