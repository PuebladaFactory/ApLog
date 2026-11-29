// Regenera la foto de no regresión de las cuentas de Finanzas:
// src/app/shared/utils/cuentas-no-regresion.esperado.json.
//
// Uso: npm run capturar:cuentas
//
// Corre SÓLO la captura (cuentas-no-regresion.captura.ts, que no es un spec)
// con el código tal como está, toma la foto que imprime y reescribe el JSON.
// Regenerar es un acto deliberado, no la respuesta a un test en rojo: un diff
// inesperado en el JSON quiere decir que el comportamiento de las cuentas
// cambió. Ver la skill modulo-finanzas, "Foto de no regresión de las cuentas".
const { execSync } = require('child_process');
const fs = require('fs');

const DESTINO = 'src/app/shared/utils/cuentas-no-regresion.esperado.json';
const env = {
  ...process.env,
  CHROME_BIN: process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome Dev\\Application\\chrome.exe',
};

let salida;
try {
  salida = execSync(
    'npx ng test --watch=false --browsers=ChromeHeadless --ts-config=tsconfig.captura.json ' +
      '--include=src/app/shared/utils/cuentas-no-regresion.captura.ts',
    { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
  );
} catch (e) {
  console.error((e.stdout || '') + (e.stderr || ''));
  console.error('La captura falló: el JSON no se tocó.');
  process.exit(1);
}

const encontrado = /FOTO_CUENTAS_INICIO(.*?)FOTO_CUENTAS_FIN/s.exec(salida);
if (!encontrado) {
  console.error(salida);
  console.error('No apareció la foto en la salida de la captura: el JSON no se tocó.');
  process.exit(1);
}

const foto = JSON.parse(encontrado[1]);
fs.writeFileSync(DESTINO, JSON.stringify(foto, null, 1) + '\n', 'utf8');
console.log(`Foto reescrita en ${DESTINO}. Revisá el diff antes de commitear: cada cambio es un cambio de comportamiento.`);
