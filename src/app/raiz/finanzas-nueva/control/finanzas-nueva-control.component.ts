import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { TabRuta, tabActivaDesdeUrl } from 'src/app/shared/utils/tabs-url.util';

/** Shell del módulo Finanzas (camino nuevo, ruta `finanzas`). Pestaña
 *  activa derivada de la URL (tabs-url.util). Cada bloque del frente suma su
 *  pestaña cuando existe la pantalla (no hay pestañas vacías).
 *  Diseño: claude/diseno-finanzas.md §4.5. */
@Component({
  selector: 'app-finanzas-nueva-control',
  standalone: false,
  template: `
    <div class="layout-global no-print">
      <div class="mt-3">
        <h1 class="text-start w-100">Finanzas</h1>
      </div>
      <div class="tab-container">
        @for (tab of tabs; track tab.id) {
          <div
            class="tab"
            [class.active]="selectedTab === tab.id"
            (click)="selectTab(tab.id)"
          >
            {{ tab.name }}
          </div>
        }
      </div>
    </div>
    <router-outlet></router-outlet>
  `,
  styles: [
    `
      .tab-container {
        display: flex;
        justify-content: flex-start;
        border-bottom: 1px solid #ccc;
      }
      .tab {
        padding: 10px 20px;
        cursor: pointer;
        background-color: #e7e7e7;
        border: 1px solid #ccc;
        border-bottom: none;
        margin-right: 2px;
        border-radius: 20% 20% 0 0;
        font-size: 1.15em;
      }
      .tab:hover {
        background-color: #ddd;
      }
      .tab.active {
        background-color: white;
        border-top: 2px solid #007bff;
        border-left: 1px solid #007bff;
        border-right: 1px solid #007bff;
        color: #007bff;
      }
    `,
  ],
})
export class FinanzasNuevaControlComponent {
  readonly tabs: TabRuta[] = [
    { id: 'resumen', name: 'Resumen', route: 'finanzas/resumen' },
    { id: 'cuentas', name: 'Cuentas', route: 'finanzas/cuentas', alias: ['finanzas/cuenta'] },
    { id: 'antiguedad', name: 'Antigüedad', route: 'finanzas/antiguedad' },
    { id: 'movimientos', name: 'Movimientos', route: 'finanzas/movimientos' },
    // No "Proveedores" a secas: en este dominio un proveedor es de choferes.
    { id: 'proveedoresExternos', name: 'Proveedores externos', route: 'finanzas/proveedores-externos' },
    // No "Comprobantes" a secas: los de Liquidación y Facturación son otra cosa.
    { id: 'comprobantesExternos', name: 'Comprobantes externos', route: 'finanzas/comprobantes-externos' },
    // Última a propósito: las seis anteriores son el recorrido del trabajo
    // (Resumen, el circuito de la plata, lo externo); la guía no se visita de paso.
    { id: 'guia', name: 'Guía', route: 'finanzas/guia' },
  ];

  /** Pestaña activa derivada de la URL real (ver tabs-url.util). */
  get selectedTab(): string {
    return tabActivaDesdeUrl(this.tabs, this.router.url);
  }

  constructor(private router: Router) {}

  selectTab(tabId: string): void {
    const tab = this.tabs.find(t => t.id === tabId);
    if (tab) this.router.navigate([tab.route]);
  }
}
