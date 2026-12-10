# Auditoría — `editarInformeOp` dentro de una liquidación: lecturas, escrituras y guardas para migrarlo a transacción

Fecha: 2026-12-09 · Rama: refactor

## Alcance

Se relevó el camino de guardado de `InformeLiqService.editarInformeOp` (`servicios/informes-liq/informe-liq.service.ts`) de punta a punta:

1. las lecturas, documento por documento, incluidas las que hace `LogRegistroService.agregarAlBatch`;
2. las escrituras, con su `modo` y su uso de `increment`;
3. los precedentes de `increment` y de `modo: 'fusionar'` dentro de `commitEnTransaccion`, y el mapeo de `aplicarEscritura`;
4. la comparación de guardas con `InformeOpService.rechazoEdicion`;
5. el camino de la UI y del rechazo;
6. la cobertura de specs y la capacidad de los dobles en memoria.

También se confirmó el hallazgo sobre `FinanzasConsultaService.observarInformesAbiertos` y se listaron los lectores de `estadoFinanciero`.

**Quedó afuera, por instrucción:**
- el bug en sí (ya diagnosticado en CLAUDE.md);
- cualquier diseño de la migración;
- `EdicionInformeOpService.calcular` y lo que calcula el editor;
- vincular y desvincular facturas;
- el fixture L3;
- la `observacionInforme` pisada;
- los documentos viejos sin `estadoFinanciero`.

No se leyeron datos de demo ni de producción.

Los textos de `resultado.error` de `EdicionInformeOpService.calcular` no se transcribieron, porque están fuera de alcance. Llegan al usuario por el Swal "No se pudo recalcular" del editor, antes del guardado.

## Contradicciones con la documentación vigente

### 1. La entrada de deuda de `editarInformeOp` en CLAUDE.md se queda corta: confirmado

CLAUDE.md, "Deuda abierta", entrada `InformeLiqService.editarInformeOp`, dice que con un total que pasa de 0 a algo el informe queda `'cobrado'` con saldo positivo, "así que el informe **no entra en `FinanzasConsultaService.observarInformesAbiertos`** […] y no se puede cobrar". Para el caso inverso dice que el informe "aparece como fantasma en esa lista".

El código muestra que eso vale sólo para un informe en `'facturado'`. `FinanzasConsultaService.observarInformesAbiertos`:

```ts
const emitidos$ = this.consultaLiq.observarPorEstado('emitido');
const facturados$ = this.db
  .observarPorCampoEIn<InformeLiqNuevo>(this.COL_LIQ, 'estado', 'facturado', 'estadoFinanciero', ['pendiente', 'parcial'])
  .pipe(map(items => items.map(i => ({ ...i, idInfLiq: i.id }))));
return combineLatest([emitidos$, facturados$]).pipe(
  map(([emitidos, facturados]) => [...emitidos, ...facturados]),
);
```

- `InformeLiqConsultaService.observarPorEstado` filtra sólo por `where('estado', '==', estado)`, a través de `DbFirestoreService.observarPorCampo`.
- Los `'emitido'` entran **todos**, sin mirar `estadoFinanciero`. El filtro por `estadoFinanciero in ['pendiente','parcial']` se aplica sólo a los `'facturado'`, a través de `DbFirestoreService.observarPorCampoEIn`.
- El JSDoc del método lo dice: "emitidos (todos; todavía sin factura) + facturados con saldo".

`editarInformeOp` sólo opera sobre un InformeLiq en `'borrador'` o `'emitido'` (su guarda `liq.estado !== 'borrador' && liq.estado !== 'emitido'`). Por eso el `estadoFinanciero` desfasado que deja no cambia la pertenencia a esa lista mientras el informe sigue `'emitido'`. Empieza a pesar cuando el informe pasa a `'facturado'`, porque ninguno de los gestos de ese paso reescribe `estadoFinanciero`:
- vincular y `desvincularFactura`;
- `facturarSinComprobante`, con el comentario "estadoFinanciero no se escribe: este gesto no lo administra".

Lo mismo vale para el "fantasma" del caso inverso: como `'emitido'`, el informe ya estaba en la lista por estado, cualquiera fuera su saldo.

### 2. Matiz de la premisa del punto 2 de la instrucción

La instrucción pide aclarar "cuál es la **única** parte no fija", nombrando las claves de `clavesDeOperacion`. Hay **dos** partes no fijas:

- **`resumenesOp`.** En este gesto queda en a lo sumo 3 (ver Escrituras). Con 3 se cuentan las claves neteadas de vieja y nueva, que en este gesto coinciden. Las claves cuyo neto da cero se omiten.
- **`comisionesVenta`.** Hay una escritura por vendedor del snapshot `op.cliente.comisiones` cuyo monto o base cambió (`ComisionVentaFactoryService.escriturasEdicion`). Esa cantidad depende del cliente, no de la edición.

## Inventario de archivos

| Archivo | Tipo | Rol |
|---|---|---|
| `src/app/servicios/informes-liq/informe-liq.service.ts` | servicio | `editarInformeOp` (el gesto), `obtenerPorId`, `agregarEscrituraInformeLiqParcial`, `editarDatos` y `revertirEmitido` (escritores de `estadoFinanciero`) |
| `src/app/servicios/informes-liq/informe-liq-factory.service.ts` | factory | `recalcularTotal`, `recalcularValoresFinancieros`, `escrituraDeltaContraParte` |
| `src/app/servicios/informes-op/informe-op.service.ts` | servicio | `armarEscriturasEdicion`, `agregarLogsPorPieza`, `conContraparteReleida`, `deltaTotalContraParte`, `rechazoEdicion`, `editar`, `obtenerPorId`, `leerEnTransaccion` |
| `src/app/servicios/operaciones/operacion-factory.service.ts` | factory | `agregarEscrituraOperacionParcial`, `opToFirestore` |
| `src/app/servicios/reportes/resumenes-op/resumen-op-factory.service.ts` | factory | `escriturasEdicion`, `clavesDeOperacion`, `escrituraIncremento` |
| `src/app/servicios/vendedores/comision-venta-factory.service.ts` | factory | `escriturasEdicion`, `escritura` |
| `src/app/servicios/log-registro/log-registro.service.ts` | servicio | `agregarAlBatch` (lectura implícita) |
| `src/app/servicios/database/db-firestore.service.ts` | servicio | `commitBatch`, `commitEnTransaccion`, `aplicarEscritura`, `leerEnTransaccion`, `getById` |
| `src/app/shared/utils/cierre-op.util.ts` | util | `CAMPOS_DE_LA_EDICION_DE_INFORME_OP`, `camposEdicionDeInformeOp` |
| `src/app/shared/utils/finanzas.util.ts` | util | `errorTotalLiq`, `normalizarValoresFinancieros`, `saldoDe`, `estadoFinancieroDe` |
| `src/app/interfaces/edicion-informe-op.ts` | interfaz | `ResultadoEdicionInformeOp`, `ResultadoContraparteEdicion`, `AnterioresEdicionInformeOp`, `PoliticaLogEdicion` |
| `src/app/shared/modales/informe-liq-nuevo-detalle/informe-liq-nuevo-detalle.component.ts` / `.html` | componente | Único caller de `editarInformeOp` |
| `src/app/shared/modales/informe-op-editor/informe-op-editor.component.ts` | componente | El editor (lecturas al abrir, `armarOperacionEditada`, `confirmar`) |
| `src/app/raiz/liquidacion/informe-op-listado/informe-op-listado.component.ts` / `.html` | componente | El otro abridor del editor (camino `InformeOpService.editar`) |
| `src/app/servicios/finanzas-nueva/finanzas-consulta.service.ts` | servicio | `observarInformesAbiertos` |
| `src/app/servicios/informes-liq/informe-liq.service.spec.ts` | spec | Doble en memoria A |
| `src/app/servicios/finanzas-nueva/movimiento-fin.service.spec.ts` | spec | Doble en memoria B |
| `src/app/servicios/operaciones/operacion.service.recalculo-vigencia.spec.ts` | spec | Único doble que interpreta notación de punto (referencia) |
| `firestore.indexes.json` | índice | `informesLiq (estado, estadoFinanciero)` |

## Interfaces y tipos

`interfaces/edicion-informe-op.ts`. Lo que llega a `editarInformeOp`:

```ts
export interface ResultadoEdicionInformeOp {
  operacionVieja: ConId<Operacion>;
  operacion: ConId<Operacion>;
  informeEditado: ConId<InformeOpNuevo>;
  contraparte: ResultadoContraparteEdicion | null;
}

export interface ResultadoContraparteEdicion {
  idInfOp: string;
  sync: 'completo' | 'soloMonto';
  informe: ConId<InformeOpNuevo> | { contraParte: { monto: number } };
  idInfLiq: string | null;
  montoPrevio: number;
}

export interface AnterioresEdicionInformeOp {
  operacion: Operacion;
  informeEditado: InformeOpNuevo;
  contraparte: InformeOpNuevo | null;
}

export type PoliticaLogEdicion =
  | 'porPieza'
  | { unaEntrada: { anterior: Operacion } };
```

Lo que el `ResultadoEdicionInformeOp` trae y lo que no:

- **Lo que trae:** la operación como el editor la vio al abrir (`operacionVieja`) y el InformeOp editado. En `EntradaEdicionInformeOp.informeEditado` (el que alimenta `calcular`) el JSDoc dice "El InformeOp del lado editado, previo, con lo propio del informe ya aplicado". Es la copia que el editor recibió de la fila, no una relectura.
- **La contraparte:** el editor la leyó al abrir (`InformeOpEditorComponent.ngOnInit`, `informeOpServ.obtenerPorId(this.informeOp.contraParte.idInfOp)`).
- **Lo que no trae:** el InformeLiq propio, que no está en ningún campo del tipo.

`DbFirestoreService`:

```ts
export type ModoEscritura = 'crear' | 'reemplazar' | 'eliminar' | 'actualizar' | 'fusionar';
export interface EscrituraBatch { coleccion: string; id: string; data: any; modo: ModoEscritura; }
```

El JSDoc de `EscrituraBatch.data` fija la convención de las claves:
- `'actualizar'` lleva notación de punto;
- `'fusionar'` lleva objetos anidados; una clave con punto se guardaría literal.

## Servicios y métodos

### 1. Inventario de LECTURAS del camino actual

Las lecturas suceden en el orden de la tabla, todas fuera de transacción.

| # | Quién la dispara (cadena) | Colección / documento | Método de `DbFirestoreService` | ¿La suprime pasar `anteriores`? |
|---|---|---|---|---|
| L1 | `editarInformeOp` → `InformeOpService.obtenerPorId(idInfOp)` | `informesOp/{informeEditado.idInfOp}` (`previo`) | `getById` | No: es del orquestador, no del log |
| L2 | `editarInformeOp` → `InformeLiqService.obtenerPorId(previo.idInfLiq)` | `informesLiq/{previo.idInfLiq}` (`liq`) | `getById` | No: es del orquestador |
| L3 | `editarInformeOp` → `InformeOpService.obtenerPorId(resultado.contraparte.idInfOp)`, **sólo si** `resultado.contraparte?.sync === 'soloMonto'` | `informesOp/{contraparte}` (`contraReleida`) | `getById` | No: es del orquestador |
| L4 | `editarInformeOp` → `armarEscriturasEdicion(…)` **sin** `politica` ni `anteriores` → `agregarLogsPorPieza` → `agregarAlBatch('EDITAR', 'operaciones', idOperacion, msj, undefined)` | `operaciones/{idOperacion}` | `getById` (rama `anterior !== undefined ? anterior : await this.db.getById(...)`) | **Sí** (`anteriores.operacion`, pasado por `opToFirestore`) |
| L5 | misma cadena → `agregarAlBatch('EDITAR', 'informesOp', informeEditado.idInfOp, msj, undefined)` | `informesOp/{informeEditado.idInfOp}`: **el mismo documento que L1, leído otra vez** | `getById` | **Sí** (`anteriores.informeEditado`, por `sinIds`) |
| L6 | misma cadena → `agregarAlBatch('EDITAR', 'informesOp', contraparte.idInfOp, msj, undefined)`, **sólo si** `contraparte !== null`; con `soloMonto` es el mismo documento que L3 | `informesOp/{contraparte}` | `getById` | **Sí** (`anteriores.contraparte`; si es `null`, se pasa `null` y no se lee) |

Lecturas que **no** ocurren:

- **El log del delta del InformeLiq de la contraparte** (`agregarLogsPorPieza`, rama `if (deltaContra)`) pasa `anterior = null` explícito. El comentario dice: "`null` (y no undefined) es lo que le dice a agregarAlBatch que no lo lea".
- **El log del InformeLiq propio** (en `editarInformeOp`, después del armador) pasa `anteriorLiq`, armado desde L2. No lee.
- **`OperacionFactoryService`** (`agregarEscrituraOperacionParcial`, `opToFirestore`) sólo construye. Su único inyectado es `ProveedorService`, que usa `crearOperacionBase` y que el armador no invoca.
- **`ResumenOpFactoryService.escriturasEdicion`** sólo construye. El JSDoc de la clase dice "sin lecturas ni commits", y el método no inyecta nada.
- **`ComisionVentaFactoryService.escriturasEdicion`** sólo construye. El JSDoc de la clase dice "sin lecturas ni commits: arma las EscrituraBatch".
- **`InformeLiqFactoryService.escrituraDeltaContraParte`** sólo construye. Su JSDoc dice "`increment`, sin leer el InformeLiq […] Solo construye".
- **`InformeLiqFactoryService.recalcularTotal` y `recalcularValoresFinancieros`** son puras.
- **`conContraparteReleida`** es pura: toma `idInfLiq` y `contraParte.monto` de L3.

Detalles de `LogRegistroService.agregarAlBatch` que afectan el inventario:

- **El orden de la lectura.** La lectura implícita ocurre **antes** de `construirEntrada`, que es la que devuelve `null` para el rol `dev`. Con un usuario `dev`, L4–L6 se hacen igual aunque después no se escriba ninguna entrada de log.
- **Cuándo se lee.** Sólo si `accion` está en `ACCIONES_CON_DIFF` (EDITAR lo está) **y** hay en `escrituras` una escritura a la misma `coleccion`/`id` (`escrituras.find(...)` toma **la primera** que coincide).
- **Cómo diffea.** Una escritura `'actualizar'` se diffea con `diffParcial`, que resuelve las claves con punto sobre el documento anterior. El resto de los modos usa `diffCampos`, de primer nivel.

Lecturas que no son del guardado pero alimentan el `resultado`:
- `InformeOpEditorComponent.ngOnInit` lee la operación (`OperacionService.obtenerPorId`) y la contraparte (`InformeOpService.obtenerPorId`) al **abrir** el editor.
- El InformeOp editado es la fila que `InformeLiqNuevoDetalleComponent` cargó en `cargar()`.

`editarInformeOp` nunca relee la operación para decidir nada. La única lectura de la operación en el guardado es L4, del log.

### 2. Inventario de ESCRITURAS del mismo camino

Las escrituras se listan en el orden en que se empujan al array. El commit es **uno solo**: `this.db.commitBatch(escrituras)`.

| # | Pieza que la arma | Colección / documento | `modo` | `increment` | Condición |
|---|---|---|---|---|---|
| E1 | `armarEscriturasEdicion` → `OperacionFactoryService.agregarEscrituraOperacionParcial(…, camposEdicionDeInformeOp(operacion))` | `operaciones/{idOperacion}` | `'actualizar'` | no | siempre |
| E2 | `armarEscriturasEdicion` → `agregarEscrituraInformeOpCompleto(informeEditado)` | `informesOp/{informeEditado.idInfOp}` | `'reemplazar'` | no | siempre |
| E3 | `armarEscriturasEdicion`, `sync === 'completo'` → `agregarEscrituraInformeOpCompleto` · `sync === 'soloMonto'` → `agregarEscrituraInformeOpParcial({'contraParte.monto': monto})` | `informesOp/{contraparte}` | `'reemplazar'` o `'actualizar'` | no | si `contraparte !== null` |
| E4 | `armarEscriturasEdicion` → `InformeLiqFactoryService.escrituraDeltaContraParte` | `informesLiq/{idInfLiq de la contraparte}`, `{'valores.totalContraParte': increment(delta)}` | `'actualizar'` | **sí** | `sync === 'soloMonto'`, con `idInfLiq` y `delta !== 0` (`deltaTotalContraParte`) |
| E5 | `agregarLogsPorPieza` → `agregarAlBatch` (operación) | `registroLog/{generarId}` | `'crear'` | no | si el rol no es `dev` |
| E6 | ídem (InformeOp editado) | `registroLog` | `'crear'` | no | ídem |
| E7 | ídem (contraparte) | `registroLog` | `'crear'` | no | ídem, y `contraparte !== null` |
| E8 | ídem (delta del InformeLiq de la contraparte) | `registroLog` | `'crear'` | no | ídem, y E4 existe |
| E9 | `ResumenOpFactoryService.escriturasEdicion` → `escrituraIncremento` | `resumenesOp/{clave}` | `'fusionar'` | **sí** (objetos anidados de `increment`) | una por clave con neto distinto de cero |
| E10 | `ComisionVentaFactoryService.escriturasEdicion` → `escritura` | `comisionesVenta/{idOperacion}_{idVendedor}` | `'fusionar'` | **sí** (`monto`, `saldo`) | una por vendedor del snapshot con delta o base distintos |
| E11 | `editarInformeOp` → `agregarEscrituraInformeLiqParcial` | `informesLiq/{liq.idInfLiq}` (propio): `valores.totalTarifaBase`, `.totalAcompaniante`, `.totalKmMonto`, `.totalAdExtra`, `.total`, `.totalContraParte`, `valoresFinancieros.total`, `valoresFinancieros.saldo`, **valores absolutos** calculados desde L1 y L2 | `'actualizar'` | no | siempre |
| E12 | `editarInformeOp` → `agregarAlBatch('EDITAR', 'informesLiq', …, anteriorLiq)` | `registroLog` | `'crear'` | no | si el rol no es `dev` |

E11 no incluye `estadoFinanciero`.

**Claves de `resumenesOp` (E9).**
- `clavesDeOperacion` devuelve siempre 3 claves: `general_<mes>`, `cliente_<id>_<mes>`, y `proveedor_<id>_<mes>` o `chofer_<id>_<mes>`.
- `escriturasEdicion` netea las 3 de `opVieja` contra las 3 de `opNueva` por `clave.id`.
- `InformeOpEditorComponent.armarOperacionEditada` parte de un `structuredClone(this.operacion)` y sólo cambia `km`, `acompaniante`, `acompanianteCant`, `observaciones`, `hojaRuta`, `adExtra`, el multiplicador y la tarifa base manual del lado editado. No cambia `fecha`, `cliente`, `chofer` ni `proveedor`, así que en este gesto las claves de vieja y nueva coinciden: **a lo sumo 3 escrituras**.
- Las claves con neto cero se omiten (`filter(n => !this.esCero(n.metricas))`).
- El tope teórico del método, con claves distintas, es 6, y este gesto no lo alcanza.

**Total en el peor caso realista** (rol no `dev`, contraparte en `soloMonto` dentro de un InformeLiq con delta distinto de cero, y las 3 claves de resumen con cambio):
- partes fijas: E1 + E2 + E3 + E4 + E5…E8 (4) + E11 + E12 = **10**;
- partes variables: E9 (≤ 3) + E10 (V, la cantidad de vendedores en `op.cliente.comisiones`).

Total: **13 + V**. Con el rol `dev` se restan los 6 logs (E5–E8, E12). Con la contraparte `'activo'` (`sync === 'completo'`) desaparecen E4 y E8.

**Si E4 y E11 pueden caer sobre el mismo documento.** E4 apunta al InformeLiq de la **contraparte** y E11 al **propio**. Un InformeLiq es de un solo `tipo` (`TipoEntidadLiq`, `interfaces/informe-liq-nuevo.ts`) y la contraparte es el InformeOp del otro lado, así que por construcción son documentos distintos. No se verificó que ningún dato lo contradiga (ver Preguntas abiertas).

### 3. `increment` y `modo: 'fusionar'` dentro de `commitEnTransaccion`: precedentes

**Hay precedentes. Este gesto no sería el primero.** Los tres factories que emiten `increment` son `ResumenOpFactoryService`, `ComisionVentaFactoryService` e `InformeLiqFactoryService.escrituraDeltaContraParte`, y los tres sólo construyen. Los gestos que los commitean dentro de `commitEnTransaccion` son:

| Servicio.método | Colección con `increment` / `fusionar` | De dónde salen |
|---|---|---|
| `OperacionService.cerrarOperacion` | `resumenesOp` y `comisionesVenta` (`'fusionar'` + `increment`) | `armarCierre`, armado **antes** de la transacción (`escriturasCierre`, `escriturasSuma(opCerrada, 1)`), copiado dentro del callback |
| `OperacionService.bajaOperacionCerrada` | `resumenesOp` (`escriturasSuma(op, -1)`, sólo si `op.resumenProcesado`), `comisionesVenta` (`escriturasBaja`) | dentro del callback, después de las lecturas |
| `OperacionService.recalcularPorVigencia` (rama cerrada) | `resumenesOp`, `comisionesVenta` (`'fusionar'` + `increment`) y `informesLiq` (`'actualizar'` + `increment`, `escrituraDeltaContraParte`) | `armarEscriturasEdicion(r, msj, { unaEntrada: { anterior: actual } })` |
| `InformeOpService.editar` | las mismas tres, por `armarEscriturasEdicion` | dentro de `commitEnTransaccion`, con `'porPieza'` y `anteriores` releídos |

`InformeOpService.editar` y `recalcularPorVigencia` ya commitean en transacción **exactamente el mismo armador** que hoy usa `editarInformeOp` por `commitBatch`, incluido el `increment` en `'actualizar'` con notación de punto sobre `informesLiq`.

**Otros transforms de FieldValue en transacción.** `LiquidacionVentaService.emitir` y `anular` usan `arrayUnion`/`arrayRemove` en `'actualizar'` sobre `comisionesVenta`. Esos mismos gestos leen las comisiones con `leerEnTransaccion` y escriben `montoLiquidado`/`saldo` **absolutos** sobre los documentos que la edición incrementa con `'fusionar'`.

**Sin `increment` ni `fusionar`, verificados:**
- `MovimientoFinService`: todos sus gestos (`registrar`, `registrarAjuste`, `cerrarSaldo`, `registrarDevolucion`, `anular`, `imputarSaldo`) escriben valores absolutos;
- `LiquidacionVentaService`, salvo los `arrayUnion`/`arrayRemove` ya dichos;
- los métodos transaccionales de `InformeLiqService`;
- las transacciones de Cliente, Chofer, Proveedor, ComprobanteExterno y Tarifario;
- `NumeradorService`.

**Mapeo de `aplicarEscritura`.** Lo comparten `commitBatch` (sobre `WriteBatch`) y `commitEnTransaccion` (sobre `Transaction`), a través de la interfaz `DestinoEscritura { set, update, delete }`:

| `modo` | Llamada (idéntica en `WriteBatch` y `Transaction`) |
|---|---|
| `'crear'` | `set(ref, data)`: sobrescribe; no usa `create()` |
| `'reemplazar'` | `set(ref, data)` |
| `'fusionar'` | `set(ref, data, { merge: true })`: crea si no existe |
| `'actualizar'` | `update(ref, data)`: falla si el documento no existe; claves con punto |
| otro (`'eliminar'`) | `delete(ref)` |

Además, `aplicarEscritura` lanza si `e.id` es falsy.

Las diferencias entre los dos caminos no están en el mapeo:
- **Límite de 500.** `commitBatch` parte en chunks de 500 y los chunks no son atómicos entre sí. `commitEnTransaccion` lanza si son más de 500 (`commitEnTransaccion: ${n} escrituras superan el límite de 500 por transacción.`).
- **El callback.** En `commitEnTransaccion` el callback `armar` corre dentro de `runTransaction`, que puede reintentarlo. Las lecturas son `tx.get` (`leerEnTransaccion`).
- **Las lecturas de log.** Una lectura `getById` dentro del callback, como la de `agregarAlBatch` sin `anterior`, **no** pasa por `tx`: es un `getDoc` suelto.

### 4. Guardas de concurrencia: comparación

**Lo que verifica hoy `editarInformeOp`.** Todo se evalúa sobre lecturas no transaccionales (L1, L2):

| Guarda | Dato | Texto del rechazo |
|---|---|---|
| El InformeOp existe | L1 | `` `No existe el informe ${idInfOp}.` `` |
| El InformeOp está en `'proforma'` o `'liquidado'` y tiene `idInfLiq` | L1 (`previo.estado`, `previo.idInfLiq`) | `` `El informe ${idInfOp} no está dentro de una liquidación (estado '${previo.estado}'). Editalo desde el listado de informes.` `` |
| El InformeLiq existe | L2 | `` `No existe el informe de liquidación ${previo.idInfLiq}.` `` |
| El InformeLiq está en `'borrador'` o `'emitido'` | L2 (`liq.estado`) | `` `El informe de liquidación está en estado '${liq.estado}' y no se puede editar.` `` |
| El total recalculado no es negativo | E11 calculado (`errorTotalLiq(valores.total)`) | `` `El total de la liquidación es negativo ($ ${…}): los ajustes superan el valor de las operaciones. Revisá los ajustes.` `` |

Cualquier excepción, sea del armador, de las lecturas o del `commitBatch`, termina en `` `Error al guardar la edición: ${e?.message ?? e}` `` y en un `registrarError('EDITAR', 'informesOp', idInfOp, …)`.

Lo que `editarInformeOp` no compara:
- la operación contra `operacionVieja`;
- la contraparte contra el `sync` del resultado;
- que `previo.idInfLiq` sea el `idInfLiq` del InformeOp editado.

**Lo que verifica `InformeOpService.rechazoEdicion`**, guarda por guarda, contra `actual` (la operación releída), `infActual` (el InformeOp editado releído) y `contraActual` (la contraparte releída):

| # | Verifica | Compara contra | Texto del rechazo | ¿Hay dato hoy, en `ResultadoEdicionInformeOp` + lo releído? | ¿Aplicable tal cual a un InformeOp dentro de una liquidación? |
|---|---|---|---|---|---|
| R1 | `actual.estado?.ciclo === 'cerrada'` | ciclo de la operación releída | `` `La operación ${etiquetaOp(actual)} ya no está cerrada (ahora '${actual.estado?.ciclo}'). Volvé a abrir el informe para ver los cambios.` `` | **No.** `editarInformeOp` no lee la operación para decidir; la única lectura es L4, del log | **No tal cual.** Un InformeOp `'liquidado'` puede pertenecer a una operación con ciclo `'liquidada'` (los dos lados liquidados, CLAUDE.md, "Estado de la operación"), y R1 la rechazaría |
| R2 | `camposQueDifieren(operacionVieja, actual, CAMPOS_DE_LA_EDICION)` vacío | `operacionVieja` (lo que vio el editor al abrir) contra la operación releída | `mensajeOperacionCambio(actual, distintos)` (texto armado en `cierre-op.util`; no se transcribió) | `operacionVieja` **sí** (en el resultado); `actual` **no** se lee para decidir | Sí en principio: `estado` no está en `CAMPOS_DE_LA_EDICION` (está en `CAMPOS_TOMADOS_DEL_DOCUMENTO`, CLAUDE.md), así que las transiciones de liquidación o proforma no la disparan. No se verificó campo por campo (ver Preguntas abiertas) |
| R3 | `infActual` existe | InformeOp editado releído | `` `El informe ${informeEditado.idInfOp} ya no existe.` `` | **Sí** (L1, sin transacción) | Sí |
| R4a | `infActual.estado === 'activo'` | estado del InformeOp releído | `` `El informe ${id} cambió desde que abriste el editor (ahora está '${estado}'). Volvé a abrirlo para ver los cambios.` `` | Sí (L1) | **No: inaplicable.** Un InformeOp dentro de una liquidación está, por definición, en `'proforma'` o `'liquidado'`; `editarInformeOp` exige lo contrario |
| R4b | `!infActual.idInfLiq` | `idInfLiq` del releído | ídem, motivo `ahora está dentro de una liquidación` | Sí (L1) | **No: inaplicable.** El InformeOp tiene `idInfLiq` por definición |
| R4c | `!infActual.bloqueadoPorContraparte` | bandera del releído | ídem, motivo `quedó bloqueado por la proforma de su contraparte` | Sí (L1) | **No tal cual.** Es la compuerta del lápiz de `InformeOpListadoComponent` (comentario "La misma compuerta que el lápiz de InformeOpListadoComponent"), escrita para un InformeOp suelto. No se verificó si un InformeOp dentro de una liquidación puede tener la bandera en `true` |
| R5 | `syncEsperado === syncResultado`, con `'completo' ⇔ 'activo'`, `'soloMonto' ⇔ 'proforma'/'liquidado'` y nada ⇔ `'anulado'` o inexistente | estado de la contraparte releída contra `resultado.contraparte?.sync` | `` `La contraparte (InformeOp ${…}) cambió de estado desde que abriste el editor (estaba '${antes}', ahora '${contraActual?.estado ?? 'inexistente'}'). Volvé a abrirlo para ver los cambios.` `` | **Parcial.** El `sync` está en el resultado; la contraparte se relee (L3) **sólo** si `sync === 'soloMonto'`. Con `'completo'` o `null` no hay relectura | Sí: la regla depende del estado de la contraparte, no del InformeOp editado |

Guardas de `editarInformeOp` sin par en `rechazoEdicion`: el estado del InformeLiq propio (`'borrador'`/`'emitido'`) y `errorTotalLiq`. `editar` no las tiene porque no toca un InformeLiq propio.

## Componentes y puntos de consumo

### 5. El camino de la UI y del rechazo

| Componente | Cómo lo usa | Archivo |
|---|---|---|
| `InformeLiqNuevoDetalleComponent.editarInformeOp(inf)` | Abre `InformeOpEditorComponent` con `modalService.open(…, { size: 'lg', centered: true })`, espera `modalRef.result` y llama a `InformeLiqService.editarInformeOp(resultado)`. Es el **único caller** del método | `shared/modales/informe-liq-nuevo-detalle/informe-liq-nuevo-detalle.component.ts`; el lápiz `(click)="editarInformeOp(inf)"` en el `.html`, dentro de `@if (editable)` |
| `InformeOpListadoComponent.editar(informe)` | El otro abridor del editor; guarda con `InformeOpService.editar`. El lápiz se renderiza bajo `@if (informeOp.estado === 'activo' && !informeOp.bloqueadoPorContraparte)` | `raiz/liquidacion/informe-op-listado/informe-op-listado.component.ts` / `.html` |

El selector `app-informe-op-editor` sólo aparece en su `@Component`. No hay `import()` dinámico del editor. Está declarado en `SharedModule`.

**Quién abre `InformeLiqNuevoDetalleComponent`.**

| Pantalla | Método | `modulo` |
|---|---|---|
| `BorradoresLiqComponent` | `verDetalle` | default `'liquidaciones'` |
| `FacturacionEmitidosComponent` | `verDetalle` | `'facturacion'` |
| `FacturacionFacturadosComponent` | `verDetalle` | `'facturacion'` |
| `FacturacionRevertidosComponent` | `verDetalle` | `'facturacion'` |
| `CuentaEntidadComponent` | `onAccionComprobante` (`ev.id === 'ver'`) | `'facturacion'` |

El lápiz sólo existe con `editable`:

```ts
get editable(): boolean {
  if (!this.liq) return false;
  const estadoEditable = this.liq.estado === 'borrador' || this.liq.estado === 'emitido';
  return estadoEditable && this.permisos.puede(this.modulo, 'editar');
}
```

En Facturados y Revertidos el modal queda de solo lectura.

**Qué decide entre `editar` y `editarInformeOp`.** No lo decide el editor: devuelve un `ResultadoEdicionInformeOp`, y el servicio lo elige la pantalla que lo abrió.

**El caller con un resultado en falso.** Código de `InformeLiqNuevoDetalleComponent.editarInformeOp`:

```ts
this.guardando = true;
try {
  const res = await this.informeLiqServ.editarInformeOp(resultado);
  Swal.fire({ icon: res.exito ? 'success' : 'error', text: res.mensaje });
  if (res.exito) await this.cargar();
} finally {
  this.guardando = false;
}
```

- **Qué muestra.** Un `Swal` con `icon: 'error'`, sin título, con el `mensaje` del servicio tal cual. El componente no agrega texto propio.
- **El modal del editor ya está cerrado.** `InformeOpEditorComponent.confirmar()` hace `this.activeModal.close(resultado)` **antes** del guardado, y el editor no escribe nada. El modal de detalle de la liquidación queda abierto detrás del Swal.
- **No refresca:** `cargar()` corre sólo con `res.exito`.
- **El usuario pierde lo que tipeó.** La instancia del editor se destruyó al cerrarse. Para reintentar, se vuelve a abrir el editor, que recarga desde Firestore en `ngOnInit`.
- **`guardando`.** Es `InformeLiqNuevoDetalleComponent.guardando`; se resetea en `finally`. Mientras está en `true`, se ve `<app-spinner>` y se deshabilitan "Descartar" y "Guardar cambios". El editor no tiene bandera propia.
- **Con éxito:** Swal `'success'` con `'Informe editado y liquidación recalculada correctamente.'`, y después `await this.cargar()`.

**Textos de error que ya existen en el camino.**

- En `InformeLiqNuevoDetalleComponent.editarInformeOp`, antes de abrir el editor, si `hayCambios` es verdadero (icon `info`): `'Guardá o descartá los cambios del informe antes de editar un informe de operación.'`
- En `InformeOpEditorComponent`. Con estos el editor sigue abierto, salvo en `ngOnInit`:
  - `ngOnInit`: `Swal.fire('Error', 'No se encontró la Operación asociada a este InformeOp.', 'error')` y `activeModal.dismiss()`. El caller lo trata como cancelación.
  - `confirmar`, validación: `Swal.fire('Faltan datos', errores.join(' — '), 'warning')`, con estos posibles errores:
    - `'El km no puede ser negativo.'`
    - `'El multiplicador debe estar entre 0 y 2.'`
    - `'La cantidad de acompañantes no puede ser 0.'`
    - `'Cargá un valor válido para la tarifa base manual.'`
    - `'Cargá un concepto para el adicional extra.'`
  - `confirmar`, recálculo: `Swal.fire('No se pudo recalcular', resultado.error, 'error')`.
  - `notificarEstadoContraparte`: un Swal informativo, `'Contraparte no activa'`.
- En `InformeLiqService.editarInformeOp`: los cinco rechazos de la tabla del punto 4 y el `catch` (`Error al guardar la edición: …`).

**Comparación con el otro caller.** `InformeOpListadoComponent.editar` muestra el mismo Swal de error con `res.mensaje`. Con éxito muestra el texto fijo `'El informe se editó correctamente.'` (ignora el `mensaje` del servicio) y no recarga, porque refresca el listener `observarPorPeriodo`. El texto de error de `InformeOpService.editar` agrega el punto final: `` `Error al guardar la edición: ${texto}${texto.endsWith('.') ? '' : '.'}` ``. El de `editarInformeOp`, no.

## Colecciones de Firestore involucradas

| Colección | Qué le hace este gesto | Otros escritores relevantes |
|---|---|---|
| `informesOp` | E2 (`'reemplazar'` desde la copia del editor), E3; lecturas L1, L3, L5, L6 | `InformeLiqService` (liquidar, revertir), `OperacionService` (cierre, baja) |
| `informesLiq` | E11 (propio, `'actualizar'`, valores absolutos desde L2, **sin** `estadoFinanciero`), E4 (contraparte, `increment`); lectura L2 | `MovimientoFinService` (`valoresFinancieros` + `estadoFinanciero` absolutos, en transacción), `editarDatos`, `emitirBorrador`, `revertirEmitido`, vincular y desvincular |
| `operaciones` | E1 (parcial, `CAMPOS_DE_LA_EDICION_DE_INFORME_OP`); lectura L4 (sólo del log) | `editarOperacion`, `cerrarOperacion`, liquidación (banderas de estado) |
| `resumenesOp` | E9 (`'fusionar'` + `increment`) | cierre, baja de cerrada, `InformeOpService.editar`, recálculo |
| `comisionesVenta` | E10 (`'fusionar'` + `increment` sobre `monto` y `saldo`) | `LiquidacionVentaService` (absolutos sobre `montoLiquidado`/`saldo`, en transacción) |
| `registroLog` | E5–E8, E12 (`'crear'`) | todos |

### Lectores de `estadoFinanciero` (todo el repo)

- **`firestore.rules`:** ninguna referencia.
- **`functions/src`:** ninguna referencia.
- **Templates `.html`:** ninguna referencia.
- **`firestore.indexes.json`:** índice compuesto `informesLiq (estado ASC, estadoFinanciero ASC)`.

En `src/app`, sin specs:

| Lector | Qué hace con el campo |
|---|---|
| `DbFirestoreService.observarPorCampoEIn` | Consulta genérica `==` + `in`; su JSDoc nombra a `estadoFinanciero` como primer uso |
| `FinanzasConsultaService.observarInformesAbiertos` | Filtro de consulta sobre `'facturado'`. Alimenta `observarBaseCuentas` → `observarCuentas`, y también `ImputarSaldoComponent`, `RegistrarMovimientoComponent` y `GeneradorCobrosService` |
| `finanzas.util` `estadoFinancieroDe(vf, actual?)` | Deriva el estado; lee el actual sólo para conservar `'incobrable'` con saldo 0 |
| `comprobante-externo.util` `estadoFinancieroComprobanteDe` | Ídem, para comprobantes externos |
| `MovimientoFinService.anular` e `imputarDocumento` | Leen `liq.estadoFinanciero` / `comprobante.estadoFinanciero` como `actual` de la derivación |
| `InformeLiqService.editarDatos` (sólo si está emitido) y `revertirEmitido` | `estadoFinancieroDe(vf, liq.estadoFinanciero)` |
| `ComprobanteExternoFactoryService.editarComprobante`, `ComprobanteExternoService.editar` | Conservan o reescriben el del comprobante |
| `cuenta-entidad.util`: `armarComprobantesCuenta`, `armarComprobantesExternosCuenta` | Lo copian a la fila. El flag `abierto` de ese archivo se calcula con `estado` y `saldo`, **no** con `estadoFinanciero` |
| `CuentaEntidadComponent.armarColumnasComprobante` | Visualización: "· incobrable" y `text-danger` |
| `FinanzasComprobantesExternosComponent.columnas` | Etiqueta y orden de la columna de estado (comprobantes) |
| `exportacion-finanzas.util`: `armarLibroCuenta`, `armarLibroComprobantesExternos` | Exportación: etiqueta, " · incobrable" |

**Escritores en `informesLiq`:**
- `InformeLiqFactoryService.crear`;
- `InformeLiqService.emitirBorrador`, `editarDatos` (sólo si está emitido) y `revertirEmitido`;
- `MovimientoFinService.imputarDocumento` y `anular`.

No lo escriben a propósito vincular, `desvincularFactura` y `facturarSinComprobante`. `editarInformeOp` tampoco lo escribe.

## Dependencias con otros módulos

- **Finanzas.** Consume `valoresFinancieros` y `estadoFinanciero` del InformeLiq que este gesto reescribe (`observarInformesAbiertos`, cuentas, imputación). `MovimientoFinService` escribe esos campos con valores absolutos desde lecturas en transacción.
- **Reportes** (`resumenesOp`) y **Vendedores** (`comisionesVenta`): reciben incrementos de este gesto por el armador compartido.
- **Operaciones:** escritura parcial de la operación. `CAMPOS_DE_LA_EDICION_DE_INFORME_OP` lo comparten `InformeOpService.editar` y `OperacionService.recalcularPorVigencia`.
- **Facturación:** abre el mismo modal de detalle desde Emitidos. Lo que pasa después a `'facturado'` hereda el `estadoFinanciero` que haya dejado este gesto.
- **Modelo viejo:** no hay dependencias del modelo viejo en este camino.

## Inconsistencias y deuda detectada

Hechos, sin propuestas:

1. **Lecturas duplicadas del mismo documento.** `informesOp/{informeEditado}` se lee dos veces (L1 por el orquestador y L5 por el log). Con `sync === 'soloMonto'`, la contraparte también se lee dos veces (L3 y L6).
2. **El log lee aunque no se escriba log.** Con el rol `dev`, `agregarAlBatch` hace la lectura implícita antes de descubrir que no escribe la entrada.
3. **E11 escribe valores absolutos calculados desde L2, leído fuera de transacción.**
   - Incluye `valores.totalContraParte`, que en el mismo InformeLiq otros gestos corrigen con `increment` (E4 de una edición hecha desde el lado contrario, en `InformeOpService.editar` o en el recálculo por vigencia).
   - Un `increment` que caiga sobre el InformeLiq propio entre L2 y el commit queda pisado por el absoluto de E11.
4. **E2 reemplaza el InformeOp entero desde la copia del editor**, que viene de la fila cargada por `cargar()` y no de L1. La guarda sobre L1 valida el estado, pero lo que se escribe es la copia, con su `estado` e `idInfLiq`.
5. **`editarInformeOp` no relee la operación para decidir.** No compara `operacionVieja` contra el documento. La única lectura de la operación es la del log (L4), y su resultado sólo alimenta el diff.
6. **La contraparte sólo se relee con `sync === 'soloMonto'`.** Con `'completo'`, E3 reemplaza la contraparte entera desde la copia que el editor leyó al abrir.
7. **Mismos documentos, dos estilos de escritura.** Los documentos de `comisionesVenta` que este gesto incrementa con `'fusionar'` los escribe `LiquidacionVentaService` con valores absolutos de `montoLiquidado` y `saldo` dentro de su transacción. Hoy este gesto no es transaccional.
8. **Diferencias de texto con el caller hermano.** El `mensaje` de error de `editarInformeOp` no agrega el punto final, y el de `InformeOpService.editar` sí. El caller de `editarInformeOp` muestra el `mensaje` de éxito del servicio, y el del listado lo ignora.

### 6. Cobertura actual

- **Ningún spec llama a `InformeLiqService.editarInformeOp`.** Sólo lo mencionan:
  - un comentario en `informe-liq.service.spec.ts`, sobre el `it('vincular y desvincular dejan estadoFinanciero igual que antes del gesto (no lo escriben)')`;
  - el título de `describe('conContraparteReleida (el montoPrevio de editarInformeOp y de editar)')` en `informe-op.service.armar-edicion.spec.ts`, que ejercita `conContraparteReleida` y `armarEscriturasEdicion`, no `editarInformeOp`.
- **Specs que afirman sobre `estadoFinanciero` o `valoresFinancieros` de un `informesLiq`:**
  - `informe-liq.service.spec.ts`, `describe('InformeLiqService — vincular y desvincular factura (B5a, B6)')`:
    - los dos `TF-6`;
    - `vincular y desvincular dejan estadoFinanciero igual…` (siembra `'cobrado'` mutando `base` antes del gesto);
    - `con la declaración neutra…`;
    - los casos `'manual'` y `'sinComprobante'`.
  - `movimiento-fin.service.spec.ts`, `describe('anticipo imputado a un informe de liquidación (CF-9)')` → `it('anular el anticipo devuelve el importe a totalCobrado y al saldo del informe')`. Afirma sobre `valoresFinancieros`, no sobre `estadoFinanciero`.
  - `shared/utils/cuenta-entidad.util.spec.ts` (`partesDelTotalLiq`, "el Mayor fecha los impuestos…", `armarHistoriaComprobante`): funciones puras sobre el fixture, que usan `valoresFinancieros` como dato.

**Doble A, en `informe-liq.service.spec.ts`.** Está inline en `beforeEach`, sobre `base: Record<col, Record<id, doc>>`.

- **Qué expone.** `getById` y `leerEnTransaccion` (los dos devuelven `structuredClone(base[col][id])` o `null`) y `commitEnTransaccion`. **No expone `commitBatch` ni `generarId`**, así que `editarInformeOp` tal como está hoy no corre contra este doble. `LogRegistroService` está stubeado: `agregarAlBatch` sólo empuja el detalle a `logs` y no lee ni escribe.
- **Cómo aplica las escrituras.** `'eliminar'` borra y `'crear'` reemplaza con un clon. **Cualquier otro modo** (`'reemplazar'`, `'fusionar'`, `'actualizar'`) hace un spread superficial de primer nivel, así que `'reemplazar'` se comporta como un merge.
- **Notación de punto: no la interpreta.** `'valoresFinancieros.total'` quedaría como una clave literal de primer nivel, y el objeto anidado `valoresFinancieros` no cambiaría.
- **`increment`: no lo soporta.** El sentinel pasa por `structuredClone`. Probablemente lance `DataCloneError` porque es una instancia de clase; no se ejecutó para confirmarlo.
- **Concurrencia.** `armar({})` corre con una tx vacía y las lecturas salen en vivo de `base`. No hay reintentos ni gancho entre la lectura y el commit. Un cambio "concurrente" sólo se simula mutando `base` **antes** de la llamada; ningún test lo muta a mitad del callback.

**Doble B, en `movimiento-fin.service.spec.ts`** (`describe('MovimientoFinService — contraparte externa (B5b)')`).

- **Qué expone.** `generarId`, `leerEnTransaccion` y `commitEnTransaccion`. No expone `commitBatch` ni `getById`.
- **Cómo aplica las escrituras.** `'crear'` reemplaza; **todo otro modo, `'eliminar'` incluido, hace un spread superficial**. `'eliminar'` no borra: hace un spread de `null`, que no cambia nada.
- **Notación de punto: no la interpreta.** Funciona hoy porque `MovimientoFinService` escribe objetos enteros en `informesLiq` (`{ valoresFinancieros: vf, estadoFinanciero: … }`).
- **`increment`: no lo soporta.** Mismo caso que el doble A.
- **Concurrencia:** igual que el doble A. Si `armar` lanza, no aplica nada.

**Referencia: el único doble que interpreta notación de punto** está en `operacion.service.recalculo-vigencia.spec.ts`, en la función `aplicar`.
- `'actualizar'` recorre las claves con punto.
- Detecta los `increment` con `isEqual` y **los saltea**, sin sumarlos. Las afirmaciones sobre incrementos se hacen sobre las escrituras grabadas, con `isEqual(increment(n))`.
- Ignora `'fusionar'`.
- `'crear'`, `'reemplazar'` y `'eliminar'` reemplazan el documento con un clon de `data`, así que `'eliminar'` guarda `null`.
- `getById` es un `jasmine.createSpy` que no debe llamarse.

`informe-op.service.armar-edicion.spec.ts` graba las escrituras sin aplicarlas, simula la concurrencia sembrando `docs` antes de la llamada (`sembrar({ op: { km: 55 } })`) y espía `getById`.

No hay un doble compartido de `DbFirestoreService`. No existe carpeta `testing/` ni `mocks/`, y los fixtures (`cierre-op.fixtures.ts`, `cuentas-finanzas.fixtures.ts`) son sólo datos.

## Preguntas abiertas

1. **E4 y E11 sobre el mismo documento.** ¿Hay en datos algún InformeOp cuya contraparte esté en el **mismo** InformeLiq que él? Por el `tipo` único del InformeLiq no debería ocurrir, pero no se verificó en datos (fuera de alcance).
2. **`bloqueadoPorContraparte` dentro de una liquidación.** ¿Puede un InformeOp en `'proforma'` o `'liquidado'` tener la bandera en `true`? No se relevó quién la escribe y la apaga. Define si R4c tiene algún sentido en este camino.
3. **R2 campo por campo.** ¿Algún campo de `CAMPOS_DE_LA_EDICION` cambia con los gestos de Liquidación (liquidar, proforma, emitir) sobre la operación? Si alguno lo hace, R2 rechazaría ediciones legítimas dentro de una liquidación. No se recorrieron las escrituras de `InformeLiqService` sobre `operaciones` contra la lista.
4. **Consumidores de la lista de abiertos con saldo 0.** ¿Los consumidores de `observarInformesAbiertos` (`ImputarSaldoComponent`, `RegistrarMovimientoComponent`, `observarCuentas`) filtran por `saldo > 0` además de por la lista? Define si un `'emitido'` con saldo 0 aparece en la imputación. No se leyeron esos componentes.
5. **`increment` en el doble A.** ¿Un `increment` dentro de una escritura del doble A lanza `DataCloneError` o se copia? Es una inferencia de cómo se comporta `structuredClone` con una instancia de clase; no se ejecutó.
6. **El texto de `mensajeOperacionCambio`** (`cierre-op.util`), que usaría R2, no se transcribió.
