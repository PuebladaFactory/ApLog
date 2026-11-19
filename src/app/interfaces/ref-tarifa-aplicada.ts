// Referencia congelada a la tarifa efectivamente aplicada a UN lado de una
// operación. Sirve para general/especial/personalizada por igual — no hace
// falta una interfaz de snapshot por nivel.
// Se elige antes del alta (operaciones-editor / generador, vía
// ResolucionTarifaOpService) y se congela en el alta (calcularAlta la exige).
// calcularCierre (cierre, edición de InformeOp, restaurar) reutiliza esta
// misma referencia con valores actualizados, sin volver a resolverla.
// La mueve un solo gesto: el recálculo por vigencia
// (OperacionService.recalcularPorVigencia, frente vigencia de tarifas), que la
// re-apunta a la versión del MISMO linaje que rige en op.fecha, con la misma
// sección y categoría (refReapuntada; si no coinciden por orden y nombre,
// no la mueve). Tampoco ahí se vuelve a resolver la jerarquía de tarifas.
export interface RefTarifaAplicada {
  idTarifa: string;
  nivel: 'general' | 'especial' | 'personalizada';   // eventual no usa esta referencia
  nombreTarifa: string;       // exhibición histórica
  seccion: number;
  // Nombre de la sección al momento de resolver — igual que nombreCategoria,
  // exhibición histórica. null cuando la sección no tiene nombre (tarifas de
  // sección única: general/especial/personalizada por km con 1 sola sección),
  // mismo criterio que Seccion<T>.nombre. Documentos creados ANTES de este
  // campo no lo tienen en Firestore — al leerlos tratar como null (?? null),
  // mismo precedente que versionAnteriorId en tarifa.ts.
  nombreSeccion: string | null;
  categoria: number;
  nombreCategoria: string;    // exhibición histórica
}
