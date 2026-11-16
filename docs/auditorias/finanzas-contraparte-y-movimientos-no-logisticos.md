# Auditoría — Finanzas: supuestos sobre la contraparte, deuda del módulo y movimientos ajenos a la logística

Fecha: 2026-11-12 · Rama: refactor

## Alcance

Relevamiento previo al frente "movimientos financieros ajenos a la operación logística"
(seguro, salarios, alquiler, honorarios, impuestos). Eje: **qué supone cada pieza de Finanzas
sobre la contraparte** (hoy Cliente / Chofer / Proveedor) y qué haría con una contraparte que
no sea ninguna de las tres.

Se relevó: `interfaces/movimiento-fin.ts`; `MovimientoFinService`; `FinanzasConsultaService`;
los utils `movimiento-fin.util`, `finanzas.util`, `cuentas-finanzas.util`,
`cuenta-entidad.util`, `resumen-finanzas.util`, `compensacion.util` (sólo
`armarCompensables`), `exportacion-finanzas.util`, `recibo-movimiento.util`;
`NumeradorService.leerProximoNumeroMovimientoFin`; los componentes de
`raiz/finanzas-nueva/` en lo que toca a la entidad (registrar movimiento, cuenta de la
entidad, cuentas, antigüedad, resumen, `enlace-cuenta`); renderers de `servicios/exportacion/`
en el manejo de celdas nulas; `firestore.rules` (`moduloDe`, `permitido`);
`matriz-esperada.json`; `PermisosService`; `COLECCIONES_REGISTRO_LOG`;
`VisualizadorObjetoService`; `LiquidacionVentaService.pagar` / `revertirPago`; routing de
`raiz-routing` y `ajustes-routing` para el punto 14. Barrido documental: `CLAUDE.md`,
`.claude/skills/`, `docs/`, `CHANGELOG.md` y la carpeta versionada `Claude outputs/`.

Quedó afuera: los modales `registrar-ajuste`, `imputar-saldo`, `saldo-sin-imputar`,
`detalle-movimiento` e `historia-comprobante` se leyeron sólo por búsqueda de supuestos de
entidad, no línea a línea; `GeneradorCobrosService` / `GeneradorCircuitoService` (sólo demo)
no se relevaron; el doc de proyecto `claude/diseno-finanzas.md` no está en el repo (sólo las
instrucciones `instruccion-f*-finanzas.md` en `Claude outputs/`). No se corrió el build. Sí se
corrió `npm run test:ci` (punto 15).

## Contradicciones con la documentación vigente

**Punto 14 — las tres entradas de "Deuda abierta" de CLAUDE.md quedaron falsas con el frente
de reglas y matriz** (commits `372e85a`/`1a8bf43` "routing por permiso — manager sin rutas,
Liquidaciones sin user, Ajustes a dev/admin", `e7f4531`, `b594a13`, `2ce8d06`):

1. **"`manager` sin lectura en lo que abre (C1)"** dice que `manager` pasa `canMatch` en seis
   rutas (`clientes`, `choferes`, `op`, `proveedores`, `liquidacion`, `legajos`) y ve la app
   vacía. Falso hoy: en `raiz/raiz-routing.module.ts` ninguna de las 13 rutas lista
   `manager` en `data.roles` (clientes/choferes/op/proveedores/legajos/tarifas:
   dev/admin/user/demo; liquidacion/nuevaFacturacion/vendedores/finanzas/reportes:
   dev/admin/demo; ajustes: `ROLES_AJUSTES`; migracion: dev). `manager` termina en `/limbo`.
   `docs/disenos/reglas-y-matriz-de-permisos.md`, 2.1, lo registra como decisión ("se le
   retiran las rutas, el rol queda declarado sin puertas"). La misma entrada vive en la skill
   `botones-y-permisos` (sección registrada "por el frente eje de sesión (C1)").
2. **"Criterio de acceso de `demo` al módulo Ajustes — decidido, pendiente de aplicar"**.
   Aplicado: `constantes/roles-acceso.ts` define `ROLES_AJUSTES = ['dev', 'admin']` como única
   fuente; la usan el `canMatch` de `ajustes` en `raiz-routing` y el `canActivate` de las cinco
   hijas en `ajustes-routing` (usuarios, registro, registro-log, papelera, empresa); el `<li>`
   del sidebar está gateado con `*appPermiso="'usuarios.ver'"` (dev/admin); el `redirectTo` va
   a `usuarios`. Lo que sigue más amplio son las **reglas**: `permitido()` da `leer` a `demo` en
   `logs`, `papelera`, `historicoSoloLectura` y `configuracion` (y a `user` en `configuracion`).
   Si eso es "desacuerdo" o lectura deliberada (el Recibo / Orden de pago lee `configuracion`,
   y `demo` lee Finanzas) no está dicho en CLAUDE.md; la entrada como está escrita
   ("pendiente de aplicar") ya no describe el código.
3. **"Módulos de `permitido()` sin equivalente en `ModuloReglas`/`matrizBase` —
   `historicoSoloLectura`, `desarrollo` y `vencimientos`"**. Falso en dos sentidos:
   `desarrollo` **sí** está en `ModuloReglas` y en `matrizBase` (`PermisosService`); y los
   ausentes no son tres sino **diez** (`asignaciones`, `informesOp`, `comisiones`,
   `tarifasHistorial`, `legacySoloLectura`, `historicoSoloLectura`, `numeradores`, `logs`,
   `papelera`, `vencimientos`), y su ausencia está declarada **deliberada** en el comentario de
   cabecera de `PermisosService` ("Módulos de permitido() que la UI deliberadamente NO
   consulta") y en `_reglas` de `matriz-esperada.json` ("Esa diferencia es deliberada, no una
   omisión, y permisos.service.spec.ts la afirma en las dos direcciones"). La skill
   `botones-y-permisos` conserva la sección "Deuda abierta — módulos de `permitido()` sin
   equivalente en `ModuloReglas`".

**Punto 15 — premisas confirmadas, con un matiz:**
- `matriz-esperada.json`: la sección `reglas` tiene **19 módulos × 4 acciones × 5 roles =
  380 celdas** (contadas). El archivo tiene además `soloCliente.usuarios` con **20 celdas**
  (no pasa por `permitido()`, sólo se compara contra `matrizBase`): **400 celdas en total**.
  "380" es correcto si se refiere a la matriz de reglas.
- `npm run test:ci`: **173 tests, 173 SUCCESS** (Chrome Headless, corrida del 2026-11-12).

**Documentación de Finanzas vs. código (punto 11):**
- La skill `modulo-finanzas` dice que Antigüedad cuenta "desde la fecha de la factura". Exacto
  para lo que se ve en la pestaña (sólo los `facturado` entran en tramos), pero
  `fechaBaseAntiguedad` (`cuentas-finanzas.util`) tiene fallback a `fechaEmision` y después a
  `fechaCreacion`; no se activa en tramos porque sólo se llama con facturados.
- `CLAUDE.md` → "Deuda abierta" → entrada **Finanzas** no menciona ninguno de los cuatro
  ítems de deuda (sólo checklist de migración, cuentas sin agregado y generadores); de los
  cuatro, sólo el de vendedores aparece en CLAUDE.md (entrada **Vendedores**). Ver punto 11.
- `CHANGELOG.md` ("Frentes de refactor") lista tres de los cuatro: falta "antigüedad a una
  fecha pasada".

**Marco de la instrucción:** no hay contradicciones con el código en lo que afirma el marco.
Un matiz: el marco habla de Cliente, Chofer y Proveedor como contrapartes; en `registrar` los
choferes elegibles son **sólo los directos** (`RegistrarMovimientoComponent.armarOpciones`
filtra `contratacion?.tipo === 'directo'`; el chofer de proveedor se paga vía el proveedor).

## Inventario de archivos

| Archivo | Tipo | Rol |
|---|---|---|
| `interfaces/movimiento-fin.ts` | interfaz | `MovimientoFin`, `EntidadMovimientoFin`, medios, imputaciones, prefijos |
| `interfaces/informe-liq-nuevo.ts` | interfaz | Origen de `TipoEntidadFin` (`InformeLiqNuevo['tipo']`) |
| `servicios/finanzas-nueva/movimiento-fin.service.ts` | servicio | Los seis gestos de escritura |
| `servicios/finanzas-nueva/finanzas-consulta.service.ts` | servicio | Lecturas en vivo y `obtenerEntidad` |
| `servicios/finanzas-nueva/recibo-pdf.service.ts` | servicio | Dibuja el Recibo / Orden de pago |
| `servicios/finanzas-nueva/finanzas-export.service.ts` | servicio | Excel/PDF vía `generarLibro` |
| `servicios/numerador/numerador.service.ts` | servicio | `leerProximoNumeroMovimientoFin` |
| `shared/utils/movimiento-fin.util.ts` | util puro | Validar/armar movimientos, ajustes, cierres, devoluciones |
| `shared/utils/finanzas.util.ts` | util puro | Redondeo, `aplicarImporte`, `estadoFinancieroDe`, tramos |
| `shared/utils/cuentas-finanzas.util.ts` | util puro | `armarCuentas`, `ladoDe`, umbrales y estado de antigüedad, `topVencidos` |
| `shared/utils/cuenta-entidad.util.ts` | util puro | Resumen, comprobantes, Mayor e historia de una cuenta |
| `shared/utils/resumen-finanzas.util.ts` | util puro | Flujo del mes, evolución, alertas |
| `shared/utils/compensacion.util.ts` | util puro | `armarCompensables` (anticipos compensables en una liquidación) |
| `shared/utils/exportacion-finanzas.util.ts` | util puro | Libros de Cuentas, Antigüedad, Movimientos y Cuenta |
| `shared/utils/recibo-movimiento.util.ts` | util puro | `armarDocumentoRecibo` |
| `raiz/finanzas-nueva/modales/registrar-movimiento/` | componente | Elige la entidad entre las tres |
| `raiz/finanzas-nueva/cuenta-entidad/` | componente | Ruta `finanzas/cuenta/:tipo/:id` |
| `raiz/finanzas-nueva/enlace-cuenta.ts` | util | `enlaceCuenta(tipo, id, origen)` |
| `raiz/finanzas-nueva/{cuentas,antiguedad,resumen,movimientos}/` | componentes | Pestañas |
| `servicios/vendedores/liquidacion-venta.service.ts` | servicio | `pagar` / `revertirPago` (punto 13) |
| `interfaces/liquidacion-venta.ts` | interfaz | `LiquidacionVenta` |
| `firestore.rules` | reglas | `moduloDe`, `permitido` |
| `servicios/permisos/permisos.service.ts`, `matriz-esperada.json` | servicio / fixture | Matriz de UI y matriz esperada |
| `servicios/log-registro/registro-log-consulta.service.ts` | servicio | `COLECCIONES_REGISTRO_LOG` |

## Interfaces y tipos

### Punto 1 — Modelo (`interfaces/movimiento-fin.ts`)

```typescript
export interface EntidadMovimientoFin {
  tipo: TipoEntidadFin;
  id: string;
  razonSocial: string;              // chofer: "Apellido Nombre"
  cuit: number;
}
export type TipoEntidadFin = InformeLiqNuevo['tipo'];
// InformeLiqNuevo.tipo: 'cliente' | 'chofer' | 'proveedor'
```

- **Unión cerrada de tres valores**, y no propia: es un alias del `tipo` de `InformeLiqNuevo`.
  Ampliarla amplía el tipo que comparten Finanzas y Liquidación.
- **Espacio de IDs: ID de documento de Firestore (string)** de `clientes` / `choferes` /
  `proveedores`. Verificado en el único lugar de la UI que arma una entidad nueva,
  `RegistrarMovimientoComponent.armarOpciones`, que usa `c.id` / `ch.id` / `p.id` de
  `getClientesActuales()` / `getChoferesActuales()` / `getProveedoresActuales()`, que
  devuelven `ConIdType<T>` (`id` = doc id). En los demás gestos la entidad se copia de un
  `InformeLiqNuevo.entidad` (`RefCliente | RefChofer | RefProveedor`, `id: string`) o de otro
  movimiento (`armarCierreSaldo`, `armarDevolucion`: `{ ...p.mov.entidad }`). No hay ids
  numéricos legacy en `movimientosFin`.
- `cuit: number` es **obligatorio** en el tipo. `razonSocial` es el único nombre (para chofer,
  "Apellido Nombre").
- Snapshot en el movimiento: `entidad` (los cuatro campos). Nada más de la entidad se guarda.

Resto de `MovimientoFin`: `tipo: 'cobro' | 'pago' | 'ajuste'`, `numero`, `fecha`,
`fechaRegistro`, `concepto: 'normal' | 'anticipo' | 'prestamo'`, `motivoAjuste`
(`'incobrable' | 'bonificacion' | 'redondeo' | 'apertura' | 'otro' | null`), `medios[]`,
`total`, `imputaciones[]`, `idsDocumentos`, `totalImputado`, `sinImputar`, `observaciones`,
`estado: 'vigente' | 'anulado'`, `anulacion`, `usuario`.

### Punto 2 — Imputación

```typescript
export type TipoDocumentoImputable = 'informeLiq' | 'movimientoFin';
export interface DocumentoImputable { tipo: TipoDocumentoImputable; id: string; }
export type OrigenImputacionFin = 'directa' | 'saldo' | 'compensacion' | 'cierre' | 'devolucion';
export interface ImputacionFin {
  documento: DocumentoImputable;
  numeroDocumento: string; periodoClave: string | null; fechaFactura: string | null;
  totalDocumento: number; saldoAntes: number; importe: number; fecha: string;
  origen: OrigenImputacionFin;
}
```

- `'movimientoFin'` sólo lo producen `cerrarSaldo` y `registrarDevolucion` (imputación al
  movimiento original + espejo en el original). Todo lo demás imputa a `'informeLiq'`
  (`armarImputacion` siempre escribe `documento: { tipo: 'informeLiq', ... }`).
- `totalImputado = Σ imputaciones.importe`; `sinImputar = total − totalImputado`
  (`armarMovimiento`, `acumularImputaciones`).
- **Qué exige al menos una imputación** (`validarDatosMovimiento`): con `concepto: 'normal'`,
  `imputaciones.length === 0` es error ("Elegí al menos un comprobante a cancelar, o
  registralo como anticipo"). Con `'anticipo'`/`'prestamo'` es al revés: no puede tener
  imputaciones. `'prestamo'` sólo en pagos. Ajustes: `validarDatosAjuste` exige ≥ 1.
  `cerrarSaldo`/`registrarDevolucion` siempre tienen exactamente una (al original).
- **Un movimiento que no imputa contra nada** hoy sólo puede ser un anticipo/préstamo, y
  estructuralmente queda con `sinImputar = total > 0`. Eso lo hace aparecer en:
  `observarMovimientosConSaldo` (consulta `sinImputar > 0`); `armarCuentas` como
  `saldoAFavor` de su entidad; `resumirCuentaEntidad` como saldo a favor; `armarAlertas`
  ("Anticipos sin compensar +60 días" si es pago no-normal); `armarCompensables` (se ofrece
  para compensar en liquidaciones de la misma entidad); el Recibo lo muestra como "A cuenta
  (anticipo / saldo pendiente)"; la tarjeta "Sin imputar" de Movimientos
  (`totalizarMovimientos`). **No existe hoy un movimiento sin imputaciones que se considere
  cerrado**: "saldo sin imputar" = "pendiente de aplicar".

## Servicios y métodos

### Punto 3 — Gestos de `MovimientoFinService` y discriminación por entidad

| Método | Qué hace | Escribe en | Atómico | Dependencia del tipo de entidad |
|---|---|---|---|---|
| `registrar` | Cobro/pago con imputaciones directas o anticipo | `movimientosFin`, `informesLiq`, `numeradores`, `registroLog` | `commitEnTransaccion` | `validarDatosMovimiento` exige `d.tipo === tipoMovimientoPara(d.entidad.tipo)` (**cliente → cobro, cualquier otro → pago**). `validarDocumentoImputable` exige `liq.tipo === entidad.tipo && liq.entidad.id === entidad.id` |
| `registrarAjuste` | AJ sobre informes facturados | ídem | ídem | `motivosAjustePara(tipo)`: `'incobrable'` sólo si `tipo === 'cliente'`; resto bonificación/redondeo/otro. `validarDocumentoImputable` igual que arriba |
| `cerrarSaldo` | AJ contra el `sinImputar` de un movimiento + espejo | `movimientosFin`, `numeradores`, `registroLog` | ídem | No mira la entidad; `motivosCierrePara(mov.tipo)` decide por tipo de **movimiento** (pago → incobrable/redondeo/otro; cobro → redondeo/otro) |
| `registrarDevolucion` | Movimiento inverso contra el `sinImputar` + espejo | ídem | ídem | `tipoDevolucionDe(mov.tipo)`: cobro → pago, cualquier otro → cobro. Por tipo de movimiento, no de entidad |
| `anular` | Revierte imputaciones y quita espejos | `movimientosFin`, `informesLiq`, `registroLog` | ídem | No mira la entidad. Exige cada `informeLiq` imputado en `'facturado'` |
| `imputarSaldo` | Aplica `sinImputar` a informes facturados | `movimientosFin`, `informesLiq`, `registroLog` | ídem | `validarDocumentoImputable(liq, id, mov.entidad)` |

- La discriminación **cliente → cobro / no-cliente → pago** está en dos funciones,
  `tipoMovimientoPara` (`movimiento-fin.util`) y `ladoDe` (`cuentas-finanzas.util`), las dos
  escritas como `tipo === 'cliente' ? … : …`. Un cuarto valor caería del lado pago / a pagar.
- **Puerta de 'facturado'**: `validarDocumentoImputable` (registrar, registrarAjuste,
  imputarSaldo) y la guarda explícita en `anular` sobre cada `informeLiq` leído. Es una puerta
  sobre el **documento**, no sobre la entidad: no aplica a un movimiento sin imputaciones a
  `informeLiq`.
- Los textos de log y de error interpolan `entidad.tipo` y `entidad.razonSocial` tal cual.
- Hallazgo lateral: el `catch` de `registrarDevolucion` registra el error siempre con acción
  `'PAGAR'`, aunque la devolución sea un cobro.

### Punto 6 — Resolución de la entidad

- `FinanzasConsultaService.obtenerEntidad(tipo, id)`: `'chofer'` → `choferes`; `'cliente'` →
  `clientes`; **cualquier otro valor → `proveedores`** (rama `else` del ternario). Devuelve
  `{ nombre, cuit, activo }` o `null`. Su único caller es `CuentaEntidadComponent` (cuenta
  sin informes ni movimientos).
- `RegistrarMovimientoComponent.armarOpciones`: arma la lista de contrapartes desde
  `ClienteService` / `ChoferService` (sólo directos y activos) / `ProveedorService` (activos).
  Es el **único** lugar de Finanzas que elige una contraparte desde cero; todos los demás
  gestos la heredan de un informe o de un movimiento.
- `FinanzasConsultaService.observarCuentaEntidad(tipo, id)`: consulta `entidad.id == id` y
  filtra el tipo en memoria (en informes y en movimientos).
- `armarCompensables` (`compensacion.util`): filtra por `m.entidad.tipo === entidad.tipo &&
  m.entidad.id === entidad.id`.
- No hay otros lectores de `clientes`/`choferes`/`proveedores` en `raiz/finanzas-nueva/` ni en
  los utils de Finanzas.

### Punto 7 — Numeración

`NumeradorService.leerProximoNumeroMovimientoFin(tx, tipo: TipoMovimientoFin)`: el prefijo
sale **sólo del tipo de movimiento** vía `PREFIJO_MOVIMIENTO_FIN` (`cobro: 'RC'`,
`pago: 'OPG'`, `ajuste: 'AJ'`); contador en `numeradores/{prefijo}` dentro de la transacción;
formato `PREFIJO-000001`. No depende de la entidad. `numeradores/RC` es el mismo documento que
usaba el módulo viejo (comentario del método). Reglas: `numeradores` → dev/admin/user
leer/crear/editar; `demo` nada.

## Componentes y puntos de consumo

### Punto 4 — Cuentas: qué pasa con una contraparte que no es ninguna de las tres

Verificado leyendo el código (no ejecutado con un dato así):

- **`armarCuentas` (`cuentas-finanzas.util`) — la cuenta, no la ignora ni rompe.** No enumera
  los tipos: agrupa por clave `${tipo}_${id}` con `cuentaDe`, y asigna `lado: ladoDe(tipo)`,
  que da `'pagar'` para todo lo que no sea `'cliente'`. Un movimiento vigente con
  `sinImputar > 0` de una contraparte nueva genera una fila en **A pagar**, con ese importe en
  `saldoAFavor` ("Anticipos" en la exportación) y `neto` negativo. Un movimiento con
  `sinImputar = 0` no entra (sólo se consultan los que tienen saldo).
- **`cuenta-entidad.util`** (`resumirCuentaEntidad`, `armarMayor`, `armarComprobantesCuenta`,
  `armarHistoriaComprobante`): no enumeran tipos; operan sobre lo que reciben. `presentarSaldo`
  es binario `tipo === 'cliente'` → para otro tipo dice "le debemos" / "a favor nuestro".
  Pero **la pantalla no llega**: `CuentaEntidadComponent` valida el `:tipo` de la ruta contra
  `TIPOS_VALIDOS = ['cliente', 'chofer', 'proveedor']`; con otro valor pone
  `tipo = 'cliente'` y `error = 'Cuenta inválida.'`. Los enlaces a la cuenta (`enlaceCuenta`,
  usados en las cuatro pestañas y en el detalle) llevarían a ese error.
- `resumen-finanzas.util`: `flujoDelMes` clasifica por **tipo de movimiento** (cobro/pago) y
  sólo los ajustes por `ladoDe(m.entidad.tipo)` (→ `ajustesPagar`). `armarAlertas`: "Saldo a
  favor" sólo lado cobrar; "Anticipos sin compensar" = pagos vigentes no-normales con saldo de
  más de `DIAS_ALERTA_ANTICIPO` (60) días, **sin mirar el tipo de entidad**.
- Exportación: `ETIQUETA_TIPO_ENTIDAD[tipo]` (`Record` de los tres) da `undefined` para otro
  valor; los renderers (`formatearCelda` en PDF, `escribirCelda`/`valorParaTabla` en Excel)
  lo pintan como texto vacío (`String(valor ?? '')`): no rompe, deja la celda en blanco.

### Punto 5 — Antigüedad

- **Tramos**: `TramoAntiguedad = '0-30' | '31-60' | '61-90' | '90+'`, `TRAMOS_ANTIGUEDAD` y
  `tramoAntiguedad(dias)` en `shared/utils/finanzas.util.ts`.
- **Umbrales por lado**: `UMBRALES_ANTIGUEDAD` en `cuentas-finanzas.util`
  (`cobrar: { atencion: 60, critico: 90 }`, `pagar: { atencion: 15, critico: 30 }`), usados
  por `estadoAntiguedad`, `estadoCuenta` (por días promedio ponderados; una factura crítica
  sube a "atención"), `marcaCriticas`, `rangoEstadoAntiguedad`. Aparte,
  `DIAS_ALERTA_ANTIGUEDAD = 60` (columna "+60 días", `saldoMas60`) es una constante única
  para **los dos lados**.
- **Fecha base**: `fechaBaseAntiguedad(liq)` = `liq.factura?.fecha ?? liq.fechaEmision ??
  liq.fechaCreacion`. En `armarCuentas`, `resumirCuentaEntidad` y `armarComprobantesCuenta`
  sólo se calcula para `estado === 'facturado'`, así que en la práctica es la fecha de la
  factura.
- **La antigüedad sólo existe sobre `InformeLiqNuevo` facturados.** Los movimientos con saldo
  no tienen antigüedad en `armarCuentas` (sólo suman a `saldoAFavor`); su único cálculo de
  días es la alerta de anticipos (`armarAlertas`, desde `m.fecha`). Una contraparte sin
  informes nunca tendría tramos, estado ni vencido: `estadoCuenta` devuelve `null` y
  `contarPorEstado` no la cuenta; `topVencidos` exige `saldoVencido > 0`.
- **Pantallas que dependen del mismo cálculo**: Antigüedad (`FinanzasAntiguedadComponent`,
  `observarCuentas`), Cuentas (`FinanzasCuentasComponent`, `observarCuentas`), Resumen
  (`FinanzasResumenComponent`: `observarBaseCuentas` → `armarCuentas` →
  `totalizarCuentas` por lado para la posición, `topVencidos` por lado, `armarAlertas`), y la
  Cuenta de la entidad (`resumirCuentaEntidad`, mismos tramos), más los libros Excel/PDF de
  Cuentas y Antigüedad.

### Punto 8 — Exportación y comprobante

- `armarLibroCuentas`: columnas `Cliente` o `Entidad` + `Tipo` (sólo en A pagar, con
  `ETIQUETA_TIPO_ENTIDAD`), `CUIT` (`String(c.cuit ?? '')`), facturado abierto, comprobantes,
  +60 días, antigüedad, sin facturar, "Saldo a favor" (cobrar) / "Anticipos" (pagar), neto.
  Título por lado: "A cobrar · Clientes" / "A pagar · Choferes y proveedores" (`textoLado`).
- `armarLibroAntiguedad`: mismo esquema de entidad, columnas de tramos y estado por lado.
- `armarLibroMovimientos` / `columnasMovimientos(conEntidad)`: Fecha, Número, Tipo, Concepto,
  Entidad (`razonSocial`), Tipo entidad (`ETIQUETA_TIPO_ENTIDAD`), Medios, Total, Imputado,
  Sin imputar, Estado. La nota del pie dice "Sin imputar: saldo a favor del cliente o
  anticipo / préstamo pendiente".
- `armarLibroCuenta`: encabezado `${ETIQUETA_TIPO_ENTIDAD[d.tipo]} ${nombre} — CUIT …`, y
  textos por `tipo === 'cliente'`.
- **Recibo / Orden de pago** (`armarDocumentoRecibo`, dibujado por `ReciboPdfService`):
  título por tipo de movimiento (cobro → RECIBO, pago → ORDEN DE PAGO; ajuste lanza error);
  usa `entidad.razonSocial` y, si es truthy, `entidad.cuit` formateado; datos de la empresa
  desde `ConfiguracionEmpresaService`; tabla de imputaciones con `numeroDocumento`, período,
  fecha de factura; `etiquetaSinImputar` fija por tipo ("Saldo a cuenta (a favor del
  cliente)" / "A cuenta (anticipo / saldo pendiente)"); firma de pago "Recibí conforme:
  {razonSocial} — firma, aclaración y DNI". No lee nada de la entidad viva.

### Punto 9 — Bajas

`movimientosFin` **no tiene baja con papelera**: ni `PapeleraService` ni
`VisualizadorObjetoService` mencionan la colección. El único mecanismo es **anulación**
(`MovimientoFinService.anular`): el documento queda con `estado: 'anulado'` y `anulacion`
(`{ motivo, usuario, fecha }`), conserva número, medios e imputaciones; las consultas filtran
por `'vigente'`. No hay edición. La única eliminación física es `LimpiezaDemoService` (lista
`movimientosFin` entre las colecciones que limpia; sólo demo + dev).

### Punto 10 — Permisos y log de `movimientosFin`

- `firestore.rules`, `moduloDe()`: `'movimientosFin': 'finanzas'` (junto con `informesLiq`,
  `informesLiqSnapshots`, `facturasVinculadas`, `movimientos`, `resumenFinanzas`,
  `resumenOpMensual`, `resumenLiq`, `proforma`, `informesOp*` viejos, `infOpLiq*`).
- `permitido()`: `modulo == 'finanzas' && (r in ['dev','admin'] || (r == 'demo' && accion == 'leer'))`.
  `user` y `manager`: nada.
- `matriz-esperada.json` → `reglas.finanzas`: leer dev/admin/demo; crear/editar/eliminar
  dev/admin. `functions/test-matriz-permisos-rules.mjs` usa `movimientosFin` como colección
  representativa del módulo `finanzas`.
- `PermisosService.matrizBase.finanzas`: idéntico. `mapaModuloReglas`: `facturacion`,
  `liquidaciones` y `finanzas` (ModuloPermiso) → `'finanzas'`.
- Ruta `finanzas` (`raiz-routing`): `roles: ['dev', 'admin', 'demo']`, `lee: ['finanzas', 'entidades']`.
- `COLECCIONES_REGISTRO_LOG` (`registro-log-consulta.service.ts`): **`movimientosFin` no
  figura** (la lista tiene 10: choferes, clientes, proveedores, vehiculos, legajos,
  documentacionHistorial, categoriasDocumentacion, operaciones, asignaciones,
  noDisponibilidades). Ya registrado en CLAUDE.md ("Filtro por colección del Registro de
  actividad incompleto").
- `VisualizadorObjetoService`: sin handler para `movimientosFin` (sólo clientes, choferes,
  proveedores, operaciones).
- Acciones de log que usan los gestos: `COBRAR`, `PAGAR`, `AJUSTAR`, `ANULAR`, `IMPUTAR`
  (y `REIMPRIMIR` en el recibo, según la skill).

## Colecciones de Firestore involucradas

| Colección | Forma | Escribe | Lee |
|---|---|---|---|
| `movimientosFin` | `MovimientoFin` (sin `idMovimiento` en el body) | `MovimientoFinService` (6 gestos); generadores de demo | `FinanzasConsultaService` (por `sinImputar > 0`, por rango de `fecha`, por `entidad.id`, por id) |
| `informesLiq` | `InformeLiqNuevo` (`valoresFinancieros`, `estadoFinanciero`) | Finanzas sólo esos dos campos vía `InformeLiqService.agregarEscrituraInformeLiqParcial` | `FinanzasConsultaService` |
| `numeradores/{RC,OPG,AJ}` | `{ ultimoNumero }` | `NumeradorService` | ídem |
| `configuracion/empresa` | `DatosEmpresa` | `ConfiguracionEmpresaService` | Recibo / Orden de pago |
| `registroLog` | entrada de log | `LogRegistroService.agregarAlBatch` | Registro de actividad |
| `liquidacionesVenta` | `LiquidacionVenta` | `LiquidacionVentaService` | Vendedores |

## Dependencias con otros módulos

- **Liquidación / Facturación**: `TipoEntidadFin` es `InformeLiqNuevo['tipo']`; la imputación
  depende de que el informe esté `'facturado'`; las compensaciones de la liquidación consumen
  movimientos con `sinImputar` (FC1/FC2). Revertir/desvincular exigen `totalCobrado === 0` y
  `totalAjustado === 0`.
- **Entidades** (Clientes, Choferes, Proveedores): contrapartes elegibles desde sus servicios
  en memoria; `obtenerEntidad` lee sus documentos.
- **Vendedores**: hoy sin relación con `movimientosFin` (punto 13).
- Modelo viejo: colecciones `movimientos` y `resumenFinanzas` siguen mapeadas a `'finanzas'`
  en `moduloDe()` hasta la migración (sin código que las lea).

## Inconsistencias y deuda detectada

### Punto 11 — Los cuatro ítems de deuda de Finanzas

| Ítem | Dónde está escrito | Qué dice | ¿Coincide con el código? |
|---|---|---|---|
| Cartera de cheques con ciclo de vida | Skill `modulo-finanzas` ("Frentes aparte"); `CHANGELOG.md` ("Frentes de refactor"); `Claude outputs/instruccion-f10-finanzas.md`; comentario de `MedioMovimientoFin` ("la cartera con ciclo de vida es un frente aparte") | Hoy el cheque es un medio con datos | **Sí.** `TipoMedioFin` incluye `'cheque'` y `'echeq'`; `MedioMovimientoFin` guarda `referencia`, `banco`, `fechaCobro` (puede ser futura). `normalizarMedio` sólo completa esos campos. No hay estado, colección ni gesto de cheque en el código |
| Pago de liquidaciones de vendedores como movimiento (V-a) | Skill `modulo-finanzas`; skill `modulo-vendedores` ("Pagar una liquidación no genera movimiento financiero"); `CLAUDE.md` → Deuda abierta → **Vendedores**; `CHANGELOG.md`; `instruccion-f10-finanzas.md` | Pagar no genera movimiento | **Sí** (ver punto 13) |
| Plazo de pago por entidad | Skill `modulo-finanzas` ("hoy la antigüedad cuenta desde la factura"); comentario de `DIAS_ALERTA_ANTIGUEDAD` ("Sin plazo de pago por entidad todavía (F12)"); `CHANGELOG.md`; `instruccion-f10-finanzas.md` | Antigüedad desde la factura | **Sí**, con el matiz del fallback de `fechaBaseAntiguedad` (sin efecto en tramos). Ninguna interfaz de entidad tiene un campo de plazo usado por Finanzas; los umbrales son por lado, fijos |
| Antigüedad "a una fecha pasada" | Skill `modulo-finanzas` ("hoy al día de hoy"); `instruccion-f10-finanzas.md`. **No** está en `CHANGELOG.md` | Se calcula al día de hoy | **Sí.** Los cuatro componentes calculan `readonly hoy = toISODateString(new Date())` al construirse y se lo pasan a `observarCuentas` / `armarCuentas` / `resumirCuentaEntidad`. La plantilla de Antigüedad no tiene selector de fecha y dice "Antigüedad al día de hoy". Además la base son los informes **abiertos hoy**: un corte pasado no se podría reconstruir sólo con cambiar `hoy` |

En `CLAUDE.md` → "Deuda abierta", la entrada **Finanzas** no menciona ninguno de los cuatro;
sólo V-a aparece, en la entrada **Vendedores**.

### Punto 12 — Pedido del cliente: movimientos ajenos a la logística

**No existe ningún registro escrito de este pedido en el repo.** Barrido de `CLAUDE.md`,
`.claude/` (skills y hooks), `docs/` (README, `auditorias/`, `disenos/`), `CHANGELOG.md` y
`Claude outputs/` (99 archivos, incluidas las 23 instrucciones de Finanzas) buscando, entre
otros: gasto(s), seguro, aseguradora, alquiler, salario, sueldo, honorario, contador,
empleado, oficina, impuestos, egreso, "no logístic", "ajeno", caja chica, centro de costo,
plan de cuentas, contabilidad, "otros movimientos", "movimiento manual". Ninguna coincidencia
se refiere a este pedido (las que aparecen son "contador" de numeradores, "seguro" en el
sentido de "a salvo", "empleado" como el rol `user`, "fecha pasada" de liquidaciones).

### Punto 13 — `LiquidacionVentaService.pagar`

- Hoy: transacción que relee la `LiquidacionVenta`, exige `estado === 'emitida'`, escribe
  `estado: 'pagada'` y `pago: { fecha, observacion }` en `liquidacionesVenta`, y un log
  `PAGAR`. **No toca `movimientosFin`**, no numera, no registra medios ni importe pagado (el
  importe es implícitamente `total`). `revertirPago` vuelve a `'emitida'` con `pago: null` y
  log `REVERTIR`. `anular` sólo sobre emitidas.
- La contraparte es un **vendedor** (`idVendedor`, snapshot
  `vendedor: { apellido, nombre, cuit: number }`), que **no** es ninguna de las tres entidades
  de `TipoEntidadFin`. El documento a cancelar sería una `LiquidacionVenta`, que no es un
  `TipoDocumentoImputable` (el comentario de `DocumentoImputable` en `movimiento-fin.ts` la
  nombra como tipo a sumar: "liquidación de comisiones de venta").
- Hechos que condicionan que ese pago sea un movimiento (sin proponer cómo): (a) la entidad
  no entra en `TipoEntidadFin` ni en `EntidadMovimientoFin`; (b) el documento no entra en
  `TipoDocumentoImputable`, y la puerta `validarDocumentoImputable` y la reversión de
  `anular` sólo saben de `informeLiq` y `movimientoFin`; (c) `LiquidacionVenta` no tiene
  `valoresFinancieros` / saldo / pago parcial: su estado es binario emitida/pagada;
  (d) `liquidacionesVenta` está en el módulo de reglas `'vendedores'` y `movimientosFin` en
  `'finanzas'` (mismos roles hoy: dev/admin escriben, demo lee); (e) `revertirPago` y `anular`
  de Vendedores no saben de movimientos. Es, por estructura, el mismo problema de
  "contraparte que no es una de las tres" que plantea el frente nuevo, más un tipo de
  documento imputable nuevo.

### Otros hechos

- `registrarDevolucion` registra los errores con acción `'PAGAR'` también cuando la
  devolución es un cobro.
- `DIAS_ALERTA_ANTIGUEDAD` (60) se aplica a los dos lados, mientras que los umbrales de
  estado de "pagar" son 15/30: la columna "+60 días" de A pagar no coincide con lo que la
  misma pantalla llama vencido.
- `hoy` se fija al construir cada componente: una pestaña abierta de un día para otro sigue
  calculando con el día anterior.
- `obtenerEntidad` resuelve cualquier tipo que no sea chofer o cliente contra `proveedores`.

## Preguntas abiertas

- Qué muestran hoy las reglas de demo: el archivo `firestore.rules` es la fuente del diseño;
  qué está deployado en demo no se verificó (CLAUDE.md: preguntar a quien deployó).
- Si la lectura de `configuracion`, `logs`, `papelera` e `historicoSoloLectura` que
  `permitido()` sigue dando a `demo` (y `configuracion` a `user`) es deliberada tras cerrar
  Ajustes a dev/admin, o resto pendiente: el código no lo dice.
- `CuentaEntidadComponent`, ante un `:tipo` inválido, además de `error = 'Cuenta inválida.'`
  sigue llamando a `observarCuentaEntidad('cliente', id)`; no se verificó qué renderiza en ese
  caso.
- El doc de diseño `claude/diseno-finanzas.md` (citado en todos los comentarios del módulo)
  no está en el repo: no se pudo verificar si §9.3 o F12 decían algo más sobre contrapartes
  o tipos de documento futuros.
