/* Herramientas de la migración a Vantruck — el contrato de una herramienta (H0).
 *
 * Cada herramienta (H0, H1…) declara quién es y sabe PREPARAR su plan sin escribir nada.
 * El ejecutor común (`EjecutorMigracion`) hace el resto: la guarda de acceso, la validación
 * del plan, la simulación, la confirmación, los lotes, la bitácora y la verificación. Una
 * herramienta no escribe por su cuenta ni inyecta `LogRegistroService` (RD13). */

import { EscrituraBatch } from 'src/app/servicios/database/db-firestore.service';

/** Lo que el ejecutor le da a un trabajo previo. */
export interface ContextoTrabajoPrevio {
  alAvanzar: (mensaje: string) => void;
  /** Renueva la marca de actividad de la sesión: un trabajo largo no tiene clics. */
  renovarSesion: () => void;
}

/** Lo que deja un trabajo previo: escrituras que se suman a las del plan, y avisos. */
export interface ResultadoTrabajoPrevio {
  escrituras: EscrituraBatch[];
  avisos: string[];
}

export interface PlanHerramienta {
  /** Todo lo que la herramienta va a escribir. Se valida entero antes del primer lote. */
  escrituras: EscrituraBatch[];
  /** Cifras propias de la herramienta. Si cambian entre la simulación y la ejecución, no
   *  se escribe. */
  conteos: Record<string, number>;
  /** Lo que conviene mirar y no impide ejecutar. */
  avisos: string[];
  /** Lo que impide ejecutar. */
  bloqueos: string[];
  /** El detalle para el informe descargable (puede tener datos del cliente). */
  informe?: unknown;
  /** Lo que la herramienta hace y no es una escritura de Firestore (H9 copia archivos). Corre
   *  sólo al EJECUTAR, después de 'iniciada' y antes del primer lote. Si lanza, no se escribe
   *  ningún lote y la bitácora queda en 'iniciada'. */
  trabajoPrevio?: (contexto: ContextoTrabajoPrevio) => Promise<ResultadoTrabajoPrevio>;
  /** Relee lo escrito y lo compara contra lo calculado. Devuelve los problemas. */
  verificar: () => Promise<string[]>;
}

export interface HerramientaMigracion {
  /** 'H0', 'H1'… (runbook, "Herramientas por construir"). */
  id: string;
  titulo: string;
  /** Paso del runbook ('4.3', o 'todos' para H0). */
  paso: string;
  /** Ids de las herramientas cuya última corrida tiene que estar 'terminada'. */
  dependeDe: readonly string[];
  /** Si se puede volver a correr sobre su propia salida sin restaurar un punto de control. */
  reejecutable: boolean;
  /** Escrituras por commit, de 1 a 500; sin él, 500. Firestore también limita el tamaño de un
   *  commit, contando las entradas de índice: la que reescribe documentos grandes declara menos. */
  tamanioLote?: number;
  /** Ayuda para la pantalla: qué hace y qué cifras esperar sobre la copia. */
  ayuda: readonly string[];
  /** Lee y calcula. NO escribe. */
  preparar(alAvanzar?: (mensaje: string) => void): Promise<PlanHerramienta>;
}
