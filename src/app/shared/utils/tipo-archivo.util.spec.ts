import { DomSanitizer } from '@angular/platform-browser';
import { CarruselComponent } from 'src/app/shared/carrusel/carrusel.component';
import { extensionDeUrl, tipoArchivoDeUrl } from './tipo-archivo.util';

const CLOUDINARY = 'https://res.cloudinary.com/ejemplo/image/upload/v1700000000/carpeta/archivo';
const storage = (nombre: string) =>
  `https://firebasestorage.googleapis.com/v0/b/ejemplo.firebasestorage.app/o/legajos%2Fch1%2F${nombre}?alt=media&token=1a2b-3c.4d`;

describe('tipoArchivoDeUrl', () => {
  it('Cloudinary: por la extensión del final', () => {
    for (const ext of ['jpg', 'jpeg', 'png', 'gif']) expect(tipoArchivoDeUrl(`${CLOUDINARY}.${ext}`)).toBe('imagen');
    expect(tipoArchivoDeUrl(`${CLOUDINARY}.pdf`)).toBe('pdf');
  });

  it('Storage: path codificado y query con token', () => {
    expect(tipoArchivoDeUrl(storage('1700_foto.jpg'))).toBe('imagen');
    expect(tipoArchivoDeUrl(storage('1700_licencia%20de%20conducir.pdf'))).toBe('pdf');
    expect(tipoArchivoDeUrl(storage('1700_sinExtension'))).toBe('otro');
  });

  it('mayúsculas y fragmento', () => {
    expect(tipoArchivoDeUrl(`${CLOUDINARY}.JPG`)).toBe('imagen');
    expect(tipoArchivoDeUrl(storage('ESCANEO.PDF'))).toBe('pdf');
    expect(tipoArchivoDeUrl(`${CLOUDINARY}.pdf#page=2`)).toBe('pdf');
  });

  it('sin extensión, u otra extensión: otro', () => {
    expect(extensionDeUrl(CLOUDINARY)).toBe('');
    expect(tipoArchivoDeUrl(CLOUDINARY)).toBe('otro');
    expect(tipoArchivoDeUrl(`${CLOUDINARY}.docx`)).toBe('otro');
    // El punto de una carpeta no es la extensión del archivo.
    expect(tipoArchivoDeUrl('https://ejemplo.test/carpeta.jpg/archivo')).toBe('otro');
  });

  it('texto que no es una URL: no lanza', () => {
    expect(tipoArchivoDeUrl('esto no es una url')).toBe('otro');
    expect(tipoArchivoDeUrl('foto.png?x=1')).toBe('imagen');
    expect(tipoArchivoDeUrl('100%.pdf')).toBe('pdf');
    expect(tipoArchivoDeUrl('')).toBe('otro');
    expect(tipoArchivoDeUrl(undefined)).toBe('otro');
  });
});

describe('CarruselComponent — vista previa sanitizada', () => {
  const sanitizer = {
    bypassSecurityTrustResourceUrl: (url: string) => ({ confiable: url }),
  } as unknown as DomSanitizer;

  for (const [origen, url] of [
    ['Cloudinary', (ext: string) => `${CLOUDINARY}.${ext}`],
    ['Storage', (ext: string) => storage(`archivo.${ext}`)],
  ] as const) {
    it(`${origen}: la imagen lleva su URL y el PDF la URL sanitizada`, () => {
      const c = new CarruselComponent(sanitizer);
      const imagen: { url: string; vistaPreviaSanitizada?: unknown } = { url: url('jpg') };
      const pdf: { url: string; vistaPreviaSanitizada?: unknown } = { url: url('pdf') };
      c.fromParent = { item: [imagen, pdf] };
      c.ngOnInit();
      expect(c.esImagen(imagen.url)).toBeTrue();
      expect(c.esImagen(pdf.url)).toBeFalse();
      expect(imagen.vistaPreviaSanitizada).toBe(imagen.url);
      expect(pdf.vistaPreviaSanitizada).toEqual({ confiable: pdf.url });
    });
  }
});
