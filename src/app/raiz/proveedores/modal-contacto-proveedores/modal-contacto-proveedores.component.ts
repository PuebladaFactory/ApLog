import { Component, Input, OnInit } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { Contacto } from 'src/app/interfaces/proveedor';
import { ValidarService } from 'src/app/servicios/validar/validar.service';
import Swal from 'sweetalert2';

@Component({
    selector: 'app-modal-contacto-proveedores',
    templateUrl: './modal-contacto-proveedores.component.html',
    styleUrls: ['./modal-contacto-proveedores.component.scss'],
    standalone: false
})
export class ModalContactoProveedoresComponent implements OnInit {

  @Input() fromParent:any;

  modo: string = "alta";
  formContacto:any;
  contacto!: Contacto;

  constructor(private fb: FormBuilder, public activeModal: NgbActiveModal){
    this.formContacto = this.fb.group({      
      puesto: ["",[Validators.required]], 
      apellido: ["",[Validators.required, Validators.maxLength(30), ValidarService.soloLetras]],
      nombre: ["",[Validators.required, Validators.maxLength(30), ValidarService.soloLetras]],      
      telefono: ["",[Validators.required, Validators.minLength(10), Validators.maxLength(10), ValidarService.soloNumeros]],
      email: ["",[Validators.email]],
    })
  }

  ngOnInit(): void {    
    this.modo = this.fromParent?.modo === "editar" ? "editar" : "alta";

    if(this.modo === "editar" && this.fromParent?.item){
      this.contacto = structuredClone(this.fromParent.item);
      this.armarForm();
    }
  }

  armarForm(){
    this.formContacto.patchValue({
      puesto: this.contacto.puesto ?? "",
      apellido: this.contacto.apellido ?? "",
      nombre: this.contacto.nombre ?? "",
      telefono: this.contacto.telefono != null ? String(this.contacto.telefono) : "",
      email: this.contacto.email ?? "",
    });
  }

  guardarContacto(){
    if (this.formContacto.valid) {
      this.contacto = this.formContacto.value;
      //console.log(this.contacto);
      this.activeModal.close(this.contacto)    
      //this.formContacto.reset();    
    } else {
      this.mensajesError("El formulario contiene errores")
    }
  }

  hasError(controlName: string, errorName: string): boolean {
      const control = this.formContacto.get(controlName);
      return control?.hasError(errorName) && control.touched;
    }
  
  mensajesError(msj:string){
    Swal.fire({
      icon: "error",
      //title: "Oops...",
      text: `${msj}`
      //footer: `${msj}`
    });
  }

}
