import { Component, HostBinding, Input, OnInit } from '@angular/core';
import { ModuloPermiso, AccionPermiso } from 'src/app/interfaces/permiso';
import { PermisosService } from 'src/app/servicios/permisos/permisos.service';

@Component({
    selector: 'app-btn-agregar',
    template: `
<!-- <button class="btn btn-success"  style="border-radius: 10%;  margin: 10px;"
[disabled]=disabled>
<i *ngIf="name !== 'Vehiculo'" class="fa fa-plus" style=" vertical-align: middle;"></i>
<i *ngIf="name === 'Vehiculo'" class="fa fa-car" style=" vertical-align: middle;"></i>

{{name || "Agregar"}}
</button> -->


@if (name === 'Cerrar' && visible) {
  <button class="btn azul mt-2" type="submit" [disabled]=disabled>
    Cerrar Operación
  </button>
}

@if (name === 'Guardar' && visible) {
  <button class="btn azul mt-2" type="submit" [disabled]=disabled>
    Guardar
  </button>
}

@if (name === 'Descargar Legajo' && visible) {
  <button class="btn azul mt-2" type="submit" [disabled]=disabled>
    Descargar Legajo
  </button>
}

@if (name === 'GuardarClaro' && visible) {
  <button class="btn btn-outline-secondary mt-2" type="submit" [disabled]=disabled>
    Guardar
  </button>
}

@if (name === 'GuardarCambios' && visible) {
  <button class="btn btn-secondary mt-2" type="submit" [disabled]=disabled>
    Guardar los cambios
  </button>
}

@if (name === 'GuardarCambiosClaro' && visible) {
  <button class="btn azul  mt-2" type="submit" [disabled]=disabled>
    Guardar los cambios
  </button>
}

@if (name === 'guardarTarifa' && visible) {
  <button class="btn azul  mt-2" type="submit" [disabled]=disabled>
    Guardar Nueva Tarifa
  </button>
}

@if (name === 'editarTarifa' && visible) {
  <button class="btn azul  mt-2" type="submit">
    Editar última Tarifa
  </button>
}

@if (name === 'Agregar' && visible) {
  <button class="btn azul mt-2" type="submit" [disabled]=disabled>
    Agregar
  </button>
}

@if (name === 'Confirmar' && visible) {
  <button class="btn azul mt-2" type="submit" [disabled]=disabled>
    Confirmar
  </button>
}

@if (name === 'Agregar Contacto' && visible) {
  <button class="btn btn-secondary mt-2" type="submit" [disabled]=disabled>
    Agregar Contacto
  </button>
}

@if (name === 'AgregarContactoClaro' && visible) {
  <button class="btn btn-outline-secondary mt-2" type="submit" [disabled]=disabled>
    Agregar Contacto
  </button>
}

@if (name === 'Facturar' && visible) {
  <button class="btn btn-secondary mt-2" type="submit" [disabled]=disabled>
    Facturar
  </button>
}

@if (name === 'Pagar' && visible) {
  <button class="btn btn-primary mt-2" type="submit" [disabled]=disabled>
    Pagar
  </button>
}


@if (name === 'Factura' && visible) {
  <button class="btn btn-light m-0 verde"  style="border-radius: 10%;  margin: 10px;"
    [disabled]=disabled>
    <svg  xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-currency-dollar" viewBox="0 0 16 16">
      <path d="M4 10.781c.148 1.667 1.513 2.85 3.591 3.003V15h1.043v-1.216c2.27-.179 3.678-1.438 3.678-3.3 0-1.59-.947-2.51-2.956-3.028l-.722-.187V3.467c1.122.11 1.879.714 2.07 1.616h1.47c-.166-1.6-1.54-2.748-3.54-2.875V1H7.591v1.233c-1.939.23-3.27 1.472-3.27 3.156 0 1.454.966 2.483 2.661 2.917l.61.162v4.031c-1.149-.17-1.94-.8-2.131-1.718zm3.391-3.836c-1.043-.263-1.6-.825-1.6-1.616 0-.944.704-1.641 1.8-1.828v3.495l-.2-.05zm1.591 1.872c1.287.323 1.852.859 1.852 1.769 0 1.097-.826 1.828-2.2 1.939V8.73z"/>
    </svg>
  </button>
}

@if (name === 'FacturaColor' && visible) {
  <button class="btn btn-success success m-0"  style="border-radius: 10%;  margin: 10px;"
    [disabled]=disabled>
    <svg  xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-currency-dollar" viewBox="0 0 16 16">
      <path d="M4 10.781c.148 1.667 1.513 2.85 3.591 3.003V15h1.043v-1.216c2.27-.179 3.678-1.438 3.678-3.3 0-1.59-.947-2.51-2.956-3.028l-.722-.187V3.467c1.122.11 1.879.714 2.07 1.616h1.47c-.166-1.6-1.54-2.748-3.54-2.875V1H7.591v1.233c-1.939.23-3.27 1.472-3.27 3.156 0 1.454.966 2.483 2.661 2.917l.61.162v4.031c-1.149-.17-1.94-.8-2.131-1.718zm3.391-3.836c-1.043-.263-1.6-.825-1.6-1.616 0-.944.704-1.641 1.8-1.828v3.495l-.2-.05zm1.591 1.872c1.287.323 1.852.859 1.852 1.769 0 1.097-.826 1.828-2.2 1.939V8.73z"/>
    </svg>
  </button>
}
<!-- Marca "lista para cerrar" de tablero-op (cierre en lote, bloque 4): un botón
     de tres estados como tres variantes; el caller elige el name según la marca
     y el pedido en curso. Contorno = sin marcar, relleno = marcada, contorno con
     spinner = guardando (UX-5: no adelanta el resultado que el servidor todavía
     no confirmó). El spinner ocupa 16 × 16, como el svg de las otras dos, para
     que el botón no cambie de tamaño. -->
@if (name === 'ListaParaCerrar' && visible) {
  <button class="btn btn-outline-primary m-0"  style="border-radius: 10%;  margin: 10px;"
    [disabled]=disabled>
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-flag" viewBox="0 0 16 16">
      <path d="M14.778.085A.5.5 0 0 1 15 .5V8a.5.5 0 0 1-.314.464L14.5 8l.186.464-.003.001-.006.003-.023.009a12 12 0 0 1-.397.15c-.264.095-.631.223-1.047.35-.816.252-1.879.523-2.71.523-.847 0-1.548-.28-2.158-.525l-.028-.01C7.68 8.71 7.14 8.5 6.5 8.5c-.7 0-1.638.23-2.437.477A20 20 0 0 0 3 9.342V15.5a.5.5 0 0 1-1 0V.5a.5.5 0 0 1 1 0v.282c.226-.079.496-.17.79-.26C4.606.272 5.67 0 6.5 0c.84 0 1.524.277 2.121.519l.043.018C9.286.788 9.828 1 10.5 1c.7 0 1.638-.23 2.437-.477a20 20 0 0 0 1.349-.476l.019-.007.004-.002h.001M14 1.221c-.22.078-.48.167-.766.255-.81.252-1.872.523-2.734.523-.886 0-1.592-.286-2.203-.534l-.008-.003C7.662 1.21 7.139 1 6.5 1c-.669 0-1.606.229-2.415.478A21 21 0 0 0 3 1.845v6.433c.22-.078.48-.167.766-.255C4.576 7.77 5.638 7.5 6.5 7.5c.847 0 1.548.28 2.158.525l.028.01C9.32 8.29 9.86 8.5 10.5 8.5c.668 0 1.606-.229 2.415-.478A21 21 0 0 0 14 7.655V1.222z"/>
    </svg>
  </button>
}
@if (name === 'ListaParaCerrarColor' && visible) {
  <button class="btn btn-primary m-0"  style="border-radius: 10%;  margin: 10px;"
    [disabled]=disabled>
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-flag-fill" viewBox="0 0 16 16">
      <path d="M14.778.085A.5.5 0 0 1 15 .5V8a.5.5 0 0 1-.314.464L14.5 8l.186.464-.003.001-.006.003-.023.009a12 12 0 0 1-.397.15c-.264.095-.631.223-1.047.35-.816.252-1.879.523-2.71.523-.847 0-1.548-.28-2.158-.525l-.028-.01C7.68 8.71 7.14 8.5 6.5 8.5c-.7 0-1.638.23-2.437.477A20 20 0 0 0 3 9.342V15.5a.5.5 0 0 1-1 0V.5a.5.5 0 0 1 1 0v.282c.226-.079.496-.17.79-.26C4.606.272 5.67 0 6.5 0c.84 0 1.524.277 2.121.519l.043.018C9.286.788 9.828 1 10.5 1c.7 0 1.638-.23 2.437-.477a20 20 0 0 0 1.349-.476l.019-.007.004-.002h.001"/>
    </svg>
  </button>
}
@if (name === 'ListaParaCerrarCargando' && visible) {
  <button class="btn btn-outline-primary m-0"  style="border-radius: 10%;  margin: 10px;"
    [disabled]=disabled>
    <span class="spinner-border align-middle" style="--bs-spinner-width: 16px; --bs-spinner-height: 16px; --bs-spinner-border-width: 2px;" aria-hidden="true"></span>
    <span class="visually-hidden">Guardando…</span>
  </button>
}
@if (name === 'electronica' && visible){
  <button class="btn btn-success success m-0" [disabled]=disabled>
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-card-list" viewBox="0 0 16 16">
      <path d="M14.5 3a.5.5 0 0 1 .5.5v9a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5v-9a.5.5 0 0 1 .5-.5zm-13-1A1.5 1.5 0 0 0 0 3.5v9A1.5 1.5 0 0 0 1.5 14h13a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 14.5 2z"/>
      <path d="M5 8a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7A.5.5 0 0 1 5 8m0-2.5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1-.5-.5m0 5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1-.5-.5m-1-5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0M4 8a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0m0 2.5a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0"/>
    </svg>
  </button>
}
`,
    styles: [
        `
     .verde:hover{
        background-color: lightgreen;
        color: black;
        border-color: black;
      }

    .azul{
        background-color: #3d8bfd;
        color: white;
    }  
    .azul:hover{
        background-color: #0d6efd;
        color: white;
    }  
    
    .success:hover{
      background-color: #f8f9fa;
      color: #198754   ;
      border-color: #198754 ;
    }


  `
    ],
    standalone: false
})
export class BtnAgregarComponent implements OnInit {

  @Input() name?: string;
  @Input() disabled!: boolean;
  @Input() modulo?: ModuloPermiso;
  @Input() accion?: AccionPermiso;

  constructor(private permisosService: PermisosService) { }

  get visible(): boolean {
    return !this.modulo || this.permisosService.puede(this.modulo, this.accion);
  }

  // El (click) de los llamados a los cuatro app-btn-* (39 al 2026-12-15, todos
  // con (click)) está en el host, no en el <button> interno (estos componentes
  // nunca definieron @Output() click — Angular lo trata como listener DOM
  // nativo del host). El <button [disabled]>
  // bloquea clics dentro de su propia caja, pero el margen del botón es
  // layout del host: un clic ahí no toca el <button> y el listener del
  // host lo dispara igual. pointer-events:none en el host cierra ese
  // agujero sin tocar la sintaxis (click)="..." existente.
  @HostBinding('style.pointer-events') get pointerEvents(): string | null {
    return this.disabled ? 'none' : null;
  }

  ngOnInit(): void {
  }

}
