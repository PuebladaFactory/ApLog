import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { FinanzasNuevaControlComponent } from './control/finanzas-nueva-control.component';
import { FinanzasCuentasComponent } from './cuentas/finanzas-cuentas.component';
import { FinanzasMovimientosComponent } from './movimientos/finanzas-movimientos.component';
import { CuentaEntidadComponent } from './cuenta-entidad/cuenta-entidad.component';
import { FinanzasAntiguedadComponent } from './antiguedad/finanzas-antiguedad.component';
import { FinanzasResumenComponent } from './resumen/finanzas-resumen.component';
import { FinanzasProveedoresExternosComponent } from './proveedores-externos/finanzas-proveedores-externos.component';
import { FinanzasComprobantesExternosComponent } from './comprobantes-externos/finanzas-comprobantes-externos.component';
import { FinanzasGuiaComponent } from './guia/finanzas-guia.component';

const routes: Routes = [
  {
    path: '',
    component: FinanzasNuevaControlComponent,
    children: [
      { path: '', redirectTo: 'resumen', pathMatch: 'full' },
      { path: 'resumen', component: FinanzasResumenComponent },
      { path: 'cuentas', component: FinanzasCuentasComponent },
      { path: 'antiguedad', component: FinanzasAntiguedadComponent },
      { path: 'movimientos', component: FinanzasMovimientosComponent },
      // Hereda el canMatch de 'finanzas' (dev/admin/demo, lee finanzas): sin roles propios.
      { path: 'proveedores-externos', component: FinanzasProveedoresExternosComponent },
      { path: 'comprobantes-externos', component: FinanzasComprobantesExternosComponent },
      // Hereda el canMatch de 'finanzas' (dev/admin/demo, lee finanzas): sin roles propios.
      { path: 'guia', component: FinanzasGuiaComponent },
      { path: 'cuenta/:tipo/:id', component: CuentaEntidadComponent },
    ],
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class FinanzasNuevaRoutingModule { }
