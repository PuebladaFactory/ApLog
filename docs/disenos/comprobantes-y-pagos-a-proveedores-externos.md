# Comprobantes y pagos a proveedores externos

Spec del frente. **La escribe Claude en el chat de diseño; Claude Code no la edita**, ni
siquiera para corregirla cuando el código se le adelanta: en ese caso lo reporta y se corrige
desde el chat. El código pasa por Claude Code.

Reemplaza al nombre provisorio "movimientos financieros ajenos a la logística", que describía
mal el alcance: dos de las tres facturas de muestra son combustible, que de ajeno a la
logística no tiene nada. Lo que define al frente no es que el gasto sea ajeno a la operación,
sino que **la contraparte no es un cliente, un chofer ni un proveedor de choferes**.

Fuentes verificadas: `docs/auditorias/finanzas-contraparte-y-movimientos-no-logisticos.md`
(relevamiento del módulo), tres facturas reales del usuario (YPF, Bizers/Destefano y Pan
American/Axion) y dos rondas de preguntas al usuario final.

---

## 1. Por qué existe el frente, y por qué va antes de la migración

En Vantruck el usuario **no usa el módulo Facturación**: el servicio que le da la app llega
hasta la generación del `InformeLiq`. Los valores contables —cuánto facturó, cobró, pagó y
cuánto le deben— los lleva en un Excel propio que después convierte en un dashboard chico.

Finanzas viene a cubrir ese hueco. Sin los movimientos cuya contraparte no es una de las tres
entidades, no lo cubre: todos los meses quedan movimientos sin registro y la app convive con
el Excel en vez de reemplazarlo.

**Decisión tomada: el diseño y la implementación van antes de la migración a Vantruck.** El
motivo que decidió no es la prioridad del pedido sino el corte: la migración incluye un
empalme único entre el registro de la app y el registro real de la empresa (la apertura de
saldos, punto 4 del checklist de Finanzas). Si la funcionalidad no existe ese día, hace falta
un segundo empalme sobre datos ya vivos, más caro y más riesgoso. Costo asumido
explícitamente: **la fecha del corte se corre lo que dure este frente.**

### 1.1 Lo que el usuario hace hoy (relevado, no supuesto)

- Carga gastos de proveedores. El 95 % con factura; algún proveedor se paga sin factura y
  **igual lo carga para tener el registro**.
- El criterio práctico es "todo lo que tenga que transferir".
- **No carga sueldos** ni los gastos que van por la tarjeta.
- Por cada gasto anota: el detalle de lo que se hizo, **el mes al que corresponde el
  servicio** (un transporte de noviembre que el proveedor factura en diciembre), **la fecha de
  la factura** y **la fecha en que se pagó**.

Ese último punto es el que más define el modelo: el usuario ya lleva tres fechas y ya separa
el comprobante del pago. El diseño le pone nombres a lo que hace, no le impone una estructura.

---

## 2. La decisión estructural: el comprobante no es el movimiento

El primer borrador del modelo puso la factura **adentro** del movimiento financiero. Eso ata
una factura a un pago, en un solo acto y por el importe total, y se rompe con: factura que se
paga a fin de mes, pago en dos veces, un pago que cubre dos facturas, o un anticipo anterior a
la factura.

El módulo ya resolvió esto con otra separación: **`InformeLiqNuevo` es la deuda,
`MovimientoFin` es la plata.** Toda la maquinaria de Finanzas —imputaciones, `sinImputar`,
`estadoFinanciero`, cuenta corriente, Mayor, antigüedad— cuelga de ahí. Lo que el borrador
describía era, en ese vocabulario, un `InformeLiq`.

Dos hechos de la auditoría cierran la discusión:

- `validarDatosMovimiento` rechaza un movimiento `normal` sin imputaciones, y los únicos
  movimientos sin imputar que admite son anticipo y préstamo. **No existe hoy un movimiento
  sin imputaciones que se considere cerrado**: "sin imputar" significa "pendiente de aplicar".
- La antigüedad existe **sólo** sobre `InformeLiqNuevo` facturados. Los movimientos con saldo
  no tienen tramos, ni estado, ni vencido.

Un seguro cargado como movimiento suelto aparecería en A pagar como **saldo a favor del
asegurador**, con neto negativo, y a los 60 días dispararía la alerta de anticipos sin
compensar. Nunca entraría en Antigüedad.

**Por lo tanto:** no hay tipo de movimiento nuevo. `MovimientoFin.tipo` sigue siendo
`cobro | pago | ajuste`, y pagar el seguro es un `pago`, igual que pagarle a un chofer: mismo
numerador OPG, mismos medios, misma anulación, misma Orden de pago. Lo nuevo es un
**documento**, en su propia colección, que ocupa el lugar del `InformeLiq`.

---

## 3. Criterio de alcance: modelo general, features específicas

Regla adoptada para todo el frente, para no repetir la discusión en cada decisión:

- **Generalidad en el modelo** (que la estructura pueda expresar el caso): barata ahora,
  carísima después, porque retrofitearla obliga a recargar historia. **Se hace toda.**
- **Generalidad en las features** (construir la pantalla, el flujo y las reglas del caso):
  cara ahora, barata después, porque agregarla no rompe lo ya cargado. **Se hace sólo lo
  pedido.**

La prueba cuando aparece una duda: ¿es *una forma que el modelo no puede expresar*, o *una
comodidad sobre una forma que sí puede*? Lo primero se construye ahora; lo segundo, cuando
alguien lo pida.

Costo concreto de construir de más en este proyecto: cada colección nueva se paga en
`moduloDe()`, `permitido()`, el fixture `matriz-esperada.json` y `matrizBase`, los cuatro
tienen que coincidir o el hook de Stop bloquea el build. Una colección especulativa es un
impuesto permanente sobre todo cambio de permisos futuro. Y el presupuesto que se gasta es la
fecha del corte.

---

## 4. Decisiones (PE)

| # | Decisión |
|---|---|
| **PE-1** | **Nombres.** `ProveedorExterno` / `proveedoresExternos`, `ComprobanteExterno` / `comprobantesExternos`, `CategoriaComprobante` / `categoriasComprobante`. Elegidos para no colisionar con `Proveedor`, que en este dominio significa proveedor de choferes. Cambiarlos es barato **ahora** y caro después: nombran colección, módulo de reglas, celdas de permisos y entrada de menú. |
| **PE-2** | **Dos objetos nuevos**, no uno: la entidad y el comprobante. El pago reusa `MovimientoFin`. |
| **PE-3** | **El comprobante lo carga el usuario**, no lo calcula la app. Consecuencias en §6.3. |
| **PE-4** | **El sentido vive en el comprobante** (`sentido: 'egreso' \| 'ingreso'`), no en el tipo de contraparte. Decisión estructural, no feature: hoy `ladoDe` y `tipoMovimientoPara` resuelven con `tipo === 'cliente' ? … : …`, y dejar cableado "contraparte externa ⇒ siempre pago" obliga, el día del primer ingreso, a tocar las cuatro pestañas, `armarCuentas`, el Mayor y los datos ya cargados. |
| **PE-5** | **`TipoEntidadFin` deja de ser alias de `InformeLiqNuevo['tipo']`.** Hoy lo es, así que ampliarlo diría que un `InformeLiq` puede ser de un proveedor externo, que es falso. Se separan: `TipoEntidadLiq` (el del informe) y `TipoContraparteFin` (el de Finanzas). **La separación de nombres va en B1; el cuarto valor se agrega en B5**, cuando ya existe el comprobante que da el sentido. Ensancharlo antes deja cinco sitios sin respuesta posible y la única forma de compilar sería una rama que lanza en runtime: eso es una mina, no una guarda. Con los nombres separados, el ensanche de B5 es una línea y el compilador frena exactamente donde hay que decidir. |
| **PE-6** | **`TipoDocumentoImputable` suma `'comprobanteExterno'`, en B5.** Tenía que crecer igual para `'saldoInicial'` de la apertura de la migración: se hace una vez y se recorren sus consumidores una vez. No se agrega antes porque sus consumidores son filtros por igualdad, no `switch`: agregarlo sin el comprobante no rompería nada y pasaría desapercibido (ver PE-16). |
| **PE-7** | **Los impuestos del comprobante son una lista abierta**, no campos fijos. Fundamento en §5.1. |
| **PE-8** | **Categorías: catálogo editable con snapshot congelado**, patrón `CategoriaDocumentacion`: id de documento estable + el texto congelado en quien la usa. **Nombres, corregidos contra el precedente (2026-11-26):** el catálogo tiene **`nombre`**; lo que congelan el proveedor externo y el comprobante se llama **`categoria`**. Un solo nivel. El usuario crea las suyas con el uso; su Excel no tiene ninguna clasificación que importar, así que se arranca con la semilla de §9.3 cargada a mano. |
| **PE-9** | **La categoría va en el comprobante**, con la de la entidad como valor por defecto. El mecánico cobra mano de obra y repuestos; el contador cobra honorarios y además paga un impuesto. |
| **PE-10** | **Periodicidad descriptiva en la entidad + `periodo` y `naturaleza` en el comprobante.** Sin tercer objeto (una "obligación recurrente"). Fundamento en §5.3. |
| **PE-11** | **La razón social se congela en el comprobante**, no se lee de la entidad. Previsto para el registro de razones sociales múltiples del frente de Facturación, sin construirlo acá. |
| **PE-12** | **Es una sección de Finanzas, no un módulo aparte.** Comparte colección de movimientos, cuentas, antigüedad y Mayor. El ABM de proveedores externos es pantalla propia dentro de Finanzas. |
| **PE-13** | **Se extrae una interfaz mínima compartida (`DocumentoConSaldo`)**, en vez de que el comprobante reuse `ValoresFinancierosLiq` entero. Verificado en el código: `armarCuentas` sólo lee `.saldo` (vía `normalizarValoresFinancieros`), más fecha, estado, tipo y entidad; está tipada a `InformeLiqNuevo` por comodidad, no por necesidad. Con la interfaz mínima el comprobante usa nombres honestos (`totalPagado`) y los utils conservan un solo camino. **Revisada tras verificar:** la primera versión de esta decisión obligaba al comprobante a cargar `totalCobrado` y `totalCompensado`, que no le corresponden. |
| **PE-14** | **Nota de crédito = comprobante de sentido opuesto** para la misma contraparte. Netea en la cuenta sin mecanismo especial. Imputar una NC contra una factura puntual queda fuera del primer alcance. **Consecuencia para la UI (B4b):** una NC cargada como egreso **duplica la deuda en vez de netearla**, y nadie se entera hasta que la cuenta está mal. La propuesta de sentido va **por transición**, no por tipo, porque proponer "el opuesto al que tenía" produce el error espejo —salir de NC a factura dejaría la factura como ingreso—: entrar a nota de crédito propone ingreso, **salir de nota de crédito vuelve a egreso**, y ningún otro cambio de tipo toca el sentido. Sigue siendo editable y la corrección a mano se respeta hasta el próximo cambio de tipo; con importes aplicados el campo está bloqueado. La nota de débito no cambia nada por sí sola: aumenta lo que se debe, igual que una factura. |
| **PE-16** | **Convención de exhaustividad del frente.** Lo que **despacha comportamiento** según el tipo de documento o de contraparte se escribe como reparto exhaustivo con chequeo `never`; lo que **filtra un tipo a propósito** sigue siendo un filtro, con un comentario que nombre lo que deja afuera. Sale de un hallazgo del relevamiento de B1: `MovimientoFinService.anular` reparte las reversiones con `filter(rev => rev.tipo === 'informeLiq')`, así que una reversión de un tipo nuevo **se saltearía en silencio** — ni la devuelve a su documento ni falla. Dejar ese reparto exhaustivo **antes** de que el tipo crezca es lo que hace que el ensanche de B5 no compile hasta estar resuelto. |
| **PE-15** | **Referencia opcional al vehículo** en el comprobante. El cliente pidió textual "el seguro de una camioneta", y con combustible de por medio habilita costo por unidad. Campo opcional: barato ahora, y agregarlo después obliga a recargar historia. **Omitido por error en la primera versión de esta spec.** |

---

## 5. Fundamentos de las decisiones que no son obvias

### 5.1 Impuestos (PE-7)

Las tres facturas reales del usuario:

| | YPF | Bizers | Pan American |
|---|---|---|---|
| Comprobante | A 1420-00395653 | A 00003-00010167 | A 8813-00012233 |
| Fecha → vencimiento | 31/10 → 16/11 | 02/11 → 16/11 | 10/11 → 17/11 |
| Neto | 22.628,85 | 468.000,00 | 237.891,45 |
| IVA | 21 % → 4.752,05 | **5 %** → 23.400,00 | 21 % → 49.957,20 |
| Percepción IVA | 3 % → 678,87 | — | 7.136,74 |
| Percepción IIBB | 3 % CABA → 678,87 | — | 1 % Mendoza → 2.378,91 |
| ITC | — | — | 38.966,86 |
| CO2 | — | — | 4.441,25 |
| Tasas municipales / Sellos | — | — | campos presentes, en 0 |
| **Total** | **28.738,64** | **491.400,00** | **340.772,41** |

La identidad de cada una está acá porque ya se derivó mal una vez: en B4a se escribieron los
puntos de venta de memoria y quedaron **cruzados entre las tres facturas**, y de ahí el error
pasó a los fixtures, a un comentario de test y a una línea de la skill. Se corrigió en B4b
volviendo a los PDF. Los importes nunca estuvieron mal; la identidad sí.

Tres detalles de los papeles, verificados: **YPF dice "dentro de los 15 días" pero imprime el
vencimiento el 16/11**, que son 16 días — vale la fecha impresa, no el plazo. **Pan American no
imprime la alícuota del IVA ni la de la percepción de IVA**: las dos dan exacto 21 % y 3 % del
neto, así que la del IVA se deriva de la aritmética y la de la percepción queda vacía, como en
el papel. Y **YPF calcula el IVA renglón por renglón**: imprime 4.752,05, mientras que el neto
entero por 21 % da 4.752,0585. Ese detalle decide cómo se compara una alícuota contra la
aritmética (§6.3).

Tres cosas salen de ahí:

1. **La cantidad de conceptos es abierta.** Pan American trae siete además del neto, y dos de
   ellos (ITC, CO2) no son percepciones sino impuestos internos del combustible. Con campos
   fijos (`iva`, `retenciones`, `otro`) esa factura no entra, y el próximo impuesto obliga a
   tocar el esquema.
2. **El juego de alícuotas de IVA es 0 / 2,5 / 5 / 10,5 / 21 / 27.** Bizers factura al 5 %, y
   su propia plantilla trae los cinco casilleros impresos. Una factura puede tener líneas a
   distintas alícuotas.
3. **Conviene marcar qué impuesto es recuperable.** El IVA y las percepciones se descuentan
   después contra las propias declaraciones; el ITC y el CO2, en principio, son costo. Es un
   atributo del catálogo de tipos de impuesto, no de cada factura. **Cuál va en cada categoría
   lo define el contador, no esta spec.**

**Percepciones ≠ retenciones**, y es la confusión que hay que evitar en la UI:

- **Percepción:** la agrega el proveedor en la factura (YPF y Pan American son agentes de
  percepción). → va en el **comprobante**.
- **Retención:** la practica quien paga, al pagar. → va en el **movimiento**, y ya existe:
  `MedioMovimientoFin` tiene `'retencion'` con impuesto, jurisdicción y certificado.

Un proveedor externo cobra, no paga, así que no retiene. El caso simétrico —que retengan al
usuario— aparece cuando la contraparte es un cliente que paga, y el modelo ya lo cubre por el
lado de los cobros. **Si la empresa debe actuar como agente de retención en cada caso es una
pregunta para el contador; la app registra lo que él indique, no lo decide.**

### 5.2 El comprobante sin factura

El usuario carga proveedores que se pagan sin factura "para tener el registro". El modelo lo
admite con `tipoComprobante: 'sinComprobante'` y el bloque fiscal vacío; el pago imputa igual.

Consecuencia para los informes: tienen que poder **separar los comprobantes con respaldo
fiscal de los que no**, porque son dos conjuntos con destinatarios distintos y el contador
necesita el primero.

### 5.3 Periodicidad sin tercer objeto (PE-10)

La periodicidad no es un atributo del proveedor: la misma aseguradora tiene una póliza mensual
y un endoso de una vez. Eso parece pedir un tercer objeto (una obligación recurrente), pero el
valor real de la recurrencia **no es evitar tipear doce veces: es detectar la ausencia** —
"este mes no se cargó el seguro"—, que es justo lo que mantiene la fidelidad del registro.

Y la ausencia se deriva sin tercer objeto, con dos campos:

- `periodicidad` en la entidad (`'mensual' | 'eventual'`), descriptiva.
- `periodo` y `naturaleza` (`'abono' | 'eventual'`) en el comprobante.

"¿Está el abono de noviembre de esta entidad?" = ¿hay comprobante con `periodo` = 2026-11 y
`naturaleza` = `'abono'`? El endoso no la confunde. Y de paso habilita el informe que el
usuario va a querer: costo fijo mensual contra gastos extraordinarios del mes.

`naturaleza` **no es** la categoría: el endoso y la prima son los dos "seguros".

Confirmación lateral: la factura de Bizers declara "MED Nov 2026" en el concepto. El propio
proveedor informa el período.

---

## 6. Modelo

### 6.1 `ProveedorExterno` (colección `proveedoresExternos`)

Modelo final, cerrado en B3 (2026-11-27) después de barrer campo por campo contra Cliente,
Chofer, Proveedor y Vendedor. La primera versión de esta sección inventaba formas que el
proyecto ya tenía; lo que sigue es lo que quedó.

```
idProveedorExterno   string (doc id)
nombreComercial      string                   // como lo llama el usuario: "Destefano", "Axion"
razonSocial          string                   // la de la factura: "Bizers S.R.L."
cuit                 number | null            // opcional
condicionIva         CondicionIvaContraparte  // = CondicionIvaEmpresa | 'no_categorizado'
idCategoria          string                   // categoría por defecto de sus comprobantes
categoria            string                   // snapshot del nombre, congelado al guardar
periodicidad         'mensual' | 'eventual'   // descriptiva; en B4 es el default de naturaleza
direccion            Direccion | null         // la del proyecto, enteramente opcional
telefono             string                   // '' si no hay
email                string                   // ''
contacto             string                   // ''
observaciones        string                   // ''
activo               boolean
```

**Las decisiones del modelo, con su motivo:**

- **`cuit` opcional.** El cliente dijo que a algún proveedor se le paga sin factura y que igual
  lo carga "para tener el registro". Con el CUIT obligatorio ese proveedor no se puede dar de
  alta, y ese día vuelve al Excel. El dígito verificador y la unicidad se validan sólo cuando
  hay valor; dos proveedores sin CUIT no chocan.
- **`condicionIva` reusa la unión de la empresa sin ensancharla.** `CondicionIvaEmpresa` queda
  angosta y `CondicionIvaContraparte` se declara aparte — misma forma que `TipoEntidadLiq` y
  `TipoContraparteFin` en B1, y por el mismo motivo: ensanchar la de la empresa haría que su
  formulario ofreciera condiciones que no le corresponden. `consumidor_final` se descartó:
  describe al comprador, no a quien emite; el proveedor informal es `no_categorizado`.
- **`direccion` reusa `Direccion`**, enteramente opcional. Para un cliente o un chofer la
  dirección es operativa; para una aseguradora es dato de referencia, y exigir provincia,
  municipio y localidad sería fricción sin beneficio.
- **Textos opcionales como `string` con `''`**, no `string | null`: es la convención de las
  cinco entidades del proyecto. Los `string | null` que existen son otra clase de campo —
  fechas, ids, o campos que no corresponden según el caso.
- **Un solo contacto en campos sueltos, no `Contacto[]`** (divergencia justificada). Adoptar
  `Contacto` obligaría a replicar un editor que vive dentro de Clientes y Proveedores, y la
  interfaz está declarada dos veces — pero lo que decidió es que su `telefono` es `number`, así
  que se come el `+54` y los ceros iniciales: sería meter un defecto conocido en datos nuevos.
  Por eso acá `telefono` es **`string`**. Si algún día hacen falta varios contactos, migrar
  unas decenas de registros cargados a mano es trivial.
- **`nombreComercial` no es `nombreFantasia`.** El de la empresa es opcional y fiscal; éste es
  obligatorio y es cómo el usuario lo nombra, que puede ser un apellido.
- **Baja lógica con `activo`, no papelera** (divergencia justificada, molde `VendedorService`):
  no tiene cascada, y los comprobantes guardan su identidad congelada, así que la historia no
  depende del documento vivo. `desactivar` loguea BAJA con motivo, `reactivar` loguea RESTAURAR.

**No recibe** ficha de entidad (está hecha para vehículos, legajo y tarifas), tarifas, legajo
ni el campo `visible` de los tableros. **Sí recibe** cuenta corriente y antigüedad, que salen
de la maquinaria compartida — pero recién en B5: en B3 es un ABM y nada más.

### 6.2 `ComprobanteExterno` (colección `comprobantesExternos`)

Modelo final, cerrado en B4a (2026-11-27). Los textos opcionales son `string` con `''`, la
convención que fijó B3; los `| null` de la versión anterior de esta sección estaban mal.

```
idComprobante        string (doc id)
puntoVenta           string                    // "00003", "1420". '' si no tiene
numero               string                    // "00010167". '' si no tiene
tipoComprobante      'factura' | 'notaCredito' | 'notaDebito' | 'recibo'
                     | 'boleta' | 'otro' | 'sinComprobante'
letra                'A' | 'B' | 'C' | 'M' | null
sentido              'egreso' | 'ingreso'
entidad              { id, nombreComercial, razonSocial, cuit }   // snapshot congelado
fecha                'YYYY-MM-DD'              // la del comprobante
periodo              'YYYY-MM'                 // mes al que corresponde el servicio
vencimiento          'YYYY-MM-DD' | null
idCategoria          string
categoria            string                    // snapshot congelado del nombre
naturaleza           'abono' | 'eventual'
idVehiculo           string                    // '' si no aplica (PE-15)
vehiculo             string                    // snapshot del dominio, ''
valores              { neto, impuestos: LineaImpuesto[], total }
valoresFinancieros   { total, totalPagado, totalAjustado, saldo }
estadoFinanciero     'pendiente' | 'parcial' | 'pagado' | 'incobrable'
observaciones        string                    // ''
estado               'vigente' | 'anulado'
anulacion            Anulacion | null
usuario              string
```

```
LineaImpuesto  { tipo: TipoImpuesto, detalle: string,
                 alicuota: number | null, importe: number }

TipoImpuesto   'iva' | 'percepcionIva' | 'percepcionIibb' | 'itc' | 'co2'
               | 'sellos' | 'tasaMunicipal' | 'otro'
```

El comprobante **no reusa** la forma de `ValoresFinancierosLiq`: su campo se llama
`totalPagado`, no `totalCobrado`, y no tiene `totalCompensado`. La interfaz mínima compartida
entre los dos documentos (PE-13) se declara en B6.

**Invariante:** `neto + Σ impuestos.importe = total`, comparado **con el helper de tolerancia
del proyecto** (`importesIguales`, sobre `TOLERANCIA_IMPORTE`), nunca con `===`. No es
preciosismo: verificado en B4a, la factura real de YPF **no cierra exacta en punto flotante**,
así que con `===` se habría rechazado el primer comprobante real que se cargue.

Las tres fechas del Excel del usuario quedan: `periodo` (mes del servicio), `fecha` (la
factura) y la fecha del pago, que vive en el `MovimientoFin`.

**Identidad y unicidad:** la clave es **entidad + tipoComprobante + letra + puntoVenta +
numero**, que es la identidad canónica de un comprobante argentino. Por eso el punto de venta
es un campo propio y no parte del número: con un solo campo, `A-00003-00010167` y
`00003-00010167` no chocaban, y la carga duplicada es justo el error que esta validación existe
para evitar. Si algún día estos comprobantes se escanean por QR como las facturas de
liquidación, el QR entrega esos campos por separado.

Una factura y una nota de crédito con el mismo número son documentos distintos. Un comprobante
**anulado no bloquea** la clave, para poder corregir una carga equivocada — mismo criterio que
`existeParaOperacion` con los InformeOp anulados.

**Normalización, sólo para comparar:** se recorta y se pasa a mayúsculas, y si el valor es sólo
dígitos se rellena con ceros hasta 5 (punto de venta) y 8 (número), que son los largos de AFIP
— así `"3"` y `"00003"` son el mismo. Un valor con letras, como el "VEP 123456" de una boleta,
no se rellena. **Se guarda lo tipeado**, no lo rellenado.

**Reglas de número por tipo:** en factura, nota de crédito y nota de débito los dos campos son
obligatorios y **sólo dígitos**, hasta 5 y 8 — sin eso alguien tipea `A-00003-00010167` entero
en `numero` y el agujero vuelve por otro lado. En los otros cuatro tipos los dos pueden estar
vacíos, y dos comprobantes sin número no chocan entre sí; pero **punto de venta sin número se
rechaza**, porque sin número no hay clave y ese comprobante nunca chocaría con nada.

**Las dos limitaciones que quedan**, registradas a propósito: la consulta de unicidad va
**fuera de la transacción**, porque el SDK web no consulta dentro de una, así que dos pestañas
simultáneas no se frenan entre sí; y la unicidad es por proveedor externo y no por CUIT, así
que la misma factura cargada en dos proveedores distintos no se detecta.

**Reglas de forma:** `letra` es obligatoria en factura, nota de crédito y nota de débito, y
prohibida en `'sinComprobante'`. Una línea de IVA exige una alícuota del juego legal
0 / 2,5 / 5 / 10,5 / 21 / 27 — eso atrapa el typo de 2,1 por 21, pero significa que un cambio
de alícuota por ley necesita tocar código; el formulario de B4b ofrece las seis en un select,
así que la validación es defensa en profundidad y no debería dispararse nunca. Neto y líneas
≥ 0, total > 0; una nota de crédito va en positivo con el sentido opuesto (PE-14).

### 6.3 Qué cambia porque el comprobante se carga a mano (PE-3)

- **La numeración no es nuestra.** Sale de la factura del proveedor; `NumeradorService` no
  interviene. Hace falta validación de unicidad por entidad, para que no se cargue dos veces
  la misma factura: es el error más común de la carga manual.
- **Los totales se verifican** contra el invariante de §6.2, y **el total del formulario se
  tipea, no se calcula** (B4b). Es deliberado y es toda la razón de ser del invariante: si la
  app sumara las líneas, un importe mal tipeado produciría en silencio un total que no coincide
  con el papel y nadie se enteraría nunca. El usuario carga lo que dice la factura y la app
  confirma, mostrando la suma y la diferencia en vivo para que encuentre el renglón equivocado.
  **Es lo contrario de lo que hace el formulario de registrar un movimiento**, donde el total
  sí se calcula sumando los medios — y está bien que así sea: ahí no hay papel previo, el total
  se construye. Queda escrito para que nadie los unifique por parecerse.
- **El invariante no cubre la alícuota, por eso hay un aviso aparte** (B4b). Lo que suma es el
  importe: si el usuario elige 10,5 donde iba 21, el total cierra igual y queda guardado un
  desglose de IVA equivocado — que es justo lo que consume el contador. Cuando hay **una sola**
  línea de IVA y la aritmética apunta exacto a otra alícuota legal, la pantalla avisa, no
  bloquea.
  **La comparación es del cociente `importe / neto` contra `alicuota / 100`, no de importes.**
  Comparar importes rompe con una factura real: YPF calcula el IVA renglón por renglón, así que
  el neto entero por 21 % difiere de lo impreso en más de medio centavo y no calzaría con
  ninguna alícuota. Sobre el cociente, la tolerancia equivale a medio punto porcentual y las
  alícuotas legales están separadas por 2,5 puntos como mínimo: a lo sumo calza una, nunca dos.
  **Falso positivo conocido y aceptado:** con una sola línea de IVA sobre una base menor al
  neto —parte exenta—, el cociente puede caer exacto sobre otra alícuota legal (21 % sobre la
  mitad del neto da 10,5 %) y avisar de más. Es un aviso ignorable y se guarda igual; no se
  saca por eso.
- **La máquina de estados es simple:** `vigente | anulado`, más el `estadoFinanciero` derivado
  de los mismos campos de saldo que usa el informe. No hay borrador, emitido ni revertido.
- **La puerta de `'facturado'` no aplica.** Hoy `validarDocumentoImputable` exige que el
  `InformeLiq` esté en `'facturado'` antes de admitir un cobro o un pago. El comprobante
  externo **es** la factura: es pagable desde que se carga. Esa función necesita una rama por
  tipo de documento — sin eso, el gasto no se puede pagar nunca.
- **Sin papelera**, por consistencia con `movimientosFin`: sólo anulación, conservando número.
- **Las guardas que protegen a B5, escritas en B4a aunque hoy no se puedan disparar:** con
  `totalPagado` o `totalAjustado` distintos de cero no se puede anular el comprobante, ni
  editar sus `valores`, **ni su entidad, ni su `sentido`**. Las dos últimas son las que más
  duelen si faltan: cambiar la entidad dejaría el pago imputado a otra cuenta, y cambiar el
  sentido lo dejaría del lado contrario. Van antes y no con B5, por lo mismo que el reparto
  exhaustivo de `anular` (PE-16) y la identidad por tipo + id (§10.3).
- **Los snapshots se congelan al crear y no se refrescan al editar.** Es un documento
  histórico, no una entidad viva: editar las observaciones de un comprobante de marzo no puede
  cambiar en silencio su categoría ni su nombre comercial. Sólo cambian si el usuario cambia
  explícitamente la referencia. Es la diferencia con `ProveedorExterno`, que sí los refresca
  porque es un registro vivo.

### 6.4 Cambios a tipos y piezas existentes

| Pieza | Cambio |
|---|---|
| `TipoEntidadFin` | Se parte en `TipoEntidadLiq` (informe, tres valores) y `TipoContraparteFin` (Finanzas, cuatro). `EntidadMovimientoFin.tipo` pasa al segundo |
| `TipoDocumentoImputable` | Suma `'comprobanteExterno'` |
| `ladoDe`, `tipoMovimientoPara` | Dejan de decidir sólo por el tipo de contraparte. Para las tres entidades el sentido se mantiene por compatibilidad; para `proveedorExterno` sale del `sentido` del comprobante. La validación pasa a ser: **el tipo de movimiento tiene que coincidir con el sentido de los documentos que imputa** |
| `validarDocumentoImputable` | Rama por tipo de documento: `informeLiq` exige `'facturado'`; `comprobanteExterno` exige `'vigente'` |
| `FinanzasConsultaService.obtenerEntidad` | Hoy resuelve **cualquier** tipo que no sea cliente ni chofer contra `proveedores` (rama `else` del ternario): con un tipo nuevo iría a la colección equivocada. Pasa a mapeo explícito, con el default fallando visible |
| `CuentaEntidadComponent` | `TIPOS_VALIDOS` suma el tipo nuevo; hoy cualquier otro valor muestra "Cuenta inválida" y la cuenta sería inalcanzable |
| `ETIQUETA_TIPO_ENTIDAD` | Suma la entrada; hoy es un `Record` de tres y en Excel/PDF la columna "Tipo" saldría en blanco, sin error |
| `armarCuentas`, `cuenta-entidad.util` | Aceptan documentos de las dos colecciones (de ahí PE-13). **Corrección (B6): no caen solas del lado correcto.** No enumeran tipos de entidad, pero desde B1 derivan el lado con `sentidoDeEntidadLiq`, así que el lado hay que resolverlo — ver §10.5 |
| `RegistrarMovimientoComponent.armarOpciones` | Suma los proveedores externos activos a la lista de contrapartes |

### 6.5 Lo que se toca junto (o el build se cae)

- `firestore.rules` → `moduloDe()`: `proveedoresExternos` y `comprobantesExternos` → módulo
  `'finanzas'`. Sin entrada explícita quedan **denegadas por defecto**.
- `matriz-esperada.json` y `PermisosService.matrizBase`: los tres archivos coinciden o fallan
  los tests.
- Ruta: la sección vive dentro de `finanzas`, que ya declara `lee: ['finanzas', 'entidades']`.
- `COLECCIONES_REGISTRO_LOG`: suma las dos colecciones nuevas **y `movimientosFin`**, que hoy
  falta (deuda ya registrada en CLAUDE.md).
- `LimpiezaDemoService`: suma las dos colecciones.
- `AccionLog`: ALTA / EDITAR / ANULAR sobre comprobantes y proveedores externos. Los pagos ya
  usan PAGAR / COBRAR.

---

## 7. Fuera de alcance, y por qué

Registrado para que dentro de seis meses no parezca un olvido.

- **Liquidación de haberes.** El usuario no carga sueldos. Si quiere ver cuánta plata se fue en
  sueldos en el mes, **el modelo genérico ya lo permite** (comprobante `'sinComprobante'`,
  categoría Sueldos, su pago). Lo otro —empleado por empleado, con básico, antigüedad, aportes,
  contribuciones, SUSS, obra social, aguinaldo— es otro dominio, con CUIL en vez de CUIT y pago
  por lote bancario. Se construye o no se construye; no se deja insinuado.
- **Resumen de tarjeta con ítems.** Cargar el resumen mensual como un gasto más ya entra. El
  detalle —N ítems con su fecha, proveedor y categoría, **cuotas**, intereses, y una contraparte
  que es el banco y no el proveedor de cada ítem— es otro documento y otra cuenta corriente.
- **Cartera de cheques con ciclo de vida.** Deuda previa del módulo, no de este frente.
- **Razones sociales múltiples por entidad.** Pedido del usuario que pertenece a Facturación.
  Acá sólo se deja el congelamiento de PE-11 para no tener que recargar historia después.
- **Imputar una nota de crédito contra una factura puntual** (PE-14).
- **Adjuntar el PDF del comprobante.** Storage está activo y el patrón existe
  (`StorageArchivosService`); el campo queda reservado.

---

## 8. Cruces con la deuda del módulo

- **Plazo de pago por entidad** (uno de los cuatro ítems): el usuario calcula el atraso **a la
  fecha de la factura**, y la auditoría confirma que la app ya hace exactamente eso
  (`fechaBaseAntiguedad` toma `factura.fecha` primero y sólo entran los facturados). Puede
  estar resolviendo un problema que el usuario no tiene: **preguntar antes de construirlo.**
  Las tres facturas sí traen vencimiento (YPF 15 días, Pan American 7, Bizers fecha explícita),
  así que el campo se guarda, pero la antigüedad no depende de él todavía.
- **Inconsistencia detectada de paso:** la columna "+60 días" usa `DIAS_ALERTA_ANTIGUEDAD` para
  los dos lados, mientras que los umbrales de "a pagar" son 15/30. Esa columna no coincide con
  lo que la misma pantalla llama vencido.
- **Pago de liquidaciones de vendedores (V-a):** este frente le saca dos de los tres
  obstáculos (contraparte fuera de las tres, tipo de documento imputable). Queda el tercero,
  que es de Vendedores: `LiquidacionVenta` no tiene valores financieros ni saldo, su estado es
  binario emitida/pagada. **Abre la puerta, no lo resuelve.**
- **Compensaciones fuera de las liquidaciones** (devolución del usuario, otro frente): **no
  bloquea a este frente.** Verificado: el comprobante externo no necesita el valor
  `'compensacion'` de `OrigenImputacionFin` ni el campo `totalCompensado`, y con la interfaz
  mínima de PE-13 deja de compartir la forma completa de `ValoresFinancierosLiq`. Lo que queda
  es solapamiento de archivos en B5 (la guarda de `anular` menciona compensaciones) y en el
  Mayor: higiene de secuencia, no dependencia de diseño. Si `'compensacion'` queda sin
  escritor, ése es el momento natural de decidir si se retira o se conserva como historia.
- **El bloque fiscal es compartido.** Si el `InformeLiq` es siempre sin IVA y el tipo de factura
  se resuelve al vincular, la factura vinculada necesita el mismo bloque de §6.2. Se diseña una
  vez, acá; aplicarlo a la vinculación es trabajo del frente de Facturación. Construirlo dos
  veces deja dos modelos de impuestos divergentes en la misma app.

---

## 9. Preguntas abiertas

1. **Volumen.** ¿Cuántos comprobantes por mes? Dos de las tres facturas de muestra son
   combustible, que para una empresa de transporte puede ser frecuente. **No bloquea el
   arranque:** B1 a B6 son iguales con diez o con doscientos. Decide dos cosas, las dos al
   final — si B7 calcula en memoria o necesita agregado con `fusionar` + `increment` (patrón
   `resumenesOp`), y si hace falta un B9 de carga masiva recurrente.
   Dos precisiones sobre la versión anterior de esta pregunta: la importación **histórica** no
   es de este frente, es carga de la migración; y el conjunto ABIERTO no crece con el volumen
   si los comprobantes se pagan — crece el histórico, que se consulta por rango y no por
   listener.
   **Corrección de esa misma frase (2026-11-30):** la importación histórica y la apertura de
   saldos **no son la misma cosa**, y la frase anterior las igualaba. Son dos cargas con reglas
   distintas, separadas por si el comprobante tiene saldo y no por su fecha — ver "La carga: dos
   cargas, no una" al final del Avance. De ahí sale que **B9 deja de estar en el camino crítico
   de la migración**: lo que puede ser voluminoso es la historia pagada, y esa se carga después
   del corte.
2. **Módulo de permisos.** PE-12 pone las dos colecciones en `'finanzas'`. Si el ABM de
   proveedores externos terminara fuera de Finanzas, revisar.
3. **Semilla de categorías.** Propuesta, de las facturas y los ejemplos del usuario:
   Combustible · Seguros · Honorarios profesionales · Suscripciones y servicios · Alquiler ·
   Impuestos y tasas · Mantenimiento y reparaciones. El usuario agrega las suyas.
4. **Dos preguntas para el contador, que conviene hacer juntas en una sola conversación:**
   **qué impuestos son recuperables** (§5.1, punto 3) y **qué cuenta como respaldo fiscal**.
   Lo segundo salió de B7: hoy sólo `'sinComprobante'` queda del lado sin respaldo, y factura,
   notas, recibo, boleta (un VEP, por ejemplo) y "otro" quedan del lado del contador. Si él no
   toma el recibo o la boleta, es cambiar una constante. Ninguna de las dos bloquea nada: el
   informe muestra total y neto, que son hechos, y no una conclusión que dependa de las
   respuestas.
5. **¿Los proveedores externos comparten la pestaña Cuentas con choferes y proveedores de
   logística, o merecen vista propia?** Abierta a propósito desde B6: Nico quiere usarla antes
   de decidir. A favor de dejarlos juntos: es el mismo gesto (pagar), y el usuario **ya los
   tiene todos juntos en su Excel**, que es la evidencia más fuerte que hay. A favor de
   separarlos: los umbrales de antigüedad, los estados y las alertas fueron pensados para la
   operación logística, y mezclar el seguro de una camioneta con lo que se le debe a un chofer
   puede enturbiar la lectura. **Lo que lo va a decidir con el uso:** si al mirar Cuentas se
   busca "a quién le debo" en general, van juntos; si en la práctica siempre se filtra por tipo
   antes de leer nada, la vista separada ya existía de hecho y conviene hacerla explícita.

---

## 10. Plan de bloques

Cada bloque deja el código compilando. Granularidad por radio de impacto: los dos primeros
tocan tipos que propagan, el resto son agregados.

| # | Bloque | Qué deja |
|---|---|---|
| **B1** | Separación de tipos, sin ensanchar | Rompe el alias: `TipoEntidadLiq` (informe) y `TipoContraparteFin` (Finanzas) declarados aparte, con los mismos tres valores por ahora, y cada sitio clasificado en uno de los dos. `SentidoFin` + `sentidoDeEntidadLiq`, y **toda la clase de §10.1** deja de deducir el lado del tipo de entidad. Reparto de `anular` exhaustivo (PE-16). Cero cambios de comportamiento y cero código muerto |
| **B1b** | Identidad del documento imputable | Las imputaciones pasan a identificarse por `tipo + id`, no sólo por `id`: `reversionesDe`, `quitarImputacionesDe` e `idsDocumentos` (§10.3). Mecánico y no-op con los ids de hoy. Va antes del ensanche, no con él |
| **B2** | Catálogo de categorías, sin UI | `CategoriaComprobante` (campo `nombre`) + servicio con el patrón de `NoDisponibilidadService`, mapeo en `moduloDe()` y log. **El fixture y `matrizBase` no cambian:** están indexados por módulo y `'finanzas'` ya existe, así que una colección nueva del mismo módulo suma 0 celdas — también vale para B3 y B4. Sin pantalla: el ABM es un modal y vive donde se usa el catálogo |
| **B3** | Proveedores externos | Interfaz, servicio, factory, ABM y listado, más el **modal de categorías de B2**, abierto con un botón en esta pantalla —que es donde primero se usa el catálogo— al estilo de Legajos, oculto sin `finanzas.editar`. Acá se cargan las categorías semilla. **Contrato que deja B2: `CategoriaComprobanteService.init()` no lo arranca `HomeComponent`** (abrir un listener de `'finanzas'` en el arranque le daría `permission-denied` a `user`, que es el bug ya registrado para `manager`), así que lo arrancan las pantallas de este bloque |
| **B4** | Comprobantes | Interfaz con el bloque fiscal, factory, alta / edición / anulación con el invariante de totales y la unicidad por entidad. Listado con filtros por período y categoría. El modal de categorías gana su segundo acceso desde acá |
| **B5a** | El ensanche | Crecen los dos tipos y el compilador frena en los once sitios que B1 y B3 dejaron clasificados; cada uno recibe su respuesta. `validarDocumentoImputable` pasa a unión discriminada y absorbe la regla de que el movimiento coincida con el sentido del documento. Lo que es de la cuenta se angosta hasta B6. Cero cambios de comportamiento: la contraparte nueva todavía no se ofrece |
| **B6** | Cuentas, antigüedad y Mayor | **Va antes de B5b, no después.** Un comprobante crea saldo por sí solo, así que la cuenta de una contraparte externa se puede construir y verificar con comprobantes impagos, sin que exista todavía ningún pago — y así, cuando B5b habilite el pago, la cuenta ya está bien en vez de quedar ciega entre un bloque y el otro. `armarCuentas` y los utils aceptando las dos colecciones y **retirando el filtro temporal de B5a**; el lado de una cuenta mixta por el signo del neto; `obtenerEntidad`, `TIPOS_VALIDOS`; y la decisión sobre `idsDocumentos` (§10.3.1), que recién acá se puede tomar con criterio |
| **B5b** | El pago | `armarOpciones` ofrece la contraparte nueva, el modal lista sus comprobantes abiertos, y `registrar`, `anular`, `imputarSaldo`, ajustes y Orden de pago funcionan de punta a punta sobre ella |
| **B7** | Informe por categoría y período | Lo que el usuario reemplaza del dashboard del Excel: gastos por categoría y por mes, con el corte entre comprobantes con respaldo fiscal y sin él, y entre abono y eventual |
| **B8** | Exportación, log y cierre documental | Libros de Excel/PDF, `COLECCIONES_REGISTRO_LOG`, `LimpiezaDemoService`, CLAUDE.md, la skill `modulo-finanzas` y el checklist de migración de este frente |
| **B9** | Carga masiva (condicional) | Sólo si el volumen de §9.1 lo justifica. No es la importación histórica de la migración: es una herramienta recurrente |

### 10.1 La clase completa de "decide el lado comparando contra `'cliente'`"

Relevado en el PASO 0 de B1. Son sitios de Finanzas que deducen el lado o el sentido sin
nombrar el tipo, así que ensanchar la unión **no los rompe**: un proveedor externo caería del
lado "pagar" sin error y sin aviso.

**Decisión (2026-11-24): la clase entera se resuelve en B1, no en B5.** Es la lección del
barrido por símbolo — la clase es más ancha que el símbolo, y dejar la mitad para después
significa que en B5 el compilador frena en cinco lugares mientras otros seis siguen decidiendo
en silencio. Las conversiones son mecánicas y preservan el comportamiento:

| Sitio | Qué decide hoy con `=== 'cliente'` | Bloque |
|---|---|---|
| `ladoDe` (`cuentas-finanzas.util`) | El lado de la cuenta | B1 |
| `tipoMovimientoPara` (`movimiento-fin.util`) | Cobro o pago | B1 |
| `presentarSaldo` (`cuenta-entidad.util`) | "nos debe" / "le debemos" | B1 |
| `motivosAjustePara` (`movimiento-fin.util`) | Incobrable sólo para cliente → sólo del lado que cobra. Mismo comportamiento hoy, y mejor semántica: un incobrable es plata que no vamos a cobrar | B1 |
| El texto de error de `validarDatosMovimiento` | Redacción | B1 |
| `armarLibroCuenta` (`exportacion-finanzas.util`) | Los textos de la hoja | B1 |
| `CuentaEntidadComponent.esCliente` | ≈ 9 textos de la plantilla. Se renombra: el getter significa "lado que cobra", no "es un cliente" | B1 |
| `SaldoSinImputarComponent.esCliente` | Ídem | B1 |
| `obtenerEntidad` (`FinanzasConsultaService`) | **No es un sentido:** es contra qué colección se resuelve la entidad. Necesita la cuarta colección | B6 |

**Invariante verificable al cerrar B1:** dentro de Finanzas, ningún `=== 'cliente'` decide lado
ni sentido. El único lugar donde el tipo de entidad se convierte en sentido es
`sentidoDeEntidadLiq`.

**Estado: hecho en B1 (2026-11-24).** Quedan dos `=== 'cliente'` en Finanzas y ninguno decide
lado: la conversión misma (`sentidoDeEntidadLiq`, en `finanzas.util`) y `obtenerEntidad`, que
elige colección y va en B6. Los dos `esCliente` pasaron a llamarse `esLadoCobrar`. Con la
clase convertida, estos sitios dejaron de ser invisibles: en B5 los frena el compilador, igual
que a los de §10.2.

**Decisión tomada en B1 sobre el lado informe:** las ~12 uniones literales
`'cliente' | 'chofer' | 'proveedor'` escritas a mano en Liquidación y Facturación
(`informe-liq.service`, `informe-liq-factory`, `liquidacion-nueva`, los filtros de borradores,
emitidos, facturados y revertidos, `columnas-liquidacion`, el numerador, `TipoLiqCircuito`)
**no se convierten a `TipoEntidadLiq`**. Nunca usaron el alias, convertirlas no agrega ninguna
protección del compilador, y el tipo del informe no va a crecer — que es justamente el punto
de PE-5. Queda escrito para que en B5 no se "descubra" y se convierta de paso.

### 10.2 Los cinco sitios que sí frena el compilador, y su respuesta real

También del PASO 0. Hoy piden el sentido a la contraparte; con el ensanche de B5 dejan de
poder, y cada uno tiene una respuesta distinta — por eso no sirve una función única que
deduzca el sentido de la contraparte:

| Sitio | De dónde sale el sentido | Bloque |
|---|---|---|
| `CuentaEntidadComponent`, `ladoDe(this.tipo)` | El lado de la **cuenta**, no del documento: con egresos e ingresos a la vez (una nota de crédito), lo más probable es el signo del neto | B6 |
| `armarCuentas` → `cuentaDe(mov.entidad.tipo, …)` | Ídem | B6 |
| `flujoDelMes` → `ladoDe(m.entidad.tipo)` (sólo ajustes; cobros y pagos ya se clasifican por el tipo de movimiento) | Contraparte angostada hasta B6 | B5a |
| `RegistrarMovimientoComponent` → `tipoMovimientoPara(this.entidad.tipo)` | Del tipo de movimiento que el usuario está registrando (`esCobro`) | B5a |
| `validarDatosMovimiento` → `tipoMovimientoPara(d.entidad.tipo)` | **Conserva su regla actual** para las tres entidades; con la contraparte nueva no exige nada antes de leer | B5a |

**Corrección de B5a (2026-11-28), que invalida la versión anterior de esta tabla.** Se había
escrito que el sentido saldría "de los documentos que el ajuste imputa" y que
`validarDatosMovimiento` aplicaría una regla nueva. Las dos cosas son imposibles y la segunda
era peligrosa:

- **El sentido no está donde se suponía.** Una `ImputacionFin` guarda `documento: {tipo, id}`,
  sin sentido, y las imputaciones que recibe `validarDatosMovimiento` son `{idInfLiq, importe}`
  — la validación corre **antes** de las lecturas. Ni `flujoDelMes` ni esa validación tienen
  los documentos.
- **La regla nueva no era equivalente, aflojaba.** Un anticipo o un préstamo no imputa nada,
  así que no hay documentos con qué comparar: hoy un pago a un cliente se rechaza aunque no
  impute, y con la regla nueva habría pasado. Habría debilitado una validación existente
  creyendo preservarla.

La regla "el tipo de movimiento coincide con el sentido del documento" **se muda a
`validarDocumentoImputable`**, que sí lee el documento dentro de la transacción. Para las tres
entidades viejas es redundante y da el mismo resultado.

**Los once sitios, no cinco.** Al ensanchar, los de §10.1 frenan *además* de los cinco de esta
tabla: los dos de `motivosAjustePara` (`RegistrarAjusteComponent` y `validarDatosAjuste`),
`SaldoSinImputarComponent`, `armarLibroCuenta`, `ETIQUETA_TIPO_ENTIDAD` —al `Record` le falta
la clave, así que la etiqueta entra en B5a y no en B6— y `repartirReversiones`, que deja de
compilar exactamente como B1b lo previó.

**Lo que B5a dejó escrito, además:**

- **`sentidoDeDocumento`** (en `movimiento-fin.util`) responde el sentido de cualquier documento
  **con deuda**: un informe por el tipo de su entidad, un comprobante por su campo `sentido`.
  **No cubre `'movimientoFin'` a propósito** — ese documento es el espejo de un cierre de saldo
  o una devolución, y su sentido es el inverso del movimiento que lo imputa: no es una deuda.
  Queda afuera con su chequeo de exhaustividad, así que un cuarto valor no compila hasta
  clasificarlo.
- **`DatosAjusteFin.entidad` también se angostó**, que era la única forma de angostar
  `validarDatosAjuste`. Consecuencia: **no se puede registrar un ajuste sobre una contraparte
  externa hasta que B6 ensanche lo de la cuenta.** Es una restricción real, no un detalle de
  tipos.
- **Tercer filtro invisible de la familia de §10.3**, encontrado al ensanchar: el conteo del
  aviso de `anular` contaba sólo `'informeLiq'`. El compilador no lo frenaba y habría dejado
  los comprobantes externos afuera del conteo sin avisar. Ya usa la clasificación de documento
  con deuda. **El patrón se repite**: en este módulo, un filtro por igualdad sobre el tipo de
  documento es siempre sospechoso.

**Lo que es de la cuenta se angosta hasta B6.** `CuentaEntidadComponent.tipo`,
`DatosExportCuenta.tipo` y los dos sitios de motivos de ajuste pasan a `TipoEntidadLiq`: el
lado de una cuenta entera no se puede resolver por ítem, y `armarLibroCuenta` y los motivos de
ajuste se calculan antes de que haya documentos elegidos. En `armarCuentas` queda un filtro
deliberado de los movimientos de contraparte externa, comentado según PE-16, **que B6 tiene
que retirar**.

### 10.5 El lado de una cuenta mixta, decidido en B6

El problema: una contraparte externa puede tener documentos de los dos sentidos —una factura y
su nota de crédito—, y el lado de la cuenta decidía umbrales, textos y secciones.

**Se resuelve en dos niveles distintos, y ésa es la clave.**

- **Los umbrales de antigüedad van por el sentido del DOCUMENTO**, no por el lado de la cuenta.
  Si los decidiera el lado, una nota de crédito que da vuelta el neto re-clasificaría de golpe
  la antigüedad de todos los documentos de ese proveedor. Para las tres entidades viejas da lo
  mismo que hoy: todos los documentos de un cliente son ingresos y los de un chofer, egresos.
- **El lado de la CUENTA sale de la suma con signo de los DOCUMENTOS abiertos**, cada uno con
  el signo de su sentido, **sin el saldo a favor**. Si suman cero o no hay documentos, desempata
  el sentido de los movimientos con saldo; si tampoco hay, queda del lado habitual de la
  contraparte externa, que es egreso.

  **Por qué no por el neto de la cuenta**, que era la propuesta anterior y estaba mal: el
  `neto` de hoy es el facturado abierto menos el saldo a favor, y **ya puede ser negativo** —un
  cliente con un anticipo mayor que su deuda, o con sólo un anticipo— así que esas cuentas
  habrían saltado de lado y se habrían llevado puesta la alerta del Resumen de clientes con
  saldo a favor y deuda a la vez. Un saldo a favor es una posición transitoria, no la
  naturaleza de la cuenta.

**Los totales en una cuenta mixta:** la nota de crédito entra **restando** en facturado, en su
tramo y en el vencido, que es netear. "Más antigua", el promedio ponderado y el conteo de
críticas se calculan **sólo sobre los documentos del lado de la cuenta**: un crédito a favor no
es deuda que envejece, así que no necesita texto nuevo.

**El Mayor se orienta por el sentido del documento relativo al lado de la cuenta:** en una
cuenta "pagar" una factura egreso va al debe y la nota de crédito al haber; en una "cobrar", al
revés. Lo mismo con los movimientos, que hoy van siempre al haber sólo porque siempre coinciden
con el lado.

**Invariante que simplifica todo esto:** una cuenta tiene documentos de **una sola colección**.
Un proveedor externo no se liquida, así que nunca tiene informes; y el comprobante externo sólo
admite proveedores externos, así que un cliente nunca tiene comprobantes. Lo garantiza el
modelo, no la disciplina.

### 10.3 Precondición dura de B5: imputaciones que se identifican sólo por `documento.id`

Hallazgo del cierre de B1, y la razón de que exista B1b. Hoy no rompe nada porque los ids son
automáticos de Firestore y no colisionan entre colecciones. Rompe **en el momento exacto en
que aparece un tercer tipo de documento**, y más todavía si la apertura de la migración crea
`saldoInicial` con el id de la entidad:

| Pieza | Qué hace hoy | Qué pasaría con ids repetidos entre colecciones |
|---|---|---|
| `reversionesDe` | Agrupa sólo por id y se queda con el `tipo` de la primera imputación | Fusiona dos documentos de distinto tipo en una reversión con el tipo equivocado |
| `quitarImputacionesDe` | Borra toda imputación con ese id | Borra la del otro documento |
| `idsDocumentos` (para `array-contains`) | Guarda ids sin tipo | Trae documentos del tipo equivocado |

**Corregido en B1b:** la versión anterior de esta sección decía que `armarHistoriaComprobante`
no confundía tipos. Era falso — compara sólo `documento.id` contra `liq.idInfLiq`, así que se
confundiría con la misma colisión. Apareció en el barrido de B1b y no en el de B1: una premisa
tomada de una auditoría propia sigue siendo una inferencia. Los filtros de `compensacion.util`
sí estaban cubiertos por el origen `'compensacion'`, que sólo existe sobre `informeLiq`, y aun
así se pasaron a `mismoDocumento` para que la identidad tenga una sola definición.

**Estado: hecho en B1b (2026-11-26).** `reversionesDe`, `quitarImputacionesDe`,
`armarHistoriaComprobante` y los filtros de `compensacion.util` identifican con
`mismoDocumento` (tipo + id). Sin cambios en lo que se escribe a Firestore.

### 10.3.1 Lo que B1b dejó abierto: `idsDocumentos` no tiene ningún lector

Relevado en B1b. Es un campo persistido de primer nivel en cada documento de `movimientosFin`,
lo escriben cinco constructores de `movimiento-fin.util` (`armarMovimiento`,
`acumularImputaciones`, `armarAjuste`, `armarCierreSaldo`, `armarDevolucion`), y **no hay una
sola consulta `array-contains`** en `src`, en `functions/src` ni en `firestore.indexes.json`.
El comentario que lo justificaba describía una intención, no un uso.

En B5 se decide una de dos: aparece el lector para el que fue pensado, o se retira. Retirarlo
cambia lo que se escribe, así que iría con la apertura de la migración y no suelto. Mientras
tanto se escribe en cada movimiento — almacenamiento, que es el recurso que este proyecto
mira, gastado en un campo que nadie lee.

**Se arregla antes del ensanche, no junto con él** — misma lógica que el reparto exhaustivo de
`anular` (PE-16): la guarda va primero, para que la cosa contra la que guarda no pueda entrar
sin ella. Por eso es B1b y no parte de B5.

### 10.4 RESUELTO — `obtenerCompensables`

B1 lo clasificó como `TipoContraparteFin`, junto con los otros dos parámetros de
`FinanzasConsultaService`. Estaba mal: los compensables eran anticipos que se aplicaban a una
**liquidación**, y un proveedor externo no tiene liquidación, así que su parámetro debía ser
`TipoEntidadLiq`. No se cambió en B1 porque no era un no-op y porque el frente de compensaciones
podía hacer desaparecer la función entera.

**Se resolvió dos veces, y la segunda ganó.** En B5a de este frente el parámetro pasó a
`TipoEntidadLiq`. Y después, en el frente **compensaciones fuera de las liquidaciones** (B3,
diciembre 2026), **la función se retiró entera** junto con el resto del lado de escritura de las
compensaciones: su único consumidor era el modal que elegía compensaciones en una liquidación, y
ese gesto ya no existe. `CompensableFin` tampoco. Diseño:
`docs/disenos/compensaciones-fuera-de-liquidacion.md` (CF-7).

**El checklist de migración de este frente se escribe en B8, no después.** Si queda para
cuando llegue el corte, este frente crea deuda nueva justo antes de la migración — que es
exactamente lo que ya costó cinco entradas falsas en el frente anterior.

---

## Avance

- Spec escrita (2026-11-23). Sin código.
- Revisada el mismo día, tras verificar `cuentas-finanzas.util.ts` e `informe-liq-nuevo.ts`:
  PE-13 reescrita (interfaz mínima en vez de reuso de la forma completa), PE-15 agregada
  (vehículo), y **las dos supuestas trabas se cayeron**: ni el volumen ni las compensaciones
  bloquean B1.
- Segunda revisión (2026-11-23), tras el PASO 0 de B1: **B1 se achica y el ensanche de los dos
  tipos se mueve a B5** (PE-5, PE-6), se agrega PE-16 por el hallazgo del reparto silencioso de
  `anular`, y se registran en §10.1 y §10.2 los sitios que el compilador no va a marcar y los
  cinco que sí. El relevamiento también corrigió la baseline de tests: no son 173.
- **No poner cantidades de tests en la documentación.** La cifra de la auditoría del 12/11
  quedó vieja en once días; que la diga `npm run test:ci`, no un archivo.
- Tercera revisión (2026-11-24), tras el PASO 0 corrido en el chat que corresponde: **la clase
  de §10.1 se resuelve entera en B1**, no la mitad en B1 y la mitad en B5. Se suma
  `armarLibroCuenta`, que no estaba relevado. El invariante de cierre de B1 pasa a ser
  greppable: ningún `=== 'cliente'` decide lado ni sentido dentro de Finanzas.
- Dos reportes de PASO 0 sobre el mismo código dieron números distintos (advertencias del build
  y cantidad de callers) porque uno salió de un chat con otro árbol de trabajo. **Los números
  los da el árbol donde se va a aplicar el cambio**, y no se escriben en la instrucción.
- **B1 cerrado y verificado (2026-11-24).** `TipoEntidadFin` no existe más; `TipoEntidadLiq` y
  `TipoContraparteFin` declarados aparte con los mismos tres valores; `SentidoFin` +
  `sentidoDeEntidadLiq` en `finanzas.util`; la clase entera de §10.1 convertida; reparto
  exhaustivo de `anular` (`repartirReversiones`, con interfaz propia). Build con las mismas
  advertencias; tests 422 → 431. Las tres mutaciones fallaron como debían.
- Del cierre de B1 sale **B1b** (§10.3) y la revisión de `obtenerCompensables` (§10.4).
- **B1b cerrado y verificado (2026-11-26).** `mismoDocumento` como única definición de
  identidad, en `reversionesDe`, `quitarImputacionesDe`, `armarHistoriaComprobante` y los
  filtros de `compensacion.util`. Nada de lo que se escribe a Firestore cambió de forma. Tests
  431 → 436. Las dos mutaciones fallaron como debían. Dejó abierto §10.3.1.
- **B2 cerrado y verificado (2026-11-26).** Colección `categoriasComprobante` mapeada a
  `'finanzas'` en `moduloDe()`, servicio con el patrón de `NoDisponibilidadService` (lo
  arrancan las pantallas, no `HomeComponent`), baja lógica por gesto, log en el mismo batch.
  Sin UI: el ABM es un modal y llega en B3. El fixture y `matrizBase` quedaron intactos (380 y
  20 celdas) porque están indexados por módulo. Tests 436 → 452; reglas contra el emulador
  20/20. Deuda nueva registrada en CLAUDE.md: `invariante-rutas.spec.ts` sólo recorre tres
  routings y deja once de feature afuera — hoy ninguno declara `roles`, así que no hay ninguna
  ruta sin verificar todavía.
- **B3 cerrado y verificado (2026-11-27)**, con tres enmiendas antes de commitear que salieron
  de cargar los datos reales: `cuit` opcional, `direccion` reusando la del proyecto, y la
  condición de IVA reusando la unión de la empresa sin ensancharla. El barrido campo por campo
  contra las cuatro entidades existentes es lo que las encontró: §6.1 inventaba formas que el
  proyecto ya tenía. Tests 452 → 492; reglas 20/20 en las dos colecciones.
- De B3 sale una deuda registrada en CLAUDE.md: **cuatro copias de los selects de dirección**
  (Cliente, Chofer, Proveedor y el nuevo), contra `DomicilioService` y la API Georef. Un
  componente común tendría que aceptar una dirección parcial, que las otras tres no admiten.
- **B4a cerrado y verificado (2026-11-28).** Modelo, bloque fiscal, factory, servicio, reglas y
  log del comprobante; sin UI. Las tres facturas reales cierran al centavo. Tests 492 → 555.
  Dos enmiendas antes de commitear: el punto de venta como campo propio (clave de cinco partes)
  y los snapshots que no se refrescan al editar, porque es un documento histórico y no un
  registro vivo. Las guardas de B5 —no se puede cambiar entidad ni sentido de un comprobante
  con importes aplicados— quedaron escritas acá, antes de que exista el pago.
- **Hallazgo que justifica el helper de tolerancia:** la factura real de YPF **no cierra exacta
  en punto flotante**. Con `===` se habría rechazado el primer comprobante real cargado. Lo
  descubrió una mutación, no un test.
- **B4b cerrado y verificado (2026-11-28).** Pestaña "Comprobantes externos" con listado,
  formulario de alta/edición/vista y el segundo acceso al modal de categorías. **Las tres
  facturas reales se cargan con el formulario**, Pan American incluida con sus siete conceptos
  de impuesto, y hay un test por cada una. Tests 555 → 590. Casi toda la lógica del formulario
  salió a un util puro, así que su spec no necesita TestBed.
- **B5a cerrado y verificado (2026-11-28).** Los dos tipos crecieron y los once sitios
  recibieron su respuesta, con la opción A: lo que es de la cuenta se angostó hasta B6. Cero
  cambios de comportamiento; ninguna pantalla ofrece todavía la contraparte nueva. Tests
  601 → 643. La guarda que B1b dejó preparada hizo exactamente lo suyo: sin la rama nueva,
  `repartirReversiones` no compila.
- **Lo que B5a corrigió de esta spec:** el sentido de un documento no estaba donde §10.2 suponía
  —`ImputacionFin` guarda `{tipo, id}` sin sentido— y la "regla nueva" de `validarDatosMovimiento`
  aflojaba una validación existente en vez de preservarla. Las dos cosas están arriba.
- **B6 cerrado y verificado (2026-11-28).** La cuenta de una contraparte externa se arma con
  sus comprobantes abiertos; el filtro temporal de B5a se retiró; `obtenerEntidad` pasó a
  mapeo explícito; `TIPOS_VALIDOS` admite el cuarto tipo. El lado quedó en dos funciones
  separadas (§10.5). `idsDocumentos` se retiró del código, interfaz incluida: los movimientos
  anteriores lo conservan en Firestore como dato inerte al que no hay que creerle. Tests
  643 → 690.
- **Técnica que vale repetir, de B6:** antes de tocar el código se sacó una **foto del
  comportamiento actual** sobre cinco cuentas —dos clientes con casos borde, un cliente normal
  y dos choferes— cubriendo cuentas, antigüedad, estados, alertas, resumen, filas, Mayor y los
  tres libros exportados, y los tests comparan contra ella. Para un refactor cuyo invariante es
  "no cambia nada" es más fuerte que cualquier aserción escrita a mano, y atrapó el caso borde
  del cliente con sólo un anticipo. Sirve para B5b y B7. **Condición para que siga sirviendo:**
  la foto tiene que ser regenerable con un comando documentado, y regenerarla tiene que ser
  deliberado — si no, el día que un test falle legítimamente nadie va a saber qué hacer con un
  JSON de miles de líneas y la salida fácil va a ser desactivar el test.
- **B5b cerrado y verificado (2026-11-29). El núcleo del frente está completo:** se carga el
  gasto, se ve como deuda, se paga y se ve bajar. A una contraparte externa se le paga y nos
  paga, con ajustes, cierre de saldo, devolución, anulación y orden de pago. Tests 693 → 710.
  Tres cosas que salieron del bloque y no estaban pedidas: el Mayor orientando el ajuste por
  sus documentos —sin eso, ajustar una nota de crédito en una cuenta a pagar descuadraba el
  Mayor contra el saldo—, el incobrable exigido sobre un documento ingreso además del lado, y
  las imputaciones pedidas por la UI pasando a llevar el tipo de documento, apoyadas en el
  invariante de una colección por cuenta (§10.5).
- **`flujoDelMes`, decidido en B5b:** los ajustes de contraparte externa quedan **fuera** del
  flujo, con comentario. El flujo es de caja y los ajustes no entran en su neto; derivar su
  sentido habría costado una lectura nueva, porque el comprobante imputado puede estar cerrado
  y no figurar entre los abiertos. El ajuste se ve igual en la cuenta y en el Mayor.

- **B7 cerrado y verificado (2026-11-29).** La pestaña Comprobantes externos alterna entre
  Listado e Informe por categoría: categorías por mes, total y neto por celda, egresos e
  ingresos en tablas separadas, y los filtros de respaldo fiscal, abono o eventual, proveedor
  y vehículo. Agrupa por el **período**, no por la fecha de la factura, que es la distinción
  que el usuario lleva a mano. Es de lo devengado y la pantalla lo aclara. Cálculo en memoria,
  en un util puro; el agregado al estilo `resumenesOp` queda como salida si el volumen lo
  justifica. Tests 710 → 723.

**Dos huecos chicos que quedaron abiertos, para decidir con la pantalla delante:**

- **Los rótulos de devoluciones del Resumen.** Una devolución de un proveedor externo sí cuenta
  en el neto de caja, como corresponde, pero cae bajo "devuelto a clientes" o "devuelto por
  choferes / proveedores", que nombran poblaciones a las que no pertenece. Los renglones están
  partidos por sentido, no por entidad, así que se arregla con rótulos neutros — pero son
  textos que el usuario lee todos los días y conviene mirarlos antes de cambiarlos.
- **La letra chica de todo Finanzas**, incluida la línea que aclara que el informe es de lo
  devengado y no de lo pagado. No es de este frente: va con el resto de las sugerencias
  estéticas del usuario, en el frente de UX.
- **"Historia" no existe para un comprobante externo.** `armarHistoriaComprobante` es sólo de
  `InformeLiq`. El equivalente —alta, pagos, ajustes, con el saldo después de cada evento— es
  útil y no es difícil, pero es una función nueva, no un reuso.
- El frente de recálculo de tarifas cierra primero, con sus pruebas: un cambio verificado no se
  mezcla con uno sin verificar en la misma pasada.

- **B8 cerrado y verificado (2026-11-30).** Exportación de los dos listados y del informe,
  `movimientosFin` sumado a `COLECCIONES_REGISTRO_LOG`, `LimpiezaDemoService` llevándose los
  comprobantes y dejando catálogo y entidades, el checklist de migración del frente en la skill
  `migracion-vantruck`, y una pasada de coherencia sobre `modulo-finanzas` que encontró una
  contradicción y cinco afirmaciones viejas. Tests 723 → 731. **Con el frente cerrado, las tres
  colecciones quedan desplegadas sólo en demo.**
- **Dos cosas del checklist que no estaban pedidas y valen más que el resto del bloque:** un
  comprobante con vehículo **se carga después de la migración de Choferes/Vehículos/Legajos**, y
  un comprobante con pago parcial previo **se carga entero, con el pago aparte** — cargarlo por
  el remanente rompe el invariante `neto + impuestos = total`. La segunda habría aparecido el
  día del corte, con los datos reales adelante.
- **El PDF del informe difiere del Excel a propósito (B8).** Con doce meses el informe son 27
  columnas y un importe no entra en 9,5 mm ni con fuente 6, así que el PDF se parte en dos
  tablas, total y neto, de 14 columnas cada una. **El criterio es qué eje se puede partir:** el
  informe existe para comparar meses, así que partirlo por semestres corta justo el eje que se
  usa; total y neto, en cambio, son dos lecturas que nadie compara entre sí. El porqué está en
  el comentario de la función, porque sin eso el próximo que lo lea lo va a tomar por una
  inconsistencia y lo va a "arreglar". **Límite medido, no probado con un PDF abierto:** con 14
  columnas la fuente es 7 y quedan ~19 mm por mes; un importe de millones necesita ~18,3 mm y
  entra justo, uno de diez millones por mes y categoría se partiría.

### La carga: dos cargas, no una (decidido 2026-11-30)

La pregunta era si arrancar con los pendientes o cargar historia. La respuesta es que **no es
una sola carga**, y lo que las separa es **si el comprobante tiene saldo**, no su fecha:

1. **Pendientes (apertura de saldos).** Todos, **cualquiera sea su fecha, incluso anteriores al
   corte**. Van el día del corte, antes de que la app se use. Una factura de hace ocho meses sin
   pagar tiene que estar, o la cuenta del proveedor miente desde el primer día. Para este grupo
   el corte de la migración **no es un límite**: es un piso que hay que romper.
2. **Pagados (historia).** Hasta donde llegue el Excel y la paciencia. **Van después de salir en
   vivo, de a tandas.** No tienen efecto financiero —comprobante y pago se cancelan, el saldo
   queda en cero— y no alimentan ninguna cuenta ni ninguna antigüedad: alimentan sólo el
   informe por categoría, que es lo que mejora cuanto más hondo sea. Si se cargan pocos meses,
   el informe arranca menos profundo y se profundiza después.

Por qué esto no es lo mismo que el corte de la operación logística: una operación necesita su
cliente, su chofer, su tarifa y su informe, así que cargar meses viejos arrastra un grafo. Un
comprobante externo no tiene grafo —entidad, categoría y a veces vehículo— así que su historia
es mucho más barata por unidad, y el costo real es de **carga de datos**, no de script de
migración.

Consecuencias:

- **El día del corte sólo necesita los pendientes.** Todo lo demás sale del camino crítico.
- **B9 sale del camino crítico con ello.** Si los pendientes son dos docenas, se cargan a mano
  y B9 no hace falta para el corte; si la historia pagada son cientos de filas, B9 se justifica
  **después**, sin presión de fecha.
- **El piso de la historia lo decide el Excel, no la fecha elegida.** En una planilla llevada a
  mano las filas viejas suelen venir incompletas, y un comprobante sin punto de venta y número
  no satisface la clave de unicidad de cinco partes. Conviene mirar hasta dónde alcanza el dato
  antes de comprometer una fecha, en vez de elegirla primero y descubrir el piso cargando.
- **Dependencia ya resuelta de regalo:** los comprobantes con vehículo necesitan la migración de
  Choferes/Vehículos/Legajos hecha. Si la historia va después del corte, esa dependencia ya está
  cumplida sin coordinar nada.

**Para confirmar en el frente de migración, no acá:** el mismo criterio parece valer para las
liquidaciones. Un `InformeLiq` impago anterior al corte tendría que entrar igual que un
comprobante impago, o la cuenta corriente del cliente arranca mal. No está verificado contra el
modelo de Facturación; queda anotado como hipótesis para ese frente.
