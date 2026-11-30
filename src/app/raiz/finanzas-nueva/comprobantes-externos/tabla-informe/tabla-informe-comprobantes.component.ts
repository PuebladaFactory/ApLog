import { Component, Input } from '@angular/core';
import { TablaInformeComprobantes } from 'src/app/shared/utils/informe-comprobantes-externos.util';

/** Una tabla del informe de comprobantes externos (B7): categorías por mes,
 *  con total y neto en cada celda y los totales por fila, por columna y
 *  general. Sólo presenta: la arma `armarInforme`
 *  (informe-comprobantes-externos.util). */
@Component({
  selector: 'app-tabla-informe-comprobantes',
  standalone: false,
  templateUrl: './tabla-informe-comprobantes.component.html',
  styles: [
    `
      .tabla-informe th, .tabla-informe td { white-space: nowrap; }
      .tabla-informe .col-categoria { position: sticky; left: 0; background: var(--bs-body-bg); z-index: 1; }
      .tabla-informe .neto { color: var(--bs-secondary-color); }
      .tabla-informe .cero { color: var(--bs-tertiary-color, #adb5bd); }
    `,
  ],
})
export class TablaInformeComprobantesComponent {
  @Input({ required: true }) tabla!: TablaInformeComprobantes;
  @Input() titulo = '';
  @Input() mensajeVacio = 'No hay comprobantes con estos filtros.';

  /** 'YYYY-MM' → 'MM/YYYY'. */
  mesLegible(m: string): string {
    return `${m.slice(5, 7)}/${m.slice(0, 4)}`;
  }
}
