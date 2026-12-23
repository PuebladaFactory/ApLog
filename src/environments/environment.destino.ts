// ENVIRONMENT PARA EL DESTINO DE LA MIGRACIÓN (vantruck-logistics)
// Paso 1.2 del runbook (docs/disenos/runbook-migracion-vantruck.md). Es un
// archivo aparte de environment.vantruck.ts a propósito: la configuración
// `vantruck` sigue apuntando a pf-logistics hasta el paso 5.1b, que la
// repunta a este proyecto.
import { Environment } from './environment.model';

export const environment: Environment = {
  production: true,
  firebase: {
    apiKey: "AIzaSyBxW6-GaZXPSCflVkcI4ZCVE6EZ22W4fsw",
    authDomain: "vantruck-logistics.firebaseapp.com",
    projectId: "vantruck-logistics",
    storageBucket: "vantruck-logistics.firebasestorage.app",
    messagingSenderId: "418720731332",
    appId: "1:418720731332:web:fd5c0e05875fb7622cb991",
    measurementId: "G-PVXVB6911P"
  },
  cloudinary: {
    cloudName: 'dfrstiqwd',
    uploadPreset: 'ml_default'
  },
  functionsRegion: 'southamerica-east1'
};
