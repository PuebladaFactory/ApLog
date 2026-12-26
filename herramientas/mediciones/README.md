# Mediciones de Vantruck (solo lectura)

Mide una copia cruda de producción (hoy `vantruck-logistics`) y emite un informe. No
migra, no transforma, no escribe en ninguna base. **Nunca apunta a `pf-logistics`**: el
script aborta antes de leer si el proyecto pedido o el de la clave es ese.

Está fuera de la app a propósito (JavaScript plano, `node_modules` propio): no entra en
`tsc`, `test:ci` ni `build:demo`.

## La clave

La clave vive **fuera del repo** y se pasa por ruta absoluta; el script aborta si está
adentro. Recomendado: una service account dedicada con un único rol, **Cloud Datastore
Viewer** (`roles/datastore.viewer`), así el solo-lectura lo impone también el servidor y
no sólo el código:

1. Google Cloud Console del proyecto `vantruck-logistics` → IAM → Cuentas de servicio →
   Crear (p. ej. `mediciones-lectura`), rol *Cloud Datastore Viewer*.
2. En la cuenta creada → Claves → Agregar clave → JSON. Guardarla fuera del repo.

(La clave por defecto de Firebase, *Configuración del proyecto → Cuentas de servicio →
Generar nueva clave privada*, también funciona, pero tiene permisos de escritura.)

## Correrlo

```
npm install
node medir.js --proyecto vantruck-logistics --credencial C:/ruta/fuera/del/repo/clave.json
```

### Una sola medición: `--solo <id>`

```
node medir.js --proyecto vantruck-logistics --credencial C:/ruta/fuera/del/repo/clave.json --solo inventario
```

Corre sólo la medición con ese `id` (el que exporta su módulo; con un id que no existe, el
script lista los válidos). **Falla antes de leer** si esa medición lee resultados de otra: hoy
`formas` (lee el inventario) y `m5-idtarifa-operaciones` (lee las colisiones de M4). Las que
dependen lo declaran en `dependeDe`.

**La compuerta del vaciado (runbook, 1.1b) se mide con `--solo inventario`.** Sobre una base con
`Vantruck/datos` vacío el resto de las mediciones puede fallar o dar cifras sin sentido;
`inventario` no falla. Lo que se lee en su sección: `Colecciones bajo Vantruck/datos: 0`, la
raíz con sólo `users`, y el conteo de `users`. Que no coincida con el total esperado (96.697, el
de la Fase 0) y que falte la colección `Vantruck` en la raíz es lo correcto sobre una base
vaciada. El `role` de cada `/users` no lo mira: se revisa en la consola.

### Sobre qué base tienen sentido

Las mediciones leen **campos del modelo viejo**. Sobre el destino ya migrado no sirven como
verificación (runbook, 4.14, V1): para eso hace falta un verificador del modelo nuevo.

Sobre una base importada **con el filtro del corte** (las 27 colecciones de RD1; la base de
los ensayos tiene 25, runbook, 3.1), las que leen colecciones que no viajan (`informesOp*`, `infOpLiq*`, `factura*`,
`logs`…) dan otra cosa que sobre la copia completa. M10 lee sólo colecciones que viajan.

**M11 (`m11-personalizadas`) es la excepción a "sobre el destino ya migrado no sirven":** lee sólo
las tarifas viejas de cliente (Personalizada y General, vigentes e historiales) y `operaciones`, así
que vale también después de H0, H1, H9 y H2. Deja de valer cuando se migran las operaciones (4.8).

## Qué emite

En `salida/` (ignorada por git), con la marca de tiempo de la corrida:

- `<marca>-resumen.md` — **compartible**: inventario, conteos, formas (nombres de campo,
  tipos, frecuencias) y agregados. Sin valores de datos.
- `<marca>-resumen.json` — lo mismo en estructura, para comparar pasadas con un diff.
- `<marca>-detalle.md` — **LOCAL, no se comparte**: patentes con su chofer, ids y claves
  reales de mapas. Contiene datos del cliente.

## Verificar el solo-lectura

`lib/lectura.js` es el único archivo que ve el objeto Firestore; las mediciones sólo
reciben esa fachada. Para comprobarlo:

```
grep -rnE "\.(set|update|delete|add|create|batch|bulkWriter|runTransaction|recursiveDelete)\(" --include=*.js --exclude-dir=node_modules . | grep -v "Object\.create("
```

no devuelve nada. El código evita `Set`/`Map` para que este grep sea limpio; lo único que
se filtra es `Object.create(null)`, que arma diccionarios sin prototipo y no es Firestore.

## Agregar una medición

Un módulo nuevo en `mediciones/` que exporte `{ id, titulo, dependeDe?, medir(ctx) }` y
devuelva `{ resumenMd, detalleMd, resumenJson, datos? }`, sumado a `MEDICIONES` en `medir.js`.
`ctx.lectura` es la fachada; `ctx.resultados[id]` trae los `datos` de las anteriores. **Si la
medición lee `ctx.resultados`, declarar esos ids en `dependeDe`:** es lo que hace que `--solo`
la rechace en vez de correrla con datos vacíos.

Los criterios sobre operaciones que comparten varias mediciones (descarte por `fecha`, viva,
abierta) están en `lib/operaciones.js`. M3-5 y M7 tienen su copia en línea, anterior a ese
módulo: es la misma regla. El instante de un id legado y su día en Argentina están en
`lib/instantes.js` (M5, M6 y M11).
