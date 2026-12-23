/**
 * Guarda temporal del deploy a produccion.
 *
 * Hasta el switch (paso 5.1b del runbook de migracion), el alias `vantruck`
 * apunta a `pf-logistics`, que tiene los datos del modelo viejo. Deployar ahi
 * la app del modelo nuevo rompe produccion.
 *
 * La elimina el paso 5.1b, junto con el cambio de alias.
 */
const AUTORIZADO = 'si-confirmo';

if (process.env.DEPLOY_VANTRUCK !== AUTORIZADO) {
  console.error(`
  ========================================================================
  DEPLOY A PRODUCCION BLOQUEADO

  El alias 'vantruck' todavia apunta a pf-logistics, que tiene los datos
  del modelo viejo. Esta rama publica la app del modelo nuevo: el deploy
  dejaria produccion rota.

  El destino de la migracion es vantruck-logistics, y el cambio de alias
  es el paso 5.1b del runbook (docs/disenos/runbook-migracion-vantruck.md).

  Si de verdad queres deployar a pf-logistics ahora:

      DEPLOY_VANTRUCK=${AUTORIZADO} npm run deploy:vantruck     (Git Bash)
      set "DEPLOY_VANTRUCK=${AUTORIZADO}" && npm run deploy:vantruck   (cmd)

  Esta guarda la saca el paso 5.1b.
  ========================================================================
  `);
  process.exit(1);
}
