# Verificación del glosario de Finanzas contra el código (bloque G1)

Fecha: 2026-12-16. Rama `refactor`, árbol limpio en `bebfd300`. Solo lectura: no se tocó código,
tests ni datos. Las líneas citadas son las de ese commit y sirven para ubicar el fragmento de esta
auditoría; la referencia estable es el archivo + la función.

Veredictos: **VERDADERA** / **FALSA** / **PARCIAL** / **NO ENCONTRADA**. En FALSA y PARCIAL se
transcribe lo que dice el código, sin proponer redacción para la guía.

---

## Grupo A

### 1. Sólo se cobra, paga o ajusta sobre una liquidación FACTURADA, validado dentro de la transacción — VERDADERA

**(a) La regla existe.** `shared/utils/movimiento-fin.util.ts`, `validarDocumentoImputable` (L216):

```ts
case 'informeLiq': {
  const liq = doc.liq;
  nombre = `El informe ${liq.numeroInterno ?? doc.id}`;
  if (liq.estado !== 'facturado') {
    throw new Error(`${nombre} está en estado '${liq.estado}': solo se cobra/paga un informe facturado.`);
  }
```

Condición exacta: `liq.estado !== 'facturado'` → lanza. Además exige que el informe sea de la
entidad del movimiento (`liq.tipo !== entidad.tipo || liq.entidad.id !== entidad.id`) y que el tipo
de movimiento coincida con el sentido del documento (salvo el ajuste).

**(b) Adentro de la transacción.** `servicios/finanzas-nueva/movimiento-fin.service.ts`: la llaman
sobre el documento **releído con `leerEnTransaccion`**, dentro del callback de `commitEnTransaccion`,
los tres gestos que imputan a un InformeLiq:

| Gesto | Llamada | Línea |
|---|---|---|
| `registrar` (cobro / pago) | `validarDocumentoImputable(doc, datos.tipo, datos.entidad)` | L94 |
| `registrarAjuste` | `validarDocumentoImputable(doc, 'ajuste', datos.entidad)` | L160 |
| `imputarSaldo` | `validarDocumentoImputable(doc, mov.tipo, mov.entidad)` | L473 |

Lugares inspeccionados para la negación ("sólo"): los seis gestos públicos de
`MovimientoFinService` que escriben (`registrar`, `registrarAjuste`, `cerrarSaldo`,
`registrarDevolucion`, `anular`, `imputarSaldo`). `cerrarSaldo` y `registrarDevolucion` no imputan a
un InformeLiq sino a otro movimiento (imputación espejo, `documento.tipo === 'movimientoFin'`).
`anular` no imputa: revierte, y también exige `liq.estado !== 'facturado'` → aborta (L373). El único
camino que mueve el saldo de un documento es el privado `imputarDocumento`, al que sólo se llega
después de `validarDocumentoImputable`. La ausencia de excepción es confiable.

**La UI también lo bloquea:** `shared/utils/documentos-imputables.util.ts`, `documentosAbiertosDe`
(L63), que usan los modales de registrar movimiento, imputar saldo y registrar ajuste:

```ts
filas = informes
  .filter(l => l.estado === 'facturado' && l.tipo === entidad.tipo && l.entidad.id === entidad.id)
```

y en `cuenta-entidad.component.ts` (`accionesComprobante`) "Ajustar" y "Cerrar diferencia" tienen
`visible: f => f.estado === 'facturado' && f.saldo > 0 ...`.

Observación (fuera de la afirmación, que habla de liquidaciones): un **comprobante externo** se paga
y se ajusta estando `'vigente'`, sin estado "facturado" (rama `comprobanteExterno` de
`validarDocumentoImputable`: `if (c.estado !== 'vigente') throw ...`).

---

### 2. "Facturado" incluye la liquidación declarada sin comprobante — VERDADERA

`servicios/informes-liq/informe-liq.service.ts`, `facturarSinComprobante` (L709) llama al mismo
camino que la vinculación con QR y la manual:

```ts
async facturarSinComprobante(idInfLiq: string): Promise<Resultado<void>> {
  return this.vincularComprobante(idInfLiq, {
    archivo: null,
    clave: null,
    comprobante: 'Sin comprobante',
    armarFactura: (liq, vinculadaPor, fechaVinculacion) => facturaSinComprobante(liq, vinculadaPor, fechaVinculacion),
  });
}
```

y `vincularComprobante` escribe, para los tres orígenes:

```ts
this.agregarEscrituraInformeLiqParcial(escrituras, idInfLiq, {
  estado: 'facturado',
  factura,
  facturaUrl: path,
  valoresFinancieros: vf,
});
```

La diferencia está sólo en `factura.origen === 'sinComprobante'` (sin PDF, sin documento de unicidad).

---

### 3. Total facturado = base + impuestos; coincide con la base en Factura C, sin comprobante y en emitida — VERDADERA (con una observación)

**Nombre en el código.** El campo es **`valoresFinancieros.total`**; la base es `valores.total`. La
función que calcula el total facturado es **`totalFacturado(fiscal)`**,
`shared/utils/factura-electronica.util.ts` (L263):

```ts
export function totalFacturado(fiscal: BloqueFiscalFactura): number {
  return redondear2(sumaDeValores({ neto: fiscal.base, impuestos: fiscal.impuestos }));
}
```

y `vincularComprobante` (L790):

```ts
const vf = this.factory.recalcularValoresFinancieros(liq.valoresFinancieros, totalFacturado(factura.fiscal));
```

- **Sin comprobante:** `facturaSinComprobante` arma `fiscal: { base, impuestos: [] }` → total = base.
- **Emitida:** `emitirBorrador` (L208) y `crearNuevo` escriben `valoresFinancieros` desde
  `valores.total`; `desvincularFactura` lo devuelve a la base:
  `recalcularValoresFinancieros(liq.valoresFinancieros, liq.valores.total)`.
- **Factura C:** `shared/utils/declaracion-factura.util.ts`, `ofreceBloqueFiscal`:
  `return tratamientoIva(tipoComprobante) !== 'sinIva';` y `tratamientoIva` da `'sinIva'` para la
  letra C. El modal `vincular-factura-liq.component.ts` manda
  `impuestos: this.ofreceBloque ? ImpuestosFacturaComponent.valores(this.lineas) : []`.

**Observación (hallazgo):** lo de la Factura C lo garantiza **la UI**, no el servicio:
`vincularFactura` / `vincularFacturaManual` persisten los `declaracion.impuestos` que reciban, sin
mirar la letra. Hoy el único caller con impuestos es ese modal. Además, cualquier factura A/B a la que
no se le declaren impuestos también queda con total = base.

---

### 4. El saldo es total − cobrado − ajustado; ¿qué "total"? — VERDADERA

`shared/utils/finanzas.util.ts`, `saldoDe` (L91):

```ts
/** Invariante: saldo = total − totalCobrado − totalAjustado. */
export function saldoDe(vf: Omit<ValoresFinancierosLiq, 'saldo'>): number {
  const saldo = redondear2(vf.total - vf.totalCobrado - vf.totalAjustado);
```

El `total` es **`valoresFinancieros.total`**: el **facturado** (base + impuestos) desde que se vincula
la factura, y la **base** mientras está emitida (ver ítem 3).

Segundo lugar que lo calcula: `aplicarImporte` (mismo archivo, L127):
`const saldo = redondear2(base.total - base.totalCobrado - base.totalAjustado);`. Misma fórmula
(es la deuda "El invariante del saldo está escrito dos veces", ya registrada). No difieren.

---

### 5. Tramos 0–30 / 31–60 / 61–90 / +90, contados desde la fecha de la factura — VERDADERA

Tramos, `finanzas.util.ts`, `tramoAntiguedad` (L178):

```ts
if (dias <= 30) return '0-30';
if (dias <= 60) return '31-60';
if (dias <= 90) return '61-90';
return '90+';
```

(≤ 0 cae en 0-30; una fecha inválida también: `tramoAntiguedad(dias ?? 0)`.)

Fecha, `shared/utils/cuentas-finanzas.util.ts`, `fechaBaseAntiguedad` (L186):

```ts
return liq.factura?.fecha ?? liq.fechaEmision ?? liq.fechaCreacion;
```

El campo que se lee efectivamente es **`factura.fecha`**: sólo los documentos facturados entran en
tramos (ver ítem 8), así que el fallback a `fechaEmision` no llega a los tramos. Dos matices: en una
liquidación sin comprobante `factura.fecha` **es** la `fechaEmision` congelada (`facturaSinComprobante`:
`fecha: liq.fechaEmision`); en un comprobante externo se lee `c.fecha` (`documentoDeComprobante`).

---

### 6. Umbrales 60/90 clientes, 15/30 choferes y proveedores, con piso "Atención" — PARCIAL

**(a) Los cuatro números: sí.** `cuentas-finanzas.util.ts`, `UMBRALES_ANTIGUEDAD` (L335):

```ts
cobrar: { atencion: 60, critico: 90 },
pagar: { atencion: 15, critico: 30 },
```

Van por **lado de la cuenta** (`cobrar`/`pagar`), no por tipo de entidad: para las tres entidades del
informe coincide (cliente = cobrar; chofer y proveedor = pagar); un proveedor externo puede caer de
cualquiera de los dos lados.

**(b) Contra qué se comparan: el promedio ponderado.** `estadoCuenta` (L391):

```ts
export function estadoCuenta(c: CuentaEntidadFin): EstadoAntiguedad | null {
  const e = estadoAntiguedad(c.diasPromedio, c.lado);
  if (e === 'al-dia' && c.cantidadCriticas > 0) return 'atencion';
  return e;
}
```

con `estadoAntiguedad`: `dias <= u.atencion` → al día; `dias <= u.critico` → atención; si no,
crítico (cobrar) / "Atrasado" (pagar, `etiquetaEstadoAntiguedad`). Un solo lugar; lo consumen
Antigüedad, Resumen y el export (`exportacion-finanzas.util.ts`).

**(c) Qué dispara el piso: el umbral crítico del propio lado, no el tramo +90.** `armarCuentas` →
`cuentaDeGrupo` (L271-275):

```ts
const u = umbralesDeDocumento(d.sentido);
if (dias > u.atencion) c.saldoVencido = redondear2(c.saldoVencido + importe);
if (signo === 1) {
  c.diasMasAntiguo = ...;
  if (dias > u.critico) c.cantidadCriticas++;
```

`umbralesDeDocumento(sentido)` = `UMBRALES_ANTIGUEDAD[ladoDe(sentido)]`. Para un chofer el piso salta
con **una factura de más de 30 días**, no de más de 90. La marca lo dice así:
`marcaCriticas` → `` `${c.cantidadCriticas} fact. +${UMBRALES_ANTIGUEDAD[c.lado].critico}` `` ("1 fact. +30").
Sólo cuentan los documentos del lado de la cuenta (`signo === 1`), y el piso sólo sube "al día" a
"atención".

Lo que no se sostiene: si "pasa el último tramo" se lee como el tramo **+90** de antigüedad, es
falso para choferes y proveedores; el código usa `u.critico` (30 para `pagar`).

---

### 7. "Días prom." es el promedio ponderado por saldo — VERDADERA

`cuentaDeGrupo` (L252-288):

```ts
/** Promedio ponderado por saldo: Σ saldo × días y Σ saldo. */
let suma = 0;
let base = 0;
...
    if (signo === 1) {
      ...
      suma += d.saldo * Math.max(dias, 0);
      base += d.saldo;
    }
...
c.diasPromedio = base > 0 ? Math.round(suma / base) : null;
```

Sólo facturados del lado de la cuenta y con fecha válida. Se calcula en un solo lugar (en la cuenta de
una entidad, `cuenta-entidad.component.ts` `registrar()`, se arma un `CuentaEntidadFin` con
`diasPromedio: null` sólo para pasarlo al modal; no se muestra). Columna "Días prom." en
`finanzas-antiguedad.component.ts` y en el top del Resumen.

---

### 8. "Sin facturar" y "a favor" quedan fuera de los tramos — VERDADERA

Los tramos se calculan en **dos** lugares, y en los dos se excluyen igual:

- `cuentas-finanzas.util.ts`, `cuentaDeGrupo` (L259-268) y
- `cuenta-entidad.util.ts`, `resumirCuentaEntidad` (L136-145):

```ts
if (!d.facturado) {
  c.sinFacturar = redondear2(c.sinFacturar + importe);
  c.cantidadSinFacturar++;
  continue;                       // antes de tocar tramos
}
...
c.tramos[tramo] = redondear2(c.tramos[tramo] + importe);
```

El saldo a favor sale de un bucle aparte sobre movimientos que sólo escribe `saldoAFavor`
(`c.saldoAFavor = redondear2(c.saldoAFavor + signo * m.sinImputar)`), nunca `tramos`.

Lugares inspeccionados: los dos anteriores son los únicos que llaman a `tramoAntiguedad` en código de
la app (grep sobre `src/app`, excluidos specs). Los consumidores leen `c.tramos` /
`resumen.tramos` ya calculados: `finanzas-antiguedad.component.ts` (`porcentajesTramos`,
columnas por tramo), `exportacion-finanzas.util.ts` (L166, L178, L314). El export además lo dice
textual: `'Antigüedad desde la fecha de la factura. Sin facturar y saldo a favor / anticipos son
referencia: no entran en los tramos.'`. La ausencia es confiable.

---

### 9. Redondeo con tope de $ 1.000 — VERDADERA

Constante: `shared/utils/movimiento-fin.util.ts` (L654):

```ts
/** Saldo máximo para "Cerrar diferencia" y tope por comprobante de un
 *  ajuste por redondeo (F50). */
export const UMBRAL_CERRAR_DIFERENCIA = 1000;
```

Es **por comprobante**, no por ajuste. Dónde se valida:

- **Servicio:** `validarDatosAjuste` (L715)
  `if (d.motivo === 'redondeo' && d.imputaciones.some(i => i.importe - UMBRAL_CERRAR_DIFERENCIA > TOLERANCIA_IMPORTE))`,
  llamada por `MovimientoFinService.registrarAjuste` (L136) **antes** de la transacción (es
  validación previa sin lecturas; el importe no depende de lo releído).
- **Cierre de saldo sin imputar:** `validarCierreSaldo` (L867), mismo tope, llamada **dentro** de la
  transacción en `cerrarSaldo` (L224).
- **UI:** el modal `registrar-ajuste.component.ts` llama a la misma `validarDatosAjuste` y propone
  `Math.min(f.saldo, UMBRAL_CERRAR_DIFERENCIA)`; el botón "Cerrar diferencia" de la cuenta sólo se ve
  con `f.saldo <= UMBRAL_CERRAR_DIFERENCIA`. Texto de ayuda: `` `Diferencias chicas: hasta $ ${UMBRAL_CERRAR_DIFERENCIA} por comprobante.` ``

---

### 10. La alerta de anticipos sin imputar dispara a los 60 días — PARCIAL

`shared/utils/resumen-finanzas.util.ts` (L21): `export const DIAS_ALERTA_ANTICIPO = 60;`. Se calcula en
`armarAlertas` (L295-311), por la fecha del movimiento:

```ts
if (m.estado !== 'vigente' || m.tipo !== 'pago' || m.concepto === 'normal' || esCero(m.sinImputar)) continue;
const dias = diasEntreONulo(m.fecha, hoy);
if (dias === null || dias <= DIAS_ALERTA_ANTICIPO) continue;
```

Lo que se sostiene: 60 días ("más de 60", `dias <= 60` no dispara).

Lo que no: **no hay valor para los dos lados**. El filtro `m.tipo !== 'pago'` deja afuera todo cobro:
los anticipos recibidos de clientes no tienen esta alerta. Para clientes existe otra, sin plazo:
"Saldo a favor para imputar" (cuentas del lado `cobrar` con `saldoAFavor > 0` y `saldoFacturado > 0`).
Además el filtro es por tipo de movimiento, no por entidad: un pago con concepto anticipo/préstamo a
cualquier contraparte entra (el título dice "a choferes y proveedores").

---

### 11. El Mayor: emisión, impuestos, renglones separados, sólo con impuestos

Un solo lugar arma las líneas: `shared/utils/cuenta-entidad.util.ts`, `armarMayor` (L349); la pantalla
(`cuenta-entidad.component.ts`) y el export (`exportacion-finanzas.util.ts`, `filaMayor`) consumen
sus `lineas`. La partición viene de `partesDelTotalLiq` (L312).

**11.1 La liquidación entra con su fecha de emisión — VERDADERA.** L366:
`const fecha = liq.fechaEmision ?? liq.fechaCreacion;` (fallback a creación si no tuviera emisión).
Importe del renglón: `emision`, que es `valores.total` (la base) cuando hay impuestos, o el total
financiero entero cuando no.

**11.2 Los impuestos entran con la fecha de la factura — VERDADERA.** L381: `fecha: liq.factura.fecha`,
detalle `` `Impuestos de la factura ${etiquetaComprobante(liq.factura)}` ``.

**11.3 En renglones separados — VERDADERA.** Dos `base.push` distintos (L370 y L381), el segundo con
`orden: 1` (después de la emisión del mismo día, antes de los movimientos).

**11.4 Sólo cuando la factura trae impuestos — VERDADERA.** L380:
`if (impuestos !== 0 && liq.factura) {`, con `impuestos` = Σ `factura.fiscal.impuestos[].importe`
(`partesDelTotalLiq`: `if (esCero(impuestos)) return { emision: <total financiero>, impuestos: 0 };`).
Lugares inspeccionados: `armarMayor` es el único constructor de `LineaMayor` (grep de
`armarMayor(`: la pantalla y la captura de no regresión). `armarHistoriaComprobante` (la "Historia"
de un comprobante, no el Mayor) usa la misma `partesDelTotalLiq`, pero ahí la factura entra **siempre**
como renglón, informativo (`informativa: impuestos === 0`) cuando no hay impuestos. Eso es la
Historia, no el Mayor; en el Mayor la negación se sostiene.

---

### 12. El neto de caja NO incluye ajustes — VERDADERA

`resumen-finanzas.util.ts`, `flujoDelMes` (L148-164):

```ts
const entro = f.cobrado - f.retencionesSufridas + f.devolucionesRecibidas;
const salio = f.pagado + f.anticiposEntregados - f.retencionesPracticadas + f.devolucionesEntregadas;
...
netoCaja: redondear2(entro - salio),
```

Los ajustes van a `ajustesCobrar` / `ajustesPagar` (o se saltean, los de proveedor externo), que no
están en `entro` ni en `salio`. Lugares inspeccionados: `netoCaja` se calcula sólo ahí (grep sobre
`src/app`); `finanzas-resumen.component.html` sólo lo muestra
(`{{ f.netoCaja | formatearValor: '$' }}`, con el texto "dinero que entró − dinero que salió (sin
retenciones)"). La ausencia es confiable. (Las retenciones tampoco entran: se restan.)

---

### 13. Prefijos RC / OPG / AJ; `numeroInterno` sin prefijo — PARCIAL

**RC / OPG / AJ: verdadero.** `interfaces/movimiento-fin.ts` (L72):

```ts
export const PREFIJO_MOVIMIENTO_FIN: Readonly<Record<TipoMovimientoFin, string>> = {
  cobro: 'RC',
  pago: 'OPG',
  ajuste: 'AJ',
};
```

`NumeradorService.leerProximoNumeroMovimientoFin`: `` `${prefijo}-${nuevo.toString().padStart(6, '0')}` `` (RC-000001).

**`numeroInterno` sin prefijo: falso.** El campo se llama `numeroInterno`, pero **el prefijo es parte
del valor**. `servicios/numerador/numerador.service.ts`, `leerProximoNumeroInterno`:

```ts
const prefijos: Record<'cliente' | 'chofer' | 'proveedor', string> = {
  cliente: 'LQCL',
  chofer: 'LQCH',
  proveedor: 'LQPR',
};
...
numeroInterno: `${prefijo}-${nuevo.toString().padStart(4, '0')}`,
```

Y está documentado: `interfaces/informe-liq-nuevo.ts` (`numeroInterno: string | null; // null en
borrador — se asigna al emitir (serie LQCL/LQCH/LQPR)`) y la skill `modulo-liquidacion`. Como el
prefijo viaja en el string, **todo lugar que muestra el número lo muestra con prefijo**: el Mayor
(`referencia: liq.numeroInterno ?? liq.idInfLiq`), la Historia (`` `Emisión ${liq.numeroInterno ?? ''}` ``),
el export de la cuenta (`f.liq.numeroInterno ?? '—'`), el PDF/Excel de la liquidación
(`` `N° ${liq.numeroInterno}` `` en `documento-liq.util.ts`), el nombre del archivo
(`Liquidacion_${liq.numeroInterno ?? 'sin-numero'}_…`), y el Recibo / Orden de pago a través del
snapshot `numeroDocumento` de la imputación. No hay ningún lugar que lo muestre sin prefijo.

---

### 14. Los tres deshacer

**(a) Anular un movimiento devuelve el saldo a la factura — VERDADERA.**
`MovimientoFinService.anular`, en transacción: relee cada InformeLiq imputado y
```ts
const vfAntes = normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total);
const vf = aplicarImporte(vfAntes, acumulado, -rev.importe);
this.informeLiqServ.agregarEscrituraInformeLiqParcial(escrituras, rev.idDocumento, {
  valoresFinancieros: vf,
  estadoFinanciero: estadoFinancieroDe(vf, liq.estadoFinanciero),
});
```
(`acumulado` = `totalCobrado` o `totalAjustado` en un ajuste). Lo mismo para comprobantes externos y,
en un cierre o devolución, el movimiento original recupera su `sinImputar`. Condición: aborta si el
informe ya no está `'facturado'` (L373) — hoy inalcanzable, porque desvincular y revertir exigen nada
cobrado ni ajustado.

**(b) Desvincular vuelve de Facturada a Emitida, bloqueado con cobrado o ajustado — VERDADERA.**
`InformeLiqService.desvincularFactura` (L846), en transacción, sobre `leerFacturado` (exige
`'facturado'`):
```ts
if ((liq.valoresFinancieros?.totalCobrado ?? 0) !== 0) { throw ... 'no se puede desvincular la factura.' }
if ((liq.valoresFinancieros?.totalAjustado ?? 0) !== 0) { throw ... 'anulalos antes de desvincular la factura.' }
...
estado: 'emitido', factura: null, facturaUrl: null, valoresFinancieros: vf,   // vf: total vuelve a la base
```
Condición exacta del bloqueo: `totalCobrado !== 0 || totalAjustado !== 0`. La UI
(`facturacion-facturados.component.ts`, acción `desvincular`) la replica:
`deshabilitada: b => (b.valoresFinancieros?.totalCobrado ?? 0) !== 0 || (b.valoresFinancieros?.totalAjustado ?? 0) !== 0`.

**(c) Revertir una emitida la cancela y sus operaciones vuelven a quedar liquidables — VERDADERA.**
`InformeLiqService.revertirEmitido` (L558), en transacción, sobre `leerEmitido` (sólo `'emitido'`),
bloqueado si `totalCobrado !== 0` (y, defensivo, `totalAjustado !== 0`). Escribe:
- InformeLiq: `estado: 'revertido'` + `reversion` (conserva número, valores y composición);
- cada InformeOp de ese lado: `{ estado: 'activo', idInfLiq: null }`;
- cada operación, `camposReversion`:
  ```ts
  const campos = { [`estado.liquidacion.${lado}`]: false };
  if (estado.ciclo === 'liquidada') campos['estado.ciclo'] = 'cerrada';
  ```

Estado al que vuelven: el **InformeOp a `'activo'`** sin `idInfLiq` (que es lo liquidable), y la
**operación con `estado.liquidacion.<lado> = false`** y, si estaba `'liquidada'`, ciclo `'cerrada'`.
La contraparte no cambia. Mensaje al usuario: "Sus informes vuelven a estar disponibles para
liquidar." UI: `facturacion-emitidos.component.ts`, acción `revertir`,
`deshabilitada: b => (b.valoresFinancieros?.totalCobrado ?? 0) !== 0` (no mira `totalAjustado`; un
emitido no puede tenerlo).

---

## Grupo B

### 15. Medios: efectivo, transferencia, cheque, e-cheq, retención — PARCIAL

`interfaces/movimiento-fin.ts` (L67):
`export type TipoMedioFin = 'efectivo' | 'transferencia' | 'cheque' | 'echeq' | 'retencion' | 'otro';`

Etiquetas, `movimiento-fin.util.ts`, `ETIQUETA_MEDIO` (L54):
```ts
efectivo: 'Efectivo', transferencia: 'Transferencia', cheque: 'Cheque',
echeq: 'E-cheq', retencion: 'Retención', otro: 'Otro',
```

Son **seis**, no cinco: falta **"Otro"**. El modal de cobro/pago los ofrece los seis, en este orden
(`registrar-movimiento.component.ts`):
`['transferencia', 'efectivo', 'cheque', 'echeq', 'retencion', 'otro']`. La devolución ofrece cinco,
sin retención (`saldo-sin-imputar.component.ts`: `['transferencia', 'efectivo', 'cheque', 'echeq', 'otro']`;
y `validarDevolucion`: `'Una devolución no lleva retenciones.'`).

---

### 16. Motivos de ajuste: incobrable, bonificación, redondeo, otro; "otro" exige explicación; botón "Cerrar diferencia" — PARCIAL

Tipo, `interfaces/movimiento-fin.ts` (L66):
`export type MotivoAjusteFin = 'incobrable' | 'bonificacion' | 'redondeo' | 'apertura' | 'otro';`
— **cinco** valores. `'apertura'` ("Saldo de apertura") es para la migración y no se elige en la UI:
`export type MotivoAjusteElegible = Exclude<MotivoAjusteFin, 'apertura'>;` (L650).

Etiquetas (`ETIQUETA_MOTIVO_AJUSTE`): `'Incobrable'`, `'Bonificación'`, `'Redondeo'`,
`'Saldo de apertura'`, `'Otro'`.

Los cuatro elegibles **no valen para todos**: `motivosAjustePara` (L673)
```ts
return sentido === 'ingreso'
  ? ['incobrable', 'bonificacion', 'redondeo', 'otro']
  : ['bonificacion', 'redondeo', 'otro'];
```
Incobrable sólo del lado que cobra (clientes); a choferes y proveedores se les ofrecen tres. Y en el
cierre de un saldo sin imputar los motivos son otros (`motivosCierrePara`: pago →
`['incobrable', 'redondeo', 'otro']`, cobro → `['redondeo', 'otro']`).

"Otro" exige explicación: **sí**. `validarDatosAjuste`:
`if (d.motivo === 'otro' && !d.observaciones) return 'Con motivo "Otro" la observación es obligatoria.';`
(también en `validarCierreSaldo`). Etiqueta del campo: `Observaciones {{ motivo === 'otro' ? '(obligatoria)' : '' }}`.

"Cerrar diferencia": **sí**, es el texto de la acción de fila en la cuenta de la entidad
(`cuenta-entidad.component.ts`, `accionesComprobante` y `accionesComprobanteExterno`:
`label: 'Cerrar diferencia'`) y del botón de confirmación del Swal. Es un gesto aparte del modal de
ajuste: registra un ajuste con `motivo: 'redondeo'` por el saldo completo, sólo visible con saldo
≤ `UMBRAL_CERRAR_DIFERENCIA`. Dentro del modal "Registrar ajuste" el redondeo se elige como motivo
"Redondeo".

---

### 17. El número interno se asigna al emitir; un borrador no tiene número — VERDADERA

`InformeLiqService.crearNuevo` (L939-942):
```ts
let numero: string | null = null;
if (modo === 'emitido') {
  const n = await this.numerador.leerProximoNumeroInterno(tx, d.tipo);
  numero = n.numeroInterno;
```
`emitirBorrador` (L202): `const { numeroInterno, escritura } = await this.numerador.leerProximoNumeroInterno(tx, liq.tipo);`
y escribe `estado: 'emitido', numeroInterno`. Interfaz: `numeroInterno: string | null; // null en
borrador — se asigna al emitir`.

---

### 18. "Préstamo" vs "anticipo": ¿concepto del código o etiqueta de UI? — VERDADERA (es un valor de dominio)

`interfaces/movimiento-fin.ts` (L65):
`export type ConceptoMovimientoFin = 'normal' | 'anticipo' | 'prestamo';` — es un **valor distinto del
campo persistido `concepto`** de `MovimientoFin`, no un tipo de movimiento ni una entidad aparte.

Única regla propia: `validarDatosMovimiento` (L129)
`if (d.concepto === 'prestamo' && d.tipo !== 'pago') return 'Un préstamo solo se registra como pago.';`
(un anticipo puede ser cobro o pago). Fuera de eso se trata igual que el anticipo: las dos no se
imputan al registrarse (`'Un anticipo o préstamo no se imputa a comprobantes al registrarlo…'`), las
dos caen en `anticiposEntregados` del flujo y en la alerta de anticipos, y las dos pueden cerrarse por
incobrable. Se distinguen en las etiquetas (`ETIQUETA_CONCEPTO`: `'Préstamo'`, badge
`bg-warning` en la cuenta, "Préstamo pendiente" en el detalle, "(préstamo)" en el Mayor y el log).

---

### 19. Resumen: los SEIS meses anteriores y los CINCO más vencidos — PARCIAL

Seis: `resumen-finanzas.util.ts` (L17) `export const MESES_EVOLUCION = 6;`, usado en
`finanzas-resumen.component.ts`: `const meses = mesesHasta(mes, MESES_EVOLUCION);` con

```ts
/** Los `n` meses que terminan en `mes`, del más viejo al más nuevo. */
export function mesesHasta(mes: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => sumarMeses(mes, i - n + 1));
}
```

Son seis meses **que terminan en el mes elegido, incluido**, no seis "anteriores". La pantalla lo
dice así: `Evolución · {{ evolucion.length }} meses hasta {{ nombreMesElegido }}`.

Cinco: `cuentas-finanzas.util.ts`, `topVencidos(cuentas, lado, n = 5)` (L419), llamado sin `n`:
```ts
.filter(c => c.lado === lado && c.saldoVencido > 0)
.sort((a, b) => b.saldoVencido - a.saldoVencido || (b.diasPromedio ?? 0) - (a.diasPromedio ?? 0))
.slice(0, n);
```
El número es cinco, uno por lado. "Más vencidos" es por **importe vencido** (`saldoVencido`: saldo
de facturas de más de 60 / 15 días), con desempate por días promedio, no por antigüedad.
Encabezados: "Clientes con más deuda vencida" / "Choferes y proveedores con pagos más atrasados".

---

### 20. A la cuenta se llega clickeando el nombre desde cualquier pestaña — PARCIAL

Ruta `/finanzas/cuenta/:tipo/:id`, armada por `enlaceCuenta` (`raiz/finanzas-nueva/enlace-cuenta.ts`)
o a mano. Pestañas (`finanzas-nueva-control.component.ts`): Resumen, Cuentas, Antigüedad,
Movimientos, Proveedores externos, Comprobantes externos.

| Pestaña | ¿Nombre clickeable? | Dónde |
|---|---|---|
| Resumen | Sí, en el top 5 y en los ítems de las alertas (las tarjetas de posición y flujo no tienen nombres) | `finanzas-resumen.component.html`, `[routerLink]="['/finanzas/cuenta', c.tipo, c.idEntidad]"`; además botón "Ver" |
| Cuentas | Sí | `finanzas-cuentas.component.ts`, `enlace: c => enlaceCuenta(c.tipo, c.idEntidad, 'cuentas')`; además acción "Ver cuenta" |
| Antigüedad | Sí | `finanzas-antiguedad.component.ts`, `enlace: c => enlaceCuenta(c.tipo, c.idEntidad, 'antiguedad')`; además "Ver cuenta" |
| Movimientos | Sí (columna de entidad) | `listado-movimientos.ts`, `enlace: m => enlaceCuenta(m.entidad.tipo, m.entidad.id, 'movimientos')`; también desde el modal de detalle del movimiento |
| Proveedores externos | Sí | `finanzas-proveedores-externos.component.ts`, dos columnas con `enlace: p => this.enlaceCuenta(p)` |
| Comprobantes externos | **No** | `finanzas-comprobantes-externos.component.ts`: columna `{ key: 'proveedor', label: 'Proveedor externo', valor: c => c.entidad.nombreComercial, ... }` sin `enlace`; acciones Ver / Editar / Anular. El informe por categoría tampoco enlaza |

---

## Otras afirmaciones falsas cruzadas en el camino

- **Texto del pie del Resumen**, `finanzas-resumen.component.html`: "**Evolución:** facturado por la
  fecha de la factura (**total del servicio**)". El código suma `valoresFinancieros.total`
  (`armarEvolucion`: `const total = normalizarValoresFinancieros(liq.valoresFinancieros, liq.valores.total).total;`),
  que desde TF-6 es base + impuestos, no el total del servicio. El comentario de la propia interfaz
  `EvolucionMes` ("Σ total de liquidaciones…") y el de `armarEvolucion` sí lo dicen bien.
- **Ejemplos de número de liquidación con seis dígitos** (`interfaces/documento-tabular.ts`:
  `"N° LQCL-000123"`; `documento-liq.util.ts`: `Liquidacion_LQCL-000123_…`): el numerador rellena a
  **cuatro** (`padStart(4, '0')` → `LQCL-0001`). Los movimientos sí van a seis (`RC-000001`).
