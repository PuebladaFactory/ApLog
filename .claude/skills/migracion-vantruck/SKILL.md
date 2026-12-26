---
name: migracion-vantruck
description: Checklists y deuda pendiente de ApLog para migrar datos y deployar en producción (Vantruck, proyecto pf-logistics) — región de Cloud Functions, bucket de Storage, tarifas y eventuales, choferes/vehículos/legajos, fechas de nacimiento, la carga de proveedores y comprobantes externos y los anticipos ya neteados en las liquidaciones históricas. Leer antes de planificar o ejecutar la migración, un deploy a pf-logistics o cualquier herramienta de /migracion que toque datos de producción.
---

El orden de ejecución consolidado de la migración vive en
`docs/disenos/runbook-migracion-vantruck.md`; esta skill sigue siendo la fuente del detalle por
frente. Las cifras sobre los datos de producción que siguen salen de las mediciones del
2026-12-21 sobre `vantruck-logistics`, la copia de `pf-logistics` (`herramientas/mediciones/`).

## Estrategia de migración — decidida

**Proyecto nuevo: `vantruck-logistics`, con la historia completa.** El proyecto ya existe y
tiene adentro la copia de producción (paso 0, ejecutado el 2026-12-21). `pf-logistics` queda
como respaldo de hecho: la vuelta atrás es no hacer el switch. Las razones y lo ejecutado están
en `docs/disenos/runbook-migracion-vantruck.md`: RD12 (el destino), RD11 (sin corte por fecha)
y la Fase 0.

**El import de Firestore no borra.** Por eso no se migra sobre `pf-logistics`, y por eso la
base del destino se vacía antes del import real (runbook, 1.1b).

Partes de esta skill se escribieron cuando la estrategia no estaba decidida y hablan de
"deployar en `pf-logistics`". Donde contradigan al runbook, manda el runbook.

## Bloqueantes para la promoción

Deuda que no puede llegar a producción. Revisar esta lista antes de cualquier switch.

- ~~**Decisión pendiente — política de persistencia de la sesión**~~ — RESUELTA, ya no es
  bloqueante (antes "sesión que sobrevive a la pantalla de login"). El frente eje de sesión
  cerró la divergencia entre la sesión de la app y Firebase Auth, la pantalla de `/login`
  que mentía, y la política: la sesión vence por inactividad (bloque 4, 30 min sin
  interacción en ninguna pestaña). La persistencia de Firebase Auth queda en IndexedDB; se
  descartó `browserSessionPersistence`. Contexto: `docs/disenos/eje-de-sesion.md`,
  "Bloque 4", y la skill `subsistema-log`.

(El bloqueante anterior, "`restaurarOperacion` aproxima el estado del alta", se cerró al
cambiar la semántica de la restauración: ver la skill `modulo-operaciones`, "Contrato
vigente — `restaurarOperacion`".)

## Restricción — saldos de apertura de Finanzas

Cuando se diseñe la apertura (skill `modulo-finanzas`, checklist de migración, punto 4): **los
ajustes de motivo `'apertura'` tienen que imputarse sobre InformeLiq en `'facturado'`, o nacen
atrapados.** Un ajuste sólo se quita anulando el movimiento, y `anular` exige que el informe
siga en 'facturado'; sobre cualquier otro estado no lo quita ningún camino ("El ajuste
atrapado", skill `modulo-finanzas`). El motivo `'apertura'` no se elige en la UI: la
herramienta de `/migracion` que cree esos AJ tiene que pasar por
`MovimientoFinService.registrarAjuste` o reproducir su guarda (`validarDocumentoImputable`).
Al verificar la migración: ningún AJ vigente puede tener imputado un informe que no esté en
'facturado'.

### Hipótesis sin verificar — los `InformeLiq` impagos anteriores al corte

**No está decidido. Es una hipótesis para que el frente de migración la confirme o la
descarte.** Los comprobantes externos se cargan en dos tandas, separadas por el saldo y no por
la fecha: todo pendiente entra el día del corte aunque sea anterior al corte ("Checklist —
migración a Vantruck: frente comprobantes y pagos a proveedores externos", punto 3, abajo).
**Parece** que el mismo criterio vale para las liquidaciones: un `InformeLiq` impago anterior
al corte tendría que entrar igual que un comprobante impago, o la cuenta corriente del cliente
arranca mal. **No se contrastó con el modelo de Facturación:** antes de usarla, verificar cómo
entraría un `InformeLiq` así, en qué estado (ver la restricción de arriba sobre
`'facturado'`) y qué arrastra (InformeOp, operaciones). Si se confirma o se descarta, reemplazar
esta subsección por lo decidido.

**Lo que los datos dicen sobre cobros** (2.158 liquidaciones de `resumenLiq`): Firestore no
registra ningún cobro, así que lo pagado y lo impago no se puede distinguir desde ahí.
- `estadoFinanciero` y `valoresFinancieros` tienen valor desde 2026-02, en 1.067
  liquidaciones, pero son el estado inicial de la emisión: en todas, `saldo === total` y
  `totalCobrado === 0`.
- `facturaVinculada`, `fechaCobro` y `formaPago` no tienen valor en ninguna. No son datos
  faltantes: la clave está en los documentos hasta 2026-03 y sale del modelo en 2026-04 (M6,
  2026-12-22). Era una función declarada, nunca usada y después retirada.
- La única excepción, sin explicar: `cobrado: true` en **43** liquidaciones de 2025-01 a
  2025-03.

### Restricción — los anticipos ya neteados en las liquidaciones históricas

**Hecho confirmado por el usuario (2026-11-30): en Vantruck los anticipos se cargan como
renglón de ajuste de la liquidación.** No es una hipótesis.

En `main` ese renglón es un `Descuento` (`concepto` libre + `valor`) que **baja el `total`** de
la liquidación: baja lo que se debe, fija el importe contra el que se valida la factura y sale
impreso. Entonces:

> **Las liquidaciones históricas de Vantruck ya tienen el anticipo neteado adentro de su
> total.** Si la apertura de saldos carga esos anticipos otra vez como movimientos con
> `sinImputar`, el anticipo se descuenta dos veces: una dentro del total histórico y otra como
> saldo a favor pendiente de imputar.

**Esto y la hipótesis de arriba son la misma decisión.** Si se confirma que un `InformeLiq`
impago anterior al corte entra el día del corte, entra con su total **ya neteado**: el anticipo
que lo bajó no puede volver a entrar como movimiento pendiente.

Sin decidir, para el frente de migración:

- **No cargar esos anticipos**, aceptando que el movimiento no quede registrado y que la
  historia del anticipo viva sólo dentro del total de la liquidación; o
- **cargarlos con su imputación hecha de entrada**, de modo que la historia quede completa y el
  saldo en cero — el mismo criterio que el punto 5.2 del checklist de comprobantes externos
  (el comprobante con su pago, para que no figure como deuda abierta).

**La segunda opción tiene un costo que hay que medir antes de elegirla:** hay que saber contra
qué liquidación histórica imputar cada anticipo, y eso puede no estar registrado. El renglón de
ajuste de `main` no referencia ningún movimiento: lleva texto libre, así que identificar los
anticipos es reconocimiento de texto, no de tipos.

**El barrido de los `descuentos` reales ya está hecho** (2026-12-21, sobre las 2.158
liquidaciones de `resumenLiq`; las 5 de `proforma` no tienen renglones):
- **274** renglones en **241** liquidaciones, **todos de chofer**, todos con `valor` distinto de
  cero: 151 positivos y 123 negativos. 33 conceptos distintos.
- **El signo del dato no es el signo del negocio.** El modelo viejo cambió de fórmula el
  2025-11-18 (commit `16b648d3` de `main`: `valores.total -= totalDescuento` pasó a `+=`).
  Antes, el renglón se cargaba positivo y se restaba; después lleva su signo y se suma. Medido
  documento por documento (2026-12-22): las 127 liquidaciones con renglones anteriores a ese
  día tienen todos sus renglones positivos y 125 cierran restando; las 114 posteriores cierran
  todas sumando. Así que la **suma cruda** de un concepto mezcla dos convenciones y no dice
  cuánto bajó o subió lo pagado: para eso hay que invertir los renglones que se restaban (el
  "efecto sobre el total" de abajo).
- **El criterio de anticipo es `prestamo` y `neumaticos`:** un adelanto recuperado en cuotas
  (`prestamo N/6`, un préstamo en seis cuotas; `neumaticos N/M`, un adelanto para comprar
  neumáticos, que es lo mismo), una cuota por liquidación y sin importar si el concepto es
  frecuente. `prestamo`: 29 renglones, efecto sobre el total −6.179.998,00. `neumaticos`: 14
  renglones, −2.217.336,57. **Juntos: 43 renglones, −8.397.334,57.** Buscar por esas dos
  palabras alcanza; no hace falta la expresión regular de la guarda F23
  (`AjustesLiqComponent.pareceAdelanto`).
- **`combustible` no es anticipo, porque está atado a la operación logística.** Lo que separa un
  anticipo de un ajuste no es el signo sino eso: el combustible de un viaje es un costo del
  viaje; un préstamo personal no tiene que ver con ningún viaje. Es el criterio que dejó el
  frente de compensaciones. **Es el uso principal del mecanismo de descuentos:** 215 de los 274
  renglones (212 `combustible` más las erratas `combustibe` ×2 y `combusible` ×1), con un efecto
  real sobre lo pagado de **−38.590.650,13**. La suma cruda (+133.365,71 sólo para
  `combustible`) parece subir el total y no lo sube: es la mezcla de las dos convenciones.
- `ajuste tarifa`: 7 renglones (+659.120 crudo), de dos días de 2025-11, posteriores al cambio
  de fórmula.
- El resto de los conceptos poco frecuentes se revisó a mano en el detalle de la medición; los
  anticipos con otro nombre que aparecieron son los `neumaticos` de arriba.

Contexto del frente que produjo esta restricción:
`docs/disenos/compensaciones-fuera-de-liquidacion.md`, §10.

## Restricción — operaciones abiertas al corte con `valoresNuevos` desfasado

Frente cierre en lote (`docs/disenos/cierre-en-lote.md`). Las operaciones que lleguen
**abiertas** al corte pueden tener guardado un `valoresNuevos` que no coincide con un recálculo
fresco. Lo producen las operaciones viejas que nunca se recalcularon con el motor actual, una
General nueva vigente a la fecha de una eventual con acompañante (`getTarifaGeneralVigente`) o
un chofer que cambió de `contratacion`. **Una tarifa con vigencia retroactiva no lo produce:**
`calcularCierre` toma la tarifa por la `RefTarifaAplicada` congelada (`idTarifa`), y los
**valores** de una versión no cambian nunca (`docs/disenos/cierre-en-lote.md`, 1.1,
"Corrección"). "Append-only" vale para los valores: el documento de la versión anterior sí
cambia al versionar (`activo`, `fechaActualizacion`). En ese estado:

- el cierre (individual o en lote) las rechaza por la comparación de 1.1 (`validarCierre`:
  `valoresNuevos` contra `calcularCierre` sobre un clon);
- una edición desde el modal les borra la marca `listaParaCerrar`, aunque el usuario no toque
  ningún dato del cálculo, porque el recálculo al abrir ya cambia `valoresNuevos`. El modal lo
  avisa ("Los valores guardados no coinciden con el recálculo").

Es **una sola condición**, no tres casos sueltos: también es lo que hay detrás del
`adExtraValor` ausente (1.1, "Igualdad") y del `acompanianteCant` ausente que normaliza el modal
(bloque 3). Medido en demo el 2026-11-16 con la validación del lote: de las 53 abiertas de
octubre de 2026, ninguna desfasada. **En los datos de Vantruck no se puede medir antes de
migrar:** las operaciones viejas guardan `valores`, del modelo viejo, y no `valoresNuevos`
(ninguna de las 200 de la muestra de forma lo tiene), así que el desfase sólo existe después
de que la migración de operaciones lo escriba.
Es una verificación del día del corte, después de migrar los choferes y las operaciones, con
la misma validación del lote ("Chequeo del día del corte", abajo). Al relevar había **40**
operaciones abiertas de 9.259, y 37 de ellas tienen la fecha inválida (no interpretable,
anterior a 2025 o futura). Si aparece, se corrige con un
recálculo de las abiertas **antes de habilitar el lote** en producción. Ese recálculo escribe
`valoresNuevos` y tiene que dejar la marca en `null` (la misma regla que aplica el recálculo por
vigencia).

**El recálculo por vigencia no es esa herramienta.** `OperacionService.recalcularPorVigencia`
alinea las referencias con el linaje: corrige las abiertas que apuntan a una versión que ya no
rige en su fecha (por ejemplo, una General cargada con vigencia retroactiva al corte), y les
deja la marca en `null`. Una abierta cuya referencia ya está alineada pero con `valoresNuevos`
desfasado sale como alineada y no la toca (el lado que no recalcula conserva lo guardado y se
informa con `'otroLadoDesfasado'`).

### Chequeo del día del corte — la `contratacion` de los choferes migrados

Una de las causas del desfase la resuelve el motor **en vivo**, así que la propia migración
puede producirla. `calcularCierre` decide si el lado chofer se paga como proveedor así:

```ts
const chofer = this.choferServ.getChoferPorId(op.chofer.id);
const esProveedor = chofer ? chofer.contratacion.tipo === 'proveedor' : op.proveedor !== null;
```

(`ValoresTarifaService`: `calcularCierre`, y lo mismo `calcularAlta` y `armarRegistroEventual`.)
Los choferes se migran en el corte, junto con sus vehículos, los legajos y los proveedores
(ver "Deuda abierta — migración a Vantruck: Choferes/Vehículos/Legajos", más abajo).
Si un chofer migrado cambia de tipo de `contratacion`, o si el `op.chofer.id` del snapshot de
una abierta no resuelve al chofer migrado (y cae al `op.proveedor` del snapshot), las abiertas
de ese chofer quedan con un `valoresNuevos` que ya no coincide con el recálculo. Pasa sin que
nadie haya tocado una tarifa ni una operación.

**El día del corte, después de migrar Choferes y Proveedores y antes de cerrar cualquier
operación** (no sólo antes de habilitar el lote). El riesgo no es del lote sino del motor de
valores, y el cierre individual está disponible desde el primer minuto.

**Asimetría que hace esto urgente:** si un `op.chofer.id` no encuentra a su chofer migrado, y el
`op.proveedor` del snapshot da otros valores, **el lote rechaza la operación y el cierre
individual no.**
- La comparación de 1.1 (`validarCierre`) contrasta el recálculo contra el objeto que recibe.
- **Cierre individual:** `ModalDetalleOpComponent` recalcula antes de cerrar
  (`recalcular`, en `ngOnInit` y en cada cambio del form). Objeto y recálculo coinciden, la
  comparación pasa, y se escriben los valores equivocados sin aviso.
- **Lote:** cierra la copia del listener, que trae el `valoresNuevos` guardado antes de la
  migración. No coincide con el recálculo y la rechaza como `valoresDesfasados`.

El que protege es el que menos se usa. Por eso el chequeo va antes del primer cierre, sea por
el camino que sea:

1. Verificar que cada chofer migrado conserva su tipo de `contratacion` (`directo` /
   `proveedor`, y el proveedor si es de proveedor).
2. Verificar que el `op.chofer.id` de cada operación abierta resuelve a un chofer migrado.
3. Correr la validación del lote sobre las abiertas (la misma medición de arriba). Un
   `valoresDesfasados` concentrado en uno o en pocos choferes apunta a esto y no a datos viejos.

No es una predicción de que vaya a pasar: es lo que hay que mirar porque los valores guardados
de las abiertas dependen de esos dos datos vivos.

## Dato — `idOperacion` no es una marca de tiempo simple

Medido en M6 (2026-12-22): **5.506 de las 9.259 operaciones de producción tienen un
`idOperacion` de 16 dígitos.** La carga múltiple y la del tablero diario de `main`
(`carga-multiple`, `carga-tablero-diario`) lo arman concatenando `Date.now()` con un contador de
3 dígitos. Los primeros 13 dígitos son la marca de tiempo. (La forma de `idTarifa` sí se había
verificado en M4 y M5. La de `idOperacion`, no.)

- **Como clave no hay problema.** La migración usa `idOperacion` para cruzar (el mapeo de ids
  legados, `resumenLiq.operaciones[]`), no para fechar, y para eso los 16 dígitos sirven igual.
- **Como instante hay que truncar a 13.** Cualquier herramienta que quiera saber cuándo se
  cargó una operación necesita esa truncación. Sin ella, la conversión da una fecha absurda, y
  el código probablemente caiga a `fecha`, que es la del viaje y no la de la carga.

Detalle: `docs/disenos/runbook-migracion-vantruck.md`, paso 4.8.

## Lo que existe sólo en `main`

`refactor` no se va a fusionar con `main`: el código de `main` está escrito contra campos que
el refactor eliminó (`tarifaTipo`, `op.valores`, `acompanienteCant`, `facturaCliente` /
`facturaChofer`), así que no compila contra el modelo nuevo. La promoción va a ser un
**reemplazo de rama**, no un merge.

Consecuencia: en el momento del reemplazo se pierde todo lo que exista sólo en `main`, salvo
lo que se haya pasado explícitamente. Esta tabla es ese inventario.

**Mantenerla al día: cada hotfix que se haga directo sobre `main` agrega una fila acá.**

Para regenerar la lista: `git log --oneline refactor..main`

| Commit | Qué hace | Decisión |
|---|---|---|
| `98edb35` — `feat(ajustes): recálculo de tarifa por cliente y período` | Herramienta en Configuración (solo rol god) que recalcula las operaciones de un cliente y período contra su tarifa vigente, con vista previa y simulacro. Corrió en producción: Logistica Patagonia S.A., octubre 2026, 59 operaciones por $1.148.100 y 7 informes de liquidación ajustados. | **Reimplementado** en `refactor` sobre el modelo nuevo como recálculo por vigencia (frente vigencia de tarifas y recálculo, 2026-11-24: `OperacionService.recalcularPorVigencia`, `RecalculoVigenciaService` y el panel de Tarifas; `docs/disenos/vigencia-de-tarifas-y-recalculo.md`). Conserva los criterios del original: vista previa, escritura atómica por operación, idempotencia, bloqueo de lo que está en proforma o liquidado. No se porta el de `main`. |
| `98edb35` (segunda parte del mensaje) — `fix(papelera): restaurar operaciones a su forma de alta real` | `resetearOperacionAFormaDeAlta()` y una guarda que bloquea la restauración si quedan `InformeOp` huérfanos. | **Ya cubierto.** `refactor` tiene su equivalente en `5672836`. El problema de huérfanos no se da en el modelo nuevo. |
| `3378cc7` — `fix: ignorar node_modules en cualquier nivel del repo` | Regla de `.gitignore`. | **Portado** (ver `.gitignore` en `refactor`). |
| `74ca1eb` — `Merge hotfix errorProveedores: tarifa proveedor en cierre` y `8fec196` — `fix(tarifas): cierre de op con tarifa vigente de chofer/proveedor` | Al actualizar la tarifa especial de un proveedor no se actualizaba la referencia de sus choferes ni sus tarifas, lo que afectaba la obtención de la tarifa en el cálculo del cierre. | **No aplica.** Son defectos del modelo viejo de tarifas y de cálculo. El modelo nuevo reescribió la resolución completa (`RefTarifaHabilitada`, `TarifaEspecial` como patch, `ResolucionTarifaOpService`), así que no se reproducen. |

### Checklist — migración de Tarifas a Vantruck
Después del backup completo y de deployar este código en `pf-logistics`:
1. Reglas: `tarifas`, `tarifasEspeciales` ('tarifas') y `registrosOpEventuales`
   ('informesOp'; sin esta, `user` no puede cerrar una eventual).
2. Categorías de vehículo contra la General: **auditado** (2026-12-21). Los 148 vehículos usan
   **32 nombres distintos para las 7 categorías** de la General: sólo 1 coincide exacto y 2
   difieren en mayúsculas o espacios. **El `catOrden` coincide siempre** con el `orden` de la
   categoría de la General. Corregir los vehículos es entonces normalizar el `nombre` tomándolo
   de la General por `catOrden`, con `catOrden` intacto, antes de cargar Especiales de
   chofer/proveedor.
3. Entidades: las migra H1 (`/migracion`, runbook 4.3) con sus `tarifasHabilitadas` en la misma
   escritura; `migrar<Entidad>()` y `migrarTarifasHabilitadas()` son de demo y no se usan.
   Cada entidad migra con un solo nivel (RD21 del runbook): no hay niveles para revisar a mano, y
   la multiplicidad se habilita después del corte.
4. Tarifas: **las carga H4** (`HerramientaTarifasService`, en `/migracion`; corrida sobre la copia el 2026-12-25;
   RD23 y 4.7 del runbook), después de H1 y antes de H5. Reejecutable hasta que corra H5. Funde los
   tres lados de la General en un linaje (una versión por fecha en que cambió alguno), arma un
   linaje por entidad y alcance en las Especiales y uno por cliente en las Personalizadas, y deja
   en `_backup_mapeoTarifas` en qué versión nueva quedó cada `idTarifa` viejo.
   **Una Especial es un parche (RD26):** las categorías que el alta vieja completó con 0 no se cargan,
   salvo que toda la versión esté en 0 o que esa tenga adicional por km. Con sólo el nivel especial, un
   vehículo de una categoría quitada queda sin tarifa, a propósito: no "arreglarlo" cambiando los niveles
   habilitados. Una operación vieja que la usaba queda con la referencia en la General (RD24,
   `sinCategoria`) y sus valores congelados. Lo que hay que ver con el usuario después del switch está
   en la Fase 5 del runbook.
   H4 no convive con
   tarifas cargadas desde la app: hasta que corra, no cargar ni editar ninguna en el destino.
   Las tarifas migradas conservan el `orden` viejo de las categorías (1 a 7), que es el `catOrden`
   de los vehículos, y "Editar" lo conserva (skill `modulo-tarifas`, "El orden es identidad").
   No dar de baja la General para cargar otra: una sin versión anterior numera desde 0.
   **Volumen** (historial más vigente, por familia): General de chofer 9 versiones, de cliente
   10 y de proveedor 6 (cada una un solo linaje); Especial de cliente 21 en 5 entidades, de
   chofer 13 en 6, de proveedor 5 en 3; Personalizada 26 en 7 clientes. Todas las `fecha` de
   tarifas son `YYYY-MM-DD`.
   **El `vigenciaDesde` sale de `idTarifa`, no de `fecha`:** es el día, en hora de Argentina, del
   instante que guarda `idTarifa`. `idTarifa` es una marca de tiempo en las 90 versiones (77 en
   milisegundos; 13 de la Personalizada, en milisegundos con 1 o 2 dígitos pegados al final: el
   instante son los 13 primeros), y crear una tarifa desplazaba a la vigente, así que el
   instante de creación es el comienzo de la versión. `fecha` no sirve: se guardó con
   `toISOString()` (día UTC, así que una carga después de las 21:00 quedó con el día
   siguiente), y en la Personalizada 10 versiones del historial tienen la `fecha` del
   reemplazo en vez de la de su creación (medido el 2026-12-22). **Versiones del mismo día
   dentro de una entidad,** que la guarda de fecha no acepta: con el instante quedan **5**: una en
   la General de chofer, que encontró la simulación de H4 (M5-2 no la había visto), y 4 a
   entre 4 minutos y 3 horas de distancia (1 en la General de cliente, 2 en la Especial de
   proveedor —una son las dos vigentes duplicadas— y 1 en la Personalizada); las otras 4 que
   aparecían leyendo `fecha`, todas de la Personalizada, eran el artefacto del reemplazo. En
   las 5 se carga la posterior por `idTarifa` y se descarta la anterior: es una carga con error
   y su corrección, no dos precios. Ninguna operación referencia ninguna de las 4 anteriores que midió M5-2.
   **Pendiente con Vantruck antes del corte:** una Personalizada vigente tiene un `aCobrar` en `null` y
   H4 bloquea hasta que el usuario lo complete en la app actual (4.7 del runbook).
   **766 operaciones guardan una Personalizada que en su fecha ya estaba reemplazada.** Lo midió
   M11 (2026-12-25): de las 746 comparables, ninguna usó el precio de la registrada y no el de la
   vigente. El puntero de la ficha quedó desactualizado y el precio fue el vigente. Por eso la
   referencia de cada operación sale de RD24 (`resolverReferencia`, `mapeo-tarifas.util.ts`): la
   registrada si todavía valía en la fecha (el día de su reemplazo ya no), y si no, la que regía
   ese día.
   **Las Especiales viejas llevan `idCliente` además del id de su entidad** (`idChofer`,
   `idCliente` o `idProveedor`; el campo está en las 14 vigentes). En `main`, `idCliente === 0`
   es "vale para cualquier cliente" y un valor distinto la restringe a ese cliente
   (`ValoresOpService`). Se traducen a `AlcanceTarifa`: `idCliente === 0` →
   `{tipo:'entidad'}`; distinto de 0 → `{tipo:'entidadCliente', idCliente}`, con el
   `idCliente` resuelto al id de documento del cliente migrado.
5. Eventual → `registrosOpEventuales`. **Desde R14 del runbook (RD19) se arman desde las
   operaciones** (uno por operación eventual migrada y no abierta, con H5), no desde
   `tarifasEventuales`: de las 459 viejas, 12 apuntan a operaciones que no existen y 3
   `idOperacion` se repiten en 7 registros; sirven sólo para comparar valores. Si se reusa
   `TarifaMigrationService`, ANTES corregir su parseo de `fecha` (decisión D7 del frente Lazy loading +
   fechas): en `tarifasEventuales` de Vantruck `fecha` es un string 'YYYY-MM-DD' en las
   **459** (todas, de 2025-01-02 a 2026-12-15), y el código actual lo pasa por `Date` y lo
   deja un día antes; tomar el string tal cual. La corrección es necesaria para todos los
   registros, no para una parte.
   Revisar contra la fecha de su operación los 214 registros ya migrados en demo.
6. Operaciones: H5 (runbook, 4.8 y 4.8b), con entidades, vehículos y
   tarifas nuevos ya cargados: cada op vieja → `tarifaAplicada*` /
   `datosTarifaEventual` / `valoresNuevos` / `adExtra`, sin `valores`, `tarifaTipo`,
   `datosTarifaPersonalizada` ni `adExtraConcepto`. Recién después, Recálculo de
   `resumenesOp` (sin `valoresNuevos`, la op es un error y bloquea) y las comisiones, que las trae H10.
   **La `tarifaBase` no se copia, se convierte (RD28):** la app vieja la guardaba multiplicada al cerrar y
   los lectores del modelo nuevo la multiplican siempre.
   **Manda el importe que figura (RD29):** `aCobrar` y `aPagar` no se tocan; si las partes no los explican,
   H5 corrige las partes o el multiplicador. **Una tarifa base que no es la de su tarifa queda protegida de un
   recálculo (RD30),** esté el lado liquidado o no: como `tarifaBaseManual*` y, en una eventual, como su valor.
   **`tarifaAplicada*` sale de RD24** (runbook), con la correspondencia que deja H4 en
   `_backup_mapeoTarifas`: el nivel, del `tarifaTipo` de la operación; la versión, la del `idTarifa`
   que registró (`chofer.idTarifa`, `cliente.idTarifa`) si todavía valía en su fecha, y si no, la que
   regía ese día. **No sale siempre del `idTarifa` registrado:** M11 mostró que ese puntero podía estar
   desactualizado. Si la Especial no tiene la categoría del vehículo, va la General (RD26). La regla está
   escrita una sola vez, en `resolverReferencia` (`mapeo-tarifas.util.ts`), y H5 la usa. Las cifras de
   cobertura están en el runbook, 4.8, punto 6. Las eventuales van por `datosTarifaEventual`, sin
   referencia.
   **Después de H5 va H6** (runbook, 4.9 y 4.10), y recién entonces el Recálculo de resúmenes y H10 (4.11).
   **H10 migra las comisiones de venta desde `informesVenta` y `resumenVenta`; el Recálculo de comisiones no se
   ejecuta (RD34).** Necesita la correspondencia de los vendedores que deja H0 en `_backup_mapeoIds/vendedores`.
   Los dos corrieron el 2026-12-26 sobre la copia (resultados en el runbook, 4.11). H6 crea los InformeOp y las
   liquidaciones desde las operaciones migradas, y completa sus punteros. No lee el Excel de las facturadas
   (RD31): las marca H6b, que todavía no existe. La liquidación vigente que no cierra con sus operaciones lleva un
   renglón más, "Diferencia con el detalle del sistema anterior" (RD32): sin él, la primera edición movería el total.
7. Entidades: borrar `idTarifa` y `tarifaAsignada` (`deleteField`).
8. Al terminar, con backup: borrar las colecciones viejas de tarifas (7 vigentes, 7
   historiales y `tarifasEventuales`), sus mapeos en `firestore.rules`,
   `TarifaMigrationService` y su sección de `/migracion`, y los `_backup_*` de entidades que
   usa. `tarifasChofer`/`tarifasCliente`/`tarifasProveedor` (en singular, mapeadas en
   `legacySoloLectura`) **no existen en producción**: no hay nada que borrar, sólo sus mapeos.
   De las 16 colecciones de `legacySoloLectura` existen 13.

### Checklist — migración a Vantruck: frente Lazy loading + fechas
Después del backup completo y de deployar este código en `pf-logistics`:
1. **Cloud Functions:** deployar `verificarVencimientosDocumentacion` con la regla
   nueva (D1) y forzar una corrida. Recalcula el estado de todos los legajos y la
   colección `vencimientos`.
2. **Budget:** agregar a la configuración `vantruck` de `angular.json` el budget del
   inicial (aviso 2 MB, error 3 MB), y actualizar o quitar el de `production`
   (6 / 7 MB).
3. **Eventuales (D7):** ver "Checklist — migración de Tarifas a Vantruck", paso 5.
4. **Legajos (FL4):** ver "Deuda — migración a Vantruck: Choferes/Vehículos/Legajos"
   → fechas de vencimiento.
5. **Producción hoy (`main`, D10; revisado sin tocar):**
   - FV1: el Legajos viejo vence a las 21:00 del día anterior (estado calculado en el
     cliente con `new Date(fechaVto)`, umbral de 30 días);
   - FV2: "Últimos 12 meses" de Reportes da 11 meses los días 31.
   Los dos se corrigen solos con la migración (Vantruck pasa a correr este código). Al
   migrar, avisar al usuario que "por vencer" pasa de 30 a 45 días.
6. **Supabase:** decidir qué hacer con las facturas históricas (ver la skill
   `modulo-facturacion`, subsección "Deuda abierta — Facturación") y rotar las anon keys. En
   Firestore nada las referencia: ningún `resumenLiq` tiene `facturaVinculada` con valor y las
   colecciones `factura*` no tienen campo de vínculo, así que no hay nada que poblar. Qué
   archivos guarda Supabase no se midió.

### Checklist — migración a Vantruck: frente Ficha de entidad
Después del backup completo y de migrar `choferes` (incluida la papelera):
1. `/migracion` → "Fecha de nacimiento de choferes": H1 ya normaliza la fecha, así que se corre
   **sólo la simulación, como control** (runbook, 4.3, punto 6), y se corrigen a mano los que
   queden en "revisar" (editando el chofer). Las **118** `fechaNac` de producción ya son `YYYY-MM-DD`, así que la herramienta probablemente no
   tenga nada que normalizar: la simulación lo confirma. Lo que sí hay son valores de relleno
   (el mínimo es `1111-01-01`), que no son un problema de formato: hay que decidir qué se hace
   con ellos.
2. Sin reglas ni índices nuevos: la ficha solo lee colecciones que ya están mapeadas.

### Checklist — migración a Vantruck: eliminación de la Papelera legado y del log viejo

El frente (2026-11-04, skills `subsistema-papelera` y `subsistema-log`) sacó la pantalla de la
Papelera legado y todo escritor de `logs`.

**Primera verificación del día del corte:** abrir `ajustes/registro` (`RegistroComponent`) en
Vantruck y confirmar que lista el histórico real de `logs` (**55.887** documentos en
producción). Motivo: en demo la colección `logs` está vacía, así que la pantalla sólo se probó
sin filas (abre y consulta sin errores de consola); el render con datos nunca se pudo
ejercitar antes de la promoción. **La pestaña "Registro" está comentada**: si no se le
devuelve antes (ítem de abajo), esta verificación sólo se ejecuta escribiendo la URL
`/ajustes/registro` a mano. Verificar también la columna Usuario: desde el frente remanente de
StorageService resuelve nombre por uid (`UsuariosConsultaService`), incluidas las entradas
escritas por un `dev`.

Antes del corte:

- **Colección `papelera` de `pf-logistics`: 364 documentos** (copia del 2026-12-21), en su
  mayoría operaciones según el relevamiento de Nico en la consola; en los últimos 2 meses hay
  4, todas operaciones. Las viejas no preocupan. Las recientes, si hacen falta, se resuelven
  generando la operación como nueva y dándola de baja a mano con el camino nuevo
  (`bajaOperacion`); las entidades (clientes, choferes, proveedores) son recreables. Los
  documentos quedan en Firestore: lo único que se perdió es poder restaurarlos desde la UI.
  **Decidido: es tema de la estrategia de migración, no bloquea nada antes.**
- **Devolverle a `RegistroComponent` su pestaña en Ajustes.** Es el histórico congelado del
  log viejo (colección `logs`), pero hoy sólo se llega por URL (`ajustes/registro`): en
  `AjustesControlComponent` la entrada `tab2` sigue en el array `tabs` y el bloque de la
  pestaña "Registro" del template está comentado.

## Deuda abierta — alinear región de Cloud Functions en `pf-logistics`/Vantruck

**Con la estrategia decidida (proyecto nuevo, RD12 del runbook), esta deuda no se paga:
desaparece.** Las funciones nacen en `southamerica-east1` en `vantruck-logistics`, y
`pf-logistics` no se toca. Lo que sigue queda como registro de por qué existía.

Al agregar `verificarVencimientosDocumentacion` (ver "Cloud Functions"), todo el
codebase de funciones se alineó a `southamerica-east1` vía `setGlobalOptions`. Esto
solo se deployó contra `demoapplog` (`--project demo`) hasta ahora. Cuando este mismo
frente (o cualquier deploy de funciones) se lleve a `pf-logistics`/Vantruck, las 5
funciones ya existentes ahí (`syncRoleClaim` + las 4 de `gestionUsuarios`, corriendo en
la región default) también van a requerir delete + recreate para adoptar la región
nueva — ahí sí es un corte real en producción (a diferencia de `demo`, sin ventana de
riesgo). Coordinar el momento del deploy con el desarrollador, en una franja que no
afecte operación real, y no asumir que puede hacerse en cualquier momento como en demo.

⚠️ **Hallazgo (sesión de diseño del frente Log, ago-2026): esta desalineación ya tenía
un bug real en el cliente, preexistente, sin relación con el frente de Log.** El SDK
cliente (`app.module.ts`, `provideFunctions(() => getFunctions())`) nunca leyó región
— quedó en el default `us-central1` desde siempre, mientras las funciones de gestión de
usuarios (`crearUsuario`/`editarUsuario`/`editarEmailUsuario`/`eliminarUsuario`) corren
en `southamerica-east1` en `demoapplog` desde que se hizo el realineamiento de arriba.
Efecto real: toda llamada `httpsCallable` a esas 4 funciones desde la app en `demo`
fallaba con 404/CORS (la URL que arma el SDK sin región explícita apunta a
`us-central1-demoapplog.cloudfunctions.net`, donde esas funciones no existen).
Confirmado el bug Y el fix con el emulador de Functions — a diferencia del emulador de
Firestore con Security Rules (que ignora reglas de acceso reales), el de Functions SÍ
reproduce esto: cada función se registra en una ruta HTTP con la región como parte del
path (`http://127.0.0.1:5001/{proyecto}/{region}/{nombre}`), así que pedir la región
equivocada falla ahí también (`functions/not-found`) — ver
`functions/test-functions-region.mjs`, 2/2 checks: sin región → `not-found`; con
`southamerica-east1` → la llamada llega y responde OK.

**Fix aplicado:** el SDK cliente ahora lee la región desde `environment.functionsRegion`
(`src/environments/environment.model.ts`, interfaz `Environment` compartida por los 3
environments — `functionsRegion` es opcional a propósito) —
`provideFunctions(() => getFunctions(undefined, environment.functionsRegion))` en
`app.module.ts`. `environment.ts`/`environment.prod.ts` (ambos apuntan a `demoapplog`):
`functionsRegion: 'southamerica-east1'`. `environment.vantruck.ts`: la propiedad queda
**ausente a propósito** (ni siquiera `undefined` explícito — directamente no declarada,
válido porque es opcional en `Environment`) hasta que la deuda de arriba se pague
(realineación de `pf-logistics` a `southamerica-east1`) — con `functionsRegion:
undefined`, `getFunctions(undefined, undefined)` cae al comportamiento actual sin
cambios, cero riesgo para Vantruck. **Al pagar esa deuda: agregar `functionsRegion:
'southamerica-east1'` a `environment.vantruck.ts`** (mismo valor que los otros dos) —
es el único paso que falta del lado cliente, todo lo demás ya está armado para leerlo.

## Deuda abierta — verificar bucket de Storage de `pf-logistics` antes de migrar a Vantruck

El mismo gap encontrado en demo (bucket de Storage nunca creado pese a que el SDK config
ya reporta un `storageBucket` válido) puede repetirse en `pf-logistics`/Vantruck — un
nombre correcto en `environment.vantruck.ts` NO es evidencia de que el bucket realmente
exista. Antes de que Legajos (o cualquier otro módulo que use `StorageArchivosService`)
llegue a producción: confirmar que el bucket existe de verdad (no solo por el nombre en
config), que tiene CORS configurado para los dominios reales de Vantruck, y que
`storage.rules` está desplegado ahí — mismas tres piezas verificadas en demo, ver
la skill `modulo-legajos` para el detalle completo de por qué las tres son necesarias
por separado. Aprovechar para confirmar también que la región del bucket de demo
(`SOUTHAMERICA-EAST1`, elegida sin una referencia real al momento de crearlo) coincide
con la de `pf-logistics` — si no coincide, no es un bloqueante pero vale la pena
saberlo antes de migrar.

## Deuda abierta — migración a Vantruck: Choferes/Vehículos/Legajos

Detectado durante el chequeo de datos del frente de refactor de Legajos (Bloque 3.5,
Agosto 2026), al cruzar `choferes` vs `legajos` en `demoapplog`: los legajos con
`idChofer` en esquema legacy (numérico, ej. `1737721846747`) no matchean contra los
choferes de demo, que ya tienen IDs de Firestore (ej. `0Uf2a9vefe875nscHT0t`).

**Cómo es en producción** (medido el 2026-12-21 sobre la copia de `pf-logistics`):

- **No hay colección `vehiculos`.** Los vehículos son el array `vehiculo[]` dentro del
  documento de cada chofer: 118 choferes, **148** vehículos, **129** dominios distintos,
  ningún chofer sin vehículo. **Los proveedores no tienen vehículos:** el campo no existe en
  ninguno de los 29. La migración crea `vehiculos` explotando ese array, sin unicidad global
  de `dominio` (11 dominios están en más de un chofer, y 1 está dos veces en el mismo
  chofer). El vehículo de un chofer de proveedor pertenece al proveedor (`asignadoA.tipo ===
  'proveedor'`, invariante de `docs/disenos/no-disponibilidad.md`). **Es un documento por
  elemento, sin deduplicar** (RD17 del runbook, R14; corrige lo que decía R13): las únicas 2
  repeticiones dentro del mismo dueño difieren en marca, modelo y `tipoCombustible`, y los 11
  dominios repetidos son todos de dueños distintos. Son 148 documentos más los de los 6
  choferes recreados (abajo). Los ids de los vehículos son **derivados** del id de documento
  del chofer y de la posición en `vehiculo[]` (`idVehiculo` en
  `servicios/migracion-vantruck/ids-derivados.util.ts`), no del dominio ni
  `doc(vehiculosRef)` al azar como hace hoy `ChoferMigrationService`: el import se repite en
  cada ensayo.
- **Cada documento viejo lleva su id numérico al lado de su id de Firestore:** `idChofer` en
  los 118 choferes, `idCliente` en los 65 clientes, `idProveedor` en los 29 proveedores e
  `idLegajo` en los 126 legajos. El mapeo id numérico → id de documento sale de la propia
  colección, sin cruce por otro campo. Hay que armarlo **antes** de quitar esos campos de los
  documentos (ver "Campo `idXxx`", abajo).
- **El único cruce real entre colecciones es `legajos.idChofer` → `choferes.idChofer`,
  numérico y exacto:** de 126 legajos, 118 cruzan uno a uno con los 118 choferes, **8** son
  huérfanos (su `idChofer` no está en `choferes`), ningún chofer tiene dos legajos y ninguno
  queda sin legajo. **6 de los 8 huérfanos son de choferes borrados** a los que todavía
  apuntan 131 operaciones, 58 `resumenLiq` y 15 `tarifasEventuales` (M10-A): se recrean como
  inactivos (`activo: false`, `visible: false`) desde el snapshot de su operación más reciente,
  con id `mig_chofer_<idChofer>`, y su legajo se engancha; los otros 2 legajos no se migran
  (RD16 del runbook). `noOperativo` no se migra: las que
  siguen vigentes (hoy 2 de 74) se cargan a mano con el formulario (RD22; runbook, 4.6). Los choferes
  llevan además `idProveedor` numérico (los 118), que es lo que los ata a su proveedor.
- **El CUIT no sirve de cruce:** no es único (2 valores repetidos entre 4 choferes, y 19 CUIT
  que son chofer y proveedor a la vez).

**Secuencia:**
1. Backup de las colecciones involucradas (`choferes`, `legajos`, `proveedores`), como todo
   backup de migración del proyecto.
2. Armar el mapeo id numérico → id de documento de choferes, proveedores y clientes: lo hace
   H0 (`HerramientaMapeoService`, en `/migracion`) y lo guarda en la base, en
   `_backup_mapeoIds`; las herramientas siguientes lo leen con `MapeoIdsService` (RD10). Corrió
   el 2026-12-25 sobre la copia completa, con 0 bloqueos (cifras en el runbook, 4.3).
3. **Lo hace H1** (`HerramientaEntidadesService`, corrida el 2026-12-25 sobre la copia; no reejecutable; lógica
   en `h1-entidades.util.ts`), junto con clientes, proveedores, vendedores y comisiones, en una
   sola escritura atómica. Migra `choferes` (cada uno conserva su id de documento) y explota
   su `vehiculo[]` en documentos de `vehiculos`, con dueño proveedor para los choferes de
   proveedor, uno por elemento e id derivado (ver arriba; runbook, 4.3). Recrea los 6
   choferes borrados con sus vehículos.
4. **Lo hacen H9 y después H2** (runbook, 4.5; corridas el 2026-12-25 sobre la
   copia, con el resultado ahí). H9
   (`HerramientaArchivosService`, reejecutable) copia los archivos de `imagenes[]` de
   `res.cloudinary.com` a Storage (RD20) y anota cada uno en `_backup_archivosLegajos`. H2
   (`HerramientaLegajosService`, no reejecutable) reescribe `legajos` con el chofer del mapeo del
   paso 2 y las URL de esa tabla, y crea las categorías de documentación que falten. Descarta, con aviso, una entrada sin
   título, sin imágenes y sin fecha; sin título y con algún dato, bloquea. 6 de los 8
   huérfanos se enganchan a los choferes recreados, no visibles; los otros 2 se eliminan del
   destino. La vista previa ya reconoce las URL de Storage (`tipoArchivoDeUrl`).
5. **Las operaciones abiertas dependen en vivo de estos choferes.** El cálculo de sus valores
   lee la `contratacion` del chofer por `op.chofer.id`. Antes de cerrar cualquier operación
   (también desde el modal, no sólo con el lote), hacer el chequeo de "Restricción — operaciones abiertas al corte con `valoresNuevos` desfasado" →
   "Chequeo del día del corte".

**Fechas de vencimiento (FL4, frente Lazy loading + fechas):** `LegajoMigrationService`
convierte una `fechaVto` vieja en milisegundos con `toISOString()`. **En producción no hay
ninguna en milisegundos:** de las 269 entradas de documentación, 160 son `YYYY-MM-DD` (de
2024-12-19 a 2040-10-16) y 109 son `null`, todas con `sinVto` verdadero. H2 toma el
string tal cual, y una fecha inválida la bloquea. 67 de los 126 legajos no tienen documentación.

**Campo `idCliente` / `idChofer` / `idProveedor` guardado dentro del documento.** En
producción **todos** los documentos lo tienen, y **no** es el id de documento: es el id
numérico viejo (`idChofer` en 118 de 118 choferes, `idCliente` en 65 de 65 clientes,
`idProveedor` en 29 de 29 proveedores). Es la clave del mapeo de arriba, así que se quita en la
migración **después** de armar el mapeo, nunca antes. Aparte, 52 de los 118 choferes y 40 de
los 126 legajos llevan un campo `id` de texto. En demo, relevado el 2026-11-03, el caso era
otro: 1 de 61 choferes tenía `idChofer` igual a su id de documento, escrito por el viejo switch
de visibilidad (`StorageService.updateItem`), que persistía el objeto en memoria entero.

**No es deuda del modelo de datos de Legajos en sí** (ese frente ya resuelve el modelo
correcto hacia adelante) — es deuda del PROCESO de migración de datos legacy de
producción, que corre aparte y más adelante, cuando se aborde el traspaso completo a
Vantruck. Registrado acá para que no se pierda de vista al planificar ese proceso.

## Checklist — migración a Vantruck: frente vigencia de tarifas y recálculo

Diseño y registro: `docs/disenos/vigencia-de-tarifas-y-recalculo.md`.

1. **Antes de cargar o recalcular nada, consultar los linajes de `pf-logistics`** (la consulta
   A5 de la auditoría, `docs/auditorias/vigencia-de-tarifas-y-recalculo.md`): raíces,
   bifurcaciones (dos versiones con el mismo `versionAnteriorId`), versiones retrodatadas
   (con `vigenciaDesde` anterior a la de su anterior) y versiones de intervalo vacío. Un linaje
   bifurcado no tiene cabeza única y sus operaciones salen como `'linajeAmbiguo'`; uno
   retrodatado puede tener dos versiones vigentes en una fecha. Decidir cada caso a mano.
2. **La referencia de los InformeOp:** sobre los datos migrados, confirmar que el
   `datosOperacion.tarifaAplicada` de cada InformeOp no anulado coincide con la
   `tarifaAplicada*` del lado correspondiente de su operación (`tarifaAplicadaCliente` para el
   InformeOp del cliente, `tarifaAplicadaChofer` para el de chofer o proveedor). La edición de
   un InformeOp y el recálculo toman la referencia de la operación, no del InformeOp. H6 lo comprueba en su
   verificación. En demo
   coinciden los 6686 (2026-11-19) y ningún camino del código cambia la referencia de una
   cerrada. **Si alguno difiere, entender por qué antes de editarlo o recalcularlo:** cualquiera
   de los dos gestos le reescribiría la referencia del InformeOp con la de la operación.
3. **Las abiertas desfasadas por una General al corte:** si se carga una General con vigencia
   retroactiva, el recálculo por vigencia ("Operaciones desalineadas" en la pantalla de la
   tarifa) es la herramienta para alinear las operaciones existentes. No corrige un
   `valoresNuevos` desfasado con la referencia correcta (ver "Restricción — operaciones
   abiertas al corte" arriba).
4. **La primera corrida real del recálculo:** `TAMANIO_TANDA` = 100 salió de una medición sobre
   la conexión de Nico contra demo (punto 4 de la spec: 100 cerradas, unos 50 s; el peor caso
   queda en el límite de dos minutos). En la primera corrida en producción, mirar el tiempo por
   operación; si una tanda de cerradas pasa de dos minutos, bajar la constante a 50.

## Checklist — migración a Vantruck: frente comprobantes y pagos a proveedores externos

Diseño y registro: `docs/disenos/comprobantes-y-pagos-a-proveedores-externos.md`. Detalle del
módulo: skill `modulo-finanzas` (proveedores externos, comprobantes externos, pagos y el informe
por categoría). Va **después** del checklist de Finanzas de esa skill: los pagos son
`movimientosFin`, que se deploya ahí.

1. **Reglas.** Las `firestore.rules` que se deployen el día del corte tienen que llevar en
   `moduloDe()` las tres colecciones del frente: `categoriasComprobante`,
   `proveedoresExternos` y `comprobantesExternos`, las tres → `'finanzas'`. Sin la entrada,
   la colección queda denegada para los cinco roles, `dev` incluido. Verificación contra el
   emulador: `functions/test-categorias-comprobante-rules.mjs`,
   `test-proveedores-externos-rules.mjs` y `test-comprobantes-externos-rules.mjs`.
   **No hay funciones nuevas ni índices nuevos:** `functions/src` no nombra ninguna de las tres,
   y sus lecturas son todas sobre un solo campo (`periodo` por rango,
   `valoresFinancieros.saldo > 0`, `entidad.id ==`), que Firestore indexa solo.
   `firestore.indexes.json` no cambió por este frente.
2. **No hay nada que migrar.** Las tres colecciones nacen vacías en Vantruck. No existe ninguna
   colección vieja equivalente, así que no hay traducción de datos ni mapeo de ids: no
   buscarlos.
3. **Son dos cargas, no una, y las separa el saldo, no la fecha.** El porqué está en la spec,
   "La carga: dos cargas, no una".
   - **Pendientes** (con saldo): **todos, cualquiera sea su fecha, incluso los anteriores al
     corte.** Van **el día del corte, antes de que la app se use** (punto 4). Para este grupo la
     fecha de corte no es un límite: una factura impaga de hace ocho meses entra.
   - **Pagados** (la historia, saldo cero): van **después de salir en vivo, de a tandas**
     (punto 5). No mueven ninguna cuenta ni la antigüedad: sólo alimentan el informe por
     categoría.
4. **El día del corte, en este orden** (cada paso referencia al anterior):
   1. **Las categorías** (botón "Categorías" de Proveedores externos o de Comprobantes
      externos). La semilla propuesta está en §9 de la spec.
   2. **Los proveedores externos**, con su razón social y CUIT reales: un proveedor lleva una
      categoría por defecto.
   3. **Los comprobantes pendientes**, con sus fechas reales (`fecha`, `periodo`,
      `vencimiento`). Un pendiente que lleva vehículo (PE-15) necesita el vehículo ya migrado:
      esos van después de la migración conjunta de Choferes / Vehículos / Legajos del mismo
      corte ("Deuda abierta — migración a Vantruck: Choferes/Vehículos/Legajos", arriba).

   **Nada más.** Ni historia ni carga masiva: si los pendientes son pocos se cargan a mano, y la
   carga masiva (B9 de la spec, que hoy no existe) no hace falta para el corte.

   La apertura de este frente es más simple que la de los informes. Un comprobante externo
   **es** el documento de la deuda: no hace falta ningún ajuste de `'apertura'` ni el documento
   `'saldoInicial'`, que son para los `InformeLiq` (checklist de Finanzas, punto 4, y
   "Restricción — saldos de apertura de Finanzas", arriba). Un comprobante con un pago parcial
   anterior al corte se carga entero, con su bloque fiscal real, y el pago se registra como pago
   con su fecha real: cargarlo por el remanente rompería el invariante
   `neto + impuestos = total`.
5. **Después del corte: la historia pagada, de a tandas.**
   1. **Antes de elegir hasta qué fecha, medir el Excel.** El piso real lo pone la calidad del
      dato, no la fecha que se elija: un comprobante sin punto de venta y número no satisface
      la clave de unicidad de cinco partes. Ver hasta dónde las filas vienen completas y
      recién ahí comprometer una fecha.
   2. **Cada comprobante, con su pago.** El comprobante con su bloque fiscal real y su pago con
      su fecha real, de modo que quede en saldo cero; sin el pago figuraría como deuda abierta.
   3. **Las categorías y los proveedores que sólo aparecen en la historia** se dan de alta
      antes de sus comprobantes, como en el punto 4.
   4. **A mano o con la carga masiva**, según el volumen: si la historia son cientos de filas,
      B9 se justifica acá, sin fecha encima.
   5. **El vehículo ya está resuelto:** después del corte la migración de Choferes / Vehículos /
      Legajos ya se hizo, así que la dependencia se cumple sola; es una razón más para que la
      historia vaya después. **Si alguien decide cargar historia antes del corte,** los
      comprobantes con vehículo tienen que ir después de esa migración.
6. **Lo que es sólo de demo y no viaja:**
   - las entradas de `LimpiezaDemoService` (desde B8 vacía `comprobantesExternos` junto con
     `movimientosFin`; la guarda de `projectId` la deja inerte fuera de demo);
   - el campo `idsDocumentos` inerte de los movimientos anteriores a B6 (skill
     `modulo-finanzas`). En Vantruck `movimientosFin` nace con el código actual y no existe
     ninguno, así que ese punto se cierra solo.

## Checklist — migración a Vantruck: frente compensaciones fuera de las liquidaciones

Diseño y registro: `docs/disenos/compensaciones-fuera-de-liquidacion.md`. Relevamiento:
`docs/auditorias/compensaciones-fuera-de-liquidacion.md`.

1. **No hay nada que deployar ni que migrar por este frente.** No toca `firestore.rules`
   (no hay validación de campos sobre `informesLiq` ni `movimientosFin`, sólo el mapeo de
   `moduloDe()` a `'finanzas'`), no toca `firestore.indexes.json` y ninguna Cloud Function
   nombra liquidaciones. La compensación **no existe en `main`**, así que no hay dato viejo que
   traducir ni mapeo de ids que buscar. Dato para quien diseñe la apertura: el `InformeLiq`
   queda pre-fiscal, con un solo importe (`total`), que es la base imponible — el IVA se
   resuelve del lado de la factura (CF-3 de la spec).
2. **Lo que sí hay que hacer el día del corte es decirle al usuario cuál es el camino nuevo.**
   Con el código nuevo pierde el renglón de ajuste como forma de descontar un anticipo, y
   **F23 sólo avisa, no bloquea** (CF-10), así que el camino viejo sigue físicamente
   disponible. El camino nuevo, en tres pasos: registrar el anticipo en Finanzas (pago con
   concepto `anticipo` o `prestamo`, sin imputar), emitir y facturar la liquidación por su
   total, e imputar el anticipo con **Imputar saldo** cuando se paga la factura, sobre el
   informe en `'facturado'`.
3. **Riesgo si no se dice:** el doble descuento. El ajuste baja el `total` de la liquidación y
   el anticipo queda además vivo con `sinImputar`, esperando una imputación que ya no
   corresponde. Es el mismo doble descuento de la restricción de apertura, pero producido
   después del corte y por costumbre del usuario, no por la carga de datos.
4. **La apertura de saldos tiene su propia restricción por esto:** ver "Restricción — los
   anticipos ya neteados en las liquidaciones históricas", arriba.

## Checklist — migración a Vantruck: frente tipos de factura

Diseño y registro: `docs/disenos/tipos-de-factura-y-validacion.md`. Relevamiento:
`docs/auditorias/tipos-de-factura-y-validacion.md`. Las restricciones de §9 de la spec se
agregan acá cuando se cierre el frente.

1. **CUIT que no pasan el módulo 11: contados, son 20** (2026-12-21, sobre la copia de
   `pf-logistics`, con el criterio de `cuitValido` de `shared/utils/datos-empresa.util.ts`):
   **17 choferes y 3 clientes**; proveedores y vendedores, ninguno. Uno de los 17 choferes ni
   siquiera tiene 11 dígitos. En choferes, clientes y proveedores el CUIT está en `cuit` (número);
   en vendedores, en `datosPersonales.cuit` (texto).
   - **Editar la entidad no se bloquea:** el dígito verificador del formulario de entidad se
     valida sólo con el control `dirty` (convención "Formularios" de CLAUDE.md), así que una
     entidad con un CUIT heredado inválido se sigue pudiendo editar mientras nadie lo toque.
   - **Crear un perfil de facturación con ese CUIT sí se bloquea:**
     `PerfilesFacturacionComponent.cuitConVerificador` valida siempre, sin la guarda de
     `dirty`.
   - Además, un CUIT inválido no matchea nunca contra un comprobante.

   Lo que queda por decidir es si esos 20 se limpian **antes del corte**. Dato para esa
   decisión: el CUIT no es único (2 valores repetidos entre 4 choferes), y hay 22 CUIT presentes
   en más de una colección (19 de ellos son chofer y proveedor a la vez).

## Checklist — migración a Vantruck: frente editarInformeOp

Diseño y registro: `docs/disenos/editar-informe-op-en-liquidacion.md`. Relevamiento:
`docs/auditorias/editar-informe-op-en-liquidacion.md`.

1. **No hay nada que deployar por este frente.** No toca `firestore.rules`, índices ni Cloud
   Functions: `InformeLiqService.editarInformeOp` pasó a `commitEnTransaccion` y escribe
   `estadoFinanciero`, las dos cosas en el cliente.
2. **Ningún `InformeLiq` puede entrar a Vantruck sin `estadoFinanciero`, o con uno desfasado**
   (EIL-9). `informesLiq` es del modelo de `refactor` (`main` liquida con `facturaCliente` /
   `facturaChofer`), así que en `pf-logistics` esos documentos los va a crear la propia
   migración, con la apertura de saldos o con lo que se decida para los impagos anteriores al
   corte ("Hipótesis sin verificar", arriba). La herramienta que los cargue tiene que escribir,
   en todo 'emitido' o 'facturado', `estadoFinanciero: estadoFinancieroDe(valoresFinancieros)`.
   H6 lo escribe así y lo verifica (runbook, 4.10); H6b, que pasa a 'facturado', tiene que hacer lo mismo.
   El código nuevo **tolera** un documento sin el campo en vez de asumirlo
   (`estadoFinancieroDe(vf, undefined)` deriva igual, y en un borrador el gesto no lo lee), pero
   eso sólo corrige el campo cuando un gesto lo vuelve a derivar, y un 'facturado' ya no se
   edita: sin el campo, o en `'cobrado'` con saldo positivo, no entra en la lista de abiertos
   de Finanzas y **no se puede cobrar**. Cómo
   pesa cada desfase: skill `modulo-finanzas`, "`estadoFinanciero` desfasado: dónde pesa".
3. **Verificación después de la carga:** ningún `informesLiq` en 'emitido' o 'facturado' sin
   `estadoFinanciero` o con un valor distinto de `estadoFinancieroDe(valoresFinancieros)`. Es
   sólo una verificación posterior: **`pf-logistics` no tiene la colección `informesLiq`**
   (inventario del 2026-12-21, 53 colecciones bajo `Vantruck/datos`), así que antes del corte
   no hay nada que contar. Tampoco existe `configuracion`.
4. **La medición en demo que proponía la deuda vieja ya no sirve.** El circuito de demo se
   limpió y se regeneró el 09/12/2026, así que todo lo que hay en demo lo escribió el código
   actual: no aporta datos sobre documentos viejos.
