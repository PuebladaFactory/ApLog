/* Herramientas de la migración a Vantruck — H5, el vehículo de cada operación (RD17): puro.
 *
 * La operación vieja guarda sólo la patente. Se busca entre los vehículos que hay en la base, por
 * niveles, y se usa el primero que tenga candidatos:
 *   a) los que H1 creó desde el arreglo del chofer de la operación;
 *   b) los demás del mismo dueño: el proveedor de la operación, o el chofer si es directa;
 *   c) cualquier otro.
 * Con más de uno, desempatan marca, modelo y catOrden del vehículo congelado en la operación. */

import { nombreNormalizado, PREFIJO_VEHICULO } from './ids-derivados.util';
import { DocLegado } from './mapeo-ids.util';
import { esMapa, Mapa, patenteNormalizada } from './valores-legados.util';

export type NivelVehiculo = 'delChofer' | 'delDuenio' | 'deOtro';

export interface VehiculoEncontrado {
  id: string;
  nivel: NivelVehiculo;
  /** 'congelado': lo decidieron marca, modelo y catOrden. 'primera': seguía empatado. */
  desempate: 'no' | 'congelado' | 'primera';
  candidatos: string[];
}

export interface PedidoVehiculo {
  patente: unknown;
  idChofer: string;
  /** null si la operación es directa. */
  idProveedor: string | null;
  congelado: Mapa | null;
}

interface Candidato {
  id: string;
  /** El id sin la posición, y la posición en `vehiculo[]`: el orden entre empatados. */
  raiz: string;
  posicion: number;
  duenio: string;
  ficha: string;
}

const texto = (v: unknown): string => (typeof v === 'string' ? nombreNormalizado(v) : '');

function fichaDe(v: Mapa): string {
  const categoria = v['categoria'];
  return JSON.stringify([texto(v['marca']), texto(v['modelo']), esMapa(categoria) ? categoria['catOrden'] ?? null : null]);
}

function duenioDe(tipo: unknown, id: unknown): string {
  return `${String(tipo)}/${String(id)}`;
}

export class BuscadorVehiculos {
  private readonly porPatente = new Map<string, Candidato[]>();

  constructor(vehiculos: readonly DocLegado[]) {
    for (const { id, data } of vehiculos) {
      const patente = patenteNormalizada(data['dominio']);
      if (!patente) continue;
      const m = /^(.*)_(\d+)$/.exec(id);
      const duenio = esMapa(data['asignadoA']) ? data['asignadoA'] : {};
      const grupo = this.porPatente.get(patente) ?? [];
      grupo.push({
        id, raiz: m ? m[1] : id, posicion: m ? Number(m[2]) : 0, ficha: fichaDe(data),
        duenio: duenioDe(duenio['tipo'], duenio['tipo'] === 'proveedor' ? duenio['idProveedor'] : duenio['idChofer']),
      });
      this.porPatente.set(patente, grupo);
    }
    for (const grupo of this.porPatente.values()) {
      grupo.sort((a, b) => a.raiz === b.raiz ? a.posicion - b.posicion : a.raiz < b.raiz ? -1 : 1);
    }
  }

  buscar({ patente, idChofer, idProveedor, congelado }: PedidoVehiculo): VehiculoEncontrado | null {
    const todos = this.porPatente.get(patenteNormalizada(patente)) ?? [];
    const duenio = idProveedor ? duenioDe('proveedor', idProveedor) : duenioDe('chofer', idChofer);
    const niveles: [NivelVehiculo, Candidato[]][] = [
      ['delChofer', todos.filter(v => v.raiz === `${PREFIJO_VEHICULO}${idChofer}`)],
      ['delDuenio', todos.filter(v => v.duenio === duenio)],
      ['deOtro', todos],
    ];
    const elegido = niveles.find(([, v]) => v.length > 0);
    if (!elegido) return null;
    const [nivel, lista] = elegido;
    const candidatos = lista.map(v => v.id);
    if (lista.length === 1) return { id: lista[0].id, nivel, desempate: 'no', candidatos };
    const iguales = congelado ? lista.filter(v => v.ficha === fichaDe(congelado)) : [];
    if (iguales.length === 1) return { id: iguales[0].id, nivel, desempate: 'congelado', candidatos };
    return { id: (iguales[0] ?? lista[0]).id, nivel, desempate: 'primera', candidatos };
  }
}
