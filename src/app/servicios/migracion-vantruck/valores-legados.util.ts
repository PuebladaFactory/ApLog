/* Herramientas de la migración a Vantruck — lectura de documentos del modelo viejo: puro.
 *
 * Nada se pierde en silencio. Los servicios viejos de migración usan `?? ''` y
 * `Number(x) ?? 0`: el primero tapa un campo que falta o que tiene otro tipo, y el segundo
 * produce NaN. Acá, todo valor por defecto que se usa en lugar de un dato deja un AVISO con
 * la entidad, el campo y el valor original, y todo campo que nadie copia ni descarta a
 * propósito también. */

export type Mapa = Record<string, unknown>;

export function esMapa(v: unknown): v is Mapa {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Un valor cualquiera como texto corto, para un aviso. */
export function valorLegible(v: unknown): string {
  if (v === undefined) return 'ausente';
  const texto = JSON.stringify(v) ?? String(v);
  return texto.length > 160 ? `${texto.slice(0, 160)}…` : texto;
}

/** Un teléfono argentino en formato internacional tiene 13 dígitos (54, 9, y 10 de área más
 *  número), y uno local con 15, lo mismo. Con más, sin contar los ceros iniciales, no es uno
 *  solo. */
const MAX_DIGITOS_TELEFONO = 13;
/** Dos tramos así de largos son dos números, no las partes de uno. */
const MIN_DIGITOS_DE_UN_NUMERO = 6;

/**
 * Teléfono guardado como texto → número. Vacío, 0. `null` si no se puede interpretar como UN
 * teléfono: letras u otros signos, o dos números juntos (los separadores se quitan, así que
 * "4444-5555 4444-6666" también quedaría en sólo dígitos; por eso se miran los tramos y el
 * largo).
 */
export function telefonoLegado(valor: string | number): number | null {
  const texto = String(valor);
  const digitos = texto.replace(/[\s\-().]/g, '').replace(/^\+/, '');
  if (digitos === '') return 0;
  if (!/^\d+$/.test(digitos) || digitos.replace(/^0+/, '').length > MAX_DIGITOS_TELEFONO) return null;
  const tramosLargos = texto.split(/[\s\-().]+/).filter(t => t.replace('+', '').length >= MIN_DIGITOS_DE_UN_NUMERO);
  return tramosLargos.length > 1 ? null : Number(digitos);
}

/** Patente comparable: mayúsculas, sin espacios, puntos ni guiones. '' si no es texto. */
export function patenteNormalizada(v: unknown): string {
  return typeof v === 'string' ? v.toUpperCase().replace(/[\s.\-]/g, '') : '';
}

/** Lee los campos de un mapa del modelo viejo y anota en `avisos` cada valor por defecto que
 *  usa. `donde` identifica a la entidad; `ruta`, al mapa dentro del documento. */
export class LectorLegado {
  constructor(
    readonly data: Mapa,
    readonly donde: string,
    private readonly avisos: string[],
    private readonly ruta = '',
  ) {}

  private campo(nombre: string): string {
    return this.ruta ? `${this.ruta}.${nombre}` : nombre;
  }

  private porDefecto<T>(nombre: string, defecto: T, opcional: boolean): T {
    const valor = this.data[nombre];
    if (valor === undefined && opcional) return defecto;
    const que = valor === undefined ? 'ausente' : `con un valor inesperado (${valorLegible(valor)})`;
    this.avisar(`${this.campo(nombre)} ${que}: queda ${valorLegible(defecto)}.`);
    return defecto;
  }

  avisar(mensaje: string): void {
    this.avisos.push(`${this.donde}: ${mensaje}`);
  }

  /** `opcional`: que falte es un caso conocido y no se avisa. */
  texto(nombre: string, opcional = false): string {
    const v = this.data[nombre];
    return typeof v === 'string' ? v : this.porDefecto(nombre, '', opcional);
  }

  booleano(nombre: string, defecto: boolean, opcional = false): boolean {
    const v = this.data[nombre];
    return typeof v === 'boolean' ? v : this.porDefecto(nombre, defecto, opcional);
  }

  booleanoONulo(nombre: string): boolean | null {
    const v = this.data[nombre];
    return typeof v === 'boolean' || v === null ? v : this.porDefecto(nombre, null, false);
  }

  telefono(nombre: string): number {
    const v = this.data[nombre];
    if (typeof v !== 'string' && typeof v !== 'number') return this.porDefecto(nombre, 0, false);
    const numero = telefonoLegado(v);
    if (numero !== null) return numero;
    this.avisar(`${this.campo(nombre)} no se puede leer como un solo teléfono (${valorLegible(v)}): queda 0.`);
    return 0;
  }

  lista(nombre: string): unknown[] {
    const v = this.data[nombre];
    return Array.isArray(v) ? v : this.porDefecto<unknown[]>(nombre, [], false);
  }

  textos(nombre: string): string[] {
    return this.lista(nombre).filter((v, i): v is string => {
      if (typeof v === 'string') return true;
      this.avisar(`${this.campo(nombre)}[${i}] no es texto (${valorLegible(v)}): no se copia.`);
      return false;
    });
  }

  /** El mapa anidado, o null (con aviso) si falta o es de otro tipo. */
  mapa(nombre: string): LectorLegado | null {
    const v = this.data[nombre];
    if (esMapa(v)) return new LectorLegado(v, this.donde, this.avisos, this.campo(nombre));
    this.avisar(`${this.campo(nombre)} ${v === undefined ? 'ausente' : `no es un mapa (${valorLegible(v)})`}: sus campos quedan por defecto.`);
    return null;
  }

  /** Los elementos de una lista de mapas, con su posición. El que no es un mapa se avisa. */
  mapas(nombre: string): { posicion: number; lector: LectorLegado }[] {
    const salida: { posicion: number; lector: LectorLegado }[] = [];
    this.lista(nombre).forEach((v, posicion) => {
      const ruta = `${this.campo(nombre)}[${posicion}]`;
      if (esMapa(v)) salida.push({ posicion, lector: new LectorLegado(v, this.donde, this.avisos, ruta) });
      else this.avisar(`${ruta} no es un mapa (${valorLegible(v)}): no se copia.`);
    });
    return salida;
  }

  /** Avisa cada campo que no está entre los conocidos (los que se copian más los que se
   *  descartan a propósito). */
  revisarCampos(conocidos: readonly string[]): void {
    for (const nombre of Object.keys(this.data).sort()) {
      if (!conocidos.includes(nombre)) {
        this.avisar(`campo desconocido "${this.campo(nombre)}" (${valorLegible(this.data[nombre])}): no se copia.`);
      }
    }
  }
}
