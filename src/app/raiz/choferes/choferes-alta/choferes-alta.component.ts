import { Component, Input, OnInit } from "@angular/core";
import { FormBuilder, Validators } from "@angular/forms";
import { NgbActiveModal, NgbModal } from "@ng-bootstrap/ng-bootstrap";
import { Categoria, Chofer, Vehiculo } from "src/app/interfaces/chofer";
import { Proveedor } from "src/app/interfaces/proveedor";
import { CategoriaTarifa } from "src/app/interfaces/tarifa-gral-cliente";
import Swal from "sweetalert2";
import { ModalVehiculoComponent } from "../modal-vehiculo/modal-vehiculo.component";
import { ValidarService } from "src/app/servicios/validar/validar.service";
import { ConIdType } from "src/app/interfaces/conId";
import { Subject, takeUntil } from "rxjs";
import { DomicilioService } from "src/app/servicios/domicilio/domicilio.service";
import {
  ChoferFormData,
} from "src/app/servicios/choferes/chofer-factory.service";
import { ChoferService } from "src/app/servicios/choferes/chofer.service";
import {
  ContratacionChofer,
  AsignacionVehiculo,
} from "src/app/interfaces/chofer";
import { ProveedorService } from "src/app/servicios/proveedores/proveedor.service";
import { RefTarifaHabilitada, nivelesHabilitados } from "src/app/interfaces/tarifa-habilitada";
import { FECHA_NAC_MINIMA, normalizarFechaNacimiento } from "src/app/shared/utils/fecha-nacimiento.util";
import { hoyNegocio } from "src/app/shared/utils/fecha.util";
import { PerfilesFacturacionArray, PerfilesFacturacionComponent } from "src/app/shared/perfiles-facturacion/perfiles-facturacion.component";

@Component({
  selector: "app-choferes-alta",
  templateUrl: "./choferes-alta.component.html",
  styleUrls: ["./choferes-alta.component.scss"],
  standalone: false,
})
export class ChoferesAltaComponent implements OnInit {
  @Input() fromParent: any;

  componente!: string;
  form: any;
  jornadaForm: any;
  vehiculoForm: any;
  seguimientoForm: any;
  adicionalForm: any;
  categoriasForm: any;
  chofer!: ConIdType<Chofer>;
  soloVista: boolean = false;
  edicion: boolean = false;
  seguimiento: boolean = false;
  tipoCombustible!: string;
  tarjetaCombustible!: boolean;
  vehiculo!: Vehiculo;

  legajo!: any;
  refrigeracion!: boolean;
  $proveedores!: Proveedor[];
  proveedorSeleccionado!: Proveedor[];
  contratacion!: ContratacionChofer;
  editForm: any;
  publicidad!: boolean;
  categorias: Categoria[] = [];
  categoriaSeleccionada: CategoriaTarifa | null = null;
  vehiculos: ConIdType<Vehiculo>[] = [];
  //satelital!: SeguimientoSatelital | boolean;
  formTipoTarifa!: any;
  private destroy$ = new Subject<void>();
  $provincias: any;
  $provinciaSeleccionada: string = "";
  $municipios!: any;
  $municipioSeleccionado: string = "";
  $localidades!: any;
  $localidadSeleccionada: string = "";
  direccionCompleta = {
    provincia: "",
    municipio: "",
    localidad: "",
    domicilio: "",
  };
  condFiscal: string = "";
  cargando: boolean = false;

  constructor(
    private fb: FormBuilder,
    public activeModal: NgbActiveModal,
    private modalService: NgbModal,
    private domicilioServ: DomicilioService,
    private choferService: ChoferService,
    private proveedorService: ProveedorService,
  ) {
    this.form = this.fb.group({
      //formulario para el perfil
      nombre: ["", [Validators.required, Validators.maxLength(30)]],
      apellido: ["", [Validators.required, Validators.maxLength(30)]],
      cuit: [
        "",
        [
          Validators.required,
          Validators.minLength(13),
          Validators.maxLength(13), // Ajustado para incluir los guiones
          ValidarService.cuitFormato,
          ValidarService.cuitDigitoVerificador,
        ],
      ],
      fechaNac: ["", [Validators.required, ValidarService.fechaNacimientoValida]],
      email: ["", [Validators.email]],
      celularContacto: [
        "",
        [
          Validators.required,
          Validators.minLength(10),
          Validators.maxLength(10),
        ],
      ],
      celularEmergencia: [
        "",
        [Validators.minLength(10), Validators.maxLength(10)],
      ],
      contactoEmergencia: ["", [Validators.maxLength(60)]],
      direccion: ["", [Validators.required, Validators.maxLength(50)]],
      perfilesFacturacion: PerfilesFacturacionComponent.crearArray(),
    });

    this.vehiculoForm = this.fb.group({
      dominio: [
        "",
        [Validators.required, Validators.minLength(6), Validators.maxLength(8)],
      ],
      marca: ["", [Validators.required, Validators.maxLength(50)]],
      modelo: ["", [Validators.required, Validators.maxLength(30)]],
    });

    this.seguimientoForm = this.fb.group({
      proveedor: ["", [Validators.required, Validators.maxLength(30)]],
      marcaGps: ["", [Validators.required, Validators.maxLength(30)]],
    });

    this.categoriasForm = this.fb.group({
      categorias: this.fb.array([]),
    });
    // Alta: nada tildado por defecto — el usuario elige explícitamente.
    this.formTipoTarifa = this.fb.group({
      general: [false],
      especial: [false],
      eventual: [false],
    });
  }

  /** Frente tipos de factura (B3): el FormArray vive dentro de `form`, así
   *  `form.disable()` en modo vista también lo deshabilita. */
  get perfilesFacturacion(): PerfilesFacturacionArray {
    return this.form.get("perfilesFacturacion") as PerfilesFacturacionArray;
  }

  ngOnInit(): void {
    console.log("1)", this.fromParent);
    this.componente = "choferes";
    let choferOriginal = this.fromParent?.item;
    this.chofer = structuredClone(choferOriginal);
    if (this.fromParent.modo !== "alta") this.getVehiculos();
    this.proveedorService.proveedores$
      .pipe(takeUntil(this.destroy$)) // Detener la suscripción cuando sea necesario
      .subscribe((data) => {
        this.$proveedores = data;
        this.$proveedores = this.$proveedores.sort((a, b) =>
          a.razonSocial.localeCompare(b.razonSocial),
        ); // Ordena por el nombre del chofer
        console.log("aca proveedores: ", this.$proveedores);
      });

    if (this.fromParent.modo === "vista") {
      this.soloVista = true;
      this.armarForm();
      this.form.disable();
      this.formTipoTarifa.disable();
    } else if (this.fromParent.modo === "edicion") {
      this.soloVista = false;
      this.armarForm();
    } else {
      this.soloVista = false;
    }

    this.domicilioServ.getProvincias().subscribe({
      next: (data) => {
        this.$provincias = data.provincias; // Asume que la respuesta tiene un atributo `provincias`.
        //console.log(this.$provincias);
      },
      error: (error) => {
        //console.error('Error al obtener provincias:', error);
      },
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  getVehiculos() {
    console.log("chofer: ", this.chofer);

    this.choferService
      .getVehiculosPorChofer(this.chofer.id)
      .pipe(takeUntil(this.destroy$)) // Detener la suscripción cuando sea necesario
      .subscribe((data) => {
        this.vehiculos = data;
      });
  }

  /** Tildar 'eventual' destilda y deshabilita los otros 3 (excluyente). */
  onEventualChange(checked: boolean): void {
    if (checked) {
      this.formTipoTarifa.patchValue(
        { general: false, especial: false, eventual: true },
        { emitEvent: false },
      );
    }
    this.actualizarDisabledTarifa();
  }

  /** Tildar cualquiera de los otros 3 deshabilita 'eventual' mientras haya alguno activo. */
  onOtraTarifaChange(): void {
    this.actualizarDisabledTarifa();
  }

  /** Aplica la regla "eventual excluyente" al estado enabled/disabled de los 4 switches,
   *  según el valor actual del form. Reusado por onEventualChange/onOtraTarifaChange/armarForm().
   *  Solo tiene sentido para chofer directo — de proveedor el form entero queda disabled aparte. */
  private actualizarDisabledTarifa(): void {
    const v = this.formTipoTarifa.getRawValue();
    if (v.eventual) {
      this.formTipoTarifa.get('general')!.disable({ emitEvent: false });
      this.formTipoTarifa.get('especial')!.disable({ emitEvent: false });
      this.formTipoTarifa.get('eventual')!.enable({ emitEvent: false });
    } else {
      this.formTipoTarifa.get('general')!.enable({ emitEvent: false });
      this.formTipoTarifa.get('especial')!.enable({ emitEvent: false });
      const algunaActiva = v.general || v.especial;
      const eventualControl = this.formTipoTarifa.get('eventual')!;
      algunaActiva ? eventualControl.disable({ emitEvent: false }) : eventualControl.enable({ emitEvent: false });
    }
  }

  getTarifasHabilitadas(): RefTarifaHabilitada[] {
    const v = this.formTipoTarifa.getRawValue();
    if (v.eventual) return [{ nivel: 'eventual' }];
    const lista: RefTarifaHabilitada[] = [];
    if (v.general) lista.push({ nivel: 'general' });
    if (v.especial) lista.push({ nivel: 'especial' });
    return lista;
  }

  armarForm() {
    this.contratacion = this.chofer.contratacion;
    this.form.patchValue({
      nombre: this.chofer.datosPersonales.nombre,
      apellido: this.chofer.datosPersonales.apellido,
      cuit: this.formatCuit(this.chofer.datosPersonales.cuit),
      // FI1c: un Timestamp guardado no se puede mostrar en un input de fecha
      // y, sin tocar el campo, se volvía a guardar tal cual.
      fechaNac: normalizarFechaNacimiento(this.chofer.datosPersonales.fechaNac).fecha ?? "",
      email: this.chofer.datosPersonales.email,
      celularContacto: this.chofer.datosPersonales.celularContacto,
      celularEmergencia: this.chofer.datosPersonales.celularEmergencia,
      contactoEmergencia: this.chofer.datosPersonales.contactoEmergencia,
      direccion: this.chofer.datosPersonales.direccion.domicilio,
    });
    PerfilesFacturacionComponent.cargar(this.perfilesFacturacion, this.chofer.perfilesFacturacion);
    if (this.chofer.contratacion.tipo === "directo") {
      const nivelesChofer = nivelesHabilitados(this.chofer.tarifasHabilitadas);
      this.formTipoTarifa.patchValue({
        general: nivelesChofer.includes('general'),
        especial: nivelesChofer.includes('especial'),
        eventual: nivelesChofer.includes('eventual'),
      });
      this.actualizarDisabledTarifa();
    } else {
      // Chofer de proveedor: hereda la tarifa, el selector no aplica.
      this.formTipoTarifa.disable();
    }
    this.$provinciaSeleccionada =
      this.chofer.datosPersonales.direccion.provincia;
    this.$municipioSeleccionado =
      this.chofer.datosPersonales.direccion.municipio;
    this.$localidadSeleccionada =
      this.chofer.datosPersonales.direccion.localidad;
    this.condFiscal = this.chofer.condFiscal;
    this.armarVehiculoForm();
  }

  armarVehiculoForm(): void {
    if (this.chofer.contratacion.tipo === "directo") {
      this.choferService
        .getVehiculosPorChofer(this.chofer.id)
        .pipe(takeUntil(this.destroy$))
        .subscribe((vehiculos) => {
          this.vehiculos = vehiculos;
        });
    }
  }

  onSubmit() {
    if (this.contratacion === undefined) {
      return this.mensajesError("Debe seleccionar el tipo de contratación");
    }
    if (this.contratacion.tipo === "directo" && this.vehiculos.length === 0) {
      return this.mensajesError(
        "Debe asignarle al menos un vehículo al chofer directo",
      );
    }
    if (
      this.$provinciaSeleccionada === "" ||
      this.$municipioSeleccionado === "" ||
      this.$localidadSeleccionada === ""
    ) {
      return this.mensajesError("Debe completar el domicilio");
    }
    if (this.condFiscal === "") {
      return this.mensajesError("Debe seleccionar una condición fiscal");
    }
    if (
      this.contratacion.tipo === "directo" &&
      this.getTarifasHabilitadas().length === 0
    ) {
      return this.mensajesError("Debe habilitar al menos un tipo de tarifa");
    }
    if (this.form.valid) {
      if (this.fromParent.modo !== "edicion") {
        const cuitIngresado = Number(this.form.value.cuit.replace(/-/g, ""));
        const choferExistente =
          this.choferService.verificarCuitDuplicado(cuitIngresado);
        if (choferExistente) {
          Swal.fire({
            icon: "warning",
            title: "CUIT duplicado",
            text: `El CUIT ingresado ya está asignado a ${choferExistente.datosPersonales.apellido} ${choferExistente.datosPersonales.nombre}.`,
          });
          return;
        }
      }
      this.cargando = true;
      this.addItem();
    } else {
      this.perfilesFacturacion.markAllAsTouched();
      this.mensajesError("Error en el formulario");
    }
  }

  private armarDatosChofer(): ChoferFormData {
    // Chofer de proveedor: hereda la tarifa del proveedor, no tiene switches propios.
    const tarifasHabilitadas = this.contratacion.tipo === "proveedor"
      ? null
      : this.getTarifasHabilitadas();
    return {
      nombre: this.form.value.nombre,
      apellido: this.form.value.apellido,
      cuit: this.form.value.cuit,
      fechaNac: this.form.value.fechaNac,
      email: this.form.value.email,
      celularContacto: this.form.value.celularContacto,
      celularEmergencia: this.form.value.celularEmergencia,
      contactoEmergencia: this.form.value.contactoEmergencia,
      provincia: this.$provinciaSeleccionada,
      municipio: this.$municipioSeleccionado,
      localidad: this.$localidadSeleccionada,
      domicilio: this.form.value.direccion,
      condFiscal: this.condFiscal,
      contratacion: this.contratacion,
      tarifasHabilitadas,
      perfilesFacturacion: PerfilesFacturacionComponent.valores(this.perfilesFacturacion),
    };
  }

  addItem(): void {
    const data = this.armarDatosChofer();

    if (this.fromParent.modo === "edicion") {
      Swal.fire({
        title: "¿Confirmar los cambios del Chofer?",
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#3085d6",
        cancelButtonColor: "#d33",
        confirmButtonText: "Confirmar",
        cancelButtonText: "Cancelar",
      }).then((result) => {
        if (result.isConfirmed) {
          this.choferService
            .editarChofer(this.chofer, data, this.vehiculos)
            .then(() => {
              this.cargando = false;
              Swal.fire("Confirmado", "Cambios guardados", "success").then(
                () => {
                  this.activeModal.close();
                },
              );
            })
            .catch((e) => {
              this.cargando = false;
              Swal.fire(
                "Error",
                `No se pudieron guardar los cambios: ${e.message}`,
                "error",
              );
            });
        }
      });
    } else {
      Swal.fire({
        title: "¿Confirmar el alta del Chofer?",
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#3085d6",
        cancelButtonColor: "#d33",
        confirmButtonText: "Confirmar",
        cancelButtonText: "Cancelar",
      }).then((result) => {
        if (result.isConfirmed) {
          this.choferService
            .altaChofer(data, this.vehiculos)
            .then(() => {
              this.cargando = true;
              Swal.fire("Confirmado", "Alta exitosa", "success").then(() => {
                this.cargando = false;
                this.activeModal.close();
              });
            })
            .catch((e) => {
              this.cargando = false;
              Swal.fire(
                "Error",
                `No se pudo completar el alta: ${e.message}`,
                "error",
              );
            });
        }
      });
    }
  }

  changeProveedor(e: any): void {
    const valor = e.target.value;
    if (valor === "directo") {
      this.contratacion = { tipo: "directo" };
      this.actualizarDisabledTarifa();
    } else {
      this.contratacion = { tipo: "proveedor", idProveedor: valor };
      this.vehiculos = [];
      this.formTipoTarifa.disable();
    }
  }

  changeCondFiscal(e: any) {
    this.condFiscal = e.target.value;
    console.log("this.condFiscal: ", this.condFiscal);
  }

  getProveedor(idProveedor: string): string {
    const proveedor = this.$proveedores.find(
      (p) => String(p.idProveedor) === idProveedor,
    );
    return proveedor ? proveedor.razonSocial : "";
  }

  changeTipoCombustible(e: any) {
    this.tipoCombustible = e.target.value;
  }

  changeTarjetaombustible(e: any) {
    if (e.target.value === "si") {
      this.tarjetaCombustible = true;
    } else {
      this.tarjetaCombustible = false;
    }
  }

  changePublicidad(e: any) {
    if (e.target.value === "si") {
      this.publicidad = true;
    } else {
      this.publicidad = false;
    }
  }

  seguimientoSatelital(e: any) {
    switch (e.target.value) {
      case "si": {
        this.seguimiento = true;
        break;
      }
      case "no": {
        this.seguimiento = false;
        break;
      }
      default: {
        break;
      }
    }
  }

  validarPatente() {
    let patenteValida = this.vehiculoForm.validarPatente(
      this.editForm.value.patente,
    );

    if (patenteValida) {
      // //console.log()('es una patente valida');
      //this.validarTarifa()
    } else {
      //console.log()('no es una patente valida');
    }
  }

  openModal(): void {
    const modalRef = this.modalService.open(ModalVehiculoComponent, {
      windowClass: "myCustomModalClass",
      centered: true,
      size: "sm",
    });
    const asignadoA: AsignacionVehiculo =
      this.contratacion?.tipo === "directo"
        ? { tipo: "chofer", idChofer: this.chofer?.id ?? "" }
        : {
            tipo: "proveedor",
            idProveedor: (
              this.contratacion as { tipo: "proveedor"; idProveedor: string }
            ).idProveedor,
          };
    modalRef.componentInstance.asignadoA = asignadoA;
    modalRef.result.then(
      (result) => {
        if (result !== undefined) {
          this.vehiculos.push(result);
        }
      },
      () => {},
    );
  }

  eliminarVehiculo(indice: number) {
    this.vehiculos.splice(indice, 1);
    console.log(this.vehiculos);
  }

  editarVehiculo(i: number) {
    let vehiculo = this.vehiculos[i];
    this.abrirModalEdicion(vehiculo, i);
  }

  abrirModalEdicion(vehiculo: Vehiculo, indice: number): void {
    const modalRef = this.modalService.open(ModalVehiculoComponent, {
      windowClass: "myCustomModalClass",
      centered: true,
      size: "sm",
    });
    modalRef.componentInstance.fromParent = vehiculo;
    modalRef.componentInstance.asignadoA = vehiculo.asignadoA;
    modalRef.result.then(
      (result) => {
        if (result !== undefined) {
          this.vehiculos[indice] = result;
        }
      },
      () => {},
    );
  }

  /** Límites del selector de fecha de nacimiento (FI1c). */
  readonly fechaNacMinima = FECHA_NAC_MINIMA;
  readonly fechaNacMaxima = hoyNegocio();

  hasError(controlName: string, errorName: string): boolean {
    const control = this.form.get(controlName);
    return control?.hasError(errorName) && control.touched;
  }

  mensajesError(msj: string) {
    Swal.fire({
      icon: "error",
      //title: "Oops...",
      text: `${msj}`,
      //footer: `${msj}`
    });
  }

  formatCuit(cuitNumber: number | string): string {
    // Convertir el número a string, si no lo es
    const cuitString = cuitNumber.toString();

    // Validar que tiene exactamente 11 dígitos
    if (cuitString.length !== 11 || isNaN(Number(cuitString))) {
      throw new Error("El CUIT debe ser un número de 11 dígitos");
    }

    // Insertar los guiones en las posiciones correctas
    return `${cuitString.slice(0, 2)}-${cuitString.slice(2, 10)}-${cuitString.slice(10)}`;
  }

  selectProvincia(e: any) {
    console.log(e.target.value);
    this.$municipioSeleccionado = "";
    this.$localidadSeleccionada = "";
    this.$provinciaSeleccionada = e.target.value;
    this.cargarMunicipios();
  }

  cargarMunicipios(): void {
    if (this.$provinciaSeleccionada) {
      this.domicilioServ.getMunicipios(this.$provinciaSeleccionada).subscribe({
        next: (data) => {
          this.$municipios = data.municipios;
          console.log(this.$municipios);
        },
        error: (error) => {
          console.error("Error al obtener municipios:", error);
        },
      });
    }
  }

  selectMunicipio(e: any) {
    console.log(e.target.value);
    this.$localidadSeleccionada = "";
    this.$municipioSeleccionado = e.target.value;
    this.cargarLocalidades();
  }

  cargarLocalidades(): void {
    if (this.$municipioSeleccionado) {
      this.domicilioServ
        .getLocalidades(
          this.$municipioSeleccionado,
          this.$provinciaSeleccionada,
        )
        .subscribe({
          next: (data) => {
            this.$localidades = data.localidades;
            console.log(this.$localidades);
          },
          error: (error) => {
            console.error("Error al obtener localidades:", error);
          },
        });
    }
  }

  selectLocalidad(e: any) {
    console.log(e.target.value);
    this.$localidadSeleccionada = e.target.value;
  }
}
