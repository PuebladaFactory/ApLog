import { Component } from '@angular/core';

/** Guía de Finanzas: el circuito de una operación hasta cobrarse y el
 *  vocabulario de las pantallas del módulo. Texto estático: no lee datos, no
 *  inyecta servicios ni tiene estado. El texto vive en la plantilla, que es
 *  donde se edita. Cambiar una regla de Finanzas (un umbral, un tramo, una
 *  condición de estado, un prefijo de numeración) implica actualizarla. */
@Component({
  selector: 'app-finanzas-guia',
  standalone: false,
  templateUrl: './finanzas-guia.component.html',
  styleUrl: './finanzas-guia.component.scss',
})
export class FinanzasGuiaComponent { }
