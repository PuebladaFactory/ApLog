import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { AbstractControl, FormArray, FormBuilder, FormGroup, ValidatorFn, Validators } from '@angular/forms';
import Swal from 'sweetalert2';
import { ConIdType } from 'src/app/interfaces/conId';
import { MetadataAumento, Seccion } from 'src/app/interfaces/tarifa';
import { CategoriaEspecial, TarifaEspecial } from 'src/app/interfaces/tarifa-especial';
import { TarifaEspecialFormData } from 'src/app/servicios/tarifario/tarifa-especial-factory.service';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';
import { minimaVigenciaNueva, rechazoVigenciaNueva, vigenciaPrecargada } from 'src/app/shared/utils/vigencia-tarifa.util';
import { hoyNegocio } from 'src/app/shared/utils/fecha.util';

type ModoAumento = 'unico' | 'manual';
type TipoRedondeo = 'unidad' | 'decena' | 'centena' | 'miles';

@Component({
  selector: 'app-tarifa-especial-aumento',
  templateUrl: './tarifa-especial-aumento.component.html',
  styleUrls: ['./tarifa-especial-aumento.component.scss'],
  standalone: false,
})
export class TarifaEspecialAumentoComponent implements OnInit {
  @Input() tarifa!: ConIdType<TarifaEspecial>;
  @Input() cargando = false;
  @Output() guardar = new EventEmitter<TarifaEspecialFormData>();
  @Output() cancelar = new EventEmitter<void>();

  form!: FormGroup;
  modo: ModoAumento = 'unico';
  usarRedondeo = true;
  tipoRedondeo: TipoRedondeo = 'unidad';
  puedeEditar = false;
  /** El input de vigenciaDesde (frente vigencia de tarifas, 0.6): lo ve
   *  quien puede versionar, `tarifas.editar` por PermisosService (antes era un
   *  `esRol('dev')` para migración). Lo protege la guarda de fecha: el `min`
   *  y el validador acá, y TarifarioService.versionarEnTransaccion en la
   *  transacción. */
  puedeElegirVigencia = false;
  private seAplicoAumento = false;

  constructor(
    private fb: FormBuilder,
    private permisosService: PermisosService,
  ) {}

  ngOnInit(): void {
    // Escritura de tarifas: una tarifa nueva es 'crear'; editar o aumentar
    // crea la versión nueva y desactiva la anterior (update) en la misma
    // transacción (TarifarioService.versionarEnTransaccion), así que el gesto
    // necesita las dos acciones.
    this.puedeEditar = this.permisosService.puede('tarifas', 'agregar') && this.permisosService.puede('tarifas', 'editar');
    this.puedeElegirVigencia = this.permisosService.puede('tarifas', 'editar');
    this.construirForm();
  }

  get kmActivo(): boolean {
    return this.tarifa.kmDistancia !== null;
  }

  onChangeUsarRedondeo(e: any): void {
    this.usarRedondeo = e.target.checked;
  }

  onChangeTipoRedondeo(e: any): void {
    this.tipoRedondeo = e.target.value;
  }

  get seccionesArray(): FormArray {
    return this.form.get('secciones') as FormArray;
  }

  categoriasDe(si: number): FormArray {
    return this.seccionesArray.at(si).get('categorias') as FormArray;
  }

  invalido(ctrl: AbstractControl | null): boolean {
    return !!ctrl && ctrl.invalid && (ctrl.dirty || ctrl.touched);
  }

  private construirForm(): void {
    this.form = this.fb.group({
      vigenciaDesde: [this.vigenciaInicial(), this.validadorVigencia()],
      porcentajeUnico: [0, [Validators.min(0)]],
      secciones: this.fb.array(this.tarifa.secciones.map(s => this.crearGrupoSeccion(s))),
      nuevoAdicionalAcompaniante: [{ value: this.tarifa.adicionalAcompaniante, disabled: true }, [Validators.min(0)]],
    });
    this.aplicarEstadoModo();
  }

  private crearGrupoSeccion(seccion: Seccion<CategoriaEspecial>): FormGroup {
    return this.fb.group({
      categorias: this.fb.array(seccion.categorias.map(c => this.crearFilaCategoria(c))),
    });
  }

  private crearFilaCategoria(cat: CategoriaEspecial): FormGroup {
    return this.fb.group({
      nuevoValor: [{ value: cat.valor, disabled: true }, [Validators.min(0)]],
      nuevoAdicionalKm: this.fb.group({
        primerSector: [{ value: cat.adicionalKm?.primerSector ?? 0, disabled: true }, [Validators.min(0)]],
        sectoresSiguientes: [{ value: cat.adicionalKm?.sectoresSiguientes ?? 0, disabled: true }, [Validators.min(0)]],
      }),
    });
  }

  cambiarModo(modo: ModoAumento): void {
    this.modo = modo;
    this.aplicarEstadoModo();
  }

  private aplicarEstadoModo(): void {
    const editable = this.modo === 'manual';
    this.forEachControlNuevo(ctrl => this.setDisabled(ctrl, editable));
  }

  private forEachControlNuevo(fn: (ctrl: AbstractControl) => void): void {
    fn(this.form.get('nuevoAdicionalAcompaniante')!);
    this.seccionesArray.controls.forEach((_, si) => {
      this.categoriasDe(si).controls.forEach(catCtrl => {
        fn(catCtrl.get('nuevoValor')!);
        if (this.kmActivo) {
          fn(catCtrl.get('nuevoAdicionalKm.primerSector')!);
          fn(catCtrl.get('nuevoAdicionalKm.sectoresSiguientes')!);
        }
      });
    });
  }

  private setDisabled(ctrl: AbstractControl, activo: boolean): void {
    activo ? ctrl.enable({ emitEvent: false }) : ctrl.disable({ emitEvent: false });
  }

  aplicarAumento(): void {
    if (this.modo === 'manual') return;
    this.seAplicoAumento = true;
    const raw = this.form.getRawValue();
    const factor = 1 + raw.porcentajeUnico / 100;

    this.form.get('nuevoAdicionalAcompaniante')!.setValue(this.calcularValor(this.tarifa.adicionalAcompaniante, factor));

    this.tarifa.secciones.forEach((seccion, si) => {
      seccion.categorias.forEach((cat, ci) => {
        const catCtrl = this.categoriasDe(si).at(ci);
        catCtrl.get('nuevoValor')!.setValue(this.calcularValor(cat.valor, factor));
        if (this.kmActivo) {
          catCtrl.get('nuevoAdicionalKm.primerSector')!.setValue(this.calcularValor(cat.adicionalKm?.primerSector ?? 0, factor));
          catCtrl.get('nuevoAdicionalKm.sectoresSiguientes')!.setValue(this.calcularValor(cat.adicionalKm?.sectoresSiguientes ?? 0, factor));
        }
      });
    });
  }

  private calcularValor(valor: number, factor: number): number {
    const resultado = valor * factor;
    if (!this.usarRedondeo) return Math.round(resultado);
    switch (this.tipoRedondeo) {
      case 'decena': return Math.round(resultado / 10) * 10;
      case 'centena': return Math.round(resultado / 100) * 100;
      case 'miles': return Math.round(resultado / 1000) * 1000;
      default: return Math.round(resultado);
    }
  }

  resetearValores(): void {
    this.construirForm();
  }

  calcularImpactoCategoria(si: number, ci: number): number {
    const cat = this.tarifa.secciones[si].categorias[ci];
    const f = this.categoriasDe(si).at(ci).getRawValue();
    const actual = cat.valor + (this.kmActivo ? (cat.adicionalKm?.primerSector ?? 0) + (cat.adicionalKm?.sectoresSiguientes ?? 0) : 0);
    const nuevo = f.nuevoValor + (this.kmActivo ? f.nuevoAdicionalKm.primerSector + f.nuevoAdicionalKm.sectoresSiguientes : 0);
    return actual ? ((nuevo - actual) / actual) * 100 : 0;
  }

  calcularImpactoTotal(): number {
    let actual = 0, nuevo = 0;
    this.tarifa.secciones.forEach((seccion, si) => {
      seccion.categorias.forEach((cat, ci) => {
        const f = this.categoriasDe(si).at(ci).getRawValue();
        actual += cat.valor + (this.kmActivo ? (cat.adicionalKm?.primerSector ?? 0) + (cat.adicionalKm?.sectoresSiguientes ?? 0) : 0);
        nuevo += f.nuevoValor + (this.kmActivo ? f.nuevoAdicionalKm.primerSector + f.nuevoAdicionalKm.sectoresSiguientes : 0);
      });
    });
    actual += this.tarifa.adicionalAcompaniante;
    nuevo += this.form.getRawValue().nuevoAdicionalAcompaniante;
    return actual ? ((nuevo - actual) / actual) * 100 : 0;
  }

  hayCambios(): boolean {
    const raw = this.form.getRawValue();
    if (raw.nuevoAdicionalAcompaniante !== this.tarifa.adicionalAcompaniante) return true;
    return this.tarifa.secciones.some((seccion, si) =>
      seccion.categorias.some((cat, ci) => {
        const f = raw.secciones[si].categorias[ci];
        if (f.nuevoValor !== cat.valor) return true;
        if (this.kmActivo) {
          if (f.nuevoAdicionalKm.primerSector !== (cat.adicionalKm?.primerSector ?? 0)) return true;
          if (f.nuevoAdicionalKm.sectoresSiguientes !== (cat.adicionalKm?.sectoresSiguientes ?? 0)) return true;
        }
        return false;
      })
    );
  }

  /** Guarda de fecha (frente vigencia de tarifas, decisión 3): con una
   *  versión anterior (`tarifa`), la nueva rige desde el día siguiente a la
   *  suya como mínimo. Cortesía del form: la guarda real es la de
   *  TarifarioService.versionarEnTransaccion, sobre la anterior releída. */
  private validadorVigencia(): ValidatorFn {
    return (ctrl: AbstractControl) => {
      const valor = ctrl.value;
      if (!valor || !this.tarifa) return null;
      const rechazo = rechazoVigenciaNueva(this.tarifa, valor);
      return rechazo ? { vigenciaAnterior: rechazo } : null;
    };
  }

  /** Valor inicial del input: max(hoy, mínima) con una versión anterior, hoy
   *  sin ella (vigenciaPrecargada). Sin el input a la vista, vacío: el
   *  factory pone hoy, como antes. */
  private vigenciaInicial(): string | null {
    return this.puedeElegirVigencia ? vigenciaPrecargada(this.tarifa, hoyNegocio()) : null;
  }

  /** `min` del input de vigenciaDesde: el día siguiente a la anterior. */
  get minVigencia(): string | null {
    return this.tarifa ? minimaVigenciaNueva(this.tarifa) : null;
  }

  async onSubmit(): Promise<void> {
    if (!this.puedeEditar || !this.hayCambios()) return;

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const respuesta = await Swal.fire({
      title: '¿Aplicar el aumento?',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Confirmar',
      cancelButtonText: 'Cancelar',
    });
    if (!respuesta.isConfirmed) return;

    const raw = this.form.getRawValue();

    const secciones: Seccion<CategoriaEspecial>[] = this.tarifa.secciones.map((seccion, si) => ({
      orden: seccion.orden,
      nombre: seccion.nombre,
      categorias: seccion.categorias.map((cat, ci) => {
        const f = raw.secciones[si].categorias[ci];
        return {
          orden: cat.orden,
          nombre: cat.nombre,
          valor: f.nuevoValor,
          ...(this.kmActivo ? {
            adicionalKm: { primerSector: f.nuevoAdicionalKm.primerSector, sectoresSiguientes: f.nuevoAdicionalKm.sectoresSiguientes },
          } : {}),
        };
      }),
    }));

    // metadataAumento: mismo criterio que TarifaAumentoComponent — acá no
    // existe modo 'segmentado' (la categoría especial tiene un solo valor,
    // no cobrar/pagar separados), así que solo hay 'unico'/'manual'. Si se
    // pasó a manual solo para ajustar algún valor puntual después de aplicar
    // el aumento único, se conserva 'unico' en vez de 'manual', con
    // `ajustadoManualmente: true`.
    const modoEfectivo: ModoAumento = this.modo === 'manual' && this.seAplicoAumento ? 'unico' : this.modo;

    const metadataAumento: MetadataAumento = {
      modo: modoEfectivo,
      ...(modoEfectivo === 'unico' ? { porcentajeUnico: raw.porcentajeUnico } : {}),
      redondeo: modoEfectivo !== 'manual' && this.usarRedondeo ? this.tipoRedondeo : null,
      ...(this.modo === 'manual' && this.seAplicoAumento ? { ajustadoManualmente: true } : {}),
    };

    const formData: TarifaEspecialFormData = {
      entidadTipo: this.tarifa.entidadTipo,
      idEntidadDueño: this.tarifa.idEntidadDueño,
      alcance: this.tarifa.alcance,
      nombre: this.tarifa.nombre,
      modoTarifacion: this.tarifa.modoTarifacion,
      kmDistancia: this.tarifa.kmDistancia,
      secciones,
      adicionalAcompaniante: raw.nuevoAdicionalAcompaniante,
      metadataAumento,
      ...(raw.vigenciaDesde ? { vigenciaDesde: raw.vigenciaDesde } : {}),
    };

    // editor emite / padre persiste — el padre llama a
    // TarifaGuardadoService.guardarTarifaEspecial(formData, this.tarifa)
    // (nuevaVersion() ya fuerza entidadTipo/idEntidadDueño/alcance desde la
    // tarifa anterior, mismo criterio que TarifaAumentoComponent).
    this.guardar.emit(formData);
  }

  async onCancelar(): Promise<void> {
    if (this.hayCambios()) {
      const respuesta = await Swal.fire({
        title: 'Hay cambios sin guardar',
        text: 'Si salís ahora vas a perder los cambios realizados.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#3085d6',
        cancelButtonColor: '#d33',
        confirmButtonText: 'Salir sin guardar',
        cancelButtonText: 'Continuar editando',
      });
      if (!respuesta.isConfirmed) return;
    }
    this.cancelar.emit();
  }
}
