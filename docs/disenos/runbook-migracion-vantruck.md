# Runbook — migración de Vantruck al proyecto nuevo

**Qué es:** el orden de ejecución de la migración, de punta a punta. Una sola secuencia. Cada
paso dice qué hace, de qué depende, quién lo ejecuta, cuánto tarda, si se puede volver atrás y
cómo se verifica.

**Qué no es:** la fuente por frente. El detalle de cada pieza sigue en las skills
(`migracion-vantruck`, `modulo-finanzas`, `modulo-facturacion`, `modulo-tarifas`,
`modulo-reportes`, `modulo-vendedores`, `modulo-legajos`). Este documento las ordena y remite a
ellas. Si una skill y este runbook se contradicen en un **orden**, manda el runbook; en el
**contenido** de un paso, manda la skill, salvo lo anotado en "Lo que las mediciones corrigieron
de la skill".

**Las cifras** salen de las mediciones de solo lectura sobre la copia de producción
(`herramientas/mediciones/salida/`, corrida 2026-12-21T19-02-48, que incluye A1–A3, M2 y M3) y
de las cifras medidas que trae la spec del runbook. Donde no hay medición dice "sin medir".
Donde una cifra es una cuenta hecha sobre dos medidas, dice "derivado".

---

## Cómo leer cada paso

Cada paso tiene siempre los mismos renglones:

- **Qué:** una línea.
- **Depende de / lo necesitan:** los pasos que tienen que estar hechos antes, y los que esperan
  a este.
- **Ejecuta:** Nico (en la app o en la consola), una herramienta de `/migracion`, un deploy o un
  comando.
- **Dura:** cifra medida, o "sin medir".
- **Vuelta atrás:** literal. Si no la hay, lo dice.
- **Verificación:** un número o una pantalla.
- **Detalle:** dónde está la checklist original.

Marcas:

- ⛔ **IRREVERSIBLE**: no tiene vuelta atrás por ningún camino.
- 🟧 **IRREVERSIBLE EN EL LUGAR**: dentro del proyecto destino no se puede deshacer. La única
  vuelta es resetear el destino y rehacer la pasada desde el paso 4.2. Antes del switch eso
  sigue siendo posible: el costo es el tiempo.
- 🟥 **SIN DECIDIR / SIN HERRAMIENTA**: el paso hace falta, pero hoy no hay decisión o no hay
  código que lo haga. Bloquea el ensayo hasta resolverse.
- ➕ **AGREGADO**: el paso no estaba en la secuencia de la spec ni en ninguna checklist. Lo
  agregué al ordenar, porque sin él un paso posterior no funciona. Está en "Contradicciones y
  huecos".

---

## La secuencia de un vistazo

| Paso | Qué | Ejecuta | Dura | Vuelta atrás |
|---|---|---|---|---|
| **Fase 0** | **Preparación — HECHA** | | | |
| 0.1–0.7 | PITR, copias programadas, bucket, permiso, export, import, `auth:export` | Nico | export 9 s · import ~8 min | sí |
| **Fase 1** | **Infraestructura del destino** (reversible: se borra el proyecto) | | | |
| 1.1 ➕ | Crear el proyecto destino | Nico, consola | sin medir | borrar el proyecto |
| 1.2 ➕ | Configuración de la app para el destino | código | sin medir | revertir el commit |
| 1.3 | Cloud Functions (6) en `southamerica-east1` | deploy | sin medir | borrar funciones |
| 1.4 | Bucket de Storage, CORS, `storage.rules` | Nico + deploy | sin medir | sí |
| 1.5 | Índices de Firestore | deploy | sin medir | sí |
| 1.6 | `auth:import` de los 5 usuarios | comando | sin medir | borrar usuarios |
| 1.7 | Escribir los 5 `/users` con `role` | Nico, consola | sin medir | sí |
| 1.8 | Verificar los 5 claims | comando | sin medir | — |
| 1.9 | `firestore.rules` | deploy | sin medir | redeploy |
| 1.10 ➕ | Deploy de la app y prueba de humo | deploy | sin medir | sí |
| **Fase 2** | **Limpieza previa en producción** | | | |
| 2.1–2.5 | CUIT, tarifas, numeración, operación ambigua | Nico, app vieja | sin medir | editar de vuelta |
| **Fase 3** | **Ensayo** (la Fase 4 sobre la copia) | | | |
| 3.1–3.5 | Pasada completa, tiempos, diferencias, reset | Nico + herramientas | sin medir | — |
| **Fase 4** | **El corte** | | | |
| 4.1 | Congelar | Nico + usuario | — | sí |
| 4.2 | Export con snapshot e import al destino | comando | 9 s + ~8 min | resetear destino |
| 4.3 | Entidades y vehículos | `/migracion` 🟥 | sin medir | resetear destino |
| 4.4 | Catálogos | Nico, app nueva | sin medir | sí (UI) |
| 4.5 | Legajos | `/migracion` | sin medir | resetear destino |
| 4.6 | `noOperativo` → `noDisponibilidades` | `/migracion` 🟥 | sin medir | resetear destino |
| 4.7 🟧 | Tarifas, por linaje, en orden cronológico | Nico, forms | sin medir | sólo reset |
| 4.8 | Operaciones | `/migracion` 🟥 | sin medir | resetear destino |
| 4.8b ➕🟥 | Tableros de asignaciones de las fechas migradas | sin herramienta | sin medir | resetear destino |
| 4.9 | InformeOp reconstruidos | `/migracion` 🟥 | sin medir | resetear destino |
| 4.10 | Liquidaciones (`informesLiq`) | `/migracion` 🟥 | sin medir | resetear destino |
| 4.11 | Recálculo de `resumenesOp` y de comisiones | `/migracion` | ≈90 min (ver C6) | sí, idempotente |
| 4.12 | Proveedores y comprobantes externos pendientes | Nico, app nueva | sin medir | sí (UI) |
| 4.13 🟧 | Apertura de saldos | `/migracion` 🟥 | sin medir | sólo reset |
| 4.14 | Verificaciones | Nico + mediciones | sin medir | — |
| 4.15 ⛔ | Switch | usuario | — | **punto de no retorno** |
| **Fase 5** | **Después del corte** | | | |
| 5.1 | Reemplazo de rama `refactor` → `main` | git | minutos | sí, con tag |
| 5.2 | `pf-logistics` congelado | Nico | sin medir | sí |
| 5.3 ⛔ | Rotar las anon keys de Supabase | Nico | minutos | no |
| 5.4 | Historia pagada de comprobantes externos | Nico | sin medir | sí (UI) |
| 5.5 ⛔ | Borrar las colecciones legadas del destino | Nico | sin medir | sólo desde el export |
| 5.6 | Primera corrida real del recálculo por vigencia | Nico | sin medir | — |

**Pasos:** 7 en Fase 0, 10 en Fase 1, 5 en Fase 2, 5 en Fase 3, 16 en Fase 4 (los 15 de la
spec más el 4.8b) y 6 en Fase 5: **49 en total**, 43 por ejecutar sin contar la Fase 0.

---

## Fase 0 — Preparación. HECHA

Está hecha. Se documenta porque **0.5, 0.6 y 0.7 se repiten en cada pasada**: en cada ensayo y
en el corte.

| Paso | Qué | Estado | Dónde quedó |
|---|---|---|---|
| 0.1 | PITR activado en los dos proyectos | hecho | **a completar por Nico:** qué dos proyectos y con qué ventana de retención |
| 0.2 | Copias programadas | hecho | **a completar:** frecuencia, retención y bucket de destino |
| 0.3 | Bucket para los exports | hecho | **a completar:** nombre y región del bucket |
| 0.4 | Permiso del service agent de Firestore del destino sobre ese bucket | hecho | — |
| 0.5 | Export con snapshot de `pf-logistics` | hecho | **9 s**, 73,33 MB |
| 0.6 | Import al proyecto de la copia (`vantruck-logistics`) | hecho y verificado | **~8 min**, 96.697 documentos (A1: 53 colecciones bajo `Vantruck/datos` más `users`, ninguna vacía; el total coincide) |
| 0.7 | `auth:export` de `pf-logistics` | hecho | 6 usuarios en Auth; 5 documentos en `/users` |

Ningún registro del repo dice el nombre del bucket, la retención de PITR ni la de las copias.
No las inventé: son los tres huecos de la tabla.

**Lo que hay que mirar antes de repetir 0.5 y 0.6 en el corte:** el import de 0.6 trajo la base
entera, con `logs` y `users` incluidos. En el corte, eso choca con dos decisiones. Ver C1
(`users`) y C2 (`logs`).

---

## Fase 1 — Infraestructura del proyecto destino

Va **antes del corte**, sin tocar producción. **Es enteramente reversible:** si sale mal, se
borra el proyecto destino y se rehace. El orden de 1.3 a 1.9 **no es negociable**: las reglas
consumen el Custom Claim, y si se deployan antes de que los claims existan, todo el proyecto
queda bloqueado (CLAUDE.md, "Cloud Functions", orden de deploy obligatorio).

### 1.1 ➕ Crear el proyecto destino

- **Qué:** proyecto Firebase en Blaze, con Firestore en modo nativo, Authentication con
  email/password, Storage y Hosting.
- **Depende de:** nada. **Lo necesitan:** todos los pasos de la Fase 1.
- **Ejecuta:** Nico, en la consola.
- **Dura:** sin medir.
- **Vuelta atrás:** borrar el proyecto. **La ubicación de Firestore no se cambia nunca:** si se
  elige mal, hay que rehacer el proyecto. Para alinearla con las funciones, la candidata es
  `southamerica-east1`. Ver "Lo que queda abierto", A8.
- **Verificación:** el proyecto aparece en la consola en Blaze, con Firestore en la ubicación
  elegida.
- **Detalle:** no hay checklist. Ver H1.

### 1.2 ➕ Configuración de la app para el destino

- **Qué:**
  - un environment del destino, con su `firebaseConfig` y con
    `functionsRegion: 'southamerica-east1'` declarado;
  - su configuración de build en `angular.json`, con el budget del inicial (aviso 2 MB, error
    3 MB);
  - el alias del destino en `.firebaserc`;
  - el dominio de Hosting en los dominios autorizados de Auth.
- **Depende de:** 1.1. **Lo necesitan:** 1.10, y toda herramienta de `/migracion` que corra
  contra el destino.
- **Ejecuta:** código (un commit), y Nico en la consola para el dominio autorizado.
- **Dura:** sin medir.
- **Vuelta atrás:** revertir el commit.
- **Verificación:** `npm run build:<destino>` compila. El bundle inicial queda dentro del
  budget (hoy 1,53 MB en demo).
- **Detalle:** `migracion-vantruck`, "Deuda abierta — alinear región…" (es el
  `functionsRegion`) y "Checklist — … Lazy loading + fechas", punto 2 (budget). Ver C13.

### 1.3 Cloud Functions

- **Qué:** deploy de las 6 funciones en `southamerica-east1` desde el día cero:
  - `syncRoleClaim`;
  - `crearUsuario`, `editarUsuario`, `editarEmailUsuario` y `eliminarUsuario`;
  - `verificarVencimientosDocumentacion`.
- **Depende de:** 1.1. **Lo necesitan:** 1.7 (es `syncRoleClaim` el que crea los claims) y 4.5
  (la corrida forzada de vencimientos).
- **Ejecuta:** un deploy:
  `firebase deploy --only functions --project <destino>`. Si la CLI pide habilitar Cloud
  Scheduler o elegir una ubicación, es esperable: hay que seguir el prompt.
- **Dura:** sin medir.
- **Vuelta atrás:** borrar las funciones. **En el destino no hay delete + recreate de región:**
  la deuda de región de `pf-logistics` no se paga, desaparece.
- **Verificación:** `firebase functions:list --project <destino>` muestra **6** funciones,
  todas en `southamerica-east1`.
- **Detalle:** CLAUDE.md, "Cloud Functions"; `migracion-vantruck`, "Deuda abierta — alinear
  región de Cloud Functions".

### 1.4 Storage

- **Qué:** bucket creado (no alcanza con el nombre en la config), CORS para el dominio real y
  `storage.rules` desplegadas, con sus tres rutas: `legajos/`, `operaciones/` y `facturas/`.
- **Depende de:** 1.1. **Lo necesitan:** 4.5 (si los legajos traen archivos) y 1.10 (la prueba
  de subida).
- **Ejecuta:**
  - Nico crea el bucket y carga el CORS;
  - deploy: `firebase deploy --only storage --project <destino>`.
- **Dura:** sin medir.
- **Vuelta atrás:** borrar el bucket o redeployar las reglas.
- **Verificación:** se comprueba en 1.10, porque las reglas de Storage exigen el claim y antes
  de 1.8 no hay usuario que lo tenga. Hay que subir y bajar un archivo de legajo desde la app.
  Anotar la región del bucket.
- **Detalle:** `migracion-vantruck`, "Deuda abierta — verificar bucket de Storage…" (las tres
  piezas por separado) y `modulo-legajos`; `modulo-facturacion`, checklist de Facturación
  (`storage.rules` de `facturas/`).

### 1.5 Índices de Firestore

- **Qué:** deploy de `firestore.indexes.json`, con sus 5 compuestos. Entre ellos están los dos
  de las checklists externas: `informesLiq (estado, periodoClave)` (Facturación) e
  `informesLiq (estado, estadoFinanciero)` (Finanzas).
- **Depende de:** 1.1. **Lo necesitan:** las pantallas de Facturación y Finanzas después del
  switch, y las verificaciones de 4.14.
- **Ejecuta:** un deploy:
  `firebase deploy --only firestore:indexes --project <destino>`.
- **Dura:** sin medir. Sobre una base vacía, la construcción es corta. **Conviene que vaya en
  la Fase 1 y no después de cargar los datos.**
- **Vuelta atrás:** redeployar o borrar índices. Es inocuo.
- **Verificación:** la consola muestra 5 índices compuestos, todos en estado "Habilitado":
  - `registroLog (coleccion, timestamp)`;
  - `papeleraEventos (estado, timestamp)`;
  - `informesOp (tipo, estado, fecha)`;
  - `informesLiq (estado, periodoClave)`;
  - `informesLiq (estado, estadoFinanciero)`.
- **Detalle:** `modulo-facturacion` y `modulo-finanzas`, sus checklists.

### 1.6 `auth:import` de los 5 usuarios

- **Qué:** importar al Auth del destino los 5 usuarios que tienen documento en `/users`, con sus
  `uid` originales y sus hashes de contraseña. El 6.º usuario de Auth no se importa.
- **Depende de:** 1.1 y 0.7. **Lo necesitan:** 1.7.
- **Ejecuta:** un comando, `firebase auth:import`, sobre el archivo de 0.7 filtrado a esos 5.
  Necesita los parámetros de hash de `pf-logistics` (algoritmo, clave, separador de sal,
  rondas, costo de memoria), que **Nico** saca de la consola de Auth de `pf-logistics`. Una
  sesión de Claude no lee producción.
- **Dura:** sin medir.
- **Vuelta atrás:** borrar los usuarios del Auth del destino.
- **Verificación:** **5** usuarios en Auth del destino, con los mismos `uid` que en `/users`.
  Cada uno entra con su contraseña de siempre (se prueba en 1.10).
- **Detalle:** la spec del runbook. CLAUDE.md, "Autenticación y roles".

### 1.7 Escribir los 5 `/users` con `role`

- **Qué:** un documento `/users/{uid}` por usuario, con `role` traducido del mapa viejo de
  booleanos (`god` → `'dev'`; `admin`, `manager` y `user` se mantienen). **Acá nacen los
  Custom Claims:** `auth:import` no dispara triggers; la escritura de `/users` dispara
  `syncRoleClaim`.
- **Depende de:** 1.3 y 1.6. **Lo necesitan:** 1.8 y 1.9.
- **Ejecuta:** Nico, en la consola de Firestore o con un script con Admin SDK. **No puede ser
  desde la app:** `crearUsuario` no crea `dev` y genera otro `uid`, y no hay todavía ninguna
  sesión con claim.
- **Dura:** sin medir.
- **Vuelta atrás:** reescribir los documentos.
- **Verificación:** 5 documentos, cada uno con un `role` de los cinco válidos.
- **Detalle:** CLAUDE.md, "Custom Claims + Cloud Function `syncRoleClaim`". **Ver C1:** un
  import posterior que traiga `users` pisa estos documentos.

### 1.8 Verificar los 5 claims

- **Qué:** confirmar que cada usuario tiene el claim `role` igual al de su documento.
- **Depende de:** 1.7. **Lo necesita:** 1.9, que no se ejecuta sin esto.
- **Ejecuta:** un comando, `firebase auth:export` del destino.
- **Dura:** sin medir. Esperar a que `syncRoleClaim` haya corrido 5 veces (logs de la función).
- **Vuelta atrás:** no aplica.
- **Verificación:** en el export, **5 de 5** tienen `customAttributes` con `role`, y coincide con
  el documento.
- **Detalle:** CLAUDE.md, "Cloud Functions", orden de deploy.

### 1.9 `firestore.rules`

- **Qué:** deploy de `firestore.rules` tal como está en `refactor`. Lleva en `moduloDe()` las
  colecciones de todos los frentes:
  - Finanzas: `movimientosFin` y `configuracion`;
  - Facturación: `informesLiqSnapshots` y `facturasVinculadas`;
  - comprobantes externos: `categoriasComprobante`, `proveedoresExternos` y
    `comprobantesExternos`;
  - Reportes: `informesOp` y `resumenesOp`;
  - Vendedores: `comisionesVenta` y `liquidacionesVenta`;
  - Tarifas: `tarifas`, `tarifasEspeciales` y `registrosOpEventuales`;
  - `asignaciones` y `noDisponibilidades`.
- **Depende de:** 1.8. **Recién entonces.** **Lo necesita:** 1.10.
- **Ejecuta:** un deploy:
  `firebase deploy --only firestore:rules --project <destino>`. Antes, la batería de tests de
  reglas contra el emulador (`functions/test-*-rules.mjs`).
- **Dura:** sin medir.
- **Vuelta atrás:** redeployar la versión anterior.
- **Verificación:** todos los `test-*-rules.mjs` en verde contra el emulador, y en 1.10 cada rol
  entra y ve lo que le corresponde.
- **Detalle:** CLAUDE.md, "Security Rules"; cada checklist de frente, punto "Reglas".
  `migracion-vantruck`, checklist de comprobantes externos, punto 1.

### 1.10 ➕ Deploy de la app y prueba de humo

- **Qué:** deploy de Hosting con el build del destino, y entrar con cada uno de los 5 usuarios.
- **Depende de:** 1.2 a 1.9. **Lo necesitan:** 4.3 en adelante (las herramientas de
  `/migracion` corren en la app) y 4.15.
- **Ejecuta:** un deploy y Nico.
- **Dura:** sin medir.
- **Vuelta atrás:** redeployar.
- **Verificación:**
  - los 5 usuarios entran;
  - el `dev` ve `/migracion`;
  - un archivo de legajo sube y baja (verifica 1.4);
  - las pantallas abren vacías sin errores de consola.
- **Detalle:** no hay checklist. Ver H1.

---

## Fase 2 — Limpieza previa en producción

La hace **Nico, desde la app de producción, como usuario**. Va **antes de la copia final** del
corte (4.2). Si se hace después, hay que rehacerla en el destino. Las cifras son de la copia del
2026-12-21: hay que repetir la medición sobre la copia fresca del ensayo para ver si cambiaron.

**Vuelta atrás de toda la fase:** editar de vuelta desde la app. **Toca producción:** cada cambio
queda en el log viejo de `pf-logistics`. **Sin verificar:** que la app de `main` permita hacer
2.2, 2.3 y 2.4 sin pasar por la consola (C12).

| Paso | Qué | Cifra medida | Verificación (sobre la copia siguiente) |
|---|---|---|---|
| 2.1 | Corregir los CUIT que no pasan módulo 11 | **20**: 17 choferes y 3 clientes (M2-7). Uno de los choferes no tiene 11 dígitos | M2-7: "Fallan módulo 11" en 0 |
| 2.2 | Las dos vigentes duplicadas de `tarifasEspProveedor` | 1 colisión: misma entidad, misma `fecha`, 2 versiones (M2-2) | M2-2: colisiones de `tarifasEspProveedor` en 0 |
| 2.3 | `numeroInterno` duplicados `LQCH-670` y `LQCH-672` | 2 repetidos, cada uno ×2 (M3-6) | M3-6: repetidos de `LQCH-` en 0 |
| 2.4 | La versión fuera de orden de `historialTarifasPersCliente` | 1 inversión (M2-2) | M2-2: inversiones en 0 |
| 2.5 | La operación ambigua de las dos AAA111 | 1 operación, 1 chofer con un dominio repetido en su `vehiculo[]` (A3, M2-6) | A3: "repetidos dentro del mismo chofer" en 0. **M2-6 va a seguir dando 1** (ver C11) |

- **Ejecuta:** Nico, en la app vieja.
- **Dura:** sin medir.
- **Lo necesitan:** 4.2. Para el ensayo, alcanza con que el ensayo tome nota de lo que
  encuentra.
- **Detalle:** `migracion-vantruck`, "Checklist — … tipos de factura", punto 1 (CUIT). Lo demás
  sale de las mediciones.

**Lo que esta fase no cubre y las mediciones muestran:** M2-2 encuentra **8** casos de versiones
del mismo día en las familias de tarifas, y la Fase 2 corrige 2. Ver C8.

---

## Fase 3 — El ensayo

**Qué es:** la Fase 4 entera, pasos 4.2 a 4.14, corrida sobre una copia fresca, con las
herramientas ya construidas. Se anotan las diferencias y se mide cuánto dura cada paso de verdad.
Sin switch.

| Paso | Qué |
|---|---|
| 3.1 | Copia fresca: repetir 0.5 y 0.6 (y 0.7) contra el destino del ensayo |
| 3.2 | Correr 4.3 a 4.14 en orden, con las herramientas de `/migracion` |
| 3.3 | Anotar el tiempo real de cada paso: llena la columna "Dura" de este runbook |
| 3.4 | Anotar cada diferencia: lo que la herramienta no hizo, lo que hubo que hacer a mano, lo que la verificación no dio. Cada una se convierte en un cambio de herramienta o en una entrada de este runbook |
| 3.5 | Volver el destino a cero para la pasada siguiente (pregunta abierta, abajo) |

- **Ejecuta:** Nico y las herramientas.
- **Dura:** sin medir. Es justamente lo que mide.
- **Vuelta atrás:** no aplica. Nada de esto toca producción.
- **Verificación:** las mismas de 4.14. **Propuesta de criterio para pasar al corte**, a
  confirmar por Nico: una pasada completa sin intervención manual no prevista y con todas las
  verificaciones de 4.14 en verde.

### Pregunta que el ensayo tiene que contestar: cómo se vuelve el destino a cero

De la respuesta depende cuántos ensayos son prácticos. Las opciones:

1. **Borrar la base y recrearla** en el mismo proyecto. Conserva funciones, reglas, índices,
   Auth y Storage (la Fase 1 no se repite). Hay que medir:
   - cuánto tarda el borrado;
   - si el id de la base queda disponible enseguida;
   - si los índices y las reglas sobreviven al recrear la base.
2. **Una base nombrada aparte por pasada** en el mismo proyecto. Esto es sin verificar: hay que
   confirmar que la app, las reglas, los índices y las funciones (`syncRoleClaim` escucha
   `users/{uid}` en la base por defecto) funcionan contra una base que no es `(default)`.
3. **Un proyecto nuevo cada vez.** Repite la Fase 1 entera en cada pasada.

**Lo que no sirve:** volver a importar encima. Un import de Firestore pisa los documentos con el
mismo id, pero **no borra los demás**. Todo lo que creó la pasada anterior (`vehiculos`,
`tarifas`, `informesOp`, `informesLiq`, `movimientosFin`…) quedaría.

---

## Fase 4 — El corte

Del 4.1 al 4.14, **todo pasa en el destino**. `pf-logistics` está congelado y no se toca: **la
vuelta atrás de cualquiera de esos pasos es siempre, en última instancia, no hacer el switch** y
que el usuario siga en `pf-logistics`. Cada paso dice además cómo se corrige en el lugar, si se
puede.

### 4.1 Congelar

- **Qué:** el usuario deja de trabajar en `pf-logistics`. Desde acá, nadie escribe en
  producción.
- **Depende de:** la Fase 2 terminada y la Fase 3 aprobada. **Lo necesita:** 4.2 (el export
  tiene que ser posterior a la última escritura).
- **Ejecuta:** Nico, con el usuario.
- **Dura:** lo que dure el corte.
- **Vuelta atrás:** sí. El usuario vuelve a trabajar en `pf-logistics`.
- **Verificación:** la última entrada de `logs` de `pf-logistics` es anterior al momento del
  congelamiento. **Sin decidir:** cómo se impide físicamente que alguien escriba (ver A9).
- **Detalle:** la spec del runbook.

### 4.2 Export con snapshot e import al destino

- **Qué:** repetir 0.5 y 0.6 contra el destino.
- **Depende de:** 4.1 y la Fase 1 completa. **Lo necesitan:** todos los pasos siguientes.
- **Ejecuta:** un comando (`gcloud firestore export` / `import`), Nico.
- **Dura:** export **9 s**, import **~8 min** (con la base entera; sin `logs` debería bajar, sin
  medir).
- **Vuelta atrás:** resetear el destino (3.5) y reimportar.
- **Verificación:** conteo por colección contra A1 de la copia fresca. **Con dos excepciones
  que no están decididas:**
  - `users` no puede entrar, o pisa 1.7 (C1);
  - `logs` no viaja (C2).
- **Detalle:** la spec del runbook. Ver C1 y C2 antes de ejecutar.

### 4.3 Entidades y vehículos 🟥

- **Qué:**
  - clientes, choferes **con sus vehículos explotados**, proveedores y vendedores, al modelo
    nuevo;
  - `migrarTarifasHabilitadas` después;
  - las asignaciones de vendedores pasadas a `Cliente.comisionesVenta`.
- **Depende de:** 4.2. **Lo necesitan:** 4.5, 4.6, 4.7, 4.8 y 4.12 (comprobantes con vehículo).
- **Ejecuta:** herramienta de `/migracion`. Los servicios de `servicios/migracion/`
  (`ChoferMigrationService`, `ClienteMigrationService`, `ProveedorMigrationService`) se
  escribieron para demo. Tienen nombres de backup fijos (`_backup_choferes_20260531`…) y cruzan
  chofer y proveedor por CUIT. **No sirven tal como están** (C15).
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Orden interno obligatorio:**
  1. **Antes de que la migración de clientes descarte el `idCliente` viejo**, armar el mapa
     `idCliente viejo → id de documento`. Las asignaciones de los 3 vendedores lo necesitan
     (checklist de Vendedores, punto 2).
  2. Entidades (`migrar<Entidad>`), dejando `tarifaTipo` en el documento a propósito.
  3. `migrarTarifasHabilitadas()`: lee `tarifaTipo`, arma `tarifasHabilitadas` y lo quita.
  4. Vehículos: un documento por elemento de `vehiculo[]`. **Sin unicidad global de `dominio`.**
     La categoría se normaliza tomando el `nombre` de la tarifa por `catOrden`: 32 variantes de
     nombre en 7 categorías, y `catOrden` coincide siempre (M2-3).
  5. Borrar `idTarifa` y `tarifaAsignada`, y quitar el `idXxx` guardado dentro del documento.
  6. "Fecha de nacimiento de choferes" (`/migracion`): simular y ejecutar.
- **Verificación:**
  - **65** clientes, **118** choferes, **29** proveedores, **3** vendedores y **148**
    documentos de vehículo, con **129** dominios distintos (A1, A3);
  - cada chofer conserva su tipo de `contratacion` (y su proveedor, si es de proveedor):
    "Chequeo del día del corte", punto 1;
  - ninguna entidad con `idTarifa` o `tarifaAsignada`;
  - cada entidad con al menos una entrada en `tarifasHabilitadas` (los choferes de proveedor
    quedan en `null`), y los niveles revisados a mano;
  - los 3 vendedores con sus asignaciones en `Cliente.comisionesVenta`.
- **Detalle:** `migracion-vantruck`:
  - "Checklist — migración de Tarifas", pasos 2, 3 y 7;
  - "Deuda abierta — … Choferes/Vehículos/Legajos";
  - "Chequeo del día del corte";
  - "Checklist — … Ficha de entidad".

  `modulo-vendedores`, checklist, punto 2.

### 4.4 Catálogos

- **Qué:**
  - categorías de documentación;
  - categorías de comprobante (la semilla propuesta está en §9 de
    `comprobantes-y-pagos-a-proveedores-externos.md`);
  - `configuracion/empresa` (Ajustes → Datos de la empresa: lo usan el Recibo y la Orden de
    pago).
- **Depende de:** 1.10. Es independiente de 4.3: puede ir en paralelo. **Lo necesitan:** 4.5
  (las categorías de documentación) y 4.12 (las categorías de comprobante).
- **Ejecuta:** Nico, en la app nueva. Las categorías de documentación también las crea
  `LegajoMigracionService.crearCatalogoCategorias`, si se usa esa herramienta en 4.5.
- **Dura:** sin medir.
- **Vuelta atrás:** sí, desde la UI.
- **Verificación:** `configuracion/empresa` existe, y un Recibo de prueba la muestra (en el
  ensayo).
- **Detalle:** `modulo-finanzas`, checklist, punto 2; `migracion-vantruck`, checklist de
  comprobantes externos, punto 4.1.

### 4.5 Legajos

- **Qué:** legajos al modelo nuevo, resolviendo `idChofer` viejo → chofer migrado. Después,
  forzar una corrida de `verificarVencimientosDocumentacion`.
- **Depende de:** 4.3 (por `idChofer`) y 4.4 (categorías). **Lo necesita:** 4.14.
- **Ejecuta:** `/migracion`, con `LegajoMigracionService` revisado (C24), y una corrida manual de
  la función.
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Verificación:**
  - **118** legajos que cruzan uno a uno con los 118 choferes;
  - los **8** huérfanos tratados según lo que se decida (A4);
  - **67** sin documentación, y **59** con **269** entradas de documentación (M2-4);
  - **160** entradas con `fechaVto`, y **109** sin vencimiento, todas con `sinVto` verdadero
    (M2-1, M2-4);
  - la colección `vencimientos` reconstruida después de la corrida.

  Al usuario hay que avisarle que "por vencer" pasa de 30 a 45 días.
- **Detalle:** `migracion-vantruck`, "Deuda abierta — … Choferes/Vehículos/Legajos" y
  "Checklist — … Lazy loading + fechas", puntos 1, 4 y 5; `modulo-legajos`.

### 4.6 `noOperativo` → `noDisponibilidades` 🟥

- **Qué:** traducir la no disponibilidad vieja (sólo choferes) a `noDisponibilidades`.
- **Depende de:** 4.3 (choferes). **Lo necesita:** el tablero, desde el switch.
- **Ejecuta:** herramienta de `/migracion` (no existe).
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Verificación:** **74** documentos de origen; **23** con `activa: true`; **8** con `hasta`
  nulo (de ellos, 2 activos); **0** `idChofer` sin resolver (M2-5). El número esperado depende
  de si viajan los 74 o sólo los activos (C18).
- **Detalle:** `docs/disenos/no-disponibilidad.md`, "Datos de la colección anterior"; CLAUDE.md,
  "Deuda abierta", migración de `noOperativo`.

### 4.7 Tarifas 🟧 IRREVERSIBLE EN EL LUGAR

- **Qué:** cargar a mano, con los formularios, cada linaje en orden cronológico real:
  1. primero la General;
  2. después las Especiales y las Personalizadas;
  3. al final, las eventuales (`registrosOpEventuales`).

  El `vigenciaDesde` se deriva (abajo). Las Especiales viejas se traducen a `AlcanceTarifa`:
  `idCliente === 0` → `{tipo:'entidad'}`; distinto de 0 → `{tipo:'entidadCliente', idCliente}`.
- **Depende de:**
  - 4.3, por el `idCliente` de las Especiales de alcance `entidadCliente`, y porque las
    Especiales de chofer y proveedor necesitan las categorías de vehículo ya normalizadas;
  - y la General antes que cualquier Especial: **una Especial nueva copia las categorías de la
    General que rige en su `vigenciaDesde`**.

  **Lo necesita:** 4.8.
- **Ejecuta:** Nico, con los forms (`tarifas.editar`). Las eventuales, con `/migracion`
  (`TarifaMigrationService`: previsualizar y confirmar), **después de corregir el parseo de
  `fecha`** (D7): las **459** de `tarifasEventuales` son `YYYY-MM-DD` (M2-1), y el código
  actual las corre un día.
- **Dura:** sin medir. Volumen (M2-2, por familia):

  | Familia | Versiones | Entidades |
  |---|---:|---:|
  | General | 9 de chofer, 10 de cliente y 6 de proveedor (se funden en un linaje: C7) | 1 |
  | Especial de cliente | 21 | 5 |
  | Especial de chofer | 13 | 6 |
  | Especial de proveedor | 5 | 3 |
  | Personalizada de cliente | 26 | 7 |

  Son unas 90 cargas de formulario antes de descontar las del mismo día (C8), más las 459
  eventuales.
- **Vuelta atrás:** 🟧 **ninguna en el lugar.** La guarda de fecha es estricta (una versión nueva
  rige desde el día siguiente a la cabeza). No existe cancelar una versión programada ni corregir
  la cabeza (CLAUDE.md, "Deuda abierta", 0.7 y 0.8), y **una versión olvidada no se puede
  insertar después en el medio**. Un error obliga a resetear el destino y rehacer desde 4.2.
  Conviene preparar la planilla de cargas en el ensayo y seguirla al pie de la letra.
- **Derivación de `vigenciaDesde`:** en el historial viejo, `fecha` es la del **reemplazo**, no
  la del inicio. Ordenado el historial de una entidad por fecha:
  - cada versión empieza donde terminó la anterior;
  - la vigente empieza en su propia `fecha`;
  - **la más vieja de cada linaje tiene inicio desconocido** (A1).
- **Verificación:**
  - antes de cargar, la consulta A5 de linajes (raíces, bifurcaciones, retrodatadas, intervalos
    vacíos), que tiene que dar 0 de cada una;
  - después, por linaje, la cantidad de versiones igual a la planilla, y la vigente hoy igual a
    la vigente de `pf-logistics`;
  - `registrosOpEventuales`: 459, con la fecha igual a la de su operación.
- **Detalle:** `migracion-vantruck`, "Checklist — migración de Tarifas a Vantruck", pasos 4 y 5,
  y "Checklist — … vigencia de tarifas y recálculo", punto 1; `modulo-tarifas`.

### 4.8 Operaciones 🟥

- **Qué:** cada operación vieja al modelo nuevo, con los snapshots históricos **como están** y
  los valores **trasladados, no recalculados**.
- **Depende de:** 4.3 (entidades y vehículos) y 4.7 (tarifas, si reciben `tarifaAplicada*`:
  A3). **Lo necesitan:** 4.8b, 4.9, 4.10 y 4.11.
- **Ejecuta:** herramienta de `/migracion`. El método está "por diseñar"
  (checklist de Tarifas, paso 6); `OperacionMigrationService` sólo tiene limpiezas de demo.
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Lo que la herramienta tiene que hacer:**
  1. **Descartar las 37** con fecha inválida: 15 no interpretables, 21 de 2012 y 1 de 2027.
     Todas están abiertas y ninguna aparece en una liquidación ni en una `factura*` (M3-5).
  2. **Numerar desde cero** ordenando por **`(fecha, idOperacion)`**. El desempate es
     obligatorio: la migración tiene que dar el mismo resultado en cada pasada. Quedan
     **9.222** operaciones (derivado: 9.259 − 37), y el numerador de operaciones termina en el
     último número asignado.
  3. **Resolver el vehículo** contra `op.chofer.vehiculo[]` de la propia operación, por
     `patenteChofer`. Con más de un candidato, la primera coincidencia. Medido: 9.258 resuelven
     con uno solo y 1 es ambigua (M2-6).
  4. **Traducir el estado** (M3-8). Esta tabla es lo que exigen los invariantes del modelo nuevo
     (CLAUDE.md, "Estado de la operación"), **a confirmar en el diseño de la herramienta**:

     | Estado viejo | Operaciones | `ciclo` | `liquidacion` | `proforma` |
     |---|---:|---|---|---|
     | facturada | 8.109 | liquidada | cliente y chofer | — |
     | facCliente | 586 | cerrada | cliente | — |
     | facChofer | 228 | cerrada | chofer | — |
     | facChofer + facCliente | 97 | liquidada | cliente y chofer | — |
     | proformaCh | 40 | cerrada | — | chofer |
     | facCliente + proformaCh | 1 | cerrada | cliente | chofer |
     | abierta | 40 (37 se descartan, quedan 3; derivado) | abierta | — | — |

  5. **`valoresNuevos`, `adExtra` y `datosTarifaEventual`**, sin `valores`, `tarifaTipo`,
     `datosTarifaPersonalizada` ni `adExtraConcepto`.
  6. **`resumenProcesado: true` en las 9.219 cerradas**, porque 4.11 las va a sumar. Hoy está
     ausente en 8.376 (M2-6). Sin esto, una baja posterior no resta lo que el Recálculo sumó
     (CLAUDE.md, "Deuda abierta", baja y restauración).
  7. **`listaParaCerrar: null`** en las 3 abiertas.
- **Verificación:**
  - **9.222** operaciones, numeradas sin huecos;
  - la distribución de `ciclo` igual a la de la tabla;
  - ninguna sin `valoresNuevos`;
  - el `op.chofer.id` de cada abierta resuelve a un chofer migrado ("Chequeo del día del
    corte", punto 2).
- **Detalle:** `migracion-vantruck`, "Checklist — migración de Tarifas", paso 6, y "Restricción
  — operaciones abiertas al corte"; `modulo-operaciones`.

### 4.8b ➕🟥 Tableros de asignaciones de las fechas migradas

- **Qué:** un documento de `asignaciones` por fecha con operaciones migradas, con un item por
  operación.
- **Por qué hace falta:** `editarOperacion`, `bajaOperacion`, `bajaOperacionCerrada` y
  `restaurarOperacion` rechazan con "Inconsistencia: no existe tablero de asignaciones para la
  fecha…" si la fecha de la operación no tiene tablero. Sin este paso, **ninguna operación
  migrada se puede editar, dar de baja ni restaurar** desde la app.
- **Depende de:** 4.8. **Lo necesita:** el switch (4.15).
- **Ejecuta:** sin herramienta y sin decidir. Hay dos fuentes candidatas:
  - construirlos desde las operaciones;
  - o traducir los **401** de `tableroDiario` (A1).
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Verificación:** cada fecha con operaciones tiene su tablero, y cada operación tiene su
  item, con `idOperacion` coincidente.
- **Detalle:** ninguna checklist lo cubre. Ver C4.

### 4.9 InformeOp, reconstruidos desde las operaciones 🟥

- **Qué:** el par de InformeOp (cliente y chofer o proveedor) de cada operación cerrada, armado
  desde la operación. **No se copian** de `informesOp*` ni de `infOpLiq*`: hay dos generaciones,
  27 operaciones sin el par completo y 1 huérfano (M3-8).
- **Depende de:** 4.8. **Lo necesitan:** 4.10 y 4.11. **Comparte ids con 4.10** (C9).
- **Ejecuta:** herramienta de `/migracion` (no existe).
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Verificación:**
  - **18.438** InformeOp (derivado: 9.219 cerradas × 2), sin duplicados por lado;
  - cada operación cerrada con `informeOpCliente` e `informeOpChofer` apuntando a ellos;
  - en cada InformeOp, `datosOperacion.tarifaAplicada` igual a la `tarifaAplicada*` de su lado
    en la operación (checklist de vigencia, punto 2; aplica si A3 se decide por asignarla).
- **Detalle:** la spec del runbook; `modulo-reportes` y `modulo-liquidacion`.

### 4.10 Liquidaciones (`informesLiq`) 🟥

- **Qué:** cada `resumenLiq` y cada `proforma` a `InformeLiqNuevo`:
  - conservan su `numeroInterno` y su `fechaEmision` real;
  - viejo `'anulado'` → nuevo `'revertido'`;
  - `periodoClave` en todos;
  - en todo `'emitido'` o `'facturado'`, `estadoFinanciero: estadoFinancieroDe(valoresFinancieros)`;
  - los `descuentos[]` se trasladan como están.
- **Depende de:** 4.8 y 4.9. **Lo necesitan:** 4.11 (comisiones, por las liquidadas) y 4.13.
- **Ejecuta:** herramienta de `/migracion` (no existe).
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Datos medidos que la herramienta tiene que tratar:**
  - **2.158** `resumenLiq`: chofer 1.049, cliente 871 y proveedor 238. Son 2.156 emitidos y 2
    anulados (M3-1).
  - **5** `proforma`, todas borrador de 2026-12.
  - Numeración: prefijos `LQCH-` / `LQCL-` / `LQPR-`, uno a uno con el tipo. 23, 48 y 5 huecos;
    los huecos se conservan. `numeroInterno` vacío en las 5 `proforma` y en 1 `resumenLiq`
    (M3-6).
  - `periodoClave`: no se deriva de `periodo`, que no es un período calendario (A5). Sale de
    `anio` + `mes` en 1.195 y de `fecha` en las 963 que no tienen `anio` (M3-4; las 822 sin
    `periodo` tienen todas `fecha` válida).
  - Descuentos: **274** renglones en **241** liquidaciones, todos de chofer (M3-3).
  - El estado en que entran las 2.156 emitidas **no está decidido**, y de eso depende la
    apertura (C10).
- **Verificación:**
  - **2.163** documentos (derivado: 2.158 + 5) o los que resulten de C10;
  - los numeradores en **LQCH 1069, LQCL 919 y LQPR 243** (M2-8);
  - Σ `total` por tipo igual a la de `resumenLiq`, calculada sobre la misma copia. **Esa suma no
    está medida hoy:** hay que agregarla a `herramientas/mediciones`;
  - ningún `'emitido'` o `'facturado'` sin `estadoFinanciero` o con uno distinto de
    `estadoFinancieroDe(valoresFinancieros)`.
- **Detalle:**
  - `modulo-facturacion`, checklist de Facturación;
  - `modulo-finanzas`, checklist, punto 3;
  - `migracion-vantruck`, "Checklist — … editarInformeOp", puntos 2 y 3.

### 4.11 Recálculo de `resumenesOp` y de comisiones

- **Qué:** reconstruir `resumenesOp` (Reportes) y `comisionesVenta` (Vendedores) desde las
  operaciones migradas.
- **Depende de:** 4.8, con todas las operaciones ya traducidas. Una operación sin `valoresNuevos`
  o sin `tarifaAplicada` (y que no sea eventual) es un error del aporte y **bloquea la
  ejecución** (C5). Las comisiones dependen también de 4.3 (asignaciones de vendedores). **Lo
  necesita:** 4.14.
- **Ejecuta:** `/migracion` → Recálculo de resúmenes y Recálculo de comisiones (rol dev y el id
  del proyecto escrito). En cada uno, primero simular un rango.
- **Dura:** **≈90 minutos**, la cifra de la spec. Ver C6: probablemente no es la de esta
  herramienta.
- **Vuelta atrás:** sí. Los dos son idempotentes: se vuelven a ejecutar.
- **Verificación:**
  - la re-simulación de los dos da **0 diferencias**;
  - los Reportes muestran meses con datos desde 2025-01;
  - en la simulación de comisiones, revisar las operaciones cuyo cliente cambió de vendedor.
- **Detalle:** `modulo-reportes`, "Recálculo" y checklist de Reportes; `modulo-vendedores`,
  "Recálculo" y checklist, punto 3.

### 4.12 Proveedores externos y comprobantes externos (tanda de pendientes)

- **Qué:** con la app nueva, en este orden:
  1. las categorías (si no se hizo en 4.4);
  2. los proveedores externos;
  3. **todos los comprobantes con saldo, cualquiera sea su fecha.**

  La historia pagada va después del switch (5.4). Un comprobante con un pago parcial anterior se
  carga entero, y el pago se registra con su fecha real.
- **Depende de:** 4.4, y 4.3 para los comprobantes con vehículo. **Lo necesita:** 4.13 (las
  cuentas tienen que tener toda la deuda).
- **Ejecuta:** Nico, a mano en la app.
- **Dura:** sin medir. Depende de cuántos pendientes haya en el Excel.
- **Vuelta atrás:** sí, desde la UI (anular el pago, dar de baja el comprobante). Sin verificar
  para cada caso.
- **Verificación:** la cantidad y el Σ saldo de comprobantes pendientes igual al Excel; el
  informe por categoría abre sin errores.
- **Detalle:** `migracion-vantruck`, "Checklist — … comprobantes y pagos a proveedores
  externos", puntos 3 y 4; `modulo-finanzas`, checklist, punto 6.

### 4.13 Apertura de saldos 🟥 🟧 IRREVERSIBLE EN EL LUGAR

- **Qué:** llevar la cuenta de cada entidad al saldo real del Excel del usuario, que es la
  **fuente de verdad** (no lo emitido por la app), con un **ajuste de partida al corte**.
- **Depende de:** 4.10 (el estado de las liquidaciones: C10) y 4.12. **Lo necesita:** 4.14.
- **Ejecuta:** herramienta de `/migracion` (no existe), que pasa por
  `MovimientoFinService.registrarAjuste` o reproduce su guarda (`validarDocumentoImputable`). El
  motivo `'apertura'` no se elige en la UI.
- **Dura:** sin medir.
- **Vuelta atrás:** 🟧 un AJ imputado sólo se quita anulándolo, y sólo si el informe sigue en
  `'facturado'`. **Un ajuste imputado sobre un informe que no esté en `'facturado'` nace
  atrapado y no lo quita ningún camino existente.** Además, la numeración `AJ-` consumida no
  vuelve. Un error obliga a resetear el destino.
- **Lo que hay que construir** (no alcanza con cargar datos): el lugar donde aterriza el ajuste
  (A2). Si es un documento de apertura sintético, es el `'saldoInicial'` de la checklist de
  Finanzas: un tipo nuevo de `TipoDocumentoImputable`, con rama en `DocumentoConDeuda` y en
  `repartirReversiones`, que no compilan sin ella. Es código.
- **Lo que las mediciones dicen de la fuente:**
  - en la base no hay ningún dato de cobro: `totalCobrado` en 0 en las 1.067 liquidaciones con
    `valoresFinancieros`, y `saldo === total` en cada una (M3-2);
  - `resumenFinanzas` tampoco: discrepa con `resumenLiq` (cliente 840,3 M contra 958,0 M) y es
    el total emitido, no un saldo. **No viaja ni sirve de fuente;**
  - los préstamos ("prestamo n/6") ya están neteados en los totales y no se tratan aparte.
- **Verificación:**
  - **ningún AJ vigente con imputado un informe que no esté en `'facturado'`**;
  - el saldo de cada entidad igual al Excel, conciliado con la empresa entidad por entidad;
  - la antigüedad muestra sólo lo impago.
- **Detalle:**
  - `modulo-finanzas`, checklist, puntos 4 y 5, y "El ajuste atrapado";
  - `migracion-vantruck`, "Restricción — saldos de apertura de Finanzas" y "Restricción — los
    anticipos ya neteados…".

### 4.14 Verificaciones

Todas, en este orden. Cualquiera que falle detiene el switch.

| # | Verificación | Número esperado | Fuente |
|---|---|---|---|
| V1 | Correr `herramientas/mediciones` sobre el destino | cada conteo del destino contra lo esperado de 4.3 a 4.13 | este runbook |
| V2 | Choferes: `contratacion` igual que en la copia | 118 de 118 | "Chequeo del día del corte", 1 |
| V3 | Abiertas: `op.chofer.id` resuelve | 3 de 3 (derivado) | "Chequeo del día del corte", 2 |
| V4 | Validación del lote sobre las abiertas | 0 `valoresDesfasados` | "Chequeo del día del corte", 3; "Restricción — operaciones abiertas…" |
| V5 | InformeOp: `tarifaAplicada` igual a la de la operación | todos los no anulados | checklist de vigencia, 2 |
| V6 | Re-simulación de resúmenes y de comisiones | 0 diferencias | 4.11 |
| V7 | `informesLiq` con `estadoFinanciero` consistente | 0 inconsistentes | checklist editarInformeOp, 3 |
| V8 | AJ de apertura sobre informes en `'facturado'` | 0 fuera de `'facturado'` | "Restricción — saldos de apertura" |
| V9 | Saldos por entidad contra el Excel | 0 diferencias | 4.13 |
| V10 | Tableros: toda operación con su item | 0 sin item | 4.8b |
| V11 | Cada rol entra y ve lo suyo; un legajo sube y baja | 5 de 5 | 1.10 |
| V12 | Editar, dar de baja y restaurar una operación migrada de prueba, y volver a dejarla como estaba | sin error | 4.8b |

- **Ejecuta:** Nico y la herramienta de mediciones.
- **Dura:** sin medir.
- **Vuelta atrás:** no aplica.
- **Lo que no va acá:** la "primera verificación del día del corte" de la skill (abrir
  `ajustes/registro` con el histórico de `logs`). Con `logs` fuera del destino no tiene objeto
  (C3).

### 4.15 Switch ⛔ PUNTO DE NO RETORNO

- **Qué:** el usuario entra por la URL nueva y empieza a trabajar.
- **Depende de:** 4.14 en verde. **Lo necesita:** toda la Fase 5.
- **Ejecuta:** el usuario, con Nico.
- **Dura:** —
- **Vuelta atrás:** **hasta que el usuario carga su primer día de trabajo en el destino**, volver
  es no usar la URL nueva: `pf-logistics` está intacto y congelado. **A partir de esa primera
  carga, volver a `pf-logistics` deja de ser una opción realista:** lo cargado en el destino no
  existe en producción, y no hay camino del modelo nuevo al viejo.
- **Verificación:** el usuario carga una operación y la ve en el tablero.
- **Avisos al usuario, el mismo día:**
  - "por vencer" pasa de 30 a 45 días;
  - el camino nuevo de los anticipos: registrar el anticipo en Finanzas, facturar la liquidación
    por su total e imputar con "Imputar saldo". **No se usa más el renglón de ajuste**, o hay
    doble descuento.
- **Detalle:** `migracion-vantruck`, "Checklist — … compensaciones", puntos 2 y 3, y "Checklist
  — … Lazy loading + fechas", punto 5.

> **— Desde acá no hay vuelta a `pf-logistics`. —**

---

## Fase 5 — Después del corte

### 5.1 Reemplazo de rama `refactor` → `main`

- **Qué:** `main` pasa a ser `refactor`. Es un reemplazo, no un merge: `main` no compila contra
  el modelo nuevo.
- **Depende de:** 4.15. Antes, revisar `git log --oneline refactor..main` contra la tabla "Lo
  que existe sólo en `main`".
- **Ejecuta:** git, Nico.
- **Dura:** minutos.
- **Vuelta atrás:** sí, si antes se deja un tag sobre el `main` viejo.
- **Verificación:** `git log --oneline refactor..main` no muestra nada que no esté en la tabla
  con su decisión.
- **Detalle:** `migracion-vantruck`, "Lo que existe sólo en `main`".

### 5.2 `pf-logistics` congelado

- **Qué:** `pf-logistics` queda como respaldo y como archivo del histórico. Ahí sigue `logs`, con
  55.887 documentos.
- **Depende de:** 4.15.
- **Ejecuta:** Nico. **Sin decidir cómo** (A9).
- **Dura:** sin medir.
- **Vuelta atrás:** sí.
- **Verificación:** nadie puede escribir en `pf-logistics`, y el histórico se puede leer.
- **Detalle:** la spec del runbook.

### 5.3 Rotar las anon keys de Supabase ⛔ IRREVERSIBLE

- **Qué:** rotar en Supabase las anon keys que quedaron en el historial de git.
- **Depende de:** 4.15, y saber qué se hace con las facturas que estén en Supabase (C19).
  **Después de rotar, la app vieja de `pf-logistics` ya no llega a Supabase:** por eso va
  después del punto de no retorno.
- **Ejecuta:** Nico, en Supabase.
- **Dura:** minutos.
- **Vuelta atrás:** no. Una key rotada no vuelve.
- **Verificación:** la key vieja es rechazada.
- **Detalle:** `modulo-facturacion`, "Deuda abierta", camino viejo; `migracion-vantruck`,
  "Checklist — … Lazy loading + fechas", punto 6.

### 5.4 Historia pagada de comprobantes externos

- **Qué:** cada comprobante pagado, con su pago (para que quede en saldo cero), de a tandas.
- **Depende de:** 4.15. Antes, medir el Excel: hasta dónde vienen completas las filas (punto de
  venta y número).
- **Ejecuta:** Nico, a mano o con la carga masiva (B9, no existe), según el volumen.
- **Dura:** sin medir.
- **Vuelta atrás:** sí, desde la UI.
- **Verificación:** las cuentas y la antigüedad no se mueven; el informe por categoría crece.
- **Detalle:** `migracion-vantruck`, checklist de comprobantes externos, punto 5.

### 5.5 Borrar las colecciones legadas del destino ⛔ IRREVERSIBLE

- **Qué:** si el import de 4.2 trajo colecciones del modelo viejo, borrarlas del destino, con sus
  mapeos en `firestore.rules`, sus entradas en `LimpiezaDemoService` y el código de `/migracion`
  que las lee. Son las colecciones viejas de tarifas (7 vigentes, 7 historiales y
  `tarifasEventuales`), `movimientos`, `resumenFinanzas`, `resumenOpMensual`, `informesVenta`,
  `resumenVenta` y `noOperativo`. También `TarifaMigrationService` y
  `NumeradorService.leerProximoNumeroMovimiento`.
- **Depende de:** 4.15 y unas semanas de uso sin incidentes. **No decidido** cuándo.
- **Ejecuta:** Nico.
- **Dura:** sin medir.
- **Vuelta atrás:** ⛔ en el destino, ninguna. Los datos siguen en `pf-logistics` y en el export.
- **Verificación:** la app no da errores de lectura; `firestore.rules` sin los mapeos.
- **Detalle:**
  - `migracion-vantruck`, "Checklist — migración de Tarifas", paso 8;
  - `modulo-finanzas`, checklist, punto 7;
  - `modulo-reportes` y `modulo-vendedores`, checklists, puntos de borrado;
  - CLAUDE.md, mapeo de `noOperativo`.

  Ver C2: si el import fue selectivo, este paso se achica.

### 5.6 Primera corrida real del recálculo por vigencia

- **Qué:** la primera vez que se guarde una tarifa en el destino y se use "Operaciones
  desalineadas", mirar el tiempo por operación.
- **Depende de:** 4.15.
- **Ejecuta:** Nico.
- **Dura:** sin medir.
- **Vuelta atrás:** —
- **Verificación:** si una tanda de cerradas pasa de dos minutos, bajar `TAMANIO_TANDA` de 100 a
  50.
- **Detalle:** `migracion-vantruck`, "Checklist — … vigencia de tarifas", punto 4.

---

## Contradicciones y huecos encontrados al ordenar las checklists

Ninguno está resuelto acá. Cada uno dice qué choca y qué paso afecta.

### Contradicciones

- **C1 — El import pisa los `/users` de la Fase 1.** La Fase 1 escribe los 5 `/users` con `role`
  (1.7), y el orden no es negociable. Pero el import del corte (4.2) repite el de la Fase 0, que
  trajo la base entera con `users` adentro, con el mapa viejo de booleanos. Un import pisa los
  documentos con el mismo id. Sin trigger (el import no los dispara), el claim queda bien, pero
  **el documento queda sin `role`**. La app lee el rol del documento, así que los 5 usuarios
  caerían en `/limbo`. Hay dos salidas: excluir `users` del export o del import del corte, o
  repetir 1.7 y 1.8 después de 4.2. No está decidido.

- **C2 — `logs` no viaja, pero el import de la Fase 0 fue completo.** La decisión es que los
  55.887 documentos de `logs` no viajan. **Según la documentación de Firestore, importar sólo
  algunas colecciones requiere que el export también se haya hecho sólo con esas colecciones;**
  hay que verificarlo en el ensayo. Si es así, el export del corte tiene que listar las
  colecciones que viajan (`--collection-ids`), o importar todo y borrar 55.887 documentos en el
  destino. Afecta 4.2 y 5.5, y la duración del import. La misma pregunta vale para `papelera`
  (A10).

- **C3 — La "primera verificación del día del corte" verifica `logs`.** La skill
  (`migracion-vantruck`, "Checklist — … eliminación de la Papelera legado y del log viejo") manda
  abrir `ajustes/registro` y confirmar que lista el histórico real de `logs`. Con `logs` fuera
  del destino, esa verificación no tiene objeto. Lo mismo vale para la tarea de "devolverle la
  pestaña Registro" a `RegistroComponent`. Se sacó de 4.14.

- **C5 — `tarifaAplicada*` en `null` bloquea el Recálculo.** "Si las operaciones migradas reciben
  `tarifaAplicada*` o quedan en `null`" está abierto (A3). Pero `modulo-reportes` dice que una
  operación sin `tarifaAplicada` de un lado, y que no sea eventual, es un error del aporte, y que
  el Recálculo **se bloquea** si hay operaciones con error. El nivel por lado de los resúmenes
  sale justamente de `tarifaAplicada*.nivel`. Si quedan en `null`, 4.11 no corre sin cambiar
  `ResumenOpFactoryService.aporteDeOperacion`. La pregunta sigue abierta, pero tiene ese costo.

- **C6 — Los ≈90 minutos no son del Recálculo de `resumenesOp`.** La cifra "tandas de 100, ≈90
  minutos para 9.259 operaciones" coincide con la medición de `TAMANIO_TANDA` del **recálculo
  por vigencia** (100 cerradas en unos 50 s: 9.259 / 100 × 50 s ≈ 77 min). El Recálculo de
  `resumenesOp` (`RecalculoResumenesService`) trabaja de otra forma: lee por rango de meses, suma
  en memoria y escribe en lotes de 500. No tiene tandas de 100 ni una transacción por operación.
  **Lo más probable es que tarde bastante menos, pero no está medido.** El ensayo lo mide (3.3).
  El runbook usa la cifra de la spec y la marca.

- **C7 — La General vieja son tres linajes; la nueva es uno.** El modelo viejo tiene
  `tarifasGralChofer`, `tarifasGralCliente` y `tarifasGralProveedor`, cada una con su historial
  (9, 10 y 6 versiones por familia, M2-2) y fechas distintas. En el modelo nuevo, la General es
  **una sola** tarifa con `aCobrar`, `aPagar` y `aPagarProveedor` por categoría, singleton y con
  un solo linaje. "Carga manual por linaje" no se traslada uno a uno:
  - la General nueva necesita una versión en cada fecha en que **cualquiera** de los tres lados
    cambió;
  - con los otros dos lados tomados de la versión que regía ese día;
  - y con el `vigenciaDesde` derivado **por lado antes de fundir**.

  `TarifaMigrationService.volcarHistorialGeneral` ya vuelca los tres lados juntos ordenados por
  fecha, pero la fusión no la hace nadie. La cantidad de versiones de la General nueva no está
  medida (hasta 25).

- **C8 — La guarda de fecha estricta contra las versiones del mismo día.** Una versión nueva rige
  desde el día siguiente a la cabeza, sin excepciones. M2-2 encuentra **8 "saltos nulos"**
  (versiones consecutivas el mismo día) en las familias:
  - 1 en la General de cliente;
  - 2 en la Especial de proveedor;
  - 5 en la Personalizada de cliente.

  Ninguna de esas versiones se puede cargar con los forms tal como está la secuencia: o se
  descartan (nunca rigieron un día entero) o se funden con la del mismo día. **La Fase 2 de la
  spec corrige 2 de los 8:** las vigentes duplicadas de `tarifasEspProveedor` y la inversión de
  `historialTarifasPersCliente`. Los otros 6 no tienen tratamiento. Afecta 4.7 y, si se
  descartan versiones, a qué versión apunta la `tarifaAplicada*` de las operaciones de ese día
  (A3).

- **C9 — InformeOp antes que liquidaciones, pero se referencian mutuamente.** La secuencia pone
  los InformeOp (4.9) antes que `informesLiq` (4.10). Un InformeOp liquidado lleva `idInfLiq`, y
  un InformeLiq lista sus InformeOp. Las dos herramientas necesitan los ids de la otra. Salida
  conocida en el proyecto: pre-generar los ids (`generarId`) de los dos lados antes de escribir,
  o una sola herramienta para 4.9 y 4.10. No cambia el orden; cambia cómo se construyen.

- **C10 — En qué estado entran las 2.156 liquidaciones emitidas.** La checklist de Facturación
  sólo mapea viejo `'anulado'` → nuevo `'revertido'`, y no dice qué es un `'emitido'` viejo. Si
  entran como `'emitido'`:
  - `observarInformesAbiertos` junta **todos** los `'emitido'` sin filtro (`modulo-finanzas`), y
    las 2.156 aparecen como deuda abierta en cuentas y antigüedad;
  - el ajuste de apertura **no se puede imputar sobre un `'emitido'`**, sólo sobre
    `'facturado'`.

  Si entran como `'facturado'`, hace falta una factura o "sin comprobante" (`facturarSinComprobante`),
  y Facturación nunca se usó en producción (M3-1, M3-7). Es la pregunta de fondo de la apertura:
  A2 depende de ésta. Reemplaza a la "Hipótesis sin verificar — los `InformeLiq` impagos
  anteriores al corte" de la skill, que planteaba sólo los impagos.

- **C11 — Corregir AAA111 en producción no arregla la operación.** La Fase 2 incluye "la
  operación ambigua de las dos AAA111". Lo que la produce es un chofer con el mismo dominio dos
  veces en su `vehiculo[]` (A3). Corregir al chofer en producción arregla al chofer y a sus
  vehículos explotados, pero **la operación resuelve contra su propio `op.chofer.vehiculo[]`
  congelado**, que sigue teniendo las dos entradas. Lo que la resuelve es la decisión "primera
  coincidencia", no la limpieza. M2-6 va a seguir dando 1 ambigua.

- **C12 — "Desde la app" no está verificado para toda la Fase 2.** La spec dice que la limpieza
  la hace Nico desde la app, como usuario. Nadie verificó que la app de `main` permita:
  - editar el `numeroInterno` de una liquidación emitida (2.3);
  - reordenar o borrar una versión del historial de tarifas (2.4). Ese historial lo escribe la
    propia app al reemplazar una tarifa;
  - quitar una vigente duplicada de una Especial de proveedor (2.2).

  Si no se puede, esos tres pasan a ser consola en producción (otra decisión) o tratamiento en la
  herramienta de 4.7 / 4.10, que no toca producción.

- **C13 — Las deudas de `pf-logistics` cambian de forma con el proyecto nuevo.** La skill
  plantea dos deudas sobre `pf-logistics`:
  - realinear la región de las funciones (delete + recreate, un corte real);
  - verificar su bucket.

  Con el proyecto nuevo, la primera **desaparece** (las funciones nacen en `southamerica-east1`)
  y la segunda pasa al bucket del destino (1.4). Pero `environment.vantruck.ts` apunta a
  `pf-logistics` y no declara `functionsRegion`: hace falta la configuración del destino (1.2),
  que ninguna checklist pedía. La skill además dice "Estrategia de migración — sin decidir",
  cuando la decisión ya está tomada.

- **C15 — Las herramientas de migración existentes no sirven tal como están.** Los servicios de
  `servicios/migracion/` se escribieron para la migración de demo:
  - tienen nombres de backup fijos con fecha (`_backup_choferes_20260531`,
    `_backup_clientes_20260606`, `_backup_proveedores_20260603`);
  - resuelven chofer ↔ proveedor y entidad ↔ entidad **por CUIT**.

  En la copia, el CUIT no es una clave confiable: hay **2 CUIT repetidos entre choferes (4
  documentos)** y **22 CUIT presentes en más de una colección**, 19 de ellos entre choferes y
  proveedores (M2-7). Y no hace falta (ver "Lo que las mediciones corrigieron", M-C1). Hay que
  reescribirlas o adaptarlas en un frente propio.

- **C16 — El mapa de clientes de Vendedores tiene que ir dentro de 4.3, antes de migrar
  clientes.** La secuencia pone vendedores al final de 4.3. Pero la checklist de Vendedores pide
  armar el mapa `idCliente viejo → id de documento` **antes** de que la migración de clientes lo
  descarte. Quedó como orden interno de 4.3.

- **C18 — "2 vigentes" contra "23 activas" en `noOperativo`.** CLAUDE.md dice que en producción
  había 2 vigentes al relevar, y que 3 de los 6 de demo tienen `idChofer` numéricos que sólo
  resuelven con el mapeo. La medición da **74** documentos, **23** con `activa: true`, **8** con
  `hasta` nulo (2 de ellos activos) y **0** `idChofer` sin resolver. "Vigente" (por fecha) y
  "activa" (por bandera) no son lo mismo. Falta decidir si viajan los 74 (historia) o sólo los
  vigentes, y con qué criterio de vigencia. Afecta 4.6.

### Huecos: pasos que ninguna checklist tenía

- **H1 — Crear el destino y desplegar la app.** Ninguna checklist pide crear el proyecto (1.1),
  configurar la app para él (1.2) ni desplegarla y probarla (1.10). Todas suponían un deploy
  sobre `pf-logistics`. Agregados.

- **C4 — Los tableros de asignaciones (4.8b).** `editarOperacion`, `bajaOperacion`,
  `bajaOperacionCerrada` y `restaurarOperacion` exigen el tablero de la fecha (`restaurar`, además,
  el item de la operación). Ninguna checklist ni la spec dicen cómo se crean los tableros
  para las fechas migradas. `tableroDiario` (401 documentos) es la colección vieja, sin mapeo al
  modelo nuevo. **Sin este paso, ninguna operación migrada se edita, se da de baja ni se
  restaura.** Agregado como 4.8b, sin decidir.

- **H2 — La traducción del estado de la operación.** La checklist de Tarifas, paso 6, describe la
  migración de operaciones sólo por sus campos de tarifa. No dice cómo se traducen los estados
  viejos (`facturada`, `facCliente`, `facChofer`, `proformaCh`…) a los tres ejes de `EstadoOp`,
  ni que hay que poner `resumenProcesado: true` en las cerradas. La tabla de 4.8 propone la
  traducción a partir de los invariantes, a confirmar.

- **H3 — La suma de control de las liquidaciones.** Para verificar 4.10 hace falta Σ `total` por
  tipo de `resumenLiq` sobre todos los documentos. Hoy M3-2 la mide sólo sobre los 1.067 que
  tienen `valoresFinancieros`. Hay que agregarla a las mediciones.

---

## Lo que las mediciones corrigieron de la skill

La skill no se modificó. Esto queda acá para que, cuando se actualice, se corrija.

- **M-C1 — El cruce de legajos con choferes no necesita el CUIT.** La skill propone resolver
  `idChofer` legado → id nuevo "por algún campo estable de cruce (CUIT es el candidato natural)".
  En la copia, el documento viejo de cada chofer **lleva su `idChofer` numérico** al lado de su
  id de documento. M2-4 cruza los legajos por ese número: 118 uno a uno, 8 huérfanos y ningún
  chofer sin legajo. M2-5 hace lo mismo con `noOperativo`: 0 sin resolver. El mapa
  `id numérico → id de documento` sale de la propia colección. El CUIT, además, no es único
  (C15).

- **M-C2 — Las `fechaVto` de los legajos no están en milisegundos.** La skill (FL4) advierte que
  `LegajoMigracionService` convierte una `fechaVto` en milisegundos con `toISOString()`, y que
  hay que revisarlo. En la copia, las 269 entradas tienen 160 `YYYY-MM-DD` y 109 `null`, y
  **ninguna en milisegundos** (M2-1). El riesgo de FL4 no aplica a estos datos. Lo que sí aplica
  es que la herramienta tome el string tal cual. El rango va de 2024-12-19 a 2040-10-16.

- **M-C3 — Las fechas de nacimiento ya están en formato.** La checklist de Ficha de entidad
  prevé normalizar las fechas de nacimiento y corregir a mano las que queden "a revisar". En la
  copia, las 118 son `YYYY-MM-DD` (M2-1). Lo que hay son valores de relleno: el mínimo es
  `1111-01-01`. La herramienta probablemente no tenga nada que normalizar. Lo que queda es
  decidir qué se hace con los valores de relleno.

- **M-C4 — No hay facturas vinculadas que poblar.** La checklist de Facturación pide poblar
  `facturasVinculadas` con las facturas históricas, y la de Lazy loading, decidir qué se hace con
  las de Supabase. En la copia, **ningún** `resumenLiq` tiene `facturaVinculada` con valor
  (M3-1, M3-7), y las colecciones `factura*` no tienen ningún campo de vínculo. En Firestore no
  hay nada que poblar. Si Supabase guarda archivos, nada de lo medido los referencia. Eso no se
  midió.

- **M-C5 — Los campos financieros de las liquidaciones no están vacíos, pero no registran ningún
  cobro.** El dato de partida ("Facturación nunca se usó en producción") se confirma por el uso,
  no por la presencia. `estadoFinanciero` y `valoresFinancieros` tienen valor desde 2026-02 en
  1.067 liquidaciones, pero son el estado inicial de la emisión: `saldo === total` y
  `totalCobrado === 0` en cada una. `facturaVinculada`, `fechaCobro` y `formaPago` no tienen
  valor en ningún mes (M3-1, M3-2). Hay una sola excepción sin explicar: **`cobrado: true` en 43
  liquidaciones de 2025-01 a 2025-03** (A11).

- **M-C6 — `periodo` no es un período.** La checklist de Facturación pide `periodoClave` en los
  documentos migrados, como si saliera del período de la liquidación. El campo `periodo` de
  `resumenLiq` tiene formas `AAA`, `9° AAAAAAAA` y `AAAAAAAA` (M3-4), que no son año-mes. El
  año-mes sale de `anio` + `mes` o de `fecha`.

- **M-C7 — Los anticipos ya se barrieron.** La skill pide mirar los `descuentos` reales antes de
  comprometer un criterio. Ya está hecho: hay **274** renglones, todos de chofer. "combustible"
  aparece 212 veces, "ajuste tarifa" 7, y los préstamos en cuotas "prestamo n/6" son los
  candidatos a anticipo (M3-3). La decisión tomada (no tratarlos aparte) deja sin efecto las dos
  opciones de la skill.

- **M-C8 — Los CUIT inválidos ya están contados.** La checklist de tipos de factura dice que los
  cuenta "quien tenga acceso a producción, no una sesión de Claude". Ya están contados sobre la
  copia: **20** (17 choferes y 3 clientes; proveedores y vendedores, 0) (M2-7).

- **M-C9 — `tarifasEventuales` confirma D7.** Las 459 tienen `fecha` `YYYY-MM-DD`, entre
  2025-01-02 y 2026-12-15 (M2-1). La corrección de D7 es necesaria. La revisión de "los 214
  registros ya migrados en demo" que pide la skill no dice nada de estos datos.

---

## Lo que queda abierto

No se decide acá. Cada uno dice qué paso bloquea.

- **A1 — La fecha de inicio de la versión más vieja de cada linaje de tarifas.** El historial
  sólo registra cuándo se reemplazó cada versión. Bloquea 4.7. Con C7, la pregunta vale por lado
  antes de fundir la General.
- **A2 — Dónde aterriza el ajuste de partida de la apertura.** Puede ser sobre un informe real
  en `'facturado'` de cada entidad, o sobre un informe de apertura sintético (el `'saldoInicial'`
  de la checklist de Finanzas, que es código). **Un ajuste imputado sobre un informe que no esté
  en `'facturado'` nace atrapado y no se puede quitar por ningún camino existente.** La apertura
  necesita construir algo, no sólo cargar datos. Depende de C10. Bloquea 4.13.
- **A3 — Si las operaciones migradas reciben `tarifaAplicada*` o quedan en `null`.** Con `null`,
  el Recálculo se bloquea (C5). Si la reciben, depende de A1 y de C8 (a qué versión apunta una
  operación de un día cuya versión se descartó). Bloquea 4.8 y 4.11.
- **A4 — Qué pasa con los 8 legajos huérfanos.** Su `idChofer` no está en `choferes`. Bloquea el
  número esperado de 4.5.
- **A5 — Qué es el campo `periodo` de `resumenLiq`.** No es un período calendario (M-C6). No
  bloquea `periodoClave`, que sale de `anio` + `mes` o de `fecha`. Decide si viaja y con qué
  nombre.
- **A6 — Qué se hace con las 4 colecciones sin mapeo en `moduloDe()`:** `copiaFacturaOpChofer`
  (231), `copiaFacturaOpCliente` (224), `copiaFacturaOpProveedor` (67) y `resumenVenta` (2). Si
  entran al destino, quedan denegadas para todos los roles, `dev` incluido. `resumenVenta` es
  también la pregunta 4 de la checklist de Vendedores: si lo pagado se marca como liquidado o se
  cargan liquidaciones de legado.
- **A7 — Qué proyecto es el destino.** Puede ser `vantruck-logistics` (donde está la copia) o
  uno nuevo. Decide si la Fase 1 se hace sobre el proyecto de la copia y cómo se resetea (3.5).
- **A8 — La ubicación de Firestore del destino.** Es irreversible dentro del proyecto (1.1).
- **A9 — Cómo se congela `pf-logistics`,** en 4.1 (que nadie escriba durante el corte) y en 5.2
  (para siempre). Reglas de sólo lectura, quitar usuarios u otra cosa. Cualquiera de esas formas
  es un cambio en producción.
- **A10 — `papelera` (364 documentos).** No está en las decisiones. La skill lo dejó como "tema
  de la estrategia de migración". Queda en `pf-logistics` como histórico, igual que `logs`, o
  viaja como `historicoSoloLectura`.
- **A11 — Las 43 liquidaciones con `cobrado: true` de 2025-01 a 2025-03,** en un sistema que no
  registró ningún cobro. No cambia la apertura (la fuente es el Excel), pero conviene saber qué
  marcaba ese campo antes de descartarlo.
- **A12 — La traducción del estado de las operaciones (tabla de 4.8)** y qué pasa con las 5
  `proforma` y sus 41 operaciones con `proformaCh` (H2).
- **A13 — Los tableros de asignaciones de las fechas migradas (4.8b):** si se construyen desde
  las operaciones o desde `tableroDiario`, y si hace falta uno por cada fecha histórica o sólo
  por las fechas en las que una operación pueda editarse, darse de baja o restaurarse (C4).
