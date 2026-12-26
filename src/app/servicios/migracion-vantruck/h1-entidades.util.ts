/* Herramientas de la migración a Vantruck — H1, entidades y vehículos (paso 4.3): puro.
 *
 * Arma, desde los documentos del modelo viejo ya leídos y el mapeo de H0, los documentos de
 * clientes, choferes, proveedores, vendedores y vehículos en su forma FINAL. Cada uno se
 * escribe una sola vez: no hay una pasada que migra, otra que agrega `tarifasHabilitadas` y
 * otra que borra campos.
 *
 * - Mismo id de documento que el viejo. Los que no existían llevan id derivado: los choferes
 *   recreados (RD16, el que fijó H0) y los vehículos (RD17).
 * - Los tipos de los documentos salen de las interfaces del modelo (`Required<Omit<…>>`): si
 *   la entidad gana un campo, este archivo no compila hasta decidir qué se escribe.
 * - Lo que falta, lo que no se entiende y lo que nadie copia deja un AVISO
 *   (`valores-legados.util`). Lo que no se puede decidir solo es un BLOQUEO.
 *
 * No lee ni escribe: lo llama `prepararEntidades` (`h1-entidades.service`). */

import { Categoria, Chofer, Direccion, Vehiculo } from 'src/app/interfaces/chofer';
import { Cliente, Contacto } from 'src/app/interfaces/cliente';
import { Proveedor } from 'src/app/interfaces/proveedor';
import {
  NivelHabilitado, ORDEN_NIVELES, RefTarifaHabilitada, validarTarifasHabilitadas,
} from 'src/app/interfaces/tarifa-habilitada';
import { AsignacionVenta, VendedorNuevo } from 'src/app/interfaces/vendedor-nuevo';
import { habilitadasDesdeTarifaTipoMigracion } from 'src/app/servicios/migracion/tarifa-habilitada-migracion.util';
import { normalizarVendedor } from 'src/app/servicios/vendedores/normalizar-vendedor.util';
import { normalizarFechaNacimiento } from 'src/app/shared/utils/fecha-nacimiento.util';
import { igualesPorContenido } from 'src/app/shared/utils/igualdad.util';
import { idVehiculo } from './ids-derivados.util';
import { MapeoIds } from './mapeo-ids-persistencia.util';
import { claveReferencia, DocLegado } from './mapeo-ids.util';
import { bloqueoPorOperacionesMigradas } from './operaciones-migradas.util';
import { esMapa, LectorLegado, Mapa, patenteNormalizada, valorLegible } from './valores-legados.util';

export type ClienteDoc = Required<Omit<Cliente, 'idCliente'>>;
export type ChoferDoc = Required<Omit<Chofer, 'idChofer'>>;
export type ProveedorDoc = Required<Omit<Proveedor, 'idProveedor'>>;
export type VehiculoDoc = Required<Omit<Vehiculo, 'idVehiculo'>>;

export interface DocNuevo<T> {
  id: string;
  data: T;
}

export interface DocumentosEntidades {
  clientes: DocNuevo<ClienteDoc>[];
  choferes: DocNuevo<ChoferDoc>[];
  proveedores: DocNuevo<ProveedorDoc>[];
  vendedores: DocNuevo<VendedorNuevo>[];
  vehiculos: DocNuevo<VehiculoDoc>[];
}

export type ColeccionEntidad = keyof DocumentosEntidades;
export const COLECCIONES_ENTIDADES: readonly ColeccionEntidad[] =
  ['clientes', 'choferes', 'proveedores', 'vendedores', 'vehiculos'];

export const COLECCIONES_FUENTE_ENTIDADES = [
  ...COLECCIONES_ENTIDADES, 'operaciones',
  'tarifasGralChofer', 'tarifasGralCliente', 'tarifasGralProveedor',
] as const;
export type FuentesEntidades = Record<typeof COLECCIONES_FUENTE_ENTIDADES[number], DocLegado[]>;

type EntidadConTarifa = 'clientes' | 'choferes' | 'proveedores';

export interface EntidadListada {
  id: string;
  nombre: string;
}

export interface InformeEntidades {
  /** Lo que Nico revisa a mano: cada entidad cuyo nivel no es 'general'. */
  nivelesARevisar: Record<EntidadConTarifa, Partial<Record<NivelHabilitado, EntidadListada[]>>>;
  /** Quedan con `tarifasHabilitadas: null` y su tarifaTipo viejo no era 'general'. */
  choferesDeProveedorConOtroNivel: (EntidadListada & { nivelViejo: NivelHabilitado })[];
  choferesRecreados: (EntidadListada & {
    legado: string;
    idOperacionFuente: string;
    vehiculos: string[];
    /** Patentes usadas en sus operaciones que no están entre sus vehículos. H5 las necesita. */
    patentesSinVehiculo: { patente: string; operaciones: number }[];
  })[];
  comisiones: { idCliente: string; cliente: string; comisionesVenta: AsignacionVenta[] }[];
}

export interface ResultadoEntidades {
  documentos: DocumentosEntidades;
  conteos: Record<string, number>;
  avisos: string[];
  bloqueos: string[];
  informe: InformeEntidades;
}

// ── Campos del modelo viejo ─────────────────────────────────────────────────────────

const DESCARTADOS_COMUNES = ['id', 'type', 'idTarifa', 'tarifaAsignada'];
const CAMPOS_EMPRESA = [
  'razonSocial', 'cuit', 'condFiscal', 'direccionFiscal', 'direccionOperativa', 'contactos',
  'tarifaTipo', 'activo', 'visible', ...DESCARTADOS_COMUNES,
];
const CAMPOS_CLIENTE = [...CAMPOS_EMPRESA, 'vendedor', 'idCliente'];
const CAMPOS_PROVEEDOR = [...CAMPOS_EMPRESA, 'idProveedor'];
const CAMPOS_CHOFER = [
  'nombre', 'apellido', 'cuit', 'fechaNac', 'email', 'celularContacto', 'celularEmergencia',
  'contactoEmergencia', 'direccion', 'condFiscal', 'idProveedor', 'tarifaTipo', 'vehiculo',
  'activo', 'visible', 'idChofer', ...DESCARTADOS_COMUNES,
];
/** Lo que el chofer embebido en una operación puede traer de más. */
const DESCARTADOS_DEL_SNAPSHOT = ['hojaDeRuta', 'observaciones', 'tEventual'];
const CAMPOS_VENDEDOR = ['datosPersonales', 'activo', 'asignaciones', 'idVendedor', 'id', 'type'];
const CAMPOS_DATOS_VENDEDOR = ['nombre', 'apellido', 'cuit', 'celular', 'mail', 'email'];
const CAMPOS_ASIGNACION = ['idAsignacion', 'idCliente', 'porcentaje'];
const CAMPOS_DIRECCION = ['provincia', 'municipio', 'localidad', 'domicilio'];
const CAMPOS_CONTACTO = ['puesto', 'apellido', 'nombre', 'telefono', 'email'];
const CAMPOS_VEHICULO = [
  'dominio', 'marca', 'modelo', 'tipoCombustible', 'categoria', 'segSat', 'satelital',
  'tarjetaCombustible', 'refrigeracion', 'publicidad',
];
const BOOLEANOS_TARIFA_TIPO = ['general', 'especial', 'eventual', 'personalizada'] as const;

/** Lo que ninguna entidad migrada puede tener en su primer nivel. */
export const CAMPOS_QUITADOS: readonly string[] = [
  'idCliente', 'idChofer', 'idProveedor', 'idVehiculo', 'idVendedor', 'id', 'type',
  'idTarifa', 'tarifaAsignada', 'tarifaTipo', 'vehiculo', 'asignaciones',
];

// ── Pre-condiciones ─────────────────────────────────────────────────────────────────

const TIPOS_CON_LEGADO = [
  { coleccion: 'clientes', tipo: 'cliente', campo: 'idCliente' },
  { coleccion: 'choferes', tipo: 'chofer', campo: 'idChofer' },
  { coleccion: 'proveedores', tipo: 'proveedor', campo: 'idProveedor' },
] as const;

/** Lo que impide armar el plan. Con una sola, no se arma: el resto del informe sería ruido.
 *  `mapeo` null: no se pudo cargar (el motivo ya es un bloqueo de quien llama). */
export function precondicionesEntidades(fuentes: FuentesEntidades, mapeo: MapeoIds | null): string[] {
  const bloqueos: string[] = [];
  const deH5 = bloqueoPorOperacionesMigradas('H1', fuentes.operaciones);
  if (deH5) bloqueos.push(deH5);
  if (fuentes.vehiculos.length > 0) {
    bloqueos.push(`vehiculos tiene ${fuentes.vehiculos.length} documentos: tiene que estar vacía (el modelo viejo no la tiene).`);
  }
  for (const { coleccion } of TIPOS_CON_LEGADO) {
    const migradas = fuentes[coleccion].filter(d =>
      'tarifasHabilitadas' in d.data || (coleccion === 'choferes' && 'datosPersonales' in d.data));
    if (migradas.length > 0) {
      bloqueos.push(`${coleccion}: ${migradas.length} documentos ya parecen migrados (por ejemplo ${migradas[0].id}). H1 lee el modelo viejo.`);
    }
  }
  if (!mapeo) return bloqueos;

  for (const { coleccion, tipo, campo } of TIPOS_CON_LEGADO) {
    for (const d of fuentes[coleccion]) {
      const r = mapeo.resolver(tipo, d.data[campo]);
      if (r.estado !== 'resuelto' || r.id !== d.id) {
        const que = r.estado === 'resuelto' ? `resuelve a ${r.id}` : 'no resuelve';
        bloqueos.push(`${coleccion}/${d.id}: su ${campo} (${valorLegible(d.data[campo])}) ${que} en el mapeo. El mapeo no es de esta base: corré H0 de nuevo.`);
      }
    }
    const enMapeo = mapeo.entradas(tipo).filter(e => !e.recreado).length;
    if (enMapeo !== fuentes[coleccion].length) {
      bloqueos.push(`${coleccion}: ${fuentes[coleccion].length} documentos y ${enMapeo} entradas en el mapeo. El mapeo no es de esta base: corré H0 de nuevo.`);
    }
  }
  return bloqueos;
}

// ── Armado ──────────────────────────────────────────────────────────────────────────

/** Tolerancia de punto flotante de la suma de porcentajes (la de VendedorService.validar). */
const TOLERANCIA_PORCENTAJE = 1e-9;

export function armarEntidades(fuentes: FuentesEntidades, mapeo: MapeoIds): ResultadoEntidades {
  const avisos: string[] = [];
  const bloqueos: string[] = [];
  const documentos: DocumentosEntidades = {
    clientes: [], choferes: [], proveedores: [], vendedores: [], vehiculos: [],
  };
  const informe: InformeEntidades = {
    nivelesARevisar: { clientes: {}, choferes: {}, proveedores: {} },
    choferesDeProveedorConOtroNivel: [],
    choferesRecreados: [],
    comisiones: [],
  };
  const niveles: Record<EntidadConTarifa, Record<NivelHabilitado, number>> = {
    clientes: { personalizada: 0, especial: 0, general: 0, eventual: 0 },
    choferes: { personalizada: 0, especial: 0, general: 0, eventual: 0 },
    proveedores: { personalizada: 0, especial: 0, general: 0, eventual: 0 },
  };
  const lector = (data: Mapa, donde: string) => new LectorLegado(data, donde, avisos);

  // ── Piezas comunes ──────────────────────────────────────────────────────────────

  function cuit(valor: unknown, donde: string): number {
    if (typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0) return valor;
    bloqueos.push(`${donde}: el cuit no es un entero positivo (${valorLegible(valor)}).`);
    return 0;
  }

  function direccion(l: LectorLegado, campo: string): Direccion {
    const d = l.mapa(campo);
    if (!d) return { provincia: '', municipio: '', localidad: '', domicilio: '' };
    d.revisarCampos(CAMPOS_DIRECCION);
    return {
      provincia: d.texto('provincia'),
      municipio: d.texto('municipio'),
      localidad: d.texto('localidad'),
      domicilio: d.texto('domicilio'),
    };
  }

  function contactos(l: LectorLegado): Contacto[] {
    return l.mapas('contactos').map(({ lector: c }) => {
      c.revisarCampos(CAMPOS_CONTACTO);
      return {
        puesto: c.texto('puesto'),
        apellido: c.texto('apellido'),
        nombre: c.texto('nombre'),
        telefono: c.telefono('telefono'),
        email: c.texto('email'),
      };
    });
  }

  /** El tarifaTipo viejo, sólo con booleanos. Avisa si falta o si trae otra cosa. */
  function tarifaTipo(l: LectorLegado): Record<typeof BOOLEANOS_TARIFA_TIPO[number], boolean> {
    const t = l.mapa('tarifaTipo');
    const leido = { general: false, especial: false, eventual: false, personalizada: false };
    if (!t) return leido;
    t.revisarCampos(BOOLEANOS_TARIFA_TIPO);
    for (const k of BOOLEANOS_TARIFA_TIPO) leido[k] = t.booleano(k, false);
    return leido;
  }

  function habilitadas(l: LectorLegado, coleccion: EntidadConTarifa, id: string, nombre: string): RefTarifaHabilitada[] {
    const tipo = tarifaTipo(l);
    const lista: RefTarifaHabilitada[] = habilitadasDesdeTarifaTipoMigracion(tipo);
    const nivel = lista[0].nivel;
    const activos = BOOLEANOS_TARIFA_TIPO.filter(k => tipo[k]);
    if (activos.length !== 1) {
      const que = activos.length === 0 ? 'ningún nivel en true' : `más de un nivel en true (${activos.join(', ')})`;
      l.avisar(`tarifaTipo con ${que}: queda '${nivel}'.`);
    }
    if (nivel === 'personalizada' && coleccion !== 'clientes') {
      bloqueos.push(`${l.donde}: tarifaTipo da 'personalizada', que es sólo de clientes.`);
    }
    try {
      validarTarifasHabilitadas(lista);
    } catch (e) {
      bloqueos.push(`${l.donde}: ${e instanceof Error ? e.message : String(e)}`);
    }
    niveles[coleccion][nivel]++;
    if (nivel !== 'general') (informe.nivelesARevisar[coleccion][nivel] ??= []).push({ id, nombre });
    return lista;
  }

  // ── Categorías: el nombre sale de la General de chofer, por orden (RD9) ───────────

  function nombresPorOrden(d: DocLegado, coleccion: string): Map<number, string> {
    const nombres = new Map<number, string>();
    const cargas = d.data['cargasGenerales'];
    if (!Array.isArray(cargas)) {
      bloqueos.push(`${coleccion}/${d.id}: sin arreglo cargasGenerales.`);
      return nombres;
    }
    cargas.forEach((c: unknown, i) => {
      const orden = esMapa(c) ? c['orden'] : undefined;
      const nombre = esMapa(c) ? c['nombre'] : undefined;
      if (typeof orden !== 'number' || !Number.isInteger(orden) || typeof nombre !== 'string' || !nombre.trim()) {
        bloqueos.push(`${coleccion}/${d.id}: cargasGenerales[${i}] sin orden o nombre válidos (${valorLegible(orden)}, ${valorLegible(nombre)}).`);
      } else if (nombres.has(orden)) {
        bloqueos.push(`${coleccion}/${d.id}: orden ${orden} repetido en cargasGenerales.`);
      } else {
        nombres.set(orden, nombre);
      }
    });
    return nombres;
  }

  /** null: no hay una tabla de categorías; ya es un bloqueo, y no se repite por vehículo. */
  let categorias: Map<number, string> | null = null;
  if (fuentes.tarifasGralChofer.length === 1) {
    categorias = nombresPorOrden(fuentes.tarifasGralChofer[0], 'tarifasGralChofer');
  } else {
    bloqueos.push(`tarifasGralChofer tiene ${fuentes.tarifasGralChofer.length} documentos y tiene que tener exactamente uno: de ahí salen los nombres de categoría.`);
  }
  for (const coleccion of ['tarifasGralCliente', 'tarifasGralProveedor'] as const) {
    for (const d of fuentes[coleccion]) {
      for (const c of Array.isArray(d.data['cargasGenerales']) ? d.data['cargasGenerales'] : []) {
        const nuestro = esMapa(c) ? categorias?.get(c['orden'] as number) : undefined;
        if (nuestro !== undefined && c['nombre'] !== nuestro) {
          avisos.push(`${coleccion}/${d.id}: la categoría de orden ${c['orden']} se llama ${valorLegible(c['nombre'])} y en tarifasGralChofer "${nuestro}". Se usa la de chofer.`);
        }
      }
    }
  }

  function categoria(v: LectorLegado, ruta: string): Categoria {
    const c = v.data['categoria'];
    const catOrden = esMapa(c) ? c['catOrden'] : undefined;
    const nombre = categorias?.get(catOrden as number);
    if (categorias && nombre === undefined) {
      bloqueos.push(`${v.donde}: ${ruta} tiene catOrden ${valorLegible(catOrden)}, que no está en tarifasGralChofer.`);
    }
    if (esMapa(c)) new LectorLegado(c, v.donde, avisos, `${ruta}.categoria`).revisarCampos(['catOrden', 'nombre']);
    return { catOrden: typeof catOrden === 'number' ? catOrden : 0, nombre: nombre ?? '' };
  }

  // ── Vehículos (RD17): uno por elemento, sin deduplicar ────────────────────────────

  /** Agrega los vehículos del arreglo de un chofer y devuelve sus dominios, como vienen. El
   *  id sale del chofer del arreglo aunque el dueño sea su proveedor. */
  function agregarVehiculos(l: LectorLegado, idDocChofer: string, contratacion: ChoferDoc['contratacion']): string[] {
    const dominios: string[] = [];
    for (const { posicion, lector: v } of l.mapas('vehiculo')) {
      const ruta = `vehiculo[${posicion}]`;
      v.revisarCampos(CAMPOS_VEHICULO);
      const dominio = v.texto('dominio', true);
      if (!patenteNormalizada(dominio)) l.avisar(`${ruta} sin dominio (${valorLegible(v.data['dominio'])}).`);
      dominios.push(dominio);
      documentos.vehiculos.push({
        id: idVehiculo(idDocChofer, posicion),
        data: {
          dominio,
          marca: v.texto('marca'),
          modelo: v.texto('modelo'),
          tipoCombustible: v.textos('tipoCombustible'),
          categoria: categoria(v, ruta),
          segSat: v.booleano('segSat', false),
          satelital: v.texto('satelital'),
          tarjetaCombustible: v.booleano('tarjetaCombustible', false),
          refrigeracion: v.booleanoONulo('refrigeracion'),
          publicidad: v.booleano('publicidad', false),
          asignadoA: contratacion.tipo === 'directo'
            ? { tipo: 'chofer', idChofer: idDocChofer }
            : { tipo: 'proveedor', idProveedor: contratacion.idProveedor },
        },
      });
    }
    return dominios;
  }

  // ── Vendedores y comisiones ───────────────────────────────────────────────────────

  const comisiones = new Map<string, AsignacionVenta[]>();
  /** id de documento del cliente → ids legados de los vendedores que lo tienen asignado. */
  const vendedoresLegados = new Map<string, string[]>();

  for (const d of fuentes.vendedores) {
    const dp = esMapa(d.data['datosPersonales']) ? d.data['datosPersonales'] : {};
    const donde = `vendedores/${d.id} (${nombreCompleto(dp)})`;
    const l = lector(d.data, donde);
    l.revisarCampos(CAMPOS_VENDEDOR);
    const datos = l.mapa('datosPersonales');
    datos?.revisarCampos(CAMPOS_DATOS_VENDEDOR);

    // Los textos pasan por el lector para que un campo raro se avise; la forma la da la
    // misma normalización que usa VendedorService al leer.
    const campoMail = 'email' in dp ? 'email' : 'mail';
    if ('email' in dp && 'mail' in dp && dp['email'] !== dp['mail']) {
      l.avisar(`tiene mail (${valorLegible(dp['mail'])}) y email (${valorLegible(dp['email'])}) distintos: queda email.`);
    }
    if (typeof dp['cuit'] === 'string' && /[^\d\s.\-]/.test(dp['cuit'])) {
      l.avisar(`datosPersonales.cuit tiene algo más que dígitos (${valorLegible(dp['cuit'])}).`);
    }
    const vendedor = normalizarVendedor({
      datosPersonales: {
        nombre: datos?.texto('nombre'),
        apellido: datos?.texto('apellido'),
        cuit: dp['cuit'],
        celular: typeof dp['celular'] === 'number' ? dp['celular'] : datos?.texto('celular'),
        email: datos?.texto(campoMail),
      },
      activo: l.booleano('activo', true, true),
    });
    // El cuit viejo es texto: se valida ya normalizado. Si era número, tal como estaba.
    cuit(typeof dp['cuit'] === 'number' ? dp['cuit'] : vendedor.datosPersonales.cuit || dp['cuit'], donde);
    documentos.vendedores.push({ id: d.id, data: vendedor });

    if (d.data['asignaciones'] !== undefined && !Array.isArray(d.data['asignaciones'])) {
      bloqueos.push(`${donde}: asignaciones no es un arreglo (${valorLegible(d.data['asignaciones'])}).`);
      continue;
    }
    const asignaciones = l.lista('asignaciones');
    if (asignaciones.length > 0 && !vendedor.activo) {
      bloqueos.push(`${donde}: está inactivo y tiene ${asignaciones.length} asignaciones.`);
    }
    asignaciones.forEach((a, i) => {
      const ruta = `asignaciones[${i}]`;
      const datosAsignacion = esMapa(a) ? a : {};
      new LectorLegado(datosAsignacion, donde, avisos, ruta).revisarCampos(CAMPOS_ASIGNACION);
      const porcentaje = datosAsignacion['porcentaje'];
      if (typeof porcentaje !== 'number' || !(porcentaje > 0 && porcentaje <= 100)) {
        bloqueos.push(`${donde}: ${ruta} con porcentaje fuera de (0, 100] (${valorLegible(porcentaje)}).`);
        return;
      }
      const cliente = mapeo.resolver('cliente', datosAsignacion['idCliente']);
      if (cliente.estado !== 'resuelto') {
        bloqueos.push(`${donde}: ${ruta} apunta a un cliente que no resuelve (${valorLegible(datosAsignacion['idCliente'])}).`);
        return;
      }
      const delCliente = comisiones.get(cliente.id) ?? [];
      if (delCliente.some(x => x.idVendedor === d.id)) {
        bloqueos.push(`${donde}: tiene dos veces asignado al cliente ${cliente.id}.`);
        return;
      }
      delCliente.push({ idVendedor: d.id, porcentaje });
      comisiones.set(cliente.id, delCliente);
      vendedoresLegados.set(cliente.id, [
        ...(vendedoresLegados.get(cliente.id) ?? []),
        claveReferencia(d.data['idVendedor']) ?? `sin id legado (${d.id})`,
      ]);
    });
  }
  for (const [idCliente, lista] of comisiones) {
    const suma = lista.reduce((acc, a) => acc + a.porcentaje, 0);
    if (suma > 100 + TOLERANCIA_PORCENTAJE) {
      bloqueos.push(`clientes/${idCliente}: los porcentajes de sus vendedores suman ${suma} (máximo 100).`);
    }
  }

  // ── Clientes y proveedores ────────────────────────────────────────────────────────

  function empresa(l: LectorLegado, coleccion: 'clientes' | 'proveedores', id: string): ProveedorDoc {
    return {
      razonSocial: l.texto('razonSocial'),
      cuit: cuit(l.data['cuit'], l.donde),
      condFiscal: l.texto('condFiscal'),
      direccionFiscal: direccion(l, 'direccionFiscal'),
      direccionOperativa: direccion(l, 'direccionOperativa'),
      contactos: contactos(l),
      tarifasHabilitadas: habilitadas(l, coleccion, id, String(l.data['razonSocial'] ?? '')),
      perfilesFacturacion: [],
      activo: l.booleano('activo', true, true),
      visible: l.booleano('visible', true, true),
    };
  }

  for (const d of fuentes.clientes) {
    const l = lector(d.data, `clientes/${d.id} (${String(d.data['razonSocial'] ?? '')})`);
    l.revisarCampos(CAMPOS_CLIENTE);
    const comisionesVenta = comisiones.get(d.id) ?? [];
    documentos.clientes.push({
      id: d.id,
      data: { ...empresa(l, 'clientes', d.id), vendedor: [], comisionesVenta },
    });
    if (comisionesVenta.length > 0) {
      informe.comisiones.push({ idCliente: d.id, cliente: String(d.data['razonSocial'] ?? ''), comisionesVenta });
    }

    // El campo viejo no se migra, pero tendría que decir lo mismo que las asignaciones.
    const viejo = d.data['vendedor'];
    const enCliente = (viejo === undefined ? [] : Array.isArray(viejo) ? viejo : [viejo])
      .map(v => claveReferencia(v) ?? valorLegible(v)).sort();
    const enVendedores = [...(vendedoresLegados.get(d.id) ?? [])].sort();
    if (enCliente.join() !== enVendedores.join()) {
      l.avisar(`el campo viejo vendedor (${enCliente.join(', ') || 'ninguno'}) no coincide con las asignaciones de los vendedores (${enVendedores.join(', ') || 'ninguna'}). Quedan las asignaciones.`);
    }
  }

  for (const d of fuentes.proveedores) {
    const l = lector(d.data, `proveedores/${d.id} (${String(d.data['razonSocial'] ?? '')})`);
    l.revisarCampos(CAMPOS_PROVEEDOR);
    documentos.proveedores.push({ id: d.id, data: empresa(l, 'proveedores', d.id) });
  }

  // ── Choferes ──────────────────────────────────────────────────────────────────────

  function contratacionDe(l: LectorLegado): ChoferDoc['contratacion'] | null {
    const legado = l.data['idProveedor'];
    if (legado === 0) return { tipo: 'directo' };
    const r = mapeo.resolver('proveedor', legado);
    if (r.estado === 'resuelto') return { tipo: 'proveedor', idProveedor: r.id };
    bloqueos.push(`${l.donde}: su idProveedor (${valorLegible(legado)}) no es 0 ni resuelve a un proveedor.`);
    return null;
  }

  let choferesQueHeredan = 0;

  /** Arma y agrega un chofer con sus vehículos: el de la colección y el recreado desde el
   *  snapshot de una operación. Devuelve los dominios de sus vehículos. */
  function agregarChofer(id: string, data: Mapa, donde: string, recreado: boolean): string[] {
    const l = lector(data, donde);
    l.revisarCampos(recreado ? [...CAMPOS_CHOFER, ...DESCARTADOS_DEL_SNAPSHOT] : CAMPOS_CHOFER);
    const contratacion = contratacionDe(l);
    if (!contratacion) return [];

    const fechaNac = normalizarFechaNacimiento(data['fechaNac']).fecha;
    if (fechaNac === null) l.avisar(`fechaNac no se puede interpretar (${valorLegible(data['fechaNac'])}): queda "".`);

    const nombre = nombreCompleto(data);
    let tarifasHabilitadas: RefTarifaHabilitada[] | null = null;
    if (contratacion.tipo === 'directo') {
      tarifasHabilitadas = habilitadas(l, 'choferes', id, nombre);
    } else {
      // Hereda la del proveedor: su tarifaTipo no se migra. Si decía otra cosa que 'general'
      // queda en el informe, porque ese dato se deja de lado.
      choferesQueHeredan++;
      const nivelViejo: NivelHabilitado = habilitadasDesdeTarifaTipoMigracion(tarifaTipo(l))[0].nivel;
      if (nivelViejo !== 'general') informe.choferesDeProveedorConOtroNivel.push({ id, nombre, nivelViejo });
    }

    documentos.choferes.push({
      id,
      data: {
        datosPersonales: {
          nombre: l.texto('nombre'),
          apellido: l.texto('apellido'),
          cuit: cuit(data['cuit'], donde),
          fechaNac: fechaNac ?? '',
          email: l.texto('email'),
          celularContacto: l.telefono('celularContacto'),
          celularEmergencia: l.telefono('celularEmergencia'),
          contactoEmergencia: l.texto('contactoEmergencia'),
          direccion: direccion(l, 'direccion'),
        },
        condFiscal: l.texto('condFiscal', recreado),
        contratacion,
        tarifasHabilitadas,
        perfilesFacturacion: [],
        activo: recreado ? false : l.booleano('activo', true, true),
        visible: recreado ? false : l.booleano('visible', true, true),
      },
    });
    return agregarVehiculos(l, id, contratacion);
  }

  for (const d of fuentes.choferes) {
    agregarChofer(d.id, d.data, `choferes/${d.id} (${nombreCompleto(d.data)})`, false);
  }
  const choferesDeLaColeccion = documentos.choferes.length;
  const vehiculosDeLaColeccion = documentos.vehiculos.length;

  // ── Choferes recreados (RD16) ─────────────────────────────────────────────────────

  const operaciones = new Map(fuentes.operaciones.map(d => [d.id, d.data]));
  const descartadas = new Set(mapeo.entradas('operacion').filter(e => e.descartada).map(e => e.id));

  for (const entrada of mapeo.entradas('chofer')) {
    if (!entrada.recreado) continue;
    const idOperacionFuente = entrada.recreado.idOperacionFuente;
    const chofer = operaciones.get(idOperacionFuente)?.['chofer'];
    if (!esMapa(chofer)) {
      bloqueos.push(`Chofer a recrear ${entrada.legado}: su operación fuente (operaciones/${idOperacionFuente}) no existe o no trae chofer.`);
      continue;
    }
    if (!Array.isArray(chofer['vehiculo'])) {
      bloqueos.push(`Chofer a recrear ${entrada.legado}: su operación fuente (operaciones/${idOperacionFuente}) no trae vehiculo[] como arreglo.`);
      continue;
    }
    const donde = `chofer recreado ${entrada.id} (${nombreCompleto(chofer)})`;
    const dominios = agregarChofer(entrada.id, chofer, donde, true);

    const propias = new Set(dominios.map(patenteNormalizada));
    const sinVehiculo = new Map<string, number>();
    for (const [idOp, op] of operaciones) {
      const choferOp = op['chofer'];
      if (descartadas.has(idOp) || !esMapa(choferOp) || claveReferencia(choferOp['idChofer']) !== entrada.legado) continue;
      const patente = patenteNormalizada(op['patenteChofer']);
      if (patente && propias.has(patente)) continue;
      const clave = patente || '(sin patente)';
      sinVehiculo.set(clave, (sinVehiculo.get(clave) ?? 0) + 1);
    }
    const patentesSinVehiculo = [...sinVehiculo].sort(([a], [b]) => a.localeCompare(b))
      .map(([patente, n]) => ({ patente, operaciones: n }));
    if (patentesSinVehiculo.length > 0) {
      const detalle = patentesSinVehiculo.map(p => `${p.patente} (${p.operaciones} operaciones)`).join(', ');
      avisos.push(`${donde}: patentes de sus operaciones que no están entre sus vehículos recreados: ${detalle}. H5 las necesita.`);
    }
    informe.choferesRecreados.push({
      id: entrada.id, nombre: nombreCompleto(chofer), legado: entrada.legado, idOperacionFuente,
      vehiculos: dominios, patentesSinVehiculo,
    });
  }

  // ── Conteos ───────────────────────────────────────────────────────────────────────

  const vehiculosComunes = documentos.vehiculos.slice(0, vehiculosDeLaColeccion);
  const conteos: Record<string, number> = {
    clientes: documentos.clientes.length,
    choferes: choferesDeLaColeccion,
    choferesRecreados: documentos.choferes.length - choferesDeLaColeccion,
    proveedores: documentos.proveedores.length,
    vendedores: documentos.vendedores.length,
    // Los tres suman el total: los de los recreados van aparte, sea quien sea su dueño.
    vehiculosDeChofer: vehiculosComunes.filter(v => v.data.asignadoA.tipo === 'chofer').length,
    vehiculosDeProveedor: vehiculosComunes.filter(v => v.data.asignadoA.tipo === 'proveedor').length,
    vehiculosDeRecreados: documentos.vehiculos.length - vehiculosDeLaColeccion,
    nombresDeCategoria: categorias?.size ?? 0,
    clientesConComisiones: documentos.clientes.filter(c => c.data.comisionesVenta.length > 0).length,
    asignaciones: documentos.clientes.reduce((acc, c) => acc + c.data.comisionesVenta.length, 0),
  };
  for (const coleccion of ['clientes', 'choferes', 'proveedores'] as const) {
    for (const nivel of ORDEN_NIVELES) {
      if (nivel === 'personalizada' && coleccion !== 'clientes') continue; // es un bloqueo
      conteos[`${coleccion}_${nivel}`] = niveles[coleccion][nivel];
    }
  }
  conteos['choferes_heredaDelProveedor'] = choferesQueHeredan;
  conteos['documentosAEscribir'] = COLECCIONES_ENTIDADES.reduce((acc, c) => acc + documentos[c].length, 0);

  return { documentos, conteos, avisos, bloqueos, informe };
}

function nombreCompleto(data: Mapa): string {
  return `${String(data['apellido'] ?? '')} ${String(data['nombre'] ?? '')}`.trim();
}

// ── Verificación ────────────────────────────────────────────────────────────────────

/** Compara lo releído contra lo planeado y revisa los invariantes SOBRE LO RELEÍDO, no sobre
 *  el plan. Devuelve los problemas. */
export function problemasDeLoEscrito(
  planeado: DocumentosEntidades,
  leido: Record<ColeccionEntidad, DocLegado[]>,
): string[] {
  const problemas: string[] = [];

  for (const coleccion of COLECCIONES_ENTIDADES) {
    const enBase = new Map(leido[coleccion].map(d => [d.id, d.data]));
    const planeados: DocNuevo<object>[] = planeado[coleccion];
    const idsPlan = new Set(planeados.map(d => d.id));
    for (const id of enBase.keys()) {
      if (!idsPlan.has(id)) problemas.push(`${coleccion}/${id}: está en la base y no en el plan.`);
    }
    for (const { id, data } of planeados) {
      const real = enBase.get(id);
      if (!real) {
        problemas.push(`${coleccion}/${id}: no está en la base.`);
        continue;
      }
      const esperado = data as Mapa;
      const distintos = [...new Set([...Object.keys(esperado), ...Object.keys(real)])]
        .filter(k => !(k in esperado) || !(k in real) || !igualesPorContenido(esperado[k], real[k]));
      if (distintos.length > 0) problemas.push(`${coleccion}/${id}: distinto de lo planeado en ${distintos.join(', ')}.`);
    }
    for (const [id, data] of enBase) {
      const sobran = CAMPOS_QUITADOS.filter(k => k in data);
      if (sobran.length > 0) problemas.push(`${coleccion}/${id}: conserva campos que se quitan (${sobran.join(', ')}).`);
    }
  }

  const proveedores = new Set(leido.proveedores.map(d => d.id));
  const contrataciones = new Map(leido.choferes.map(d => [d.id, mapaDe(d.data['contratacion'])]));
  for (const [id, c] of contrataciones) {
    if (c['tipo'] === 'proveedor' && !proveedores.has(c['idProveedor'] as string)) {
      problemas.push(`choferes/${id}: su proveedor (${valorLegible(c['idProveedor'])}) no existe.`);
    }
  }
  for (const v of leido.vehiculos) {
    const a = mapaDe(v.data['asignadoA']);
    if (a['tipo'] === 'chofer') {
      const contratacion = contrataciones.get(a['idChofer'] as string);
      if (!contratacion) problemas.push(`vehiculos/${v.id}: su chofer (${valorLegible(a['idChofer'])}) no existe.`);
      else if (contratacion['tipo'] !== 'directo') problemas.push(`vehiculos/${v.id}: es de un chofer de proveedor (${a['idChofer']}); tiene que ser del proveedor.`);
    } else if (a['tipo'] !== 'proveedor' || !proveedores.has(a['idProveedor'] as string)) {
      problemas.push(`vehiculos/${v.id}: su dueño (${valorLegible(a)}) no existe.`);
    }
  }
  return problemas;
}

function mapaDe(v: unknown): Mapa {
  return esMapa(v) ? v : {};
}
