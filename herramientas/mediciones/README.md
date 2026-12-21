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

Un módulo nuevo en `mediciones/` que exporte `{ id, titulo, medir(ctx) }` y devuelva
`{ resumenMd, detalleMd, resumenJson, datos? }`, sumado a `MEDICIONES` en `medir.js`.
`ctx.lectura` es la fachada; `ctx.resultados[id]` trae los `datos` de las anteriores.
