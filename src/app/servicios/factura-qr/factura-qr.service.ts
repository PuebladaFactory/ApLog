import { Injectable } from '@angular/core';

// Frente lazy-fechas (LZ7): pdfjs-dist y jsqr se cargan con import dinámico
// dentro del método, así no viajan en el chunk de Facturación y solo se
// descargan la primera vez que se lee una factura. NO importarlos arriba.
// El worker de pdfjs es el local (angular.json lo copia a assets/pdfjs).
const PDFJS_WORKER_SRC = 'assets/pdfjs/pdf.worker.min.mjs';

@Injectable({
  providedIn: 'root'
})
export class FacturaQrService {
  async decodificarQRdesdePDF(file: File): Promise<string | null> {
    const [pdfjsLib, { default: jsQR }] = await Promise.all([
      import('pdfjs-dist'),
      import('jsqr'),
    ]);
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_SRC;

    const arrayBuffer = await file.arrayBuffer();

    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const numPages = pdf.numPages;

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2 });

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      canvas.width = viewport.width;
      canvas.height = viewport.height;

      await page.render({
        canvas,
        canvasContext: context,
        viewport
      }).promise;

      const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
      // jsQR devuelve UN solo código por imagen, el primero que encuentra: una
      // factura con dos QR es una moneda al aire (deuda en CLAUDE.md).
      const code = jsQR(imageData.data, canvas.width, canvas.height);

      // El texto se devuelve tal cual. Ya no se loguea en la consola: si el
      // payload no valida, el modal lo muestra recortado en su mensaje de error
      // (textoQrParaDiagnostico, frente tipos de factura B6).
      if (code) {
        return code.data;
      }
    }

    return null; // Si no encontró ningún QR
  }
}
