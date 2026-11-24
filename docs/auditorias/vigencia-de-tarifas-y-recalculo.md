# Auditoría — vigencia de tarifas y recálculo de operaciones existentes

> **Superada (2026-11-24, frente vigencia de tarifas y recálculo, `2545d10`–`807fac8`):** ya no valen que las pantallas, la ficha, el tablero y el modal de vehículo resuelvan "lo actual" con la versión activa (ahora hay tres conceptos: cabeza, vigente hoy y vigente a una fecha, con `fecha` obligatoria en los getters), que no haya guarda de fecha al versionar (ahora es estricta: un día después de la cabeza, en la transacción y en los forms), que la baja de una programada la deje con intervalo vacío (ahora se rechaza), que no exista herramienta para corregir operaciones ya dadas de alta (existen `OperacionService.recalcularPorVigencia`, `RecalculoVigenciaService` y su panel), y los comentarios de las contradicciones 6 y 7 y el encabezado de `ref-tarifa-aplicada.ts` (corregidos); la contradicción 1 (la referencia se congela en el alta, no al cerrar) salió de CLAUDE.md y de la skill `migracion-vantruck`, y la 3 quedó como aclaración. Estado actual: CLAUDE.md ("Sistema de tarifas", "Coordinador recalcularPorVigencia y la herramienta", "Deuda abierta"), skills `modulo-tarifas` y `modulo-operaciones`, y `docs/disenos/vigencia-de-tarifas-y-recalculo.md`.

Fecha: 2026-11-18 · Rama: refactor

## Alcance

Relevamiento previo al frente "el usuario determina desde cuándo rige una versión nueva de una
tarifa (fecha futura o retroactiva) y el sistema se hace cargo de las operaciones existentes".
Se relevó:

- **A.** Modelo de vigencia y linaje de `Tarifa` / `TarifaEspecial`: campos, escritores de
  `vigenciaDesde`, el cálculo de `vigentesEnFecha` ante una versión retroactiva y sus
  consumidores.
- **B.** Qué entradas del motor (`ValoresTarifaService.calcularAlta` / `calcularCierre`) salen de
  la referencia congelada, cuáles se resuelven vivas por id y cuáles por fecha, y hasta dónde
  llega hoy un cambio.
- **C.** Superficie de escritura de un recálculo: `editarOperacion` (abierta),
  `InformeOpService.armarEscriturasEdicion` / `editar` (cerrada), guardas por estado al grano del
  lado, comisiones y los dos recálculos de `/migracion`.
- **D.** El patrón de previsualizar y confirmar que ya existe, y lo que hacía la herramienta de
  `main` (`98edb35`) que no está en la skill `migracion-vantruck`.

Se contrastaron CLAUDE.md, las skills `modulo-tarifas`, `modulo-operaciones`, `modulo-reportes`,
`modulo-vendedores`, `migracion-vantruck` y `docs/auditorias/cierre-de-operacion.md` (B1, B2)
contra el código.

**Verificación ejecutada:** el escenario de A3 se corrió sobre una copia de
`shared/utils/vigencia-tarifa.util.ts` en el directorio temporal de la sesión, con Node 22
(`--experimental-strip-types`). No quedó ningún test en el árbol (ver A3).

**Fuera de alcance** (por instrucción): diseño y recomendaciones; operaciones en proforma,
liquidadas y facturadas salvo para C3; cómo se elige la tarifa al dar de alta (sólo se describe
lo necesario para B); eventuales salvo el acompañante; la migración a Vantruck; producción.
**No se leyó Firestore de ningún proyecto:** A5 queda descrito como consulta, sin números.
No se verificaron reglas contra el emulador.

## Contradicciones con la documentación vigente

1. **`RefTarifaAplicada` no "queda congelada al cerrar": se elige antes del alta, se persiste en
   el alta y no se vuelve a elegir nunca.** Lo afirman CLAUDE.md ("Deuda abierta — Herramienta
   de recálculo de tarifas": "`RefTarifaAplicada` queda congelada al cerrar") y la skill
   `migracion-vantruck` ("Deuda abierta — herramienta de recálculo de tarifas"). Lo que sostiene
   el código es lo de CLAUDE.md "Sistema de tarifas" ("elegida antes del alta y congelada"):
   - la elección vive en memoria en `OperacionesEditorComponent` (`recalcularTarifasNuevoSistema`,
     `seleccionarTarifa`, `actualizarSeccionCategoria`, vía `ResolucionTarifaOpService.aplicarRef`)
     y en `GeneradorOperacionesService.elegirRef`;
   - `OperacionService.altaDesdeAsignacion` la persiste a través de
     `ValoresTarifaService.calcularAlta`, que aborta el alta si falta una referencia;
   - `calcularCierre` reusa las referencias (`calcularLado` busca la versión por
     `ref.idTarifa`) y ningún camino las re-elige: ni el cierre, ni `editarOperacion`, ni la
     edición de InformeOp, ni `restaurarOperacion`.
   - **Matiz:** el único escritor posterior al alta es
     `ModalDetalleOpComponent.onSeccionCategoriaChangeCliente`, sólo para Personalizada y sólo
     con ciclo `'abierta'`. Cambia sección/categoría **dentro del mismo `idTarifa`**
     (`armarRefManual` sobre `candidatoDesdeTarifaAplicada`), no la versión.

   **Consecuencia que la deuda no dice:** como la referencia apunta a una versión por id desde el
   alta, una versión retroactiva tampoco corrige las operaciones **abiertas**. La deuda presenta
   el problema como exclusivo de las cerradas.

2. **"El modelo nuevo resuelve la tarifa por la fecha de la operación"** (skill
   `migracion-vantruck`, misma sección) vale sólo para la **elección** (`listarCandidatosLado`
   con `op.fecha`). El **cálculo** no usa la fecha salvo en un punto: el acompañante de una
   eventual (`ValoresTarifaService.valoresEventual` → `getTarifaGeneralVigente(op.fecha)`).

3. **La `TarifaEspecial` no "parchea" a la General en el cálculo.** CLAUDE.md ("Sistema de
   tarifas": "parche de la General para una entidad") y la skill `modulo-tarifas` la describen
   como parche. En el motor, la rama Especial de `ValoresTarifaService.calcularLado` lee sólo el
   documento de la Especial: base = `categoria.valor`, km adicional con `especial.kmDistancia` y
   `categoria.adicionalKm`, acompañante = `especial.adicionalAcompaniante`. No hay campo con el
   id de una General en `TarifaEspecial` (`interfaces/tarifa-especial.ts`). La General interviene
   sólo al **armar** la Especial en `TarifaEspecialFormComponent` (lista de categorías, `tieneKm`
   y valores por defecto de `kmDistancia`, tomados de `getTarifaGeneralVigente()` sin fecha).
   Ver B3.

4. **Una edición de documentación sobre una operación cerrada puede reescribir `valoresNuevos`.**
   `docs/auditorias/cierre-de-operacion.md` (B1) dice que con la operación cerrada el modal edita
   "sólo la documentación". Es cierto de los controles del form, no de lo que se escribe:
   - `ModalDetalleOpComponent.ngOnInit` llama a `recalcular()` sin mirar el ciclo;
   - `recalcular` llama a `ValoresTarifaService.calcularCierre(this.op)`, que pisa
     `this.op.valoresNuevos` en la copia;
   - `guardarEdicion` → `OperacionService.editarOperacion`, que escribe la copia entera
     (`modo: 'reemplazar'`) con ese `valoresNuevos`.

   Si el recálculo difiere de lo guardado (contratación del chofer cambiada, cambio del motor,
   acompañante de una eventual), o da `null` porque la versión no está en memoria, la operación
   cerrada queda con un `valoresNuevos` que **no coincide con sus InformeOp, `resumenesOp` ni
   `comisionesVenta`**, que `editarOperacion` no toca. Verificado leyendo
   `ModalDetalleOpComponent.ngOnInit`, `recalcular` y `guardarEdicion`. La compuerta de UI que
   permite abrir el modal en `editar` sobre una cerrada es `TableroOpComponent.puedeEditar`
   (etiqueta `'Abierta'` o `'Cerrada'`).

5. **Premisa P5 de la instrucción: confirmada a medias.** `armarEscriturasEdicion` sí propaga a
   `resumenesOp` y `comisionesVenta`, pero no es "el gesto": es un armador sin lecturas ni
   validaciones, y el cálculo del gesto vive en `InformeOpEditorComponent.confirmar`. Ver C2.

6. **"Las versiones son append-only"** (skill `migracion-vantruck`, "Restricción — operaciones
   abiertas al corte", y CLAUDE.md) vale para los **valores** de una versión. El documento
   anterior sí se modifica: `activo` y `fechaActualizacion` (P3). Ver también la contradicción
   menor en el JSDoc de `TarifaFactoryService.nuevaVersion` ("fecha de vigencia hoy"), que no
   contempla el override de `vigenciaDesde`.

7. **Comentario de código parcialmente falso:** `ValoresTarifaService.valoresEventual` dice que
   "alta, cierre y restaurar dan lo mismo aunque la General cambie después". Sólo vale para
   operaciones con fecha anterior a la `vigenciaDesde` de la General nueva (B2).

## Premisas de la instrucción

**P1 — Confirmada.** `TarifaBase` (`interfaces/tarifa.ts`) tiene `versionAnteriorId: string |
null` como único vínculo de linaje. No hay identificador de linaje, de raíz ni `vigenciaHasta`. La
identidad del linaje es implícita: los factories (`TarifaFactoryService.nuevaVersion`,
`TarifaEspecialFactoryService.nuevaVersion`) copian de la anterior `nivel`, `idEntidadDueño` y
`modoTarifacion` (Tarifa) o `entidadTipo`, `idEntidadDueño` y `alcance` (Especial).

**P2 — Confirmada.** `vigencia-tarifa.util.ts`, función privada `finConSucesoras`: con sucesora,
el fin es la `vigenciaDesde` de la sucesora y `fechaActualizacion` no se mira. Sin sucesora y
`activo === false`, el fin es `fechaActualizacion` (o la propia `vigenciaDesde`, intervalo vacío).
Sin sucesora y activa, no tiene fin. El comentario de cabecera del util explica por qué: el
factory escribe `fechaActualizacion` = hoy en toda versión nueva.

**P3 — Confirmada.** `TarifarioService.versionarEnTransaccion` (usado por `nuevaVersionTarifa` y
`nuevaVersionTarifaEspecial`) escribe en la anterior `{ activo: false, fechaActualizacion:
dataNueva.vigenciaDesde }` (`modo: 'actualizar'`), en la misma transacción que crea la nueva y
el log EDITAR. Append-only aplica a los valores, no a la inmutabilidad del documento.
`darDeBajaEnTransaccion` también escribe en el documento (`activo: false`, `fechaActualizacion`
= hoy, `actualizadoPor`).

**P4 — Confirmada.** `versionarEnTransaccion` relee la anterior dentro de la transacción y lanza
si no existe o si `activo === false` ("Esta tarifa ya fue actualizada por otra persona…"). No hay
otra guarda: **no compara la `vigenciaDesde` nueva contra la de la anterior**, ni nivel, ni
entidad. Además todos los callers versionan contra la cabeza activa (ver A2), así que no hay forma
de encadenar sobre una versión intermedia.

**P5 — Confirmada a medias.** Ver contradicción 5 y C2.

## A — Modelo de vigencia y linaje

### A1. Campos

`interfaces/tarifa.ts`, `TarifaBase`:

```ts
idTarifa: string;                 // id del documento, poblado al leer
nivel: NivelTarifa;               // 'general' | 'especial' | 'personalizada' | 'eventual'
idEntidadDueño: string | null;    // null en general; idCliente en personalizada
nombre: string;
modoTarifacion: ModoTarifacion;   // 'categoria' | 'km'
kmDistancia: KmDistancia | null;
activo: boolean;
vigenciaDesde: string;            // 'YYYY-MM-DD'
versionAnteriorId: string | null; // documentos viejos no lo tienen (?? null)
fechaActualizacion?: string;
actualizadoPor?: string;
metadataAumento?: MetadataAumento;
```

`Tarifa extends TarifaBase` (`nivel: 'general' | 'personalizada'`, `secciones`,
`acompanianteACobrar/APagar/APagarProveedor?`, `usaValoresProveedor`).
`TarifaEspecial extends TarifaBase` (`interfaces/tarifa-especial.ts`: `nivel: 'especial'`,
`entidadTipo`, `idEntidadDueño: string`, `alcance`, `secciones: Seccion<CategoriaEspecial>[]`,
`adicionalAcompaniante`).

Participan de la vigencia: `vigenciaDesde`, `activo`, `versionAnteriorId`, `fechaActualizacion`
(sólo sin sucesora). El util los declara como `VersionConVigencia`. No existe `fechaCreacion`.

### A2. Escritores de `vigenciaDesde`

| Escritor | Qué escribe | Guarda de la fecha manual | Topes | Contra la versión reemplazada |
|---|---|---|---|---|
| `TarifaFactoryService.crearTarifa` / `nuevaVersion` | `vigenciaDesde: data.vigenciaDesde ?? hoy` (`toISODateString(new Date())`) | Ninguna propia; recibe lo que manda el form | Ninguno | `nuevaVersion` no compara |
| `TarifaEspecialFactoryService.crearTarifaEspecial` / `nuevaVersion` | Ídem | Ídem | Ninguno | No compara |
| `TarifaFormComponent`, `TarifaAumentoComponent`, `TarifaEspecialFormComponent`, `TarifaEspecialAumentoComponent` (`raiz/tarifas/`) | Control `vigenciaDesde: [null]`; en `onSubmit` sólo lo emite si tiene valor | `esDev = usuarioSesion.esRol('dev')`; el input se muestra `@if (esDev)`, con la etiqueta "Vigencia desde (solo dev — migración de datos)" y la ayuda "Vacío = hoy" | Sin validadores, sin `min`/`max`: cualquier fecha pasada o futura | No compara |
| `TarifaGuardadoService.guardarTarifa` / `guardarTarifaEspecial` | Elige `nuevaVersion` + `nuevaVersionTarifa*` si hay anterior, o `crear*` | — | — | No compara |
| `TarifarioService.versionarEnTransaccion` | Escribe la nueva tal cual y, en la anterior, `fechaActualizacion` = `vigenciaDesde` de la nueva | — | — | No compara (P4) |
| `TarifarioService.darDeBajaEnTransaccion` | No toca `vigenciaDesde`; `fechaActualizacion` = hoy, sin override | — | — | — |
| `/migracion` (`TarifaMigrationService`, generadores de `servicios/desarrollo/`) | **Ninguno escribe tarifas.** `auditarTarifasViejas`, `auditarCategoriasVehiculo` y `volcarHistorialGeneral` sólo leen; `confirmarMigracionEventual` escribe `registrosOpEventuales` | — | — | — |
| `firestore.rules` | No valida `vigenciaDesde` ni distingue `dev` de `admin` en `tarifas` | — | — | — |

**Lo que ya existe del gesto (rol `dev`):** en los cuatro forms, un `dev` puede cargar una versión
nueva con cualquier `vigenciaDesde`. Límites:
- siempre se versiona contra la **cabeza activa**: `TarifasGeneralComponent.onGuardado` /
  `onAumentoGuardado` pasan `getTarifaGeneralVigente()` sin fecha; `TarifasPersonalizadaComponent`
  y `TarifasEspecialComponent` pasan `tarifaSeleccionada`, elegida de una lista de activas;
- nada impide que la fecha sea anterior a la `vigenciaDesde` de la versión que reemplaza. El
  resultado es el escenario de A3;
- no hay override en la baja;
- no toca operaciones: no hay ningún efecto sobre `valoresNuevos` ni sobre referencias.

La guarda es `esRol`, una affordance de UI declarada en el código "sin contraparte en permisos";
el propio form exige además `puedeEditar` (permisos `tarifas` agregar + editar).

### A3. `vigentesEnFecha` ante una versión retroactiva

Código: `vigencia-tarifa.util.ts`. Exporta `VersionConVigencia` y `vigentesEnFecha`;
`mapaSucesoras`, `finConSucesoras` y `dia` son privadas.

- `mapaSucesoras`: arma `idTarifa → versión que la reemplaza` por `versionAnteriorId`. Ante una
  bifurcación, corta la sucesora de `vigenciaDesde` más temprana.
- `vigentesEnFecha(versiones, fecha)`: filtra `vigenciaDesde <= f` y (`fin === null` o
  `f < fin`), y ordena por `vigenciaDesde` **descendente**.

**Escenario** (estado que deja `versionarEnTransaccion` al insertar V3 sobre V2 con fecha
anterior):

| Versión | `vigenciaDesde` | `activo` | `fechaActualizacion` | `versionAnteriorId` | Intervalo resultante |
|---|---|---|---|---|---|
| V1 | 2026-01-01 | false | 2026-06-01 | null | [01-01, 06-01) — fin = vd de V2 |
| V2 | 2026-06-01 | false | 2026-03-01 | V1 | [06-01, 03-01) — **vacío** |
| V3 | 2026-03-01 | true | — | V2 | [03-01, ∞) |

**Resultado ejecutado** (copia del util en Node, no en el árbol):

| Fecha | `vigentesEnFecha` |
|---|---|
| 2025-12-31 | `[]` |
| 2026-01-01 … 2026-02-28 | `[V1]` |
| 2026-03-01 … 2026-05-31 | `[V3, V1]` |
| 2026-06-01 en adelante | `[V3]` |

- **(a) Confirmado:** V2 queda con intervalo vacío y no rige en ninguna fecha. Ninguna
  operación nueva puede elegirla, aunque las que ya la referencian siguen calculando con ella
  (B2).
- **(b) Confirmado:** V1 y V3, del mismo linaje, rigen a la vez entre la fecha retroactiva y el
  inicio de la reemplazada.
- **Caso adicional, ejecutado:** si la retroactiva es anterior incluso a la raíz (V3 con
  2025-10-01), en 2025-11-01 rige sólo V3, pero en 2026-02-01 la lista es `[V1, V3]`: **la
  primera es la versión vieja**, porque el orden es por `vigenciaDesde` y la de V1 es posterior.
  Quien tome `[0]` se queda con V1 en esa ventana.
- **Control:** la misma inserción con fecha posterior (V3 en 2026-09-01) da intervalos contiguos
  sin solapamiento (`[V1]` hasta 05-31, `[V2]` de 06-01 a 08-31, `[V3]` desde 09-01).
- **Empates** de `vigenciaDesde`: el comparador devuelve 0 y queda el orden del listener.
- **No hay spec del util.** No existe `vigencia-tarifa.util.spec.ts`; ningún test cubre la
  vigencia. Origen del util: commit `23adc4e`.

### A4. Consumidores de la vigencia

| Consumidor | Sin fecha | Con fecha | Ante solapamiento |
|---|---|---|---|
| `TarifarioService.getTarifaGeneralVigente(fecha?)` | `find(t => t.activo)` | `vigentesEnFecha(...)[0]` | **Toma el primero**, sin aviso: V3 en el escenario base; V1 en el caso anterior a la raíz |
| `TarifarioService.getTarifasPersonalizadasVigentes(id, fecha?)` | `filter(t => t.activo)` | **lista entera** | Devuelve V1 y V3 |
| `TarifarioService.getTarifasEspecialesVigentes(id, fecha?)` | `filter(t => t.activo)` | **lista entera** | Devuelve V1 y V3 |
| `ValoresTarifaService.listarCandidatosLado` | — | Personalizada y Especial: todas las candidatas; General: una (`getTarifaGeneralVigente(fecha)`) | Personalizada/Especial: dos candidatos; `nivelResuelto` sólo con un candidato |
| `ValoresTarifaService.valoresEventual` | — | `getTarifaGeneralVigente(op.fecha)` | Acompañante de `[0]` |
| `CierreLoteService.validar` | — | `getTarifaGeneralVigente(op.fecha) !== undefined` (sólo para el aviso `acompEventualSinGeneral`) | — |

No hay otros callers de `vigentesEnFecha`.

**Qué ve el usuario:**
- `OperacionesEditorComponent` (`recalcularTarifasNuevoSistema` → `candidatosOp`): con
  solapamiento en Personalizada o Especial, el `<select>` muestra dos opciones con el mismo
  `nombreTarifa` y nivel, sin fecha que las distinga (`CandidatoTarifa` no tiene
  `vigenciaDesde`), y `autoSeleccionarSiCorresponde` no actúa (`candidatos.length !== 1`). En
  General no ve nada raro.
- `GeneradorOperacionesService.elegirRef`: elige al azar entre los candidatos.
- Pantallas que usan las variantes **sin fecha** (las activas): `TarifasGeneralComponent`,
  `TarifasPersonalizadaComponent`, `TarifasEspecialComponent`, la pestaña de tarifas de
  `FichaEntidadComponent` (`ficha-tarifas.util.ts` muestra `vigenteDesde`),
  `CargaAsignacionComponent`, `TableroAsignacionesComponent`, `ModalVehiculoComponent`. Con una
  `vigenciaDesde` futura muestran como actual una versión que todavía no rige.
- Historiales: `TarifasGeneralComponent.verHistorial` ordena todas las generales por
  `vigenciaDesde`; `TarifasPersonalizadaComponent` y `TarifasEspecialComponent` recorren
  `versionAnteriorId` desde la activa y muestran V2 aunque nunca rija.

### A5. Raíces y bifurcaciones en demo

**No se contó** (requiere leer Firestore). Cómo se contaría, en `tarifas` y `tarifasEspeciales`:
- leer todos los documentos (`where('versionAnteriorId', '==', null)` no trae los que no tienen
  el campo);
- **raíces aparentes:** sin `versionAnteriorId`, o con un `versionAnteriorId` que no está en el
  conjunto; agrupar por `(nivel, idEntidadDueño[, entidadTipo, alcance])`;
- **bifurcaciones:** agrupar por `versionAnteriorId` y quedarse con los grupos de más de uno;
- marcas de un retrodatado ya ocurrido: pares padre/hijo con `hijo.vigenciaDesde <
  padre.vigenciaDesde`, o documentos `activo: false` con `fechaActualizacion < vigenciaDesde`;
- más de una General con `activo: true`.

Guardas contra bifurcaciones: preventiva, sólo `versionarEnTransaccion`. `crearTarifa` y
`crearTarifaEspecial` no son transaccionales; para la General hay sólo un chequeo en memoria
(`if (tarifa.nivel === 'general' && this.getTarifaGeneralVigente()) throw`). Tolerancia de
lectura con **criterios distintos**: `mapaSucesoras` sigue la hija de `vigenciaDesde` más
temprana; `TarifasHistorialComponent.agruparLinajes` sigue la de `vigenciaDesde` más reciente, y
la otra rama no aparece en el historial.

## B — Qué resuelve por fecha y qué por referencia congelada

### Qué contiene la referencia

`RefTarifaAplicada` (`interfaces/ref-tarifa-aplicada.ts`): `idTarifa`, `nivel`, `nombreTarifa`,
`seccion`, `nombreSeccion`, `categoria`, `nombreCategoria`. **No tiene valores:** es un puntero a
un documento de versión más etiquetas. Todo valor sale de buscar ese documento por id, vivo, en
`TarifarioService` (que mantiene en memoria todas las versiones, activas e inactivas).

### B1. Entradas del motor

Cadena: `calcularAlta` / `calcularCierre` → `armarValoresNuevos` → `calcularLado` /
`calcularKmAdicional`; con `datosTarifaEventual !== null`, `valoresEventual`.

Clases: **congelada** (referencia en la op), **viva por id** (servicio), **por fecha**
(`op.fecha`), **campo de la op** (se lee tal cual).

| Entrada | Dónde se lee | Clase | Nota |
|---|---|---|---|
| `tarifaAplicadaCliente/Chofer` (id, nivel, sección, categoría) | `armarValoresNuevos`, `calcularLado` | Congelada | Elige documento y celda |
| Documento de la versión (`Tarifa` / `TarifaEspecial`) | `calcularLado`: `getTarifaEspecialPorId` o `getTarifaPorId(ref.idTarifa)` | Viva por id (id congelado) | Sin documento en memoria → `null` → `valoresNuevos = null` |
| Valores de la categoría, `kmDistancia`, acompañante de la tarifa, `modoTarifacion` | `calcularLado` | Viva por id, vía el documento | Los valores de una versión no se modifican en la app |
| Acompañante de la eventual | `valoresEventual`: `getTarifaGeneralVigente(op.fecha)` | **Por fecha** | Sin General → 0. Única entrada por fecha del cálculo |
| `contratacion` del chofer (`esProveedor`) | `calcularAlta`, `calcularCierre`, `valoresEventual`: `choferServ.getChoferPorId(op.chofer.id)` | **Viva por id** | Sin chofer en memoria, cae a `op.proveedor !== null`. Elige columnas `aPagarProveedor ?? aPagar` del lado chofer y el acompañante de la eventual |
| `usaValoresProveedor` | **No lo lee el motor** | — | Lo usa `TarifaFactoryService.crearTarifa` para quitar los campos de proveedor al guardar; el motor sólo ve si existen |
| `tarifaBaseManualCliente/Chofer` | `armarValoresNuevos` | Campo de la op | Reemplaza sólo la base; km adicional y acompañante siguen de la tarifa. `valoresEventual` lo ignora |
| `multiplicadorCliente/Chofer` | `armarValoresNuevos`, `valoresEventual` | Campo de la op | `?? 0`; 0 anula el lado |
| `adExtra` (`valorCliente`, `valorChofer`) | `armarValoresNuevos`, `valoresEventual` | Campo de la op | |
| `km` | `calcularLado`, `calcularKmAdicional` | Campo de la op | Eventual: sin km adicional |
| `acompaniante`, `acompanianteCant` | `calcularLado`, `valoresEventual` | Campo de la op | `acompanianteCant ?? 1` |
| `datosTarifaEventual` | `calcularAlta`, `calcularCierre`, `valoresEventual` | Campo de la op | Marca y base de la eventual |
| `op.fecha` | Sólo `valoresEventual` | Clave de la búsqueda por fecha | El cálculo no eventual no usa la fecha |
| `op.vehiculo.categoria` | **No lo lee el motor** | — | Sólo en la elección (`listarCandidatosLado`, `resolverSeccionCategoria`) |
| La General que "parchea" una Especial | **No se lee** | — | Ver B3 |

Lecturas por fecha o vivas que **no** son del cálculo (sólo elección o avisos):
`listarCandidatosLado(…, op.fecha)` desde `ResolucionTarifaOpService.candidatosOp`;
`ClienteService.getClientePorId` (`tarifasHabilitadas`) y
`ProveedorService.resolverTarifasHabilitadasChofer`; `CierreLoteService.validar` para el aviso de
acompañante eventual.

### B2. Qué alcanza hoy un cambio, y por qué camino

Caminos que vuelven a correr el motor:

| Camino | Dónde | Efecto |
|---|---|---|
| Abrir el modal | `ModalDetalleOpComponent.ngOnInit` → `recalcular()` → `calcularCierre(this.op)`, **en todo modo y ciclo** | Lo vivo se ve en pantalla; en `vista` no se escribe. `marcaPerdidaAlAbrir` avisa si lo guardado no coincide |
| Guardar en el modal | `guardarEdicion` → `editarOperacion` (copia entera) | Se adopta el recálculo sin comparar contra lo guardado (la concurrencia compara `base` contra el documento, no contra la copia). **También sobre una cerrada** (contradicción 4) |
| Cerrar desde el modal | `cerrarOperacion` → `rechazoCierre` → `calcularCierre(structuredClone(op))` → `rechazoRecalculo` | La copia ya trae el recálculo, así que la comparación pasa y se cierra con lo vivo |
| Cierre en lote | `CierreLoteService.validar` / `procesar` → `rechazoCierre` sobre el documento del listener | Si lo vivo difiere de lo guardado: `'valoresDesfasados'` hasta que alguien la abra y la guarde |
| Edición de InformeOp | `InformeOpEditorComponent.valoresEnVivo` / `confirmar` → `calcularCierre` | Se persiste con `armarEscriturasEdicion` |
| Restaurar | `OperacionService.restaurarOperacion` → `calcularCierre` | Errores sólo al texto del log |
| Generador | `GeneradorOperacionesService.cerrar` | — |

Por entrada:

- **Versión nueva de General, Especial o Personalizada (con cualquier fecha):** no alcanza a
  ninguna operación existente, abierta o cerrada. La referencia apunta a la versión vieja por id,
  y la vieja sigue en memoria y con sus valores. Sólo la toman operaciones **elegidas después**
  cuya `op.fecha` caiga en su vigencia. Una abierta con fecha dentro de la vigencia de la nueva
  conserva su referencia: nada la re-elige.
- **Baja de una tarifa:** no alcanza a ninguna operación existente.
- **Edición en el lugar de los valores de un documento de tarifa:** la app no tiene camino que lo
  haga; `firestore.rules` permite `update` en `tarifas` a `dev`/`admin`, así que es posible desde
  consola o script. Si ocurriera, alcanzaría a toda operación que referencie ese id por todos los
  caminos de la tabla.
- **Versión ausente de memoria:** `valoresNuevos = null` sin error en `calcularCierre`; el cierre
  rechaza con `'sinValores'`; guardar desde el modal escribiría `null`.
- **`contratacion` del chofer:** alcanza a toda operación de ese chofer que se recalcule, abierta
  o cerrada, por todos los caminos. `op.proveedor` y la referencia no se actualizan.
- **General vigente a `op.fecha` (acompañante eventual):** una General nueva con `vigenciaDesde`
  = hoy alcanza a las eventuales con acompañante y `op.fecha >= hoy`; con una `vigenciaDesde`
  retroactiva (sólo `dev`), a las de fecha posterior a esa. Las del pasado no cambian salvo
  retrodatado.
- **Cambios del código del motor:** alcanzan a todo lo que se recalcule después del deploy.

### B3. Valor de una operación con `TarifaEspecial`

- Rama Especial de `calcularLado`: base = `categoria.valor` de la Especial; km adicional =
  `calcularKmAdicional(op.km, especial.kmDistancia, categoria.adicionalKm)`; acompañante =
  `especial.adicionalAcompaniante × cant`. Después, lo de la operación (multiplicador, `adExtra`,
  `tarifaBaseManual*`).
- **Nada sale de la General**, ni la vigente a `op.fecha` ni la activa. La Especial no guarda el id
  de ninguna General.
- La General entra sólo al armar la Especial (`TarifaEspecialFormComponent`, con
  `getTarifaGeneralVigente()` **sin fecha**): lista de categorías candidatas
  (`calcularGruposCandidatos`), `tieneKm` y valores por defecto de `kmDistancia` que se **copian**
  a la Especial.
- Una Especial cubre un lado (`entidadTipo`). Las categorías que no incluye no caen a la General:
  la Especial de una sección que no tiene la categoría no se ofrece como candidata; con varias
  secciones, la selección es manual; la General es candidata sólo si está habilitada. Las
  Especiales en modo km se excluyen.
- **Cuando entra una General nueva:** ninguna operación con Especial cambia. La Especial existente
  no hereda cambios de categorías, `kmDistancia` ni acompañante hasta que alguien cree una versión
  nueva de la Especial. Esa versión toma de la General activa sólo lo que la Especial no tenía
  (`fuente?.kmDistancia ?? this.general?.kmDistancia`); si la General nueva tiene
  `kmDistancia: null`, el form guarda `kmDistancia: null` en la versión nueva de la Especial.

## C — Superficie de escritura de un recálculo

### C1. Operación abierta: `OperacionService.editarOperacion(op, base, msj?)`

Caller único: `ModalDetalleOpComponent.guardarEdicion`, con `opOriginal` como base.

- **Antes de la transacción:** `guardaDisponibilidadEdicion` (sólo si cambió chofer, vehículo o
  proveedor).
- **Transaccional** (`commitEnTransaccion`). Dentro: relee la operación (`leerOperacionEnTransaccion`;
  no existe → rechazo); exige `actual.estado.ciclo === op.estado.ciclo` (**no exige
  `'abierta'`**); compara `base` contra el documento en `CAMPOS_DE_LA_EDICION`
  (`camposQueDifieren`); relee el tablero de la fecha (si falta, rechazo).
- **Escribe:**
  - la operación entera (`modo: 'reemplazar'`) desde la copia, con `estado`,
    `informeOpCliente/Chofer` y `resumenProcesado` tomados del releído (`tomarDelDocumento`).
    Desde la copia van todos los `CAMPOS_DE_LA_EDICION`, incluidos `tarifaAplicadaCliente/Chofer`,
    `valoresNuevos`, multiplicadores, `adExtra`, `tarifaBaseManualCliente/Chofer` y
    `lockLiquidacion`;
  - EDITAR de la operación;
  - el tablero (`AsignacionService.actualizarItemEnLista`, observaciones y hoja de ruta) y su
    EDITAR.
  - **No toca** `informesOp`, `resumenesOp`, `comisionesVenta` ni `registrosOpEventuales`.
- **`listaParaCerrar`:** `marcaResultante(base, actual, editada)`. Si el usuario cambió la marca,
  vale la del gesto. Si no, se hereda del documento y se conserva si `valoresNuevos` no cambió o
  si sólo cambió `documentacion`; en otro caso, `null`.
- **`tarifaBaseManual*`:** se copian de la copia; el modal no tiene control para ellos. El único
  que les pone un valor nuevo es `InformeOpEditorComponent.armarOperacionEditada`.
- **Re-elección de `tarifaAplicada*`:** el servicio nunca; escribe lo que recibe. La única
  modificación posible es la de `onSeccionCategoriaChangeCliente` (Personalizada, misma versión,
  ciclo `'abierta'`, control visible con `puedeEditarDetalleCompleto`).

### C2. Operación cerrada: `InformeOpService.armarEscriturasEdicion` y `editar`

**Entrada:** `ResultadoEdicionInformeOp` (definido en `informe-op-editor.component.ts`):
`operacionVieja`, `operacion` (ya recalculada), `informeEditado` y `contraparte` (`{ idInfOp,
sync: 'completo' | 'soloMonto', informe }` o `null`). El servicio no calcula nada.

**`armarEscriturasEdicion`** (armador, sin lecturas ni validaciones):

| Colección | Escritura |
|---|---|
| `operaciones` | `OperacionFactoryService.agregarEscrituraOperacion`: reemplazo entero, incluido `valoresNuevos`, `tarifaBaseManual*` y `estado` tal como vienen en la copia |
| `informesOp` (lado editado) | Reemplazo entero |
| `informesOp` (contraparte) | `'completo'`: reemplazo entero; `'soloMonto'`: `{'contraParte.monto'}`; `null`: nada |
| `registroLog` | EDITAR de la operación, del InformeOp editado y, si se escribe, de la contraparte |
| `resumenesOp` | `ResumenOpFactoryService.escriturasEdicion(operacionVieja, operacion)`: resta el aporte viejo y suma el nuevo, neto por clave, `'fusionar'` + `increment` |
| `comisionesVenta` | `ComisionVentaFactoryService.escriturasEdicion(operacionVieja, operacion)` (C4) |

No escribe `registrosOpEventuales` ni `informesLiq`.

**`editar`:** un `commitBatch` (no transacción: sin relectura ni control de concurrencia).
`armarEscriturasEdicion` se espera **fuera del `try`**: si un factory lanza (por ejemplo,
`valoresNuevos` nulo en `ResumenOpFactoryService` o `ComisionVentaFactoryService`), la excepción
escapa del método en vez de volver como `Resultado` y no pasa por `registrarError`. Verificado
leyendo `InformeOpService.editar`.

**`InformeLiqService.editarInformeOp`** reusa `armarEscriturasEdicion` y agrega en el mismo
`commitBatch` los deltas de totales de su InformeLiq (y `valoresFinancieros`) y el
`totalContraParte` del InformeLiq del otro lado. Hace lecturas previas fuera de cualquier
transacción.

**Cambio de `tarifaAplicada*`:** el servicio lo aceptaría (escribe la `operacion` que recibe y
los agregados se recalculan desde ella), pero el único productor de la entrada,
`InformeOpEditorComponent`, no lo cambia (su documentación lo declara;
`datosOperacion.tarifaAplicada` se copia sin cambios). Cambian sólo valores: km, acompañante,
multiplicador del lado, `adExtra`, `tarifaBaseManual` del lado, observaciones, hoja de ruta.

**`op.valoresNuevos`:** sí se actualiza. `InformeOpEditorComponent.confirmar` corre
`calcularCierre` sobre un clon y, si la contraparte no está `'activo'`, repone en `valoresNuevos`
los valores viejos de ese lado.

**Callers (todos de UI):**
- `InformeOpListadoComponent.editar` → `informeOpServ.editar`. El lápiz se muestra con
  `informeOp.estado === 'activo' && !informeOp.bloqueadoPorContraparte` y
  `*appPermiso="'liquidaciones.editar'"`.
- `InformeLiqNuevoDetalleComponent.editarInformeOp` → `InformeLiqService.editarInformeOp`, con el
  InformeLiq `borrador` o `emitido` y permiso de editar.

**¿Sirve tal cual como camino del recálculo de una cerrada?** Hechos que lo impiden hoy:
1. El cálculo del gesto (valores por lado, modo de sincronización de la contraparte según su
   `estado`, reposición del lado congelado) vive en `InformeOpEditorComponent.confirmar`, no en
   un servicio. Un caller sin UI tendría que reproducirlo.
2. `editar` y `armarEscriturasEdicion` no tienen guardas: ni `estado` del InformeOp, ni
   `bloqueadoPorContraparte`, ni `op.estado`, ni concurrencia. Las guardas viven en la UI y, para
   los lados en proforma o liquidados, en `InformeLiqService.editarInformeOp`.
3. La operación se reemplaza entera desde una copia leída antes de la edición, sin relectura:
   un cambio concurrente de `estado` (gesto de InformeLiq) o de `cliente.comisiones` se pisaría.
4. Sobre un lado en proforma o liquidado, `editar` sola deja desactualizados los totales del
   InformeLiq; la consistencia la da sólo `InformeLiqService.editarInformeOp`.
5. Edita un lado por llamada; el otro se recalcula completo sólo si está `'activo'`.
6. No es transacción y no toca `registrosOpEventuales`.

Lo que sí cubre, en un solo batch: operación, los dos InformeOp (si la contraparte está
`'activo'`), `resumenesOp`, `comisionesVenta` y los logs.

### C3. Guardas por estado, al grano del lado

| Camino | Qué rechaza |
|---|---|
| `editarOperacion` | Ciclo distinto entre copia y documento, cambio concurrente en `CAMPOS_DE_LA_EDICION`, operación o tablero ausentes. No mira `proforma` ni `liquidacion`; conserva el `estado` del documento. Compuerta de UI: `TableroOpComponent.puedeEditar` (etiquetas `'Abierta'` / `'Cerrada'`, que excluyen proforma y liquidación) |
| `armarEscriturasEdicion` / `editar` | Nada. Compuerta de UI: `estado === 'activo' && !bloqueadoPorContraparte` |
| `InformeLiqService.editarInformeOp` | InformeOp previo en `proforma` o `liquidado` con `idInfLiq`; InformeLiq `borrador` o `emitido`; neto negativo (`errorNeto`) |
| `OperacionService.validarBaja` | Cualquier bandera de `liquidacion` o `proforma`; ciclo distinto del esperado |
| `rechazoCierre` | Ciclo distinto de `'abierta'`, banderas de proforma o liquidación, `resumenProcesado` |
| `bajaOperacionCerrada` | Además, los dos InformeOp `'activo'` sin `idInfLiq` |
| `InformeLiqService.validarInformesParaLiquidar` | InformeOp no `'activo'` o `bloqueadoPorContraparte` |

**Escritura por lado:** sí, se puede escribir un lado dejando el otro quieto. Lo decide
`InformeOpEditorComponent.confirmar` según el `estado` de la contraparte: `'activo'` →
`'completo'`; `'proforma'` / `'liquidado'` → `'soloMonto'` (sólo su `contraParte.monto`, y la op
conserva los valores viejos de ese lado); `'anulado'` → nada.

**`bloqueadoPorContraparte`** (`interfaces/informe-op-nuevo.ts`): nace `false`
(`InformeOpFactoryService.crear`); lo pone `true` sólo `InformeLiqService.crearNuevo` en modo
borrador cuando `d.tipo !== 'cliente'`, sobre el InformeOp del **cliente** (asimétrico); lo
vuelven a `false` `emitirBorrador` y `eliminarBorrador`.

**`lockLiquidacion`:** campo muerto confirmado. Declarado en `Operacion`; en `src/` sólo figura
en `CAMPOS_DE_LA_EDICION`, el mapa de etiquetas de `cierre-op.util.ts` y su spec. Sin coincidencias
en `functions/src` ni en `firestore.rules`. `firestore.rules` no referencia `resource.data` ni el
ciclo: no impone nada según el estado.

### C4. Comisiones de venta

**Una operación cerrada (E2) puede tener su comisión emitida o pagada: sí.**
- El cierre escribe con `ComisionVentaFactoryService.escriturasCierre`: `monto` y `saldo`
  `increment(c.monto)`, `montoLiquidado` `increment(0)`.
- `LiquidacionVentaService.emitir` toma candidatas con `pendientesHasta(idVendedor, periodo)`:
  `observarPendientes` (`saldo != 0`), filtro `idVendedor` y `periodo <= periodo`, relectura en
  la transacción con `!esCero(saldo)`. **No filtra por estado de la operación ni por liquidación
  del lado cliente.**
- Al emitir: `montoLiquidado: c.monto`, `saldo: 0`, `idsLiquidacion: arrayUnion(...)`. `pagar`
  sólo cambia la liquidación a `'pagada'`.

**Cuando cambian los valores por una edición de InformeOp**
(`ComisionVentaFactoryService.escriturasEdicion`):
- `delta = nueva.monto − vieja.monto`; escribe `monto: increment(delta)`,
  `saldo: increment(delta)`, `'fusionar'`. `montoLiquidado` no se toca.
- Con la comisión ya liquidada, el `saldo` queda en ±delta y el próximo `emitir` lo toma como
  ajuste (`ajuste: !esCero(previo) || !!c.anulada`, `importe = monto − previo`). Una liquidación
  pagada no se modifica.
- Base: `op.valoresNuevos.cliente.aCobrar` (`baseDeOperacion`), que lanza si `valoresNuevos` es
  nulo. Sin snapshot `op.cliente.comisiones`, no escribe nada. Sin escritura si `|delta| < 0.005`
  y la base no cambió. Si el documento no existía, el merge lo crea con `monto = delta`.

### C5. `RecalculoResumenesService` y `RecalculoComisionesService`

| | Resúmenes | Comisiones |
|---|---|---|
| Qué reconstruye | `resumenesOp` del rango de meses desde las operaciones no abiertas, con `ResumenOpFactoryService.agregados` (el mismo aporte que el camino vivo) | `comisionesVenta` desde las operaciones no abiertas, con el factory vivo; conserva `montoLiquidado` e `idsLiquidacion` y fija `saldo = monto − montoLiquidado`; las que ya no corresponden quedan `monto: 0`, `anulada: true` (nunca se borran); completa `cliente.comisiones` faltante en las operaciones (`'actualizar'`) desde el cliente vivo |
| Escritura | `'reemplazar'` por documento recalculado + `'eliminar'` de los sobrantes | Sólo lo que difiere, `'reemplazar'` |
| No toca | operaciones, `informesOp`, `resumenProcesado` | `informesOp`, `informesLiq` |
| Guardas | `verificarAcceso` (`esRol('dev')`); `ejecutar` exige el id del proyecto tipeado (`environment.firebase.projectId`); `ejecutar` recalcula de cero y lanza si `simulacion.errores.length > 0` | Ídem |
| Proyecto | Cualquiera; `esEntornoDemo()` sólo muestra aviso | Ídem |
| Invocación | Sólo desde `RecalculoResumenesComponent` / `RecalculoComisionesComponent`, montados en `/migracion` (`canMatch` + `roles: ['dev']`). Sin otro caller en `src/` | Ídem |
| Idempotente y reejecutable | Sí. `commitBatch` en tramos de 500: atómico por tramo, no entre tramos | Sí; una segunda corrida no escribe nada |

Leen `op.valoresNuevos`: sirven para resincronizar `resumenesOp` y `comisionesVenta` después de
que cambie el `valoresNuevos` de una cerrada, pero no tocan `informesOp` ni `informesLiq`.

## D — Proponer y confirmar, y la herramienta vieja

### D1. Previsualizaciones existentes

**Cierre en lote** (`CierreLoteService`, `ModalCierreLoteComponent`, `tablero-op`,
`shared/utils/cierre-lote.util.ts`, `cierre-op.util.ts`, `interfaces/cierre-lote.ts`):
- **Cálculo del alcance, en el servicio:** `CierreLoteService.validar(seleccion,
  abiertasDelFiltro): Promise<ValidacionLote>`, sin escrituras. Una lectura agrupada
  (`idsOperacionConInforme`); por operación, `rechazoDeLote` aplica las reglas del cierre
  individual en el mismo orden (InformeOp existente, `rechazoCierre`, `armarCierre` en seco
  dentro de un `try` → `'armadoFallido'`); las que pasan llevan `avisos` de `avisosDeCierre`.
- **Tipos:** `ValidacionLote { cerrablesMarcadas, cerrablesSinMarcar, rechazadas,
  abiertasSinMarcar, rechazosPorMotivo }`, `OpCerrable`, `OpRechazada`, `AvisoCierre`,
  `SeleccionLote`.
- **Presentación:** cuatro grupos con título, contador y tabla; tilde por fila; el grupo de sin
  marcar entra sólo con su tilde; resumen de motivos (`resumenMotivos`); chips de avisos
  (`contarAvisos`) que resaltan filas; etiquetas en `ETIQUETA_AVISO` / `ETIQUETA_MOTIVO`.
- **Confirmación:** botón "Cerrar N operaciones" + Swal ("Cerrar no se deshace…"). Sin
  confirmación tipeada.
- **Ejecución:** `ejecutar(seleccion, { alAvanzar, detener })` en serie, una llamada a
  `cerrarOperacion` por operación, re-chequeo sobre la copia fresca antes de cada una,
  `ResultadoCierreEnLote` por operación (`cerrada | fallo | omitida | sinProcesar`), corte por
  `FALLAS_CONSECUTIVAS_CORTE` (3). Fases del modal `revision | ejecutando | resultado`, Detener,
  guarda de `beforeunload`.
- Los tipos están atados a `Operacion` y a las reglas del cierre; nada es genérico ni
  parametrizado.

**Recálculos de `/migracion`** (`RecalculoResumenesService`, `RecalculoComisionesService` y sus
componentes):
- **Cálculo del alcance, en el servicio:** un `preparar(desde, hasta, alAvanzar)` privado
  devuelve la simulación **y** las escrituras; `simular` descarta las escrituras; `ejecutar`
  vuelve a llamar a `preparar` (no reusa la simulación), rechaza con errores y hace
  `commitBatch`.
- **Tipos** (exportados desde los servicios): `SimulacionRecalculo` / `DiferenciaResumen
  { id, estado: 'nuevo' | 'distinto' | 'sobra', campos }` / `ResultadoRecalculo`, y
  `SimulacionRecalculoComisiones` / `DiferenciaComision` (`'nueva' | 'distinta' | 'anular'`) /
  `ResultadoRecalculoComisiones`.
- **Presentación:** contadores (leídas, abiertas excluidas, sumadas, recalculados, guardados,
  iguales, diferencias), tabla resumen por mes o por vendedor, alerta con operaciones en error
  (bloquea Ejecutar), hasta `MAX_DIFERENCIAS` (50) diferencias con "campo: guardado →
  recalculado", alerta roja fuera de demo, progreso por `alAvanzar`. Cambiar el rango limpia la
  simulación y la confirmación.
- **Confirmación:** id del proyecto tipeado (`puedeEjecutar` en el componente y re-chequeo en el
  servicio). Sin Swal.
- `validarRango`, `verificarAcceso`, `proyecto` / `esEntornoDemo` y el chequeo del id están
  copiados idénticos en los dos servicios, y la lógica de los dos componentes es casi idéntica.
  No hay clase base ni interfaz común.
- Hay un tercer patrón, más viejo, en la sección "Migración de Eventual" de
  `migracion.component.html` (`previsualizarMigracionEventual` / `confirmarMigracionEventual`),
  sin confirmación tipeada.

### D2. Herramienta de `main` (`98edb35`): lo que no está en la skill

- Era una pestaña de Ajustes (`ajustes/recalculo-tarifa`, `RoleGuard` con `['god']`), no de
  `/migracion`.
- Filtro: **un cliente y un mes calendario** (`generarPreview(idCliente, anio, mes)`); sin rango,
  sin filtro por chofer o proveedor; excluía eventuales.
- Aplicaba la tarifa **actual** del cliente a todo el mes (nivel por `cliente.tarifaTipo`), no la
  vigente a la fecha de cada operación.
- Recalculaba **sólo el lado cliente**. Abiertas: actualización de un documento. No abiertas: un
  batch por operación (operación, InformeOp del cliente, `contraParteMonto` del InformeOp del
  otro lado, delta a `resumenOpMensual`) y después ajustaba `totalContraParte` del InformeLiq del
  chofer o proveedor, recalculado como absoluto desde los InformeOp.
- Tres pasos: vista previa por fila (`FilaRecalculo` con `estadoDetalle`, actual, nueva,
  diferencia, advertencias, `recalculable`), **simulacro** (`aplicar(preview, { dryRun: true })`
  que recorría el camino de escritura entero, releyendo y validando) y aplicación real habilitada
  sólo con `simulacroOk`, atado al objeto de la vista previa. Confirmación por Swal con cantidad,
  monto e InformeLiq ajustados.
- Marcaba no recalculables las filas sin InformeOp del cliente o ya incluidas en
  `infOpLiqClientes`; la contraparte ya liquidada no bloqueaba; informaba "operaciones liquidadas
  sin informe de liquidación vigente".
- **No logueaba**, a propósito.

## Inventario de archivos

| Archivo | Tipo | Rol |
|---|---|---|
| `interfaces/tarifa.ts` | Interfaz | `TarifaBase`, `Tarifa` |
| `interfaces/tarifa-especial.ts` | Interfaz | `TarifaEspecial` |
| `interfaces/ref-tarifa-aplicada.ts` | Interfaz | `RefTarifaAplicada` |
| `interfaces/operacion.ts` | Interfaz | `Operacion` (`tarifaAplicada*`, `valoresNuevos`, `tarifaBaseManual*`, `lockLiquidacion`) |
| `interfaces/informe-op-nuevo.ts` | Interfaz | `bloqueadoPorContraparte` |
| `interfaces/cierre-lote.ts` | Interfaz | Tipos de la previsualización del lote |
| `shared/utils/vigencia-tarifa.util.ts` | Util puro | `vigentesEnFecha` (sin spec) |
| `shared/utils/cierre-op.util.ts` | Util puro | Listas de campos, `marcaResultante`, `rechazoRecalculo`, `tomarDelDocumento` |
| `servicios/tarifario/tarifario.service.ts` | Servicio | Estado, getters vigentes, `versionarEnTransaccion`, `darDeBajaEnTransaccion` |
| `servicios/tarifario/tarifa-factory.service.ts`, `tarifa-especial-factory.service.ts` | Factory | Arman versiones, `vigenciaDesde ?? hoy` |
| `servicios/tarifario/tarifa-guardado.service.ts` | Servicio | Guardado desde forms |
| `servicios/tarifario/valores-tarifa.service.ts` | Servicio | Motor |
| `servicios/tarifario/resolucion-tarifa-op.service.ts` | Servicio | Candidatos de la elección |
| `raiz/tarifas/tarifa-form`, `tarifa-aumento`, `tarifa-especial-form`, `tarifa-especial-aumento` | Componentes | Forms; `vigenciaDesde` manual para `dev` |
| `raiz/tarifas/` (`TarifasGeneralComponent`, `TarifasPersonalizadaComponent`, `TarifasEspecialComponent`, `TarifasHistorialComponent`) | Componentes | Pantallas, historiales |
| `servicios/operaciones/operacion.service.ts` | Servicio | `editarOperacion`, `cerrarOperacion`, `rechazoCierre`, `restaurarOperacion` |
| `servicios/operaciones/cierre-lote.service.ts` | Servicio | Validación y ejecución del lote |
| `raiz/operaciones/modal-detalle-op/` | Componente | Recalcula al abrir; editar y cerrar |
| `raiz/operaciones/modal-cierre-lote/` | Componente | Previsualización del lote |
| `raiz/operaciones/operaciones-editor/` | Componente | Elección de tarifa |
| `servicios/informes-op/informe-op.service.ts` | Servicio | `armarEscriturasEdicion`, `editar` |
| `shared/modales/informe-op-editor/` | Componente | Cálculo de la edición de InformeOp |
| `servicios/informes-liq/informe-liq.service.ts` | Servicio | `editarInformeOp`, `bloqueadoPorContraparte` |
| `servicios/reportes/resumenes-op/resumen-op-factory.service.ts` | Factory | `escriturasEdicion`, `agregados` |
| `servicios/vendedores/comision-venta-factory.service.ts`, `liquidacion-venta.service.ts` | Factory / servicio | Comisiones |
| `servicios/desarrollo/recalculo-resumenes.service.ts`, `recalculo-comisiones.service.ts` | Servicio | Recálculos de `/migracion` |
| `componentes/recalculo-resumenes/`, `componentes/recalculo-comisiones/` | Componentes | UI de los recálculos |
| `servicios/migracion/tarifa-migration.service.ts` | Servicio | Sólo lectura de tarifas viejas; escribe eventuales |

## Interfaces y tipos

Transcriptos en A1 (`TarifaBase`, `Tarifa`, `TarifaEspecial`), B ("Qué contiene la referencia")
y C2 (`ResultadoEdicionInformeOp`). `VersionConVigencia` (`vigencia-tarifa.util.ts`):
`{ idTarifa, activo, vigenciaDesde, versionAnteriorId?, fechaActualizacion? }`.

## Servicios y métodos

| Servicio | Método | Qué hace | Escribe en | Atómico |
|---|---|---|---|---|
| `TarifarioService` | `versionarEnTransaccion` | Crea versión, apaga la anterior con `fechaActualizacion` = vd nueva | `tarifas` / `tarifasEspeciales`, `registroLog` | Transacción |
| `TarifarioService` | `crearTarifa` / `crearTarifaEspecial` | Alta de un linaje nuevo | Ídem | Batch, sin relectura |
| `TarifarioService` | `darDeBajaEnTransaccion` | `activo: false`, `fechaActualizacion` = hoy | Ídem | Transacción |
| `TarifarioService` | `getTarifaGeneralVigente` / `getTarifasPersonalizadasVigentes` / `getTarifasEspecialesVigentes` | Vigentes hoy (activas) o a una fecha | — | — |
| `ValoresTarifaService` | `calcularAlta` / `calcularCierre` | Motor; mutan `op.valoresNuevos` | — | — |
| `ValoresTarifaService` | `listarCandidatosLado` | Candidatos por fecha | — | — |
| `OperacionService` | `editarOperacion` | Edición de la op | `operaciones`, `asignaciones`, `registroLog` | Transacción |
| `InformeOpService` | `armarEscriturasEdicion` | Arma la edición de una cerrada | — (arma) | — |
| `InformeOpService` | `editar` | Commit de lo anterior | `operaciones`, `informesOp`, `resumenesOp`, `comisionesVenta`, `registroLog` | Batch |
| `InformeLiqService` | `editarInformeOp` | Ídem + totales de InformeLiq | Ídem + `informesLiq` | Batch |
| `LiquidacionVentaService` | `emitir` | Liquida comisiones con saldo | `comisionesVenta`, `liquidacionesVenta` | Transacción |
| `RecalculoResumenesService` | `simular` / `ejecutar` | Reconstruye `resumenesOp` | `resumenesOp` | Batch por tramo de 500 |
| `RecalculoComisionesService` | `simular` / `ejecutar` | Reconstruye `comisionesVenta` | `comisionesVenta`, `operaciones` | Batch por tramo de 500 |
| `CierreLoteService` | `validar` / `ejecutar` | Previsualiza y ejecuta el lote | Vía `cerrarOperacion` | Por operación |

## Componentes y puntos de consumo

| Componente | Cómo lo usa | Archivo |
|---|---|---|
| `TarifaFormComponent` y los otros tres forms | `vigenciaDesde` manual sólo `dev`, sin validación | `raiz/tarifas/*` |
| `TarifasGeneralComponent` / `TarifasPersonalizadaComponent` / `TarifasEspecialComponent` | Versionan contra la activa; historial | `raiz/tarifas/*` |
| `OperacionesEditorComponent` | Elige `tarifaAplicada*` entre candidatos por fecha | `raiz/operaciones/operaciones-editor/` |
| `ModalDetalleOpComponent` | Recalcula al abrir en todo ciclo; guarda con `editarOperacion`; cierra con `cerrarOperacion` | `raiz/operaciones/modal-detalle-op/` |
| `TableroOpComponent` | `puedeEditar` por etiqueta; selección del lote | `raiz/operaciones/tablero-op/` |
| `ModalCierreLoteComponent` | Previsualización y ejecución del lote | `raiz/operaciones/modal-cierre-lote/` |
| `InformeOpEditorComponent` | Calcula la edición de una cerrada | `shared/modales/informe-op-editor/` |
| `InformeOpListadoComponent` | Lápiz → `InformeOpService.editar` | `raiz/liquidacion/informe-op-listado/` |
| `InformeLiqNuevoDetalleComponent` | → `InformeLiqService.editarInformeOp` | `shared/modales/informe-liq-nuevo-detalle/` |
| `FichaEntidadComponent` | Tarifas activas (sin fecha) | `shared/ficha-entidad/` |
| `RecalculoResumenesComponent` / `RecalculoComisionesComponent` | Simular / ejecutar | `componentes/recalculo-*/` |

## Colecciones de Firestore involucradas

| Colección | Escriben | Leen |
|---|---|---|
| `tarifas`, `tarifasEspeciales` | `TarifarioService` (alta, versionado, baja). Las reglas permiten `update` a `dev`/`admin` sin validar campos | `TarifarioService.init` (todas las versiones) |
| `operaciones` | `editarOperacion`, `cerrarOperacion`, `InformeOpService.editar`, `restaurarOperacion`, `RecalculoComisionesService` (sólo `cliente.comisiones`) | Listener de `OperacionService`, recálculos |
| `informesOp` | Cierre, `InformeOpService.editar`, `InformeLiqService` | Listados, liquidación |
| `resumenesOp` | Cierre, edición de InformeOp, baja, `RecalculoResumenesService` | Reportes |
| `comisionesVenta` | Cierre, edición de InformeOp, baja, `LiquidacionVentaService`, `RecalculoComisionesService` | Vendedores |
| `informesLiq` | `InformeLiqService.editarInformeOp` (totales) | Liquidación, Facturación |

## Dependencias con otros módulos

- **Operaciones** depende de Tarifas por id (`tarifaAplicada*`) y, sólo en eventuales, por fecha.
- **Liquidación / Facturación:** la edición de un InformeOp en proforma o liquidado pasa por
  `InformeLiqService.editarInformeOp`; `bloqueadoPorContraparte` y el estado del InformeLiq
  deciden qué se puede editar.
- **Reportes y Vendedores** reciben deltas desde `armarEscriturasEdicion`; sus recálculos de
  `/migracion` reconstruyen desde `op.valoresNuevos`.
- **Choferes / Proveedores:** `contratacion` se lee viva en el cálculo.
- **Modelo viejo:** la herramienta de `main` operaba sobre `resumenOpMensual`, `infOpLiqClientes`
  y `cliente.tarifaTipo`, que no son el modelo de `refactor`.

## Inconsistencias y deuda detectada

- Ninguna guarda compara la `vigenciaDesde` de una versión nueva contra la de la que reemplaza
  (forms, factories, `versionarEnTransaccion`, reglas). Una fecha anterior deja la reemplazada con
  intervalo vacío y dos versiones del mismo linaje vigentes a la vez (A3).
- `getTarifaGeneralVigente(fecha)` resuelve el solapamiento tomando `[0]` en silencio; con una
  retroactiva anterior a la raíz, `[0]` es la versión vieja.
- Personalizada y Especial con solapamiento ofrecen dos candidatos indistinguibles
  (`CandidatoTarifa` sin `vigenciaDesde`).
- `vigencia-tarifa.util.ts` no tiene spec.
- `versionarEnTransaccion` deja en la reemplazada `fechaActualizacion < vigenciaDesde` cuando la
  nueva es retroactiva.
- `mapaSucesoras` y `TarifasHistorialComponent.agruparLinajes` resuelven una bifurcación con
  criterios opuestos.
- `crearTarifa` / `crearTarifaEspecial` no son transaccionales; la unicidad de la General activa
  se chequea en memoria.
- Las pantallas sin fecha muestran como actual una versión con `vigenciaDesde` futura.
- `ModalDetalleOpComponent` recalcula también sobre una cerrada y `editarOperacion` escribe ese
  `valoresNuevos` sin tocar InformeOp, `resumenesOp` ni `comisionesVenta` (contradicción 4).
- `editarOperacion` no exige ciclo `'abierta'`; la restricción vive en la UI.
- `calcularCierre` no reporta error cuando la versión referenciada no está en memoria: devuelve
  `valoresNuevos = null`.
- `InformeOpService.editar` espera `armarEscriturasEdicion` fuera del `try`.
- `InformeOpService.editar` no tiene guardas ni concurrencia; reemplaza la op entera desde una
  copia sin relectura.
- `LiquidacionVentaService.emitir` no filtra por estado de la operación.
- Comentarios inexactos: `ValoresTarifaService.valoresEventual` (contradicción 7) y el JSDoc de
  `TarifaFactoryService.nuevaVersion` (contradicción 6).
- `usaValoresProveedor` no lo lee el motor; actúa sólo al guardar.
- `lockLiquidacion`: campo muerto (ya registrado en CLAUDE.md).
- `validarRango`, `verificarAcceso` y el chequeo del id del proyecto duplicados en los dos
  recálculos.

## Preguntas abiertas

- Cuántas raíces aparentes, bifurcaciones y retrodatados hay hoy en demo (A5): requiere leer
  Firestore.
- Si algún `dev` ya usó el override de `vigenciaDesde` con una fecha anterior a la reemplazada en
  demo (se detectaría con la marca `fechaActualizacion < vigenciaDesde` en una inactiva).
- Si existen en demo operaciones cerradas cuyo `valoresNuevos` ya no coincide con sus InformeOp
  por la contradicción 4.
- Si el select de `contratacion` en `ChoferesAltaComponent` (`changeProveedor`) queda habilitado
  en modo edición: no se verificó.
- Qué versión debería rodear una operación abierta cuya referencia apunta a una versión que,
  tras un retrodatado, quedó con intervalo vacío: hoy sigue calculando con ella. Es una
  pregunta de diseño, no un hallazgo.
