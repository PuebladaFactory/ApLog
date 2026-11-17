import { Component, Input, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { ConId } from 'src/app/interfaces/conId';
import { Operacion } from 'src/app/interfaces/operacion';
import { AvisoCierre, OpCerrable, SeleccionLote, ValidacionLote } from 'src/app/interfaces/cierre-lote';
import {
  ETIQUETA_AVISO, armarSeleccionLote, contarAvisos, resumenMotivos,
} from 'src/app/shared/utils/cierre-lote.util';
import { fechaLegible } from 'src/app/shared/utils/fecha.util';

/** Revisión del cierre en lote (frente cierre en lote, bloque 6). Recibe la
 *  validación ya hecha (CierreLoteService.validar corre en tablero-op antes
 *  de abrir: si falla, la revisión no se abre) y muestra los cuatro grupos:
 *   1. se cierran, marcadas — tildadas y destildables, con sus avisos;
 *   2. se cierran, sin marcar — entran sólo con el tilde del grupo;
 *   3. no se pueden cerrar — con el motivo y el resumen por motivo;
 *   4. abiertas sin marcar que no se seleccionaron — informativas.
 *  SOLO LECTURA hasta el bloque 7: no hay botón de cerrar. La salida, para
 *  la ejecución, es `seleccionLote`. Ningún aviso deshabilita nada. */
@Component({
  selector: 'app-modal-cierre-lote',
  standalone: false,
  templateUrl: './modal-cierre-lote.component.html',
  styleUrls: ['./modal-cierre-lote.component.scss'],
})
export class ModalCierreLoteComponent implements OnInit {
  @Input() validacion!: ValidacionLote;

  /** Tildadas de los grupos 1 y 2. Arrancan todas: vienen de la selección. */
  tildadas = new Set<string>();
  /** Tilde del grupo 2: sin él, ninguna sin marcar entra al lote. */
  incluirSinMarcar = false;
  /** Aviso cuyo chip del resumen se tocó: resalta esas filas. */
  avisoResaltado: AvisoCierre | null = null;

  readonly etiquetaAviso = ETIQUETA_AVISO;

  constructor(public activeModal: NgbActiveModal) {}

  ngOnInit(): void {
    this.tildadas = new Set([
      ...this.validacion.cerrablesMarcadas,
      ...this.validacion.cerrablesSinMarcar,
    ].map(c => c.op.idOperacion));
  }

  get resumenAvisosMarcadas(): { aviso: AvisoCierre; cantidad: number }[] {
    return contarAvisos(this.validacion.cerrablesMarcadas);
  }

  get resumenAvisosSinMarcar(): { aviso: AvisoCierre; cantidad: number }[] {
    return contarAvisos(this.validacion.cerrablesSinMarcar);
  }

  get resumenRechazos(): string {
    return resumenMotivos(this.validacion.rechazosPorMotivo);
  }

  /** Lo que se le entregaría al lote (bloque 7). */
  get seleccionLote(): SeleccionLote {
    return armarSeleccionLote(
      this.validacion.cerrablesMarcadas, this.validacion.cerrablesSinMarcar,
      this.tildadas, this.incluirSinMarcar,
    );
  }

  alternar(c: OpCerrable): void {
    const id = c.op.idOperacion;
    if (this.tildadas.has(id)) this.tildadas.delete(id);
    else this.tildadas.add(id);
  }

  etiquetaDeAviso(aviso: AvisoCierre): string {
    return ETIQUETA_AVISO[aviso];
  }

  resaltar(aviso: AvisoCierre): void {
    this.avisoResaltado = this.avisoResaltado === aviso ? null : aviso;
  }

  numero(op: ConId<Operacion>): string | number {
    return op.numeroOperacion ?? op.idOperacion;
  }

  fecha(op: Operacion): string {
    return fechaLegible(op.fecha);
  }

  chofer(op: Operacion): string {
    return `${op.chofer.apellido} ${op.chofer.nombre}`;
  }

  volver(): void {
    this.activeModal.dismiss();
  }
}
