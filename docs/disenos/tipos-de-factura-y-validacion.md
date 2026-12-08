# Tipos de factura para los InformeLiq — diseño

Fecha: 2026-12-06 · Rama: `refactor`

Relevamiento de origen: `docs/auditorias/tipos-de-factura-y-validacion.md`.
Frente anterior del que depende: `docs/disenos/compensaciones-fuera-de-liquidacion.md` (CF-3, CF-4).
Precedente del que toma el modelo fiscal: `docs/disenos/comprobantes-y-pagos-a-proveedores-externos.md`
(PE-3, PE-7, PE-11, §5.1, §5.2, §6.3).

---

## 1. Qué pide el cliente

Devolución 2 de su ronda sobre Finanzas: **poder asignar distintos tipos de factura a los
InformeLiq de las entidades** — Factura A, Factura C y también sin comprobante (en negro). Los
InformeLiq son todos sin IVA, y si corresponde IVA se determina **al vincular la factura**,
donde hay que poder elegir el tipo.

**Confirmado por el usuario (2026-12-05): "poder elegir el tipo" era para que una misma entidad
facture a veces A y a veces C.** El caso real es un proveedor que factura con dos razones
sociales distintas. Eso convierte la multiplicidad de razones sociales de dato de contexto en
parte del pedido, y es lo que decide que los perfiles de facturación entren a este frente y no
queden como un plus.

La devolución 4 (el atraso se cuenta a la fecha de la factura real) **ya está implementada** y
no necesita trabajo: `fechaBaseAntiguedad` (`cuentas-finanzas.util`) es
`factura?.fecha ?? fechaEmision ?? fechaCreacion`.

Lo estético de la cuenta —ver fecha, número y tipo del comprobante donde se referencia un
InformeLiq facturado— entra a este frente por caer sobre los mismos archivos (TF-19).

---

## 2. Lo que el relevamiento cambió

Tres hallazgos de la auditoría cambiaron el diseño respecto de la lectura inicial.

### (a) El IVA no se detiene en la validación: llega al saldo

`valoresFinancieros.total` es hoy la base, el saldo se deriva de él (`saldoDe`), y
`aplicarImporte` **rechaza un saldo negativo** (`"El importe X supera el saldo del
documento"`). Una liquidación facturada con una A tiene saldo = base, la contraparte paga
base + IVA, y **ese cobro se rechaza**. Hoy no pasa sólo porque todas las facturas A de demo
las fabrica el generador con `importe = valores.total`.

La auditoría encontró el mismo hecho desde el otro lado, sin nombrarlo así:
`documentosAbiertosDe` mezcla en la misma columna `total` el total con impuestos del
comprobante externo y el neto del InformeLiq.

### (b) Los números de R3 se leen al revés de lo que parecen

Medido en un worktree descartable: la unión discriminada da **14 errores en 6 archivos**; un
estado nuevo, **3**. Pero los 14 *son* el trabajo, enumerado por el compilador; los 3 lo
esconden. Todo lo que decide con `=== 'facturado'` compila sin aviso —`validarDocumentoImputable`,
`leerEmitido`, las listas de `observarPorEstado`, `documentosAbiertosDe`, el `sinFacturar` de
`armarMayor`—, así que un estado nuevo haría una liquidación sin comprobante **invisible para
Finanzas**: no cobrable, ausente de los imputables, y sin una sola queja del compilador.

La unión es el cambio seguro por ser el ruidoso. De ahí TF-8 y TF-9.

### (c) No hay red, y el testigo es falso

Cero specs sobre `InformeLiqService`, `factura-electronica.util`, la vinculación y
`documento-liq`, con 742 tests verdes y 9 advertencias de build. Y
`GeneradorCircuitoService.datosQr` arma el QR con `importe: liq.valores.total` y elige la letra
por `liq.tipo` (chofer → C, el resto → A), no por la condición fiscal: es hoy un escritor que
fabrica el supuesto que este frente viene a eliminar. De ahí TF-17 y TF-18.

---

## 3. Decisiones

### TF-1 — La elección vive en la vinculación, no en la emisión

La emisión (`InformeLiqService.crearNuevo`, `emitirBorrador`) es de Liquidación, y el InformeLiq
es pre-fiscal (CF-3). Escribir ahí el tipo metería un hecho fiscal en el documento inalterable y
en la única transición que CF-1 acaba de limpiar. La transición `emitido → facturado`
(`vincularFactura`) ya es donde entran los datos del comprobante: ahí va el gesto.

### TF-2 — El tipo lo declara el usuario y el QR lo confirma; ninguno es la única fuente

`DatosQrAfip.tipoCmp` es campo obligatorio del payload y `decodificarQrAfip` lo rechaza si
falta, así que el tipo llega con autoridad. Pero sin una expectativa declarada no hay nada que
validar. Entonces: el usuario declara (eligiendo el perfil, o el tipo directo si la entidad no
tiene perfiles), el QR es el hecho, y la diferencia se registra en un eje nuevo, **`tipoOk`**.
No bloquea, por D8.

Y la declaración se gana el lugar por un segundo motivo, que es el del precedente: **el tipo
decide qué pide el formulario** (`reglasIdentificacion(tipo)`, `modoAlicuota(tipo)`). Lo que la
declaración **no** hace es calcular el importe esperado (TF-4).

**La expectativa es sobre la letra, no sobre la clase de documento** (decidido en B5b). El tipo
esperado toma la **clase** del propio comprobante y sólo la **letra** del perfil: contra una nota
de crédito A de un monotributista, el esperado es nota de crédito C y no factura C. El perfil no
dice nada sobre si el papel es una factura o una nota, así que avisar una diferencia de clase que
nadie declaró sería ruido. Eso aísla el eje que `tipoOk` realmente valida, y la letra sigue sin
salir del QR.

El tipo esperado se deriva en este orden: la condición de IVA del perfil elegido; si la entidad no
tiene perfiles, su `condFiscal`; y si no hay ninguno de los dos, el del comprobante — y entonces
`tipoOk` da verdadero trivialmente, que es lo correcto por TF-21. **Es una preselección, no una
regla**: el usuario puede cambiarla.

### TF-3 — El tratamiento del IVA es propiedad del tipo, no de la entidad

Función pura `tratamientoIva(codigoAfip)` sobre `TIPOS_COMPROBANTE`:

| Tratamiento | Tipos | Qué significa | Bloque fiscal |
|---|---|---|---|
| `conIva` | A, B, M y sus variantes MiPyME | El comprobante trae IVA | Se declara |
| `sinIva` | C y variantes | No hay IVA | `[]` |
| `noAplica` | sin comprobante | No hay comprobante | `[]` |

La distinción entre IVA **discriminado** (A, M: el papel lo imprime renglón por renglón) e IVA
**incluido** (B: el total lo trae pero el papel no lo discrimina) sobrevive sólo como la
condición para que dispare el aviso de alícuota, que sólo tiene sentido cuando la alícuota está
impresa. No es un cuarto tratamiento.

**La B queda clasificada pero no se prueba.** Los selects de `condFiscal` dicen
`"Responsable Inscripto - Factura A"` y `"Monotributista - Factura C"`: están escritos desde la
óptica de lo que Vantruck **recibe**, correctos para chofer y proveedor. Para un **cliente**
monotributista Vantruck no emitiría una C sino una **B**, y eso depende de su propia condición
fiscal, que ya está en `DatosEmpresa.condicionIva`. **El usuario confirmó (2026-12-06) que no
tiene clientes monotributistas**, así que el caso no existe en su realidad: se clasifica igual
—es la misma función, y una B podría aparecer por error o por un cambio de condición de una
entidad— pero no se prueba.

El tratamiento decide si hay bloque fiscal que declarar. **No** cambia el invariante (TF-4): es
el mismo para los tres.

**El catálogo del proyecto estaba desviado de la tabla oficial, y B4b lo reconcilió** antes de que
B5 compare contra él. El problema lo destapó B4 al notar que no había familia M, que no es un caso
exótico: ese comprobante lo emite un responsable inscripto con observaciones fiscales en
operaciones con otros responsables inscriptos, así que un proveedor en esa situación no factura A.
`TIPOS_COMPROBANTE` tenía 42 entradas —no 51, que era el último código y no la cantidad— y varias
con la descripción equivocada, entre ellas el 51, que rotulaba una nota de crédito MiPyME sobre lo
que puede ser una factura real.

**La fuente es la tabla vigente de ARCA** (`TABLACOMPROBANTES.xls`, enlazada desde su página de
tablas de factura electrónica), 98 códigos, cotejada con el texto vigente de la RG 100/1998 ya
modificada por la RG 5764/2025, y con la constatación de comprobantes para la familia 51-54. Quedó
en 41 entradas. Lo corregido: el 22 es permiso de exportación simplificado y no compra de bienes
usados, que es el 30; la factura de crédito electrónica MiPyME vive en 201-203 (A), 206-208 (B) y
211-213 (C), no en 46-51; se retiraron los rangos 23-29, 31, 43-50, cuyas descripciones no
correspondían a esos códigos; y se completaron las etiquetas oficiales de 34-36 y 39-41.

**La familia 51-55 lleva una descripción doble a propósito**: desde la RG 5764/2025 la tabla
vigente ya no la llama "Factura M" sino "Factura A con leyenda «Operación sujeta a retención»",
con los mismos códigos, y la constatación de AFIP conserva las dos formas. Guardarlas juntas hace
que la etiqueta sea cierta tanto para un comprobante viejo como para uno nuevo. El tratamiento no
cambia —con IVA y discriminado— y `letraComprobante` lee la A porque la M va entre comillas, lo
que está comentado en el código.

Nota de método que este bloque dejó: las correcciones que se habían preparado en el chat salieron
de PDF de AFIP de varios años, y dos de ellas (la familia 51-55 y el código 50) quedaron
desactualizadas frente a la tabla vigente. Para una tabla de referencia externa, la fuente es el
documento actual del organismo, no una cita derivada.

**Un código que no está en el catálogo devuelve "sin decisión", no una clasificación** (B4). Una
etiqueta equivocada es peor que ninguna, porque el frente le muestra el tipo al usuario y compara
contra él.

**Y "sin decisión" ofrece el bloque fiscal igual, no lo esconde.** El catálogo quedó en 41 de los
98 códigos oficiales, así que hay comprobantes reales que caen en "sin decisión" — una
"Liquidación A" (63), por ejemplo, lleva IVA discriminado y no está. Si ese caso no ofreciera el
bloque fiscal, el usuario no podría declarar el IVA, `valoresFinancieros.total` quedaría en la
base y **la cuenta corriente quedaría corta por el IVA, en silencio**: exactamente lo que TF-6
viene a evitar. No saber las reglas de un comprobante no es lo mismo que saber que no lleva IVA.
Así que un código sin decisión ofrece el bloque, con el aviso de que el tipo no se reconoce, deja
`tipoOk` en verdadero por TF-21 y no bloquea la vinculación (D8).

Esto es preferible a completar el catálogo con los 98: el default correcto sobrevive a que ARCA
agregue códigos, y un catálogo completo no.

### TF-4 — `importeOk` deja de ser una igualdad y pasa a ser el invariante del precedente, con los términos invertidos

Hoy `validarFacturaContraInforme` hace `Math.abs(qr.importe - liq.valores.total) < 0.01`, y
`qr.importe` es el importe **total** del comprobante: para toda A da falso.

La aritmética `base × (1 + alícuota)` **no sirve**, y no es cuestión de tolerancia. Las tres
facturas reales de §5.1 del precedente lo prueban: el total de YPF es neto + IVA + percepción
IVA + percepción IIBB, y Pan American suma además ITC y CO2. Con una alícuota configurada,
`importeOk` no vuelve a servir: cambia de forma de estar mal.

El invariante que lo reemplaza:

```
base (del informe)  +  Σ impuestos (declarados)  =  importe (del comprobante)
```

Es el mismo de `ComprobanteExterno` (`sumaDeValores`, `rechazoTotales`), **con los términos
invertidos**: allá el usuario tipea los tres y el invariante caza el error de tipeo; acá dos
vienen de fuentes autorizadas y el invariante **determina** el tercero. Para `sinIva` y
`noAplica` los impuestos son `[]` y la identidad colapsa en la comparación de hoy: **la
validación actual pasa a ser el caso C de una regla general**, no una regla distinta.

Cuando no cierra no dice "no coincide": dice cuánto falta o cuánto sobra, con `cuadreTotales`,
para que el usuario encuentre el renglón. Sigue sin bloquear (D8).

**Consecuencia medida en B5a: la comparación queda más estricta.** El literal `< 0.01` se
reemplaza por `importesIguales` de `finanzas.util`, cuya tolerancia es de medio centavo. Una
diferencia de 0,009 que antes pasaba ahora se informa, y un centavo exacto falla en cualquier
monto —B1 había medido que el literal daba resultados distintos según el monto, por punto
flotante. Es visible para el usuario: vinculaciones que antes salían limpias pueden mostrar una
discrepancia. Se acepta, porque una diferencia de un centavo entre el comprobante y la base es una
discrepancia real que conviene ver, y porque el frente no gana precisión sino una sola
implementación de la tolerancia en todo el proyecto.

### TF-5 — No hay alícuota configurada en ninguna parte

La alícuota vive **por línea de impuesto**, porque una factura puede tener varias líneas de IVA
a distintas alícuotas (Bizers factura al 5 %). `ALICUOTAS_IVA` (`[0, 2.5, 5, 10.5, 21, 27]`) son
las opciones del select, y el control de que la elegida sea la que implica la aritmética es
`avisoAlicuotaIva`: compara el **cociente** `importe / base` contra el juego legal, no importes,
porque los proveedores calculan el IVA renglón por renglón. Aviso, nunca bloqueo, con el falso
positivo de la parte exenta ya documentado y aceptado en el precedente.

Consecuencia: la pregunta "qué pasa con las facturas ya vinculadas si la alícuota es
configurable" **no existe**, porque no hay nada configurado que pueda cambiar.

### TF-6 — `valoresFinancieros.total` pasa a ser el total facturado; `valores.total` sigue siendo la base

`valores.total` no se toca: sigue siendo la base imponible (CF-3) y `errorTotalLiq` sigue
operando sobre ella. `valoresFinancieros.total` pasa a ser **lo que la contraparte debe**, o sea
el total del comprobante. Coinciden para `sinIva` y `noAplica`; difieren por el bloque fiscal en
una A.

Lo escribe `vincularFactura` (que ya hace escritura parcial) y lo revierte `desvincularFactura`.
El saldo lo sigue solo, por derivación.

**No es inventar una forma:** en `ComprobanteExterno`, `ValoresFinancierosComprobante.total` ya
es el total **con** impuestos. Esto hace que los dos tipos de documento por fin digan lo mismo, y
arregla por el mismo camino la mezcla que la auditoría encontró en `documentosAbiertosDe`.

**Y el radio de impacto es mínimo, porque el proyecto ya estaba construido para esto.** Todo lo
financiero pasa por `valoresFinancieros` + `normalizarValoresFinancieros`: `saldoDe`,
`aplicarImporte`, `estadoFinancieroDe`, `documentoDeInforme`, `filaDeInforme`, `armarCuentas`,
`armarEvolucion`. Son una escritura y su reversión; **ningún lector cambia**.

**Lo que vincular y desvincular NO administran es `estadoFinanciero`** (decidido en B5a). Con el
bloque fiscal declarado, el saldo sigue siendo igual al total y el estado sigue siendo
`'pendiente'`, así que recalcularlo no cambia nada para un documento sano: haría falta base 0 con
un impuesto declarado, que no existe. Lo único que esa escritura producía era **reparar, de paso,
documentos con el estado viejo que deja `InformeLiqService.editarInformeOp`**, que reescribe
`valoresFinancieros.total` y `.saldo` sin tocar `estadoFinanciero`.

Esa reparación se saca a propósito, y es una decisión de responsabilidad, no una omisión: una
reparación escondida en un gesto ajeno deja el estado de los datos dependiendo de si alguien
vinculó una factura, no arregla ninguna de las liquidaciones que nunca reciben comprobante, y
enmascara la incidencia justo cuando conviene medirla. El hueco quedó registrado como deuda sobre
`editarInformeOp`, con sus dos direcciones y su consecuencia: un total que pasa de 0 a algo queda
`'cobrado'` con saldo y **no se puede cobrar**, porque no entra en
`FinanzasConsultaService.observarInformesAbiertos`. Un spec afirma la no-escritura, partiendo de un
informe con el estado viejo a propósito.

### TF-7 — El bloque fiscal se declara; el total no se tipea

Diferencia deliberada con el precedente, y queda escrita para que nadie los unifique por
parecerse: allá el total **se tipea** y es toda la razón de ser del invariante (PE-3); acá el
total **viene del comprobante** y la base viene del informe, así que lo único que el usuario
carga son las líneas de impuesto. Si carga mal una línea, el cuadre no cierra y lo dice.

En IVA incluido (B) el papel no discrimina el IVA, pero la factura la emitió Vantruck: el número
existe y se declara igual. Por eso el invariante es universal y el tratamiento sólo cambia el
formulario.

### TF-8 — `FacturaElectronicaLiq` pasa a ser `FacturaLiq`, unión discriminada por `origen`

Tres miembros: `'qr'`, `'manual'` y `'sinComprobante'`.

**La carga manual (D9) entra a este frente.** La unión se abre una sola vez y el segundo miembro
sale casi gratis. Y son **dos miembros distintos, no uno**: `'manual'` es la factura que existe en
papel con CAE, tipo, número y CUIT, sólo tipeados porque el QR no se pudo leer;
`'sinComprobante'` no tiene nada de eso. Meterlos juntos haría que `'manual'` signifique dos
cosas.

**D9 dejó de ser hipotética en la pasada manual de B5b.** La factura A de YPF, un comprobante
real, trae un QR con formato de AFIP cuyo payload tiene dos campos de trece
(`{"ver":1,"importe":28738.64}`): no cumple la especificación y no hay nada que arreglar del lado
del lector — se verificó que el PDF tiene un solo QR. Un emisor grande puede emitir un QR no
conforme, y entonces la única vía es tipear los datos.

**La validación de un comprobante cargado a mano es autodeclarada**, y eso hay que decirlo: el
tipo, el CUIT y el importe los escribe la misma persona que declara la expectativa, así que los
tres ejes miden consistencia interna y no concordancia con una fuente independiente. En un
`'qr'` el contraste lo pone AFIP; en un `'manual'` no lo pone nadie. Por eso el origen tiene que
verse donde se muestra la factura (B7), y no sólo guardarse.

Cuatro decisiones de la carga manual, tomadas en B6:

- **Los CUIT tipeados se normalizan y después se validan por módulo 11**, con el `cuitValido` de
  `datos-empresa.util` que ya usan los perfiles. El motivo por el que esa validación está diferida
  en los altas de entidad —más de un año de CUIT heredados que quedarían sin poder guardarse— no
  aplica acá, porque el dato se tipea fresco siempre. Y pesa al revés: este CUIT entra en la clave
  de unicidad, así que un dígito mal produce una clave fantasma y un `cuitOk` falso sobre un
  comprobante que sí coincide.
- **La normalización es lo que hace que una factura cargada a mano tenga la misma clave que daría
  su QR**, de modo que el índice la reconozca por los dos caminos y no se pueda vincular dos veces
  cambiando de método.
- **El PDF es obligatorio en la carga manual**, porque al camino se llega desde un PDF cuyo QR
  falló. Una factura que sólo existe en papel, nunca escaneada, no tiene vía hoy: queda como
  limitación conocida, no como "sin comprobante", que borraría el IVA.
- **La salida a la carga manual aparece en las cuatro ramas de falla del paso del QR** —PDF que no
  abre, PDF sin QR, QR ilegible y payload que no valida—, con un caso de spec por rama sobre
  `lecturaDelQr`, cuyo contrato es que toda falla devuelve `ok: false`. No aparece cuando el
  archivo no es un PDF o excede el tamaño (se rechaza antes, y la carga manual también lo subiría)
  ni ante una falla de red posterior a un QR válido, que no es una falla del QR.

Se discrimina por `origen` y no por un campo nuevo porque `facturaDesdeQr` ya escribe
`origen: 'qr'`: con un discriminante nuevo y obligatorio se fabrican errores artificiales en los
constructores y en los fixtures.

**El rename a `FacturaLiq` va en el mismo bloque.** El nombre tiene que dejar de decir
"electrónica" por el mismo motivo que `'facturado'` tiene que dejar de significar "tiene
factura" (TF-10) — y a diferencia del estado, un nombre de tipo no tiene datos persistidos
atrás: es gratis.

Costo medido: 14 errores en 6 archivos — `factura-electronica.util` (las firmas `Pick<…>` de
`claveComprobante` y `numeroComprobante`), `informe-liq.service` (`desvincularFactura`),
`facturacion-facturados.component` (`comprobante`), `informe-liq-nuevo-detalle.component`
(getter `textoComprobante`), `documento-liq.util` (`subtitulos`), y 3 de template en el detalle,
que **sólo aparecen después de resolver los de TypeScript**.

**Lo que el compilador no marca, y es la lista de trabajo real:** todo lector de `fecha`,
`importe` o `validacion` compila igual, porque son de la base común —`fechaBaseAntiguedad`,
`armarHistoriaComprobante`, `armarImputacion`, `armarEvolucion`,
`observarFacturadosPorFechaFactura`, `textoValidacion`, `discrepanciasFactura`—, y tampoco marca
que el índice de unicidad depende de que exista una clave.

### TF-9 — "Sin comprobante" es un `'facturado'`, no un estado nuevo

Por §2(b): un estado nuevo compila casi limpio, y eso es el peligro y no la ventaja. Y
`'facturado'` es la puerta de Finanzas (`validarDocumentoImputable`), que es justo lo que una
liquidación sin comprobante necesita: igual hay que cobrarla o pagarla.

Dejarla en `'emitido'` no sirve: `documentosAbiertosDe` filtra `'facturado'`, así que el cobro no
se podría registrar. Y abrir la puerta a `'emitido'` ya quedó descartado por la respuesta 3 del
usuario en el frente anterior ("no se toca `validarDocumentoImputable`").

### TF-10 — `'facturado'` se redefine: "cerrado para Finanzas", no "tiene factura"

Es el precio de TF-9 y se dice en voz alta. Es una redefinición en la skill
`modulo-facturacion`, no una migración de datos; la alternativa —un nombre que no mienta— es un
rename por todo el árbol, más caro que la semántica.

**La guarda de `desvincularFactura` ("facturado pero no tiene factura") sigue siendo válida**,
porque el miembro sin comprobante es un registro no nulo, no una ausencia. Eso lo decide la
guarda que ya está en el código, no esta spec.

El lugar donde esta redefinición tiene que quedar escrita para el usuario es el glosario de
Finanzas, que está en pausa (§6).

### TF-11 — El miembro sin comprobante lleva `fecha`, igual a `fechaEmision`, congelada al vincular

**Decisión del usuario (2026-12-05): sin comprobante, la antigüedad se cuenta desde la
emisión.** La antigüedad eso ya lo hace sola, por el fallback de `fechaBaseAntiguedad`.

**Pero `FinanzasConsultaService.observarFacturadosPorFechaFactura` consulta por rango sobre
`'factura.fecha'` en Firestore**, y un documento sin ese campo no matchea un rango sobre ese
campo: quedaría afuera de la consulta en silencio, y con él fuera de `armarEvolucion`.

Entonces la decisión del usuario se implementa como **valor denormalizado y no como ausencia**:
el miembro lleva su `fecha`, igual a `fechaEmision`. Así `factura?.fecha ?? fechaEmision`
devuelve lo mismo por la primera rama, la consulta sigue trayéndolo y nada aguas abajo cambia.

### TF-12 — Perfiles de facturación: array en la entidad, identidad por CUIT

Array en `Cliente`, `Chofer` y `Proveedor`, como `tarifasHabilitadas`, `contactos` y
`comisionesVenta`.

**El motivo decisivo es el costo:** una colección nueva paga el impuesto de cuatro archivos que
documenta CLAUDE.md —`moduloDe()` en `firestore.rules`, las reglas, el fixture
`matriz-esperada.json` y `PermisosService.matrizBase`— más su test contra el emulador y un deploy
de reglas. Un array no paga ninguno. Para un puñado de razones sociales por entidad no hay
discusión.

La identidad del perfil es el **CUIT**, porque es lo que valida y porque **el QR no trae la razón
social**: `DatosQrAfip` tiene `cuit`, `nroDocRec`, `ptoVta`, `tipoCmp`, `nroCmp`, `importe`,
`fecha` y `codAut`, y ningún nombre. La razón social es la etiqueta humana que el usuario tipea
una vez.

**El chofer de proveedor lleva el array igual, y sin `| null`** (decidido en B3). El lado chofer
de una operación se liquida al chofer o al proveedor según la operación, no según el chofer
(`InformeOpFactoryService.resolverEntidad`), y la `contratacion` del chofer se resuelve viva por
id y cambia: un chofer de proveedor puede pasar a directo. Ocultar el editor esconde un campo que
después puede hacer falta, y un `| null` al estilo de `tarifasHabilitadas` obliga a manejar tres
estados para un caso que no produce comportamiento. La diferencia con `tarifasHabilitadas` es que
ahí el `null` es portante —la resolución pasa por
`ProveedorService.resolverTarifasHabilitadasChofer`—, y acá un array que nadie lee para ese
chofer no cuesta ni una rama. El modal de B5 lee los perfiles de la entidad a la que apunta el
informe, sin caso especial.

### TF-13 — El perfil no bloquea nunca, y se llena desde la vinculación

La factura es el documento autorizado: el QR trae el CUIT y el tipo. Así que **el perfil no es
precondición de vincular: es producto de vincular.** Al vincular una factura cuyo CUIT no está en
ningún perfil de la entidad, el modal **ofrece agregarlo**, en la misma confirmación que ya existe
para las discrepancias.

Lo que hace esto seguro es PE-11: **la factura congela siempre el CUIT que dice el comprobante,
haya perfil o no** (TF-15). Los datos de la factura no dependen de que el perfil exista.

Consecuencia, y es la correcta: **`cuitOk` y `tipoOk` valen desde la segunda factura de esa razón
social.** La primera vez no hay nada contra qué validar, y no debería haberlo: la app recién se
está enterando de que esa razón social existe. Con cero perfiles, `cuitOk` degrada al
comportamiento de hoy (contra `entidad.cuit`), con la excepción de TF-21.

El camino manual queda abierto: el perfil también se crea y se edita desde la entidad. Es el
principio del proyecto de que automatizar no cierra el camino manual.

**La unicidad del CUIT es por entidad, no global** (planteado en B3). Dos entidades distintas
pueden tener un perfil con el mismo CUIT, y es un caso legítimo: una misma persona jurídica puede
ser cliente y proveedor a la vez. Una unicidad global lo rompería y no compraría nada, porque
`cuitOk` compara contra los perfiles de la entidad del informe y el informe ya dice cuál es.
**Restricción para B5: la comparación mira los perfiles de la entidad del informe y nunca hace
una búsqueda global.** El riesgo que queda —la misma empresa cargada dos veces como dos
entidades— ya existe hoy con el campo `cuit` de la entidad, no lo agrava el perfil, y su arreglo
(avisar cuando dos entidades comparten CUIT) es un frente propio que toca los tres altas.

### TF-14 — El perfil lo escribe el servicio de la entidad, en un gesto aparte; el modal resuelve los perfiles

**Dos gestos, no una transacción.** El perfil lo escribe `ClienteService` / `ChoferService` /
`ProveedorService`; la vinculación la escribe `InformeLiqService`. Cada uno dueño de lo suyo, por
la regla de ownership por entidad primaria.

**No hace falta atomicidad, y se justifica por las dos fallas posibles:** perfil creado y
vinculación fallida deja un perfil correcto (esa razón social sí le factura a esa entidad);
vinculación hecha sin perfil deja la factura con el CUIT del comprobante congelado igual. Las dos
son benignas. Meter el perfil dentro de la transacción de Facturación sólo compraría una
dependencia cruzada y un olor de ownership.

**Los perfiles los resuelve el modal**, con el getter síncrono del servicio de la entidad (patrón
puente: quien llama resuelve las entidades y las pasa resueltas), porque
`InformeLiqNuevo.entidad` es el snapshot congelado en el alta de la operación y los perfiles están
en la entidad viva. Así `InformeLiqService` no gana ninguna dependencia nueva: recibe la
declaración ya resuelta y la revalida en su transacción con el informe fresco, como hace hoy con
la validación del QR.

**Nota de permisos, verificada en B5b y sin efecto hoy.** La oferta de crear el perfil se gatea por
el permiso de la entidad, que es correcto en sustancia porque la escritura va a la entidad. Pero ese
`ModuloPermiso` mapea a `entidades` mientras el modal que lo contiene se gatea por `facturacion`,
que mapea a `finanzas`: dos módulos de reglas con juegos de roles distintos. Hoy no hay efecto
visible porque a vincular una factura sólo llegan `dev` y `admin` —`user` no tiene `crear` ni
`editar` en `finanzas`— y los dos tienen `entidades.editar`. Es un caso más de la familia que el
comentario de `PermisosService` ya advierte: coinciden en valor para las acciones que se consultan,
pero por coincidencia y no por diseño.

### TF-15 — La factura congela el perfil con el que se facturó (PE-11)

`razonSocial`, `cuit` y `condicionIva` del perfil elegido, congelados en la factura. No se vuelven
a leer de la entidad: son los del comprobante, que pueden no ser los que la entidad tiene hoy. Si
el perfil se borra después, la factura conserva su historia.

### TF-16 — `condFiscal` no se toca

Nadie lo lee para decidir nada, el select de los tres altas no está ligado a un FormControl,
`changeCondFiscal` deja un `console.log` en los tres componentes, y sus etiquetas son dudosas para
clientes (TF-3). **El usuario confirmó (2026-12-06) que no hay valores fuera de las dos opciones
del select**, así que sirve como pre-carga confiable del primer perfil y como default cuando la
entidad no tiene ninguno. Limpiarlo es higiene propia y va a la deuda: si entra acá, el frente
crece por el costado.

### TF-17 — El generador de circuito se corrige como parte del frente

`GeneradorCircuitoService.datosQr` tiene que armar el `importe` según el tratamiento del tipo
(TF-3) y tomar la letra del perfil, o de `condFiscal` como default, en vez de de `liq.tipo`.

**No es higiene: es la única forma de que el frente se pueda verificar a mano en demo.** Mientras
el generador fabrique facturas A con `importe = valores.total`, toda prueba manual es un verde
falso.

### TF-18 — La red primero

Specs sobre `factura-electronica.util` **antes** de tocarlo. Es puro, no tiene dependencias y hoy
no tiene ninguno; es el archivo de mayor valor por test del proyecto en este momento. Y es el
primer bloque, no el último: un spec escrito antes del cambio documenta lo que el comportamiento
*era*, así el cambio se ve en el diff en vez de pasar invisible.

### TF-19 — Lo estético de la cuenta entra

Mostrar fecha, número y tipo del comprobante donde se referencia un InformeLiq facturado: la
vista de comprobantes de la cuenta de la entidad, y los modales de registrar cobro/pago, imputar
saldo y registrar ajuste.

Cae sobre los archivos que el frente ya abre: `armarComprobantesCuenta` ya calcula
`fechaFactura`, `CuentaEntidadComponent.armarColumnasComprobante` ya tiene columna 'factura',
`filaDeInforme` ya tiene `fecha` y `fechaOrden`, `hojaComprobantesLiq` ya la exporta. Falta número
y tipo, que es lo que `FacturacionFacturadosComponent.comprobante` ya arma con `numeroComprobante`
+ `descripcionTipoComprobante`. Con la unión, el "tipo" de un sin comprobante necesita etiqueta por
miembro.

**El gráfico de facturado por mes no necesita cambios.** `armarEvolucion` ya lee
`normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total).total`, así que con TF-6
muestra el total facturado solo; `valores.total` queda como fallback para los documentos
anteriores al frente de Finanzas, que no tienen bloque fiscal y para los que el fallback es
correcto. Lo único que cambia ahí es el comentario de la función, que dice "su total del servicio"
y deja de ser cierto.

Consecuencia visible y esperada: `facturadoCobrar` y `facturadoPagar` van a saltar para las
liquidaciones facturadas con A y van a dejar de atar con la suma de los `valores.total`. Es
correcto y de hecho arregla el gráfico: `cobrado` y `pagado` salen de los movimientos, o sea plata
real con IVA adentro, así que hoy una A mostraría facturado = base contra cobrado = base + IVA y
nunca cerraría. Con TF-6 las cuatro columnas se vuelven comparables.

### TF-20 — No se cierra la puerta a más de una factura por liquidación

Todo lo fiscal vive del lado de la factura, así que `factura` pasando a `facturas: FacturaLiq[]`
queda como un cambio de un solo lado (devolución 5, frente propio).

**El test de cada decisión de este frente es uno: ¿escribe un hecho fiscal en el `InformeLiq`? Si
sí, está mal.** La única excepción deliberada es TF-6, y no es un hecho fiscal: es cuánto se debe.

### TF-21 — La ausencia de expectativa no es una discrepancia

`validarFacturaContraInforme` hoy, con `entidad.cuit = 0` (chofer pendiente o informe migrado),
da `cuitOk: false`: `0` pasa la guarda de `undefined`/`null`, `String(0)` es `'0'`, `'0' !== ''`
es verdadero, y `'0'` nunca es igual al CUIT del comprobante. La cadena es determinista; no hace
falta probarla para saberlo.

Pero `0` significa "no sé", y hoy se informa igual que "el CUIT no coincide". Una discrepancia es
un desacuerdo entre dos valores conocidos. Entonces: **cuando no hay perfiles y `entidad.cuit` no
es usable, `cuitOk` da verdadero y el modal dice que la entidad no tiene CUIT registrado**,
ofreciendo crear el perfil desde el comprobante — que es el mecanismo de TF-13. El dato no
desaparece: sale del eje de discrepancias y entra como aviso.

Lo mismo vale para `tipoOk` cuando no hay perfil ni `condFiscal` del que derivar el tipo esperado.

### TF-22 — Un QR malformado se rechaza en la puerta, no se propaga

B1 encontró dos agujeros en `decodificarQrAfip`, los dos en la entrada del dato:

- **Un `+` sin escapar en la URL del QR rompe la decodificación.** `URLSearchParams` lee el `+`
  como espacio y `atob` falla; el usuario ve "No se pudieron decodificar los datos del QR". El
  util ya normaliza base64url (`-`, `_`) pero no el espacio. El arreglo es una línea y es de
  riesgo nulo: el alfabeto base64 no tiene espacios, así que convertir espacio en `+` no puede
  romper un payload válido.
- **La coerción a número no se valida.** `cuit: "abc"` pasa como `NaN`, y un requerido con un
  espacio no cuenta como faltante y se convierte en `0`. El chequeo sólo atrapa `''`, `null` y
  `undefined`.

Los dos se arreglan en B5, donde el util se reescribe, con su caso de spec. El criterio es el
mismo que `cerrarOperacion` aplica a `km` y a los multiplicadores: un número que no es finito se
rechaza con mensaje, no se propaga.

Y una aclaración del mismo bloque, que no cambia la decisión pero evita una expectativa falsa:
**TF-4 no hace desaparecer el punto flotante, deja una sola tolerancia.** B1 midió que
`Math.abs(a - b) < 0.01` da resultados distintos según el monto — una diferencia de exactamente
un centavo pasa sobre 1.000 y no pasa sobre 491.400. Al mover la comparación a `importesIguales`
de `finanzas.util`, el frente no gana precisión: gana que haya una sola implementación de la
tolerancia en el proyecto en vez de un literal suelto.

### TF-23 — El Mayor fecha el IVA en la factura, no en la emisión

Descubierto al cerrar B7. `armarMayor` y `armarHistoriaComprobante`
(`cuenta-entidad.util`) ponen el `valoresFinancieros.total` **actual** en la fecha de emisión del
informe. Con TF-6 ese total incluye el IVA desde que se vincula la factura, así que el renglón de
emisión pasa a mostrar base + IVA con una fecha anterior a la de la factura.

No hay doble conteo —el renglón "Factura vinculada" es informativo, con importe 0, y el saldo
reconcilia—: **lo que falla es la fecha**. Tres consecuencias, y la tercera es la que lo vuelve un
defecto y no una imprecisión:

- el saldo posterior a la emisión miente en la historia del comprobante;
- un Mayor cuyo `desde` cae entre la emisión y la factura mete el IVA en el saldo anterior, que es
  el caso normal de un corte de mes con la factura emitida los primeros días del siguiente;
- **el mismo Mayor, con el mismo rango, da distinto antes y después de vincular la factura**, y
  vuelve a cambiar al desvincularla. Un libro que se mueve hacia atrás no es un libro.

**Es responsabilidad de este frente aunque el defecto sea anterior.** Leer el total actual ya lo
hacía antes, pero antes de TF-6 los dos totales sólo diferían por una edición, que es un hecho
raro. Ahora difieren en toda factura con impuestos: el frente convirtió una anomalía ocasional en
el comportamiento habitual.

**La corrección: el renglón de emisión lleva la base (`valores.total`) y los impuestos entran como
renglón propio en la fecha de la factura**, dejando de ser informativo. Los dos suman el total
facturado, de modo que el invariante se conserva —base + impuestos − imputaciones = saldo— y un
Mayor con rango se comporta bien. No choca con la antigüedad, que cuenta desde la fecha de la
factura por decisión del usuario (devolución 4): el Mayor es cronológico y son dos preguntas
distintas.

El Excel y el PDF de la cuenta heredan la corrección sin tocarlos, porque sólo dan formato a las
líneas que arma `armarMayor`.

---

## 4. Modelo



```ts
// interfaces/informe-liq-nuevo.ts

export type OrigenFactura = 'qr' | 'manual' | 'sinComprobante';

interface FacturaLiqBase {
  fecha: string;                      // 'YYYY-MM-DD' — la del comprobante; = fechaEmision en sinComprobante (TF-11)
  importe: number;                    // total del comprobante
  fiscal: BloqueFiscalFactura;
  perfil: RefPerfilFacturacion | null;   // null si la entidad no tiene perfiles
  validacion: ValidacionFactura;
  vinculadaPor: string;               // email
  fechaVinculacion: string;           // ISO 8601 completo, con hora
}

/** Con comprobante: QR leído, o cargado a mano cuando el QR no se puede leer (D9). */
export interface FacturaConComprobante extends FacturaLiqBase {
  origen: 'qr' | 'manual';
  cuitEmisor: string;
  cuitReceptor: string;
  puntoVenta: number;
  tipoComprobante: number;            // código AFIP (constantes/tipos-comprobante)
  numero: number;
  cae: string;
  qrData: string;                     // '' en 'manual'
}

/** Sin comprobante: no hay QR, CUIT, CAE, punto de venta ni número. */
export interface FacturaSinComprobante extends FacturaLiqBase {
  origen: 'sinComprobante';
}

export type FacturaLiq = FacturaConComprobante | FacturaSinComprobante;

/** Invariante: base + Σ impuestos.importe = factura.importe, con la tolerancia
 *  de finanzas.util (nunca con ===). `impuestos` es [] cuando el tipo no lleva
 *  IVA (TF-3). `base` se congela al vincular: es el valores.total del informe
 *  en ese momento. */
export interface BloqueFiscalFactura {
  base: number;
  impuestos: LineaImpuesto[];         // el de comprobante-externo, movido a compartido (B2)
}

export interface ValidacionFactura {
  importeOk: boolean;                 // el invariante cierra (TF-4)
  cuitOk: boolean;                    // el CUIT del comprobante está entre los perfiles (TF-13, TF-21)
  tipoOk: boolean;                    // el tipo del comprobante es el esperado por el perfil (TF-2)
}
```

```ts
// Cliente, Chofer, Proveedor — aditivo y opcional: los docs actuales no lo tienen
perfilesFacturacion?: PerfilFacturacion[];

export interface PerfilFacturacion {
  cuit: number;                       // identidad del perfil (TF-12)
  razonSocial: string;
  condicionIva: CondicionIvaContraparte;   // el catálogo de interfaces/configuracion-empresa
}

/** Congelado en la factura (TF-15). */
export type RefPerfilFacturacion = PerfilFacturacion;
```

**Omisiones deliberadas, cada una con su motivo.** Sin `predeterminado`: el QR llega antes de que
se confirme la elección, así que la pre-selección es por coincidencia de CUIT, que es exacta. Sin
`activo`: borrar un perfil no deja nada huérfano, porque la factura lo congeló, y el array es
corto. Sin id propio: el CUIT es la identidad.

**`FacturaVinculada` y `claveComprobante` no cambian**, y el miembro sin comprobante **no genera
documento de unicidad**: no hay clave que indexar. El borrado de `desvincularFactura` no tiene qué
borrar, lo cual es inofensivo porque borrar un doc que no existe no falla y ya está escrito así en
el servicio. Los pasos 3 y 5 del orquestador —subir el PDF a Storage, borrarlo si la transacción
falla— pasan a ser condicionales.

---

## 5. Fundamento de las dos decisiones menos obvias

### Por qué el invariante y no un esperado calculado (TF-4)

Un esperado calculado necesita dos cosas que no existen: una alícuota única y la ausencia de
percepciones. Las tres facturas reales del precedente no cumplen ninguna de las dos. Y una
tolerancia lo bastante ancha para absorber percepciones variables sería tan ancha que dejaría
pasar un error de importe real: la señal queda inútil por el otro extremo.

El invariante no estima nada. Usa dos valores exactos y le pide al usuario el tercero, que es el
único que la app no puede conocer y que el usuario tiene delante en el papel. Y cuando no cierra,
la diferencia *es* el diagnóstico.

### Por qué el perfil no bloquea aunque el pedido lo necesite (TF-13)

El dilema aparente: si bloquea, obliga a cargar el perfil antes de poder vincular; si no bloquea,
el perfil parece opcional y el pedido queda sin responder.

Las dos puntas son falsas porque invierten el orden de la información. La factura es la fuente
autorizada del CUIT y del tipo; el perfil es sólo la expectativa. Una puerta que exige cargar la
expectativa antes de poder registrar el hecho no protege nada: el hecho ya viene bien. Lo que el
perfil compra es que **la próxima** factura de esa razón social se reconozca, y eso se consigue
creándolo *desde* la vinculación, en el momento en que el usuario tiene el papel delante y los
datos son más confiables que tipeados de memoria.

Por eso la validación que no existe la primera vez y funciona desde la segunda es el
comportamiento correcto, y no una concesión.

---

## 6. Fuera de alcance

- **Más de una factura por liquidación** (devolución 5). Frente propio; TF-20 lo deja posible.
- **Notas de crédito y débito como documento vinculado.** El eje del tipo las contempla
  (`TIPOS_COMPROBANTE` las tiene) pero el gesto hoy es desvincular y revertir o editar, y eso no
  cambia acá.
- **Renombres de columnas (anticipo → ajuste, compensación → pago a cuenta) y el glosario de
  Finanzas.** En pausa por decisión del usuario. El glosario es el lugar donde tiene que quedar
  escrita la redefinición de TF-10, que no alcanza con la skill.
- **Tamaños de letra e inputs inconsistentes** (el Mayor más chico que las tablas de comprobantes
  y movimientos, algunos inputs y botones muy pequeños). Frente de UX.
- **Limpieza de `condFiscal`** (TF-16), el `console.log` de `FacturaQrService.decodificarQRdesdePDF`,
  `origen` y `qrData` sin lectores, y la rama muerta `modo === 'facturacion'` de
  `BajaObjetoComponent` (sin opener encontrado). A la deuda.
- **Consolidar `saldoDe` y `aplicarImporte`**, que escriben el invariante del saldo dos veces en
  `finanzas.util`. Ya tiene cobertura desde B5 del frente de compensaciones; es trabajo propio y
  este frente no lo toca, pero **lo roza**: TF-6 cambia el valor que esas dos funciones consumen.
- **El modelo viejo `interfaces/informe-liq.ts`** (`factura?: FacturaQR`, sin lectores en
  `refactor`).

---

## 7. La red y la verificación

El frente se verifica **por mutación**: romper algo a propósito, confirmar que falla el test que
tiene que fallar y con el mensaje que corresponde, revertir.

### Advertencias de método, salidas de R3

- **`ngc` no reporta los errores de template mientras haya errores de TypeScript.** Los 3 errores
  de template del escenario de la unión aparecieron recién después de neutralizar los de TS. Una
  corrida que muestre sólo errores TS no dice nada sobre los templates.
- **`npx tsc --noEmit` a secas no mide nada**, porque el `tsconfig.json` raíz no declara `files` ni
  `include`. Van `tsconfig.app.json` y `tsconfig.spec.json`.

### Zonas donde el verde no avisa

- **La cadena de fórmulas de `ExcelTabularService`** no tiene red y la usa todo informe tabular de
  la app. Cruza este frente por el pie de la liquidación, donde `subtitulos` imprime el bloque de
  la factura. Verificación: abrir el archivo descargado y confirmar que la celda del Total
  recalcula.
- **El orden intradía del Mayor**, por el motivo ya registrado en la deuda.

### La foto de no regresión se mueve, y es deliberado

Hoy todos los fixtures con factura usan `factura.importe == valores.total`. Agregar un caso de
factura A con IVA —que hace falta, porque es el caso del frente— mueve
`cuentas-no-regresion.esperado.json`. Hay que recapturarla y **revisar el diff renglón por
renglón**, no aceptarla a ciegas.

### Las facturas reales, y la deuda que saldan

La skill `modulo-facturacion` tiene registrado desde septiembre: *"prueba con una factura REAL que
coincida en importe y CUIT con un emitido de demo (camino 'todo coincide'): pendiente por falta de
un PDF adecuado"*. Este frente la salda, con material que ya existe:

- **Camino C:** las 4 o 5 facturas C electrónicas que el usuario emitió para pruebas. Con el perfil
  cargado y el importe igual a la base, `importeOk`, `cuitOk` y `tipoOk` tienen que dar los tres
  verdaderos. Es el camino "todo coincide", que nunca se probó.
- **Camino A:** las tres facturas A reales del frente de proveedores externos —YPF, Bizers y Pan
  American—, que traen percepciones, ITC y CO2. Se arma en demo una liquidación de chofer o
  proveedor cuyo `valores.total` sea el neto de una de ellas, se vincula, y el invariante tiene que
  cerrar con el bloque fiscal declarado. **Si cierra con Pan American, cierra con cualquiera.** No
  hay conflicto con que ya estén cargadas como `ComprobanteExterno`: es otra colección y otra clave
  de unicidad.

### Las facturas vinculadas de demo no se conservan

Casi todas las fabricó el generador, y las reales no coinciden con el CUIT, la razón social ni el
importe del informe al que están vinculadas. No son un conjunto de datos que valga preservar: se
limpian (`LimpiezaDemoService` ya vacía `facturasVinculadas`) y se regeneran con el generador
corregido en B8.

---

## 8. Plan de bloques

| # | Bloque | Qué deja | Verificación |
|---|---|---|---|
| **B1** | **La red.** Specs sobre `factura-electronica.util`: `decodificarQrAfip`, `validarFacturaContraInforme` (incluido el caso `entidad.cuit = 0`, que documenta el comportamiento de hoy), `claveComprobante`, `numeroComprobante`, `listarDiscrepancias` | Aditivo, no toca código de producción | Mutación: romper la tolerancia y el lado del CUIT, confirmar que falla el spec que corresponde y con qué mensaje |
| **B2** | **El catálogo fiscal compartido.** Mover `ValoresComprobante`, `LineaImpuesto`, `TipoImpuesto`, `ALICUOTAS_IVA`, `ETIQUETA_TIPO_IMPUESTO` y las puras (`sumaDeValores`, `rechazoTotales`, `cuadreTotales`, `avisoAlicuotaIva`, `modoAlicuota`, `llevaDetalle`) a un archivo compartido; comprobantes externos importa de ahí | Mecánico, nada cambia de comportamiento | Los specs de comprobantes externos siguen verdes sin tocarlos |
| **B3** | **Los perfiles (aditivo).** `PerfilFacturacion`, el array en las tres entidades, validación en los tres factories, y el formulario para ver y editar | Nada los lee todavía | Alta y edición de un perfil; el resto de la entidad sin cambios |
| **B4** | **La unión.** `FacturaLiq` renombrada, tres miembros, `BloqueFiscalFactura`, `validacion.tipoOk`, `tratamientoIva`, etiqueta por miembro. Todos los lectores adaptados. El escritor sigue produciendo sólo `'qr'` | Compila; nada se comporta distinto | El compilador es la verificación. `tsc` app **y** spec, y `ngc` después de que TS esté en cero |
| **B5** | **El gesto.** El modal declara tipo, perfil y bloque fiscal; `vincularFactura` recibe la declaración y la revalida en su transacción; `importeOk` por invariante, `tipoOk`, `cuitOk` contra perfiles, TF-21; `valoresFinancieros.total` al total facturado | El frente funciona para A y C | Mutación del signo del invariante. Las facturas reales (§7). **Abrir el Excel y el PDF de la liquidación** |
| **B6** | **Sin comprobante y carga manual.** Los dos miembros nuevos ganan escritor; `fecha = fechaEmision`; pasos de Storage condicionales; sin documento de unicidad | D9 saldada | Manual: facturar sin comprobante, cobrarlo, desvincularlo. Confirmar que aparece en la evolución mensual |
| **B7** | **La cuenta y lo estético.** Fecha, número y tipo donde se referencia un facturado; `FilaDocumentoImputable`; el comentario de `armarEvolucion` | TF-19 | Foto de no regresión recapturada con el diff revisado |
| **B8** | **El generador y el cierre.** `datosQr` por tratamiento y por perfil; limpieza y regeneración del circuito de demo; skills `modulo-facturacion`, `modulo-finanzas` y `ficha-entidad`, CLAUDE.md y CHANGELOG | El testigo deja de ser falso | Generar un circuito y confirmar que las A quedan con `importeOk: true` **porque el invariante cierra**, no porque el importe sea la base |

B5 depende de B2, B3 y B4. B6 depende de B4. B7 depende de B5 y B6.

---

## 9. Restricciones para la migración a Vantruck

Van a la skill `migracion-vantruck`.

- **Las facturas históricas de `main` tienen otra forma.** Lo que se persiste es la forma cruda del
  QR (`tipoCmp`, `codAut`), no la que declara su interfaz (`FacturaQR` no describe
  `FacturaQRData`). Si alguna vez se importan, necesitan mapeo a `FacturaConComprobante`.
- **No se sabe en qué proyecto de Supabase están los PDF de Vantruck**: en `main`,
  `SupabaseStorageService` crea el cliente contra el proyecto marcado `//DEMO` y el bloque
  `//VANTRUCK` está comentado. Depende de con qué versión de ese archivo se buildeó lo desplegado.
- **La apertura de saldos gana una pregunta fiscal.** En `main` el renglón de ajuste baja el total,
  y ese total es contra el que se validaba la factura. Si una liquidación histórica se facturó con
  una A, lo que la contraparte debía era el total **con** IVA, que no es el total guardado. Con
  TF-6, el saldo de apertura de un informe histórico tiene que ser el total facturado. **Qué hacer
  con los históricos se decide en la apertura, no acá**, pero queda registrado ahora porque el día
  del corte es tarde. Es del mismo tipo que la restricción de los anticipos ya neteados (frente de
  compensaciones, §10).
- Sigue en pie: poblar `facturasVinculadas` con las facturas históricas, y `periodoClave` en los
  documentos migrados.

---

## 10. Preguntas abiertas

Las cinco que dejó el relevamiento quedaron cerradas por el usuario (2026-12-06) o resueltas
leyendo el código. Queda una, y no bloquea el diseño:

1. **Si los documentos de `resumenLiq` en Vantruck tienen `factura` con la forma `FacturaQRData`,
   y cuántos la tienen.** Es de la migración, no de este frente. Se contesta el día que se diseñe
   la apertura de saldos, con una lectura de producción que hoy no está autorizada.

Cerradas: no hay clientes monotributistas (TF-3); no hay valores de `condFiscal` fuera de las dos
opciones del select (TF-16); las facturas vinculadas de demo no se conservan, así que su cantidad
exacta no cambia ninguna decisión (§7); `cuitOk` con `entidad.cuit = 0` da falso y por eso existe
TF-21; `armarEvolucion` ya normaliza y no necesita cambios (TF-19).

**El `+` sin escapar de TF-22 era inalcanzable para un QR de AFIP**, y se cerró por estructura y
no por muestreo. Un `+` o un `/` sólo pueden salir del base64 cuando el tercer byte de un triple
es `>`, `?` o `~`; el alfabeto de un payload AFIP —JSON ASCII con llaves, comillas, dos puntos,
comas, guiones, puntos, dígitos y letras— no contiene ninguno de los tres, verificado sobre los
256 bytes en las tres posiciones. El endurecimiento se conserva igual, porque
`decodificarQrAfip` puede recibir un payload que no sea de AFIP —que es lo que hace la factura de
YPF—, pero queda registrado como preventivo y no como un bug que estuviera vivo. El método que
esta pregunta proponía para contestarla, el `console.log` del lector, ya no existe: B6 lo
convirtió en el texto detectado dentro del mensaje de error del modal.

---

## 11. Registro de avance

El plan de §8 tenía ocho bloques y se ejecutaron catorce. §8 queda como se escribió, para que
la diferencia se vea: los bloques "b" y la partición de B5 salieron de hallazgos de la ejecución,
no de un plan nuevo.

| Bloque | Estado | Commit | Suite | Notas |
|---|---|---|---|---|
| B1 | hecho | `ff243842` | 742 → 800 | La red: 58 casos sobre `factura-electronica.util`. Dos marcados "COMPORTAMIENTO ACTUAL" (A con IVA → `importeOk` falso; `entidad.cuit = 0` → `cuitOk` falso) que el frente da vuelta después. Hallazgos: el `+` sin escapar en la URL del QR y la coerción sin validar (pasan a TF-22). |
| B2 | hecho | `2d968679` | 800 → 800 | El catálogo fiscal a `interfaces/valores-fiscales.ts` y `shared/utils/valores-fiscales.util.ts`. `ValoresComprobante` queda como alias. `reglasIdentificacion` no se movió: depende de la unión del comprobante externo. |
| **B2b** | hecho | `49d464bc` | 800 → 810 | **No planeado.** B2 encontró que `sumaDeValores` y `rechazoTotales` no tenían spec propio. Se cubrieron con YPF y Pan American reales antes de que B5 apoyara el frente en ellas; el mensaje de `rechazoTotales` pasó al locale argentino. |
| B3 | hecho | `bd4e2a2f` | 810 → 857 | `PerfilFacturacion`, el array en las tres entidades, `validarPerfilesFacturacion` una sola vez y `PerfilesFacturacionComponent` compartido. |
| **B3b** | hecho | `a8bcec14` | 857 | **No planeado**, salido de la prueba manual de B3: el editor de perfiles a lo ancho y con el tamaño de letra del formulario. Registró la deuda "Tamaños de letra copiados por componente". |
| B4 | hecho | `24629c24` | 857 → 869 | La unión `FacturaLiq` con sus tres miembros, `BloqueFiscalFactura`, `tipoOk` y `tratamientoIva`. El escritor siguió produciendo sólo `'qr'`. |
| **B4b** | hecho | `6658c29f` | 869 → 872 | **No planeado.** B4 notó que faltaba la familia M y destapó que `TIPOS_COMPROBANTE` estaba desviado de la tabla oficial de ARCA: se reconcilió (41 entradas, factura de crédito MiPyME en 201-213, familia 51-55 con descripción doble). |
| **B5a** | hecho | `5cac3de5` | 872 → 909 | **B5 partido en dos.** La maquinaria con una declaración neutra: `DeclaracionFactura` obligatoria, `importeOk` por invariante (TF-4, más estricto: medio centavo), `cuitOk` contra perfiles y TF-21, `tipoOk`, y TF-6 (`valoresFinancieros.total` = total facturado). Se decidió que vincular no administra `estadoFinanciero` (TF-6) y se registró la deuda de `editarInformeOp`. |
| **B5b** | hecho | `0305870a` | 909 → 934 | El gesto: el modal declara tipo, perfil y bloque fiscal (`declaracion-factura.util`, `ImpuestosFacturaComponent`), y `agregarPerfilFacturacion` desde la vinculación. Deudas: el editor de líneas duplicado y el alta que pisa un perfil agregado desde Facturación. |
| B6 | hecho | `9a9ae083` | 934 → 976 | `vincularFacturaManual` y `facturarSinComprobante` sobre el núcleo `vincularComprobante`; `lecturaDelQr`. D9 dejó de ser hipotética con YPF (QR de dos campos). **Adenda dentro del bloque, por corrección del usuario:** los CUIT tipeados se validan por módulo 11, no sólo por formato. Deuda: `jsQR` devuelve un solo código. |
| B7 | hecho | `4376d958` | 976 → 995 | El comprobante en la cuenta, sus exportaciones y los modales de Finanzas (`comprobanteDeInforme`); `etiquetaComprobante` distingue la carga manual; `rotulosCuit`; el mixin `tipografia-formulario`. Foto recapturada. |
| **B7b** | hecho | `c4cb46e0` | 995 → 1013 | **No planeado.** Con TF-6, el renglón de emisión del Mayor mostraba base + IVA con fecha anterior a la factura y se movía al vincular y desvincular. `partesDelTotalLiq`: la emisión lleva la base y los impuestos van en su propio renglón a la fecha de la factura (TF-23). Cerró de paso la deuda del orden intradía. |
| B8 | hecho, sin commit | — | 1013 → 1024 | El generador de circuito: importe por tratamiento con una línea de IVA al 21 %, letra por perfil o `condFiscal`, perfiles de prueba (un cliente con dos razones sociales, un chofer con un segundo perfil monotributista) y los tres orígenes. Su lógica pura en `factura-de-prueba.util`, con spec; la mutación "importe = base" hace caer el caso de la A con `importeOk` falso. Cierre documental. **Arreglo de cierre, en el mismo commit:** el renglón "sin imputar" del Mayor pasó al locale argentino con el helper `pesos` que dejó B7b — tercera aparición del mismo defecto en el frente, después de `rechazoTotales` (B2b) y del renglón "Factura vinculada" (B7b) —; la foto se movió en 15 líneas y en ninguna otra, y la mutación `pesos(m.sinImputar + 1)` hace caer los casos de no regresión del Mayor nombrando el renglón. **La regeneración del circuito en demo la hace el usuario desde `/migracion`.** |
