import { Component, ElementRef, Input, OnInit, ViewChild } from '@angular/core';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';
import Swal from 'sweetalert2';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion, armarAdExtra } from 'src/app/interfaces/operacion';
import { InformeOpNuevo } from 'src/app/interfaces/informe-op-nuevo';
import { OperacionService } from 'src/app/servicios/operaciones/operacion.service';
import { InformeOpService } from 'src/app/servicios/informes-op/informe-op.service';
import { ValoresTarifaService } from 'src/app/servicios/tarifario/valores-tarifa.service';
import { TarifarioService } from 'src/app/servicios/tarifario/tarifario.service';
import { EdicionInformeOpService } from 'src/app/servicios/informes-op/edicion-informe-op.service';
import { NivelTarifa, ModoTarifacion } from 'src/app/interfaces/tarifa';
import { nombreEntidadInforme, claseBadgeEstadoInforme } from 'src/app/shared/utils/entidad-informe.util';
import { InformeOpDetalleComponent } from 'src/app/shared/modales/informe-op-detalle/informe-op-detalle.component';

/** Modal nuevo de edición de InformeOp (reemplaza a EditarInfOpComponent,
 *  el viejo, retirado en TC-R4). Edita UN SOLO lado (el que se le pasa por @Input);
 *  no permite cambiar la tarifa aplicada, solo recalcular valores y cargar
 *  un valor manual de tarifa base. NO escribe a Firestore — devuelve el
 *  ResultadoEdicionInformeOp (interfaces/edicion-informe-op) que persisten
 *  InformeOpService.editar o InformeLiqService.editarInformeOp. El cálculo
 *  (recálculo, reposición del lado de la contraparte congelada, valores de
 *  los InformeOp y sincronización con la contraparte según su estado) vive
 *  en EdicionInformeOpService.calcular; acá quedan el form y su validación. */
@Component({
  selector: 'app-informe-op-editor',
  standalone: false,
  templateUrl: './informe-op-editor.component.html',
  styleUrls: ['./informe-op-editor.component.scss'],
})
export class InformeOpEditorComponent implements OnInit {

  @Input() informeOp!: ConId<InformeOpNuevo>;

  @ViewChild('inputAcompanianteCant') inputAcompanianteCant?: ElementRef<HTMLInputElement>;

  /** Check de acompañante: tildar → cantidad 1 (mínimo) y foco en la
   *  cantidad (texto seleccionado); destildar → cantidad 0. El adicional
   *  se recalcula solo (valoresEnVivo es un getter). El foco va en un
   *  setTimeout porque en este ciclo el input todavía está disabled. */
  onAcompanianteChange(tildado: boolean): void {
    this.acompaniante = tildado;
    if (tildado) {
      this.acompanianteCant = 1;
      setTimeout(() => {
        const input = this.inputAcompanianteCant?.nativeElement;
        input?.focus();
        input?.select();
      });
    } else {
      this.acompanianteCant = 0;
    }
  }

  operacion!: ConId<Operacion>;
  contraparte: ConId<InformeOpNuevo> | null = null;
  cargando = true;

  // Estado del formulario — se trabaja sobre estos campos, no se muta
  // this.operacion/this.informeOp directamente hasta confirmar.
  km!: number;
  acompaniante!: boolean;
  acompanianteCant!: number;
  multiplicador!: number;
  usarTarifaManual = false;
  tarifaBaseManualValor: number | null = null;
  tarifaBaseResuelta = 0;
  adExtraValor = 0;
  adExtraConcepto = '';
  observaciones = '';
  hojaRuta = '';
  observacionInforme = '';

  constructor(
    public activeModal: NgbActiveModal,
    private modalService: NgbModal,
    private operacionServ: OperacionService,
    private informeOpServ: InformeOpService,
    private valoresTarifaServ: ValoresTarifaService,
    private tarifarioServ: TarifarioService,
    private edicionInformeOp: EdicionInformeOpService,
  ) {}

  get esLadoCliente(): boolean {
    return this.informeOp.tipo === 'cliente';
  }

  get nombreEntidadPropia(): string {
    return nombreEntidadInforme(this.informeOp);
  }

  get nombreEntidadContraparte(): string {
    return this.contraparte ? nombreEntidadInforme(this.contraparte) : '';
  }

  get claseBadgeEstadoContraparte(): string {
    return this.contraparte ? claseBadgeEstadoInforme(this.contraparte.estado) : '';
  }

  /** Nivel de la tarifa aplicada a ESTE lado — 'eventual' cuando no hay
   *  RefTarifaAplicada (tarifaAplicada null ⇔ eventual, mismo criterio que
   *  InformeOpDetalleComponent.esEventual). Puramente derivado. */
  get nivelTarifaAplicada(): NivelTarifa {
    return this.informeOp.datosOperacion.tarifaAplicada?.nivel ?? 'eventual';
  }

  /** Modo de tarifación (categoría/km) de la tarifa aplicada — vive en el
   *  documento Tarifa/TarifaEspecial, no en la referencia congelada
   *  (RefTarifaAplicada), así que hace falta resolverlo contra el cache de
   *  TarifarioService (misma ramificación especial vs. general/personalizada
   *  que ValoresTarifaService.calcularLado). null en eventual o si la
   *  tarifa ya no está en el cache (borrada/inactiva). */
  get modoTarifacionAplicada(): ModoTarifacion | null {
    const ref = this.informeOp.datosOperacion.tarifaAplicada;
    if (!ref) return null;
    const tarifa = ref.nivel === 'especial'
      ? this.tarifarioServ.getTarifaEspecialPorId(ref.idTarifa)
      : this.tarifarioServ.getTarifaPorId(ref.idTarifa);
    return tarifa?.modoTarifacion ?? null;
  }

  /** Valores recalculados EN VIVO con los campos actuales del form —
   *  acompañante/km adicional/total, para reflejarlos mientras se edita
   *  (no solo al confirmar). Reutiliza armarOperacionEditada() +
   *  valoresTarifaServ.calcularCierre(), el mismo cálculo que ya hacía
   *  confirmar(), sobre un clon descartable — no muta this.operacion.
   *  null mientras carga o si el cálculo no resuelve — el template lo
   *  trata como "sin datos" (?? 0). */
  get valoresEnVivo(): { tarifaBase: number; acompaniante: number; kmMonto: number; adExtra: number; total: number } | null {
    if (this.cargando) return null;
    const { op: opRecalculada, errores } = this.valoresTarifaServ.calcularCierre(this.armarOperacionEditada());
    if (errores.length > 0 || !opRecalculada.valoresNuevos) return null;

    const v = this.esLadoCliente ? opRecalculada.valoresNuevos.cliente : opRecalculada.valoresNuevos.chofer;
    const total = this.esLadoCliente ? opRecalculada.valoresNuevos.cliente.aCobrar : opRecalculada.valoresNuevos.chofer.aPagar;

    return {
      tarifaBase: v.tarifaBase,
      acompaniante: v.acompValor,
      kmMonto: v.kmAdicional,
      adExtra: v.adExtraValor ?? 0,
      total,
    };
  }

  async ngOnInit(): Promise<void> {
    const [operacion, contraparte] = await Promise.all([
      this.operacionServ.obtenerPorId(this.informeOp.idOperacion),
      this.informeOpServ.obtenerPorId(this.informeOp.contraParte.idInfOp),
    ]);

    if (!operacion) {
      await Swal.fire('Error', 'No se encontró la Operación asociada a este InformeOp.', 'error');
      this.activeModal.dismiss();
      return;
    }

    this.operacion = operacion;
    this.contraparte = contraparte;

    this.km = operacion.km;
    this.acompaniante = operacion.acompaniante;
    this.acompanianteCant = operacion.acompanianteCant ?? 0;
    this.observaciones = operacion.observaciones;
    this.hojaRuta = operacion.hojaRuta;
    this.adExtraConcepto = operacion.adExtra?.concepto ?? '';
    // A diferencia de los campos de arriba, este vive en el propio
    // InformeOpNuevo (no en Operacion) — "nota propia del informe, no
    // ligada a la operación".
    this.observacionInforme = this.informeOp.observacionInforme;

    if (this.esLadoCliente) {
      this.multiplicador = operacion.multiplicadorCliente;
      this.usarTarifaManual = operacion.tarifaBaseManualCliente != null;
      this.tarifaBaseManualValor = operacion.tarifaBaseManualCliente ?? null;
      this.tarifaBaseResuelta = operacion.valoresNuevos?.cliente.tarifaBase ?? 0;
      this.adExtraValor = operacion.adExtra?.valorCliente ?? 0;
    } else {
      this.multiplicador = operacion.multiplicadorChofer;
      this.usarTarifaManual = operacion.tarifaBaseManualChofer != null;
      this.tarifaBaseManualValor = operacion.tarifaBaseManualChofer ?? null;
      this.tarifaBaseResuelta = operacion.valoresNuevos?.chofer.tarifaBase ?? 0;
      this.adExtraValor = operacion.adExtra?.valorChofer ?? 0;
    }

    this.notificarEstadoContraparte();
    this.cargando = false;
  }

  private notificarEstadoContraparte(): void {
    if (!this.contraparte) return;
    const mensajes: Partial<Record<InformeOpNuevo['estado'], string>> = {
      proforma: 'La contraparte ya está incluida en una Proforma — sus valores no se van a modificar, solo se actualizará el monto que tiene registrado de este lado.',
      liquidado: 'La contraparte ya fue liquidada — sus valores no se van a modificar, solo se actualizará el monto que tiene registrado de este lado.',
      anulado: 'La contraparte está anulada — no se va a modificar ni actualizar nada de ese lado.',
    };
    const msj = mensajes[this.contraparte.estado];
    if (msj) {
      Swal.fire({ icon: 'info', title: 'Contraparte no activa', text: msj });
    }
  }

  onToggleTarifaManual(): void {
    if (this.usarTarifaManual && this.tarifaBaseManualValor === null) {
      this.tarifaBaseManualValor = this.tarifaBaseResuelta;
    }
  }

  verDetalleContraparte(): void {
    if (!this.contraparte) return;
    const modalRef = this.modalService.open(InformeOpDetalleComponent, { centered: true, size: 'lg' });
    modalRef.componentInstance.informeOp = this.contraparte;
  }

  private validar(): string[] {
    const errores: string[] = [];
    if (this.km < 0) errores.push('El km no puede ser negativo.');
    if (this.multiplicador < 0 || this.multiplicador > 2) errores.push('El multiplicador debe estar entre 0 y 2.');
    if (this.acompaniante && (!this.acompanianteCant || this.acompanianteCant <= 0)) errores.push('La cantidad de acompañantes no puede ser 0.');
    if (this.usarTarifaManual && (this.tarifaBaseManualValor === null || this.tarifaBaseManualValor < 0)) errores.push('Cargá un valor válido para la tarifa base manual.');
    if (this.adExtraValor > 0 && !this.adExtraConcepto.trim()) errores.push('Cargá un concepto para el adicional extra.');
    return errores;
  }

  /** Arma el clon editado de this.operacion con los valores actuales del
   *  form — extraído de confirmar() para poder reutilizarlo también desde
   *  el getter valoresEnVivo() (recálculo en vivo) sin duplicar esta
   *  lógica. Comportamiento idéntico al que tenía confirmar() inline. */
  private armarOperacionEditada(): ConId<Operacion> {
    const operacionEditada: ConId<Operacion> = structuredClone(this.operacion);
    operacionEditada.km = this.km;
    operacionEditada.acompaniante = this.acompaniante;
    operacionEditada.acompanianteCant = this.acompaniante ? this.acompanianteCant : 0;
    operacionEditada.observaciones = this.observaciones;
    operacionEditada.hojaRuta = this.hojaRuta;
    // Este modal edita UN lado: el valor del otro lado se conserva tal cual.
    const previo = operacionEditada.adExtra;
    operacionEditada.adExtra = armarAdExtra(
      this.adExtraConcepto,
      this.esLadoCliente ? this.adExtraValor : (previo?.valorCliente ?? 0),
      this.esLadoCliente ? (previo?.valorChofer ?? 0) : this.adExtraValor,
    );

    if (this.esLadoCliente) {
      operacionEditada.multiplicadorCliente = this.multiplicador;
      operacionEditada.tarifaBaseManualCliente = this.usarTarifaManual ? this.tarifaBaseManualValor : null;
    } else {
      operacionEditada.multiplicadorChofer = this.multiplicador;
      operacionEditada.tarifaBaseManualChofer = this.usarTarifaManual ? this.tarifaBaseManualValor : null;
    }
    return operacionEditada;
  }

  confirmar(): void {
    const errores = this.validar();
    if (errores.length > 0) {
      Swal.fire('Faltan datos', errores.join(' — '), 'warning');
      return;
    }

    const ladoEditado = this.esLadoCliente ? 'cliente' : 'chofer';
    const resultado = this.edicionInformeOp.calcular({
      operacionVieja: this.operacion,
      operacionEditada: this.armarOperacionEditada(),
      ladoEditado,
      // Lo propio del informe (no ligado a la operación) sale del form; el
      // resto del InformeOp lo arma el cálculo.
      informeEditado: { ...this.informeOp, observacionInforme: this.observacionInforme },
      contraparte: this.contraparte,
      ladosConservados: this.edicionInformeOp.ladosConservadosPorContraparte(this.contraparte, ladoEditado),
    });
    if ('error' in resultado) {
      Swal.fire('No se pudo recalcular', resultado.error, 'error');
      return;
    }

    this.activeModal.close(resultado);
  }
}
