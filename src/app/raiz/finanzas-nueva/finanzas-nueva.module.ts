import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { SharedModule } from 'src/app/shared/shared.module';
import { FinanzasNuevaRoutingModule } from './finanzas-nueva-routing.module';
import { FinanzasNuevaControlComponent } from './control/finanzas-nueva-control.component';
import { FinanzasCuentasComponent } from './cuentas/finanzas-cuentas.component';
import { RegistrarMovimientoComponent } from './modales/registrar-movimiento/registrar-movimiento.component';
import { FinanzasMovimientosComponent } from './movimientos/finanzas-movimientos.component';
import { DetalleMovimientoComponent } from './modales/detalle-movimiento/detalle-movimiento.component';
import { ImputarSaldoComponent } from './modales/imputar-saldo/imputar-saldo.component';
import { CuentaEntidadComponent } from './cuenta-entidad/cuenta-entidad.component';
import { FinanzasAntiguedadComponent } from './antiguedad/finanzas-antiguedad.component';
import { FinanzasResumenComponent } from './resumen/finanzas-resumen.component';
import { RegistrarAjusteComponent } from './modales/registrar-ajuste/registrar-ajuste.component';
import { SaldoSinImputarComponent } from './modales/saldo-sin-imputar/saldo-sin-imputar.component';
import { HistoriaComprobanteComponent } from './modales/historia-comprobante/historia-comprobante.component';
import { FinanzasProveedoresExternosComponent } from './proveedores-externos/finanzas-proveedores-externos.component';
import { ProveedorExternoAltaComponent } from './modales/proveedor-externo-alta/proveedor-externo-alta.component';
import { GestionCategoriasComprobanteComponent } from './modales/gestion-categorias-comprobante/gestion-categorias-comprobante.component';
import { FinanzasComprobantesExternosComponent } from './comprobantes-externos/finanzas-comprobantes-externos.component';
import { TablaInformeComprobantesComponent } from './comprobantes-externos/tabla-informe/tabla-informe-comprobantes.component';
import { ComprobanteExternoAltaComponent } from './modales/comprobante-externo-alta/comprobante-externo-alta.component';
import { FinanzasGuiaComponent } from './guia/finanzas-guia.component';

/** Módulo Finanzas — camino nuevo (Frente Finanzas), en paralelo a
 *  raiz/finanzas (módulo viejo, se retira al cerrar el frente). Solo lazy
 *  desde raiz-routing (`finanzas`): NO se importa en RaizModule. */
@NgModule({
  declarations: [
    FinanzasNuevaControlComponent,
    FinanzasCuentasComponent,
    RegistrarMovimientoComponent,
    FinanzasMovimientosComponent,
    DetalleMovimientoComponent,
    ImputarSaldoComponent,
    CuentaEntidadComponent,
    HistoriaComprobanteComponent,
    FinanzasAntiguedadComponent,
    FinanzasResumenComponent,
    RegistrarAjusteComponent,
    SaldoSinImputarComponent,
    FinanzasProveedoresExternosComponent,
    ProveedorExternoAltaComponent,
    GestionCategoriasComprobanteComponent,
    FinanzasComprobantesExternosComponent,
    TablaInformeComprobantesComponent,
    ComprobanteExternoAltaComponent,
    FinanzasGuiaComponent,
  ],
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    SharedModule,
    FinanzasNuevaRoutingModule,
  ],
})
export class FinanzasNuevaModule { }
