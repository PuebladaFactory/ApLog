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

**Segunda pasada (R2, 2026-12-22):** incorpora seis decisiones (sección "Decisiones del
runbook") y tres verificaciones en código (V1, V2 y V3, citadas en los pasos
4.8b y 4.10).

**Tercera pasada (R3, 2026-12-22):**
- RD7 (los renglones de descuento) y RD8 (las puntas del item de tablero);
- la verificación V4, en 4.10;
- la lista de fechas fusionadas de la General, como artefacto de 4.7;
- la sección "Infidelidades de snapshot introducidas a propósito";
- las 7 colecciones que 5.5 no borra;
- `Vantruck/datos` fuera del export, como verificación del ensayo y no como riesgo.

A14 quedó resuelta (RD7).

**Cuarta pasada (R4, 2026-12-22):**
- RD9: la categoría normalizada en los tres lugares (`Vehiculo`, `Operacion.vehiculo` y el item
  del tablero); I2 reescrita;
- "mismo id de documento, campos reescritos", afirmado en 4.3 (verificado en código para las
  herramientas que existen) y en 4.8 (requisito: la herramienta no existe);
- RD10: el mapeo único de ids legados, como sub-paso 0 de 4.3 y dependencia de 4.5, 4.6, 4.7,
  4.8 y 4.10;
- las decisiones propias pasaron a llamarse `RD*`. `D*` queda para las de las skills.

**Pasada R7 (2026-12-22), con lo que salió de M6 y M7:**
- RD11: historia completa, sin corte por fecha;
- `idOperacion` de 16 dígitos (4.8);
- la fila `cerrada` que faltaba en la tabla de estados de 4.8;
- las operaciones vivas, como condición conocida (4.8) y como consulta al cliente (Fase 2);
- el cruce de `resumenLiq.operaciones[]` con `infOpLiq*` (4.10) y A15;
- las rarezas conocidas del ensayo (Fase 3);
- qué va a mostrar el panel de desalineadas (5.6);
- M-C5, cerrada.

**Pasada R8 (2026-12-22):**
- RD12: proyecto nuevo como destino; cierra A7 y A8;
- el paso 0 registrado con sus números (Fase 0) y 0.4 corregido;
- 1.6 con los parámetros del hash ya guardados;
- 1.1b ➕: vaciar la base del destino antes del import real (el mecanismo cambió en R13);
- la decisión pendiente de dónde se hace el ensayo (Fase 3; **decidida en R13: RD14**);
- A15 con los importes (M8) y la regla por defecto.

**Pasada R9 (2026-12-22), limpieza de la deuda que RD12 dejó sin objeto:**
- 1.2 dice que el environment del destino es un archivo nuevo, y por qué `deploy:vantruck` no
  se usa hasta 5.1b;
- 5.1b ➕: la configuración `vantruck` pasa a apuntar al destino. Ningún paso lo tenía.

**Pasada R11 (2026-12-22), cierre de A15 y guarda del deploy:**
- RD13: la migración no escribe en `registroLog`;
- las revertidas de A15 con `informesOp: []` (y `cantidadOperaciones`, corregido en R12), y `fechaAnulacion`
  medida (M9) con su conversión (4.10);
- la guarda de `deploy:vantruck` (1.2) y su retiro en 5.1b.

**Pasada R12 (2026-12-22), dos correcciones:**
- RD13: que los pasos manuales dejen entrada depende del rol con que se hacen; pendiente de
  Nico (A16; cerrada en R13: se hacen con `dev`);
- las revertidas de A15 llevan su `cantidadOperaciones` real, no 0 (4.10).

**Pasada R10 (2026-12-22), las decisiones de A15:**
- los 6 pares de A15 producen 6 liquidaciones en `'revertido'`, con su `reversion`, sus
  subtotales copiados y su snapshot con copias (4.10, "Los 6 revertidos de A15");
- V5 registrada como verificación hecha (4.10);
- las 6 revertidas, en las excepciones de "cada documento cierra" (4.10);
- la pregunta a Vantruck, acotada al par con dos semanas de diferencia (Fase 2).

**Pasada R13 (2026-12-23):**
- A16 cerrada: los pasos manuales se hacen con `dev`, y RD13 queda sin excepciones. El total de
  RD13, corregido: 12.389 documentos en 25 colecciones, no 96.697;
- RD14: el ensayo se hace en `vantruck-logistics`, el mismo destino;
- 1.1b reescrito como compuerta, con otro mecanismo: `firestore:delete` sobre `Vantruck/datos`,
  sin recrear la base. Ya no tiene orden respecto de 1.5, 1.7 y 1.9;
- 3.1: la base de los ensayos es un export fijo de la copia, no de producción;
- correcciones de población y huecos: los consumidores del mapeo de RD10, el dueño de los
  vehículos y los ids derivados (4.3, 4.8, 4.9, 4.10), el vehículo contra los choferes actuales
  (4.8), `periodo` como tramo (4.10 y M-C6; cierra A5), V1, dos referencias colgadas (4.5 y 5.3)
  y el nombre de `LegajoMigrationService`;
- A17 a A20, nuevas;
- "Herramientas por construir" reemplazada por H0 a H8, en orden de dependencia. **Los huecos H1
  a H3 pasan a llamarse HU1 a HU3**, para no chocar con esos nombres;
- M10 en `herramientas/mediciones`, escrita y sin correr: las cifras que dependen de ella dicen
  "pendiente de M10-x" o "lo mide M10-x" (corrida en R14).

**Pasada R14 (2026-12-23), las decisiones de Nico sobre M10:**
- M10 corrida (2026-12-23T14-56-25): cada "pendiente de M10-x" o "lo mide M10-x" quedó
  reemplazado por su resultado, con la población;
- RD15 a RD20, nuevas. Cierran A4, A17, A18, A19 y A20;
- RD10: el mapeo vive en la base (`_backup_mapeoIds`), y las operaciones descartadas las fija H0
  con su fecha de referencia;
- "Herramientas por construir": H0 sin foto de origen (la reemplazan los puntos de control), H0
  construida, y H9 nueva (archivos de legajos de Cloudinary a Storage, sub-paso de 4.5);
- 1.2 hecho en código (environment, configuración de build, alias y scripts `destino`);
- 3.1: el export de la base de los ensayos está hecho;
- 4.10: el `periodoClave` de las que no tienen `anio` sale de sus operaciones, no de `fecha`;
- 5.5 borra también las `_backup_*`;
- I5, nueva: el tramo de las 61 "quincena".

**Pasada R15 (2026-12-25), Fase 1 ejecutada, H0 corrida y H1 construida:**
- 1.3 y 1.5 a 1.9 hechos en `vantruck-logistics`; 1.4 y 1.10, en parte. Cada paso dice qué falta;
- 1.3: qué falla en el primer deploy de un proyecto nuevo, y las callable que quedan sin acceso
  público;
- los comandos de la CLI contra el destino llevan `--account` (Fase 1);
- H0 corrida sobre la copia completa, con 0 bloqueos (4.3, sub-paso 0);
- H1 construida, sin correr: escribe 4.3 en una sola pasada, y los puntos 2 a 5 de su orden
  interno quedan adentro;
- corregido en código: la vista previa de las URL de Storage (4.5, RD20) y el bloqueo de una
  herramienta no reejecutable cuya última corrida quedó `'fallida'`.

**Pasada R16 (2026-12-25), H1 corrida y H9 y H2 construidas:**
- 4.3: H1 corrida sobre la copia, `'terminada'` y sin bloqueos (resultado en el paso);
- RD21, nueva: un solo nivel de tarifa por entidad. Los niveles ya no se revisan a mano;
- 1.0 hecho: se resolvió al escribir los roles en 1.7;
- 4.4 y RD15: las categorías de documentación las crea H2. Salen de la carga manual y del export
  **b**;
- 4.5 reescrito con H9 y H2, construidas y sin correr. El ejecutor común admite ahora un trabajo
  previo a los lotes, que es donde H9 copia los archivos.

**Pasada R17 (2026-12-25), H9 y H2 corridas:**
- 4.5: H9 y H2 corridas sobre la copia, `'terminada'` las dos (resultados en el paso). H2 descarta,
  con aviso, la entrada de documentación vacía que la había bloqueado;
- 1.4 hecho: H9 probó la subida real. 4.4: las categorías de documentación ya existen;
- RD22, nueva: la no disponibilidad vigente se carga a mano. No hay H3. Cierra C18 y reescribe 4.6;
- M11 en `herramientas/mediciones`, escrita y sin correr (corrida en R18): qué precio usaron las 766
  operaciones de Personalizada de 4.7.

**Pasada R18 (2026-12-25), las tarifas las carga H4:**
- RD23, nueva: H4 carga las tarifas. Reemplaza la carga manual de RD15, de la que queda el punto de
  control. 4.7 está reescrito y deja de ser 🟧;
- RD24, nueva: cómo se elige la tarifa de cada operación en 4.8. Sale de M11, corrida ese día (4.7);
- RD25, nueva: los choferes inactivos no generan avisos en Próximos Vencimientos (4.5);
- H4 construida, sin correr;
- 4.5: la función de vencimientos corrida a mano, y el paso agregado al corte;
- 4.7: el orden de las categorías queda pendiente de una decisión de Nico (resuelto en R19).

**Pasada R19 (2026-12-25), el orden de las categorías y el día del reemplazo:**
- 4.7: resuelto el pendiente previo al switch. "Editar" una tarifa conserva el orden de sus secciones y
  categorías;
- RD24, corregida: el día del reemplazo ya vale la versión nueva. Las 3 operaciones con esa fecha dejan
  de ser una excepción.

**Pasada R20 (2026-12-25), H4 simulada:**
- 4.7: resultado de la simulación de H4 sobre la copia. Las descartadas por el mismo día son 5, no 4;
- 4.7: una `KmDistancia` 0/0 de la General o de una Especial se carga con aviso y ya no bloquea;
- 4.7 y Fase 2: pendiente nuevo con Vantruck, un precio sin completar en una Personalizada vigente. Sin
  eso, H4 bloquea en el corte.

**Pasada R21 (2026-12-25), las Especiales son un parche:**
- RD26, nueva: las categorías que el alta vieja completó con 0 no se cargan. RD21 queda como está;
- RD24, extendida: si la Especial no tiene la categoría de la operación, la referencia va a la General;
- 4.7: H4 corrió sobre la copia y se reejecuta con RD26, sin vaciar;
- Fase 5: lista nueva, "Con el usuario, en los primeros días después del switch". No es un paso.

**Pasada R22 (2026-12-25), H5 construida:**
- RD27, nueva: la tabla de estados de 4.8 queda confirmada, con las proformas. Cierra A12 y HU2;
- 4.7: el resultado de RD26 (ninguna operación valorizada en 0 por el relleno), el punto de control
  hecho y cómo se consulta si un export terminó;
- 4.8 y 4.8b: los hace H5. Está escrito cómo elige el vehículo y cómo se repite sin vaciar;
- RD28, nueva: la tarifa base se guarda sin multiplicar. Cambia 4.8 y las verificaciones de 4.9 y 4.11;
- 4.9: los punteros `informeOpCliente` e `informeOpChofer` los escribe H6;
- I6, nueva: la `fecha` de los registros de eventuales.

**Pasada R23 (2026-12-26), H5 simulada:**
- 4.8: el resultado de la primera simulación sobre la copia, con 3 operaciones bloqueadas y 50 lados cuyas
  partes no daban su total;
- RD29, nueva: manda el importe que figura, y se corrigen las partes o el multiplicador. Cambia 4.8, 4.9,
  4.10 y 4.11;
- 4.8: las eventuales con el valor escrito como texto, y la medición de las vivas con un importe distinto
  al de su tarifa;
- 4.8b: los tableros son 543, no "unos 450";
- 4.9: H6 copia la tarifa base manual al InformeOp;
- 4.10: el desglose de una liquidación puede no coincidir con los subtotales viejos;
- I7, nueva: el multiplicador y las partes corregidos.

**Pasada R24 (2026-12-26), segunda simulación de H5:**
- 4.8: su resultado, sin ningún bloqueo;
- RD30, nueva: un importe que no es el de su tarifa queda protegido de un recálculo, también en los lados en
  proforma o liquidados. Reemplaza la medición de las vivas con otro importe, y cambia dónde queda la base
  de RD29. Cambia 4.8, 4.9 y 5.6;
- I8, nueva: el valor de una eventual editada;
- 5.6: qué les pasa a las protegidas en el recálculo por vigencia;
- Fase 5: una operación más para mirar con el usuario.

**Pasada R25 (2026-12-26), la primera ejecución de H5:**
- 4.8: falló por el tamaño del lote. Está la causa, los lotes de 100 y qué dice el ejecutor si corta;
- 4.8: el resultado de la tercera simulación, con RD30;
- "Herramientas por construir": H6 tiene que declarar su `tamanioLote`.

**Pasada R26 (2026-12-26), H5 ejecutada y H6 construida:**
- 4.8: H5 terminó, el punto de control siguiente y cómo se repite sin vaciar, probado;
- RD31, nueva: H6 no lee el Excel. Las facturadas las marca H6b, una herramienta aparte. Cambia RD6 y 4.10;
- 4.9 y 4.10: los hace H6. Está escrito qué bloquea, qué avisa y cómo se repite;
- 4.10: las excepciones de "cada documento cierra", corregidas por RD29;
- RD6: revisado su pendiente. Ningún lector da por sentada la entrada en `facturasVinculadas`;
- 2.3: los dos números que faltan al lado de los repetidos.

**Pasada R27 (2026-12-26), después de la primera simulación de H6:**
- RD32, nueva: la liquidación vigente que no cierra lleva un renglón con la diferencia. 4.10 queda sin excepciones;
- RD33, nueva: la liquidación emitida sin número lleva el 0 de su serie (4.10);
- 4.10: el resultado de la simulación, la lista `diferencias` y la columna "Acomp";
- 2.3 se retira: `LQCH-670` y `LQCH-672` son dos de los pares de A15, no números mal puestos;
- Fase 2, consulta de A15: los números del par que se pregunta;
- 4.10: 3 liquidaciones superan los 150 InformeOp, y qué no puede hacer la app con ellas.

**Pasada R28 (2026-12-26), H6 ejecutada y los índices:**
- 1.5: faltaba un índice compuesto, el de `operaciones`. Son 6;
- 4.9 y 4.10: H6 terminó, con su duración;
- Fase 2: la consulta por LQCL-0249 y LQCL-0623.

**Pasada R29 (2026-12-26), las comisiones de venta:**
- RD34, nueva: las comisiones se migran desde lo registrado, con H10. El Recálculo de comisiones no se ejecuta;
- RD1: `informesVenta` y `resumenVenta` pasan a viajar. Son 27 colecciones y 12.484 documentos;
- 3.1: `base-ensayos` se exportó con 25 y no las tiene: cómo sumárselas;
- 4.3: H0 deja también la correspondencia de los vendedores, que H10 necesita;
- 4.10: el punto de control `punto-control-liquidaciones`;
- 4.11 reescrito, y V6 con lo que H10 deja distinto a propósito;
- 1.9: las reglas se vuelven a desplegar, porque `resumenVenta` no tenía mapeo;
- 5.5: son 20 colecciones; I9, nueva; A6, cerrada;
- corregida antes de correr H10: la observación del pago dice que la fecha es la del resumen, que se creaba al
  pagarlo, y sale de I9;
- 4.11: el par de cada vendedor se lee de `base-ensayos`, en una base temporal, no en `pf-logistics`.

**Pasada R30 (2026-12-26), H10 ejecutada:**
- 1.9: las reglas, redesplegadas con el mapeo de `resumenVenta`;
- 3.1: `base-ensayos-ventas`, hecho. Cada ensayo importa los dos exports;
- 4.11: el Recálculo de resúmenes y H10 terminaron, con sus resultados; el procedimiento de los vendedores, probado;
  y el punto de control nuevo, `punto-control-comisiones`;
- RD34: sin los nombres de los vendedores.

**Pasada R31 (2026-12-26), el verificador del modelo nuevo:**
- H8, construida y sin correr: "Herramientas por construir";
- 4.14: cómo se corre (V1), y cada V con el control que la cubre, o si es manual;
- 4.11 y V6: la re-simulación del Recálculo de resúmenes se corrió después de H10, con 0 diferencias.

**Pasada R32 (2026-12-26), la primera corrida de H8:**
- H8, construida y corrida sobre la copia: "Herramientas por construir" y 4.14, con sus dos avisos;
- `tarifas.vigencia` se separa en dos controles: las anteriores al inicio de su versión, y las posteriores a su
  reemplazo (`tarifas.reemplazadas`);
- 4.8 y 5.6: las 268 referencias anteriores al inicio y las 439 de H8 no cuentan lo mismo;
- 4.14: V12 sigue pendiente sobre la copia;
- Fase 5, "Con el usuario": la consulta por la fecha de una operación.

**Pasada R33 (2026-12-27), V12 y H8 sobre la copia:**
- 4.14: V12, hecha con una operación cerrada, y su recorrido como procedimiento;
- 4.14: H8 con 42 controles, corrido antes y después de V12. Se corre también al final, como último control antes
  del switch;
- 4.13, "Vuelta atrás": qué hay que rehacer si sale mal. Restaurar un punto de control completo está sin probar.

**Pasada R34 (2026-12-27), lo que no depende del Excel, sobre la copia:**
- 1.2 y 1.10, hechos: la app está publicada y probada en el destino;
- 4.14: V11, hecha con usuarios de prueba, y su procedimiento. Los usuarios reales entran recién en el switch (4.15);
- 1.3 y 4.5: la función de vencimientos con RD25, desplegada en el destino y forzada. Falta el deploy en demo;
- 4.14: V13, revisada. Son 4 operaciones con esa patente, y queda como consulta al usuario: no detiene el switch;
- "Infidelidades de snapshot": I10, nueva, el enlace al vehículo de 3 operaciones;
- Fase 5, "Con el usuario": las dos consultas de V13.

Hasta R7, ninguna pasada cambió la estructura, el orden de los pasos ni los irreversibles. R8
agregó un paso, 1.1b, y R9 otro, 5.1b, sin mover los demás. R13 y R14 no agregaron ni movieron
ninguno: H9 es un sub-paso de 4.5. R15 a R26 tampoco. R27 retiró el 2.3: quedan 50 pasos. R28 a R34
no movieron ninguno.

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
  sigue siendo posible: el costo es el tiempo. **"Resetear el destino" es 1.1b (vaciar `Vantruck/datos`)
  y después 4.2**, nunca reimportar encima: el import no borra (RD12).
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
| 1.0 | Capturar el mapeo uid → rol de los 5 `/users` de producción — **hecho** | Nico | minutos | — |
| 1.1 ➕ | Crear el proyecto destino — **hecho en el paso 0** (RD12) | Nico, consola | — | borrar el proyecto |
| 1.1b ➕ | Vaciar `Vantruck/datos` del destino antes de cada import (**compuerta**) | Nico, comando | sin medir | — (no hay qué conservar) |
| 1.2 ➕ | Configuración de la app para el destino — **hecho** | código | sin medir | revertir el commit |
| 1.3 | Cloud Functions (6) en `southamerica-east1` — **hecho** | deploy | sin medir | borrar funciones |
| 1.4 | Bucket de Storage, CORS, `storage.rules` — **hecho** | Nico + deploy | sin medir | sí |
| 1.5 | Índices de Firestore — **hechos 5; falta confirmar el 6.º** (R28) | deploy | sin medir | sí |
| 1.6 | `auth:import` de los 5 usuarios — **hecho** | comando | sin medir | borrar usuarios |
| 1.7 | Escribir los 5 `/users` con `role` — **hecho** | Nico, consola | sin medir | sí |
| 1.8 | Verificar los 5 claims — **hecho** | comando | sin medir | — |
| 1.9 | `firestore.rules` — **hecho, y redesplegado para H10** (R30) | deploy | sin medir | redeploy |
| 1.10 ➕ | Deploy de la app y prueba de humo — **hecho** (R34) | deploy | sin medir | sí |
| **Fase 2** | **Limpieza previa en producción** | | | |
| 2.1, 2.2 y 2.4 | CUIT y tarifas (el 2.3 se retiró en R27) | Nico, app vieja | sin medir | editar de vuelta |
| **Fase 3** | **Ensayo** (la Fase 4 sobre la copia) | | | |
| 3.1–3.5 | Pasada completa, tiempos, diferencias, reset | Nico + herramientas | sin medir | — |
| **Fase 4** | **El corte** | | | |
| 4.1 | Congelar | Nico + usuario | — | sí |
| 4.2 | Export con snapshot (sólo las 27 colecciones que viajan) e import al destino | comando | sin medir con el filtro (base entera: 9 s + ~8 min) | resetear destino |
| 4.3 | Entidades y vehículos | `/migracion` (H1) | sin medir | resetear destino |
| 4.4 | Catálogos (sin las categorías de documentación) | Nico, app nueva | sin medir | sí (UI) |
| 4.5 | Legajos y sus archivos | `/migracion` (H9 y H2) | sin medir | resetear destino |
| 4.6 | No disponibilidades vigentes, a mano (RD22) | Nico, app nueva | sin medir | sí (UI) |
| 4.7 | Tarifas | `/migracion` (H4) | sin medir | reejecutar, hasta H5 |
| 4.8 | Operaciones | `/migracion` (H5) | ~5 min | punto de control de 4.7 |
| 4.8b ➕ | Tableros de asignaciones: uno por cada fecha con operaciones | `/migracion` (H5) | en 4.8 | punto de control de 4.7 |
| 4.9 | InformeOp reconstruidos | `/migracion` (H6) | ~6,5 min, con 4.10 | punto de control de 4.8, o repetir H6 |
| 4.10 | Liquidaciones (`informesLiq`) | `/migracion` (H6, y H6b 🟥) | con 4.9; H6b, sin medir | punto de control de 4.8, o repetir H6 |
| 4.11 | Recálculo de `resumenesOp`, y comisiones de venta | `/migracion` (Recálculo y H10) | unos minutos, sin cronometrar (C6) | repetir, o punto de control de 4.10 |
| 4.12 | Proveedores y comprobantes externos pendientes | Nico, app nueva | sin medir | sí (UI) |
| 4.13 🟧 | Apertura de saldos | `/migracion` 🟥 | sin medir | sólo reset |
| 4.14 | Verificaciones | Nico + verificador (H8) | sin medir | — |
| 4.15 ⛔ | Switch | usuario | — | **punto de no retorno** |
| **Fase 5** | **Después del corte** | | | |
| 5.1 | Reemplazo de rama `refactor` → `main` | git | minutos | sí, con tag |
| 5.1b ➕ | La configuración `vantruck` pasa a apuntar al destino | código | minutos | revertir el commit |
| 5.2 | `pf-logistics` congelado | Nico | sin medir | sí |
| 5.3 ⛔ | Rotar las anon keys de Supabase | Nico | minutos | no |
| 5.4 | Historia pagada de comprobantes externos | Nico | sin medir | sí (UI) |
| 5.5 ⛔ | Borrar las colecciones legadas del destino | Nico | sin medir | sólo desde el export |
| 5.6 | Primera corrida real del recálculo por vigencia | Nico | sin medir | — |

**Pasos:** 7 en Fase 0, 12 en Fase 1, 4 en Fase 2, 5 en Fase 3, 16 en Fase 4 (los 15 de la
spec más el 4.8b) y 7 en Fase 5: **51 en total**. Sin contar la Fase 0 ni el 1.1, que ya
están hechos, quedan 43 por ejecutar. En la segunda pasada entró el 1.0 y salió el 2.5 (la
operación ambigua pasó a la verificación V13 de 4.14). En R8 entró el 1.1b y en R9 el 5.1b.
**Al 2026-12-25 (R18)** también están hechos 1.0 y 1.3 a 1.9: de esos 43 quedan 35, con 1.2 y 1.10
hechos en parte. **R27 retiró el 2.3:** quedan 3 en la Fase 2, 50 en total y 34 por ejecutar. **R34 cerró 1.2 y 1.10:** quedan 32. Los pasos de la Fase 4 que ya corrieron sobre la copia (4.3, 4.5 y 4.7 a 4.11, salvo H6b) siguen contando
como pendientes: se repiten en cada ensayo y en el corte.

---

## Decisiones del runbook (RD)

Tomadas por Nico: RD1 a RD6 en R2, RD7 y RD8 en R3, RD9 y RD10 en R4, RD11 en R7, RD12 en R8, RD13 en R11 (sin excepciones desde R13), RD14 en R13, RD15 a RD20 en R14, RD21 en R16, RD22 en R17, RD23 a RD25 en R18, RD26 en R21, RD27 y RD28 en R22, RD29 en R23, RD30 en R24, RD31 en R26, RD32 y RD33 en R27, y RD34 en R29.
Cada una dice qué paso cambia.

**Convención de nombres (R4):**
- `RD*` son las decisiones propias de este runbook, las de esta sección;
- `D*` sin prefijo son decisiones de las skills y de los frentes. La única que se cita acá es la
  D7 del frente Lazy loading + fechas (el parseo de `fecha` de las eventuales), en 4.7 y en
  M-C9.

- **RD1 — El filtro va en el export, no en el import.** El export de producción se hace con
  `--collection-ids` y lista las 27 colecciones que viajan (25 hasta R29; se sumaron `informesVenta` y
  `resumenVenta`, RD34). El import trae todo lo que el export
  contenga. La documentación de Firestore se contradice sobre si se puede importar un
  subconjunto de un export completo (la página de Standard dice que sí, la de Enterprise dice
  que no). Filtrar en el export está soportado sin discusión. Además, `logs` nunca sale de
  producción al bucket. Cambia 0.5, 4.2 y 1.0. Resuelve C1 y C2.
- **RD2 — Un tablero de asignaciones por cada fecha con operaciones migradas**, sin ventana.
  Una ventana es una heurística que puede quedar corta, y quedar corta significa una operación
  que dentro de meses no se puede tocar sin que nadie recuerde por qué. Cambia 4.8b.
- **RD3 — Los linajes históricos de tarifas son clasificación, no cálculo.** Para las
  operaciones históricas, `RefTarifaAplicada` no es fuente de cálculo: los valores viajan
  congelados y nada los recalcula (`recalcularPorVigencia` excluye las liquidadas). Lo que la
  referencia sostiene es el nivel, que es lo que los reportes agrupan, y sale del `tarifaTipo`
  de la operación vieja. **La fidelidad exigible es la de la tarifa vigente.** Los linajes
  históricos se pueden acomodar para cumplir la guarda de fecha. Cambia 4.7, C7 y C8.
- **RD4 — `tarifaAplicada*` no queda en `null`.** `ResumenOpFactoryService` lanza si las dos son
  nulas y la operación no es eventual, así que el Recálculo de `resumenesOp` moriría en cada
  operación migrada. Cada operación migrada no eventual apunta a la versión migrada del
  `idTarifa` que registró (R6; por la `fecha` sólo como respaldo, ver 4.8). Cambia 4.8.
  Reemplaza a C5 y a la pregunta abierta A3.
- **RD5 — La operación ambigua de AAA111 sale de la Fase 2.** Corregir el chofer en producción
  no arregla nada (C11). Si hay que hacer algo, es sobre esa única operación en el destino,
  después de migrar: V13 de 4.14.
- **RD6 — El corte simula el estado real de las liquidaciones al switch.** Las que el Excel del
  usuario da como facturadas entran forzadas como `'facturado'`, vinculadas **"sin
  comprobante"**. El resto queda en `'emitido'`. **No se generan facturas sintéticas:**
  `facturasVinculadas` usa la identidad de la factura como id de documento, y una sintética
  podría colisionar con la real si el usuario la carga después, o impedírselo. Cambia 4.10.
  Reemplaza a C10. **Quién lo hace cambió en R26 (RD31):** H6 emite todo y H6b marca las facturadas.
  - **El pendiente, revisado en R26:** ningún lector ni gesto da por sentado que un `'facturado'` tenga su
    entrada en `facturasVinculadas`. La leen la vinculación (para la unicidad) y su aviso previo; la
    limpieza de demo la vacía. `desvincularFactura` no la toca si la factura es `'sinComprobante'`.
  - **Lo que sí hace falta es el campo `factura`.** `desvincularFactura` rechaza un `'facturado'` que no lo
    tenga, y la pantalla de Finanzas que agrupa por mes de factura se lo saltea.
- **RD7 (R3) — Los renglones de descuento se migran todos, incluidos los préstamos.** Son 274
  renglones en 241 liquidaciones, con `concepto` y `valor` y su signo. El `total` del modelo
  nuevo es derivado, y sin sus renglones no cierra. Con ellos, el guardado y los cuatro caminos
  de recálculo coinciden. No contradice el frente de compensaciones, que rige de ahora en
  adelante. Viable por V4. Cambia 4.10. Resuelve A14.

  **El signo (R6).** El modelo viejo cambió de fórmula el 2025-11-18: el commit `16b648d3` de
  `main` reemplazó `total -= totalDescuento` por `+=`. Antes, el renglón se cargaba positivo
  y se restaba; después lleva su signo y se suma, que es lo que hace `recalcularTotal`. Medido
  sobre las 241 (M4-2): 125 cierran restando y 114 sumando, y ninguna mezcla. **El signo de los
  renglones se invierte sólo en las liquidaciones cuyo `total` cierra restando, determinado
  documento por documento**, no por su `fecha`, y `descuentoTotal` se invierte junto con
  ellos. Hoy la fecha separa sin un solo cruce, pero es una aproximación de cuándo se calculó el
  total: una liquidación anterior al corte que alguien editó después habría quedado con la
  fórmula nueva y la fecha vieja. La regla por fórmula es robusta ante eso **y es su propia
  verificación**: la que no cierra con ninguna se marca sola, y desde R27 lleva el renglón de RD32 (4.10).
- **RD8 (R3) — Las cuatro puntas del item de tablero (V2):**
  - `ref.categoria`, la normalizada (RD9 lo extiende a los tres lugares);
  - `timestamp`, la fecha de la operación;
  - `idItem`, generado;
  - `observaciones` y `hojaRuta` nulos, `''`;
  - el proveedor con su razón social actual (infidelidad declarada).

  Cambia 4.8b.
- **RD9 (R4) — El nombre de la categoría se normaliza en los tres lugares:** `Vehiculo` (la
  entidad viva), `AsignacionItem.ref` y `Operacion.vehiculo`. En todos, `catOrden` del vehículo
  viejo y `nombre` tomado de la tarifa por ese `catOrden`. Antes, el snapshot de la operación
  quedaba crudo y el item del tablero normalizado, así que el mismo vehículo, el mismo día, tenía
  dos nombres según el documento. **Lo que lo hace seguro:** `catOrden` se preserva intacto en
  todos los casos. La identidad de la categoría nunca está en juego, sólo la etiqueta: 32
  variantes de texto tipeado para 7 categorías reales (M2-3). El nombre crudo no se pierde: queda
  congelado en `pf-logistics` con el resto del detalle histórico. Cambia 4.3, 4.8 y 4.8b, y
  reescribe I2.
- **RD10 (R4) — Un solo mapeo de ids legados, producido en 4.3 y consumido por todos.** Varios
  pasos resuelven un id numérico viejo contra el documento migrado. Si cada uno arma su propio
  mapeo, pueden divergir. Es derivable en una pasada, porque el documento viejo tiene las dos
  cosas: su id de Firestore y su campo numérico. Cambia 4.3 (sub-paso) y las dependencias de
  4.5, 4.6, 4.7, 4.8 y 4.10 (4.6 ya no lo usa desde RD22: se carga a mano).
  - **Dónde vive (R14):** en la base misma, en `_backup_mapeoIds` (sólo `dev` lo lee y lo
    escribe: `esBackup` de `firestore.rules`), no en un archivo. Así viaja dentro del punto de
    control (RD15) y no puede quedar desfasado de la base sobre la que se armó.
  - **Las descartadas por fecha las fija H0 (R14),** con su fecha de referencia, que queda
    escrita en el mapeo. 4.8 lee esas marcas y no vuelve a calcular "posterior a hoy" otro día.
- **RD11 (R7) — Historia completa, sin corte por fecha.** Se migran todas las operaciones (menos
  las 37 que 4.8 descarta por `fecha`) y todas las liquidaciones. El razonamiento queda escrito
  porque es una decisión que se vuelve a discutir:
  - **Las costuras del modelo viejo que cuestan trabajo son dos** (M6), y las dos ya están
    resueltas y medidas:
    - **2025-04:** entra `idTarifa`, lo que obliga al respaldo por `fecha` (4.8, punto 6);
    - **2025-11-19:** se invierte la fórmula del total, lo que obliga a RD7.
  - **Las otras tres no cuestan nada:**
    - **2025-08:** salen `id` y `type` de los snapshots de cliente y chofer, que la migración arma
      de nuevo desde la entidad viva;
    - **2026-03:** entra la capa financiera (`estadoFinanciero`, `valoresFinancieros`), que donde
      existe tiene siempre el estado inicial de la emisión (M-C5);
    - **2026-04:** salen `facturaVinculada`, `fechaCobro` y `formaPago`, que nunca tuvieron valor.
  - **El arrastre es el argumento decisivo.** Un corte en 2025-11-19 deja afuera 4.837
    operaciones, pero arrastra **602 vivas anteriores** (M7) y **238 anteriores referenciadas por
    una liquidación posterior** (M6-E). Los caminos de código de las dos costuras hacen falta igual.
  - **El único ahorro real era la apertura de saldos.** Con un corte en 2026-06-01 quedaban 638
    liquidaciones a conciliar contra el Excel, en vez de 2.158. Ese ahorro estaba atado a dejar
    atrás las liquidaciones de las operaciones parcialmente liquidadas, y eso deja una bandera
    de liquidación apuntando a un InformeLiq inexistente.

  No cambia la secuencia. Fija el alcance de 4.8 a 4.10.
- **RD12 (R8) — El destino es un proyecto nuevo, `vantruck-logistics`.** Está decidido y
  ejecutado: el proyecto existe y tiene adentro la copia de producción (Fase 0). Las razones:
  1. **El import de Firestore no borra.** Importar sobre `pf-logistics` deja conviviendo los
     documentos viejos y los nuevos, así que "restaurar el backup" no es una vuelta atrás: no
     existe como operación. En un proyecto nuevo, la vuelta atrás es no hacer el switch.
  2. **La deuda de la región de Cloud Functions desaparece.** Alinear `pf-logistics` a
     `southamerica-east1` exigía delete + recreate de las cinco funciones, un corte real en
     producción. Un proyecto nuevo nace en la región correcta (C13).
  3. **`pf-logistics` vive bajo una cuenta de Google compartida** (`puebladafactory@gmail.com`),
     remanente de un proyecto viejo, a la que Nico tiene acceso pero no en exclusiva. La
     migración es la oportunidad de dejar de depender de ella.
  4. **El ensayo y la corrida real pasan a ser el mismo procedimiento**, porque los dos escriben
     sobre una copia importada y no sobre los datos vivos.

  **La consecuencia operativa de la razón 1 vale también dentro del destino:** un import nuevo
  sobre la copia vieja no borra lo que producción borró en el medio. Por eso existe 1.1b.
  Cambia la Fase 0 (registrada), 1.1 (hecho), 1.1b (nuevo) y la Fase 3. Cierra A7 y A8.
- **RD13 (R11; sin excepciones desde R13) — La migración no escribe en `registroLog`.** Ninguna
  escritura de la migración deja entrada: ni las reconstrucciones, ni los recálculos, ni las 6
  reversiones de A15, ni los pasos manuales. Es una regla general, no una decisión sobre esas 6.
  - **Por qué:** `registroLog` registra gestos de usuario. La migración no es un gesto: es una
    carga inicial, la de los **12.484 documentos en 27 colecciones** que viajan (RD1) y lo que se
    reconstruye a partir de ellos. Dejar 6 entradas por las reversiones y ninguna por las 9.259
    operaciones sería arbitrario. Loguear todo convertiría el registro en ruido desde el primer
    día. **Corregido en R13:** decía "una carga inicial de 96.697 documentos", que es el total de
    la base, no lo que viaja.
  - **La trazabilidad va en el documento.** Lo que la migración decide queda en el propio dato,
    como `reversion.motivo` y `reversion.usuario` = `sistema:migracion-vantruck` en las
    revertidas de A15. Viaja con el documento, y eso es mejor que una entrada de log que se
    filtra por fecha y se pierde.
  - **Los pasos manuales se hacen con `dev` (A16, cerrada en R13).** 4.4, 4.6 y 4.12 pasan por
    los gestos de la app, y `LogRegistroService` excluye al rol `dev` (CLAUDE.md, Convenciones):
    no dejan ninguna entrada. **Por qué `dev`:** registrar unas cargas de catálogo y no
    las 9.259 operaciones, las 2.158 liquidaciones ni los InformeOp sería arbitrario, que es el
    fundamento de esta misma regla. **El registro de cómo se migró es este runbook**, con la
    bitácora de la corrida. (Hasta R12 había una viñeta para el caso de hacerlos con `admin`,
    con la ráfaga de altas que dejaría: ya no aplica.)

    Lo que se escribe por consola (los `/users` de 1.7) tampoco deja entrada.

  Hoy las herramientas de `servicios/desarrollo/` que se usan en la migración
  (`RecalculoResumenesService`, `RecalculoComisionesService`,
  `NormalizacionFechaNacService`) no inyectan `LogRegistroService`. Las que se construyan tienen
  que seguir igual.
- **RD14 (R13) — El ensayo se hace en `vantruck-logistics`.** El mismo proyecto que la corrida
  real: no hay proyecto descartable.
  - **Por qué:** cada proyecto nuevo con Blaze exigió un pago anticipado de 50 dólares (tres de
    tres). Un proyecto aparte no compra nada que el vaciado no dé.
  - **Cómo:** el destino se vacía (1.1b) y se reimporta la base de los ensayos (3.1) tantas veces
    como haga falta.
  - **Lo que obliga:** después del último ensayo, el destino tiene datos de ensayo adentro. El
    vaciado de la corrida real deja de ser un trámite y pasa a ser compuerta (1.1b).

  Cambia 1.1b, 3.1 y la Fase 3. Cierra la decisión pendiente de R8.
- **RD15 (R14; reemplazada en parte por RD23) — Tarifas y puntos de control.** Cierra A17.
  - ~~Nico carga las tarifas una sola vez, con los formularios, y se restauran por import.~~
    **Reemplazado por RD23 (R18):** las carga H4 en cada pasada. Con eso desaparecen el export **b** de
    carga manual y los exports entre familias.
  - **Lo que sigue: el punto de control.** La base entera, exportada desde `vantruck-logistics` después
    de 4.7 y antes de 4.8. Para los ensayos: vaciar (1.1b), importarlo y correr desde 4.8. Siempre
    vaciar antes, porque el import no borra.
  - Lo que se carga a mano (4.4 y 4.6) viaja en el punto de control durante los ensayos. En el corte se
    carga de nuevo: son pocas cosas.

  Cambia 4.4, 4.7, 4.8, la Fase 3 y "Herramientas por construir".
- **RD16 (R14) — Los choferes borrados se recrean como inactivos.** Cierra A4 y A19.
  - **6 `idChofer` no existen en `choferes`** (M10-A). Suman 131 operaciones de las 9.259 (130
    de las 9.222 migradas, 28 de ellas vivas), 58 `resumenLiq` de chofer (de 4 entidades) y 15
    `tarifasEventuales`. Clientes y proveedores: 0 faltantes.
  - Los 6 están entre los 8 legajos huérfanos.
  - **H1 los crea** con `activo: false` y `visible: false`, desde el snapshot de su operación
    más reciente, con id derivado, y crea sus vehículos. **H2 les engancha el legajo.** Los otros
    2 legajos no se migran.
  - Esperado en 4.3: 118 + 6 choferes. En 4.5: 118 + 6 legajos.

  Cambia 4.3, 4.5 y H1, H2.
- **RD17 (R14) — Vehículos: no se deduplica.** Cierra A18.
  - Sólo hay **2 repeticiones dentro del mismo dueño** (M10-C: 148 elementos, 146 sin repetir
    por dueño). En las dos difieren marca, modelo y `tipoCombustible` (en una, también
    `catOrden`): parecen vehículos distintos con una patente de relleno.
  - Los 11 dominios que están en más de un chofer son todos de dueños distintos.
  - **Un documento por elemento:** 148, más los de los 6 recreados (los cuenta H1). El dueño
    sigue siendo el proveedor si el chofer es de proveedor (4.3, punto 4).
  - **El id se deriva del id de documento del chofer y de la posición en `vehiculo[]`**, no del
    dominio.
  - **4.8, contra los vehículos actuales (M10-B, sobre las 9.222 migradas):** 9.085 resuelven a
    uno; 130 son de los 6 choferes borrados; 4 dan varios y 3 no están en su chofer actual
    (están en otro, de otro dueño). Esas 7 se comparan con el elemento congelado de la operación
    (marca, modelo, `catOrden`); lo que no resuelve se lista para Nico.

  Cambia 4.3 y 4.8 (punto 3).
- **RD18 (R14) — El tramo de las liquidaciones.** Cierra A20.
  - **Las 822 sin `periodo` llevan `'mes'`.** Todas tienen sus operaciones dentro de un solo
    mes (M10-E), así que `'mes'` nunca es falso.
  - **Inferir la quincena no sirve:** entre las que tienen `periodo` acierta 637 de 1.336,
    porque 630 de las 764 mensuales tienen todas sus operaciones en una sola quincena.
  - **Las 61 "quincena":** 25 van a `'1q'` y 34 a `'2q'` por las fechas de sus operaciones, y
    las 2 que cruzan van a `'mes'`. Es una infidelidad (I5).
  - **Corrección en 4.10:** el `periodoClave` de las 963 sin `anio` **no** sale de `fecha` (el
    día en que se generó la liquidación). Sale del año-mes de sus operaciones. Para las 141 con
    `mes` y sin `anio`: el mes guardado, y el año de las operaciones; si el mes no coincide, se
    lista.

  Cambia 4.10.
- **RD19 (R14) — Las eventuales se arman desde las operaciones.**
  - `registrosOpEventuales`: uno por operación eventual migrada y no abierta, armado desde la
    propia operación.
  - De las 459 viejas, 12 apuntan a operaciones que no existen, y 3 `idOperacion` se repiten en
    7 registros (M10-D). Las viejas sirven sólo para comparar valores.
  - El número esperado lo da H5. Hay 445 operaciones eventuales migradas, abiertas incluidas.

  Cambia 4.7 (eventuales y verificación) y H5.
- **RD20 (R14) — Los archivos de los legajos pasan de Cloudinary a Storage.**
  - Las 536 entradas de `imagenes[]` (59 legajos; 523 en los que se migran) están en `res.cloudinary.com` (M10-G), en una
    cuenta que depende de puebladafactory.
  - **Herramienta nueva, H9,** antes de H2 y como sub-paso de 4.5 (no suma un paso): baja cada
    archivo y lo sube a `legajos/{idDocChofer}/{nombre derivado de la URL}`, saltea los que ya
    existen y lista las fallas.
  - El vaciado no toca Storage: los archivos se copian una vez, y en el corte sólo los nuevos.
  - H2 escribe las URL de Storage. H9 depende de 1.4 (bucket, CORS y reglas). **La cuenta de
    Cloudinary no se cierra** mientras `pf-logistics` siga como archivo.
  - **Corregido en R15:** la vista previa decidía por el final de la URL, y una URL de Storage
    termina en `?alt=media&token=...` (4.5, "Vista previa de las URL de Storage").

  Cambia 1.4, 4.5 y "Herramientas por construir".
- **RD21 (R16) — `tarifasHabilitadas` migra con un solo nivel por entidad.** Decisión de Nico,
  2026-12-25.
  - En Vantruck cada entidad tiene una única tarifa. La excepción es la eventual por operación, que
    la app nueva resuelve con su interruptor y no necesita un nivel habilitado.
  - H1 ya escribe así: un nivel por entidad, y `null` en los choferes de proveedor.
  - Tener varios niveles en una misma entidad se habilita después del corte, a mano.
  - La "revisión a mano de los niveles" de 4.3 deja de ser un pendiente. El informe de H1 sigue
    listando `nivelesARevisar`, como referencia.

  Cambia 4.3.
- **RD22 (R17) — La no disponibilidad vigente se carga a mano; no hay H3.** Cierra C18. Decisión de
  Nico, 2026-12-25.
  - Se cargan con el formulario de no disponibilidad, y sólo las activas que siguen vigentes el día de
    la carga: sin `hasta`, o con un `hasta` que no pasó.
  - **Hoy son 2 de las 23 activas.** Las otras 21 tienen el `hasta` vencido, la última de mayo de 2026:
    el modelo viejo no las daba de baja solas.
  - Las 51 inactivas no viajan: no distinguen "terminó" de "se cargó por error".
  - `noOperativo` queda en el destino, sin lectores, hasta 5.5.

  Cambia 4.6 y "Herramientas por construir".
- **RD23 (R18) — Las tarifas las carga H4.** Reemplaza la carga manual de RD15. Decisión de Nico,
  2026-12-25.
  - **Por qué:** sólo las Personalizadas son 428 categorías con dos precios cada una.
  - En el corte H4 se vuelve a correr sobre la copia fresca y toma lo que producción haya cambiado.
    No queda ninguna versión para cargar a mano.

  Cambia RD15, 4.4, 4.7 y "Herramientas por construir".
- **RD24 (R18) — Qué tarifa se le pone a cada operación.** Sale de M11 (4.7). Decisión de Nico,
  2026-12-25.
  - **El nivel** sale del `tarifaTipo` de la operación. En una especial, el lado cuya entidad no es
    especial usa la General, como en la app vieja.
  - **La versión** es la registrada, si es de ese nivel y de esa entidad y la fecha de la operación es
    anterior a su reemplazo. Las cargadas antes del inicio de su registrada la conservan: son cargas
    tardías (M6).
  - **El día del reemplazo ya rige la nueva** (corregido en R19), igual que en `vigencia-tarifa.util`. En
    M11, las 3 operaciones de Personalizada con esa fecha coinciden sólo con el precio nuevo.
  - **Si no,** la que regía en la fecha, dentro del linaje de ese nivel y esa entidad. Si la fecha es
    anterior a la primera versión, la primera.
  - Si la registrada se descartó por reemplazarse el mismo día, vale la que la reemplazó.
  - **Si esa versión es una Especial que no tiene la categoría del vehículo de la operación** (R21, por
    RD26), la referencia va a la General de la fecha, con el motivo `sinCategoria`. Los valores siguen
    siendo los congelados.
  - Está escrita y probada en `resolverReferencia` (`mapeo-tarifas.util.ts`). La usa H5.

  Cambia 4.8 (punto 6 y verificación) y 5.6.
- **RD25 (R18) — Los choferes inactivos no generan avisos de vencimiento.** Decisión de Nico,
  2026-12-25.
  - `verificarVencimientosDocumentacion` saltea los avisos de un legajo cuyo chofer tiene
    `activo === false`. El estado de su documentación se sigue recalculando.
  - Un legajo cuyo chofer no existe genera avisos igual, y queda en el log de la función.

  Cambia 4.5.
- **RD26 (R21) — Las categorías de relleno de una Especial no se cargan.** Decisión de Nico,
  2026-12-25.
  - **Por qué:** una Especial es un parche, sólo las categorías cuyo valor difiere de la General. El alta
    vieja guardaba las 7 y completaba con 0 las que el usuario no cargó. En el modelo nuevo una categoría
    en 0 cobra 0.
  - **Regla:** si una versión tiene alguna categoría con valor, se quitan las de valor 0. Vale para las
    vigentes y las históricas.
  - **No son relleno,** y se conservan: todas las categorías en 0 (viaje sin costo, lo decidió el
    usuario), y una en 0 con `adicionalKm` distinto de 0 (con aviso).
  - **Consecuencia:** con sólo el nivel especial, un vehículo de una categoría quitada deja la operación
    sin tarifa. Es lo que se busca: el usuario habilita la General para esa entidad o carga la operación
    como eventual. Los niveles habilitados no se tocan (RD21).
  - **En las operaciones migradas** los valores siguen congelados en lo que cobró la app vieja, pero la
    referencia queda en la General (RD24). Si una que sigue viva se vuelve a calcular (al cerrarla, al
    editar su InformeOp o con el recálculo por vigencia), toma el precio de la General y no 0.

  - **Medido (simulación de H4, 2026-12-25):** **0** operaciones valorizadas en 0 por el relleno, de los
    dos lados.

  Cambia 4.7, 4.8 y la Fase 5.
- **RD27 (R22) — La traducción de estados de 4.8 queda confirmada.** Decisión de Nico, 2026-12-25.
  Cierra A12 y HU2.
  - La tabla está en 4.8, punto 4. Se traduce por la combinación exacta de claves en `true`. Cualquier
    otra combinación bloquea.
  - **Las proformas quedan en `cerrada` con `proforma.chofer`,** porque en el modelo nuevo una proforma es
    un borrador de InformeLiq. **Hasta que corra H6 figuran en proforma sin un borrador detrás.**
  - Se suman tres combinaciones con proforma de cliente (`proformaCl`), que no están en la copia y
    pueden aparecer en el corte.

  Cambia 4.8 y 4.10.
- **RD28 (R22) — La tarifa base se guarda sin multiplicar.** Decisión de Nico, 2026-12-25.
  - **Por qué:** al cerrar, la app vieja guardaba la `tarifaBase` ya multiplicada. El modelo nuevo la
    guarda sin multiplicar, y sus lectores la multiplican siempre, también en una operación liquidada: el
    InformeOp (`calcularValoresCliente` y `calcularValoresChofer`) y los resúmenes
    (`ResumenOpFactoryService`). Copiada tal cual, toda operación con multiplicador distinto de 1 se
    multiplica dos veces.
  - **La regla, por lado,** según con qué cuenta cierra el total viejo (base, más km, acompañante y
    adicional extra):

    | El total viejo cierra | Tarifa base nueva |
    |---|---|
    | multiplicando la base | se copia (incluye multiplicador 1, y las abiertas, que la guardaban sin multiplicar) |
    | sólo sin multiplicarla | la vieja ÷ multiplicador |
    | sólo sin multiplicarla, con multiplicador 0 | no se puede dividir: RD29 |
    | con ninguna de las dos cuentas | RD29 |

  - **El redondeo:** a centavos, si el valor redondeado por el multiplicador vuelve a dar la base vieja
    con menos de medio centavo de diferencia. Si no, se guarda el cociente sin redondear.
  - **No contradice "trasladar, no recalcular":** no interviene ninguna tarifa ni motor. `aCobrar`,
    `aPagar`, `kmAdicional`, `acompValor` y `adExtraValor` quedan idénticos.

  Cambia 4.8, 4.9 y 4.11.
- **RD29 (R23) — Manda el importe que figura.** Decisión de Nico, 2026-12-26, con la primera simulación de
  H5 a la vista. `aCobrar` y `aPagar` no se tocan nunca. Si las partes no los explican, se corrigen las
  partes o el multiplicador, para que un recálculo posterior no cambie un importe que alguien puso a mano.
  - **Por lado, y en este orden:**

    | # | Caso | Cómo queda |
    |---|---|---|
    | 1 | total 0, con partes que no lo explican, o con un precio distinto de 0 y multiplicador distinto de 0 | multiplicador 0 y las cuatro partes en 0, que es lo que escribe la app con multiplicador 0 |
    | 2 | multiplicador 0 y total distinto de 0 | multiplicador 1; si así tampoco da, sigue por el 4 |
    | 3 | Personalizada con tarifa base, km y precio en 0, que no da su total | `kmAdicional` = total − acompañante − adicional extra |
    | 4 | cualquier otra que no da su total | `tarifaBase` = (total − km − acompañante − adicional extra) ÷ multiplicador, con el redondeo de RD28. Si no es el precio de su tarifa, queda protegida (RD30) |

  - **El precio** es el de la categoría de su `tarifaAplicada*` ya resuelta, o el valor de la eventual. Un
    viaje con tarifa 0 y total 0 conserva su multiplicador.
  - **Si la base o los km dieran negativos, bloquea.** Después de esto no puede quedar ningún lado sin
    cerrar: al armar es un bloqueo, y al verificar, un problema.

  Cambia 4.8, 4.9, 4.10 y 4.11.
- **RD30 (R24) — Un importe que no es el de su tarifa queda protegido.** Decisión de Nico, 2026-12-26, con la
  segunda simulación a la vista. La referencia por fecha (RD24) no cambia.
  - **Por qué en todos los lados, y no sólo en los libres:** editar un InformeOp recalcula sus valores aunque
    el cambio sea la observación, y se puede editar con la liquidación en `'borrador'` o `'emitido'`.
  - **La regla, por lado,** después de RD28 y RD29, con multiplicador distinto de 0 y la tarifa base a más de un
    centavo del precio:
    - **no eventual:** la base va también en `tarifaBaseManualCliente` o `tarifaBaseManualChofer`;
    - **eventual:** la base pasa a ser `datosTarifaEventual.<lado>.valor`, con el concepto intacto, porque el
      motor no mira la base manual de una eventual. Ninguna eventual lleva `tarifaBaseManual*`. El registro de
      `registrosOpEventuales` lleva el valor nuevo. Vale también para las que venían como texto.

    Donde la base es el precio, no se escribe nada, tampoco si la completó RD29. Las reglas de RD29 miran el
    valor que la eventual traía, no el nuevo.
  - **"El precio" es el que tomaría el motor.** En el lado chofer, la columna (chofer directo o proveedor) sale
    de la contratación que el chofer tiene **hoy**, no de la que tenía en la operación. Si cambió, un recálculo
    tomaría la otra columna: esas operaciones también quedan protegidas, y se cuentan aparte.
  - **Límite conocido, que no se resuelve:** protege la tarifa base. Los km y el acompañante se vuelven a
    calcular con la tarifa, así que ahí el total todavía puede cambiar. Incluye los km que completa el caso 3
    de RD29.
  - **Mientras una abierta tenga la base manual,** cambiarle la sección o la categoría de la Personalizada no le
    cambia la tarifa base. El campo sólo se saca desde el editor del InformeOp, después de cerrarla.

  Cambia 4.8, 4.9 y 5.6.
- **RD31 (R26) — H6 no lee el Excel.** Decisión de Nico, 2026-12-26. Todo lo emitido entra como
  `'emitido'`. Las facturadas las marca después una herramienta aparte, H6b, con la lista del usuario. Cambia
  quién hace lo que pide RD6, no qué. H6 se puede correr y repetir sin la lista. Si H6 se repite después de H6b,
  las vuelve a `'emitido'` y hay que repetir H6b. Cambia RD6 y 4.10.
- **RD32 (R27) — El renglón de diferencia.** Decisión de Nico, 2026-12-26. Una liquidación vigente (emitida o
  borrador) cuyos subtotales y renglones no dan su `total` lleva un renglón más, al final de `descuentos[]`:
  concepto "Diferencia con el detalle del sistema anterior" y `valor` = total − subtotales − descuentos, en
  centavos. `descuentoTotal` lo incluye. El `total` no se toca.
  - **Por qué:** sin él, `editarInformeOp` y `editarDatos` recalculan el total desde las partes, y la primera
    edición lo movería por la diferencia, en silencio. Además, el PDF y el Excel mostrarían un detalle que no suma.
  - **No es un ajuste en silencio:** es un renglón visible que dice lo que es, con el razonamiento de RD7.
  - **Los revertidos no lo llevan:** conservan los valores de su documento viejo.
  - Nada lo rechaza en una liquidación de cliente: los gestos, el modal, el PDF y el Excel tratan los renglones
    igual para los tres tipos. Cambia 4.10.
- **RD33 (R27) — El número de la liquidación sin número.** Decisión de Nico, 2026-12-26. Un emitido o anulado sin
  `numeroInterno` lleva el 0 de su serie: `LQCL-0000`, `LQCH-0000` o `LQPR-0000`. La serie empieza en 1, así que
  no choca con ninguna y no cambia el máximo contra el que se controla el numerador.
  - **Por qué no un hueco de la serie:** sería inventar que ése era su número.
  - Los borradores siguen en `null`. Cambia 4.10.
- **RD34 (R29) — Las comisiones se migran desde lo registrado, no se recalculan.** Decisión de Nico, 2026-12-26: "no
  inventemos nada". Cada `informesVenta` es una comisión y cada `resumenVenta`, una liquidación pagada. **El
  Recálculo de comisiones no se ejecuta en la migración.**
  - **Por qué:** hay 93 `informesVenta`, y la simulación del Recálculo sobre 2026 dio 100 (55 por
    1.876.653, 42 por 1.099.850 y 3 por 32.700, una cifra por vendedor): completa con la asignación de hoy también operaciones que nunca
    tuvieron comisión.
  - **Lo que figura manda:** la base es el importe registrado, aunque no sea el `aCobrar` de la operación. El
    porcentaje es el del resumen donde se liquidó y, en las pendientes, el de la asignación de hoy.
  - **Los 2 resúmenes se dan por pagados** (dicho por Nico).
  - **Para que nadie la invente después:** una operación cerrada sin comisión, de un cliente que hoy tiene vendedor,
    queda con `cliente.comisiones: []`, y el Recálculo la respeta. **Límite:** la de un cliente que hoy no tiene
    vendedor no se toca. Si más adelante se le asigna uno y alguien corre el Recálculo, completa su historia.
  - Cambia RD1, 4.3, 4.11, 4.14 y 5.5.

---

## Herramientas por construir

Ésta es la estimación del trabajo de herramental, **en el orden en que se construye** (R13).
Ninguna herramienta de la Fase 4 existe lista para usar. "Depende de" nombra otra herramienta, un
paso o una pregunta abierta.

**Nombres (R13):** H0 a H10 son estas herramientas. **H3 no existe** (RD22) y su número no se reusa. Los huecos que hasta R12 se llamaban H1 a H3
pasaron a llamarse HU1 a HU3 ("Contradicciones y huecos").

| # | Herramienta | Paso | Depende de | Lo que existe, y por qué no sirve |
|---|---|---|---|---|
| H0 | Base común: guardas (proyecto y rol), el mapeo de ids legados (RD10) y el modo simular / ejecutar. Sin foto de origen: la reemplazan los puntos de control (RD15) | todos | — | **Construida en R14 y corrida el 2026-12-25 sobre la copia completa** (resultado en 4.3, sub-paso 0; `servicios/migracion-vantruck/`): la guarda (`vantruck-logistics` simula y ejecuta, `demoapplog` sólo simula, `pf-logistics` nunca, sólo `dev`), la validación del plan, el ejecutor común (lotes de 500, renueva la sesión por lote, sin `registroLog`), la bitácora en `_backup_bitacora` y el mapeo en `_backup_mapeoIds`, con las marcas de descarte (RD10). Desde R29 deja también la correspondencia de los vendedores (4.3, sub-paso 0); la corrida del 2026-12-25 es anterior y no la tiene. No reusa `servicios/migracion/`, donde cada servicio trae su backup con nombre fijo y arma su propio mapeo |
| H1 | Entidades, vehículos, vendedores y `tarifasHabilitadas`; recrea los 6 choferes borrados (RD16); un vehículo por elemento, con id derivado del chofer y la posición (RD17) | 4.3 | H0 | **Construida en R15 y corrida el 2026-12-25 sobre la copia** (resultado en 4.3; `h1-entidades.util.ts` y `h1-entidades.service.ts`, en `servicios/migracion-vantruck/`). No reejecutable. No reusa los servicios viejos: `ChoferMigrationService`, `ClienteMigrationService` y `ProveedorMigrationService` se escribieron para demo: tienen nombres de backup fijos con fecha y cruzan entidades **por CUIT**, que no es único: **2 valores repetidos entre 4 choferes y 19 CUIT que son chofer y proveedor a la vez** (M2-7). El cruce real es por el id numérico viejo, que está en el propio documento (M-C1). Además, `ChoferMigrationService` crea los vehículos con id aleatorio y bajo el chofer aunque sea de proveedor (4.3, punto 4). La "Fecha de nacimiento de choferes" (4.3, punto 6) existe y probablemente no tenga nada que normalizar (M-C3) |
| H2 | Legajos, con los de los 6 recreados (RD16) y las URL de Storage (RD20) | 4.5 | H1, H9 | **Construida en R16 y corrida el 2026-12-25 sobre la copia** (resultado en 4.5; `h2-legajos.util.ts` y `h2-legajos.service.ts`). No reejecutable. Crea las categorías de documentación que falten. No reusa `LegajoMigrationService`: asume `fechaVto` en milisegundos y en la copia son texto (M-C2), y deja afuera, sin frenar, lo que no cruza. El cruce es por `idChofer` numérico, no por CUIT |
| H4 | Tarifas: la General fundida, las Especiales y las Personalizadas, la correspondencia `idTarifa` viejo → versión nueva y su verificación valor por valor (RD23) | 4.7 | H1 | **Construida en R18, corrida el 2026-12-25 sobre la copia, también con RD26 (R21)** (`h4-tarifas.util.ts`, `h4-verificacion.util.ts` y `h4-tarifas.service.ts`). Reejecutable hasta que corra H5. Deja `_backup_mapeoTarifas`, que se lee con `MapeoTarifasService`, y la regla RD24. No reusa `TarifaMigrationService` |
| H5 | Operaciones, tableros, `registrosOpEventuales` (desde las operaciones, RD19) y el numerador `OPER` | 4.8, 4.8b | H1, H4 | **Construida en R22 y corrida el 2026-12-26 sobre la copia** (resultado en 4.8; la primera ejecución falló por el tamaño del lote, R25) (`h5-operaciones.util.ts`, `h5-valores.util.ts`, `h5-proteccion.util.ts`, `h5-vehiculos.util.ts`, `h5-referencias.util.ts`, `h5-tableros.util.ts`, `h5-verificacion.util.ts` y `h5-operaciones.service.ts`). No reejecutable. Las eventuales van acá y no en H4 porque su `idOperacion` es el de la operación migrada. No reusa `OperacionMigrationService`, que sólo tiene limpiezas de demo, ni `TarifaMigrationService` |
| H6 | InformeOp e `informesLiq`, en una sola herramienta, con el tramo y el `periodoClave` de RD18 | 4.9, 4.10 | H5 | **Construida en R26, ajustada en R27 y corrida el 2026-12-26 sobre la copia** (resultado en 4.10) (`h6-informes-op.util.ts`, `h6-lectura.util.ts`, `h6-diferencias.util.ts`, `h6-revertidos.util.ts`, `h6-liquidaciones.util.ts`, `h6-plata.util.ts`, `h6-verificacion.util.ts` y `h6-liquidaciones.service.ts`). Reejecutable, en lotes de 200. No lee el Excel (RD31). Una sola herramienta resuelve C9: los ids de los dos lados salen de la misma pasada |
| H6b | Marca `'facturado'`, sin comprobante, las liquidaciones de la lista del usuario (RD6, RD31) | 4.10 | H6, el Excel del usuario | No existe |
| H10 | Comisiones de venta y sus liquidaciones, desde lo registrado (RD34) | 4.11 | H5 | **Construida en R29 y corrida el 2026-12-26 sobre la copia** (resultado en 4.11) (`h10-comisiones.util.ts`, `h10-verificacion.util.ts`, `h10-comisiones.service.ts` y `mapeo-vendedores.util.ts`). Reejecutable, en lotes de 200. Verifica con la misma lógica del Recálculo de comisiones, que salió de `RecalculoComisionesService` a `recalculo-comisiones.util.ts` |
| H7 | Apertura de saldos | 4.13 | H6, A2 | No existe |
| H8 | Verificador del modelo nuevo | 4.14 | todas; crece con H6b y H7 | **Construida en R31 y corrida el 2026-12-26 sobre la copia** (resultado en 4.14) (`h8-verificador.util.ts`, `h8-control.util.ts`, `h8-lectura.util.ts`, un `h8-…util.ts` por grupo de controles y `h8-verificador.service.ts`; panel propio en `/migracion`). Sólo lee: no escribe datos, ni la bitácora, ni el registro de actividad. Revisa la base entera contra las reglas del modelo, sin comparar con lo que armó ninguna herramienta. No reusa `herramientas/mediciones`, que lee campos del modelo viejo (V1) |
| H9 | Archivos de legajos: de Cloudinary a Storage (RD20) | 4.5, antes de H2 | H0, 1.4 | **Construida en R16 y corrida el 2026-12-25 sobre la copia** (resultado en 4.5; `h9-archivos.util.ts`, `h9-archivos.service.ts` y `archivos-migracion.service.ts`). Reejecutable: saltea lo que ya está en Storage |

**Lo que ya sirve:** el Recálculo de resúmenes (4.11), en cualquier proyecto
(rol `dev` y el id del proyecto escrito). El de comisiones también funciona, pero en la migración no se
ejecuta (RD34). H0 ya corrió sobre la copia completa (2026-12-25, 4.3).
H1 también corrió sobre la copia (2026-12-25, 4.3), y después H9 y H2 (2026-12-25, 4.5), H4 (2026-12-25, 4.7),
H5 (2026-12-26, 4.8), H6 (2026-12-26, 4.9 y 4.10), el Recálculo de resúmenes y H10 (2026-12-26, 4.11), y H8
(2026-12-26, 4.14).

**Dónde se prueba cada una.** Demo no tiene datos del modelo viejo, y sus colecciones se llaman
igual que las que se migran (`choferes`, `operaciones`…): correr ahí H1 a H6 no prueba nada y
puede pisar los datos de demo. En demo se prueban sólo las guardas, la pantalla y la simulación,
más H7 y H8, que trabajan sobre el modelo nuevo. **La lógica va con specs sobre datos
sintéticos**, y después contra la copia, en el ensayo.

---

## Fase 0 — Preparación. HECHA

Está hecha. Se documenta porque **0.5, 0.6 y 0.7 se repiten**: 0.6 en cada pasada; 0.5 y 0.7 en
el corte (4.2) y, si se confirma la propuesta de 3.1, antes del último ensayo. **Desde R13 los
demás ensayos no exportan producción:** importan la base fija de 3.1. **Y antes de cada import va
1.1b:** el import no borra.

**Ejecutada y verificada el 2026-12-21.** Los números son la línea de base de todo lo que sigue.

| Paso | Qué | Estado | Dónde quedó |
|---|---|---|---|
| 0.1 | PITR en los dos proyectos | hecho | `pf-logistics` (consola de Google Cloud → Firestore → Recuperación ante desastres) y `vantruck-logistics` |
| 0.2 | Backup diario programado | hecho | en el destino, `vantruck-logistics` |
| 0.3 | Bucket para los exports | hecho | `vantruck-logistics-firestore-backups` (detalle abajo) |
| 0.4 | Permiso sobre ese bucket del agente de servicio de Firestore **del origen** | hecho | `service-409434721530@gcp-sa-firestore.iam.gserviceaccount.com` (el de `pf-logistics`) con **Administrador de almacenamiento**, asignado directo sobre el bucket, no heredado. **Corregido en R8:** decía "del destino" |
| 0.5 | Export de `pf-logistics` **desde un momento anterior** (PITR), snapshot de las 22:15 | hecho | **96.697 documentos, 73,33 MB, 9 s** |
| 0.6 | Import a `vantruck-logistics` | hecho y verificado | **96.697 documentos** (coincide con el origen), 73,89 MB, **~8 min** (22:33:52 → 22:41:46). A1: 53 colecciones bajo `Vantruck/datos` más `users`, ninguna vacía |
| 0.7 | `auth:export` de `pf-logistics` | hecho | `firebase auth:export usuarios-pf-logistics.json --format=json --project pf-logistics`. El archivo y los parámetros del hash, guardados aparte, **los dos fuera del repo** (detalle abajo) |

**El destino (`vantruck-logistics`, RD12):**
- cuenta de Google nueva, cuenta de facturación nueva, plan Blaze;
- Firestore: edición **Standard**, base **`(default)`**, región **`southamerica-east1`**, modo
  producción (`allow read, write: if false`);
- PITR y backup diario programado habilitados;
- bucket `vantruck-logistics-firestore-backups`:
  - `southamerica-east1`, clase Standard;
  - acceso uniforme y prevención de acceso público activada;
  - eliminación no definitiva en el valor por defecto;
  - encriptación administrada por Google;
  - sin política de retención, sin versionado y sin regla de ciclo de vida.

**Auth (0.7):**
- **6 usuarios**, los 6 con `passwordHash` y `salt`;
- **0 con `customAttributes`**: los claims del destino nacen de `syncRoleClaim` (1.7), no del
  import;
- 5 con `emailVerified`, ninguno deshabilitado, sin proveedores de login externos;
- en la base hay 5 documentos de usuario contra esos 6 de Auth;
- los roles están en el formato viejo, mapa de booleanos, y ninguno tiene más de uno en `true`.
  **`god` es el `dev` del modelo nuevo**, y `demo` existe en un solo usuario (1.0).

**Lo que hay hoy en el destino es la foto del 2026-12-21 a las 22:15**, de la base entera
(`logs` y `users` incluidos). **De ella sale la base de los ensayos** (3.1), exportada antes del
primer vaciado. No sirve para el corte: 1.1b la borra.

**Todo export posterior lleva `--collection-ids` (RD1):** el de la base de los ensayos (3.1,
desde la copia) y el del corte (4.2, desde producción). El export de la Fase 0 fue de la base
entera, con `logs` y `users` adentro. Desde R2, cada export lista las colecciones que viajan (27 desde R29), y
el import trae todo lo que el export contenga.

**Lo que viaja: 27 colecciones, 12.484 documentos** (suma de los conteos del inventario A1 de la
copia del 2026-12-21):

```
choferes, clientes, proveedores, vendedores, legajos, noOperativo, numeradores, operaciones,
tarifasGralChofer, tarifasGralCliente, tarifasGralProveedor,
tarifasEspChofer, tarifasEspCliente, tarifasEspProveedor, tarifasPersCliente,
historialTarifasGralChofer, historialTarifasGralCliente, historialTarifasGralProveedor,
historialTarifasEspChofer, historialTarifasEspCliente, historialTarifasEspProveedor,
historialTarifasPersCliente, tarifasEventuales,
resumenLiq, proforma,
informesVenta, resumenVenta
```

**`informesVenta` (93) y `resumenVenta` (2) viajan desde R29 (RD34).** Hasta R28 no viajaban: la primera, porque
las comisiones se iban a recalcular desde las operaciones; la segunda, por ser legado sin consumidor. Ahora las lee
H10. Ninguna choca con otra regla del export: `--collection-ids` compara el id completo de la colección, así que
`resumenVenta` no arrastra a `resumenLiq` ni a las `resumenLiq*`, y el código viejo no tiene subcolecciones con esos nombres.

**Lo que no viaja, y por qué:**

- `logs` y `papelera`: el histórico queda legible en `pf-logistics`.
- `users`: **crítico.** Si viajara, el import del corte pisaría los cinco documentos que la
  Fase 1 escribió con el `role` traducido, los dejaría con el mapa viejo de booleanos, y los
  cinco usuarios caerían en "Sin acceso". El mapeo uid → rol se captura antes, en 1.0.
- `resumenFinanzas`: discrepa un 12 % con `resumenLiq` y no sirve de fuente.
- Las 13 de `legacySoloLectura` que existen (`factura*`, `facturaOp*`, `facOpLiq*`,
  `resumenLiq{Clientes,Choferes,Proveedores}` y `tableroDiario`) y las 3 `copiaFacturaOp*`:
  legado sin consumidor.
- `informesOpClientes/Choferes/Proveedores`, `infOpLiq*` y `resumenOpMensual`: se reconstruyen o se recalculan desde las operaciones.

El documento raíz `Vantruck/datos` (1 documento, A1) tampoco entra: `--collection-ids` filtra
por id de colección. **No es un riesgo abierto, es una verificación del ensayo** (Fase 3,
"Verificación"). En Firestore las subcolecciones existen sin el documento padre: las rutas
`Vantruck/datos/<colección>` funcionan aunque `Vantruck/datos` no exista. Y ese documento está
vacío, así que no hay dato que perder. El código no lo lee: toda ruta de `src/` y de
`functions/src` apunta a `Vantruck/datos/<colección>/…`, nunca al documento. Se confirma
la primera vez que la app arranca contra el destino del ensayo, en segundos.

---

## Fase 1 — Infraestructura del proyecto destino

Va **antes del corte**, sin tocar producción. **Es enteramente reversible:** si sale mal, se
borra el proyecto destino y se rehace. El orden de 1.3 a 1.9 **no es negociable**: las reglas
consumen el Custom Claim, y si se deployan antes de que los claims existan, todo el proyecto
queda bloqueado (CLAUDE.md, "Cloud Functions", orden de deploy obligatorio).

**`--account` (R15).** El destino vive en una cuenta de Google distinta de la de `pf-logistics`
(RD12). Todo comando de la CLI de Firebase contra el destino lleva, además de
`--project vantruck-logistics`, `--account <cuenta dueña del proyecto>`, también los que este
runbook escribe sin él. El mail no se anota acá.

### 1.0 Capturar el mapeo uid → rol de los cinco `/users` de producción

- **Estado (R16): hecho.** Se resolvió al escribir los roles en 1.7.

- **Qué:** escribir, para cada uno de los cinco documentos de `/users` de `pf-logistics`, su
  `uid` y el rol traducido. **Va antes de cualquier export filtrado:** desde RD1, `users` no
  viaja, y si el mapeo no se captura acá no queda en ningún lado.
- **Traducción:** hoy es el mapa viejo `{admin, god, manager, user, demo}`, y ningún usuario
  tiene más de uno en `true`. La traducción es directa: `god` → `'dev'`, y los demás conservan
  su nombre. `demo` existe en un solo usuario (0.7).
- **Depende de:** nada. **Lo necesita:** 1.7.
- **Ejecuta:** Nico, leyendo `pf-logistics` (una sesión de Claude no lee producción) o desde la
  copia del ensayo.
- **Dura:** minutos.
- **Vuelta atrás:** no aplica: sólo lee.
- **Verificación:** 5 filas `uid → role`, cada `role` uno de los cinco válidos, y ninguno con
  más de un booleano en `true` en el origen.
- **Dónde queda escrito:** propuesta, a confirmar por Nico: junto al archivo de `auth:export`
  de 0.7, **fuera del repo**. Son uids de personas reales, así que no van a `docs/`.
- **Detalle:** la spec de R2.

### 1.1 ➕ Crear el proyecto destino

- **Qué:** proyecto Firebase en Blaze, con Firestore en modo nativo, Authentication con
  email/password, Storage y Hosting.
- **Estado (R8): hecho en lo que toca a Firestore.** `vantruck-logistics`, en Blaze, con
  Firestore Standard `(default)` en `southamerica-east1` (Fase 0, RD12). La ubicación quedó
  elegida y es la de las funciones (A8 cerrada). **Sin registrar:** que Authentication
  (email/password), Storage y Hosting estén habilitados. Se confirma al empezar 1.4 y 1.6.
- **Depende de:** nada. **Lo necesitan:** todos los pasos de la Fase 1.
- **Ejecuta:** Nico, en la consola.
- **Dura:** —
- **Vuelta atrás:** borrar el proyecto. **La ubicación de Firestore no se cambia nunca.**
- **Verificación:** el proyecto aparece en la consola en Blaze, con Firestore en
  `southamerica-east1`.
- **Detalle:** no hay checklist. Ver HU1.

### 1.1b ➕ Vaciar `Vantruck/datos` del destino antes de cada import

- **Qué:** dejar **0 documentos bajo `Vantruck/datos`** de `vantruck-logistics` antes de cada
  import: antes del primer ensayo, entre ensayos y antes del import del corte (4.2). `/users` no
  se toca. **Reescrito en R13:** hasta R12 el mecanismo era borrar la base y recrearla.
- **Por qué:** el import no borra (RD12, razón 1). Un import nuevo pisa los documentos que
  coinciden por id, pero **deja vivo todo lo demás**: lo que producción borró entre la foto vieja
  y el corte, y todo lo que creó el ensayo (`vehiculos`, `tarifas`, `informesOp`, `informesLiq`,
  `movimientosFin`…). Los conteos cerrarían por arriba del número real, y nada lo avisaría.

> **⚠ COMPUERTA CRÍTICA.** El ensayo se hace en este mismo proyecto (RD14), así que **después del
> último ensayo el destino tiene datos de ensayo adentro.** Si el vaciado de la corrida real se
> saltea o falla a medias, la migración corre encima de esa basura y **nada lo avisa**: las
> herramientas escriben, las cifras se parecen y 4.14 puede no verlo. **La verificación previa al
> import (abajo) es lo único que separa una corrida limpia de una contaminada. No se importa sin
> ella.**

- **Cómo:**

  ```
  firebase firestore:delete Vantruck/datos --recursive --project vantruck-logistics
  ```

  - Borra el documento `Vantruck/datos` y todas sus subcolecciones, a cualquier profundidad.
  - **Sin barra inicial en la ruta:** Git Bash convierte `/Vantruck/datos` en una ruta de
    Windows antes de que la CLI la vea.
  - **Flags confirmados en R13** contra `firebase firestore:delete --help` de la CLI instalada,
    **la 14.10.1**: `-r, --recursive`, `--shallow`, `--all-collections`, `-f, --force` y
    `--database <databaseId>` (sin él, `(default)`). Son los que la spec de R13 citaba de la
    16.0.1, que no está instalada. Si la CLI se actualiza antes del corte, confirmarlos de nuevo.
  - El pedido de confirmación muestra el proyecto. En la 14.10.1 dice: "You are about to delete
    the document at `Vantruck/datos` and all of its subcollections for
    `projects/vantruck-logistics/databases/(default)/documents`" (leído del código de la CLI).
    **Hay que leer el proyecto ahí antes de aceptar.**
  - La primera vez borra unos 96.692 documentos (derivado: la foto de la Fase 0 menos los 5 de
    `/users`), más de la mitad de ellos de `logs`. Desde la segunda, lo que haya dejado la pasada
    anterior.

> **⚠ ESTE COMANDO PUEDE BORRAR PRODUCCIÓN.** Hasta 5.1b, el alias `vantruck` de `.firebaserc`
> **es `pf-logistics`.** El mismo comando con `--project vantruck`, o sin `--project` con ese
> alias activo (`firebase use`), borra `Vantruck/datos` de producción. **La guarda del deploy
> (1.2) no lo cubre:** corre sólo en `predeploy:vantruck`. Sin excepciones:
> - **siempre el id literal `vantruck-logistics`**, nunca un alias;
> - **nunca `--force` ni `-f`:** salta la confirmación, que es la única pantalla que muestra el
>   proyecto.

- **Por qué no `--all-collections`:** borra también `/users`, que está fuera de
  `Vantruck/datos`. Sin esos documentos nadie entra a la app (el login termina en `/limbo`), y
  habría que rehacer 1.7 en cada pasada. Con la ruta, `/users` sobrevive. Los claims viven en
  Auth: `syncRoleClaim` no los toca cuando se borra un documento (verificado en R13:
  `functions/src/syncRoleClaim.ts` sale sin hacer nada si el documento ya no existe).
- **Lo que el vaciado no toca:** PITR, el backup diario programado, los índices (1.5) y las
  reglas (1.9), que son de la base y no de sus documentos; tampoco Auth, las funciones, Storage,
  Hosting, el bucket de exports ni su permiso (0.3, 0.4). **Por eso 1.1b no tiene orden respecto
  de 1.5, 1.7 y 1.9** (R13). Con el mecanismo anterior, recrear la base, había que ir antes de
  ellos o repetirlos.
- **Si falla a medias:** se vuelve a correr el mismo comando. Borra lo que haya quedado.
- **Respaldo, si el comando no sirve:** borrar la base `(default)` y recrearla con los parámetros
  de RD12 (edición Standard, `(default)`, `southamerica-east1`, modo producción). Obliga a rehacer
  PITR y el backup diario, los índices (1.5), las reglas (1.9) y los `/users` (1.7), y con ellos
  1.8. Sin medir si el id `(default)` queda disponible enseguida para recrearla.
- **Depende de:** 1.1. **Lo necesitan:** 3.1, 3.5 y 4.2, y la restauración de cualquier punto
  de control (RD15): el import no borra.
- **Ejecuta:** Nico, un comando.
- **Dura:** sin medir. La primera corrida lo mide (Fase 3, "Cómo se vuelve el destino a cero").
- **Vuelta atrás:** no hay qué conservar. La base de los ensayos queda en el bucket (3.1); la foto
  de producción, en el bucket y en `pf-logistics`.
- **Verificación, antes de cada import (la compuerta):**
  - `node medir.js … --solo inventario` contra `vantruck-logistics`
    (`herramientas/mediciones/README.md`): **0 colecciones y 0 documentos bajo `Vantruck/datos`**,
    y la raíz con sólo `users`;
  - **`/users` con exactamente los 5 documentos, cada uno con su `role` válido.** El inventario
    los cuenta, pero no mira el `role`: eso se revisa en la consola. **La primera vez, antes de
    1.7, `/users` tiene todavía los 5 del formato viejo** (el mapa de booleanos): es lo esperado,
    1.7 los reescribe;
  - después del import, el conteo coincide con el del export (verificación de 3.1 y de 4.2).
- **Detalle:** RD12 y RD14.

### 1.2 ➕ Configuración de la app para el destino

- **Qué:**
  - un environment del destino, con su `firebaseConfig` (`vantruck-logistics`) y con
    `functionsRegion: 'southamerica-east1'` declarado. **Es un archivo nuevo, no
    `environment.vantruck.ts`:** la configuración `vantruck` sigue apuntando a `pf-logistics`
    hasta el switch, y se repunta en 5.1b (R9);
  - su configuración de build en `angular.json`, con el budget del inicial (aviso 2 MB, error
    3 MB);
  - el alias del destino en `.firebaserc`;
  - el dominio de Hosting en los dominios autorizados de Auth.
- **Depende de:** 1.1. **Lo necesitan:** 1.10, y toda herramienta de `/migracion` que corra
  contra el destino.
- **Hecho en código en R14:** `src/environments/environment.destino.ts`, la configuración
  `destino` de `angular.json` (build y serve), el alias `destino` → `vantruck-logistics` en
  `.firebaserc`, y `start:destino`, `build:destino` y `deploy:destino` en `package.json`
  (`deploy:destino` publica sólo Hosting, con `--project vantruck-logistics` literal y sin
  `firebase use`). `build:destino` compila con el inicial en 1,53 MB.
- **Dominios autorizados: hecho (R34).** El login funciona en el sitio publicado (1.10).
- **Ejecuta:** código (un commit), y Nico en la consola para el dominio autorizado.
- **Dura:** sin medir.
- **Vuelta atrás:** revertir el commit.
- **Verificación:** `npm run build:<destino>` compila. El bundle inicial queda dentro del
  budget (hoy 1,53 MB en demo).
- **Cuidado, hasta 5.1b:** en `refactor`, `npm run deploy:vantruck` publica la app nueva en
  `pf-logistics`, sobre los datos del modelo viejo. Entre 1.2 y 5.1b, los deploys de la app nueva
  van sólo por la configuración del destino.
  - **Guarda (R11):** `guarda-deploy-vantruck.js`, en la raíz, junto a `set-version.js`. Lo
    corre `predeploy:vantruck` en `package.json`, y sin `DEPLOY_VANTRUCK=si-confirmo` sale con
    1 antes de que el deploy arranque.
  - No toca `deploy:demo`, `build:vantruck` ni `build:demo`: construir no publica.
  - La guarda la saca 5.1b.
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
- **Hecho (2026-12-23, R15):** las 6 funciones, en `southamerica-east1`.
- **`verificarVencimientosDocumentacion` con RD25, redesplegada en el destino (R34, 2026-12-27)** y forzada: el
  resultado está en 4.5. **Falta el deploy en demo.**
- **Lo que pasa en el primer deploy de un proyecto nuevo (R15):**
  - fallaron Eventarc y dos compilaciones, y hubo que volver a desplegar;
  - **las dos callable que fallaron al crearse** (`crearUsuario` y `eliminarUsuario`) **quedaron
    después sin acceso público.** La CLI da ese acceso al crear la función y no al actualizarla,
    así que el segundo deploy no lo repuso: respondían un 403 en HTML. Se borraron y se
    redesplegaron;
  - **la comprobación, para las 4 callable:** un POST sin sesión tiene que devolver el JSON
    `PERMISSION_DENIED` de la función, no una página "Forbidden". `functions:list` no lo muestra.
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
- **Depende de:** 1.1. **Lo necesitan:** 4.5 (H9 copia ahí los 523 archivos de los legajos,
  RD20) y 1.10 (la prueba de subida).
- **Ejecuta:**
  - Nico crea el bucket y carga el CORS;
  - deploy: `firebase deploy --only storage --project <destino>`.
- **Hecho (2026-12-23, R15):** bucket `vantruck-logistics.firebasestorage.app`, en
  `southamerica-east1`; CORS de GET y HEAD para los dominios `web.app` y `firebaseapp.com` del
  proyecto y para `localhost:4200`; reglas desplegadas. **La subida real quedó probada con H9**
  (2026-12-25, R17): 523 archivos, con las reglas y el claim reales. Si hay un dominio propio, hay que
  sumarlo al CORS.
- **Dura:** sin medir.
- **Vuelta atrás:** borrar el bucket o redeployar las reglas.
- **Verificación: hecha (R17).** Las reglas de Storage exigen el claim, así que hacía falta 1.8: H9
  subió los archivos con la sesión del `dev`, y Nico abrió una imagen y un PDF desde Legajos.
- **Detalle:** `migracion-vantruck`, "Deuda abierta — verificar bucket de Storage…" (las tres
  piezas por separado) y `modulo-legajos`; `modulo-facturacion`, checklist de Facturación
  (`storage.rules` de `facturas/`).

### 1.5 Índices de Firestore

- **Qué:** deploy de `firestore.indexes.json`, con sus 6 compuestos (5 hasta R28). Entre ellos están los dos
  de las checklists externas: `informesLiq (estado, periodoClave)` (Facturación) e
  `informesLiq (estado, estadoFinanciero)` (Finanzas).
- **Depende de:** 1.1. **Lo necesitan:** las pantallas de Facturación y Finanzas después del
  switch, y las verificaciones de 4.14.
- **Ejecuta:** un deploy:
  `firebase deploy --only firestore:indexes --project <destino>`.
- **Dura:** sin medir. Sobre una base vacía, la construcción es corta. **Conviene que vaya en
  la Fase 1 y no después de cargar los datos.**
- **Hecho (2026-12-23, R15):** los 5 primeros, habilitados.
- **El 6.º faltaba en el archivo (R28).** Lo pidió Firestore al abrir Liquidación en el destino, y Nico lo mandó a crear
  desde la consola. Ya está en el archivo: un proyecto nuevo lo recibe con el deploy.
  - Se revisaron todas las consultas de la app y de `functions/`: no falta otro.
  - `informesLiq (estado, estadoFinanciero)` probablemente sobre: su consulta es una igualdad y un `in`, sin
    rango ni orden. Queda, porque no molesta.
- **Vuelta atrás:** redeployar o borrar índices. Es inocuo.
- **Verificación:** la consola muestra 6 índices compuestos, todos en estado "Habilitado":
  - `registroLog (coleccion, timestamp)`;
  - `papeleraEventos (estado, timestamp)`;
  - `informesOp (tipo, estado, fecha)`;
  - `informesLiq (estado, periodoClave)`;
  - `informesLiq (estado, estadoFinanciero)`;
  - `operaciones (estado.ciclo, fecha)`, con `fecha` descendente. Además, Liquidación abre y carga su listado
    sin que Firestore pida un índice.
- **Detalle:** `modulo-facturacion` y `modulo-finanzas`, sus checklists.

### 1.6 `auth:import` de los 5 usuarios

- **Qué:** importar al Auth del destino los 5 usuarios que tienen documento en `/users`, con sus
  `uid` originales y sus hashes de contraseña. El 6.º usuario de Auth no se importa.
- **Depende de:** 1.1 y 0.7. **Lo necesitan:** 1.7.
- **Ejecuta:** un comando, `firebase auth:import`, sobre el archivo de 0.7 filtrado a esos 5,
  con `--project vantruck-logistics`. Necesita los parámetros del hash de `pf-logistics`
  (algoritmo, clave, separador de sal, rondas, costo de memoria), pasados como
  `--hash-algo`, `--hash-key`, `--salt-separator`, `--rounds` y `--mem-cost`. **Ya están
  guardados** junto al archivo de 0.7, fuera del repo (Fase 0). **Sin los parámetros correctos
  el import termina bien igual, pero las contraseñas no se validan:** nadie puede entrar, y el
  error aparece recién en el login. Una sesión de Claude no los lee.
- **Hecho (2026-12-24, R15):** 5 usuarios importados, **antes** de escribir los `role` (1.7). Los
  parámetros del hash son los correctos: el `dev` entró con su contraseña de siempre (1.10). El
  archivo trae 0 usuarios con `customAttributes`, así que no se importa ningún claim viejo.
- **Dura:** sin medir.
- **Vuelta atrás:** borrar los usuarios del Auth del destino.
- **Verificación:** **5** usuarios en Auth del destino, con los mismos `uid` que en `/users`.
  Cada uno entra con su contraseña de siempre: probado con el `dev` (1.10); los otros 4, en el switch (4.15).
- **Detalle:** la spec del runbook. CLAUDE.md, "Autenticación y roles".

### 1.7 Escribir los 5 `/users` con `role`

- **Qué:** un documento `/users/{uid}` por usuario, con el `role` del mapeo capturado en 1.0
  (`god` → `'dev'`; los demás conservan su nombre). **Acá nacen los
  Custom Claims:** `auth:import` no dispara triggers; la escritura de `/users` dispara
  `syncRoleClaim`.
- **Depende de:** 1.0, 1.3 y 1.6. **Lo necesitan:** 1.8 y 1.9.
- **Ejecuta:** Nico, en la consola de Firestore o con un script con Admin SDK. **No puede ser
  desde la app:** `crearUsuario` no crea `dev` y genera otro `uid`, y no hay todavía ninguna
  sesión con claim.
- **Hecho (2026-12-24, R15):** 5 roles escritos (1 `dev`, 2 `admin`, 1 `user` y 1 `demo`) y el mapa
  viejo `roles` borrado de los 5 documentos.
- **El orden con 1.6 importa (R15):** primero el import a Auth y después el `role`.
  `syncRoleClaim` no reintenta si el usuario todavía no existe en Auth, y ese claim no nace.
- **Dura:** sin medir.
- **Vuelta atrás:** reescribir los documentos.
- **Verificación:** 5 documentos, cada uno con un `role` de los cinco válidos.
- **Detalle:** CLAUDE.md, "Custom Claims + Cloud Function `syncRoleClaim`". `users` no viaja
  (RD1), así que el import del corte no pisa estos documentos (C1, resuelta).

### 1.8 Verificar los 5 claims

- **Qué:** confirmar que cada usuario tiene el claim `role` igual al de su documento.
- **Depende de:** 1.7. **Lo necesita:** 1.9, que no se ejecuta sin esto.
- **Ejecuta:** un comando, `firebase auth:export` del destino.
- **Hecho (2026-12-24, R15):** 5 de 5.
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
- **Hecho (2026-12-24, R15):** desplegadas, con los 5 claims ya verificados.
- **Redesplegadas antes de H10 (2026-12-26, R30).** `resumenVenta` no tenía mapeo en `moduloDe()`, y sin él ni `dev`
  la puede leer. Lleva el perfil de Vendedores.
- **Dura:** sin medir.
- **Vuelta atrás:** redeployar la versión anterior.
- **Verificación:** todos los `test-*-rules.mjs` en verde contra el emulador, y en V11 (4.14)
  cada rol entra y ve lo que le corresponde.
- **Detalle:** CLAUDE.md, "Security Rules"; cada checklist de frente, punto "Reglas".
  `migracion-vantruck`, checklist de comprobantes externos, punto 1.

### 1.10 ➕ Deploy de la app y prueba de humo

- **Qué:** deploy de Hosting con el build del destino, y probar la app publicada con el `dev`. Los demás roles se
  prueban en V11 (4.14).
- **Depende de:** 1.2 a 1.9. **Lo necesitan:** 4.3 en adelante (las herramientas de
  `/migracion` corren en la app) y 4.15.
- **Ejecuta:** Nico, con `npm run deploy:destino -- --account <cuenta>`. **El `--` del medio hace que la cuenta le
  llegue a la CLI;** sin él se la queda npm.
- **Hecho (2026-12-27, R34):** publicada en https://vantruck-logistics.web.app, desde el commit `c94644b2`. Correctos:
  el login, F5 en una ruta interna, los módulos, los archivos de legajo, el Excel y el PDF.
- **Dura:** sin medir.
- **Vuelta atrás:** redeployar.
- **Verificación:**
  - el `dev` entra y ve `/migracion`;
  - F5 en una ruta interna vuelve a la misma pantalla;
  - los módulos abren sin errores de consola;
  - un archivo de legajo sube y baja (verifica 1.4);
  - se descargan un Excel y un PDF.
- **Detalle:** no hay checklist. Ver HU1.

---

## Fase 2 — Limpieza previa en producción

La hace **Nico, desde la app de producción, como usuario**. Va **antes de la copia final** del
corte (4.2). Si se hace después, hay que rehacerla en el destino. Las cifras son de la copia del
2026-12-21: hay que repetir la medición sobre una copia fresca (la del último ensayo, si se confirma la propuesta
de 3.1, o la del corte) para ver si cambiaron.

**Vuelta atrás de toda la fase:** editar de vuelta desde la app. **Toca producción:** cada cambio
queda en el log viejo de `pf-logistics`. **Sin verificar:** que la app de `main` permita hacer
2.2 y 2.4 sin pasar por la consola (C12).

| Paso | Qué | Cifra medida | Verificación (sobre la copia siguiente) |
|---|---|---|---|
| 2.1 | Corregir los CUIT que no pasan módulo 11 | **20**: 17 choferes y 3 clientes (M2-7). Uno de los choferes no tiene 11 dígitos | M2-7: "Fallan módulo 11" en 0 |
| 2.2 | Las dos vigentes duplicadas de `tarifasEspProveedor` | 1 colisión: misma entidad, misma `fecha`, 2 versiones (M2-2) | M2-2: colisiones de `tarifasEspProveedor` en 0 |
| ~~2.3~~ | **Retirado en R27.** `LQCH-670` y `LQCH-672` no son números mal puestos: son dos de los pares de A15 (mismo chofer, mismo día, 2026-03-02, y mismo total), emitidos dos veces | 2 repetidos, cada uno ×2 (M3-6). Los números 669 y 671, que faltan, quedan como huecos | Nada que corregir en producción: H6 deja una de cada par en `'revertido'` (4.10) |
| 2.4 | La versión fuera de orden de `historialTarifasPersCliente` | 1 inversión (M2-2) | M2-2: inversiones en 0 |

**🟥 Además, antes del corte (R20): el precio sin completar de una Personalizada vigente.** Lo tiene que
cargar el usuario en la app actual, porque hay que saber cuánto se cobra. Detalle en 4.7. No es un paso
aparte.

**Fuera de la Fase 2 desde R2 (RD5):** la operación ambigua de las dos AAA111. Corregir al chofer en
producción no la arregla, porque la operación resuelve contra su propia copia congelada del array
de vehículos (C11). Si hace falta hacer algo, es sobre esa única operación en el destino,
después de migrar: V13 de 4.14.

**Con RD3, 2.2 y 2.4 dejan de ser imprescindibles en producción:** los linajes históricos se
pueden acomodar en la herramienta de 4.7 (H4). **Desde R6, además, 4.7 los resuelve solo:** las dos
vigentes duplicadas de 2.2 son una de las 5 colisiones reales, y se carga la posterior por
`idTarifa` y se descarta la anterior; la inversión de 2.4 es un desorden de `fecha`, y la carga
se ordena por `idTarifa`. Siguen en la lista porque la spec los pone, y porque
corregirlos en el origen deja menos avisos en H4.

- **Ejecuta:** Nico, en la app vieja.
- **Dura:** sin medir.
- **Lo necesitan:** 4.2. Para el ensayo, alcanza con que el ensayo tome nota de lo que
  encuentra.
- **Detalle:** `migracion-vantruck`, "Checklist — … tipos de factura", punto 1 (CUIT). Lo demás
  sale de las mediciones.

**Lo que esta fase no cubre y las mediciones muestran:** M2-2 encuentra **8** casos de versiones
del mismo día en las familias de tarifas, y la Fase 2 corrige 2. Con RD3, los demás se acomodan en
4.7 y no hace falta tocarlos en producción. Ver C8.

**Consulta al cliente, no tarea de migración (R7):** preguntarle a Vantruck cuáles de las 1.016
operaciones vivas siguen vivas de verdad (4.8, "Condición conocida"). La respuesta no cambia la
migración. Las que ya no estén vivas se resuelven en la app, después del corte.

**Consulta al cliente sobre A15 (R10), con los grupos separados.** No se pregunta lo mismo por
todos:
- **Los 3 pares del mismo día** (uno del 2025-11-19 y dos del 2026-03-02): mismas operaciones y
  mismo total. Se leen como una emisión repetida. **Entran con la regla, sin consulta.**
- **El par con dos semanas de diferencia** (2025-03-21 y 2025-04-04) es el único que se pregunta,
  con sus dos `numeroInterno`: **LQCH-0098** (2025-03-21) y **LQCH-0122** (2025-04-04). Hay dos lecturas posibles:
  - fue una reliquidación tras una corrección, y la regla acierta;
  - **las dos salieron de verdad y una se pagó.** Entonces hay un movimiento real que la app no
    va a reflejar.
- **La segunda mitad de la pregunta, sobre la conciliación:** si el Excel del usuario tiene esa
  liquidación **una vez**, sacar el duplicado acerca la app al Excel; si la tiene **dos**, los
  aleja, y la apertura (4.13) tiene que contar con esa diferencia.
- **Los 2 pares con la anterior anulada no se preguntan:** la anulación ya la decidió el usuario
  en la app vieja.

**Consulta al usuario por dos liquidaciones de cliente (R28).** Se emitieron por menos de lo que suman sus
viajes. Puede ser plata sin cobrar, o que la diferencia se haya facturado aparte:

| Liquidación | Emitida por | Suman sus viajes | Diferencia |
|---|---:|---:|---:|
| LQCL-0249 | 12.396.000 | 17.144.000 | −4.748.000 |
| LQCL-0623 | 3.937.500 | 4.892.250 | −954.750 |

No frena nada: las dos conservan su total y llevan el renglón de diferencia (RD32).

---

## Fase 3 — El ensayo

**Qué es:** la Fase 4 entera, pasos 4.2 a 4.14, corrida sobre la base de los ensayos (3.1), en el
mismo destino (RD14), con las herramientas ya construidas. Se anotan las diferencias y se mide
cuánto dura cada paso de verdad. Sin switch.

| Paso | Qué |
|---|---|
| 3.1 | La base de los ensayos: exportarla una vez desde la copia; en cada pasada, vaciar `Vantruck/datos` (1.1b) e importarla (detalle abajo) |
| 3.2 | Correr 4.3 a 4.14 en orden, con las herramientas de `/migracion` |
| 3.3 | Anotar el tiempo real de cada paso: llena la columna "Dura" de este runbook |
| 3.4 | Anotar cada diferencia: lo que la herramienta no hizo, lo que hubo que hacer a mano, lo que la verificación no dio. Cada una se convierte en un cambio de herramienta o en una entrada de este runbook |
| 3.5 | Volver el destino a cero para la pasada siguiente: 1.1b ("Cómo se vuelve el destino a cero", abajo) |

- **Ejecuta:** Nico y las herramientas.
- **Dura:** sin medir. Es justamente lo que mide.
- **Vuelta atrás:** no aplica. Nada de esto toca producción.
- **Verificación:** las mismas de 4.14, más una que sólo hace falta la primera vez:
  - **`Vantruck/datos` ausente no rompe nada** (Fase 0, "Lo que no viaja"). Después de 3.1, el
    documento raíz no existe en el destino y las subcolecciones sí. La app arranca, los
    listeners cargan y la consola muestra las colecciones bajo `Vantruck/datos`. Diez segundos.
    Si fallara, el arreglo es crear el documento vacío a mano antes del corte, no cambiar el
    export.

  **Propuesta de criterio para pasar al corte**, a confirmar por Nico: una pasada completa sin
  intervención manual no prevista y con todas las verificaciones de 4.14 en verde.

- **Recomendación práctica (R14): H0 se corre la primera vez sobre la copia completa, antes del
  primer vaciado.** Es sólo lectura sobre el modelo viejo, y su informe (bloqueos, choferes
  recreados, descartadas) es lo primero que hay que mirar. **Hecho el 2026-12-25 (R15):** 0 bloqueos
  (4.3, sub-paso 0). Después de cada import se corre de nuevo, antes de H1.
- **Punto de control (RD15).** Con las tarifas cargadas (4.7), se exporta la base entera. Desde ahí
  el ensayo no vuelve a empezar desde 4.2: se vacía (1.1b), se importa ese export y se corre desde
  4.8. Siempre vaciar antes de importar.

### 3.1 — La base de los ensayos sale de la copia, no de producción (R13)

- **Qué:** un export de las 25 colecciones que viajaban hasta R28, desde
  `vantruck-logistics`, a una ruta fija del bucket. **Hecho (R14):**
  `gs://vantruck-logistics-firestore-backups/base-ensayos`, **12.389 documentos**, el
  2026-12-23.

  ```
  gcloud firestore export gs://vantruck-logistics-firestore-backups/base-ensayos --collection-ids=<las 25> --project vantruck-logistics
  ```

  Cada ensayo vacía el destino (1.1b) e importa **ese** export y el de ventas (abajo).
- **`base-ensayos` no tiene `informesVenta` ni `resumenVenta` (R29).** Es anterior a RD34. Sin ellas H10 bloquea.
  Se exportaron aparte, desde el destino, que era la copia completa; ninguna herramienta las escribe. **Hecho (R30):**
  `gs://vantruck-logistics-firestore-backups/base-ensayos-ventas`, **95 documentos**, `SUCCESSFUL`, el 2026-12-26.

  ```
  gcloud firestore export gs://vantruck-logistics-firestore-backups/base-ensayos-ventas --collection-ids=informesVenta,resumenVenta --project vantruck-logistics
  ```

  **Cada ensayo importa los dos exports,** uno después del otro: juntos dan **12.484** documentos.
- **A favor:**
  - no se lee producción en cada pasada;
  - los datos son los mismos que midieron A1 a A3 y M2 a M10, así que **las cifras esperadas de
    este runbook valen exactas** en cada ensayo.
- **Costo:** los ensayos corren sobre los datos del 2026-12-21, y el corte sobre los del día del
  corte. **Propuesta, a confirmar por Nico:** el último ensayo antes del corte va con una copia
  fresca (un export de `pf-logistics` con el filtro de RD1), y sus cifras esperadas se vuelven a
  medir con `herramientas/mediciones` sobre el destino recién importado, antes de 4.3.
- **Verificación del export:** **12.389 documentos** (la suma de esas 25 colecciones en el A1 del
  2026-12-21), y es lo que dio. El de ventas, **95** (93 y 2). Cada import de ensayo, los dos: **12.484**.
- **Sobre esta base,** las mediciones que leen colecciones que no viajan (`informesOp*`,
  `infOpLiq*`, `factura*`…) dan otra cosa que sobre la copia completa
  (`herramientas/mediciones/README.md`). M10 lee sólo colecciones que viajan.

### Rarezas conocidas que el ensayo va a encontrar

Ya están medidas. Ninguna aborta la migración, y cada una dice qué se hace cuando aparece.

- **2 referencias de `resumenLiq.operaciones[]` a operaciones que no existen** (M6, M7).
  - **Qué se hace:** la liquidación se migra sin ese renglón y se anota.
  - **Lo que pasa en 4.10:** los subtotales salen de los InformeOp, y esas operaciones no tienen. La que por eso
    no cierra lleva el renglón de diferencia (RD32). Es el caso de LQCL-0114, por 105.000.
- **33 operaciones en dos liquidaciones del mismo lado** (M7, M8). Regla por defecto: se queda
  la posterior y se descarta el renglón de la anterior, y cada descarte se anota acá con su
  `numeroInterno` (A15). La lista para Vantruck es el detalle de M8. La anterior de cada uno de
  los 6 pares entra como `'revertido'` (4.10, "Los 6 revertidos de A15", R10).
- **1 entrada de documentación vacía** en un legajo: `titulo` null, sin imágenes y sin fecha. H2 la
  descarta, con un aviso y el conteo `entradasVacias` (4.5, R17).
- **6 operaciones del lado chofer que apuntan a una versión de tarifa de otra entidad** (M5-1;
  4.8, punto 6).

### Dónde se hace el ensayo: en `vantruck-logistics` (RD14, decidido en R13)

Era una decisión pendiente desde R8, entre el destino y un proyecto descartable. **Cada proyecto
nuevo con Blaze exigió un pago anticipado de 50 dólares (tres de tres)**, y un proyecto aparte no
compra nada que el vaciado no dé. El destino se vacía (1.1b) y se reimporta la base (3.1) tantas
veces como haga falta. **Lo que obliga:** el vaciado de la corrida real pasa a ser compuerta
(1.1b), porque después del último ensayo el destino tiene datos de ensayo adentro.

### Cómo se vuelve el destino a cero

**Con 1.1b (R13):**

```
firebase firestore:delete Vantruck/datos --recursive --project vantruck-logistics
```

Borra los documentos y deja la base: PITR, el backup programado, los índices, las reglas y
`/users` siguen. Las advertencias (el alias `vantruck`, nunca `--force`) están en 1.1b. La primera
corrida mide:
- cuánto tarda (la primera vez son unos 96.692 documentos; desde la segunda, lo que dejó el
  ensayo);
- que después del vaciado `/users` siga con sus 5 documentos y la app deje entrar.

**Respaldo:** borrar la base y recrearla, con todo lo que obliga a rehacer (1.1b).

**Descartadas en R13:** una base nombrada aparte por pasada (sin verificar que la app, las
reglas, los índices y `syncRoleClaim` funcionen contra una base que no es `(default)`) y un
proyecto nuevo por pasada (repite la Fase 1 entera y el pago anticipado de RD14).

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

- **Qué:** export de `pf-logistics` **con `--collection-ids`**, listando las 27 colecciones que
  viajan (lista y motivos en la Fase 0). Después, el import al destino de todo lo que el export
  contenga. El filtro va en el export, no en el import (RD1): `logs` y `users` nunca salen de
  producción.
- **Depende de:** 4.1 y la Fase 1 completa, incluidos 1.0 y **1.1b (`Vantruck/datos` vaciado, con la compuerta en verde)**. **Lo
  necesitan:** todos los pasos siguientes.
- **Ejecuta:** un comando (`gcloud firestore export --collection-ids=…` / `import`), Nico.
- **Dura:** sin medir con el filtro. Con la base entera: export **9 s** e import **~8 min**.
  Sin `logs` (el 58 % de la base) debería bajar bastante. El ensayo lo mide.
- **Vuelta atrás:** vaciar el destino (1.1b) y reimportar. Reimportar encima sin vaciar no es
  una vuelta atrás: el import no borra.
- **Verificación:**
  - el conteo después del import coincide con el del export, como coincidió en la Fase 0;
  - **12.484 documentos en 27 colecciones** sobre la copia del 2026-12-21. Sobre la copia
    fresca, la suma de esas 27 en su A1. **El total de 96.697 ya no vale.**
  - conteo por colección igual al A1 de la copia fresca;
  - **0** documentos en `logs` y `papelera` del destino, y ninguno de `users` traído por el
    import (**corregido en R13:** decía "0 documentos en `users`", que contradecía el renglón
    siguiente);
  - `/users` sigue con los 5 documentos de 1.7 y su `role`.
- **Detalle:** la spec del runbook y RD1.

### 4.3 Entidades y vehículos

- **Qué:**
  - clientes, choferes **con sus vehículos explotados**, proveedores y vendedores, al modelo
    nuevo;
  - `tarifasHabilitadas`, en la misma escritura (R15; antes era una segunda pasada);
  - las asignaciones de vendedores pasadas a `Cliente.comisionesVenta`.
- **Depende de:** 4.2. **Lo necesitan:** 4.5, 4.7, 4.8, 4.10 (el mapeo, RD10), 4.6 (los choferes y vehículos, RD22) y 4.12
  (comprobantes con vehículo).
- **Ejecuta:** `/migracion`, H1 (construida en R15, corrida en R16), con H0 terminada en la misma base.
  - **Escribe todo en una pasada:** cada documento, una vez y en su forma final. Son unos 370 a
    400 documentos, entran en un lote de 500 y por lo tanto la escritura es atómica. El total
    está en el conteo `documentosAEscribir`.
  - **No es reejecutable:** reescribe los documentos que lee. Para volver a correrla hay que
    vaciar la base (1.1b), importar `base-ensayos` (3.1) y correr H0 de nuevo.
  - **Qué mirar en la simulación:** los avisos (teléfonos que no se pudieron leer y quedan en 0,
    campos ausentes o desconocidos, patentes de los recreados que no están entre sus vehículos).
    El informe descargable lista en `nivelesARevisar` cada entidad que no quedó en `'general'`; con
    RD21 es una referencia, no un pendiente.

  Los servicios de `servicios/migracion/`
  (`ChoferMigrationService`, `ClienteMigrationService`, `ProveedorMigrationService`) se
  escribieron para demo. Tienen nombres de backup fijos (`_backup_choferes_20260531`…) y cruzan
  chofer y proveedor por CUIT. El CUIT no es único: 2 valores repetidos entre 4 choferes y 19
  CUIT que son chofer y proveedor a la vez (M2-7). El cruce real es por el id numérico viejo.
  **No sirven tal como están** (C15; H1 en "Herramientas por construir").
- **Mismo id de documento, campos reescritos.** La migración de una entidad reescribe **el mismo
  documento**, con el id de Firestore que trae del export, y reemplaza sus campos por los del
  modelo nuevo. No crea un documento nuevo. De ese id sale el `Ref*.id` del modelo nuevo
  (`RefCliente.id`, `RefChofer.id`, `RefProveedor.id`). **Verificado en código (R4)** para las
  herramientas que existen: `ClienteMigrationService.migrarClientes`,
  `ChoferMigrationService.migrarChoferes`, `ProveedorMigrationService.migrarProveedores` y
  `LegajoMigrationService.migrarLegajos` escriben con `setDoc` sobre `documento.id`, un `set`
  sin merge que reemplaza el documento entero. La de vendedores no existe: es el requisito que
  tiene que cumplir. **Excepción: los vehículos.** No tienen documento propio en el modelo
  viejo (son un array dentro del chofer), así que nacen en una colección nueva, `vehiculos`.
  `ChoferMigrationService` les da un id aleatorio (`doc(vehiculosRef)`). **Requisito de H1
  (R13): el id del vehículo se deriva, no se sortea.** Desde R14 (RD17), del id de documento del
  chofer y de la posición en `vehiculo[]`, no del dominio: `mig_vehiculo_<idDocChofer>_<posición>`
  (`ids-derivados.util.ts`, en `servicios/migracion-vantruck/`). Con un id
  aleatorio, volver a correr el paso duplica los vehículos, y `op.vehiculo.id` (4.8) apunta a un
  id distinto en cada pasada. **Por qué importa:** los ids de clientes, choferes, proveedores,
  legajos y operaciones son los mismos en cada pasada, los del export, así que el mapeo de ids
  legados (sub-paso 0) y las verificaciones por id armados en el ensayo valen
  igual en el corte. Con el id derivado, los de los vehículos también.
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Orden interno obligatorio:**
  0. **Sub-paso: el mapeo de ids legados (RD10), antes de reescribir nada.** Un único
     artefacto: la tabla id legado → id de documento, por tipo de entidad. Se arma en una
     pasada de **sólo lectura** sobre el destino recién importado, porque cada documento viejo
     tiene las dos cosas: su id de Firestore y su campo numérico.

     | Tipo | Campo legado | Lo consumen |
     |---|---|---|
     | cliente | `idCliente` | 4.3 (asignaciones de los 3 vendedores a `Cliente.comisionesVenta`, checklist de Vendedores, punto 2); 4.7 (Especiales de alcance `entidadCliente`, y la dueña de las Especiales de cliente y las Personalizadas); las eventuales (`tarifasEventuales.idCliente`); 4.8 (`op.cliente.idCliente`); 4.10 (`resumenLiq.entidad.id` de tipo cliente) |
     | chofer | `idChofer` | 4.5 (`legajos.idChofer`); 4.7 (Especiales de chofer); las eventuales (`idChofer`); 4.8 (`op.chofer.idChofer`); 4.10 (`entidad.id` de tipo chofer) |
     | proveedor | `idProveedor` | 4.3 (`contratacion` de los choferes de proveedor, y el dueño de sus vehículos); 4.7 (Especiales de proveedor); las eventuales (`idProveedor`); 4.8 (`chofer.idProveedor` de la operación → `RefProveedor`); 4.10 (`entidad.id` de tipo proveedor) |
     | operación | `idOperacion` | 4.10 (`resumenLiq.operaciones[]`); las eventuales (`tarifasEventuales.idOperacion`) |

     **Corregido en R13:** la tabla no tenía los consumidores de 4.8, 4.10 ni las eventuales.
     **Las eventuales las escribe H5, en la pasada de 4.8**, aunque figuren al final de 4.7.
     **Referencias a entidades que ya no existen (M10-A, R14):** 6 `idChofer`, en 131
     operaciones (130 migradas), 58 `resumenLiq` y 15 `tarifasEventuales`; clientes y
     proveedores, 0. Los 6 choferes se recrean como inactivos (RD16) y entran en el mapeo como
     recreados, con id `mig_chofer_<idChofer>`.

     - **Tiene que ser lo primero**, por dos razones: las entidades pierden su `idXxx` en el
       punto 5, y 4.8 reemplaza las operaciones viejas y no las puede releer después. Las
       operaciones se leen acá aunque se migren en 4.8.
     - **Ningún paso arma su propio mapeo.** Todos leen éste. Las herramientas de demo lo arman
       cada una por su cuenta (`ChoferMigrationService` arma un `mapaIds` propio;
       `ProveedorMigrationService` cruza por CUIT): eso es lo que no se repite.
     - Las 37 operaciones que 4.8 descarta entran en el mapeo, marcadas. Ninguna aparece en una
       liquidación (M3-5), así que si 4.10 resuelve una, es un error.
     - **El mapeo vive en la base (RD10, R14):** H0 lo escribe en `_backup_mapeoIds` y viaja
       dentro del punto de control. No es un archivo y no se commitea.
     - **Los vendedores (R29).** H0 deja también su correspondencia, `idVendedor` → id de documento, en
       `_backup_mapeoIds/vendedores`. H1 los guarda sin `idVendedor`, y `informesVenta` y `resumenVenta` los nombran
       por él. H0 bloquea si alguno no lo tiene o está repetido. **La corrida del 2026-12-25 es anterior y no lo
       escribió:** cómo completarlo está en 4.11.
     - **Verificación:** por tipo, tantas entradas como documentos (65 clientes, 118 choferes
       más los 6 recreados, 29 proveedores y 9.259 operaciones, 37 de ellas marcadas como
       descartadas); ningún documento sin campo legado; **ningún id legado repetido** dentro de
       un tipo. Si hay repetidos, H0 los da como bloqueo y no escribe, porque un id ambiguo
       resuelve a cualquiera de los dos.
     - **Resultado (R15):** H0 corrió el 2026-12-25 sobre la copia completa y quedó `'terminada'`,
       con 6 escrituras y **0 bloqueos**. 65 clientes, 118 + 6 choferes, 29 proveedores y 9.259
       operaciones, con 37 descartadas (15 no interpretables, 21 anteriores al inicio y 1
       posterior a la referencia). 6 legajos enganchados y 2 que no se migran. 12 eventuales y 2
       referencias de liquidación sin operación. 41.535 referencias revisadas.
  1. **Antes de que la migración de clientes descarte el `idCliente` viejo**, ya está el mapeo
     del sub-paso 0. Las asignaciones de los 3 vendedores lo usan.

  **Los puntos 2 a 5 los resuelve H1 adentro, en una sola escritura (R15).** Quedan como
  descripción de lo que hace, no como pasos a ejecutar.

  2. Entidades (`migrar<Entidad>`), dejando `tarifaTipo` en el documento a propósito.
  3. `migrarTarifasHabilitadas()`: lee `tarifaTipo`, arma `tarifasHabilitadas` y lo quita.
  4. Vehículos, desde los elementos de `vehiculo[]` de cada chofer, **con el dueño del modelo
     nuevo (R13):** el de un chofer directo (`idProveedor` 0) es del chofer; **el de un chofer de
     proveedor es del proveedor** (`asignadoA.tipo === 'proveedor'`), por el invariante de
     `docs/disenos/no-disponibilidad.md`: un vehículo nunca se asigna a un chofer de proveedor.
     **Sin deduplicar (RD17):** un documento por elemento. Las únicas 2 repeticiones dentro del
     mismo dueño difieren en marca, modelo y `tipoCombustible`, y parecen vehículos distintos
     con una patente de relleno. **Sin unicidad global de `dominio`.** Los 6 choferes recreados
     (RD16) traen sus vehículos del snapshot de su operación más reciente.
     La categoría se normaliza (RD9, que la aplica también en 4.8 y 4.8b) tomando el `nombre` de
     la tarifa por `catOrden`, con `catOrden` intacto: 32 variantes de nombre en 7 categorías,
     y `catOrden` coincide siempre (M2-3). `ChoferMigrationService` hoy copia `v.categoria`
     cruda; H1 no.
  5. Borrar `idTarifa` y `tarifaAsignada`, y quitar el `idXxx` guardado dentro del documento.
  6. "Fecha de nacimiento de choferes" (`/migracion`): **sólo simular, como control (R15).** H1 ya
     normaliza la fecha, así que la simulación no tiene que encontrar nada para convertir. Los
     valores de relleno (el mínimo es `1111-01-01`) sí van a figurar en "revisar": H1 los copia
     como están.
- **Verificación:**
  - **65** clientes, **118 + 6** choferes (los 6 recreados, con `activo: false` y
    `visible: false`, RD16), **29** proveedores y **3** vendedores (A1);
  - **148** documentos de vehículo, uno por elemento de `vehiculo[]` (RD17), más los de los 6
    recreados, que cuenta H1. Por dueño, 146 sin repetir (M10-C);
  - ningún vehículo de un chofer de proveedor queda con el chofer como dueño;
  - cada chofer conserva su tipo de `contratacion` (y su proveedor, si es de proveedor):
    "Chequeo del día del corte", punto 1;
  - ninguna entidad con `idTarifa` o `tarifaAsignada`;
  - cada entidad con al menos una entrada en `tarifasHabilitadas` (los choferes de proveedor
    quedan en `null`), y ninguna con más de una (RD21);
  - los 3 vendedores con sus asignaciones en `Cliente.comisionesVenta`;
  - ningún vehículo con `categoria.nombre` fuera de los 7 nombres normalizados (RD9);
  - cada entidad migrada conserva su id de documento: los ids de las 65 + 118 + 29 entidades
    después de la migración son los mismos que antes.
- **Resultado (R16):** H1 corrió el 2026-12-25 sobre la copia y quedó `'terminada'`, con 375
  escrituras en 1 lote, **0 bloqueos** y 3 avisos (claves vacías con un espacio adelante, sin
  pérdida).
  - 65 clientes, 118 + 6 choferes, 29 proveedores, 3 vendedores y 5 asignaciones.
  - 148 vehículos (82 de chofer y 66 de proveedor), más 6 de los recreados. Las 6 patentes de los
    recreados resuelven sus 130 operaciones.
  - Nico revisó fichas de las tres entidades.

  | Nivel | Clientes | Choferes (con recreados) | Proveedores |
  |---|---:|---:|---:|
  | general | 22 | 74 | 22 |
  | especial | 3 | 5 | 3 |
  | personalizada | 5 | — | — |
  | eventual | 35 | 7 | 4 |
  | hereda del proveedor | — | 38 | — |
- **Detalle:** `migracion-vantruck`:
  - "Checklist — migración de Tarifas", pasos 2, 3 y 7;
  - "Deuda abierta — … Choferes/Vehículos/Legajos";
  - "Chequeo del día del corte";
  - "Checklist — … Ficha de entidad".

  `modulo-vendedores`, checklist, punto 2.

### 4.4 Catálogos

- **Qué:**
  - categorías de comprobante (la semilla propuesta está en §9 de
    `comprobantes-y-pagos-a-proveedores-externos.md`);
  - `configuracion/empresa` (Ajustes → Datos de la empresa: lo usan el Recibo y la Orden de
    pago).
- **Depende de:** 1.10. Es independiente de 4.3: puede ir en paralelo. **Lo necesita:** 4.12
  (las categorías de comprobante).
- **Ejecuta:** Nico, en la app nueva.
- **Las categorías de documentación no se cargan acá (R16):** las crea H2 en 4.5, con id derivado
  (`mig_categoria_<nombre normalizado>`). Creadas el 2026-12-25, las 13.
- **Dura:** sin medir.
- **Vuelta atrás:** sí, desde la UI.
- **Verificación:** `configuracion/empresa` existe, y un Recibo de prueba la muestra (en el
  ensayo).
- **En los ensayos** viaja en el punto de control (RD15). **En el corte se carga de nuevo:** ya no hay
  un export de carga manual (RD23).
- **Detalle:** `modulo-finanzas`, checklist, punto 2; `migracion-vantruck`, checklist de
  comprobantes externos, punto 4.1.

### 4.5 Legajos

- **Qué:** legajos al modelo nuevo, resolviendo `idChofer` viejo → chofer migrado. Después,
  forzar una corrida de `verificarVencimientosDocumentacion`.
- **Depende de:** 4.3 (el mapeo de ids legados de su sub-paso 0, para `legajos.idChofer`,
  RD10, y los choferes ya migrados) y 1.4 (bucket, CORS y reglas). **Lo necesita:** 4.14.
- **Ejecuta:** `/migracion`, con H9 y después H2 (construidas en R16, corridas en R17), y una corrida
  manual de la función. `LegajoMigrationService` no se usa (C15 y M-C2).
- **Primero H9, los archivos (RD20).** Copia las imágenes de los legajos que se migran (523,
  todas en `res.cloudinary.com`) a
  `legajos/{idDocChofer}/{último segmento de la URL}`, y anota cada una en
  `_backup_archivosLegajos`, de donde H2 toma las URL.
  - **Reejecutable.** Lo que ya está en Storage se saltea. El vaciado no toca Storage, así que se
    copia una vez, y en el corte sólo lo nuevo. La tabla sí se borra con el vaciado: H9 la rehace.
  - **Simular no copia:** consulta Storage y le pide al origen sólo las cabeceras. La simulación y la
    ejecución tienen que dar los mismos conteos; si el origen dejó de responder un momento en una de
    las dos, hay que volver a simular.
  - Una falla de red, un 5xx, un 408 o un 429 se intenta 3 veces. Si algún archivo sigue fallando, la
    corrida queda `'iniciada'` y lista cuáles: se vuelve a simular y ejecutar, y sigue con esos.
  - El resto de los 4xx (borrado o entrega bloqueada) queda `noCopiable`: H2 conserva su URL de
    Cloudinary.
- **Después H2, los legajos.** Reescribe cada uno en su mismo documento.
  - Crea las categorías de documentación que falten de las 13 conocidas. Un título que no cruza,
    ignorando mayúsculas, tildes y espacios, es un bloqueo.
  - **Una entrada sin título, sin imágenes y sin fecha se descarta** (R17), con aviso y el conteo
    `entradasVacias`. Sin título pero con imágenes o con fecha, sigue siendo un bloqueo.
  - Los de los choferes recreados quedan con `visible: false`.
  - **Los 2 que no resuelven a ningún chofer se eliminan del destino:** quedarían en el formato
    viejo dentro de la colección que lee la app nueva. Su original queda en `base-ensayos` y en
    `pf-logistics`.
  - Dos documentaciones de la misma categoría en un legajo son un bloqueo: la app admite una, y la
    segunda quedaría escondida.
  - **No reejecutable:** hay que vaciar (1.1b), importar `base-ensayos` (3.1) y correr H0, H1, H9 y
    H2.
- **Los legajos de choferes inactivos no generan vencimientos (RD25, R18).** Los 6 recreados quedan
  afuera de Próximos Vencimientos y de la alerta del menú lateral. La función está
  desplegada en el destino desde el 2026-12-27 (R34). **Falta el deploy en demo:** hasta entonces, ahí los sigue
  avisando.
- **En el corte, después de H2, forzar `verificarVencimientosDocumentacion` a mano** desde Cloud
  Scheduler. Si no, Próximos Vencimientos queda vacía hasta las 3:00.
- **Hasta que corra H2, la función falla todas las noches (3:00) en el destino.** Los legajos viejos
  no tienen `idCategoria` y Firestore rechaza `undefined`. Falla antes de escribir, así que no toca
  los datos (leído en el código, sin probar).
- **Vista previa de las URL de Storage: corregido en R15.** `ConsultaLegajosComponent` y
  `CarruselComponent` decidían imagen o PDF por el final de la URL, y una de Storage termina en
  `?alt=media&token=...`: una imagen se mostraba en un `<iframe>`, y el carrusel no armaba su
  vista previa sanitizada. Ya pasaba con lo que sube `StorageArchivosService.subir` desde
  `cargar-documentos`. Ahora los dos usan `tipoArchivoDeUrl`
  (`shared/utils/tipo-archivo.util.ts`), que saca la extensión del path decodificado y sin query.
- **Dura:** sin medir.
- **Vuelta atrás:** resetear el destino.
- **Resultado (R17), 2026-12-25 sobre la copia:**
  - **H9, `'terminada'`:** 124 legajos y 2 afuera; 523 archivos (482 imágenes y 41 PDF), 105,9 MB y 0
    errores del origen. Son las 536 de M10-G menos 13 de los legajos que no se migran.
  - **H2, `'terminada'`,** con 139 escrituras en 1 lote. La primera simulación se había bloqueado por
    la entrada vacía, y Nico la borró a mano en la copia. En la próxima pasada desde `base-ensayos`
    vuelve a aparecer, y H2 la descarta sola.
  - Nico verificó fechas, una imagen y un PDF desde Legajos.
  - **`verificarVencimientosDocumentacion`, forzada por Nico desde Cloud Scheduler el 2026-12-25:** la
    pantalla Próximos Vencimientos se llenó. Fue con la versión anterior a RD25.
  - **La misma, con RD25, forzada el 2026-12-27 (R34):** 124 legajos revisados, **40** vencimientos vigentes (antes
    71) y 63 legajos de choferes inactivos sin avisos. La pantalla muestra 40. Los vencimientos vigentes dependen del
    día en que corre: en el corte el número va a ser otro.
- **Verificación** (lo que dio la corrida, y lo que tiene que dar cada ensayo):
  - **124** legajos: 118 cruzan uno a uno con los 118 choferes, y 6 de los 8 huérfanos se enganchan a
    los choferes recreados (RD16);
  - los otros **2** huérfanos ya no están en `legajos`: uno tenía 6 entradas y el otro ninguna;
  - **262** entradas de documentación en **58** legajos, **156** con vencimiento y **106** sin. De las
    269 en 59 de M2-4 faltan las 6 del eliminado y la vacía;
  - `entradasVacias`: **1** desde `base-ensayos`;
  - **523** imágenes en Storage y **0** en Cloudinary; **13** categorías creadas;
  - la colección `vencimientos` reconstruida después de la corrida.

  Al usuario hay que avisarle que "por vencer" pasa de 30 a 45 días.
- **Detalle:** `migracion-vantruck`, "Deuda abierta — … Choferes/Vehículos/Legajos" y
  "Checklist — … Lazy loading + fechas", puntos 1, 4 y 5; `modulo-legajos`.

### 4.6 No disponibilidades vigentes, a mano

- **Qué:** cargar en `noDisponibilidades`, con el formulario, las de `noOperativo` que están activas y
  siguen vigentes el día de la carga: sin `hasta`, o con un `hasta` que no pasó (RD22).
- **Depende de:** 4.3 (choferes y vehículos). **Lo necesita:** el tablero, desde el switch.
- **Ejecuta:** Nico, en la app nueva. No hay herramienta.
- **Las que hay hoy: 2 de las 23 activas.** En el corte hay que volver a mirar la lista: puede haber
  nuevas, o haber terminado alguna de éstas.
  - Una es por la rotura de un vehículo: se carga sobre **el vehículo**, no sobre el chofer.
  - La otra no tiene motivo, y en la app nueva es obligatorio.
- **Pendiente, preguntarle a Vantruck:** el motivo de la segunda, y si las dos siguen vigentes.
- **En el corte se cargan de nuevo:** cuáles son depende del día.
- **`noOperativo` queda en el destino, sin lectores, hasta 5.5.**
- **Dura:** sin medir (son 2).
- **Vuelta atrás:** sí, desde la UI.
- **Verificación:** las vigentes de `noOperativo` ese día, una por una, contra la pantalla de no
  disponibilidad. De referencia (M2-5): 74 documentos, 23 con `activa: true` y 51 sin.
- **Detalle:** `docs/disenos/no-disponibilidad.md`; CLAUDE.md, "Deuda abierta",
  `noOperativo` no se migra.

### 4.7 Tarifas

- **Qué:** H4 carga en `tarifas` y `tarifasEspeciales` las versiones de las 14 colecciones viejas, con
  sus fechas, y deja la correspondencia en `_backup_mapeoTarifas` (RD23). Antes de R18 era una carga a
  mano (RD15).
  1. **La General:** un solo linaje que funde los tres lados (C7), con una versión por cada fecha en
     que cambió alguno. El nombre de cada categoría sale de la General de chofer vigente (RD9).
  2. **Las Especiales:** un linaje por entidad y alcance. `idCliente === 0` → `{tipo:'entidad'}`;
     distinto de 0 → `{tipo:'entidadCliente', idCliente}`. Sin las categorías de relleno (RD26).
  3. **Las Personalizadas:** un linaje por cliente (M11, abajo).
  4. **Las eventuales no van acá:** `registrosOpEventuales` lo escribe H5 en la pasada de 4.8, desde
     las operaciones (RD19).
- **Depende de:** 4.3 (el mapeo de ids legados y los nombres de las entidades). **Lo necesita:** 4.8.
- **Ejecuta:** `/migracion`, con H4 (construida en R18, corrida sobre la copia el 2026-12-25).
- **Reejecutable** mientras no se haya corrido H5: sólo lee las colecciones viejas, y los ids son
  derivados (`mig_tarifa_General_<fecha>` y `mig_tarifa_<familia>_<idTarifa>`). Lo que sobra de una
  corrida anterior se elimina.
- **Bloquea si** hay tarifas cargadas desde la app o alguna operación ya migrada. **Mientras no se haya
  hecho 4.7, no cargar ni editar tarifas en el destino.**
- **Dura:** sin medir.
- **Volumen** (M2-2 y la simulación de R20, sobre la copia del 2026-12-21):

  | Familia | Versiones viejas | Entidades | Se cargan |
  |---|---:|---:|---|
  | General | 25: 9 de chofer, 10 de cliente y 6 de proveedor | 1 | 16, una por fecha distinta |
  | Especial de cliente | 21 | 5 | 21 |
  | Especial de chofer | 13 | 6 | 13 |
  | Especial de proveedor | 5 | 3 | 3 |
  | Personalizada de cliente | 26 | 7 | 25 |

- **Simulación de H4 (2026-12-25, R20):** 90 versiones viejas dan 16 de la General, 37 Especiales y 25
  Personalizadas.
  - **5 descartadas** por el mismo día (abajo, C8), y **1 linaje dado de baja**.
  - **7 Especiales vigentes** tienen alguna categoría en 0. Es de antes de RD26: ahora esa lista trae sólo
    las que no son relleno.
  - **4 clientes** tienen una tarifa vigente de un nivel que no tienen habilitado. Ninguna entidad tiene
    un nivel habilitado sin tarifa.
  - **Dos Especiales de chofer vigentes tienen la `KmDistancia` en 0/0,** y bloqueaban. Es legítimo: no
    pagan adicional por km. Ahora se cargan tal cual, con aviso. Las mismas cifras en una Personalizada
    siguen bloqueando, porque la app vieja ahí no las trataba como "sin adicional".
- **Corrida de H4 (2026-12-25, R21), sobre la copia:** 169 escrituras y 0 bloqueos. Nico comparó las
  tarifas contra la app vieja y encontró las categorías de relleno (RD26). **Se reejecuta H4 sobre la
  misma base, sin vaciar:** los ids son los mismos y cada documento se reemplaza entero.
- **Punto de control hecho (RD15, 2026-12-25), con RD26 aplicada:**
  `gs://vantruck-logistics-firestore-backups/punto-control-tarifas`, **97.643 documentos**, `SUCCESSFUL`
  en 40 s. Es de la base entera.
  - **La salida del export dice `PROCESSING` aunque haya terminado.** El estado final se consulta con el
    nombre de la operación que devuelve el comando:

    ```
    gcloud firestore operations describe <nombre de la operación> --project vantruck-logistics
    ```
- **🟥 Pendiente con Vantruck, antes del corte: un precio sin completar.** La Personalizada vigente
  `tarifasPersCliente/OfZEGb1sDTAxBLDbWBtS` tiene en `null` el `aCobrar` de la sección 2, categoría 1.
  Lo tiene que completar el usuario en la app actual. **Si no, H4 bloquea.** En la copia del ensayo se
  puso en 0 a mano: ese 0 no es el precio, y vuelve a ser `null` con cada export nuevo hasta que se
  corrija en el origen.
- **Los linajes históricos son clasificación, no cálculo (RD3).** Los valores de las operaciones
  históricas viajan congelados. **La fidelidad exigible es la de la tarifa vigente.** Aun así, H4
  carga y verifica los valores de todas las versiones.
- **Dos ajustes distintos, que no hay que mezclar:**
  - **La fusión de la General (C7):** los tres linajes viejos se vuelven uno. Donde los aumentos
    fueron simultáneos, la fusión absorbe la colisión. Cada
    fecha distinta es una versión, así que la guarda de un día se cumple sola.
  - **Las colisiones dentro de una misma familia y entidad (C8).** Con `vigenciaDesde` derivado
    de `idTarifa` quedan **5 reales** (R20; M5-2 había dado 4); las otras 4 que se veían leyendo `fecha` eran un artefacto
    (punto siguiente). **Regla: se carga la última por `idTarifa` y se descarta la anterior; no
    se le corre la fecha.** Dos versiones del mismo linaje creadas con minutos u horas de
    diferencia no son dos cambios de precio, son una carga con error y su corrección. Conservar
    la primera mantendría viva una versión que nunca debió existir y abriría una ventana de un
    día con un precio equivocado. Las cuatro de M5-2:

    | Linaje | Anterior (se descarta) | Posterior (se carga) | Distancia | Operaciones que referencian la anterior |
    |---|---|---|---:|---:|
    | General de cliente | 2025-04-21 17:41 | 2025-04-21 20:58 | 3 h 18 min | 0 |
    | Especial de proveedor | 2026-10-08 10:54 | 2026-10-08 11:02 | 8 min | 0 |
    | Especial de proveedor (las dos vigentes duplicadas, 2.2) | 2026-10-08 10:56 | 2026-10-08 11:00 | 4 min | 0 |
    | Personalizada de cliente | 2025-02-14 18:26 | 2025-02-14 18:39 | 13 min | 0 |

    **La quinta está en la General de chofer** y la encontró la simulación de H4 (R20). M5-2 no la vio
    porque buscaba colisiones sólo entre las de igual `fecha`. No se midió si alguna operación la
    referencia; si la hubiera, RD24 la lleva a la que la reemplazó.

    Horas de Argentina, del instante de `idTarifa`. **Ninguna operación referencia una de esas
    cuatro**, así que descartarlas es seguro. Las posteriores las referencian 956, 44, 13 y
    236 operaciones. La de la General de cliente cae dentro de la fusión (C7) y la absorbe
    igual: se descarta antes de fundir. Si en la copia del ensayo apareciera una operación que
    referencia una versión a descartar, se decide aparte.
- **Lo que decide H4, y conviene saber al leer su informe:**
  - **Km adicional de la Personalizada.** La app vieja lo cobraba sólo con `adKmboolean` en `true`, y
    nunca multiplicaba el precio por los km. Por eso van todas en modo "por categoría", y sólo las que
    tenían `adKmboolean` llevan distancia y adicionales.
  - **Acompañante de la Personalizada.** El modelo viejo no lo guardaba en la tarifa: usaba el de la
    General de cada lado. H4 pone el del último día en que rigió la versión, y avisa si cambió en el
    medio. **Desde el corte queda fijo en cada Personalizada:** un aumento de la General ya no lo mueve.
    Con un chofer de proveedor, la app vieja usaba el acompañante de la General de proveedor; la
    Personalizada guarda uno solo, el de chofer. H4 avisa si difieren.
  - **Categoría en 0 en una Especial (RD26).** Si es relleno, no se carga. El informe trae:
    - `especialesVigentes`: de cada una, las categorías que quedan y las quitadas;
    - `especialesVigentesEnCero`: las que se cargan en 0, que ya son sólo las decididas por el usuario;
    - `entidadesConEspecialParcial`: a quién la app nueva no le va a dejar cargar algunas operaciones, y
      por qué. Es la lista para el usuario (Fase 5);
    - `impactoRelleno`: por lado, las operaciones que usaban una categoría quitada, cuántas están abiertas
      o sin liquidar, y cuántas tienen una tarifa base distinta de 0. La app vieja las valorizó en 0, así
      que este último número debería dar 0; si no, hay que mirarlas antes de H5. **Dio 0 operaciones de
      los dos lados** (RD26).
  - **El límite exacto de un tramo de km no da igual.** Con 50 km de base y tramos de 10, la app vieja
    cobraba un tramo de más a los 50, 60, 70 km justos. La nueva cierra el tramo ahí, y ya estaba
    corregido a propósito antes de la migración. En los demás km da lo mismo.
  - **Linaje sin vigente:** queda inactivo desde el día siguiente a la última operación que guardó
    alguna de sus versiones.
- **El orden de las categorías se conserva (resuelto en R19).** H4 conserva el viejo (de 1 a 7), porque
  `vehiculos.categoria.catOrden` apunta a él y el tablero de asignaciones agrupa los vehículos por ese
  número. "Editar" una tarifa (`TarifaFormComponent`) renumeraba desde 0 y habría corrido los vehículos
  una categoría. Ahora cada sección y categoría conserva su orden, y una agregada toma el máximo del
  linaje más uno (skill `modulo-tarifas`). "Aumentar" y la Especial ya lo conservaban. **El destino
  tiene que tener deployada esta versión antes de que alguien edite una tarifa.** Una General nueva, sin
  versión anterior, sigue numerando desde 0: en Vantruck no hay que dar de baja la General para
  cargarla de nuevo, sino editarla.
- **Vuelta atrás:** volver a correr H4, mientras no se haya corrido H5. Después, el punto de control de
  4.8 (RD15). Un error en los datos viejos se corrige en la base vieja y se vuelve a correr.
- **Derivación de `vigenciaDesde` (R6):** `vigenciaDesde` = **la fecha del instante de
  `idTarifa`, convertida a hora de Argentina.** `idTarifa` es una marca de tiempo en las 90
  versiones (M4-1: 77 en milisegundos; 13 de la Personalizada en milisegundos con 1 o 2 dígitos
  pegados al final, cuyo instante son los 13 primeros). En el modelo viejo crear una tarifa
  desplazaba a la vigente, así que el instante de creación **es** el momento en que esa versión
  empezó a regir. `fecha` no se usa. Esto resuelve tres cosas de un saque:
  - **El lío de la Personalizada desaparece.** En 10 versiones de su historial la `fecha` es la
    del reemplazo y en 8 la de la creación (M4-1). Deja de importar, porque no se usa `fecha`.
  - **El bug del UTC desaparece.** `fecha` se guardó con `new Date().toISOString()`, que da el
    día UTC, así que una carga después de las 21:00 de Argentina quedó con la fecha del día
    siguiente. Convertir el instante a fecha argentina lo corrige.
  - **Cuatro de las ocho colisiones se caen:** las de la Personalizada en las que la versión del
    historial tenía la `fecha` de su reemplazo. Eran un artefacto de leer `fecha`; por
    instante, las separan entre 3 y 22 semanas.

  Y **cae la pregunta abierta A1** sobre el inicio de la versión más vieja de cada linaje: es el
  instante de su `idTarifa`, como el de cualquier otra.
- **Resultado de M11 (corrida 2026-12-25): el puntero quedó viejo, el precio fue el vigente.** La duda
  era si un cliente podía tener varias Personalizadas a la vez, porque 766 operaciones guardan una que
  en su fecha ya estaba reemplazada (M5-1).
  - De las 766, **20** no son comparables. De las otras **746**, **ninguna** coincide sólo con la
    versión registrada. Con la que regía en la fecha coinciden **569** por lo cobrado y **685** por lo
    pagado; con ninguna de las dos, **177** y **60**.
  - **Ningún cliente tiene dos versiones en uso a la vez.** Va un linaje por cliente.
  - De las **126** operaciones que guardan una General de cliente ya reemplazada, **125** son de un solo
    cliente y de tipo personalizada: el puntero quedó en la General.
  - **Límite de la medición:** el control sobre las operaciones cuya registrada sí regía coincide en el
    70,7 % por lo cobrado y el 85,2 % por lo pagado, y se esperaba el 90 %. Eso deja sin explicar las
    "con ninguna", probablemente por tarifas editadas en el lugar. No cambia el cero de "sólo con la
    registrada".
- **Verificación:** la hace H4 al terminar, releyendo la base y partiendo de cada documento viejo:
  - cada precio, adicional de km, distancia y acompañante, en la versión nueva que dice el mapeo. Una
    categoría de una Especial puede faltar sólo si en el documento viejo cumple la regla de RD26;
  - ninguna Especial mezcla categorías en 0 sin adicional con otras con valor;
  - los linajes, con las funciones de vigencia de la app: una sola cabeza, sin bifurcaciones, y cada
    versión rige desde su inicio;
  - **la vigente hoy es el documento vigente viejo;**
  - una sola General activa y ningún documento de más.

  A mano: leer los avisos. Dicen, por entidad, si tiene una Especial o una Personalizada vigente que no
  se le va a aplicar por su nivel habilitado, o el nivel habilitado y ninguna tarifa vigente. Después,
  mirar en Tarifas la General y un par de cada una.
- **Detalle:** `h4-tarifas.util.ts`, `h4-verificacion.util.ts` y `mapeo-tarifas.util.ts`;
  `migracion-vantruck`, "Checklist — migración de Tarifas a Vantruck"; `modulo-tarifas`.

### 4.8 Operaciones

- **Qué:** cada operación vieja al modelo nuevo, con los snapshots históricos **como están**
  (salvo los apartamientos declarados en "Infidelidades de snapshot": la categoría normalizada,
  RD9, y la razón social del proveedor) y los valores **trasladados, no recalculados**. La tarifa base
  pasa a la convención del modelo nuevo (RD28), y las partes que no explican su total se corrigen (RD29).
- **Depende de:** 4.3 (entidades, vehículos y el mapeo de ids legados de su sub-paso 0, para
  `chofer.idProveedor`, RD10) y 4.7 (tarifas: cada operación recibe `tarifaAplicada*`, RD4).
  **Lo necesitan:** 4.8b, 4.9, 4.10 y 4.11.
- **Punto de control (RD15):** después de 4.7 y justo antes de 4.8, el export de la base entera. Los
  ensayos siguientes vacían (1.1b), lo importan y corren desde acá.
- **Ejecuta:** `/migracion`, con H5 (construida en R22, ajustada en R23 a R25). La colección vieja y la nueva se
  llaman igual (`operaciones`): H5 lee las viejas y las reemplaza, y no las puede releer después. Por
  eso no es reejecutable sobre su propia salida.
- **Resultado sobre la copia (2026-12-26): terminada.** 10.246 escrituras en 103 lotes. Las pruebas manuales en
  la app dieron bien.
- **Punto de control después de 4.8 (RD15):**
  `gs://vantruck-logistics-firestore-backups/punto-control-operaciones`, **98.594 documentos**. Desde ahí se
  vuelve a correr H6.
- **Bloquea antes de armar nada si:**
  - falta el mapeo de ids o el de tarifas, o las operaciones no son exactamente las del mapeo;
  - alguna operación ya está en la forma nueva;
  - falta `vehiculos` o una General activa;
  - hay tableros, registros de eventuales o un `numeradores/OPER` que no salieron de H5. Son de una
    prueba en la app: se borran a mano. **Mientras no se haya hecho 4.8, no cargar operaciones en el
    destino.**
- **Después de H5, H0, H1 y H4 quedan bloqueadas,** porque leen las operaciones viejas y pisarían los
  mapeos que H6 necesita. H9 y H2 no leen operaciones: H5 no las afecta.
- **Cómo se repite en un ensayo sin vaciar (probado el 2026-12-26).** El import tardó poco más de un minuto
  (9.259 documentos). Sólo mientras no se haya corrido H6:
  1. importar sólo `operaciones` desde `base-ensayos`. Se puede importar una sola porque ese export se
     hizo con `--collection-ids`; `punto-control-tarifas` no sirve para esto, porque es de la base entera:

     ```
     gcloud firestore import gs://vantruck-logistics-firestore-backups/base-ensayos --collection-ids=operaciones --project vantruck-logistics
     ```
  2. borrar a mano los documentos `H5_*` de `_backup_bitacora`.

  Los tableros, los registros y el numerador de la corrida anterior quedan, y H5 los reemplaza o los
  elimina. El numerador tiene que dar el mismo número; si no, bloquea y hay que borrar `OPER`.
- **Mismo id de documento, campos reescritos.** Cada operación se reescribe sobre **su mismo
  documento**, con el id de Firestore del export. En el modelo nuevo `idOperacion` **es** ese id
  (`interfaces/operacion.ts`: "document ID de Firestore. NO se persiste"), y el número visible
  es otro campo, `numeroOperacion`, que es el que se renumera en el punto 2. Así que renumerar
  no cambia ningún id. Las 37 descartadas se borran, no se reescriben. H5 lo cumple y lo
  verifica al terminar. **Por qué importa:** el mapeo de 4.3
  lleva `idOperacion` legado → id de documento, y 4.10 lo usa para resolver
  `resumenLiq.operaciones[]`. Si la operación naciera con un id nuevo, ese mapeo apuntaría a un
  documento que ya no existe.
- **Ids derivados, no aleatorios (requisito, R13).** Todo documento nuevo que cree la
  herramienta lleva un id derivado del id viejo o del de la operación: el item del tablero
  (`idItem`, 4.8b) y el registro de `registrosOpEventuales`; el vehículo que resuelve tiene el
  suyo derivado desde 4.3. Así, volver a correr el paso reescribe los mismos documentos en vez de
  duplicarlos.
- **`idOperacion` no es una marca de tiempo simple (M6, R7).** **5.506 de las 9.259 operaciones
  tienen un id de 16 dígitos**, porque la carga múltiple y la del tablero diario de `main` lo
  arman concatenando `Date.now()` con un contador de 3 dígitos. Los primeros 13 dígitos son la
  marca de tiempo.
  - **Como clave no hay problema.** La migración usa `idOperacion` para cruzar (el mapeo de 4.3,
    `resumenLiq.operaciones[]` en 4.10), no para fechar, y para eso los 16 dígitos sirven igual.
    El desempate de la numeración (punto 2) tampoco cambia, porque tiene que ser determinista,
    no cronológico.
  - **Como instante hay que truncar a 13.** Cualquier herramienta futura que quiera saber cuándo
    se cargó una operación necesita esa truncación. Sin ella, la conversión da una fecha absurda,
    y el código probablemente caiga a `fecha`, que es la del viaje y no la de la carga. M6 lo
    hace así.
- **Lotes de 100, y la primera ejecución falló (R25).** El 2026-12-26 (`2026-12-26T15:43Z`), sobre la copia,
  cortó con "Transaction too big. Decrease transaction size." La bitácora quedó en `'iniciada'`, con 5.500
  operaciones ya reescritas.
  - **La causa:** Firestore limita el tamaño de un commit, y además del dato cuentan las entradas de índice.
    Reemplazar una operación borra las del documento viejo, que trae los snapshots completos de cliente y
    chofer, y agrega las del nuevo. 500 por lote no entran, y desde el cliente ese tamaño no se puede calcular
    con exactitud.
  - **Cómo quedó:** H5 escribe de a 100. Si aun así Firestore rechaza un lote por tamaño, el ejecutor lo parte
    por la mitad y sigue con el tamaño que entró. Cualquier otro error corta.
  - **Si corta,** el mensaje dice cuántas escrituras quedaron hechas y en qué colección iba, y la bitácora lo
    guarda en `escriturasHechas`. Con más de 0 la base quedó a medias: se repite como está escrito abajo, en
    "Cómo se repite en un ensayo sin vaciar", o se restaura el punto de control.
- **Dura:** unos 5 minutos (2026-12-26, 10.246 escrituras en lotes de 100).
- **Vuelta atrás:** vaciar el destino (1.1b) e importar `punto-control-tarifas` (RD15).
- **Lo que hace la herramienta:**
  1. **Descartar las 37** con fecha inválida: 15 no interpretables, 21 de 2012 y 1 de 2027.
     Todas están abiertas y ninguna aparece en una liquidación ni en una `factura*` (M3-5).
     **El conjunto lo fija H0 (RD10, R14):** 4.8 lee las marcas del mapeo, con la fecha de
     referencia de H0, y no vuelve a calcular "posterior a hoy".
  2. **Numerar desde cero** ordenando por **`(fecha, idOperacion)`**. El desempate es
     obligatorio: la migración tiene que dar el mismo resultado en cada pasada. Quedan
     **9.222** operaciones (derivado: 9.259 − 37), y el numerador de operaciones termina en el
     último número asignado. **Ese numerador (`numeradores/OPER`) no existe en producción**
     (M2-8: sólo `LQCH`, `LQCL` y `LQPR`): lo crea H5.
  3. **Resolver el vehículo** contra `op.chofer.vehiculo[]` de la propia operación, por
     `patenteChofer`. Con más de un candidato, la primera coincidencia. Medido: 9.258 resuelven
     con uno solo y 1 es ambigua (M2-6). **Corregido en R13: esa cifra es contra el array
     congelado de la propia operación.** No dice que el vehículo exista entre los que crea 4.3
     desde los choferes **actuales**, que es de donde sale `op.vehiculo.id`. Una patente que el
     chofer ya no tiene no resuelve; si la tiene otro chofer del mismo proveedor, resuelve contra
     la flota del proveedor (4.3, punto 4). **Medido (M10-B, sobre las 9.222):** 9.085
     resuelven a uno; 130 son de los 6 choferes borrados (resuelven contra los vehículos de los
     recreados, RD16); 4 dan varios y 3 no están en su chofer actual (están en otro, de otro
     dueño). **Esas 7 (RD17):** se comparan con el elemento congelado de la operación (marca,
     modelo, `catOrden`); lo que no resuelve se lista para Nico. **Cómo lo hace H5 (R22):** busca por
     patente, sin mirar mayúsculas, espacios ni guiones, y usa el primer nivel con candidatos: los que
     H1 creó desde el arreglo de ese chofer; los demás del mismo dueño; cualquier otro (con aviso). Con
     más de uno desempata el elemento congelado, y si siguen iguales, la primera posición (con aviso).
     Sin ninguno, bloquea. **La categoría de `op.vehiculo` se normaliza (RD9):**
     `catOrden` intacto, del vehículo viejo, y `nombre` de la tarifa por ese `catOrden`, igual
     que en el `Vehiculo` de 4.3 y en el item de 4.8b. No queda el nombre crudo en el
     snapshot.
  4. **Traducir el estado** (M3-8). Esta tabla es lo que exigen los invariantes del modelo nuevo
     (CLAUDE.md, "Estado de la operación"). **Confirmada por Nico (RD27):**

     | Estado viejo | Operaciones | `ciclo` | `liquidacion` | `proforma` |
     |---|---:|---|---|---|
     | facturada | 8.109 | liquidada | cliente y chofer | — |
     | facCliente | 586 | cerrada | cliente | — |
     | facChofer | 228 | cerrada | chofer | — |
     | cerrada | 158 | cerrada | — | — |
     | facChofer + facCliente | 97 | liquidada | cliente y chofer | — |
     | proformaCh | 40 | cerrada | — | chofer |
     | facCliente + proformaCh | 1 | cerrada | cliente | chofer |
     | abierta | 40 (37 se descartan, quedan 3; derivado) | abierta | — | — |
     | proformaCl | 0 | cerrada | — | cliente |
     | facChofer + proformaCl | 0 | cerrada | chofer | cliente |
     | proformaCh + proformaCl | 0 | cerrada | — | cliente y chofer |

     Las tres últimas (R22) no están en la copia: son para el corte. Otra combinación, bloquea.

     **Corregido en R7:** la tabla no tenía la fila `cerrada` (158 operaciones cerradas sin
     liquidar de ningún lado), y sumaba 9.101 en vez de 9.259.

  5. **`valoresNuevos`, `adExtra` y `datosTarifaEventual`**, sin `valores`, `tarifaTipo`,
     `datosTarifaPersonalizada` ni `adExtraConcepto`. Los totales se copian; la tarifa
     base se convierte (RD28) y las partes que no dan su total se corrigen (RD29). **Controles de plata:** las sumas de lo cobrado y lo pagado, antes y después,
     tienen que ser iguales; y en cada lado, tarifa base × multiplicador más los adicionales tiene que dar
     el total viejo, con un centavo de tolerancia. Si no, H5 bloquea. Al verificar, además, cada operación
     tiene que conservar su `aCobrar` y su `aPagar`: dos errores que se compensan pasan una suma. **Control
     de protección (RD30):** en todo lado con multiplicador distinto de 0, la base que tomaría el motor tiene que
     ser la de `valoresNuevos`, y ninguna eventual puede tener `tarifaBaseManual*`. Al armar, bloquea; al
     verificar, es un problema.
     - **La `tarifaBase` que venía multiplicada se divide por su multiplicador (RD28).** No todas vienen
       así: H5 lo decide por cada lado de cada operación. Los conteos `total_*` miden los valores viejos, y
       los `base_*_convertidas`, lo que se dividió, con las vivas aparte. El informe trae las convertidas
       en `basesConvertidas`.
     - **Las que no dan su total se corrigen (RD29).** Los conteos `rd29_<lado>_<regla>` dicen cuántas por
       cada caso, y la lista `corregidas` del informe trae cada una con sus valores de antes y de después.
       **Hay que mirarla antes de ejecutar,** sobre todo las vivas: una abierta con total 0 queda con
       multiplicador 0, y al cerrarla daría 0. La causa del caso 3, leída en el código de `main`: al cerrar
       una Personalizada con adicional por km, la app vieja sumaba los km al total y **no** los guardaba en
       `kmAdicional`.
     - **`datosTarifaEventual.valor` ya venía sin multiplicar** en la app vieja: se copia, salvo que
       no sea la base final: ahí pasa a serlo (RD30, I8). **Si venía escrito como texto, se convierte** sólo
       cuando no es ambiguo en formato
       argentino ("140.000,00", "242000"), con aviso y en la lista `textosConvertidos`. "140000.50", "1.50",
       "1,500", vacío o con letras: bloquea. Un texto en `valores` bloquea siempre.
     - **Los importes que no son los de su tarifa quedan protegidos (RD30).** Los conteos `protegida_<lado>_*`
       separan eventual de no eventual y libre, proforma o liquidado. En las no eventuales, `origen` dice de
       dónde sale la base: el precio de una versión posterior del linaje, el de una anterior, el de la
       contratación que tenía el chofer, o ninguno. El informe lista las libres y en proforma en `protegidas`, y
       resume las liquidadas por mes, lado y nivel en `protegidasLiquidadas`.
     - **`acompanianteCant`:** el campo viejo es `acompanienteCant`. Donde falta va 1 si lleva
       acompañante y 0 si no, que es lo que cuentan los dos motores cuando no hay cantidad.
  6. **`tarifaAplicadaCliente` y `tarifaAplicadaChofer` en toda operación que no sea
     eventual, nunca `null` (RD4).** **Salen de RD24:** el nivel, del `tarifaTipo` de la operación
     vieja; la versión, del `idTarifa` que registró (`chofer.idTarifa` y `cliente.idTarifa`) si
     todavía valía en su fecha, y si no, la que regía ese día. La correspondencia con las versiones
     nuevas la deja H4 en `_backup_mapeoTarifas`. **Hasta R17 salían siempre del `idTarifa`
     registrado;** M11 mostró que ese puntero podía estar desactualizado (4.7). Las eventuales llevan
     `datosTarifaEventual` y no necesitan referencia. La referencia es clasificación, no
     cálculo (RD3): los valores siguen siendo los congelados.

     **Cobertura (M5-1, sobre las 9.259):**
     - con id: **7.722** del lado chofer y **7.665** del lado cliente, y **todos resuelven**
       contra las 90 versiones: ninguna operación referencia una versión que ya no exista;
     - 6 del lado chofer apuntan a una versión de otra entidad: mirarlas en el ensayo;
     - **la General es de uno a varios:** un `idTarifa` viejo de un lado queda en todas las
       versiones fusionadas hasta el próximo cambio de ese lado. Se elige, entre las que lo
       contienen (`idsNuevos` en el mapeo de H4), la que rige en la `fecha` de la operación;
     - sin id y eventuales: 98 del lado chofer y 237 del cliente. Los tres criterios de eventual
       (`tarifaTipo.eventual`, `tarifaEventual` con contenido y presencia en
       `tarifasEventuales`) coinciden, salvo en 4 del lado cliente que no están en
       `tarifasEventuales`.

     **El camino por fecha, sólo como respaldo,** para los lados no eventuales sin id: **1.439**
     del lado chofer (1.352 sin el campo y 87 con `idTarifa` en 0) y **1.357** del cliente
     (1.352 sin el campo y 5 en 0). Los que no tienen el campo son casi todos de 2025-01 a
     2025-04: el campo no existía. Para ellos, nivel (del `tarifaTipo` del lado) → linaje →
     versión vigente en la `fecha`, con la sección y la categoría de la operación. Es trabajo
     acotado a esas, no a las 9.222.
  7. **`proveedor` del snapshot, para las operaciones de chofer de proveedor.** La operación
     vieja **no tiene** `proveedor` en el primer nivel. Lleva `chofer.idProveedor` numérico (A2,
     muestra de 200 documentos). El `RefProveedor` se arma resolviendo ese id contra el
     proveedor migrado, con el mapeo de 4.3 (RD10), así que lleva la razón social **actual**,
     no la del día de la operación. Es una infidelidad de snapshot declarada (RD8; sección
     "Infidelidades de snapshot introducidas a propósito"). Lo necesitan 4.8b (V2) y el
     cálculo de las abiertas ("Chequeo del día del corte").
  8. **`resumenProcesado: true` en las 9.219 cerradas**, porque 4.11 las va a sumar. Hoy está
     ausente en 8.376 (M2-6). Sin esto, una baja posterior no resta lo que el Recálculo sumó
     (CLAUDE.md, "Deuda abierta", baja y restauración).
  9. **`listaParaCerrar: null`** en todas.
  10. **`informeOpCliente` e `informeOpChofer` quedan en `''`.** Los escribe H6 cuando crea los InformeOp
      (4.9): un puntero a un documento que no existe sería peor.
- **Primera simulación sobre la copia (2026-12-26), antes de RD29:**
  - 9.259 leídas, 37 a eliminar, 9.219 armadas y **3 bloqueadas**. Los estados coinciden con RD27; 543
    tableros; ninguna referencia `sinCategoria`;
  - vehículos: 9.219 del chofer y 3 de otro dueño;
  - 300 tarifas base convertidas (143 de cliente y 157 de chofer);
  - **las 3 bloqueadas:** 2 eventuales con el valor como texto, y 1 Especial con multiplicador 0 y total
    340.000 del lado cliente. La diferencia entre las sumas de antes y de después (781.000 a cobrar y 450.000
    a pagar) es la de esas 3;
  - **50 lados sin explicar, en 34 operaciones:**

    | Operaciones | Lados | Qué son |
    |---:|---:|---|
    | 14 | 28 | Personalizadas por km, de 2026-03 a 2026-12 (2 vivas) |
    | 2 | 4 | del 2025-10-22: la base es el total dividido por 1.000 |
    | 18 | 18 | un solo lado, casi todas de 2025-01 a 2025-06: se editó el total y no las partes (2 vivas) |

  - **Lo que tiene que dar la próxima, con RD29:** 0 bloqueos, 9.222 migradas, 445 eventuales, 443 registros,
    las sumas de antes y de después iguales, 28 lados por el caso 3 y 22 entre el 1 y el 4, más los dos de la
    Especial.
- **Segunda simulación sobre la copia (2026-12-26), con RD29 y antes de RD30:**
  - **0 bloqueos**, 9.222 migradas, 445 eventuales, 443 registros, 543 tableros y 10.246 escrituras;
  - las sumas, iguales antes y después: **2.072.393.704,07 a cobrar y 1.495.122.424,89 a pagar**;
  - RD29, en lados:

    | Caso | Cliente | Chofer |
    |---|---:|---:|
    | 1. total 0 | 3 | 9 |
    | 2. multiplicador 0 | 1 | 0 |
    | 3. km de Personalizada | 14 | 14 |
    | 4. base que falta | 9 | 11 |

  - **47 lados libres con un importe que no es el de su tarifa:** 46 de chofer no eventuales y 1 eventual de
    cliente. En 40 de los 46 la base parece el precio de una versión posterior: se cerraron con el aumento ya
    cargado. De ahí sale RD30;
  - **lo que tiene que dar la próxima:** los mismos totales, 0 bloqueos y esos 47 lados entre los protegidos
    libres, más los que completó RD29 y los de choferes que cambiaron de contratación. Los que están en proforma o liquidados no se midieron.
- **Tercera simulación sobre la copia (2026-12-26), con RD30:** 0 bloqueos y las sumas iguales. Lados
  protegidos:

  | | Cliente | Chofer |
  |---|---:|---:|
  | no eventuales | 989 | 705 |
  | de ésos, sin un precio reconocible | 511 | 148 |
  | eventuales | 90 | 12 |

- **Condición conocida — las operaciones vivas vienen como están (R7).** **1.016** de las 9.222
  migradas no están liquidadas de los dos lados (M7, con la traducción de la tabla de arriba):

  | Categoría | Operaciones |
  |---|---:|
  | cerrada, cliente liquidado | 586 |
  | cerrada, chofer liquidado | 228 |
  | cerrada, ningún lado liquidado | 158 |
  | cerrada, ningún lado liquidado, con proforma de chofer | 40 |
  | abierta | 3 |
  | cerrada, cliente liquidado, con proforma de chofer | 1 |

  - **602 son anteriores al 2025-11-19** (59 %).
  - **No llegan inertes.** Una operación con un lado liquidado y el otro no sigue siendo
    liquidable del lado libre en el modelo nuevo, que es el comportamiento correcto de la
    liquidación parcial. La app va a ofrecer terminarlas.
  - **No se cierran ni se descartan en la migración.** Si alguno de esos saldos ya no está vivo
    en la realidad, eso lo sabe Vantruck, y se resuelve en la app después del corte. La consulta
    está en la Fase 2.
  - **Corregido en R7:** la spec del bloque decía ~900 vivas, 720 de ellas anteriores (80 %).
    Esas cifras venían de M6-E, que contaba como viva toda operación con `estado.facturada`
    distinto de `true`. Así sumaba las 97 `facChofer + facCliente`, que están liquidadas de los
    dos lados (`ciclo` 'liquidada' en la tabla), y las 21 de 2012, que se descartan.
- **Verificación:**
  - **9.222** operaciones, numeradas sin huecos;
  - cada una con el mismo id de documento que tenía antes (las 9.222 están entre las 9.259 del
    mapeo de 4.3);
  - la distribución de `ciclo` igual a la de la tabla;
  - ninguna sin `valoresNuevos`;
  - ninguna con `vehiculo.categoria.nombre` fuera de los 7 nombres normalizados, y cada
    `catOrden` igual al de la operación vieja (RD9);
  - **ninguna no eventual con `tarifaAplicadaCliente` o `tarifaAplicadaChofer` en `null`**;
  - cada referencia con motivo `registrada` apunta a la versión migrada de su `idTarifa` (en la
    General, a una de las fusionadas que lo contienen), y cada una con motivo `porFecha`, a la
    versión cuyo intervalo contiene la `fecha` de la operación (RD24). Con motivo `sinCategoria`, a la
    General de la fecha, y la Especial que le tocaba no tiene esa categoría. **No se exige el intervalo a
    las registradas anteriores al inicio:** medido con el `vigenciaDesde` de 4.7 (M5-1), en 268 referencias la
    `fecha` de la operación es anterior al comienzo de la versión que usó (130 de chofer y 138
    de cliente) y en 901 del lado cliente es posterior a su reemplazo (766 de la Personalizada,
    126 de la General). Las 268 conservan la que registraron; las 901 pasan a la que regía.
    - **Las 268 no son las 439 que informa H8 (4.14, R32).** Las 268 se midieron sobre los datos viejos, y sólo
      donde había un `idTarifa` registrado. Las 439 se midieron sobre lo migrado, e incluyen las operaciones que no
      lo tenían.
    - **El desfasaje de carga explica una dirección (M6).** Entre la `fecha` de cada operación y
      el día en que se cargó:

      | Cuándo se cargó | Operaciones |
      |---|---:|
      | el mismo día de su `fecha`, o con un día de diferencia | 6.248 |
      | entre 2 y 7 días después | 2.588 |
      | entre 8 y 30 días después | 367 |
      | más tarde | 25 |
      | antes de su `fecha` | 16 |

      Una carga tardía puede usar una tarifa creada después de la fecha del viaje. Eso cubre la
      dirección de las **268** "antes del inicio".
    - **Las 901 "después del reemplazo", explicadas en R18 con M11 (4.7):** el puntero `idTarifa` de
      la ficha del cliente quedó desactualizado, y el precio fue el vigente. M11 midió las 766 de la
      Personalizada y las 126 de la General; las 9 restantes no se midieron. RD24 las lleva a la
      versión que regía en su fecha.
    - **Consecuencia para 5.6:** las vivas que tengan una de esas referencias en un lado libre
      aparecen en el panel de desalineadas. Las cifras están en 5.6;
  - la simulación del Recálculo de resúmenes (4.11) da 0 operaciones con error;
  - el `op.chofer.id` de cada abierta resuelve a un chofer migrado ("Chequeo del día del
    corte", punto 2).
- **Detalle:** `migracion-vantruck`, "Checklist — migración de Tarifas", paso 6, y "Restricción
  — operaciones abiertas al corte"; `modulo-operaciones`.

### 4.8b ➕ Tableros de asignaciones: uno por cada fecha con operaciones

- **Qué:** **un documento de `asignaciones` por cada fecha con operaciones migradas, sin
  ventana** (RD2), con un item por operación. Son 543 documentos para 9.222 operaciones
  (simulación de H5 sobre la copia, 2026-12-26). Se emiten **en la
  misma pasada de 4.8**, que ya recorre las operaciones, agrupándolas por fecha. Fuente: las
  operaciones migradas, no `tableroDiario` (que no viaja, RD1).
- **Por qué hace falta (V1, verificado en código):** sólo cuatro gestos leen el tablero, y los
  cuatro rechazan con "Inconsistencia: no existe tablero de asignaciones para la fecha…" si
  falta:
  - `OperacionService.editarOperacion`;
  - `bajaOperacion`;
  - `bajaOperacionCerrada`;
  - `restaurarOperacion`, que además exige el item de la operación.

  El camino de Liquidación no lo toca: `InformeLiqService.editarInformeOp` e
  `InformeOpService.armarEscriturasEdicion` escriben la operación en escritura parcial y
  **no leen ni escriben `asignaciones`** (no inyectan `AsignacionService` ni nombran la
  colección). `altaDesdeAsignacion` también lee el tablero de la fecha, pero para sumarle items
  nuevos si ya está confirmado (`asignado: true`), no para rechazar. Sin este paso, ninguna
  operación migrada se puede editar desde el modal, dar de baja ni restaurar.
- **Cómo se arma cada tablero (V2, verificado contra `interfaces/asignacion.ts` y contra cómo
  lo arma `altaDesdeAsignacion`):**
  - Documento: el id es la `fecha`, `fecha`, `asignado: true`, `timestamp` e `items`.
  - **`timestamp` = la fecha de la operación, no "ahora" (RD8).** Es un número (milisegundos), y
    se calcula como la **medianoche de Argentina** de esa fecha, por partes, nunca con
    `new Date('YYYY-MM-DD')`, que da medianoche UTC y cae el día anterior en Argentina (CLAUDE.md,
    "Fechas"). El motivo es la deuda abierta sobre el `timestamp` del tablero: no se sabe qué lo
    lee (CLAUDE.md, "Deuda abierta"). Si algo lo usa para invalidar caché o para ordenar,
    estampar el instante de la migración en 543 tableros le diría que todos se tocaron el
    mismo día, que es falso. La fecha de la operación es lo más cercano a cuándo se armó el
    tablero. No hay fuente histórica exacta: es una infidelidad declarada.
  - Item, campo por campo:

    | Campo | De dónde sale | ¿Lo tiene la operación migrada? |
    |---|---|---|
    | `idItem` | identidad local de la fila; el alta usa `crypto.randomUUID()` | no tiene fuente. **Se genera (RD8).** Para que dos pasadas den lo mismo, puede derivarse del `idOperacion` |
    | `idCliente` | `op.cliente.id` | sí (4.3 + 4.8) |
    | `sujeto.tipo` | contratación del chofer: `'proveedor'` o `'directo'` | sí, si 4.8 resuelve el proveedor. En la operación vieja sale de `chofer.idProveedor` (A2) |
    | `sujeto.idChofer` | `op.chofer.id` | sí |
    | `sujeto.idProveedor` (sólo `'proveedor'`) | `op.proveedor.id` | **sólo si 4.8 lo arma**: la operación vieja no tiene `proveedor` en el primer nivel (4.8, punto 7) |
    | `sujeto.idVehiculo` | `op.vehiculo.id` | **sólo si 4.8 resolvió el vehículo** contra los vehículos explotados de 4.3 (4.8, punto 3). El snapshot viejo no tiene id de vehículo |
    | `ref.dominio` | `op.vehiculo.dominio` | sí (`patenteChofer`) |
    | `ref.categoria` | `op.vehiculo.categoria` (`catOrden`, `nombre`) | sí. **La normalizada (RD8, RD9):** `catOrden` del vehículo y el `nombre` de la tarifa por ese `catOrden`, el mismo que lleva `op.vehiculo` desde 4.8 (punto 3) y el `Vehiculo` de 4.3. Los tres documentos dicen lo mismo (I2) |
    | `ref.asignadoA` | chofer: `nombre`, `apellido`; proveedor: `razonSocial` | chofer, sí (snapshot). Proveedor: la razón social actual (4.8, punto 7; infidelidad declarada) |
    | `observacion` | `op.observaciones` | sí, pero **es `null` en algunas** (7 de 200 en la muestra de A2). Nulo → `''` (RD8) |
    | `hojaDeRuta` | `op.hojaRuta` | sí, pero `null` en algunas (5 de 200 en la muestra). Nulo → `''` (RD8) |
    | `idOperacion` | el id nuevo de la operación | sí |
    | `estado` | `{ estado: 'activa' }` | sí: las 37 descartadas no tienen item |

  - **Conclusión de V2:** el item se reconstruye entero desde la operación migrada. **No falta
    ningún dato que la operación no pueda tener**, con dos condiciones que son de 4.8:
    - que arme `op.proveedor` desde `chofer.idProveedor`;
    - que resuelva `op.vehiculo.id` contra los vehículos explotados.

    `idItem` se genera y `timestamp` sale de la fecha. Las cuatro puntas que V2 dejó abiertas
    están decididas (RD8). Las tres infidelidades que toca este paso (proveedor, categoría y
    `timestamp`) están en "Infidelidades de snapshot introducidas a propósito".
- **Depende de:** 4.8 (es la misma pasada). **Lo necesita:** el switch (4.15).
- **Ejecuta:** H5, en la misma pasada de 4.8.
- **Dura:** sin medir. La agrupación es en memoria sobre lo que 4.8 ya recorre.
- **Vuelta atrás:** resetear el destino.
- **Verificación:**
  - la cantidad de tableros es igual a la cantidad de fechas distintas de las 9.222
    operaciones;
  - todos con `asignado: true`;
  - **9.222 items** en total, cada operación con exactamente un item con su `idOperacion`;
  - ningún item con `observacion` u `hojaDeRuta` en `null`, y ninguno con `ref.categoria.nombre`
    fuera de los nombres normalizados de 4.3;
  - el `timestamp` de cada tablero, convertido a fecha de Argentina, da la `fecha` del tablero;
  - V12 de 4.14 (dar de baja, restaurar, editar y volver a cerrar una operación migrada).
- **Detalle:** ninguna checklist lo cubre. Ver C4, RD2 y RD8.

### 4.9 InformeOp, reconstruidos desde las operaciones

- **Qué:** el par de InformeOp (cliente y chofer o proveedor) de cada operación cerrada, armado
  desde la operación. **No se copian** de `informesOp*` ni de `infOpLiq*`: hay dos generaciones,
  27 operaciones sin el par completo y 1 huérfano (M3-8).
- **Nota — reconstruir no es recalcular.** El InformeOp **se reformatea** desde la operación. La
  operación ya trae sus valores congelados (4.8), y el InformeOp sale de ellos: no hay
  aritmética de tarifas: la única cuenta es tarifa base × multiplicador, que es la convención del
  InformeOp (RD28). No se llama a ningún motor de valores (`ValoresTarifaService`,
  `EdicionInformeOpService.calcular`).
- **Depende de:** 4.8. **Lo necesitan:** 4.10 y 4.11. **Comparte ids con 4.10** (C9).
- **Ids derivados (requisito, R13):** el id de cada InformeOp se deriva del de su operación y su
  lado, no se sortea. Volver a correr el paso reescribe en vez de duplicar, y 4.10 conoce los ids
  sin pre-generarlos (C9, con H6). Son `mig_infop_<id de la operación>_cliente` y `…_chofer`: el lado, también
  si es de proveedor.
- **Ejecuta:** `/migracion`, con H6 (corrida el 2026-12-26 sobre la copia). Hace 4.9 y 4.10 en una sola corrida: lo que
  bloquea y cómo se repite está en 4.10.
- **Estado de cada uno:** `'liquidado'` o `'proforma'` con el id de su liquidación o su borrador; si no,
  `'activo'`. El del cliente lleva `bloqueadoPorContraparte` cuando el lado chofer está en un borrador, esté
  como esté el del cliente, igual que lo deja la app.
- **Dura:** 6 minutos y medio sobre la copia, con 4.9 y 4.10 en la misma corrida.
- **Vuelta atrás:** repetir H6, o vaciar el destino (1.1b) e importar `punto-control-operaciones` (4.8).
- **Verificación:**
  - **18.438** InformeOp (derivado: 9.219 cerradas × 2), sin duplicados por lado;
  - **H6 escribe `informeOpCliente` e `informeOpChofer`** en cada operación: H5 los deja en `''` (R22);
  - cada operación cerrada con `informeOpCliente` e `informeOpChofer` apuntando a ellos;
  - en cada InformeOp, `datosOperacion.tarifaAplicada` igual a la `tarifaAplicada*` de su lado
    en la operación (checklist de vigencia, punto 2);
  - en cada InformeOp, el total, que sale de tarifa base × multiplicador más los adicionales, igual al
    `aCobrar` o `aPagar` de la operación, con un centavo de tolerancia. Sin
    excepciones: H5 no deja ninguna sin cerrar (RD29);
  - en cada InformeOp, `valores.tarifaBaseManual` igual a la `tarifaBaseManual*` de su lado en la operación,
    o `null` si no la tiene (RD30). En una eventual, `datosOperacion.datosEventual` lleva el valor de la operación
    migrada, que puede ser el cambiado (I8).
- **Detalle:** la spec del runbook; `modulo-reportes` y `modulo-liquidacion`.

### 4.10 Liquidaciones (`informesLiq`): falta H6b 🟥

- **Qué:** cada `resumenLiq` y cada `proforma` a `InformeLiqNuevo`:
  - conservan su `numeroInterno` y su `fechaEmision` real;
  - viejo `'anulado'` → nuevo `'revertido'`, y la anterior de cada par duplicado de A15 también
    (ver "Los 6 revertidos de A15", abajo);
  - `periodoClave` en todos, y `periodo.tramo` traducido ("Datos medidos", abajo);
  - el id del InformeLiq derivado del id de documento de su `resumenLiq` o `proforma`, no
    sorteado: el mismo requisito que 4.9 (R13). Es `mig_infliq_<id>`;
  - en todo `'emitido'` o `'facturado'`, `estadoFinanciero: estadoFinancieroDe(valoresFinancieros)`;
  - **estado al corte (RD6).** H6 deja en `'emitido'` todo lo emitido; lo que sigue lo hace H6b (RD31):
    - las que el Excel del usuario da como facturadas entran forzadas como `'facturado'`,
      vinculadas **"sin comprobante"** (el camino de `facturarSinComprobante`), **sin facturas
      sintéticas** y sin escribir en `facturasVinculadas`;
    - el resto de las emitidas queda en `'emitido'`;
  - **el `total` se copia de `resumenLiq`, y los `descuentos[]` se migran todos (RD7).**
- **Nota — reconstruir no es recalcular.** El `total` del InformeLiq **se copia de
  `resumenLiq`, no se suma desde los InformeOp.** Ese total es lo que efectivamente se liquidó y
  se facturó, y el InformeLiq migrado tiene que ser un registro inalterable de eso.
- **Los renglones de descuento, todos (RD7, resuelve A14).** Los **274 renglones de las 241
  liquidaciones** se migran **todos, incluidos los préstamos**. Entran así:
  - `concepto` tal cual;
  - `valor` **con la convención del modelo nuevo (RD7, el signo):** invertido en las
    liquidaciones cuyo `total` cierra restando (125, todas anteriores al 2025-11-19, con todos
    sus renglones positivos) y tal cual en las que cierran sumando (114). `descuentoTotal`, igual.
    Las 2 que no cierran con ninguna (LQCH-0140 y LQCH-0509) cierran restando con los subtotales nuevos
    (R27): son 127 invertidas. Hoy, crudos, son 151 positivos y 123 negativos;
  - están todos en `resumenLiq` y todos en liquidaciones de chofer; `proforma` no tiene ninguno
    (M3-3).

  **Por qué:** el `total` del modelo nuevo es derivado. Copiarlo neto sin sus renglones deja un
  número que no se descompone en sus partes, y los cuatro caminos de recálculo de abajo (V3)
  mostrarían el bruto. Con los renglones cargados, el total guardado y los cuatro recálculos
  coinciden, y desaparece la edición silenciosa.

  **Por qué no contradice el frente de compensaciones:** ese frente cambió lo que la app produce
  de ahora en adelante, no la historia. Una liquidación de 2025 que tuvo un renglón de préstamo
  descontado lo tuvo, y registrarlo es ser fiel. Desde el corte, el chofer factura el total y el
  anticipo se imputa por Finanzas, como quedó decidido (aviso de 4.15).

  **Por qué no descuenta dos veces:** el `total` copiado ya es neto, y los renglones son
  justamente lo que lo hace neto. Los subtotales salen de los InformeOp (brutos) y el `total`
  cierra como subtotales + Σ renglones. No se carga ningún movimiento de Finanzas por esos
  préstamos: siguen sin tratamiento especial.
- **Los 6 revertidos de A15 (R10).** Cada uno de los 6 pares de A15 produce **una liquidación
  en `'revertido'`**: la anterior del par. La posterior se migra como cualquier otra y se queda
  con los InformeOp. Ninguna revertida pasa por `revertirEmitido`: la herramienta escribe lo
  mismo que escribe ese gesto, que son **cinco cosas**:
  1. `estado: 'revertido'`;
  2. `reversion: { motivo, usuario, fecha }`;
  3. `valoresFinancieros`, con el patrón de `revertirEmitido`: total = `valores.total`, cobrado
     0, ajustado 0 y saldo = total;
  4. `estadoFinanciero`, derivado de ese `valoresFinancieros` (`estadoFinancieroDe`);
  5. el snapshot, documento aparte en `informesLiqSnapshots/{idInfLiq}`: `{ fecha, informesOp }`.

  **La `reversion` no se construye igual en los dos grupos:**
  - **Los 2 pares con la anterior anulada** (3 operaciones): sale de datos reales.
    - `motivo` sale de `anuladoMotivo`.
    - `usuario` sale de `anuladoPor`.
    - `fecha` sale de `fechaAnulacion`. **Medido en R11 (M9): en los 2 es una fecha de negocio
      `YYYY-MM-DD`, no un instante**, y no tiene hora. `reversion.fecha` es un instante: el
      modal la formatea con hora, la leyenda del PDF pasa por `instanteLegible` y el historial
      del comprobante le corta los 10 primeros caracteres.
      - **Conversión:** la medianoche de Argentina de ese día, como instante UTC:
        `YYYY-MM-DDT03:00:00.000Z`. Argentina es UTC−3 fijo, así que el día se conserva en las
        tres lecturas. En el corte de 10 caracteres y en `fechaNegocioDe` da el mismo
        `YYYY-MM-DD`.
      - **El 00:00 que muestra el modal no es una hora real:** el modelo viejo nunca la guardó.
      - En los 2, `anuladoPor` es un mail y `anuladoMotivo` un texto corto. Van tal cual: son
        la historia verdadera (M9).
  - **Los 4 pares duplicados** (30 operaciones de chofer): la inventa la migración.
    - `motivo`: "Migración: liquidación emitida dos veces con el mismo conjunto de operaciones;
      se conserva la posterior, <numeroInterno de la posterior>." Se lee sin contexto en la
      pantalla de revertidos, en el modal y en la leyenda del PDF.
    - `usuario`: **`sistema:migracion-vantruck`**, el mismo identificador para toda la
      migración. Es una marca de sistema, **nunca el mail de una persona**: nadie tomó esa
      decisión en la app, y atribuírsela a alguien sería un registro falso. El campo es texto
      libre y se muestra tal cual en "Por" de la pantalla de revertidos y en el modal; no pasa
      por `UsuariosConsultaService`, así que no hace falta que resuelva a un usuario.
    - `fecha`: **el instante de la migración**, no la fecha de la emisión duplicada. La
      reversión pasa en la migración. Consecuencia visible: el historial del comprobante en la
      cuenta de la entidad (`cuenta-entidad.util`) muestra un renglón informativo "Revertido",
      con importe 0, el día del corte.

  **El documento revertido lleva `informesOp: []` (R11) y su `cantidadOperaciones` real (R12).**
  El registro de lo que tuvo vive en el snapshot. **El argumento contrario a vaciar
  `informesOp`, para que nadie lo "arregle":**
  una reversión real **deja** los ids, así que copiarlos sería lo convencional. Acá no se hace
  por dos razones:
  - **El puntero llevaría a documentos que siguen vigentes.** En una reversión real, los
    InformeOp quedan **liberados**: vuelven a ser liquidables, y el puntero lleva a documentos
    que no pertenecen a nadie. Acá llevaría a InformeOp **en `'liquidado'` bajo otra
    liquidación**, y quien siga el puntero puede concluir que esta sigue en vigencia.
  - **Es lo más seguro contra el error que A15 evita.** Una consulta futura del tipo "sumá los
    totales de las liquidaciones que tienen `informesOp`" **no** levanta el duplicado.

  **`cantidadOperaciones` es el número real de operaciones de cada una, no 0 (R12; R11 decía
  0).** Es la cantidad de entradas de su `resumenLiq.operaciones[]`, igual a la cantidad de copias
  de su snapshot; en los 4 duplicados suman 30.
  - **Por qué no 0:** el motivo de vaciar `informesOp` (que esa consulta no levante el duplicado)
    se cumple con el arreglo vacío solo. `cantidadOperaciones` no participa de esa consulta, y
    ponerlo en 0 era simetría, no una razón.
  - **El 0 tenía un costo visible:** la columna "Informes" del listado de revertidos y el modal
    dirían 0 mientras el detalle del modal muestra las copias del snapshot. Estos 6 documentos
    existen para ser un registro legible de una decisión de migración; una lista que se
    contradice con su propio detalle es lo contrario.
  - **Acá los dos campos no son redundantes:** `cantidadOperaciones` es **historia** (cuántas
    operaciones cubrió) y `informesOp` es **vínculo vivo** (qué tiene hoy). En estas 6, la
    historia es la cantidad real y el vínculo vivo es ninguno.
  - **Rompe a propósito la redundancia `cantidadOperaciones === informesOp.length`** que vale en
    el resto de las liquidaciones (`InformeLiqFactoryService` la arma así). No es una
    inconsistencia: no unificar.

  **Chequeado en el código (R11): nada calcula sobre `cantidadOperaciones`.** Sólo se muestra:
  - la columna "Informes" de los listados de borradores, emitidos y revertidos;
  - "Informes:" en el modal de detalle;
  - el texto de dos confirmaciones, en borradores y emitidos, que no aplican a un revertido.

  **La asimetría es a propósito.** Los dos primeros tienen historia verdadera: alguien anuló
  esa liquidación en la app vieja, con su motivo y su fecha. Los otros cuatro son una decisión
  de migración, y el registro tiene que decir eso y no fingir un gesto que nunca ocurrió.

  **El snapshot lleva copias, no un arreglo vacío.** `informesOp` lleva una copia de cada
  InformeOp de las operaciones de la liquidación (`resumenLiq.operaciones[]`):
  - **La liquidación fue emitida con esas operaciones adentro.** El snapshot es cómo se veía al
    emitirse.
  - **Sin snapshot, el Excel y el PDF lanzan** (`LiquidacionExportService.obtenerInformesOp`) y
    el modal de detalle muestra el aviso de copia faltante. Un snapshot vacío no lanza, pero
    muestra un documento con total y sin detalle.
  - **Las copias llevan el `idInfLiq` de la revertida, no el de la posterior**, y estado
    `'liquidado'`: son la copia de lo que esa liquidación tenía, como las deja
    `revertirEmitido` (copia tomada antes de liberar los InformeOp). Los InformeOp reales viven
    en la posterior; las copias no son documentos de `informesOp`.
  - **Duplicar en el snapshot no afecta ninguna cuenta:** Finanzas no lo lee.
  - La `fecha` del snapshot es la misma que la de su `reversion`: la de la anulación en los dos
    primeros, la de la migración en los cuatro duplicados. `revertirEmitido` también las
    escribe iguales.

  **Los subtotales se copian de `resumenLiq`, no se derivan de los InformeOp.** `valores` entero
  (los cuatro subtotales, `descuentoTotal` y `total`) y `descuentos[]` salen del `resumenLiq` de
  la anterior, con la misma regla de signo de RD7. **Por qué difiere del resto de 4.10, que los
  deriva:** una revertida no tiene InformeOp propios de los que derivarlos, y copiarlos preserva
  exacto lo que se emitió. Si se derivaran darían 0, y la vista previa del modal, que recalcula
  desde los subtotales guardados, mostraría 0. **No es una inconsistencia: no unificar.**
- **V5 — el estado `'revertido'` sin InformeOp, verificado contra el código (R9).** No hace
  falta volver a revisarlo:
  - **el total no se pisa:** los dos editores (`editarDatos`, `editarInformeOp`) rechazan el
    estado, y la vista previa recalcula en memoria desde los subtotales guardados, sin persistir.
    El Excel con filas del snapshot lleva fórmula con `valores.total` en caché; sin filas, el
    literal;
  - **ninguna pantalla falla con cero filas** (la de revertidos, el modal, el Excel y el PDF).
    Lo único que rompe es la **falta** de snapshot;
  - **Finanzas lo excluye por estado**, no por operaciones ni por saldo:
    `FinanzasConsultaService`, `cuentas-finanzas.util`, `cuenta-entidad.util` (con
    `APORTA_A_TOTALES`) y `resumen-finanzas.util`;
  - **nada busca las operaciones de un revertido esperando encontrarlas libres:** los gestos
    que leen `liq.informesOp` exigen `'borrador'` o `'emitido'`, y el detalle lee el snapshot;
  - **ningún gesto saca un documento de `'revertido'`.**
- **Forma del renglón en el modelo nuevo (V4, verificado en código):**
  - **Campo y forma:** `InformeLiqNuevo.descuentos: DescuentoLiq[]`, con
    `DescuentoLiq = { concepto: string; valor: number }`. Es la misma forma que la vieja, cuyas
    entradas tienen sólo esas dos claves (M3-3). La interfaz dice "mismo criterio que el modelo
    viejo: se SUMA al total".
  - **Signo:** `InformeLiqFactoryService.recalcularTotal` suma `valor` con su signo
    (`descuentoTotal = Σ valor`, y `total = subtotales + descuentoTotal`). Un `valor` positivo sube
    el total.
  - **`concepto`:** texto libre. No hay catálogo, enum ni tipo.
  - **Guardas por contenido:** ninguna rechaza un renglón por su contenido, su signo o su
    magnitud.
    - `AjustesLiqComponent.pareceAdelanto` (F23) sólo **avisa** en la UI si el concepto parece un
      adelanto o un préstamo. No bloquea, y la migración no pasa por ese modal.
    - La única guarda es `errorTotalLiq`, sobre el **total** (rechaza uno negativo), y la aplican
      los gestos, no una escritura de migración.
  - **Otros cálculos:** sólo el total y su presentación.
    - `documento-liq.util` arma el pie del PDF y el Excel: Subtotal, un renglón por ajuste y
      Total.
    - En el Excel, el Total es la fórmula Subtotal + celdas de ajuste.
    - El modal de detalle muestra y edita los renglones.
    - **Finanzas, la cuenta corriente, Facturación, Vendedores y Reportes no los leen:** usan
      `valores.total`.
- **Los cuatro caminos que recalculan el `total` (V3):**
  1. `InformeLiqService.editarDatos`, cuando cambian los descuentos (estado `'borrador'` o
     `'emitido'`);
  2. `InformeLiqService.editarInformeOp`: suma el delta del InformeOp editado a los subtotales
     guardados y llama a `recalcularTotal` con los descuentos guardados (`'borrador'` o
     `'emitido'`);
  3. la vista previa desde el modal de detalle (`InformeLiqNuevoDetalleComponent.vistaPrevia`),
     en cualquier estado, también en `'facturado'`;
  4. el Excel de la liquidación: con la columna "A Cobrar" presente, el Total es una **fórmula**
     (`SUM` de la columna, o subtotal + ajustes) cuyo resultado en caché es `valores.total`
     (`ExcelTabularService`).

  El PDF y la pantalla toman `valores.total` sin recalcular. Con RD7, los cuatro coinciden con el
  guardado **siempre que el documento cierre** (verificación de abajo), y desde R27 cierran todas (RD32). **Lo que achica el
  riesgo si algo se complicara:** los caminos 1 y 2, los únicos que escriben, **sólo aplican en
  `'emitido'`** (y en `'borrador'`, que no hay entre las migradas salvo las 5 de `proforma`, sin
  renglones). Las que el Excel marque como facturadas entran como `'facturado'` (RD6), así que la
  exposición a una edición silenciosa queda acotada a las que sigan en `'emitido'`.
- **Depende de:** 4.8 y 4.9, y el mapeo de ids legados de 4.3 (sub-paso 0, RD10: resuelve el
  `idOperacion` numérico de `resumenLiq.operaciones[]`). H6b, además, del Excel del usuario (qué
  liquidaciones están facturadas, RD6).
  **Lo necesitan:** 4.11 (resúmenes) y 4.13.
- **Las operaciones de una liquidación salen de `resumenLiq.operaciones[]`, directo (verificado
  en R7, M7).** Se resuelven por el mapeo de `idOperacion` de 4.3 y no pasan por `infOpLiq*`.
  La fila de `infOpLiq*` no guarda a qué liquidación pertenece: no tiene `idInfLiq`, y el modelo
  viejo la encontraba por la colección del `tipo` de la liquidación más el `idOperacion`. Este
  paso ya lo asumía así; no hubo que corregirlo.
- **Ejecuta:** `/migracion`, con H6 (corrida el 2026-12-26 sobre la copia) y después H6b (no existe). H6 no toca
  `resumenLiq` ni `proforma`, y en las operaciones escribe sólo `informeOpCliente` e `informeOpChofer`.
- **H6 bloquea antes de armar nada si:**
  - falta el mapeo, o alguna operación está en la forma vieja;
  - hay InformeOp, liquidaciones o snapshots que no son de la migración, o algún documento en `movimientosFin`
    o en `facturasVinculadas`. **Mientras no se haya hecho 4.10, no liquidar en el destino;**
  - una operación apunta a un InformeOp ajeno, o el mismo id está en `resumenLiq` y en `proforma`.
- **Y bloquea sin escribir si:**
  - un campo no se puede leer, una operación referida está abierta, descartada o repetida, o el período no se
    puede decidir;
  - una operación está en más de dos liquidaciones del mismo lado, o la que pierde tiene operaciones propias;
  - un lado liquidado no tiene su liquidación, un lado en proforma no tiene su borrador, o al revés;
  - el tipo o la entidad de una liquidación no son los de sus operaciones;
  - el numerador de una serie es menor que su último número;
  - una liquidación vigente no cierra, después del renglón de RD32;
  - hay más de una sin número en la misma serie, o el 0000 que le tocaría ya está usado (RD33);
  - un total no es el viejo, o los InformeOp no suman lo cobrado y lo pagado de las operaciones;
  - una liquidación ya migrada cambió de estado en la app. `'facturado'` sólo avisa (RD31).
- **Resultado sobre la copia (2026-12-26): terminada.** 29.826 escrituras en 150 lotes, en 6 minutos y medio.
- **Punto de control después de 4.10 (RD15):**
  `gs://vantruck-logistics-firestore-backups/punto-control-liquidaciones`, **119.202 documentos**. Desde ahí se
  vuelve a correr 4.11. Es de la base entera, así que tiene `informesVenta` y `resumenVenta`; no tiene la
  correspondencia de los vendedores (4.11).
- **Resultado de la primera simulación sobre la copia (2026-12-26), anterior a RD32: 0 bloqueos.**
  - 18.438 InformeOp: 17.227 liquidados, 41 en proforma y 1.170 activos;
  - 2.163 liquidaciones: 2.152 emitidas, 5 borradores y 6 revertidas. El cruce cerró lado por lado;
  - 9.219 operaciones con punteros y 29.826 escrituras en total;
  - 127 con los renglones invertidos y **17 que no cierran** ("cada documento cierra", abajo).
- **La columna "Acomp" pasa a "Ad Acomp" (R27).** La tienen 592 liquidaciones. Es la del adicional por
  acompañante: el commit `e1594131` de `main` (2026-02-26) le cambió el nombre en la pantalla, el Excel y el PDF,
  y la celda siguió saliendo de `valores.acompaniante`. Las guardadas quedaron con el nombre viejo, que el modelo
  nuevo no conoce. Conserva su lugar, y si están las dos queda una.
- **El motivo de una revertida cuyo par lleva el mismo número** (LQCH-0670 y LQCH-0672) dice "se conserva la
  otra, que lleva el mismo número".
- **Límite conocido: 3 liquidaciones superan los 150 InformeOp**, el tope de la app para **crear** una. Si se
  revierten, no se pueden volver a liquidar enteras. **Revertirlas sí se puede hasta 248:** `revertirEmitido` no
  mira ese tope, y escribe 2 documentos por InformeOp y 3 más, contra las 500 escrituras de
  `commitEnTransaccion`. H6 avisa por separado las que pasan de 248, que la app no puede revertir.
- **La regla de A15 es general, no una lista:** gana la no anulada y, entre emitidas, la posterior por `fecha` y
  después por `idInfLiq`. Si la que pierde tiene sólo una parte de las operaciones de la otra, su motivo lo dice
  y no habla de "el mismo conjunto".
- **Cómo se repite:** H6 se puede volver a correr sobre su propia salida. Una reversión inventada conserva el
  instante de la primera corrida, así que repetir da los mismos documentos.
- **Dura:** 6 minutos y medio sobre la copia, con 4.9 y 4.10 en la misma corrida.
- **Vuelta atrás:** repetir H6, o vaciar el destino (1.1b) e importar `punto-control-operaciones` (4.8).
- **Datos medidos que la herramienta tiene que tratar:**
  - **2.158** `resumenLiq`: chofer 1.049, cliente 871 y proveedor 238. Son 2.156 emitidos y 2
    anulados (M3-1).
  - **5** `proforma`, todas borrador de 2026-12.
  - Numeración: prefijos `LQCH-` / `LQCL-` / `LQPR-`, uno a uno con el tipo. 23, 48 y 5 huecos;
    los huecos se conservan. `numeroInterno` vacío en las 5 `proforma` y en 1 `resumenLiq`
    (M3-6). Las `proforma` quedan en `null`. La otra es una liquidación válida: `resumenLiq/RpY6NRpIqOIORyjFjbQq`,
    de chofer, del 2025-07-19, con 2 operaciones y total 160.600. Lleva `LQCH-0000` (RD33), con un aviso.
  - `periodoClave`: sale de `anio` + `mes` en 1.195 (M3-4). **Corregido en R14 (RD18):** en las
    963 que no tienen `anio` **no** sale de `fecha`, que es el día en que se generó la
    liquidación, sino del año-mes de sus operaciones. En las 141 que tienen `mes` y no `anio`:
    el mes guardado, y el año de las operaciones; si el mes no coincide con el de las
    operaciones, se lista. No sale de `periodo`, que no es un año-mes.
  - **`periodo` es el tramo (R13, cierra A5).** `interfaces/informe-liq.ts` del modelo viejo lo
    declara `'mes' | '1° quincena' | '2° quincena'`: es el `PeriodoLiq.tramo` del modelo nuevo
    (`interfaces/informe-liq-nuevo.ts`), **obligatorio**. Traducción: `'mes'` → `'mes'`,
    `'1° quincena'` → `'1q'`, `'2° quincena'` → `'2q'`. Las formas medidas cuadran con el tipo:
    `"AAA"` (764) es `'mes'`, y `"9° AAAAAAAA"` (511 en `resumenLiq` y las 5 de `proforma`) son
    las quincenas (M3-4). Lo que no traduce directo:
    - **822** `resumenLiq` sin `periodo`: llevan `'mes'` (RD18). Todas tienen sus operaciones
      dentro de un solo mes (M10-E: 377 en la primera quincena, 326 en la segunda y 119 en las
      dos), así que `'mes'` nunca es falso. Inferir la quincena no sirve: entre las 1.336 con
      `periodo` acierta 637, porque 630 de las 764 mensuales tienen todas sus operaciones en una
      sola quincena;
    - **61** con una forma de 8 letras (`"AAAAAAAA"`, el valor `"quincena"`), fuera de ese tipo:
      25 van a `'1q'` y 34 a `'2q'` por las fechas de sus operaciones, y las 2 que cruzan van a
      `'mes'` (RD18). Es una infidelidad (I5).
  - Descuentos: **274** renglones en **241** liquidaciones, todos de chofer (M3-3). Por la
    fórmula que cierra (M4-2): 125 restan, 114 suman, 2 ninguna.
  - Estado: lo decide RD6 contra el Excel. Las que el Excel da como facturadas pasan a
    `'facturado'` sin comprobante; las demás, `'emitido'`.
  - **Cruce de `resumenLiq.operaciones[]` con `infOpLiq*` (M7).** Hay **17.262** referencias y
    **17.181** filas: 81 de diferencia. Las 17.301 que citaba M6 eran otra cosa: las referencias
    de `resumenLiq` y `proforma` juntas que resuelven a una operación. Contra las filas daban
    120. La diferencia de 81 se explica entera:
    - **48 referencias sin fila** en la colección de su tipo (23 de cliente, 24 de chofer y 1 de
      proveedor).
      - 47 son de operaciones que existen (45 en `facturada`) y 1 de una que no existe.
      - 6 tienen la fila en la colección de otro tipo.
      - 47 están en liquidaciones emitidas y 1 en una anulada.
    - **33 referencias a una operación que ya está en otra liquidación del mismo tipo** (A15).
    - **0** filas sin referencia, **0** filas repetidas y **0** referencias vacías.

    **Ninguna de las dos direcciones pide una regla en la reconstrucción.** Los InformeOp se
    arman desde la operación (4.9), no desde `infOpLiq*`. Una referencia sin su fila vieja se
    resuelve igual contra su InformeOp reconstruido, y no hay renglones sin cabecera.
  - **2 referencias a operaciones que no existen** (M6, M7): la liquidación se migra sin ese
    renglón y se anota; no se aborta la migración por dos documentos (Fase 3, "Rarezas
    conocidas").
- **El desglose puede no coincidir con el viejo, aunque el total sí (RD29).** H5 corrige las partes de los
  lados que no explicaban su total, así que los subtotales de una liquidación con alguno de esos lados pueden
  diferir de los de su `resumenLiq`: el importe pasa de un subtotal a otro, o aparece donde no estaba. **H6 lo
  tiene que contemplar:** los subtotales salen de los InformeOp y se comparan por el total; una diferencia de
  subtotales explicada por la lista `corregidas` de H5 no es un error.
- **Verificación:**
  - **2.163** documentos (derivado: 2.158 + 5);
  - después de H6: 2.152 `'emitido'`, 5 `'borrador'` y 6 `'revertido'`, con 6 snapshots;
  - después de H6b: la cantidad de `'facturado'` igual a la de liquidaciones facturadas en el Excel, todas
    "sin comprobante" y **0** entradas nuevas en `facturasVinculadas`;
  - ninguna que no sea un borrador tiene `numeroInterno` en `null` (RD33);
  - `total` de cada InformeLiq igual al de su `resumenLiq`, documento por documento;
  - **cada documento cierra (RD7):** `total === totalTarifaBase + totalAcompaniante +
    totalKmMonto + totalAdExtra + Σ descuentos[].valor`, en los 2.163, **menos las 6
    revertidas. Sin excepciones desde R27 (RD32):** la vigente que no cierra lleva el renglón de diferencia, y
    una que igual no cierre es un bloqueo al armar y un problema en la verificación. Tolerancia, un centavo: hay
    un total con más de dos decimales (LQPR-0158, 3.180.110,014). **Es la verificación que sostiene RD7.**

    **Las 17 que llevan el renglón, y su diferencia** (total − detalle), en la simulación del 2026-12-26:
    LQCL-0814 127.500; LQCH-0714 −76.000; LQCH-0252 −111.320; LQCH-0253 −89.760; LQCL-0114 105.000 (tiene la
    operación que no existe); LQCL-0188 −148.017,12; LQPR-0160 44.100; LQCH-0531 −117.000; LQPR-0209 50.935,50;
    LQCL-0623 −954.750; LQCL-0116 62.000; LQCL-0050 −40.000; LQPR-0158 51.933; LQCL-0249 −4.748.000;
    LQCL-0175 −9.217,12; LQPR-0202 50.935,50; LQCH-0063 −35.000.

    **Ninguna es de las 16 que M4-2 encontró sin cerrar.** Aquéllas no cerraban con sus subtotales viejos y
    cierran con los nuevos: las 14 sin renglones por las partes que H5 corrigió (RD29), y LQCH-0140 y LQCH-0509
    restando. Estas 17 cerraban con los suyos y no cierran contra las operaciones de hoy.

    **De dónde sale cada una:** en la lista `diferencias` del informe descargable. Compara el importe de cada
    operación con el de su fila de `infOpLiq*`, que es con el que se liquidó, y dice cuánto queda explicado. No
    cambia lo que se escribe ni bloquea. **`infOpLiq*` no está entre las colecciones que viajan (RD1):** está
    en este ensayo porque corre sobre la copia completa. Desde `base-ensayos` y en el corte no va a estar; H6 lo
    avisa y la lista queda sin explicar.

    **Las 6 revertidas de A15 (R10)** tienen cero InformeOp, así que sus subtotales no se comparan contra
    ninguno. Su `valores` se copia de `resumenLiq`, y lo que se verifica en ellas es eso, el snapshot con una
    copia por operación, `informesOp` vacío y `cantidadOperaciones` igual a la cantidad de copias (R12).

    **El renglón no es una diferencia con el Excel.** Es una inconsistencia interna de la app vieja. El ajuste
    de partida del corte (4.13) reconcilia **saldos** y no lo toca: el `total` se copia como se facturó;
  - **274** renglones en **241** liquidaciones, con el mismo `concepto` que en `resumenLiq` y
    el mismo `valor`, invertido en las que cerraban restando. Aparte, los 17 renglones de RD32;
  - los numeradores en **LQCH 1069, LQCL 919 y LQPR 243** (M2-8);
  - Σ `total` por tipo igual a la de `resumenLiq`, calculada sobre la misma copia. **Medida
    (M10-F, R14):** **3.254.212.400,31** sobre los 2.158: cliente 1.962.697.644,75 en 871,
    chofer 1.001.385.970,46 en 1.049 y proveedor 290.128.785,10 en 238, con las 2 anuladas
    incluidas (1.887.940,00). La suma de `informesLiq` tiene que dar eso, con el mismo
    criterio sobre las anuladas;
  - ningún `'emitido'` o `'facturado'` sin `estadoFinanciero` o con uno distinto de
    `estadoFinancieroDe(valoresFinancieros)`.
- **Detalle:**
  - `modulo-facturacion`, checklist de Facturación;
  - `modulo-finanzas`, checklist, punto 3;
  - `migracion-vantruck`, "Checklist — … editarInformeOp", puntos 2 y 3.

### 4.11 Recálculo de `resumenesOp`, y comisiones de venta

- **Qué:** dos cosas independientes, en cualquier orden:
  - `resumenesOp` (Reportes), con el **Recálculo de resúmenes**, desde las operaciones migradas;
  - `comisionesVenta` y `liquidacionesVenta` (Vendedores), con **H10**, desde `informesVenta` y `resumenVenta` (RD34).

  **El Recálculo de comisiones no se ejecuta.** Sólo se simula, en V6.
- **Depende de:** 4.8, con todas las operaciones ya traducidas. En los resúmenes, una operación sin
  `valoresNuevos` o sin `tarifaAplicada` (y que no sea eventual) es un error del aporte y **bloquea la
  ejecución**. Por eso las referencias de RD4 son obligatorias en 4.8. H10 depende también de 4.3 (vendedores y
  asignaciones). **Lo necesita:** 4.14.
- **Ejecuta:** `/migracion` → Recálculo de resúmenes (rol dev y el id del proyecto escrito; primero, simular un
  rango) y H10.
- **Antes de H10, sobre la copia actual: hecho (R30).** En una pasada desde cero, con H0 de R29 y las 27
  colecciones, no hace falta ninguno de los dos:
  1. desplegar `firestore.rules` al destino (1.9);
  2. crear a mano la correspondencia de los vendedores: H0 corrió antes de R29 y, después de H5, no se puede repetir.
     - En la consola del destino, bajo `Vantruck/datos/_backup_mapeoIds`, un documento con id `vendedores` y un
       solo campo, `entradas`, de tipo mapa.
     - Una entrada por cada uno de los 3 vendedores: la clave es su `idVendedor` viejo y el valor, de tipo
       texto, su id de documento.
     - H1 conservó el id de documento y sacó el `idVendedor`. **El par sale de `base-ensayos`,** que es anterior a
       H1; a producción no se entra, ni a leer. Lo hace Nico, en Cloud Shell. **Probado el 2026-12-26: funcionó tal
       como está escrito.**

       a. crear una base temporal en el destino:

          ```
          gcloud firestore databases create --database=consulta-vendedores --location=southamerica-east1 --type=firestore-native --project vantruck-logistics
          ```

       b. importar en ella sólo `vendedores`:

          ```
          gcloud firestore import gs://vantruck-logistics-firestore-backups/base-ensayos --collection-ids=vendedores --database=consulta-vendedores --project vantruck-logistics
          ```

          El import puede seguir diciendo `PROCESSING` aunque ya haya terminado.

          **⚠ El import lleva siempre `--database=consulta-vendedores`.** Sin ese parámetro escribe en `(default)` y
          pisa los vendedores ya migrados por H1.

       c. en la consola del destino, elegir la base `consulta-vendedores` y anotar, de los 3 documentos de
          `Vantruck/datos/vendedores`, su id y su `idVendedor`;

       d. crear `_backup_mapeoIds/vendedores` en la base `(default)`, como está escrito arriba;

       e. borrar la base temporal:

          ```
          gcloud firestore databases delete --database=consulta-vendedores --project vantruck-logistics
          ```
     - `punto-control-comisiones` ya lo incluye. Si se vuelve a un punto de control anterior a ése, hay que crearlo
       de nuevo: ninguno lo tiene.
- **Qué escribe H10:**
  - **una comisión por `informesVenta`,** con el id que usa la app (`<operación>_<vendedor>`) y la base registrada.
    La que está en un resumen lleva el porcentaje de ese resumen y queda liquidada; las demás, el de la asignación
    de hoy, y quedan pendientes;
  - **una liquidación por `resumenVenta`,** `'pagada'`, con el total copiado, id `mig_liqventa_<id>` y número
    `LVEN-0001` y `LVEN-0002`, por período. El numerador `LVEN` queda en 2;
  - **`cliente.comisiones` en las operaciones:** lo registrado, en las que tienen comisión; `[]` en las cerradas que
    nunca la tuvieron y cuyo cliente hoy tiene vendedor (el informe descargable las lista); las asignaciones de
    hoy, en las abiertas. Las demás no se tocan.
- **H10 bloquea sin escribir si:**
  - falta el mapeo de ids o el de vendedores, falta `informesVenta` o `resumenVenta`, o alguna operación está en la
    forma vieja;
  - hay comisiones que H10 no escribiría, liquidaciones de venta que no son de la migración, o un numerador `LVEN`
    distinto del que va a escribir. **Mientras no se haya hecho 4.11, no liquidar comisiones en el destino;**
  - una comisión no se puede leer, está repetida o está en dos resúmenes, o no tiene un porcentaje válido;
  - el total de un resumen no es la suma de sus comisiones.
- **Lo que la app vieja guardaba, visto en su código (`main`):**
  - `periodo.mes` va de 1 a 12;
  - el resumen se creaba con el botón de pagar, y su `fecha` es la de ese día (en UTC). Es la que lleva la
    liquidación como emisión y como pago;
  - al editar el importe de una operación se actualizaba un solo `informesVenta`, y nunca el resumen ya hecho. Por
    eso la base registrada puede no ser el `aCobrar`: H10 avisa cuáles.
- **Resultado sobre la copia (2026-12-26): terminados los dos,** primero el Recálculo de resúmenes y después H10. Las
  cifras son de la copia del 2026-12-21: **en el corte cambian.**
  - **Recálculo de resúmenes,** de 2025-01 a 2026-12: 9.219 operaciones, 5.227 de 2025 y 3.992 cerradas de 2026. Los
    totales de 2025 coinciden con la suma de sus partes, en cliente y en chofer.
  - **H10,** corrida `H10_2026-12-26T22-21-51-446Z`: 369 escrituras en 2 lotes, sin bloqueos, sin avisos y sin
    problemas en la verificación. Las pruebas manuales en la app dieron bien.
    - 93 comisiones: 22 liquidadas y 71 pendientes;
    - monto 2.884.953: 671.850 liquidado y 2.213.103 pendiente;
    - 2 liquidaciones pagadas por 671.850, el mismo importe que las comisiones liquidadas;
    - 0 comisiones con una base distinta del `aCobrar`;
    - operaciones: 93 con su comisión, 180 en `[]`, 0 abiertas con vendedor y 8.949 sin tocar. Suman 9.222.
- **Punto de control después de 4.11 (RD15):**
  `gs://vantruck-logistics-firestore-backups/punto-control-comisiones`, **120.570 documentos**, `SUCCESSFUL`. Es la base
  entera, después del Recálculo de resúmenes y de H10, y desde ahí se sigue con 4.12.
- **Dura:** unos minutos el Recálculo de resúmenes; ninguno de los dos se cronometró. La cifra de "≈90 minutos, tandas de 100" no es de esta herramienta:
  coincide con la medición de `TAMANIO_TANDA` del recálculo **por vigencia** (C6). El Recálculo
  de `resumenesOp` lee por meses y escribe en lotes de 500, sin tandas de 100. **La duración
  real la mide el ensayo (3.3).**
- **Vuelta atrás:** los dos se vuelven a ejecutar. O vaciar el destino (1.1b) e importar
  `punto-control-liquidaciones` (4.10). **Repetir H10 pisa lo que se haya hecho en la app** con las comisiones
  migradas: un pago revertido, una liquidación anulada o el importe editado de una operación con comisión.
- **Verificación:**
  - la re-simulación de los resúmenes da **0 diferencias**. Corrida el 2026-12-26, después de H10: 9.222 operaciones
    leídas, 3 abiertas excluidas, 9.219 sumadas, 1.270 resúmenes iguales y 0 diferencias. H8 la repite (4.14, V6);
  - en cada resumen, las partes de cada lado (tarifa base, km, acompañante y adicional extra) suman su
    total (RD28, RD29). La re-simulación no
    lo ve, porque compara el resumen contra la misma cuenta;
  - los Reportes muestran meses con datos desde 2025-01;
  - H10: **93** comisiones y **2** liquidaciones sobre la copia del 2026-12-21; en el corte, tantas como
    `informesVenta` y `resumenVenta` haya. La herramienta relee lo escrito y comprueba que cada
    línea tenga su comisión y al revés, que el saldo sea monto menos liquidado y que las operaciones no hayan
    cambiado en nada más;
  - la simulación del Recálculo de comisiones no completa ninguna operación y no crea ninguna comisión. Las únicas
    diferencias posibles son las de base registrada distinta (V6): sobre la copia, 0.
- **Detalle:** `modulo-reportes`, "Recálculo" y checklist de Reportes; `modulo-vendedores`, checklist.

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
- **Depende de:** 4.10 (el estado de las liquidaciones, RD6: sólo las que entran en
  `'facturado'` pueden recibir un ajuste) y 4.12. **Lo necesita:** 4.14.
- **Ejecuta:** herramienta de `/migracion` (no existe), que pasa por
  `MovimientoFinService.registrarAjuste` o reproduce su guarda (`validarDocumentoImputable`). El
  motivo `'apertura'` no se elige en la UI.
- **Dura:** sin medir.
- **Vuelta atrás:** 🟧 un AJ imputado sólo se quita anulándolo, y sólo si el informe sigue en
  `'facturado'`. **Un ajuste imputado sobre un informe que no esté en `'facturado'` nace
  atrapado y no lo quita ningún camino existente.** Además, la numeración `AJ-` consumida no
  vuelve. **Un error obliga a** vaciar el destino (1.1b), importar `punto-control-comisiones` (4.11) y rehacer 4.12,
  que ese punto de control no incluye. En el corte, el punto de control es el de ese día: exportarlo al terminar 4.11.
  **⚠ Sin probar (R33):** nunca se restauró un punto de control completo.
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

Todas, en este orden, **y al final H8 (V1) otra vez,** como último control antes del switch (R33). Cualquiera que falle
detiene el switch, salvo V13, que es una consulta al usuario (R34).

| # | Verificación | Número esperado | Fuente | La cubre |
|---|---|---|---|---|
| V1 | Correr el verificador del modelo nuevo (H8) sobre el destino. **No `herramientas/mediciones`** (corregido en R13): lee campos del modelo viejo, y sobre el destino migrado no mide lo que importa | ningún control con error; los avisos, mirados. Las dos veces: al empezar y al final, después de V12 | este runbook, H8 | H8, todos los grupos |
| V2 | Choferes: `contratacion` igual que en la copia | 118 de 118 | "Chequeo del día del corte", 1 | No H8: la contratación original no está en el destino. La verificó H1 al terminar (4.3) |
| V3 | Abiertas: `op.chofer.id` resuelve | 3 de 3 (derivado) | "Chequeo del día del corte", 2 | H8, `referencias.operaciones`: todas las operaciones, no sólo las abiertas |
| V4 | Validación del lote sobre las abiertas | 0 `valoresDesfasados` | "Chequeo del día del corte", 3; "Restricción — operaciones abiertas…" | H8, `operaciones.abiertas` |
| V5 | InformeOp: `tarifaAplicada` igual a la de la operación | todos los no anulados | checklist de vigencia, 2 | H8, `informesOp.estado`: también el estado y el bloqueo |
| V6 | Re-simulación de resúmenes y de comisiones. Las dos se simulan; la de comisiones no se ejecuta nunca (RD34) | 0 diferencias. En comisiones, salvo las de `conOtraBase` de H10, que dan distinto en base, monto y saldo a propósito (0 sobre la copia del 2026-12-21). La de resúmenes, corrida el 2026-12-26: 0 diferencias (4.11) | 4.11 | H8, `reportes.recalculo`, `comisiones.recalculo` y `comisiones.saldos` |
| V7 | `informesLiq` con `estadoFinanciero` consistente | 0 inconsistentes | checklist editarInformeOp, 3 | H8, `liquidaciones.financiero` |
| V8 | AJ de apertura sobre informes en `'facturado'` | 0 fuera de `'facturado'` | "Restricción — saldos de apertura" | H8, `finanzas.ajustes` |
| V9 | Saldos por entidad contra el Excel | 0 diferencias | 4.13 | No H8: necesita el Excel |
| V10 | Tableros: toda operación con su item | 0 sin item | 4.8b | H8, `operaciones.tableros` |
| V11 | Cada rol entra y ve lo suyo, con usuarios de prueba. El procedimiento está abajo | `admin`, `user` y `demo`: 3 de 3; después, Auth y `/users` otra vez en 5 | 1.10 | Manual |
| V12 | Dar de baja, restaurar, editar y volver a cerrar una operación migrada, y dejarla como estaba. El procedimiento está abajo | sin error; los importes y los Reportes, iguales a los del principio | 4.8b | Manual, y después H8 |
| V13 | Las operaciones con la patente AAA111: revisar en el informe de H5 a qué vehículo quedaron enlazadas. **No detiene el switch (R34):** es una consulta al usuario. El detalle está abajo | 4 operaciones revisadas | RD5, C11 | Manual |
| V14 | Ninguna operación no eventual con `tarifaAplicada*` en `null` | 0 | RD4 | H8, `operaciones.eventuales` |

- **Cómo se corre H8 (V1):** `/migracion`, debajo de las herramientas, "H8 — Verificador del modelo nuevo" → Verificar.
  Pide el rol `dev`. En `pf-logistics` no corre.
  - **Se corre dos veces,** con las herramientas de la Fase 4 terminadas: al empezar 4.14, y al final, después de V12. La segunda es el último control antes del switch. También en cada ensayo.
  - **Sin nadie usando la app:** lee cada colección una vez, y un cambio en el medio puede aparecer como una
    diferencia.
  - **"N controles con error": no hay switch.** Un aviso hay que mirarlo, y no lo detiene.
  - **Un control que no pudo mirar da error, no verde:** si no se pudo leer una colección, si está vacía y no tendría
    que estarlo, o si el control falló. Pueden estar vacías `movimientosFin`, `papeleraEventos`, `objetosEliminados`,
    `registroLog` e `informesLiqSnapshots`.
  - La pantalla muestra 10 problemas por control, y el informe descargable los lleva todos. **Tiene datos del cliente:
    no va al repositorio.**
- **Avisos que se esperan sobre la copia del 2026-12-21:**
  - `liquidaciones.numerosRepetidos`: los pares que heredó de la app vieja (A15);
  - `tarifas.vigencia`: las operaciones anteriores al inicio de su versión (RD24). La primera línea da el total, y
    después va una por versión, con la operación más alejada;
  - `tarifas.reemplazadas`: **recién migrado se espera 0.** Si aparece alguna, mirarla: H5 no debería dejar ninguna,
    salvo que la Personalizada vigente no tuviera su sección y categoría y se haya usado la registrada. Con la app en
    uso es normal: cargar una versión que rige desde antes de operaciones ya hechas las deja así hasta que se
    recalculan ("Operaciones desalineadas");
  - los que dejen las pruebas hechas en la app. Lo que se dio de baja está en la papelera y da aviso. **Un vehículo
    quitado al editar la ficha de un chofer o de un proveedor no pasa por la papelera:** da aviso si su baja está en el
    registro de actividad, y error si la hizo el rol `dev`, que el registro no anota.
- **Primera corrida, 2026-12-26, sobre la copia:** 41 controles, 0 errores, 2 avisos, 13,6 segundos. Fue antes de
  separar `tarifas.reemplazadas`: desde R32 son 42 controles. Los avisos:
  - `liquidaciones.numerosRepetidos`: LQCH-0670 y LQCH-0672, cada uno con una emitida y una revertida (A15);
  - `tarifas.vigencia`: 439 referencias (238 de cliente y 201 de chofer) en 262 operaciones, **todas anteriores al
    inicio de su versión**: 387 hasta 7 días, 51 entre 8 y 30, y 1 a 131 días (la consulta 4 de "Con el usuario", en
    la Fase 5). No son las 268 de 4.8: aquellas se midieron sobre los datos viejos y sólo donde había un `idTarifa`
    registrado.
- **Con 42 controles, 2026-12-27, sobre la copia:** antes y después de V12. Las dos veces, 0 errores y los mismos 2
  avisos, con `tarifas.reemplazadas` en 0. Tardó 14,4 y 8,6 segundos.
- **Cómo se hace V11.** Con usuarios de prueba, porque nadie tiene las claves de los usuarios reales: ellos entran con
  la suya recién en el switch (4.15).
  1. En el sitio publicado, desde Usuarios, crear tres: uno `admin`, uno `user` y uno `demo`. Guardar el link de cada
     uno: con él se le pone la contraseña.
  2. Entrar con cada uno y comprobar que ve sólo lo suyo.
  3. Eliminar los tres desde Usuarios.
  4. Comprobar que Auth y `/users` volvieron a **5**.

  De paso prueba el alta y la baja de usuarios.
- **V11, hecha sobre la copia el 2026-12-27 (R34):** cada rol vio sólo lo suyo, y Auth y `/users` volvieron a 5.
- **Cómo se hace V12.** Con una operación **cerrada sin liquidar**: así se prueban a la vez los InformeOp, los
  resúmenes, el tablero y que el cierre no cambie los importes. Elegirla sin proforma, no eventual y de un cliente sin
  vendedor.
  1. Anotar sus importes de los dos lados y los Reportes de su mes.
  2. Darla de baja desde Liquidación.
  3. Restaurarla desde la papelera: vuelve abierta.
  4. Editarla dos veces: un cambio, y volverlo atrás.
  5. Cerrarla.
  6. Comparar los importes y los Reportes con los del paso 1: tienen que ser los mismos.
  7. Correr H8 de nuevo (V1).

  **Queda, y es lo esperado:** 2 InformeOp anulados y 1 evento de papelera.
- **V12, hecha sobre la copia el 2026-12-27 (R33):** los importes y los Reportes volvieron a ser los del principio.
  **En el corte se repite.**
- **V13, revisada el 2026-12-27 con el informe de H5 (R34).** Las operaciones con la patente AAA111 no son una, son
  **4: la 6215, la 6245, la 6346 y la 9112.** Las 4 quedaron en el mismo vehículo, por marca, modelo y `catOrden`.
  - La ambigua es la que tenía los dos vehículos en su propio arreglo congelado. **Por la fecha sería la 9112: es una
    deducción,** el informe no lo dice.
  - Cuál de los dos se usó, y las patentes reales, los sabe el usuario: es la consulta 5 de "Con el usuario", en la
    Fase 5.
- **H8 crece con H6b y con H7:** los controles de las facturas y los de la apertura de saldos se agregan con ellas.

- **Ejecuta:** Nico y el verificador del modelo nuevo (H8).
- **Dura:** sin medir. H8 sola, entre 8,6 y 14,4 segundos por corrida sobre la copia; las manuales no se cronometraron.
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
- **Verificación:** cada usuario real entra con su contraseña de siempre (hasta acá sólo se probó la del `dev`, 1.10 y
  V11); el usuario carga una operación y la ve en el tablero.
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

### Con el usuario, en los primeros días después del switch

No es un paso: son cinco cosas para hacer con el usuario apenas empiece a cargar en la app nueva (R21; la 3, de
R24; la 4, de R32, y la 5, de R34).

1. **Convertir a modo `'km'` una Personalizada.** Es la que en la app vieja se armó con base 0 y sólo el
   adicional por km (`idTarifa` 179388630490953). Migrada como está calcula lo mismo. La conversión es una
   versión nueva, y la carga el usuario.
2. **Avisarle qué entidades tienen una Especial parcial,** por categorías o porque vale con un solo cliente.
   Fuera de esos casos la app nueva no deja cargar la operación hasta que habilite la General para la
   entidad o la cargue como eventual. La vieja la cargaba igual. La lista, con el motivo de cada una, sale
   del informe de H4 (`entidadesConEspecialParcial`).
3. **Mirar la operación `FIvHThdT54yUE1uwfvCY`,** que está sin liquidar del lado chofer. Tiene 113.190 a pagar, y
   el 70 % de su tarifa son 161.700: el multiplicador parece aplicado dos veces. Se migra con el importe que
   figura, y protegido (RD29, RD30): si está mal, se corrige a mano antes de liquidarla.
4. **Preguntarle por la fecha de la operación `4MMhTA9wOpbcKxnTwMuV`.** Es del 2026-05-10 y usa una Especial que
   empieza el 2026-09-18, 131 días después. Las demás de esa versión son de septiembre. ¿La fecha está bien?
5. **Preguntarle por los dos vehículos con la patente AAA111** (V13 de 4.14). Son del mismo chofer, y AAA111 parece una
   patente de relleno.
   - ¿Cuál de los dos usó en la operación ambigua? Por la fecha sería la 9112, pero es una deducción. Las otras con
     esa patente son la 6215, la 6245 y la 6346, y las 4 quedaron en el mismo vehículo. Si no es el correcto, se
     corrige esa operación.
   - ¿Cuáles son las patentes reales? Se corrigen en la ficha del dueño de los vehículos.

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

### 5.1b ➕ La configuración `vantruck` pasa a apuntar al destino

- **Qué:** que `vantruck` deje de significar `pf-logistics`. Un solo commit sobre el `main`
  nuevo:
  - `environment.vantruck.ts` toma el `firebaseConfig` y el `functionsRegion` del environment
    de 1.2, y pierde el comentario que dice que `functionsRegion` queda sin definir hasta
    realinear `pf-logistics` (con RD12 esa realineación no ocurre);
  - el alias `vantruck` de `.firebaserc` pasa a `vantruck-logistics`;
  - la configuración `vantruck` de `angular.json` recibe el budget del inicial (aviso 2 MB,
    error 3 MB), y se decide si la del destino de 1.2 se retira o queda como alias;
  - en CLAUDE.md, la fila `vantruck` de la tabla de "Entornos de build" pasa a
    `vantruck-logistics` y la frase "`vantruck` sin budget hasta la migración" se actualiza;
  - **se borra `guarda-deploy-vantruck.js` y su línea `predeploy:vantruck` de `package.json`**
    (R11). Si queda, es fricción permanente sobre un deploy que para entonces es correcto.
- **Depende de:** 5.1 (el commit va sobre el `main` nuevo). Antes de 4.15 no: hasta el switch
  `vantruck` es producción.
- **Ejecuta:** código, un commit.
- **Dura:** minutos.
- **Vuelta atrás:** revertir el commit.
- **Verificación:** `npm run build:vantruck` compila dentro del budget, y
  `firebase use vantruck` resuelve a `vantruck-logistics`. Nada más apunta a `pf-logistics`:
  `grep -rn pf-logistics src/ .firebaserc angular.json` sólo puede devolver el bloque
  comentado de `environment.ts`. `package.json` no tiene `predeploy:vantruck`.
- **Detalle:** `migracion-vantruck`, "Checklist — … Lazy loading + fechas", punto 2 (budget);
  CLAUDE.md, "Entornos de build". Ver C13.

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
- **Depende de:** 4.15, y saber qué se hace con las facturas que estén en Supabase (M-C4: nada de lo medido en Firestore
  las referencia; qué guarda Supabase no se midió).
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

- **Qué:** borrar del destino las colecciones del modelo viejo que trajo el import de 4.2. Con
  el filtro de RD1 son sólo las que viajaron como insumo:
  - las de tarifas: 7 vigentes, 7 historiales y `tarifasEventuales`;
  - `noOperativo`;
  - `resumenLiq` y `proforma`;
  - `informesVenta` y `resumenVenta` (desde R29);
  - **las `_backup_*` (R14):** `_backup_mapeoIds` y `_backup_bitacora`, de H0 y del ejecutor
    común, `_backup_mapeoTarifas`, de H4, y las de cualquier otra herramienta.

  Con ellas se borran sus mapeos en `firestore.rules`, sus entradas en `LimpiezaDemoService` y
  el código de `/migracion` que las lee (`TarifaMigrationService`,
  `NumeradorService.leerProximoNumeroMovimiento`). Las que no viajaron (`movimientos`,
  `resumenFinanzas`, `resumenOpMensual` y las de
  `legacySoloLectura`) **no existen en el destino**: de ellas sólo hay que limpiar mapeos y
  código.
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

  Con RD1 el import es selectivo, y este paso se achicó a esas 20 colecciones (18 hasta R28).
- **Las otras 7 de las 27 que viajaron no se borran, y no es un olvido:** `choferes`,
  `clientes`, `proveedores`, `vendedores`, `legajos`, `operaciones` y `numeradores`. Son
  colecciones **vivas del modelo nuevo**: tienen el mismo nombre en los dos modelos y la Fase 4
  las migró **en el lugar** (4.3, 4.5, 4.8). Lo que quedó en ellas ya es el dato nuevo, el que
  lee la app. `numeradores` sigue numerando: las liquidaciones nuevas continúan la serie
  LQCH/LQCL/LQPR. Borrarlas "por simetría" con las 20 es borrar la base de datos de producción.
  Este paso borra sólo colecciones cuyo nombre **no existe** en el modelo nuevo.

### 5.6 Primera corrida real del recálculo por vigencia

- **Qué:** la primera vez que se guarde una tarifa en el destino y se use "Operaciones
  desalineadas", mirar el tiempo por operación.
- **Depende de:** 4.15.
- **Ejecuta:** Nico.
- **Dura:** sin medir.
- **Vuelta atrás:** —
- **Verificación:** si una tanda de cerradas pasa de dos minutos, bajar `TAMANIO_TANDA` de 100 a
  50.
- **Qué va a mostrar el panel la primera vez (R7).** El panel se abre por linaje y lista sólo las
  desalineadas: `calcularAlcance` saltea las `'yaAlineada'`. Lo que puede aparecer es el cruce de
  dos conjuntos:
  - las **1.016 vivas** (4.8, "Condición conocida"): `prepararRecalculo` no las excluye, porque
    1.015 tienen un lado libre;
  - las referencias que quedan fuera del intervalo de su versión: las 268 de carga tardía, que
    conservan la registrada (4.8). Hasta R17 se sumaban las 901 posteriores al reemplazo. **Sobre lo migrado son
    439 (H8, 4.14):** las 268 se midieron sobre los datos viejos y sólo donde había un `idTarifa` registrado, y las
    439 incluyen las que no lo tenían (R32).

  **Medido (M5, R7): 235 vivas** tienen una referencia fuera de intervalo en un lado libre, 229
  del lado cliente y 6 del chofer. Es una aproximación, porque se midió sobre los linajes viejos
  y la General nueva los fusiona. **Con RD24 (R18) van a ser muchas menos:** 228 de esas 235 eran
  Personalizadas posteriores a su reemplazo, y ahora quedan alineadas. El número nuevo lo da H5. Las
  liquidadas desalineadas no se recalculan, pero figuran en el mismo panel como excluidas.

  **Si se recalculan, a las protegidas no les cambia la tarifa base (R24, RD30).** El recálculo por vigencia las
  re-apunta a la versión que rige en su fecha y vuelve a calcular los km y el acompañante, pero la base manual
  manda sobre el precio. Es lo que se busca: esos importes ya se acordaron. Para que una tome el precio de la
  tarifa hay que sacarle antes la base manual, en el editor del InformeOp. Las eventuales no tienen referencia y
  no aparecen en el panel.

  **Es ruido cosmético, no un error.** Pero una lista así sin aviso previo se lee como que algo
  salió mal: avisarle a Vantruck antes del corte.

  **Corregido en R7:** R6 nombraba sólo las cerradas sin liquidar (158), y la spec de R7 lo llevó
  a "unas 900". Las parcialmente liquidadas también entran por su lado libre, pero sólo aparecen
  las que además están desalineadas.
- **Detalle:** `migracion-vantruck`, "Checklist — … vigencia de tarifas", punto 4.

---

## Contradicciones y huecos encontrados al ordenar las checklists

Ninguno está resuelto acá. Cada uno dice qué choca y qué paso afecta.

### Contradicciones

- **C1 — El import pisa los `/users` de la Fase 1. RESUELTA por RD1.** La Fase 1 escribe los 5
  `/users` con `role` (1.7), y el orden no es negociable. El import del corte repetía el de la
  Fase 0, que trajo `users` con el mapa viejo de booleanos, y un import pisa los documentos con
  el mismo id. Sin trigger, el claim quedaba bien pero el documento quedaba sin `role`, y los 5
  usuarios caían en `/limbo`. **Con RD1, `users` no sale de producción**, y el mapeo uid → rol se
  captura en 1.0.

- **C2 — `logs` no viaja, pero el import de la Fase 0 fue completo. RESUELTA por RD1.** La
  documentación de Firestore se contradice sobre si se puede importar un subconjunto de un export
  completo. El export del corte lista las 27 colecciones que viajan (`--collection-ids`), así que
  `logs` (55.887 documentos) y `papelera` (364) no salen de producción. La verificación del import
  pasa de 96.697 a **12.484** documentos (4.2; 12.389 hasta R28).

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
  `ResumenOpFactoryService.aporteDeOperacion`. **RESUELTA por RD4:** ninguna queda en `null`, y
  cada operación no eventual apunta a la versión migrada del `idTarifa` que registró (4.8,
  punto 6). **Corregido en R6:** esto se presentaba como trabajo pesado que no estaba contado,
  resolver nivel → linaje → versión vigente a la fecha para las 9.222. Con el id es un mapeo; el
  camino por fecha queda sólo para los lados sin id (1.439 de chofer y 1.357 de cliente, M5-1).

- **C6 — Los ≈90 minutos no son del Recálculo de `resumenesOp`.** La cifra "tandas de 100, ≈90
  minutos para 9.259 operaciones" coincide con la medición de `TAMANIO_TANDA` del **recálculo
  por vigencia** (100 cerradas en unos 50 s: 9.259 / 100 × 50 s ≈ 77 min). El Recálculo de
  `resumenesOp` (`RecalculoResumenesService`) trabaja de otra forma: lee por rango de meses, suma
  en memoria y escribe en lotes de 500. No tiene tandas de 100 ni una transacción por operación.
  **Lo más probable es que tarde bastante menos.** **La duración de 4.11 no está medida, y la
  mide el ensayo (3.3).** Desde R2, la tabla y el paso 4.11 no llevan esa
  cifra. **Corrido el 2026-12-26 (R30):** tardó unos minutos, sin cronometrar.

- **C7 — La General vieja son tres linajes; la nueva es uno. CORREGIDA en R2: la fusión reduce
  las versiones, no las multiplica.** El modelo viejo tiene `tarifasGralChofer`,
  `tarifasGralCliente` y `tarifasGralProveedor`, cada una con su historial (9, 10 y 6 versiones
  por familia, M2-2) y fechas distintas. En el modelo nuevo, la General es **una sola** tarifa,
  con `aCobrar`, `aPagar` y `aPagarProveedor` por categoría, singleton y con un solo linaje. La
  General fusionada lleva una versión por cada fecha en que cambió algún lado, con los otros dos
  tomados de la versión que regía ese día. **La primera pasada lo planteaba como un aumento de
  versiones ("hasta 25"), y es al revés:**
  - los aumentos de clientes y de choferes fueron simultáneos en tres ocasiones, y cada una
    produce **una** versión fusionada, no dos;
  - los dos de proveedores caen a 3 y a 15 días de distancia, con sobra para la guarda;
  - la colisión del mismo día que M2-2 encuentra **dentro** de la General de cliente (1 salto
    nulo) también la absorbe la fusión: por fecha queda una sola versión fusionada, con el valor
    que regía al final de ese día.

  **Corregido en R3, sobre cuántas versiones son:** la segunda pasada citaba "ocho eventos de
  versión se vuelven unas cinco versiones" como si fuera un conteo. No lo era: era una
  ilustración armada con dos ejemplos. **El número real de eventos es 25** (M2-2: 9, 10 y 6
  documentos de versión por familia, desde 2025-01). La conclusión no cambia: la fusión reduce
  las versiones donde los aumentos fueron simultáneos. Lo que no se puede afirmar de antemano es
  a cuántas versiones baja ni que **todas** caigan en días distintos de la anterior. **Resuelta en
  R18:** la fusión la hace H4 (4.7), con una versión por fecha, y su informe lista cada una.

- **C8 — La guarda de fecha estricta contra las versiones del mismo día, dentro de una familia.
  Se acomoda por RD3.** Esto es distinto de la fusión de la General (C7). Una versión nueva rige
  desde el día siguiente a la cabeza, sin excepciones. Las colisiones que siguen abiertas son las
  de **una misma familia y una misma entidad**:
  - `historialTarifasPersCliente`: 5 saltos nulos en la familia;
  - `tarifasEspProveedor`: 2 saltos nulos en la familia (uno es el de las dos vigentes
    duplicadas).

  Esas versiones no se pueden cargar tal cual. **Por RD3, los linajes históricos se acomodan.**
  **Corregido en R6:** con el `vigenciaDesde` derivado de `idTarifa` las colisiones reales son 4
  (una de la General de cliente, dos de la Especial de proveedor y una de la Personalizada); las
  otras de la Personalizada eran el artefacto de la `fecha` de reemplazo. **R20 sumó una quinta,** en la
  General de chofer. En las 5 se carga la posterior por `idTarifa` y se descarta la anterior, sin correr
  fechas, y ninguna operación referencia una de las 4 primeras (4.7, M5-2). No cambia ningún valor de ninguna operación, porque los
  valores viajan congelados, y la `tarifaAplicada*` sale de RD24 (4.8).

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
  anteriores al corte" de la skill, que planteaba sólo los impagos. **RESUELTA por RD6:** las que
  el Excel da como facturadas entran como `'facturado'` "sin comprobante" y el resto como
  `'emitido'`. Las que quedan en `'emitido'` siguen apareciendo como abiertas. Dónde aterriza el
  ajuste de apertura sigue abierto (A2).

- **C11 — Corregir AAA111 en producción no arregla la operación.** La Fase 2 incluye "la
  operación ambigua de las dos AAA111". Lo que la produce es un chofer con el mismo dominio dos
  veces en su `vehiculo[]` (A3). Corregir al chofer en producción arregla al chofer y a sus
  vehículos explotados, pero **la operación resuelve contra su propio `op.chofer.vehiculo[]`
  congelado**, que sigue teniendo las dos entradas. Lo que la resuelve es la decisión "primera
  coincidencia", no la limpieza. M2-6 va a seguir dando 1 ambigua. **RESUELTA por RD5:** sale de la
  Fase 2 y queda como V13 de 4.14, sobre esa única operación en el destino. V13 la revisó en R34: queda como
  consulta al usuario.

- **C12 — "Desde la app" no está verificado para toda la Fase 2.** La spec dice que la limpieza
  la hace Nico desde la app, como usuario. Nadie verificó que la app de `main` permita:
  - ~~editar el `numeroInterno` de una liquidación emitida (2.3)~~ (retirado en R27);
  - reordenar o borrar una versión del historial de tarifas (2.4). Ese historial lo escribe la
    propia app al reemplazar una tarifa;
  - quitar una vigente duplicada de una Especial de proveedor (2.2).

  Si no se puede, los dos que quedan pasan a ser consola en producción (otra decisión) o tratamiento en la
  herramienta de 4.7 / 4.10, que no toca producción.

- **C13 — Las deudas de `pf-logistics` cambian de forma con el proyecto nuevo.** La skill
  plantea dos deudas sobre `pf-logistics`:
  - realinear la región de las funciones (delete + recreate, un corte real);
  - verificar su bucket.

  Con el proyecto nuevo, la primera **desaparece** (las funciones nacen en `southamerica-east1`)
  y la segunda pasa al bucket del destino (1.4). Pero `environment.vantruck.ts` apunta a
  `pf-logistics` y no declara `functionsRegion`: hace falta la configuración del destino (1.2),
  que ninguna checklist pedía, y el día del switch hay que repuntar la configuración `vantruck`
  (5.1b, agregado en R9: no estaba en ningún paso). La skill además decía "Estrategia de migración — sin decidir",
  cuando la decisión ya estaba tomada. **Corregido en R8:** RD12, y la skill ya dice la
  estrategia decidida.

- **C15 — Las herramientas de migración existentes no sirven tal como están.** Los servicios de
  `servicios/migracion/` se escribieron para la migración de demo:
  - tienen nombres de backup fijos con fecha (`_backup_choferes_20260531`,
    `_backup_clientes_20260606`, `_backup_proveedores_20260603`);
  - resuelven chofer ↔ proveedor y entidad ↔ entidad **por CUIT**.

  En la copia, el CUIT no es una clave confiable: hay **2 CUIT repetidos entre choferes (4
  documentos)** y **22 CUIT presentes en más de una colección**, 19 de ellos entre choferes y
  proveedores (M2-7). Y no hace falta (ver "Lo que las mediciones corrigieron", M-C1). Hay que
  reescribirlas o adaptarlas en un frente propio. **Para 4.3, hecho en R15:** H1 no las usa.

- **C16 — El mapa de clientes de Vendedores tiene que ir dentro de 4.3, antes de migrar
  clientes.** La secuencia pone vendedores al final de 4.3. Pero la checklist de Vendedores pide
  armar el mapa `idCliente viejo → id de documento` **antes** de que la migración de clientes lo
  descarte. Quedó como orden interno de 4.3.

- ~~**C18 — "2 vigentes" contra "23 activas" en `noOperativo`.**~~ **Ya no está abierta (R17): RD22.**
  "Vigente" (por fecha) y "activa" (por bandera) no son lo mismo: de los **74** documentos, **23**
  tienen `activa: true`, y de ésas sólo 2 siguen vigentes. Se cargan esas 2 a mano (4.6).

### Huecos: pasos que ninguna checklist tenía

- **HU1 (H1 hasta R12) — Crear el destino y desplegar la app.** Ninguna checklist pide crear el proyecto (1.1),
  configurar la app para él (1.2) ni desplegarla y probarla (1.10). Todas suponían un deploy
  sobre `pf-logistics`. Agregados.

- **C4 — Los tableros de asignaciones (4.8b).** `editarOperacion`, `bajaOperacion`,
  `bajaOperacionCerrada` y `restaurarOperacion` exigen el tablero de la fecha (`restaurar`, además,
  el item de la operación). Ninguna checklist ni la spec dicen cómo se crean los tableros
  para las fechas migradas. `tableroDiario` (401 documentos) es la colección vieja, sin mapeo al
  modelo nuevo. **Sin este paso, ninguna operación migrada se edita, se da de baja ni se
  restaura.** Agregado como 4.8b. **En R2:** el alcance está decidido (RD2: un tablero por cada
  fecha, construido desde las operaciones en la pasada de 4.8; `tableroDiario` no viaja). V1
  confirmó que el camino de Liquidación no toca `asignaciones`, y V2, que el item se reconstruye
  entero desde la operación migrada (4.8b). La construyó H5 (R22).

- **HU2 (H2 hasta R12) — La traducción del estado de la operación.** La checklist de Tarifas, paso 6, describe la
  migración de operaciones sólo por sus campos de tarifa. No dice cómo se traducen los estados
  viejos (`facturada`, `facCliente`, `facChofer`, `proformaCh`…) a los tres ejes de `EstadoOp`,
  ni que hay que poner `resumenProcesado: true` en las cerradas. La tabla de 4.8 propuso la
  traducción a partir de los invariantes. **Cerrado: RD27 (R22) la confirmó.**

- **HU3 (H3 hasta R12) — La suma de control de las liquidaciones.** Para verificar 4.10 hace
  falta Σ `total` por tipo de `resumenLiq` sobre todos los documentos. M3-2 la mide sólo sobre los
  1.067 que tienen `valoresFinancieros`. **M10-F la agrega (R13)**, por tipo y por estado, sobre
  los 2.158. **Corrida en R14:** 3.254.212.400,31 (cliente 1.962.697.644,75 en 871, chofer
  1.001.385.970,46 en 1.049 y proveedor 290.128.785,10 en 238), con las 2 anuladas incluidas
  (1.887.940,00). Está en la verificación de 4.10.

---

## Infidelidades de snapshot introducidas a propósito

La regla del proyecto es "snapshot + ID": un registro histórico congela los datos de exhibición
del día en que se creó (CLAUDE.md, "Snapshot + ID para registros históricos"). La migración se
aparta de esa regla en algunos puntos, porque no hay fuente histórica o porque se eligió otra
cosa. Ésta es la lista completa de esos apartamientos. **Un apartamiento que no esté acá es un
error de la herramienta, no una decisión.** Para sumar uno, se agrega con su paso y su motivo.

| # | Dónde | Qué guarda | Qué guardaría un snapshot fiel | Por qué | Paso |
|---|---|---|---|---|---|
| I1 | `RefProveedor` de la operación de chofer de proveedor, y `ref.asignadoA` del item del tablero | la razón social **actual** del proveedor migrado | la del día de la operación | la operación vieja no tiene `proveedor` en el primer nivel, sólo `chofer.idProveedor` numérico: no hay de dónde sacar la del día (RD8) | 4.8 punto 7, 4.8b |
| I2 | La categoría en **todos** los documentos migrados: `Vehiculo`, `Operacion.vehiculo` y `AsignacionItem.ref` | `catOrden` intacto y el `nombre` **normalizado**, tomado de la tarifa por ese `catOrden` | el nombre crudo tipeado (32 variantes para 7 categorías) | es sólo la etiqueta: `catOrden`, la identidad de la categoría, no cambia en ningún caso. Con los tres lugares normalizados, el mismo vehículo tiene un solo nombre en todos los documentos del mismo día. **El nombre crudo queda en `pf-logistics`**, con el resto del detalle histórico (RD9) | 4.3, 4.8 punto 3, 4.8b |
| I3 | `timestamp` del tablero | la **fecha de la operación**, como medianoche de Argentina | el instante en que se armó el tablero | no hay fuente: `tableroDiario` no viaja (RD1). Entre las dos falsedades posibles, ésta es la más cercana. Estampar "ahora" diría que 543 tableros se tocaron el mismo día, y no se sabe qué lee el `timestamp` (RD8) | 4.8b |
| I5 | `periodo.tramo` de las 61 liquidaciones con `periodo` "quincena" | `'1q'` o `'2q'` según las fechas de sus operaciones (25 y 34), y `'mes'` en las 2 que cruzan | el tramo que declaró quien la emitió | el valor guardado no dice qué quincena, y el tramo es obligatorio en el modelo nuevo; las fechas de las operaciones son la única fuente (RD18) | 4.10 |
| I4 | `op.vehiculo` de la operación ambigua de las dos AAA111 | el vehículo de la **primera coincidencia** por dominio | el vehículo realmente usado | el snapshot viejo no tiene id de vehículo; con dos candidatos, no hay cómo elegir sin mirar. Se revisó en V13 (R34) y queda como consulta al usuario: si no es el correcto se corrige, así que puede dejar de ser infidelidad | 4.8 punto 3, V13 de 4.14 |
| I6 | `fecha` del registro de cada eventual (`registrosOpEventuales`) | la fecha de la **operación** | la del cierre, que es la que guarda el modelo nuevo | la operación vieja no guarda cuándo se cerró (RD19, R22) | 4.8 |
| I7 | El multiplicador y las partes (`tarifaBase`, `kmAdicional`, `acompValor`, `adExtraValor`) de los lados que no explicaban su total | los **corregidos** para que lo expliquen | los que guardó la app vieja | el total es lo que se cobró o se pagó. Con las partes viejas, los lectores del modelo nuevo darían otro importe (RD29). Los valores de antes quedan en la lista `corregidas` del informe de H5 | 4.8 punto 5 |
| I8 | `datosTarifaEventual.<lado>.valor` de una eventual cuyo importe se editó, y su registro en `registrosOpEventuales` | el importe **final** | el valor que se había cargado como eventual | el motor recalcula una eventual desde ese valor y no mira la base manual: con el original, cualquier recálculo pisaría lo que se cobró o se pagó (RD30). El original queda en `pf-logistics` | 4.8 punto 5 |
| I9 | El porcentaje de las comisiones pendientes | el de la asignación de **hoy** | el del día de la operación | `informesVenta` no guarda el porcentaje, y la app vieja lo leía del vendedor al liquidar (RD34) | 4.11 |
| I10 | `op.vehiculo.id` de las operaciones 5142, 5163 y 5197, con la patente AAA000 | el id de un vehículo **de otro dueño** con esa patente: hay 5, y H5 tomó el primero | el id del vehículo del chofer | su chofer no tiene hoy un vehículo con esa patente. Son las 3 "de otro dueño" de M10-B. `dominio`, categoría e importes son los originales: lo que no es real es el enlace a la ficha del vehículo (R34) | 4.8 punto 3 |

No son infidelidades, y por eso no están en la lista:
- `idItem`: el modelo no le pide historia, es una identidad local de la fila;
- `observacion` y `hojaDeRuta` nulos que pasan a `''`: el dato es el mismo, sólo cambia la forma
  vacía;
- los totales de la operación (`aCobrar` y `aPagar`): viajan congelados, que es justamente lo fiel;
- la tarifa base sin multiplicar (RD28): es el mismo importe en la convención del modelo nuevo.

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
  `LegajoMigrationService` convierte una `fechaVto` en milisegundos con `toISOString()`, y que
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
  valor en ningún mes (M3-1, M3-2). **Explicado en R7 (M6):** la clave está en los documentos
  hasta 2026-03 y sale del modelo en 2026-04. No eran datos faltantes, sino una función
  declarada, nunca usada y después retirada. Hay una sola excepción sin explicar: **`cobrado: true` en 43
  liquidaciones de 2025-01 a 2025-03** (A11).

- **M-C6 — `periodo` no es el año-mes: es el tramo (corregido en R13).** La checklist de
  Facturación pide `periodoClave` en los documentos migrados, como si saliera del período de la
  liquidación. El campo `periodo` de `resumenLiq` tiene formas `AAA`, `9° AAAAAAAA` y `AAAAAAAA`
  (M3-4), que no son año-mes: el año-mes sale de `anio` + `mes` o de `fecha`. **Lo que `periodo`
  es** lo declara `interfaces/informe-liq.ts`: `'mes' | '1° quincena' | '2° quincena'`, el
  `PeriodoLiq.tramo` del modelo nuevo (4.10). Hasta R12 decía "`periodo` no es un período" y
  dejaba abierto qué era (A5).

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

- ~~**A1 — La fecha de inicio de la versión más vieja de cada linaje de tarifas.**~~ **Ya no está
  abierta (R6):** el `vigenciaDesde` de toda versión, la más vieja incluida, es el instante de
  su `idTarifa` en hora de Argentina (4.7). Ya no hay nada que derivar.
- **A2 — Dónde aterriza el ajuste de partida de la apertura.** Puede ser sobre un informe real
  en `'facturado'` de cada entidad, o sobre un informe de apertura sintético (el `'saldoInicial'`
  de la checklist de Finanzas, que es código). **Un ajuste imputado sobre un informe que no esté
  en `'facturado'` nace atrapado y no se puede quitar por ningún camino existente.** La apertura
  necesita construir algo, no sólo cargar datos. Con RD6, los candidatos son las liquidaciones
  que entran en `'facturado'` sin comprobante, o un documento sintético. Bloquea 4.13.
- ~~**A3 — Si las operaciones migradas reciben `tarifaAplicada*` o quedan en `null`.**~~ **Ya
  no está abierta: es la decisión RD4.** Cada operación no eventual apunta a la versión migrada
  del `idTarifa` que registró, y por `fecha` sólo si no lo tiene (4.8).
- ~~**A4 — Qué pasa con los 8 legajos huérfanos.**~~ **Ya no está abierta (R14): RD16.** 6 son
  de los choferes borrados que se recrean, y se enganchan; los otros 2 no se migran.
- ~~**A5 — Qué es el campo `periodo` de `resumenLiq`.**~~ **Ya no está abierta (R13):** es el
  tramo (`'mes' | '1° quincena' | '2° quincena'` en `interfaces/informe-liq.ts`), y viaja como
  `PeriodoLiq.tramo`, obligatorio, traducido a `'mes' | '1q' | '2q'` (4.10, M-C6). Lo que queda
  abierto eran las que no traducen directo: A20, cerrada en R14 (RD18).
- ~~**A6 — Qué se hace con las 4 colecciones sin mapeo en `moduloDe()`.**~~ **Ya no está abierta (R29): RD34.**
  `resumenVenta` (2) viaja, tiene mapeo, y sus dos resúmenes entran como liquidaciones pagadas: es también la
  respuesta a la pregunta 4 de la checklist de Vendedores. Las otras tres, `copiaFacturaOpChofer` (231),
  `copiaFacturaOpCliente` (224) y `copiaFacturaOpProveedor` (67), no viajan (RD1): nada las lee y siguen en `pf-logistics`.
- ~~**A7 — Qué proyecto es el destino.**~~ **Ya no está abierta: RD12 (R8).** El destino es
  `vantruck-logistics`, el proyecto donde está la copia. La Fase 1 se hace sobre él, y se vacía
  con 1.1b. Dónde se hace el ensayo quedó decidido en R13: en el mismo destino (RD14).
- ~~**A8 — La ubicación de Firestore del destino.**~~ **Ya no está abierta (R8):**
  `southamerica-east1`, elegida al crear la base en el paso 0 y alineada con las funciones.
  Desde R13, 1.1b no recrea la base (vacía `Vantruck/datos`), así que la ubicación no se vuelve a
  elegir; sólo el respaldo de 1.1b la recrea, con la misma.
- **A9 — Cómo se congela `pf-logistics`,** en 4.1 (que nadie escriba durante el corte) y en 5.2
  (para siempre). Reglas de sólo lectura, quitar usuarios u otra cosa. Cualquiera de esas formas
  es un cambio en producción.
- ~~**A10 — `papelera` (364 documentos).**~~ **Ya no está abierta: RD1.** No viaja, y el
  histórico queda legible en `pf-logistics`, igual que `logs`.
- **A11 — Las 43 liquidaciones con `cobrado: true` de 2025-01 a 2025-03,** en un sistema que no
  registró ningún cobro. No cambia la apertura (la fuente es el Excel), pero conviene saber qué
  marcaba ese campo antes de descartarlo.
- ~~**A12 — La traducción del estado de las operaciones (tabla de 4.8).**~~ **Ya no está abierta: RD27
  (R22).** La tabla quedó confirmada, con las 41 operaciones con `proformaCh` en `cerrada` y
  `proforma.chofer`. Sus 5 `proforma` las arma H6 (4.10).
- ~~**A13 — Los tableros de asignaciones de las fechas migradas (4.8b).**~~ **Ya no está
  abierta: RD2.** Uno por cada fecha, construido desde las operaciones. El detalle que quedaba
  sobre `ref.categoria` (nombre crudo o normalizado) lo cerró RD8 en R3, y RD9 en R4 lo extendió
  a los tres lugares: va la normalizada en todos (I2).
- ~~**A14 — El `total` de los InformeLiq migrados y los renglones de descuento (4.10).**~~
  **Ya no está abierta: RD7 (R3).** Los 274 renglones se migran todos, con el signo del modelo
  nuevo (invertidos donde el `total` cerraba restando, R6), y el `total` cierra como
  subtotales + Σ renglones. Así coincide con los cuatro caminos de
  recálculo que encontró V3. V4 confirmó que la forma lo permite: `DescuentoLiq` es
  `{ concepto, valor }`, se suma con signo y no hay guarda por renglón. El candidato anterior
  (no cargar renglones) quedó descartado por V3. Lo que sostiene la decisión es la
  verificación "cada documento cierra" de 4.10.
- **A15 — 33 operaciones en dos liquidaciones del mismo lado (M7, R7).**
  - **Qué hay:** 31 operaciones de chofer y 2 de cliente, todas en `facturada`. En 3 de ellas,
    una de las dos liquidaciones está anulada; en las otras 30, las dos están emitidas.
  - **Por qué choca con el modelo nuevo:** un InformeOp pertenece a un solo InformeLiq
    (`idInfLiq`), así que 4.9 y 4.10 no pueden reproducir esto tal cual. Una de las dos
    liquidaciones queda sin ese InformeOp, sus subtotales salen menores y **no cierra** en la
    verificación de 4.10.
  - **Qué falta decidir:** si cada caso es una doble liquidación real (pagada o cobrada dos
    veces) o una reliquidación, y a cuál de las dos liquidaciones va el InformeOp. El detalle de
    M7 lista las 33 con su `numeroInterno`.
  - ~~**Bloquea:** el número de excepciones de la verificación de 4.10.~~ Ya no: 4.10 no tiene excepciones (RD32).
  - **Medido en R8 (M8).** Las 33 están en **6 pares de liquidaciones**, siempre de la misma
    entidad.
    - **El valor "en cada liquidación" no existe en el modelo viejo.** `resumenLiq` guarda ids
      y subtotales, y la fila de `infOpLiq*` es una sola por operación, compartida por las dos.
      Se midió en cambio si el subtotal de cada una **incluye** la operación: en **32 de 33**,
      las dos la incluyen. La restante no se puede determinar, porque a su liquidación anterior
      (anulada) le faltan filas. El valor de la fila coincide con el de la operación en las 33.
    - **2 pares, 3 operaciones (1 de chofer y 2 de cliente):** la liquidación anterior está
      **anulada** y la posterior emitida. Entran por el camino de las anuladas: viejo
      `'anulado'` → `'revertido'` (4.10), con el InformeOp en la emitida.
    - **4 pares, 30 operaciones, todas de chofer:** las dos liquidaciones están **emitidas,
      tienen el mismo conjunto de operaciones y el mismo total**. Es la liquidación entera
      emitida dos veces, no un renglón suelto. Tres de los cuatro pares tienen la misma `fecha`
      en las dos (una del 2025-11-19 y dos del 2026-03-02); el cuarto, dos semanas de diferencia
      (2025-03-21 y 2025-04-04). Son de 3 choferes.

      | Chofer (id legado) | Pares | Operaciones | Valor de las filas | Total duplicado (liquidaciones) | Emitido de la entidad | % (por total) |
      |---|---:|---:|---:|---:|---:|---:|
      | 1736684185585 | 2 | 13 | 3.767.900,00 | 2.755.868,00 | 84.752.454,11 | 3,3 % |
      | 1736605308249 | 1 | 9 | 1.645.400,00 | 1.809.940,00 | 76.922.200,00 | 2,4 % |
      | 1736729571188 | 1 | 8 | 926.600,00 | 896.589,00 | 62.291.775,00 | 1,4 % |
      | **Total** | **4** | **30** | **6.339.900,00** | **5.462.397,00** | | **0,5 %** del emitido de chofer de toda la historia (1.001,15 M) |

      "Total duplicado" es el `total` de la liquidación repetida, ya neto de sus renglones de
      descuento; por eso difiere de la suma de las filas, para arriba o para abajo. Sólo los dos pares del
      2026-03-02 están dentro de la base de 402,70 M del bloque 3, que es Σ
      `valoresFinancieros.total` y no el emitido de la historia (M3-2). **Lo que orienta la
      pregunta a Vantruck:** mismas operaciones, mismo total y casi siempre el mismo día se
      parecen a una emisión repetida que nunca se anuló, no a una corrección.
  - **Regla por defecto, si Vantruck no contesta a tiempo (R8).** El ensayo corre con una regla,
    no con una pregunta: **se queda la liquidación posterior, se descarta el renglón de la
    anterior, y el descarte se anota en las rarezas conocidas** (Fase 3). Es el criterio de las
    colisiones de tarifa (4.7): entre dos versiones del mismo hecho, la última. Con las
    anuladas da lo mismo que su camino propio, porque la posterior es siempre la emitida.

    **Consecuencia: el valor descartado sale de los totales emitidos.** La conciliación de la
    apertura (4.13) tiene que contar con esa diferencia (5.462.397,00 sobre 3 choferes, por
    entidad en la tabla) en vez de descubrirla.

    **Decidido en R10: la anterior de los 6 pares entra como `'revertido'`.** En los 4 pares
    emitidos, la anterior tiene **sólo** operaciones duplicadas, así que descartar sus renglones
    la deja sin ningún InformeOp. Si entrara `'emitido'`, su `total` copiado de `resumenLiq`
    **no** saldría de los emitidos: quedaría en la cuenta corriente sin descomponerse en nada.
    Como `'revertido'` sale de las cuentas por su estado. Cada una lleva:
    - los cinco campos de `revertirEmitido`;
    - su snapshot, con copias;
    - los subtotales copiados de `resumenLiq`;
    - en los 2 pares con anulada, `reversion` con datos reales;
    - en los 4 duplicados, `reversion` inventada, con `usuario` `sistema:migracion-vantruck` y
      la fecha de la migración.

    Todo está en 4.10, "Los 6 revertidos de A15". Las 6 quedan afuera de "cada
    documento cierra" (4.10), y V5 verificó el estado contra el código (4.10).
- ~~**A16 — Con qué rol se hacen los pasos manuales de la migración (R12).**~~ **Ya no está
  abierta (R13): con `dev`.** 4.4, 4.6 y 4.12 no dejan entrada en `registroLog`, y RD13 queda sin
  excepciones: la migración no deja rastro en el registro. El registro de cómo se migró es este
  runbook.
- ~~**A17 — Cómo se cargan las tarifas de 4.7 (R13).**~~ **Ya no está abierta.** En R14 la
  cerró RD15, con una carga manual; en R18 la reemplazó RD23: las carga H4.
- ~~**A18 — Vehículos de choferes de proveedor: deduplicar o no (R13).**~~ **Ya no está abierta
  (R14): RD17.** No se deduplica: un documento por elemento, con id derivado del chofer y la
  posición.
- ~~**A19 — Referencias a entidades que ya no existen (R13).**~~ **Ya no está abierta (R14):
  RD16.** Son 6 choferes (M10-A), los 6 entre los 8 legajos huérfanos; se recrean como
  inactivos. Clientes y proveedores, 0.
- ~~**A20 — Qué tramo llevan las liquidaciones sin `periodo` (R13).**~~ **Ya no está abierta
  (R14): RD18.** Las 822 llevan `'mes'`; las 61 "quincena", la quincena de sus operaciones, y
  `'mes'` las 2 que cruzan (I5).
