/** Forma compartida de los 4 environments (`environment.ts`/`.prod.ts`/`.vantruck.ts`/
 *  `.destino.ts`), sobre tres proyectos Firebase hasta el switch de la migración:
 *  demoapplog, pf-logistics (`vantruck`) y vantruck-logistics (`destino`).
 *  `functionsRegion` es opcional a propósito: las Cloud Functions de pf-logistics no
 *  están en `southamerica-east1` y no se van a realinear (la migración va al proyecto
 *  nuevo, donde nacen ahí), así que `environment.vantruck.ts` la deja ausente —
 *  `getFunctions(undefined, environment.functionsRegion)` con `undefined` cae al
 *  comportamiento default de la SDK. El paso 5.1b del runbook repunta `vantruck` al
 *  destino. */
export interface Environment {
  production: boolean;
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
    measurementId: string;
  };
  cloudinary: {
    cloudName: string;
    uploadPreset: string;
  };
  functionsRegion?: string;
}
