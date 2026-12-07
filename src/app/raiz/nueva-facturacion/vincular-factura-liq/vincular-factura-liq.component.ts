import { Component, Input } from '@angular/core';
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
  DatosQrAfip, claveComprobanteQr, cuitConocido, cuitDelComprobante, decodificarQrAfip, descripcionTipoComprobante,
  fechaComprobanteLegible, ivaDiscriminado, listarDiscrepancias, numeroComprobante, totalFacturado,
  validarFacturaContraInforme,
} from 'src/app/shared/utils/factura-electronica.util';
import { escaparHtml } from 'src/app/shared/utils/texto-html.util';
import { ETIQUETA_TIPO_IMPUESTO } from 'src/app/interfaces/valores-fiscales';

/** Lo que el usuario decide en la confirmación sobre el perfil nuevo (TF-13). */
interface PerfilNuevoElegido {
  razonSocial: string;
  condicionIva: CondicionIvaContraparte;
}

/** Facturación — vincular la factura electrónica (PDF con QR de AFIP) a un
 *  InformeLiqNuevo EMITIDO (frente tipos de factura, B5b).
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
})
export class VincularFacturaLiqComponent {

  @Input() liq!: ConId<InformeLiqNuevo>;

  archivo: File | null = null;
  textoQr: string | null = null;
  qr: DatosQrAfip | null = null;
  /** Si el comprobante ya está vinculado a otra liquidación (pre-chequeo). */
  vinculadaA: FacturaVinculada | null = null;
  error = '';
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
  ) {}

  get nombreEntidad(): string {
    return nombreEntidadRef(this.liq.entidad);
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
    return !!this.archivo && !!this.textoQr && !!this.qr && !!this.declaracion && !this.vinculadaA
      && !this.leyendo && !this.guardando && (!this.ofreceBloque || this.lineas.valid);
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
      const texto: string | null = await this.lectorQr.decodificarQRdesdePDF(file);
      if (!texto) {
        this.error = 'No se encontró un código QR en el PDF.';
        return;
      }
      const qr = decodificarQrAfip(texto);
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

  /** Cambiar el perfil vuelve a derivar el tipo esperado desde su condición. */
  alCambiarPerfil(): void {
    if (this.qr) this.derivarTipo(this.qr);
  }

  async vincular(): Promise<void> {
    const declaracion = this.declaracion;
    const validacion = this.validacion;
    if (!this.puedeVincular || !this.archivo || !this.textoQr || !this.qr || !declaracion || !validacion) return;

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
      const res = await this.informeLiqServ.vincularFactura(this.liq.idInfLiq, this.archivo, this.textoQr, declaracion);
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
    this.lineas = ImpuestosFacturaComponent.crearArray();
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
