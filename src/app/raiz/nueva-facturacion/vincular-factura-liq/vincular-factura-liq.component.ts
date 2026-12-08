import { Component, Input, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import Swal from 'sweetalert2';
import { TIPOS_COMPROBANTE } from 'src/app/constantes/tipos-comprobante';
import { ConId } from 'src/app/interfaces/conId';
import { CondicionIvaContraparte } from 'src/app/interfaces/configuracion-empresa';
import {
  DeclaracionFactura, FacturaVinculada, InformeLiqNuevo, ValidacionFactura,
} from 'src/app/interfaces/informe-liq-nuevo';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { Resultado } from 'src/app/interfaces/resultado';
import { ChoferService } from 'src/app/servicios/choferes/chofer.service';
import { ClienteService } from 'src/app/servicios/clientes/cliente.service';
import { ConfiguracionEmpresaService } from 'src/app/servicios/configuracion/configuracion-empresa.service';
import { FacturaQrService } from 'src/app/servicios/factura-qr/factura-qr.service';
import { InformeLiqConsultaService } from 'src/app/servicios/informes-liq/informe-liq-consulta.service';
import { InformeLiqService } from 'src/app/servicios/informes-liq/informe-liq.service';
import { InformeLiqFactoryService } from 'src/app/servicios/informes-liq/informe-liq-factory.service';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';
import { ProveedorService } from 'src/app/servicios/proveedores/proveedor.service';
import {
  ImpuestosFacturaComponent, LineasImpuestoArray,
} from 'src/app/shared/impuestos-factura/impuestos-factura.component';
import { nombreEntidadRef } from 'src/app/shared/utils/entidad-informe.util';
import { FormatearValorPipe } from 'src/app/shared/pipes/formatear-valor.pipe';
import { CONDICIONES_IVA_CONTRAPARTE, ETIQUETA_CONDICION_IVA, formatearCuit } from 'src/app/shared/utils/datos-empresa.util';
import {
  OrigenTipoEsperado, condicionSugeridaParaPerfil, entidadVivaDelInforme, ofreceBloqueFiscal, perfilesDeLaEntidad,
  preseleccionarPerfil, tipoEsperado,
} from 'src/app/shared/utils/declaracion-factura.util';
import {
  CargaManualComprobante, DatosQrAfip, cargaManualInicial, claveComprobanteQr, cuitConocido, cuitDelComprobante,
  datosDeCargaManual, datosParcialesDelQr, descripcionTipoComprobante, fechaComprobanteLegible, ivaDiscriminado,
  lecturaDelQr, listarDiscrepancias, numeroComprobante, rechazoCargaManual, rotulosCuit, totalFacturado,
  validarFacturaContraInforme,
} from 'src/app/shared/utils/factura-electronica.util';
import { fechaLegible } from 'src/app/shared/utils/fecha.util';
import { escaparHtml } from 'src/app/shared/utils/texto-html.util';
import { ETIQUETA_TIPO_IMPUESTO } from 'src/app/interfaces/valores-fiscales';

/** Lo que el usuario decide en la confirmación sobre el perfil nuevo (TF-13). */
interface PerfilNuevoElegido {
  razonSocial: string;
  condicionIva: CondicionIvaContraparte;
}

/** Cómo se factura: el QR del PDF, los datos tipeados porque el QR no se pudo
 *  leer (D9), o sin comprobante (TF-9). */
type ModoFactura = 'qr' | 'manual' | 'sinComprobante';

/** Facturación — vincular la factura electrónica (PDF con QR de AFIP) a un
 *  InformeLiqNuevo EMITIDO (frente tipos de factura, B5b), o facturarlo sin
 *  comprobante (B6).
 *
 *  Dos entradas (B6): "Sin comprobante" se elige de entrada y esconde el
 *  selector de archivo. El camino del QR no cambia hasta que falla: si el PDF
 *  no tiene QR o el payload no valida, ofrece cargar los datos a mano,
 *  precargados con lo que el payload sí trajo y el CUIT propio desde
 *  `DatosEmpresa`. La carga manual alimenta la misma declaración y la misma
 *  validación que el QR (`datosDeCargaManual` le da la forma de los datos del
 *  QR).
 *
 *  El gesto: archivo → QR → preselección → el usuario ajusta → confirmar.
 *  - El PERFIL se preselecciona por coincidencia de CUIT con el comprobante,
 *    entre los perfiles de la entidad VIVA del informe (getters síncronos de
 *    los tres servicios: el snapshot del informe no los tiene; TF-14).
 *  - El TIPO declarado se precarga desde la condición de IVA del perfil, o
 *    desde `condFiscal` si la entidad no tiene perfiles, y sólo si no hay
 *    ninguno de los dos, desde el QR (`tipoEsperado`: la letra nunca sale del
 *    QR). Es un default: el usuario lo cambia.
 *  - El BLOQUE FISCAL (líneas de impuesto) se ofrece si el tipo declarado no es
 *    'sinIva' (`ofreceBloqueFiscal`).
 *  - Si el CUIT del comprobante no está en ningún perfil, la confirmación
 *    ofrece crearlo: gesto aparte y PREVIO a la vinculación, del servicio de la
 *    entidad (`agregarPerfilFacturacion`), fuera de la transacción de
 *    Facturación. Nunca bloquea.
 *  Llama a InformeLiqService.vincularFactura con la declaración (que revalida
 *  todo en su transacción). Cierra con `true` si vinculó. */
@Component({
  selector: 'app-vincular-factura-liq',
  standalone: false,
  templateUrl: './vincular-factura-liq.component.html',
  styleUrls: ['./vincular-factura-liq.component.scss'],
})
export class VincularFacturaLiqComponent implements OnInit {

  @Input() liq!: ConId<InformeLiqNuevo>;

  /** La entrada elegida arriba del modal. */
  entrada: 'conComprobante' | 'sinComprobante' = 'conComprobante';
  archivo: File | null = null;
  textoQr: string | null = null;
  /** El texto que se detectó en el QR aunque no haya validado (para precargar). */
  private textoDetectado: string | null = null;
  /** El QR falló (no hay, no se pudo leer o el payload no valida): se ofrece la carga manual. */
  puedeCargarManual = false;
  /** La carga manual en curso; null = no se está cargando a mano. */
  carga: CargaManualComprobante | null = null;
  /** Firma de los datos con los que se hizo la última preselección (carga manual). */
  private firmaPreseleccion = '';
  private consultaVinculada = 0;
  qr: DatosQrAfip | null = null;
  /** Si el comprobante ya está vinculado a otra liquidación (pre-chequeo). */
  vinculadaA: FacturaVinculada | null = null;
  error = '';
  /** Nombre de la empresa (DatosEmpresa) para los rótulos de los CUIT (B7);
   *  '' mientras no se leyó o si no hay datos. */
  nombreEmpresa = '';
  leyendo = false;
  guardando = false;

  // — La declaración (B5b) —
  /** Los perfiles de la entidad viva del informe. */
  perfiles: PerfilFacturacion[] = [];
  /** CUIT del perfil elegido; null = sin perfil. */
  cuitPerfil: number | null = null;
  tipoDeclarado: number | null = null;
  origenTipo: OrigenTipoEsperado = 'comprobante';
  lineas: LineasImpuestoArray = ImpuestosFacturaComponent.crearArray();
  private condFiscal: string | undefined;
  /** Si la entidad está viva en memoria (si no, no se le puede agregar perfil). */
  private entidadViva = false;

  readonly tiposComprobante = TIPOS_COMPROBANTE;

  // Mismos límites que storage.rules (match /facturas/…).
  private readonly TAMANIO_MAXIMO = 10 * 1024 * 1024;
  private formato = new FormatearValorPipe();

  constructor(
    public activeModal: NgbActiveModal,
    private lectorQr: FacturaQrService,
    private consulta: InformeLiqConsultaService,
    private informeLiqServ: InformeLiqService,
    private factory: InformeLiqFactoryService,
    private clienteServ: ClienteService,
    private choferServ: ChoferService,
    private proveedorServ: ProveedorService,
    private permisos: PermisosService,
    private configuracionEmpresa: ConfiguracionEmpresaService,
  ) {}

  async ngOnInit(): Promise<void> {
    try {
      const d = await this.configuracionEmpresa.obtener();
      this.nombreEmpresa = d?.nombreFantasia?.trim() || d?.razonSocial?.trim() || '';
    } catch {
      // Sin datos de la empresa, los rótulos dicen "la empresa".
    }
  }

  get modo(): ModoFactura {
    if (this.entrada === 'sinComprobante') return 'sinComprobante';
    return this.carga ? 'manual' : 'qr';
  }

  get fechaEmisionTexto(): string {
    return fechaLegible(this.liq.fechaEmision ?? '', '—');
  }

  /** Lo que falta en la carga manual (null si alcanza). */
  get rechazoCarga(): string | null {
    return this.carga ? rechazoCargaManual(this.carga) : null;
  }

  get nombreEntidad(): string {
    return nombreEntidadRef(this.liq.entidad);
  }

  /** "CUIT emisor (Vantruck)" / "CUIT receptor (Viva la Mezcla SA)": el rol
   *  de cada lado según liq.tipo (B7). */
  get rotulos(): { emisor: string; receptor: string } {
    return rotulosCuit(this.liq.tipo, this.nombreEmpresa, this.nombreEntidad);
  }

  get textoPeriodo(): string {
    return this.factory.textoPeriodo(this.liq.periodo);
  }

  get cuitEntidad(): string {
    const cuit = this.liq.entidad?.cuit;
    return cuit !== undefined && cuit !== null ? String(cuit) : '—';
  }

  get comprobante(): string {
    return this.qr
      ? `${descripcionTipoComprobante(this.qr.tipoCmp)} ${numeroComprobante({ puntoVenta: this.qr.ptoVta, numero: this.qr.nroCmp })}`
      : '';
  }

  get fechaFactura(): string {
    return this.qr ? fechaComprobanteLegible(this.qr.fecha) : '';
  }

  // ---------------------------------------------------------------------------
  // La declaración y su validación (se recalculan en cada cambio)
  // ---------------------------------------------------------------------------

  get perfil(): PerfilFacturacion | null {
    return this.perfiles.find(p => p.cuit === this.cuitPerfil) ?? null;
  }

  get ofreceBloque(): boolean {
    return this.tipoDeclarado !== null && ofreceBloqueFiscal(this.tipoDeclarado);
  }

  get ivaDiscriminadoDeclarado(): boolean {
    return this.tipoDeclarado !== null && ivaDiscriminado(this.tipoDeclarado);
  }

  get declaracion(): DeclaracionFactura | null {
    if (this.tipoDeclarado === null) return null;
    return {
      tipoComprobante: this.tipoDeclarado,
      perfil: this.perfil ? { ...this.perfil } : null,
      impuestos: this.ofreceBloque ? ImpuestosFacturaComponent.valores(this.lineas) : [],
    };
  }

  get validacion(): ValidacionFactura | null {
    const d = this.declaracion;
    return this.qr && d ? validarFacturaContraInforme(this.qr, this.liq, d) : null;
  }

  get discrepancias(): string[] {
    const v = this.validacion;
    return v ? listarDiscrepancias(v) : [];
  }

  /** base + Σ impuestos declarados (TF-6). */
  get totalDeclarado(): number {
    const d = this.declaracion;
    return totalFacturado({ base: this.liq.valores.total, impuestos: d?.impuestos ?? [] });
  }

  get cuitComprobante(): string {
    return this.qr ? cuitDelComprobante(this.liq.tipo, this.qr) : '';
  }

  /** El CUIT contra el que se compara: el del perfil o el de la entidad. */
  get cuitEsperadoTexto(): string {
    if (this.perfil) return `${this.perfil.cuit} (perfil ${this.perfil.razonSocial})`;
    return this.cuitEntidad;
  }

  /** TF-21: sin perfiles y sin un CUIT de la entidad con el que comparar. Es
   *  un aviso, no una discrepancia (cuitOk da verdadero). */
  get sinCuitRegistrado(): boolean {
    return this.perfiles.length === 0 && cuitConocido(this.liq.entidad?.cuit) === null;
  }

  /** El CUIT del comprobante no está en ningún perfil de la entidad. */
  get cuitSinPerfil(): boolean {
    return this.cuitComprobante !== '' && !this.perfiles.some(p => String(p.cuit) === this.cuitComprobante);
  }

  /** Se puede ofrecer crear el perfil: CUIT sin perfil, entidad viva y
   *  permiso de edición sobre ella (la escritura es del servicio de la entidad). */
  get puedeOfrecerPerfil(): boolean {
    if (!this.cuitSinPerfil || !this.entidadViva) return false;
    const modulo = this.liq.tipo === 'cliente' ? 'clientes' : this.liq.tipo === 'chofer' ? 'choferes' : 'proveedores';
    return this.permisos.puede(modulo, 'editar');
  }

  get textoOrigenTipo(): string {
    if (this.origenTipo === 'perfil') return 'preseleccionado por la condición de IVA del perfil';
    if (this.origenTipo === 'condFiscal') return 'preseleccionado por la condición fiscal de la entidad';
    return 'sin condición de IVA de la cual derivarlo: se toma el del comprobante';
  }

  /** El código del QR también es elegible aunque no esté en el catálogo. */
  get opcionesTipo(): { codigo: number; descripcion: string }[] {
    const qr = this.qr?.tipoCmp;
    const enCatalogo = qr === undefined || TIPOS_COMPROBANTE.some(t => t.codigo === qr);
    return enCatalogo ? [...TIPOS_COMPROBANTE] : [{ codigo: qr!, descripcion: descripcionTipoComprobante(qr!) }, ...TIPOS_COMPROBANTE];
  }

  descripcionTipo(codigo: number): string {
    return descripcionTipoComprobante(codigo);
  }

  get puedeVincular(): boolean {
    if (this.leyendo || this.guardando) return false;
    if (this.modo === 'sinComprobante') return true;
    const comun = !!this.archivo && !!this.qr && !!this.declaracion && !this.vinculadaA
      && (!this.ofreceBloque || this.lineas.valid);
    return this.modo === 'qr' ? comun && !!this.textoQr : comun && this.rechazoCarga === null;
  }

  get textoBotonVincular(): string {
    return this.modo === 'sinComprobante' ? 'Facturar sin comprobante' : 'Vincular';
  }

  // ---------------------------------------------------------------------------
  // Gestos
  // ---------------------------------------------------------------------------

  /** Al elegir el archivo: valida tipo y tamaño, lee y decodifica el QR,
   *  consulta si el comprobante ya está vinculado y arma la preselección.
   *  Cualquier falla deja el mensaje en `error`. */
  async seleccionarArchivo(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.limpiar();
    if (!file) return;

    if (file.type !== 'application/pdf') {
      this.error = 'El archivo tiene que ser un PDF.';
      input.value = '';
      return;
    }
    if (file.size >= this.TAMANIO_MAXIMO) {
      this.error = 'El PDF supera los 10 MB.';
      input.value = '';
      return;
    }

    this.archivo = file;
    this.leyendo = true;
    try {
      // Cualquier falla del paso del QR (PDF que no abre, sin QR, QR ilegible,
      // payload que no valida) ofrece la carga manual: lecturaDelQr.
      const lectura = await lecturaDelQr(() => this.lectorQr.decodificarQRdesdePDF(file));
      if (!lectura.ok) {
        this.textoDetectado = lectura.textoDetectado;
        this.error = lectura.mensaje;
        this.puedeCargarManual = true;
        return;
      }
      const { texto, qr } = lectura;
      const vinculadaA = await this.consulta.obtenerFacturaVinculada(claveComprobanteQr(qr));
      this.textoQr = texto;
      this.qr = qr;
      this.vinculadaA = vinculadaA;
      this.preseleccionar(qr);
    } catch (e: any) {
      this.error = `No se pudo leer la factura: ${e?.message ?? e}`;
    } finally {
      this.leyendo = false;
    }
  }

  /** Cambia entre facturar con comprobante (PDF) y sin comprobante. */
  cambiarEntrada(entrada: 'conComprobante' | 'sinComprobante'): void {
    if (this.guardando) return;
    this.limpiar();
    this.entrada = entrada;
  }

  /** El QR falló: se pasa a cargar los datos a mano, precargados con lo que el
   *  payload sí trajo y el CUIT propio desde DatosEmpresa (B6). */
  async cargarAMano(): Promise<void> {
    if (!this.archivo || this.guardando) return;
    const parcial = this.textoDetectado ? datosParcialesDelQr(this.textoDetectado) : {};
    let cuitEmpresa: number | null = null;
    try {
      cuitEmpresa = (await this.configuracionEmpresa.obtener())?.cuit ?? null;
    } catch {
      // Sin datos de la empresa se tipea también el CUIT propio.
    }
    this.carga = cargaManualInicial(this.liq.tipo, cuitEmpresa, parcial);
    this.error = '';
    this.alCambiarCarga();
  }

  /** Volver a la lectura del QR (descarta la carga manual). */
  descartarCargaManual(): void {
    this.carga = null;
    this.qr = null;
    this.vinculadaA = null;
    this.firmaPreseleccion = '';
  }

  /** Un campo de la carga manual cambió: si alcanza para un comprobante, pasa a
   *  ser el `qr` del modal (la misma validación y la misma declaración). La
   *  preselección del perfil y del tipo, y la consulta del índice, se rehacen
   *  sólo si cambió lo que las decide. */
  alCambiarCampo<K extends keyof CargaManualComprobante>(campo: K, valor: CargaManualComprobante[K]): void {
    if (!this.carga) return;
    this.carga = { ...this.carga, [campo]: valor };
    this.alCambiarCarga();
  }

  private alCambiarCarga(): void {
    if (!this.carga) return;
    let datos: DatosQrAfip | null = null;
    try {
      datos = datosDeCargaManual(this.carga);
    } catch {
      datos = null;
    }
    this.qr = datos;
    if (!datos) return;

    const firma = `${claveComprobanteQr(datos)}|${cuitDelComprobante(this.liq.tipo, datos)}`;
    if (firma === this.firmaPreseleccion) return;
    this.firmaPreseleccion = firma;
    this.preseleccionar(datos);
    void this.consultarVinculada(claveComprobanteQr(datos));
  }

  private async consultarVinculada(clave: string): Promise<void> {
    const consulta = ++this.consultaVinculada;
    this.vinculadaA = null;
    try {
      const vinculada = await this.consulta.obtenerFacturaVinculada(clave);
      if (consulta === this.consultaVinculada) this.vinculadaA = vinculada;
    } catch {
      // El pre-chequeo es de cortesía: la transacción vuelve a mirar el índice.
    }
  }


  /** Cambiar el perfil vuelve a derivar el tipo esperado desde su condición. */
  alCambiarPerfil(): void {
    if (this.qr) this.derivarTipo(this.qr);
  }

  async vincular(): Promise<void> {
    if (this.modo === 'sinComprobante') {
      await this.facturarSinComprobante();
      return;
    }
    const declaracion = this.declaracion;
    const validacion = this.validacion;
    if (!this.puedeVincular || !this.archivo || !this.qr || !declaracion || !validacion) return;
    const carga = this.carga;
    const textoQr = this.textoQr;
    if (this.modo === 'manual' ? !carga : !textoQr) return;

    let perfilNuevo: PerfilNuevoElegido | null = null;
    if (this.discrepancias.length > 0 || this.puedeOfrecerPerfil) {
      const r = await Swal.fire({
        title: this.discrepancias.length > 0 ? 'La factura no coincide con la liquidación' : 'Confirmar la vinculación',
        html: this.htmlConfirmacion(declaracion, validacion),
        icon: this.discrepancias.length > 0 ? 'warning' : 'question',
        width: 640,
        showCancelButton: true,
        confirmButtonText: this.discrepancias.length > 0 ? 'Vincular igual' : 'Vincular',
        cancelButtonText: 'Volver',
        preConfirm: () => this.leerPerfilNuevo(),
      });
      if (!r.isConfirmed) return;
      // preConfirm devuelve null si no se pidió el perfil (sin campos: true).
      perfilNuevo = r.value && typeof r.value === 'object' ? (r.value as PerfilNuevoElegido) : null;
    }

    this.guardando = true;
    try {
      // TF-14: el perfil primero, en su propio gesto. Si después falla la
      // vinculación, el perfil queda y es correcto. La declaración de ESTA
      // vinculación no cambia: el perfil vale desde la próxima factura (TF-13).
      if (perfilNuevo) {
        const res = await this.agregarPerfil({ cuit: Number(this.cuitComprobante), ...perfilNuevo });
        if (!res.exito) {
          Swal.fire({ icon: 'error', text: `${res.mensaje} La factura no se vinculó.` });
          return;
        }
      }
      const res = carga
        ? await this.informeLiqServ.vincularFacturaManual(this.liq.idInfLiq, this.archivo, carga, declaracion)
        : await this.informeLiqServ.vincularFactura(this.liq.idInfLiq, this.archivo, textoQr!, declaracion);
      if (res.exito) {
        Swal.fire({ icon: 'success', text: res.mensaje });
        this.activeModal.close(true);
      } else {
        // El modal queda abierto (ej. el comprobante se vinculó en otra
        // pestaña entre el pre-chequeo y la transacción).
        Swal.fire({ icon: 'error', text: res.mensaje });
      }
    } finally {
      this.guardando = false;
    }
  }

  /** TF-9: facturado sin comprobante, con la fecha de emisión y la base. */
  private async facturarSinComprobante(): Promise<void> {
    const $ = (n: number) => escaparHtml(this.formato.transform(n, '$'));
    const r = await Swal.fire({
      title: 'Facturar sin comprobante',
      html: `<div class="text-start">La liquidación <b>${escaparHtml(this.liq.numeroInterno ?? '')}</b> pasa a facturada ` +
        `sin comprobante: sin PDF, sin CUIT ni CAE y sin impuestos.<ul class="mt-2 mb-0">` +
        `<li>Importe: la base, ${$(this.liq.valores.total)}</li>` +
        `<li>Fecha: la de emisión, ${escaparHtml(this.fechaEmisionTexto)}</li></ul>` +
        `<p class="mt-2 mb-0">Queda abierta para cobrarla o pagarla en Finanzas.</p></div>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Facturar sin comprobante',
      cancelButtonText: 'Volver',
    });
    if (!r.isConfirmed) return;
    this.guardando = true;
    try {
      const res = await this.informeLiqServ.facturarSinComprobante(this.liq.idInfLiq);
      if (res.exito) {
        Swal.fire({ icon: 'success', text: res.mensaje });
        this.activeModal.close(true);
      } else {
        Swal.fire({ icon: 'error', text: res.mensaje });
      }
    } finally {
      this.guardando = false;
    }
  }

  cancelar(): void {
    if (this.guardando) return;
    this.activeModal.dismiss();
  }

  // ---------------------------------------------------------------------------
  // Internos
  // ---------------------------------------------------------------------------

  private preseleccionar(qr: DatosQrAfip): void {
    const vivas = {
      clientes: this.clienteServ.getClientesActuales(),
      choferes: this.choferServ.getChoferesActuales(),
      proveedores: this.proveedorServ.getProveedoresActuales(),
    };
    const entidad = entidadVivaDelInforme(this.liq, vivas);
    this.entidadViva = entidad !== null;
    this.condFiscal = entidad?.condFiscal;
    this.perfiles = perfilesDeLaEntidad(this.liq, vivas);
    this.cuitPerfil = preseleccionarPerfil(this.perfiles, cuitDelComprobante(this.liq.tipo, qr))?.cuit ?? null;
    this.derivarTipo(qr);
  }

  private derivarTipo(qr: DatosQrAfip): void {
    const t = tipoEsperado({
      perfil: this.perfil,
      perfilesDeLaEntidad: this.perfiles,
      condFiscal: this.condFiscal,
      tipoComprobante: qr.tipoCmp,
    });
    this.tipoDeclarado = t.tipo;
    this.origenTipo = t.origen;
  }

  private agregarPerfil(perfil: PerfilFacturacion): Promise<Resultado<void>> {
    const id = this.liq.entidad.id;
    if (this.liq.tipo === 'cliente') return this.clienteServ.agregarPerfilFacturacion(id, perfil);
    if (this.liq.tipo === 'chofer') return this.choferServ.agregarPerfilFacturacion(id, perfil);
    return this.proveedorServ.agregarPerfilFacturacion(id, perfil);
  }

  /** La confirmación: los términos del invariante, las discrepancias con lo
   *  que dice cada lado, y la oferta de crear el perfil (TF-13). */
  private htmlConfirmacion(d: DeclaracionFactura, v: ValidacionFactura): string {
    const qr = this.qr!;
    const $ = (n: number) => escaparHtml(this.formato.transform(n, '$'));
    const partes: string[] = [];

    const lineas = d.impuestos.map(l =>
      `<li>${escaparHtml(ETIQUETA_TIPO_IMPUESTO[l.tipo])}${l.detalle ? ` (${escaparHtml(l.detalle)})` : ''}` +
      `${l.alicuota !== null ? ` ${escaparHtml(String(l.alicuota).replace('.', ','))} %` : ''}: ${$(l.importe)}</li>`);
    const cierra = v.importeOk ? '✓ cierra' : `✗ no cierra: la diferencia es ${$(qr.importe - this.totalDeclarado)}`;
    partes.push(
      `<div class="text-start"><b>Importe</b><ul class="mb-1">` +
      `<li>Base de la liquidación: ${$(this.liq.valores.total)}</li>` +
      (lineas.length > 0 ? lineas.join('') : '<li>Sin impuestos declarados</li>') +
      `<li>Base + impuestos: <b>${$(this.totalDeclarado)}</b></li>` +
      `<li>Total del comprobante: <b>${$(qr.importe)}</b> — ${cierra}</li></ul></div>`,
    );

    if (!v.cuitOk) {
      const lado = this.liq.tipo === 'cliente' ? 'receptor' : 'emisor';
      partes.push(`<div class="text-start"><b>CUIT ${lado}</b>: comprobante ${escaparHtml(this.cuitComprobante || '—')} — ` +
        `esperado ${escaparHtml(this.cuitEsperadoTexto)}</div>`);
    }
    if (!v.tipoOk) {
      partes.push(`<div class="text-start"><b>Tipo</b>: declarado ${escaparHtml(descripcionTipoComprobante(d.tipoComprobante))} — ` +
        `el comprobante es ${escaparHtml(descripcionTipoComprobante(qr.tipoCmp))}</div>`);
    }
    if (this.discrepancias.length > 0) {
      partes.push('<p class="mt-2">¿Vincular igual? La discrepancia queda registrada en la factura y en el log.</p>');
    }

    if (this.puedeOfrecerPerfil) {
      const sugerida = condicionSugeridaParaPerfil(qr.tipoCmp);
      const opciones = ['<option value="">Condición de IVA</option>', ...CONDICIONES_IVA_CONTRAPARTE.map(c =>
        `<option value="${c}"${c === sugerida ? ' selected' : ''}>${escaparHtml(ETIQUETA_CONDICION_IVA[c])}</option>`)];
      partes.push(
        `<div class="text-start border-top pt-2 mt-2">` +
        `<div class="form-check"><input class="form-check-input" type="checkbox" id="perfil-agregar">` +
        `<label class="form-check-label" for="perfil-agregar">Agregar el CUIT ${escaparHtml(formatearCuit(Number(this.cuitComprobante)))} ` +
        `como perfil de facturación de ${escaparHtml(this.nombreEntidad)}</label></div>` +
        `<input id="perfil-razon" class="form-control mt-1" placeholder="Razón social">` +
        `<select id="perfil-condicion" class="form-select mt-1">${opciones.join('')}</select>` +
        `<div class="form-text">Se guarda antes de vincular y vale desde la próxima factura de esta razón social.</div>` +
        `</div>`,
      );
    }
    return partes.join('');
  }

  /** preConfirm del Swal: null si no se pidió el perfil; si se pidió, exige
   *  razón social y condición. */
  private leerPerfilNuevo(): PerfilNuevoElegido | null | false {
    const marcado = (document.getElementById('perfil-agregar') as HTMLInputElement | null)?.checked ?? false;
    if (!marcado) return null;
    const razonSocial = ((document.getElementById('perfil-razon') as HTMLInputElement | null)?.value ?? '').trim();
    const condicionIva = (document.getElementById('perfil-condicion') as HTMLSelectElement | null)?.value ?? '';
    if (!razonSocial || !CONDICIONES_IVA_CONTRAPARTE.includes(condicionIva as CondicionIvaContraparte)) {
      Swal.showValidationMessage('Para agregar el perfil, completá la razón social y la condición de IVA.');
      return false;
    }
    return { razonSocial, condicionIva: condicionIva as CondicionIvaContraparte };
  }

  private limpiar(): void {
    this.archivo = null;
    this.textoQr = null;
    this.textoDetectado = null;
    this.puedeCargarManual = false;
    this.carga = null;
    this.firmaPreseleccion = '';
    this.consultaVinculada++;
    this.qr = null;
    this.vinculadaA = null;
    this.error = '';
    this.perfiles = [];
    this.cuitPerfil = null;
    this.tipoDeclarado = null;
    this.origenTipo = 'comprobante';
    this.condFiscal = undefined;
    this.entidadViva = false;
    this.lineas = ImpuestosFacturaComponent.crearArray();
  }
}
