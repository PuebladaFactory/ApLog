# Diseño — Cierre de operaciones en lote

Fecha: 2026-11-15 · Rama: `refactor` · Auditoría: `docs/auditorias/cierre-de-operacion.md`

**Estado: terminado (2026-11-17).** Los ocho bloques están implementados: `4c7c672` (1),
`4f00a41` (2), `2f14527` (3), `1f21f0e` (4), `eeea969` (5), `0a919fd` (6), `ae272f9` (7) y
el cierre documental (8). Este documento es el registro del diseño y de dónde la
implementación lo precisó o lo corrigió (las notas "Implementado" de cada bloque). El estado
vigente del código vive en CLAUDE.md ("Coordinadores cerrarOperacion / editarOperacion y el
cierre en lote") y en la skill `modulo-operaciones`; lo que el frente dejó abierto, en
CLAUDE.md → "Deuda abierta".

Las referencias del tipo "A2", "B3" o "D2" son secciones de esa auditoría. El relevamiento del
cierre individual vive ahí y no se repite acá.

## Alcance funcional

Cerrar varias operaciones abiertas en un solo gesto, en vez de una por una. El usuario filtra en
`tablero-op`, el sistema propone el conjunto, el usuario lo revisa y confirma. **No es
automatización**: no hay ningún disparador programado y ningún cierre ocurre sin confirmación.

El frente no es un `for` sobre `cerrarOperacion`. `cerrarOperacion` corre una transacción por
operación: veinte cierres son veinte transacciones y un lote puede quedar a mitad. Lo que el
frente agrega es:

1. **La marca** con la que el usuario declara que una operación está lista para cerrar.
2. **La validación previa** sobre todo el conjunto, antes de escribir nada.
3. **El resultado por operación**, con progreso, Detener y corte por fallas consecutivas.

Y, como prerrequisito, arreglos en los dos coordinadores que el lote ejercita más que el camino
individual: `cerrarOperacion` (bloque 1) y `editarOperacion` (bloque 2).

### Principio: factibilidad no es juicio

**Qué operaciones están listas para cerrar lo decide el usuario, no el sistema.** El dominio
tiene ceros y ausencias legítimas: una operación con 0 km, sin documentación o sin adicional es
válida. Esa distinción decide qué se muestra como bloqueo y qué como aviso:

| | Factibilidad | Juicio |
|---|---|---|
| Qué es | Lo que haría fallar o corromper la escritura | Si la operación está lista |
| Quién decide | El sistema | El usuario |
| Cómo se muestra | Bloqueo, con el motivo. No se puede forzar | Aviso informativo, destacado. Nunca bloquea |
| Ejemplos | Ciclo distinto de `'abierta'`, banderas de proforma o liquidación, `resumenProcesado`, InformeOp preexistente, `valoresNuevos` que no se pueden calcular o que no coinciden con el recálculo, `km` o multiplicadores que no son números | 0 km, sin documentación, sin adicional, un lado que calcula cero, sin marcar |

Ninguna regla de juicio puede pasar a la columna de factibilidad sin una decisión de diseño
explícita. Si un caso nuevo aparece, la pregunta es "¿esto rompe la escritura?", no "¿esto
parece raro?".

### Qué no hace

- No decide por el usuario qué está listo: la marca la pone siempre un gesto explícito.
- No reimplementa el cierre ni arma un camino paralelo: cada cierre es una llamada a
  `OperacionService.cerrarOperacion`.
- No coordina pestañas ni usuarios: la relectura dentro de las transacciones es el lock.
- No toca permisos, reglas ni índices (ver "Permisos").

## Modelo de datos

### La marca: `listaParaCerrar`

`interfaces/operacion.ts`:

```ts
/** Declaración de que una operación abierta está lista para cerrar.
 *  Molde: Anulacion (interfaces/anulacion.ts). `usuario`: email.
 *  `instante`: ISO 8601 UTC completo. */
export interface MarcaListaParaCerrar {
  usuario: string;
  instante: string;
}

export interface Operacion {
  // …
  /** Ausente o null = no marcada. La pone sólo un gesto explícito del
   *  usuario (modal de detalle o toggle de la fila de tablero-op). */
  listaParaCerrar?: MarcaListaParaCerrar | null;
}
```

- **Opcional en el tipo** porque los documentos existentes no lo tienen. El alta
  (`OperacionFactoryService.crearOperacionBase`) escribe `null`. Nunca se asigna `undefined`: el
  SDK rechaza el commit (B2, último párrafo).
- **Objeto y no booleano, a propósito.** Cuando exista el camino automático, el sistema va a
  poder *proponer* la marca, y eso exige distinguir "la marcó el usuario" de "la propuso el
  sistema". Un booleano no puede y cambiarlo después es migrar datos. Hoy el único origen es el
  usuario; el campo de origen se agrega cuando haga falta.
- **No reusa `lockLiquidacion`**: es campo muerto (B4) y darle un significado nuevo dejaría un
  nombre que miente. Sigue registrado como deuda aparte.
- **El cierre la conserva.** Una operación cerrada con marca es inofensiva: documenta quién la
  declaró lista. No interviene en nada después del cierre.
- **Lo que la alerta de la fase 1 va a mirar.** La alerta futura "operaciones sin datos de
  cierre a X días" usa exactamente este criterio: `estado.ciclo === 'abierta'` + antigüedad
  por `fecha` + `listaParaCerrar` ausente o `null`. El frente que la construya no inventa otro.

### Quién pone y quién borra la marca

**Ponerla** es siempre un gesto explícito:

- el checkbox "Lista para cerrar" del modal de detalle, en modo `editar` sobre una abierta,
  junto con la carga de datos;
- el toggle de la fila de `tablero-op`, para las operaciones que no necesitan ninguna edición y
  no tienen por qué obligar a abrir un modal.

**Borrarla**: cualquier escritura que cambie `valoresNuevos` borra una marca **heredada**, con
una sola excepción: una edición en la que el único dato que cambió es `documentacion` la
conserva (`documentacion` no interviene en ningún cálculo, B2; borrarla ahí saca la operación
del lote sin que el usuario se entere cuando llega una foto a la tarde).

La regla, escrita para que no haya dos lecturas:

| La escritura trae… | Resultado |
|---|---|
| Una marca **distinta de la de la base** y `null` (el usuario la quitó en este gesto) | `null` |
| Una marca **distinta de la de la base** y no nula (el usuario la puso en este gesto) | La marca nueva, cambie lo que cambie |
| La **misma** marca que la base (no la tocó: la marca es la **heredada**, la del documento releído), y el documento no tiene marca | `null` |
| Heredada y `valoresNuevos` igual al del documento releído | Se conserva la del documento |
| Heredada, `valoresNuevos` cambió, y el único campo de datos distinto del documento es `documentacion` | Se conserva la del documento |
| Heredada y `valoresNuevos` cambió por cualquier otra cosa (incluido un recálculo sin ningún dato distinto) | `null` |

"Campo de datos" = los de `CAMPOS_DE_LA_EDICION` salvo `valoresNuevos` (bloque 2): los demás
campos de primer nivel son los tomados del documento, iguales por construcción, y la marca
misma. Va en una función pura, `marcaResultante(base, actual, nueva)` (bloque 3), con tests.

**Contra qué se compara, y por qué no siempre contra lo mismo.** Es la tercera vez que aparece
una comparación en el frente, y va a volver en los bloques 5 y 7. Depende de qué se pregunta:

- 1.1 compara el recálculo contra el objeto recibido: *¿este objeto es coherente consigo
  mismo?*
- 1.5 y el bloque 2 comparan la base contra el documento releído: *¿cambió el mundo abajo
  mío?*
- `marcaResultante` compara la copia contra la base: *¿lo cambió este gesto?* Después, para la
  marca heredada, mira el documento releído (el valor vigente y si `valoresNuevos` cambió).

La comparación contra el documento releído no sirve para decidir si el usuario tocó la marca
porque no distingue "lo cambió el usuario" de "lo cambió otro": si otra pestaña marcó en el
medio, la copia vieja trae `null` y se leería como "la quitó"; si otra pestaña desmarcó, la
copia vieja trae la marca y se leería como "la puso", resucitando una marca retirada —lo que la
guarda `'desmarcada'` del bloque 7 busca evitar—. `listaParaCerrar` no entra en la comparación
del bloque 2 (es un campo calculado, ver bloque 3), así que nada más lo atajaría.

> **Por qué "heredada" y no "cualquier escritura":** leído al pie de la letra, "cualquier
> escritura que cambie `valoresNuevos` borra la marca" hace imposible el primer caso de uso
> —cargar los km en el modal y marcar en el mismo gesto—, porque cargar los km cambia
> `valoresNuevos`. La regla borra la marca que venía de antes, no la que el usuario acaba de
> poner.

**Escritores de `valoresNuevos` sobre una abierta, y qué hace cada uno:**

| Escritor | Qué hace con la marca |
|---|---|
| `OperacionService.editarOperacion` | Aplica `marcaResultante` (bloque 3) |
| `OperacionService.restaurarOperacion` | `null` siempre: **cuarto reset** (bloque 3) |
| `OperacionService.altaDesdeAsignacion` | Nace `null` |
| `OperacionService.cerrarOperacion` | La conserva (la operación deja de estar abierta) |
| `InformeOpService.armarEscriturasEdicion` | Sólo opera sobre cerradas: la marca ya no significa nada. No se toca |
| Recálculo por vigencia, `OperacionService.recalcularPorVigencia` (*nota 2026-11-24: antes "Herramienta de recálculo de tarifas (en `main`, sin portar)"; la implementó el frente vigencia de tarifas y recálculo, `docs/disenos/vigencia-de-tarifas-y-recalculo.md`*) | La pone en `null` en toda abierta que reescribe (`CAMPOS_DEL_RECALCULO_DE_ABIERTA`), cambien o no los números |

La herramienta de recálculo es el único caso que la comparación del bloque 1 no agarraría:
deja documento y cálculo sincronizados, así que el cierre pasaría con valores que el usuario
nunca revisó.

### Tipos del lote

En un archivo nuevo, `interfaces/cierre-lote.ts`:

```ts
import { ConId } from '…';
import { Operacion } from './operacion';

/** Avisos informativos (juicio): nunca bloquean. Estar sin marcar no es
 *  un aviso: es un grupo propio de la confirmación (ver bloque 6). */
export type AvisoCierre =
  | 'sinKm'                  // km === 0
  | 'sinDocumentacion'       // documentacion vacía
  | 'sinAdicional'           // adExtra === null
  | 'multiplicadorCero'      // algún multiplicador en 0 → ese lado entero en 0
  | 'eventualValorCero'      // eventual con valor 0 en algún lado
  | 'acompanianteSinCantidad'// acompaniante true con cantidad 0 → acompañante 0
  | 'acompEventualSinGeneral'// eventual sin General vigente a la fecha → acompañante 0
  | 'totalCero';             // aCobrar o aPagar en 0

export interface OpCerrable {
  op: ConId<Operacion>;
  avisos: AvisoCierre[];
}

export interface OpRechazada {
  op: ConId<Operacion>;
  motivo: string;
}

/** Resultado de la pasada de factibilidad sobre la selección. Los cuatro
 *  grupos de la confirmación (bloque 6). */
export interface ValidacionLote {
  cerrablesMarcadas: OpCerrable[];       // pasan la factibilidad, con marca
  cerrablesSinMarcar: OpCerrable[];      // pasan la factibilidad, seleccionadas sin marca
  rechazadas: OpRechazada[];             // no pasan, con el motivo
  abiertasSinMarcar: ConId<Operacion>[]; // del filtro, sin marca y no seleccionadas
}

/** Lo que el modal le entrega al lote: los tildados de los grupos 1 y 2 de
 *  la confirmación, separados por el grupo por el que entraron (bloque 6). */
export interface SeleccionLote {
  marcadas: ConId<Operacion>[];
  sinMarcar: ConId<Operacion>[];
}

export type GrupoLote = 'marcadas' | 'sinMarcar';

export type EstadoCierreEnLote =
  | 'cerrada'
  | 'fallo'        // se intentó y cerrarOperacion devolvió exito: false (cuenta para el corte)
  | 'omitida'      // no se intentó: cambió entre la revisión y su turno (motivo en MotivoOmision)
  | 'sinProcesar'; // Detener o corte por fallas consecutivas

export type MotivoOmision =
  | 'noEsta'       // ya no está en memoria (baja, cambio de fecha)
  | 'cambio'       // rechazoCierre sobre la copia fresca ya no la deja pasar
  | 'desmarcada';  // entró por marcadas y perdió la marca mientras corría el lote (bloque 7)

export interface ResultadoCierreEnLote {
  op: ConId<Operacion>;
  grupo: GrupoLote;
  estado: EstadoCierreEnLote;
  motivoOmision?: MotivoOmision;
  mensaje?: string;
}

export interface ResumenEjecucionLote {
  resultados: ResultadoCierreEnLote[];
  fin: 'completo' | 'detenido' | 'fallasConsecutivas';
}
```

Los nombres internos pueden cambiar al implementar; lo que no cambia es la separación entre
avisos (lista cerrada de juicio) y motivos de rechazo (texto, factibilidad).

### Constantes

En `CierreLoteService`:

```ts
/** Tope de operaciones por lote. Baranda contra un gesto inusual (cerrar
 *  un mes entero), no restricción del uso normal: un día de trabajo en demo
 *  son ~20 operaciones (agosto 2026: 508 en el mes). Confirmado por la
 *  medición de contención en demo (bloque 7, "Medición de contención"). */
static readonly MAX_OPERACIONES_LOTE = 100;

/** Fallas seguidas que cortan la ejecución: una es un accidente, tres son
 *  el entorno (red, permisos, contención). */
static readonly FALLAS_CONSECUTIVAS_CORTE = 3;
```

## Bloques de implementación

Cada bloque deja el código compilando y pasa los cuatro pasos del hook (ver "Verificación").
Cada uno actualiza la documentación que invalida (CLAUDE.md, skills) en el mismo bloque.

### Bloque 1 — Coordinador del cierre

Archivos: `servicios/operaciones/operacion.service.ts`, `shared/utils/cierre-op.util.ts`
(nuevo) y su `.spec.ts`, y los tres callers de `cerrarOperacion` por la firma de 1.5:
`raiz/operaciones/modal-detalle-op/modal-detalle-op.component.ts`,
`servicios/desarrollo/generador-operaciones.service.ts` (el lote es el tercero, bloque 7).

**El problema de fondo que este bloque cubre: la pérdida de una edición.** `cerrarOperacion`
relee la operación en la transacción sólo para validar `ciclo` y `resumenProcesado`, y escribe
un `update` con todos los campos de primer nivel de la copia que recibió (A5, D2 primer caso).
Si entre que el caller tomó su copia y el commit alguien guardó una edición, esa edición se
pierde sin aviso, aunque la edición sea transaccional (bloque 2): la edición entra, el ciclo
sigue `'abierta'`, el cierre pasa la guarda y pisa. La relectura es un lock contra el **doble
cierre**, no contra la **pérdida de una edición**, y el lote ensancha la ventana por diseño:
separa "cargar los datos" de "cerrar", y el caso que motivó conservar la marca ante cambios de
documentación (el chofer manda una foto a la tarde) es exactamente el que se perdería. 1.5 lo
cubre.

**1.0 Extraer `validarCierre` y el armado.** Hoy no hay un validador del cierre equivalente a
`validarBaja` (A3): las guardas están inline en la transacción o repartidas como `throw` en los
factories. Se extraen dos piezas públicas de `OperacionService`, que usan el coordinador y la
validación del lote (bloque 5), para que las reglas vivan en un solo lugar:

- `validarCierre(op: Operacion): string | null` — molde `validarBaja`. Devuelve el motivo del
  rechazo o `null`. Chequea, en este orden: ciclo `'abierta'`, banderas de proforma y
  liquidación en falso, `resumenProcesado` falso, la guarda de 1.2 y la comparación de 1.1.
  Sobre el objeto recibido: la verdad del ciclo sigue siendo la relectura.
- `armarCierre(op: ConId<Operacion>, msj: string)` — el armado que hoy está en el cuerpo de
  `cerrarOperacion` (cálculo, par de InformeOp, comisiones, resúmenes, registro eventual,
  texto del log). Devuelve las escrituras de negocio, el texto del log y la **operación cerrada
  como objeto nuevo** (1.3). Lanza lo mismo que hoy lanzan los factories. Es puro respecto de
  Firestore: sólo `generarId`, que no hace red (lo dice el JSDoc de `InformeOpService.crearPar`).

`cerrarOperacion` queda: pre-chequeo de InformeOp → `validarCierre` → `armarCierre` →
transacción (relectura, comparación contra la base de 1.5, guardas de ciclo y
`resumenProcesado`, log), igual que hoy en todo lo demás. *(Implementado así: el pre-chequeo
quedó primero, donde estaba, para que el cierre individual vea los mismos errores en el mismo
orden que antes del frente. El lote no lo necesita al revés: valida antes con su consulta
agrupada, bloque 5.)*

**1.1 Recálculo con comparación.** Dentro de `validarCierre`: se recalcula sobre un
`structuredClone` del objeto recibido con `ValoresTarifaService.calcularCierre` **— que muta
su argumento, por eso el clon—** y se compara el `valoresNuevos` resultante con el
`valoresNuevos` del objeto recibido. Si difieren, rechaza con un mensaje que mande a abrir la
operación (ej. "Los valores guardados de la operación N no coinciden con los de su tarifa. Abrila
desde el tablero, revisala y guardala antes de cerrar."). **No escribe lo recalculado.**

- **Contra qué se compara:** contra el **mismo objeto** que recibe el coordinador, nunca contra
  el documento de Firestore. En modo `cerrar` el modal recalcula sobre km que el usuario acaba
  de tipear y nunca guardó: objeto y documento difieren siempre, legítimamente. Con la
  comparación contra sí mismo, el camino individual nunca la dispara (el modal llama a
  `calcularCierre` en cada cambio, `ModalDetalleOpComponent.recalcular`; el generador también,
  `GeneradorOperacionesService.cerrar`) y agarra lo que tiene que agarrar: un `valoresNuevos`
  guardado que quedó viejo porque cambió algo afuera de la operación (una tarifa con vigencia
  retroactiva, una General nueva para el acompañante de una eventual, la `contratacion` del
  chofer).

  *Corrección (2026-11-16, al relevar cómo provocar cada motivo antes del bloque 6):* el
  primero de los tres no desfasa nada. `calcularCierre` toma la tarifa por la
  `RefTarifaAplicada` congelada de la operación (`getTarifaPorId` /
  `getTarifaEspecialPorId` con su `idTarifa`), no por la vigente del día; las tarifas son
  append-only y el listener trae también las versiones inactivas, así que una versión nueva
  con vigencia retroactiva deja el recálculo igual a lo guardado. Los que sí desfasan: una
  General nueva vigente a la fecha de una eventual con acompañante
  (`getTarifaGeneralVigente(op.fecha)`) y el cambio de `contratacion` del chofer (`esProveedor`
  se lee del chofer vivo, y sólo si la categoría tiene `aPagarProveedor` distinto de `aPagar`),
  más las operaciones viejas que nunca se recalcularon con el motor actual.
- **Si el recálculo no da valores** (`valoresNuevos` nulo o `errores` no vacío), el motivo es
  otro y se dice distinto: "no se pudieron calcular los valores: <errores>". No mandar a
  "abrir la operación" por algo que abrirla no arregla (p. ej. el tarifario todavía cargando).
  El caso "las dos `tarifaAplicada*` nulas sin ser eventual" (`calcularCierre` sale sin tocar
  nada, A6) se rechaza explícito acá, con su motivo, en vez de esperar al `throw` de
  `ResumenOpFactoryService`.

  *Implementado distinto, pendiente de decisión:* los dos mensajes de este punto cambiarían lo
  que hoy ve el cierre individual en esos dos casos de falla, así que no se aplicaron. Sin
  valores calculables, `validarCierre` rechaza con el texto de siempre
  (`MENSAJE_SIN_VALORES`, el de `ValoresOpService.calcularValoresCierre`), sin los
  `errores`. Las dos `tarifaAplicada*` nulas siguen saliendo por el `throw` de
  `ResumenOpFactoryService` dentro de `armarCierre`, como hoy; el lote lo toma como motivo al
  armar en seco (bloque 5), así que no se pierde factibilidad, sólo la redacción. **Quedó así
  al cerrar el frente:** la decisión no se tomó y está registrada en CLAUDE.md → "Deuda
  abierta", "Cierre de operación — deuda menor".
- **Igualdad:** `igualesPorContenido` (`shared/utils/igualdad.util.ts`), que ya trata igual un
  campo ausente y uno `undefined` (`adExtraValor?`). Exacta: mismo código y mismas entradas dan
  los mismos doubles, y Firestore los conserva.
- Sin lecturas nuevas: `calcularCierre` usa `TarifarioService` y `ChoferService`, los dos en
  memoria (B3).
- `ModalDetalleOpComponent.recalcular` no cambia: sigue alimentando la exhibición en vivo.

**1.2 Guarda dura contra `NaN`.** Dentro de `validarCierre`, antes de 1.1: rechaza si `km`,
`multiplicadorCliente` o `multiplicadorChofer` no son números finitos (`typeof x === 'number'
&& Number.isFinite(x)`), y después del recálculo, si algún número de `valoresNuevos` no es
finito. **0 es válido; `null`, `undefined` y `''` no.** Hoy el form del modal es lo único que lo
impide (B2) y el lote no tiene form. La función pura que recorre los campos
(`camposNumericosInvalidos(op): string[]`) va en `cierre-op.util.ts`, con tests.

**1.3 No mutar el objeto recibido.** `armarCierre` devuelve la operación cerrada como objeto
nuevo (`{ ...op, estado: …, informeOpCliente, informeOpChofer }`); `cerrarOperacion` escribe ese
objeto. Si la transacción falla, el objeto del caller queda como estaba. Ningún caller depende
hoy de la mutación: el modal devuelve `this.op` en `activeModal.close` y `tablero-op` ignora el
resultado (F1); el generador pasa un spread.

**1.4 `registrarError` en todos los rechazos.** El pre-chequeo de InformeOp preexistente hoy
sale con `return` sin `registrarError` (A1). Pasa por `registrarError` como los demás. Igual
los rechazos nuevos de `validarCierre`.

**1.5 Concurrencia optimista: la base, obligatoria.** La firma pasa a
`cerrarOperacion(op: ConId<Operacion>, base: Operacion, msj = 'Cierre de Operación')`. `base`
es la operación tal como estaba cuando el caller armó su copia. Dentro de la transacción, sobre
el documento releído y **antes** de las guardas de ciclo y `resumenProcesado` del final, el
coordinador compara contra la base los campos de `CAMPOS_AJENOS_AL_CIERRE`; si alguno difiere,
rechaza sin escribir, con `Resultado` y `registrarError`.

- **Qué se compara: una lista explícita**, constante nombrada en `cierre-op.util.ts`. Son los
  campos que el cierre sobrescribe y no le pertenecen: `km`, `multiplicadorCliente`,
  `multiplicadorChofer`, `acompaniante`, `acompanianteCant`, `adExtra`, `documentacion`,
  `hojaRuta`, `observaciones`, `tarifaAplicadaCliente`, `tarifaAplicadaChofer`,
  `tarifaBaseManualCliente`, `tarifaBaseManualChofer`, `datosTarifaEventual`, `valoresNuevos` y
  el snapshot `cliente`. Es lo que `editarOperacion` puede cambiar (B1), más los dos que escribe
  `InformeOpService.armarEscriturasEdicion` (`tarifaBaseManual*`), más `cliente` (lo toca
  `RecalculoComisionesService` en `cliente.comisiones`).

  ```ts
  /** Campos que cerrarOperacion sobrescribe y no le pertenecen: se comparan
   *  contra la base (concurrencia optimista, 1.5). Los que el cierre posee
   *  —estado, resumenProcesado, informeOpCliente, informeOpChofer— quedan
   *  afuera: tienen sus propias guardas.
   *  Un campo nuevo en Operacion tiene que decidir de qué lado cae: si el
   *  cierre lo reescribe sin poseerlo, va acá; si no, se deja dicho por qué. */
  export const CAMPOS_AJENOS_AL_CIERRE = [ /* … */ ] as const satisfies readonly (keyof Operacion)[];

  /** Los campos de la lista que difieren entre a y b (igualesPorContenido). */
  export function camposQueDifieren(a: Operacion, b: Operacion): string[];
  ```

  `listaParaCerrar` no va en la lista: el cierre la conserva tal como viene en su copia, y si
  la marca cambió en el documento es porque cambió otra cosa de la lista o porque alguien la
  togleó, y ninguno de los dos casos hace incorrecto el cierre.
- **Igualdad:** `igualesPorContenido`, como en 1.1.
- **Mensaje:** que la operación cambió desde que se abrió o se listó y que hay que volver a
  abrirla (ej. "La operación N cambió desde que la abriste (km, documentación). Volvé a abrirla
  para ver los cambios."), nombrando los campos. Distinto del de 1.1, que es sobre los valores y
  la tarifa.
- **Qué pasa cada caller como base:**
  - el modal, `opOriginal` (la fila tal como estaba al abrirlo; `this.op` es su
    `structuredClone`);
  - el lote, la misma operación fresca que cierra (bloque 7);
  - el generador, el documento que creó. **No es gratis del todo:**
    `GeneradorOperacionesService.cerrar` muta `o.creada.operacion` (km, `adExtra` y, vía
    `calcularCierre`, `valoresNuevos`) antes de cerrar, así que tiene que tomar un
    `structuredClone` como base **antes** de esas asignaciones. Ese objeto es el mismo que
    `altaDesdeAsignacion` escribió (le asigna `calcularAlta` en el lugar), así que coincide con
    el documento.

**Por qué la base es obligatoria y no opcional.** Lo que cierra la ventana del caso de la foto
en el lote es que tome la operación fresca del listener (bloque 7). La comparación contra la
base es el respaldo para cuando eso falla: con el listener mudo (deuda "Filtros vs. listener en
background"), la copia "fresca" es vieja, la base coincide con esa copia, difiere del documento
releído, y la operación se rechaza en vez de pisar. El chequeo existe para el caso en que lo
otro falla; un parámetro opcional es una renuncia silenciosa a la protección, y un cuarto caller
futuro la perdería sin ninguna señal. Obligatorio, el compilador se la pide.

**Es una medida transitoria, y se sabe por qué.** La dirección de fondo es que los dos
coordinadores escriban sólo los campos que poseen y tomen el resto del documento releído. La
edición ya lo hace (bloque 2). El cierre todavía no puede: en modo `cerrar`, el cierre **es** el
guardado del form —los km, los multiplicadores y la documentación que el usuario tipea en ese
modal nunca pasan por `editarOperacion`—, así que tomarlos de la relectura descartaría lo que el
usuario acaba de cargar. El arreglo real es desacoplar guardar de cerrar en
`ModalDetalleOpComponent` (guardar con `editarOperacion`, después cerrar sobre lo guardado), y
es un frente propio (deuda registrada en CLAUDE.md). Mientras no exista, 1.5 es la protección.
**No "arreglar" la asimetría haciendo que el cierre tome los campos de la relectura**: rompe el
cierre desde el modal.

Queda afuera: tipar los errores con códigos (la validación previa del lote devuelve sus propios
motivos; los mensajes del coordinador sólo se ven ante una falla real) y desacoplar guardar de
cerrar en el modal.

**Implementado (2026-11-16, `4c7c672`).** Las precisiones están en el texto de arriba (el orden
del pre-chequeo y los mensajes de 1.1, "implementado distinto"). La corrección sobre la tarifa
retroactiva, también arriba, en 1.1.

Verificación del bloque: tests de `cierre-op.util.ts` (`camposNumericosInvalidos`: 0 válido,
`null`/`undefined`/`''`/`NaN` inválidos; `camposQueDifieren`: cada campo de la lista detectado,
un campo ausente igual a uno `undefined`, los campos que el cierre posee ignorados). A mano en
demo, además: con dos pestañas, abrir el modal en modo `cerrar` en una, guardar una edición de
documentación en la otra y cerrar en la primera → rechazo de 1.5, la documentación nueva sigue
en el documento. A mano en demo: cerrar una operación desde el modal
(con y sin km, eventual y no eventual), cerrar con el generador, y forzar un rechazo de 1.1
editando a mano en la consola de demo el `valoresNuevos` de una abierta — **pedir autorización
antes de escribir en demo**.

### Bloque 2 — `editarOperacion` transaccional

Archivos: `servicios/operaciones/operacion.service.ts`,
`servicios/operaciones/asignacion.service.ts`, `shared/utils/cierre-op.util.ts` y su spec, y el
caller `raiz/operaciones/modal-detalle-op/modal-detalle-op.component.ts` (por la base, ver
"Edición contra edición").

`editarOperacion` pasa a `commitEnTransaccion`, molde `bajaOperacion` y `restaurarOperacion`:

- **Dentro del `try`, todo.** Relee la operación (`leerOperacionEnTransaccion`, que ya lanza "no
  existe" y cubre la baja concurrente, D3) y el tablero (`AsignacionService.leerTableroEnTransaccion`).
- **Guarda de estado:** rechaza si `actual.estado.ciclo` difiere del `estado.ciclo` de la copia
  editada. Mensaje que diga que la operación cambió de estado mientras se editaba.
- **Lo que la edición no administra sale del documento releído, no de la copia:** `estado`,
  `informeOpCliente`, `informeOpChofer` y `resumenProcesado` (`CAMPOS_TOMADOS_DEL_DOCUMENTO`,
  aplicados con `tomarDelDocumento`; un campo ausente en el documento queda ausente, porque
  Firestore rechaza `undefined`). La guarda de ciclo sola no alcanza para no pisar las banderas
  (D2, último punto): pasar de cerrada a proforma no cambia el ciclo. Ningún gesto de edición
  cambia esos cuatro campos, así que tomarlos del releído no le quita nada al usuario.
- **Tablero:** la escritura del item pasa a armarse con el tablero releído. Se reemplaza
  `AsignacionService.agregarEscrituraActualizarItem` (caller único: `editarOperacion`) por una
  función pura `actualizarItemEnLista(items, idOperacion, observacion, hojaDeRuta)` —molde
  `anularItemEnLista` / `reactivarItemEnLista`— y la escritura `'reemplazar'` + log EDITAR que
  hacía ese método pasan al coordinador (el `timestamp` del tablero se sigue actualizando, como
  antes). Sin tablero para la fecha: `Resultado` con `exito: false`, con el mensaje de
  inconsistencia de las bajas. **Salda la deuda "`editarOperacion` puede fallar sin devolver
  `Resultado`".**
- **Log:** los dos EDITAR que deja hoy (operación y tablero) se conservan. `agregarAlBatch`
  con EDITAR hace un `getById` para el diff fuera de la transacción: es informativo y queda así.
- **Guarda de disponibilidad:** `guardaDisponibilidadEdicion` queda antes de la transacción (lee
  memoria y, si hace falta, un `getById`), como hoy. Su rechazo pasa por `registrarError` en
  el call site, dentro de `editarOperacion` (la guarda no cambia), por la misma razón que el
  pre-chequeo de InformeOp en 1.4: ningún rechazo queda sin rastro en el Registro. Eso incluye
  su "ya no existe" cuando la operación ya salió de la memoria del listener, que es lo que ve
  primero quien edita una operación dada de baja en otra pestaña.
- **`Resultado` en todos los caminos** y `registrarError` en el `catch`.

**Edición contra edición (agregado al alcance del bloque).** Lo anterior protege los campos que
la edición **no** posee, pero sobre los que sí posee escribe la copia entera: dos usuarios sobre
la misma operación y el segundo en guardar pisaba al primero, sin aviso. Es la mitad simétrica
de D-1, y se resuelve con la misma forma que 1.5:

- `editarOperacion(op, base, msj)`: `base` es la operación desde la que el caller armó su copia,
  **obligatoria** por el mismo motivo que en 1.5. El caller es
  `ModalDetalleOpComponent.guardarEdicion`, que pasa `this.opOriginal` (la misma base que le pasa
  a `cerrarOperacion`).
- En la transacción, `camposQueDifieren(base, actual, CAMPOS_DE_LA_EDICION)`; si alguno difiere,
  rechazo con `mensajeOperacionCambio` (el mismo texto que 1.5: "La operación N cambió desde que
  la abriste (…). Volvé a abrirla para ver los cambios.").
- `CAMPOS_DE_LA_EDICION` (`cierre-op.util.ts`) son los campos que la edición escribe desde la
  copia: todos los de `Operacion` menos `idOperacion` (no se persiste) y
  `CAMPOS_TOMADOS_DEL_DOCUMENTO`. No son sólo los del form: la edición reemplaza el documento
  entero, así que también reescribe `fecha`, el snapshot `cliente`, `chofer`, `vehiculo`,
  `proveedor` y las tarifas base manuales, que otros escritores sí tocan
  (`InformeOpService.armarEscriturasEdicion`, `RecalculoComisionesService` sobre
  `cliente.comisiones`). Un campo nuevo en `Operacion` tiene que decidir de qué lado cae, y un
  chequeo de tipos (`CamposSinClasificar`) hace que no compile si no está en ninguna de las dos
  listas.
- **Orden de las guardas en la transacción:** existencia → ciclo → campos → tablero. La de ciclo
  va antes de la comparación para que una edición vieja contra una operación ya cerrada vea "cambió
  de estado", que dice qué pasó, y no la lista de campos que el cierre reescribió.

**Por qué la guarda de ciclo y tomar campos del documento conviven, y ninguna reemplaza a la
otra:**

- Para la edición, **no tocar los campos que no le pertenecen es mejor que rechazar**: una
  operación que pasó a proforma no tiene por qué hacer fallar una edición de documentación.
  Por eso toma `estado`, `informeOp*` y `resumenProcesado` del releído en vez de comparar.
- La guarda de **existencia y ciclo** sigue haciendo falta: con la operación dada de baja, o ya
  cerrada cuando el form se armó para una abierta, editar sí tiene que fallar.

El cierre no puede hacer lo primero todavía (ver el final de 1.5); por eso compara todo lo que
no posee contra la base.

**Implementado (2026-11-16, `4f00a41`)**, como está escrito. El chequeo de tipos
`CamposSinClasificar` pasó a tres listas en el bloque 3.

Verificación del bloque: tests de `CAMPOS_DE_LA_EDICION` (cada campo se detecta, las dos listas
no se pisan y cubren una operación completa, los campos tomados del documento no cuentan, el
camino del modal no dispara) y de `tomarDelDocumento`. A mano en demo: editar una abierta y una
cerrada (sólo documentación); con dos pestañas, cerrar en una y guardar una edición vieja en la
otra → rechazo por ciclo, la operación sigue cerrada; dar de baja en una y editar en la otra →
"no existe", sin recrearla; poner en proforma en una y editar documentación en la otra → se
guarda y las banderas quedan; editar en las dos → la segunda se rechaza; editar una operación
cuya fecha no tiene tablero → `Resultado` con el mensaje de inconsistencia y entrada ERROR.

### Bloque 3 — La marca: modelo y reglas de escritura

Archivos: `interfaces/operacion.ts`, `servicios/operaciones/operacion-factory.service.ts`,
`servicios/operaciones/operacion.service.ts`, `shared/utils/cierre-op.util.ts` y su spec.

- `MarcaListaParaCerrar` y `listaParaCerrar?` en `Operacion` (ver "Modelo de datos").
- `crearOperacionBase` escribe `listaParaCerrar: null`.
- `marcaResultante(base: Operacion, actual: Operacion, nueva: Operacion): MarcaListaParaCerrar | null`,
  pura, con la tabla de "Quién pone y quién borra" (el gesto se lee contra la base, ver "Contra
  qué se compara"). Tests por fila de la tabla, más los dos casos de dos pestañas.
- `editarOperacion` escribe `listaParaCerrar: marcaResultante(base, actual, editada)`, con el
  `actual` releído del bloque 2 y `editada` ya con los campos tomados del documento. La marca
  que viaja dentro de una edición **no** agrega entrada de log propia: va en el EDITAR de esa
  edición (su diff la muestra).
- **Tercera categoría de campos para la edición:** `CAMPOS_CALCULADOS_EN_LA_EDICION`
  (`cierre-op.util.ts`), hoy sólo `listaParaCerrar`. No se toma del documento tal cual (el
  usuario puede marcar en el mismo gesto en que edita) ni se escribe desde la copia (una
  edición que cambia valores la borra): se calcula. Queda fuera de `camposQueDifieren` y de
  `tomarDelDocumento`, y el chequeo de tipos del bloque 2 (`CamposSinClasificar`) exige que
  todo campo de `Operacion` esté en una de las tres listas. Meterla en cualquiera de las otras
  dos para que compile rompe una regla del diseño. `lockLiquidacion` (campo muerto) queda en
  `CAMPOS_DE_LA_EDICION` por lo que hace hoy, con un comentario que apunta a su deuda.
- `restaurarOperacion`: **cuarto reset**, `op.listaParaCerrar = null`, con el mismo tipo de
  comentario que los otros tres ("una operación restaurada no puede llegar pre-aprobada"). La
  copia archivada puede no tener el campo: se asigna igual. Actualiza en la skill
  `modulo-operaciones` "Contrato vigente — `restaurarOperacion`" ("Resetea exactamente tres
  cosas" pasa a cuatro, con su fila) y la frase equivalente de CLAUDE.md.
- `OperacionService.marcarListaParaCerrar(idOperacion: string, marcar: boolean): Promise<Resultado<void>>`
  — el gesto del toggle. Transaccional: relee, exige ciclo `'abierta'`, escribe sólo el campo
  (`OperacionFactoryService.agregarEscrituraOperacionParcial`, `'actualizar'`: nunca el
  documento entero, que reintroduciría por una tercera vía la pérdida de una edición que
  cierran los bloques 1 y 2) y un log EDITAR propio ("Operación N marcada / desmarcada como
  lista para cerrar"): quién marcó vive en el campo, pero quién desmarcó no viviría en ningún
  lado, y la guarda `'desmarcada'` del bloque 7 se apoya en que la marca se retiró. Si la
  operación ya está en el estado pedido, no escribe ni loguea y devuelve éxito ("ya estaba
  marcada / desmarcada"). `Resultado` y `registrarError`. Marca: `usuario` = email de la sesión,
  `instante` = `new Date().toISOString()`.
- **Sin migración.** Las operaciones existentes no tienen el campo: ausente se lee como no
  marcada (`marcaResultante` y `igualesPorContenido` tratan igual ausente, `undefined` y
  `null`). La primera edición o restauración escribe `null`.

Queda afuera: toda UI.

**Implementado (2026-11-16, `2f14527`)**, como está escrito.

Verificación del bloque: tests de `marcaResultante` (una por fila, más los dos casos de dos
pestañas) y de que las tres categorías no se pisan y cubren una operación completa; hook.

### Bloque 4 — La marca en la UI, y el predicado de `tablero-op`

Archivos: `raiz/operaciones/modal-detalle-op/modal-detalle-op.component.{ts,html}`,
`raiz/operaciones/tablero-op/tablero-op.component.{ts,html,scss}`.

**Modal de detalle:**
- Modo `editar` sobre abierta: checkbox "Lista para cerrar", que arranca con el estado del
  documento. Tildarlo arma una marca nueva (`usuario`: email de la sesión, `instante`:
  `new Date().toISOString()`); destildarlo deja `null`.
- Si la marca es heredada y el usuario cambia un campo que mueve `valoresNuevos`, el checkbox se
  destilda solo con una línea que lo explique ("cambiaste datos del cálculo: volvé a marcarla si
  sigue lista"), para que la pantalla diga lo mismo que `marcaResultante` va a escribir. La
  decisión del componente se toma con la misma función pura, no con otra regla.
- Modo `vista`, y `editar` sobre cerrada: quién la marcó y cuándo (`instanteLegible`), sólo
  lectura.
- Modo `cerrar`: no muestra el checkbox (el cierre la conserva tal como está).

**`tablero-op`:**
- **Toggle en la fila**, en la celda de acciones, gateado con `*appPermiso="'operaciones.cerrar'"`
  y habilitado sólo si la operación está abierta. Llama a `marcarListaParaCerrar`; error →
  Swal con el mensaje. Botón propio con el `(click)` en el `<button>` real (no un `app-btn-*`:
  evita el bug del listener en el host, skill `botones-y-permisos`).
- **Indicador** de "lista" visible en la fila (en la celda de estado o junto al toggle), para
  leer el tablero sin abrir nada.
- **Predicado:** `TableroOpComponent.puedeCerrar` compara contra `row._raw.estado.ciclo ===
  'abierta'`, no contra la etiqueta `'Abierta'`. El lote depende de este predicado. Los otros
  dos predicados con la misma forma (`puedeEditar`, `puedeEliminar`) quedan como están (deuda
  registrada en CLAUDE.md).

Queda afuera: selección y lote.

**Implementado (2026-11-16).** Notas donde la implementación precisa lo de arriba:

- **El control del modal muestra lo que se va a escribir, no el campo de la copia.**
  `ModalDetalleOpComponent.actualizarMarca` corre en cada `recalcular`, al tildar y al cambiar
  los adjuntos, y calcula `marcaResultante(opOriginal, opOriginal, copia)`, con la base como
  documento porque es lo único que el modal conoce. El tilde es `marcaAlGuardar !== null`.
  Así, si el usuario cambia el km y lo vuelve a poner como estaba, la marca heredada reaparece
  sola, igual que la escribiría `editarOperacion`. El aviso sale de
  `marcaHeredadaSePierde(base, copia)` (`cierre-op.util.ts`, con tests).
- **Los adjuntos cuentan en la previsión.** Los archivos se aplican a la copia recién al
  confirmar (`aplicarCambiosDocumentacion`), pero la fila 4 de la tabla depende de
  `documentacion`. `copiaConDocumentacionPrevista` arma la documentación que va a quedar: sin
  eso, una marca heredada cuyo `valoresNuevos` difiere por el recálculo se mostraría perdida y
  se conservaría al guardar con una foto.
- **Dos textos para el aviso.** Si la marca ya se perdía al abrir el modal, sin que el usuario
  tocara nada, el `valoresNuevos` guardado no coincide con el recálculo (ver la skill
  `migracion-vantruck`, "operaciones abiertas al corte con `valoresNuevos` desfasado"). El
  texto lo dice así, en vez de "cambiaste datos del cálculo", que sería falso.
- **Permiso en el modal.** El control se muestra en `editar` sobre una abierta **y** con
  `operaciones.cerrar`. Sin ese permiso se ve la lectura (hoy ningún rol llega a `editar` sin
  `cerrar`).
- **Forma: bandera, no checkbox, en el tablero.** El gesto de la fila es un botón con
  `bi-flag` (contorno = sin marcar) / `bi-flag-fill` (relleno = marcada), en la celda de
  acciones, antes del botón de cerrar. El estado está guardado en la operación y lo comparten
  todos los usuarios. La selección del bloque 6 es un checkbox nativo en una columna propia,
  primera, visible sólo en modo selección y efímera. Las dos se distinguen por la forma, el
  lugar y la duración. En el modal el control es un interruptor (`form-switch`) con la misma
  bandera.
- **El botón de la fila es un `app-btn-agregar`, no un botón propio** (corrige el punto de
  arriba que pedía un `<button>` suelto). Hay dos variantes, una por estado:
  `name="ListaParaCerrar"` (contorno) y `name="ListaParaCerrarColor"` (relleno), con el mismo
  marcado que el resto de la familia (svg de 16 px, `btn … m-0`). El caller elige el `name`
  según `estaMarcada`. El permiso lo resuelve el componente (`modulo="operaciones"`,
  `accion="cerrar"`). El bug del `(click)` en el host queda cubierto por el
  `@HostBinding('style.pointer-events')` de la familia. Como botón suelto, el ícono de fuente
  salía más grande que los svg de los vecinos.
- **Celda de acciones:** `width: 19.5rem` (≈ 187 px con la raíz al 60%; antes 135 px, y los
  cinco botones miden 180) y sin `text-nowrap`, para que si queda angosta los botones bajen de
  renglón dentro de la celda en vez de escaparse de la tabla. El ancho de esa columna no se
  guarda en `tablero_op_colwidth_v1`: no tiene manija de resize.
- **Indicador.** Con permiso, el estado del botón es el indicador. Sin permiso (`demo`), la
  fila muestra la bandera rellena, sin botón, sólo en las marcadas. Va en la celda de acciones
  y no en la de estado porque esa columna se puede ocultar y su ancho por defecto ya ocupa el
  badge.
- **Sólo abiertas.** El botón está deshabilitado y el indicador oculto en una no abierta: una
  cerrada con marca no muestra nada en el tablero (la marca no interviene después del cierre),
  y el modal en `vista` sí dice quién la marcó.
- **`puedeCerrar` por ciclo no cambia el conjunto.** La etiqueta `'Abierta'` exige ciclo
  `'abierta'` y ninguna bandera, y el código no produce una abierta con banderas (las pone
  `InformeLiqService` sobre cerradas, y la restauración las resetea). Relevado en demo el
  2026-11-16: de 3168 operaciones, 55 abiertas, todas sin banderas, y ninguna difiere entre las
  dos lecturas. El cambio es de robustez.

Verificación del bloque: a mano en demo con `user` y con `admin`: marcar desde la fila y desde
el modal; editar km de una marcada → se desmarca; agregar sólo documentación a una marcada →
sigue marcada; con `demo`, el toggle no se ve.

### Bloque 5 — Validación previa del lote (servicio, sin UI)

Archivos: `interfaces/cierre-lote.ts` (nuevo), `servicios/operaciones/cierre-lote.service.ts`
(nuevo), `servicios/operaciones/operacion.service.ts`,
`servicios/informes-op/informe-op.service.ts`, `servicios/database/db-firestore.service.ts`,
`shared/utils/cierre-op.util.ts` y su spec.

- `OperacionService.getOperacionesActuales(): ConId<Operacion>[]` — el getter síncrono que la
  convención de servicios por entidad pide y `OperacionService` no tiene. Devuelve el rango
  cargado.
- `DbFirestoreService.consultarPorIn<T>(coleccion, campo, valores)` — one-shot, `campo in
  valores`, partida internamente en tandas de 30 (límite de `in`). Un solo campo: índice
  automático, nada que agregar a `firestore.indexes.json`.
- `InformeOpService.idsOperacionConInforme(idsOperacion: string[]): Promise<Set<string>>` —
  la versión agrupada de `existeParaOperacion`, con el mismo criterio (ignora anulados). Para
  100 operaciones son 4 lecturas en vez de 100. `user` lee `informesOp` (E1), no hay que
  tocar reglas.
- `avisosDeCierre(op: Operacion, generalVigente: boolean): AvisoCierre[]` en
  `cierre-op.util.ts`, pura, con tests por aviso.
- `CierreLoteService.validar(seleccion: ConId<Operacion>[], abiertasDelFiltro: ConId<Operacion>[]): Promise<ValidacionLote>`:
  1. una sola consulta agrupada de InformeOp preexistente;
  2. por operación: `validarCierre` (bloque 1) y, si pasa, `armarCierre` en seco dentro de un
     `try`, para que todo `throw` de los factories (ids vacíos o con `/`, fecha inválida,
     `idVendedor` vacío, `proveedor` `undefined`: B2) salga como motivo sin reescribir esas
     reglas acá;
  3. lo que pasa va, con sus avisos, a `cerrablesMarcadas` o a `cerrablesSinMarcar` según
     tenga marca; lo que no, a `rechazadas` con el motivo (una rechazada lo es con o sin
     marca: el grupo no la distingue);
  4. `abiertasSinMarcar` = abiertas del filtro, sin marca y fuera de la selección.

  Toda la lógica de factibilidad sale de `validarCierre` y `armarCierre`: si la validación del
  lote necesita una regla que esas dos no tienen, falta en el coordinador.

Queda afuera: UI y ejecución.

**Implementado (2026-11-16).** Notas donde la implementación precisa lo de arriba:

- **Motivos tipados, no texto.** El motivo se agrupa y se cuenta (en el bloque 6, la medición
  de las abiertas con `valoresNuevos` desfasado), así que `OpRechazada` lleva
  `motivo: MotivoRechazoCierre` y `mensaje: string`. El tipo lo poseen las reglas, no el lote:
  `MotivoRechazoCierre` y `RechazoCierre` viven en `cierre-op.util.ts`. Para darlo sin
  reescribir las reglas se hizo un refactor sin cambio de comportamiento, decidido el
  2026-11-16:
  - `OperacionService.rechazoCierre(op): RechazoCierre | null` tiene el cuerpo que tenía
    `validarCierre`, y `validarCierre` es exactamente `rechazoCierre(op)?.mensaje ?? null`:
    mismos textos, mismo orden, mismos callers;
  - en el util, `rechazoRecalculo` (tipado) reemplaza a `motivoRechazoRecalculo`, que se borró
    porque se quedó sin callers;
  - el texto del pre-chequeo de InformeOp de `cerrarOperacion` pasó a
    `mensajeInformeOpExistente`, compartido con el lote.

  El test de equivalencia es `operacion.service.validar-cierre.spec.ts`: una fila por motivo,
  con el texto literal de antes.
- **Motivos:** de `rechazoCierre`, `noAbierta`, `enLiquidacion`, `resumenProcesado` y
  `numeroInvalido`; del recálculo, `sinValores`, `valoresNoFinitos` y `valoresDesfasados`; del
  pre-chequeo, `informeOpExistente`; y `armadoFallido` cuando `armarCierre` lanza, con el texto
  del `throw`.
- **Las dos `tarifaAplicada*` nulas sin ser eventual** (pendiente del bloque 1): salen como
  `armadoFallido` del armado en seco, no de una guarda nueva en `validarCierre`, para no cambiar
  el mensaje del cierre individual. El texto es el del `throw` de `ResumenOpFactoryService`
  ("no tiene tarifa aplicada del lado cliente"). Con una sola nula, el recálculo da errores y
  sale como `sinValores`, igual que hoy.
- **Orden por operación**, el de `cerrarOperacion`: InformeOp preexistente → `rechazoCierre` →
  `armarCierre` en seco. Una operación con InformeOp no llega a armarse.
- **`rechazosPorMotivo`** en `ValidacionLote` (`contarPorMotivo`): la cuenta viene hecha.
- **`abiertasSinMarcar`** filtra además por ciclo `'abierta'`, aunque el caller ya pase
  abiertas.
- **Si la consulta agrupada falla**, `validar` rechaza la promesa: sin ella no se puede afirmar
  que nada sea cerrable.
- **No se agregaron las constantes** (`MAX_OPERACIONES_LOTE`, `FALLAS_CONSECUTIVAS_CORTE`) ni
  los tipos de la ejecución: los usan los bloques 6 y 7.

Verificación del bloque: tests de `avisosDeCierre`; hook.

### Bloque 6 — Selección en `tablero-op` y superficie de confirmación

Archivos: `raiz/operaciones/tablero-op/tablero-op.component.{ts,html,scss}`,
`raiz/operaciones/modal-cierre-lote/` (nuevo: componente del modal), el módulo de Operaciones
que lo declara.

**Selección.** Molde `LiquidacionNuevaComponent` (`raiz/liquidacion/modales/liquidacion-nueva`),
el precedente que el usuario ya conoce de liquidar (F5). Se sigue, no se inventa otro patrón:

- `seleccion = new Set<string>()` de `idOperacion`. Las filas ya se trackean por `idOperacion`
  (F4).
- Botón "Cerrar en lote" en la botonera, con `*appPermiso="'operaciones.cerrar'"`: entra en modo
  selección, muestra la columna de checkbox y **preselecciona las abiertas marcadas de
  `operacionesVista`**. Salir del modo vacía la selección.
- Columna de checkbox en la `<table>` propia del tablero, primera columna. Checkbox habilitado
  sólo donde `puedeCerrar(row)`: cualquier abierta, marcada o no. Tildar es un gesto del
  usuario y la confirmación es su declaración, así que no rompe el principio, y deja la
  herramienta usable antes de que el uso de la marca se vuelva hábito. Las sin marca llegan a
  la confirmación en su propio grupo (ver abajo).
- Sin "seleccionar todo" en este frente (el molde tampoco lo tiene). Si se agrega, alcanza
  **sólo a las marcadas**: una sin marcar entra al lote únicamente tildada de a una.
- `toggle(row)`; `get seleccionados()` = intersección de la selección con `operacionesVista` y
  `puedeCerrar` (como el molde: lo que el filtro esconde no se cierra).
- Pie "Seleccionadas: n / N", N = abiertas visibles. Tope `MAX_OPERACIONES_LOTE` con el mismo
  aviso que el molde cuando `n > MAX`; el botón "Revisar y cerrar" queda deshabilitado con 0 o
  por encima del tope.
- Cuando cambian los datos (emisión del listener o cambio de rango), se podan de la selección
  los ids que ya no están abiertos en `operacionesPeriodo`; no se vuelve a preseleccionar (no
  pisa los destildes del usuario).
- **No se tocan `TablaGenericaComponent` ni `TablaListadoComponent`** (F3).

**Confirmación.** "Revisar y cerrar" toma `seleccionados`, llama a `CierreLoteService.validar`
y abre el modal con el resultado. Cuatro grupos, en este orden, separados visualmente (cada
uno con su encabezado y su cuenta; los cuatro estados se distinguen sin leer las filas):

1. **Se cierran — marcadas** (`cerrablesMarcadas`), tildadas y destildables. Los avisos van
   **visibles y destacados** por fila (badges con texto corto, uno por aviso), y arriba un
   resumen por aviso ("3 con 0 km · 5 sin documentación") que filtra o resalta esas filas. Que
   salten a la vista es parte del diseño: el lote ahorra trabajo sólo si el usuario puede
   confirmar en bloque y destildar las excepciones sin leer veinticinco renglones de a uno.
   **Ningún aviso deshabilita nada.**
2. **Se cierran — sin marcar** (`cerrablesSinMarcar`), con los mismos avisos, en un grupo
   aparte y con un encabezado que diga que nadie las declaró listas. No es un badge en línea a
   propósito: una abierta sin marcar puede no haberse abierto nunca desde el alta, y 1.1 no la
   agarra —sus valores son coherentes, sólo que con `km: 0`—, así que confirmarla tiene que ser
   un acto deliberado. Si el grupo tiene operaciones, el usuario lo confirma explícitamente
   (un tilde "Cerrar también las sin marcar" que habilita el grupo, o el mecanismo que resulte
   más claro al implementar; lo que no puede pasar es que entren al lote por no haberlas
   mirado).
3. **No se pueden cerrar** (`rechazadas`), con el motivo. Sin checkbox: no se fuerzan.
4. **Abiertas sin marcar que no se seleccionaron** (`abiertasSinMarcar`), informativas, sin
   checkbox (marcar es un gesto deliberado y se hace en el tablero). Están para que una
   operación que se desmarcó no falte en silencio.

El botón "Cerrar N operaciones" (N = tildadas de los grupos 1 y 2) llega con el bloque 7. En
este bloque el modal sólo muestra la revisión y se cierra con "Volver". Cuando llegue, le
entrega al lote los tildados **separados por el grupo por el que entraron** (`SeleccionLote`):
es lo que necesita la guarda de marca del bloque 7, y sale de la misma separación que el modal
ya hace para mostrarlos, sin registro nuevo.

Queda afuera: ejecución.

**Implementado (2026-11-16).** Notas donde la implementación precisa lo de arriba:

- **Reglas puras en `shared/utils/cierre-lote.util.ts`**, con tests: `preseleccionMarcadas`,
  `alternarSeleccion`, `seleccionVisible`, `podarSeleccion`, `armarSeleccionLote`, y los
  resúmenes y etiquetas de la revisión (`contarAvisos`, `resumenMotivos`, `ETIQUETA_AVISO`,
  `ETIQUETA_MOTIVO`).
- **El tope se aplica al tildar, no al confirmar** (difiere del molde, que deja pasarse y
  avisa). Se cuenta sobre la selección entera, incluido lo que el filtro esconde, así que lo
  que llega al lote nunca supera `MAX_OPERACIONES_LOTE`, aunque después se saque un filtro.
  Tildar de más se rechaza con un aviso en el pie y el checkbox vuelve a su estado. La
  preselección también se corta en el tope y avisa cuántas marcadas quedaron afuera.
- **Filtros contra rango.** Un cambio de filtro no toca la selección: la acción vale sobre
  `seleccionados` (selección ∩ visible ∩ abierta), y el pie muestra cuántas seleccionadas
  quedaron ocultas por el filtro. Un cambio de **rango** limpia la selección en la
  suscripción a `range$`, porque `cargarOperaciones` reemplaza el array entero. Otra emisión
  del mismo rango poda con `podarSeleccion`. En ningún caso se vuelve a preseleccionar.
- **La validación corre en el tablero, antes de abrir la revisión.** Si `validar` rechaza (la
  consulta de InformeOp), Swal de error y la revisión no se abre. El modal
  (`ModalCierreLoteComponent`) recibe la `ValidacionLote` ya hecha.
- **Revisión sólo de lectura** en este bloque (el botón de cerrar llegó con el bloque 7). El pie informa
  cuántas entrarían, y `seleccionLote` (getter) arma la `SeleccionLote` para el bloque 7.
  - Grupo 2: tilde "Cerrar también las sin marcar". Sin él, los checkbox de las filas están
    deshabilitados y ninguna entra.
  - Grupo 1: los chips del resumen de avisos resaltan las filas con ese aviso.
  - Grupo 3: el resumen por motivo va en la cabecera.
- **Botonera:** "Cerrar en lote" al lado de "Alta de Operacion", con
  `*appPermiso="'operaciones.cerrar'"`. En modo selección lo reemplazan "Revisar (n)" (desde el
  bloque 7, "Revisar y cerrar (n)") y "Salir de la selección". Columna de checkbox de 3rem, primera, sólo en modo selección. La bandera
  de la marca sigue usable dentro del modo.

Verificación del bloque: a mano en demo, con un día del generador: marcar unas, desmarcar
otras, tildar en la tabla una abierta sin marca, dejar una con 0 km y otra con un rechazo (p.
ej. una con `valoresNuevos` desfasado, ver bloque 1): cada una cae en su grupo con su aviso o
motivo, y la sin marca no entra al lote sin confirmar su grupo.

### Bloque 7 — Ejecución

Archivos: `servicios/operaciones/cierre-lote.service.ts`,
`raiz/operaciones/modal-cierre-lote/`.

`CierreLoteService.ejecutar(seleccion: SeleccionLote, opciones: { alAvanzar(i: number, n: number, resultado: ResultadoCierreEnLote): void; detener(): boolean }): Promise<ResumenEjecucionLote>`

- **En serie**, `await` por operación, llamando a `OperacionService.cerrarOperacion` con el
  texto de log `'Cierre de Operación — en lote'`. Nada de `Promise.all`, nada de camino
  paralelo. Si aparece algo que el coordinador no tiene, falta en el coordinador. Orden: el de
  la confirmación (primero `marcadas`, después `sinMarcar`); N es la suma de las dos.
- **Operación fresca:** antes de cada cierre se toma la operación de
  `OperacionService.getOperacionesActuales()` por id, no la copia de la validación. Si ya no
  está, o si su `validarCierre` cambió respecto de la validación, queda `'omitida'` con el
  motivo ("cambió desde la revisión: volvé a revisar el lote") y no se cierra: el usuario
  confirmó otra cosa. Es lo que cierra la ventana del caso de la foto.
- **Guarda de marca al cerrar.** Depende del grupo por el que entró la operación:
  - **Entró por `marcadas`:** exige que la copia fresca tenga `listaParaCerrar` puesta **en el
    momento de cerrarla**, no sólo en el de la confirmación. Si ya no la tiene, queda
    `'omitida'` con motivo `'desmarcada'` ("se desmarcó mientras corría el lote") y no se
    cierra. Lo que
    se exige es la presencia de una marca, no que sea la misma: si alguien editó, la marca se
    borró y otra persona la volvió a poner antes de que el lote llegara, hay una declaración
    vigente sobre los valores actuales y se cierra.

    *Por qué presencia y no identidad:* la marca es una afirmación sobre los valores actuales,
    no un recibo de una versión. Se borra cada vez que los valores cambian, justamente para que
    una marca vigente siempre se refiera a los valores como están ahora; entonces una marca
    presente al momento de cerrar significa siempre "alguien dice que estos valores exactos
    están listos", sin importar quién la puso. Comparar `usuario` e `instante` sería otra
    noción —aprobación por tal persona— que no está definida en ningún lado, y rechazaría el
    caso más probable de los dos: el usuario que confirma el lote, se da cuenta de que una
    operación está mal, la edita y la vuelve a marcar antes de que el lote llegue.
  - **Entró por `sinMarcar`:** no exige nada; no hay marca que verificar. Si recibió marca
    mientras corría el lote, se cierra normalmente.

  *Por qué:* la marca se borra cuando alguien cambia los valores de la operación (bloque 3).
  Que se haya borrado mientras el lote corría significa que la información cambió después de
  que el usuario aprobó ésta, y con varios usuarios no hay forma de decidir cuál de las dos
  versiones vale. Corregir después tiene salida por el InformeOp desde Liquidación, así que
  omitir no cierra ninguna puerta; cerrar con datos que nadie aprobó, sí.

  *Dónde vive:* en `CierreLoteService.ejecutar`, **no** en `cerrarOperacion`. El coordinador
  no sabe de grupos ni de lotes, y el cierre individual no exige marca: desde
  `ModalDetalleOpComponent` se cierra una operación sin marcar, que es el camino manual.

  *`'desmarcada'` no es `'fallo'`:* es una omisión, `'omitida'` con motivo `'desmarcada'`
  (`MotivoOmision`), no un estado propio. No se intenta y no cuenta para el corte por fallas
  consecutivas (ese corte detecta un problema del entorno; una operación desmarcada es una
  condición local y legítima, y tres seguidas no son motivo para abandonar el resto del lote).
  En el resultado va entre las omitidas con su motivo propio ("Se desmarcó mientras corría el
  lote: abrila y revisá qué cambió"), porque no es algo para reintentar a ciegas: el usuario
  tiene que abrir esa operación y mirar qué cambió.

  *No se solapa con 1.5, y ninguna cubre a la otra:*
  - **1.5** (comparación contra la base) atrapa "mi copia quedó vieja". Con el lote tomando la
    operación fresca del listener, base y documento coinciden y 1.5 no dispara.
  - **La guarda de marca** atrapa "la aprobación se retiró", incluido el caso en que alguien
    desmarca desde el toggle del tablero sin tocar ningún valor: los valores no cambian y 1.5
    pasa limpio.

  No sacar una pensando que la otra la cubre.
- **Base:** la misma operación fresca, como `op` y como `base` de `cerrarOperacion` (1.5). Si
  el listener está mudo, esa copia es vieja, difiere del documento releído y el coordinador la
  rechaza: cuenta como `'fallo'`, con el mensaje de 1.5.
- **Progreso "i de N" real**, molde el `alAvanzar` de `GeneradorOperacionesService.ejecutar`,
  pero global al lote y no por día: barra con `i / N` y el resultado de cada operación a medida
  que llega.
- **Detener**: se evalúa entre operación y operación; la que está en curso termina. Lo que no se
  procesó queda `'sinProcesar'` y `fin: 'detenido'`.
- **Corte por fallas consecutivas:** tres `'fallo'` seguidos (`FALLAS_CONSECUTIVAS_CORTE`)
  cortan, con `fin: 'fallasConsecutivas'` y la cuenta de las que quedaron sin procesar. Un
  `'cerrada'` reinicia la cuenta; un `'omitida'` (con cualquier motivo, `'desmarcada'`
  incluido) no suma ni reinicia (es validación, no entorno).
- **`beforeunload`** mientras corre, molde `GeneradorOperacionesComponent` (`@HostListener`).
- **Pestaña bloqueada:** el modal no se cierra mientras corre (sin backdrop ni Escape, sin botón
  de cerrar); sólo Detener. **No se construye ningún bloqueo entre pestañas** (D4): la relectura
  de `cerrarOperacion` impide el doble cierre, su comparación contra la base (1.5) impide pisar
  una edición, y la relectura del bloque 2 impide que una edición vieja revierta un cierre.
- **Resultado por operación** en el mismo modal, en grupos por estado (cerradas, con falla,
  omitidas, sin procesar), con el mensaje de `cerrarOperacion` en los fallos y el motivo de la
  omisión en las omitidas (`'desmarcada'` con el suyo). No sobrevive a cerrar el modal y no hace falta: cada cierre deja su CERRAR en
  `registroLog` y cada falla su ERROR (1.4).
- Al terminar: el modal pasa a modo resultado con "Cerrar"; al cerrarlo, `tablero-op` sale del
  modo selección. El tablero se entera solo de los cierres: `operaciones$` es una consulta
  viva.

Queda afuera: emitir un evento "se cerraron N operaciones" (ver "Fuera de alcance").

**Implementado (2026-11-17).** Notas donde la implementación precisa lo de arriba:

- **`'desmarcada'` es un motivo de `'omitida'`, no un estado propio.** La spec de este bloque
  la definía como estado y quedó corregida (tipos en "Tipos del lote" y el texto de arriba)
  para decir lo que hace el código: el pedido del bloque definió tres resultados (cerrada,
  fallida, omitida) y puso "perdió la marca" entre las omisiones. Lo que la spec quería se
  conserva igual: no se intenta, no suma ni reinicia el corte y lleva su motivo. En el modal
  se ve en el grupo "Omitidas", con el texto "Se desmarcó mientras corría el lote".
- **Orden de los chequeos por operación:** está en memoria → `rechazoCierre` sobre la copia
  fresca (`'cambio'`) → guarda de marca, sólo para `marcadas` → `cerrarOperacion(fresca,
  fresca, 'Cierre de Operación — en lote')`.
- **Una operación cerrada desde otra pestaña sale `'omitida'` sólo si el listener ya trajo el
  cierre.** Si todavía no lo trajo, la copia fresca sigue abierta, pasa los chequeos del lote
  y la rechaza el coordinador (el pre-chequeo de `cerrarOperacion` encuentra el InformeOp
  que dejó el otro cierre, o la relectura de la transacción la ve cerrada): cuenta como
  `'fallo'`.

  *Consecuencia:* **dos lotes sobre selecciones superpuestas** (dos pestañas o dos usuarios
  con las mismas operaciones) pueden cortar por tres fallas seguidas, con el texto de "red,
  permisos o contención", que ahí es un diagnóstico equivocado: las fallas son operaciones
  que el otro lote ya cerró. No se pierde nada (cada fallo es una transacción que no escribió;
  lo cerrado, cerrado; lo sin procesar, abierto y sin cambios) y un segundo intento lo
  resuelve: la nueva revisión ya las ve cerradas y no las ofrece.

  *Si alguna vez molesta,* el arreglo es tipar ese rechazo en el coordinador (que
  `cerrarOperacion` devuelva un motivo distinguible cuando la encuentra ya cerrada, por el
  InformeOp existente o por la relectura), para que el lote lo cuente como omisión y no como fallo. **No se
  hace ahora:** el lote no replica ni interpreta reglas del coordinador.
- **El corte se evalúa antes de cada operación**, igual que Detener. Si el tercer fallo es el
  último del lote, el lote termina `'completo'`.
- **Confirmación:** "Cerrar N operaciones" pide un Swal más con la cantidad, porque cerrar no
  se deshace.
- **Pestaña bloqueada:** `tablero-op` abre el modal con `beforeDismiss`, que lee
  `ModalCierreLoteComponent.ejecutando`. Mientras corre no hay botón de cerrar: sólo Detener.
- **Al cerrar el modal de resultado**, se cierra con `'ejecutado'` y `tablero-op` sale del modo
  selección. Con "Volver" desde la revisión, el tablero sigue en modo selección.
- **El botón del tablero** pasó a "Revisar y cerrar (n)".

**Medición de contención en demo (2026-11-17).** Justifica `MAX_OPERACIONES_LOTE = 100`, que
no haya pausa entre cierres y que no haya bloqueo entre pestañas. Operaciones del generador en
marzo de 2026, todas marcadas y sin avisos ni rechazos; tiempos tomados del `createTime` de los
InformeOp (la hora del commit de cada cierre: los dos del par nacen en el mismo commit).

| | Corrida 1: un lote solo | Corrida 2: lote A | Corrida 2: lote B |
|---|---|---|---|
| Operaciones | 100 (01/03–08/03) | 50 (09/03–11/03) | 50 (12/03–14/03) |
| Rol | `dev` (sin log) | `admin` | `user` |
| Duración | 61,8 s | 35,0 s | 30,7 s |
| Entre cierres, p50 / p95 | 624 / 773 ms | 433 / 1612 ms | 450 / 2264 ms |
| Máximo | 843 ms | 8049 ms | 3332 ms |
| Resultado | 100 cerradas, 0 fallas | 50 cerradas, 0 fallas | 50 cerradas, 0 fallas |

- **Corrida 1 — un lote de 100 sobre un mes (todos escriben el mismo `general_2026_03`).**
  1,62 cierres/s, sin esperas (ningún intervalo de más de 2 s) y sin degradación a lo largo
  del lote: la media entre cierres por cuarto bajó (714, 654, 601, 541 ms). **Decide:** 100 es
  un tope razonable (un minuto de espera para el gesto inusual que el tope existe para frenar)
  y no hace falta pausa entre cierres: la serie con `await` ya es el ritmo que el documento
  aguanta.
- **Corrida 2 — dos lotes de 50 del mismo mes en paralelo, desde dos navegadores** (B arrancó
  3,2 s después que A; 30,7 s corriendo juntos). 3,06 cierres/s combinados sobre el mismo
  `general_2026_03` durante el solapamiento. `registroLog` con 100 CERRAR, uno por operación,
  cada lote con su usuario, y ningún ERROR; 100 pares de InformeOp `activo`. **Decide:** no
  hace falta bloqueo entre pestañas, ni por correctitud (la relectura de `cerrarOperacion` y
  1.5 alcanzan) ni por rendimiento. Además confirma que el log del CERRAR no cuesta tiempo
  medible: con `admin` y `user` el p50 fue menor que con `dev` (CERRAR no hace la lectura del
  diff de `ACCIONES_CON_DIFF`; la entrada viaja en el mismo commit).
- **Dos lotes sobre el mismo mes funcionan, pero pueden tener esperas de algunos segundos al
  principio.** En la corrida 2 hubo siete intervalos de más de 1,5 s, todos en los primeros
  15 s (el mayor, 8 s en el lote A); del commit 16 en adelante los dos lotes corrieron parejos
  (~400 ms). Las absorbieron los reintentos de transacción del SDK: ninguna operación llegó a
  `'fallo'` y el corte no se acercó. La lectura más probable es contención de escritura sobre
  los documentos de `resumenesOp` del mes (la transacción del cierre sólo relee la propia
  operación, y A y B no compartían ninguna); los reintentos no dejan rastro en los datos, así
  que no está probado. Si alguna vez se agotaran los reintentos, la operación sale `'fallo'`
  sin escribir nada y queda abierta: es el caso para el que existen el corte y su texto.
- **Sin medir:** un lote mientras otro usuario cierra a mano. No se espera nada distinto de la
  corrida 2 (un cierre a mano es una transacción más sobre el mismo `general_`).

Verificación del bloque: a mano en demo con un día del generador (~20 operaciones) con rol
`user`: lote completo; Detener a mitad; un fallo aislado provocado (p. ej. cerrar una de las
seleccionadas desde otra pestaña mientras el lote corre) → se reporta y sigue; recargar la
pestaña a mitad → aviso `beforeunload`; lo cerrado antes queda cerrado y el resto sigue
abierto. Guarda de marca: desmarcar desde otra pestaña, con el toggle y sin tocar valores,
tres operaciones seguidas del grupo marcadas que el lote todavía no alcanzó → quedan
`'omitida'` con motivo `'desmarcada'`, el lote no corta y sigue; marcar desde otra pestaña una del grupo sin marcar
→ se cierra normalmente.

### Bloque 8 — Cierre documental

- Skill `modulo-operaciones`: ~~la marca (modelo, reglas)~~ (hecho en el bloque 3; queda el
  criterio de la alerta futura), ~~`editarOperacion` transaccional~~ (hecho en el bloque 2),
  ~~el lote (servicio, modal, límites)~~ (hecho en los bloques 6 y 7), ~~la fila de E1 → E2 de
  la máquina de estados (la transición sigue siendo `cerrarOperacion`; el lote es otro
  caller)~~ (hecho en este bloque: la fila nombra los tres callers), ~~el contrato de
  `restaurarOperacion` con cuatro resets~~ (hecho en el bloque 3).
- ~~Skill `modulo-tarifas`, "Motor": `calcularCierre` también lo usa el coordinador del cierre
  para comparar (contradicción 1 de la auditoría).~~ Hecho en el bloque 1, junto con la fila
  E1 → E2 de `modulo-operaciones` y el paso del generador en `herramientas-demo`.
- ~~CLAUDE.md: la deuda saldada por el bloque 2; la línea de "Coordinadores" que describe
  `editarOperacion`.~~ Hecho en el bloque 2, junto con el contrato de `editarOperacion` en la
  skill `modulo-operaciones` y la fila de Asignaciones de la skill `subsistema-log`.
- ~~Nota "Superada" en `docs/auditorias/cierre-de-operacion.md`, en la forma de
  `docs/README.md`.~~ Hecho en este bloque.

**Implementado (2026-11-17).** No es escribir más documentación: es verificar contra el código
que la que se fue tocando bloque por bloque siga siendo verdad. Lo que quedó:

- **CLAUDE.md:** subsección nueva "Coordinadores cerrarOperacion / editarOperacion y el cierre
  en lote" (en "Patrones establecidos"): lo que el cierre exige y compara, la edición
  transaccional, las cuatro listas de campos de `cierre-op.util.ts` y su chequeo de tipos, la
  marca y el lote. En "Deuda abierta": entra tipar el rechazo del coordinador, el evento "se
  cerraron N operaciones" para cuando exista la capa de eventos y los mensajes de 1.1 sin
  decidir; salen dos preguntas que la auditoría contestó (`firestore.rules` según el estado y
  `lockLiquidacion`).
- **Skills:** las correcciones de lo que el frente dejó viejo (`modulo-operaciones`,
  `migracion-vantruck`); el resto se verificó y no cambió.
- **Auditoría:** nota "Superada" en el encabezado.
- **CHANGELOG.md:** una entrada para todo el frente.
- **Esta spec:** estado al principio, marca de implementado en los bloques 1 a 3 y en éste,
  la corrección de la tarifa retroactiva en 1.1 y la pregunta de la auditoría contestada en
  "Verificación".
- **Comentarios de código:** los que decían algo que el frente volvió falso (JSDoc de
  `OperacionService.marcarListaParaCerrar` y encabezado de `cierre-op.util.ts`).

Quedan en demo 200 operaciones de marzo de 2026 cerradas por la medición de contención (nros
3202–3401). No se limpiaron: lo decide Nico, y si se limpian hay que correr después el
Recálculo de resúmenes de `/migracion`, porque borrar operaciones no revierte lo que sumaron
en `resumenesOp`.

## Puntos de consumo

| Dónde | Qué usa |
|---|---|
| `TableroOpComponent` | `puedeCerrar` por ciclo, toggle de la marca (`marcarListaParaCerrar`), modo selección, `CierreLoteService.validar`, abre el modal del lote |
| `ModalCierreLoteComponent` (nuevo) | Los cuatro grupos de `ValidacionLote`; `CierreLoteService.ejecutar` con progreso, Detener y `beforeunload` |
| `ModalDetalleOpComponent` | Checkbox de la marca en `editar`; lectura de la marca en `vista`; `editarOperacion(this.op, this.opOriginal)` (bloque 2) y `cerrarOperacion(this.op, this.opOriginal)` (1.5) |
| `GeneradorOperacionesService.cerrar` | `cerrarOperacion(op, base)` con un `structuredClone` tomado antes de mutar km y `adExtra` (1.5); pasa 1.1 porque recalcula antes |
| `CierreLoteService` | `OperacionService.rechazoCierre` (las reglas de `validarCierre`, con el motivo tipado), `armarCierre` (en seco), `getOperacionesActuales`, `cerrarOperacion`; `InformeOpService.idsOperacionConInforme` |

## Permisos

Reusa `operaciones.cerrar` (`PermisosService.mapaAccionCrud.cerrar` → `editar`, declarado en
`matrizBase.operaciones` y en `matriz-esperada.json`, E1) para las tres cosas nuevas: el
toggle de la marca, el modo selección y el lote. La marca es una escritura sobre `operaciones`
(`update` = `editar` en las reglas), igual que el cierre, y es preparación del cierre: se gatea
igual.

**Brecha aceptada entre la UI y las reglas.** El permiso de marcar es `operaciones.cerrar`,
pero `firestore.rules` evalúa por colección y acción, no por campo: para las reglas, escribir
la marca es `update` sobre `operaciones`, o sea `editar`. Un rol con editar y sin cerrar podría
escribirla salteando la UI. Hoy no existe ese rol (`mapaAccionCrud.cerrar` → `editar`, así que
los dos coinciden para cada rol); aparecería si un override los separara. Se acepta: marcar no
cierra nada (el lote valida y cierra con sus propios permisos, operación por operación), y
expresar un permiso por campo en las reglas no vale lo que cuesta.

**Sin acción nueva y sin tocar `firestore.rules`, `matriz-esperada.json` ni
`PermisosService.matrizBase`.** El lote no es otra autoridad: es la misma aplicada N veces, y
las reglas verifican escritura por escritura. `dev`, `admin` y `user` tienen todo lo que el
cierre necesita en `operaciones`, `informesOp`, `resumenesOp`, `comisionesVenta` y
`registroLog` (E1, E2); `manager` y `demo` no ven nada de esto.

## Fuera de alcance

- **La capa de eventos, las banderas por entidad y las funciones programadas.** Emitir el evento
  "se cerraron N operaciones" no se construye: es aditivo y entra cuando exista la capa.
- **Las alertas de la fase 1** ("operaciones sin datos de cierre a X días"). Sólo queda fijado
  su criterio (ver "La marca").
- **Portar la herramienta de recálculo de tarifas** desde `main`: sólo se registra la deuda de
  que tiene que borrar la marca.
- **Deudas de la auditoría que no son de este frente**, registradas en CLAUDE.md y no
  arregladas: `lockLiquidacion` (campo muerto), el `console.log` de
  `ModalDetalleOpComponent.ngOnInit`, el Swal de confirmación del cierre que dice "Guardar", el
  JSDoc "best-effort" de `ModalDetalleOpComponent.cerrarOperacion` que contradice al
  coordinador, los `errores` de `calcularCierre` descartados en los callers, y `puedeEditar` /
  `puedeEliminar` de `tablero-op` comparando contra la etiqueta. La excepción es `puedeCerrar`,
  del que el lote depende (bloque 4).
- **Desacoplar guardar de cerrar en `ModalDetalleOpComponent`**, para que el cierre escriba
  sólo los campos que posee y tome el resto de la relectura, como ya hace la edición. Es el
  arreglo de fondo de lo que 1.5 cubre mientras tanto; frente propio, registrado como deuda en
  CLAUDE.md.
- **Los componentes genéricos de tabla.**
- **Reglas, índices, matriz de permisos.** No hay nada que deployar.
- **La migración a Vantruck** y cualquier lectura o escritura en `pf-logistics`.

## Verificación

**Por bloque:** los cuatro pasos del hook de `.claude/settings.json`
(`.claude/hooks/verificar-build.js`): forma de `esRol`, `tsc` sobre todo `src/`, `npm run
test:ci` y `npm run build:demo`. Más lo indicado en cada bloque. Las pruebas a mano son en
demo; cualquier escritura en demo que no sea un gesto de la app (editar un documento desde la
consola para provocar un rechazo) se pide antes.

**Tests nuevos** (`shared/utils/cierre-op.util.spec.ts`): `camposNumericosInvalidos`,
`marcaResultante` (una por fila de la tabla), `avisosDeCierre` (uno por aviso, más una
operación sin avisos).

**Del frente:** el cierre individual desde el modal y el del generador funcionan igual que
antes; un lote de un día del generador cierra todo lo marcado con un CERRAR por operación en
`registroLog`; los cuatro grupos muestran lo que tienen que mostrar; Detener y el corte por
tres fallas dejan el tablero coherente (lo cerrado, cerrado; el resto, abierto y sin cambios).

**Medición de contención en demo — hecha (2026-11-17), resultados en el bloque 7.** Lote solo
de 100 y dos lotes de 50 en paralelo sobre el mismo mes; queda sin medir "un lote mientras otro
usuario cierra a mano". Todo cierre del mes escribe `general_<AAAA>_<MM>` con `increment()`
(C1–C3), y el lote los hace en serie, uno por transacción. Lo planificado:

- **Qué medir:** tiempo por cierre (p50, p95) a lo largo de lotes de 20, 50 y 100; reintentos
  de transacción y errores `aborted` / `resource-exhausted` / `deadline-exceeded`; si el
  tiempo por cierre crece a lo largo del lote.
- **Escenarios:** un lote sólo; dos lotes del mismo mes en paralelo desde dos sesiones (los dos
  escriben el mismo `general_`); un lote mientras otro usuario cierra a mano.
- **Qué decide:** si `MAX_OPERACIONES_LOTE` se ajusta y si hace falta una pausa entre cierres.
  Hoy no hay ninguna, como en el generador (C5).

**Pregunta de la auditoría — contestada (2026-11-16, antes del bloque 6):** cuántas
operaciones abiertas de demo tienen un `valoresNuevos` que no coincide con el recálculo. Se
abrió la revisión del lote sobre las 53 operaciones abiertas de octubre de 2026 en demo: 0
rechazadas (6 marcadas y 47 sin marcar). En demo la condición no aparece; para Vantruck sigue
en pie la restricción de la skill `migracion-vantruck` ("operaciones abiertas al corte con
`valoresNuevos` desfasado").
