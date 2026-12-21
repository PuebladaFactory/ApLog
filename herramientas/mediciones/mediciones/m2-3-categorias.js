'use strict';

/**
 * M2-3 — Categorías: vehículos contra la tarifa General.
 *
 * Categorías de vehículo `(vehiculo[].categoria.catOrden, .nombre)` de todos los vehículos
 * de `choferes`, contra `(orden, nombre)` de `cargasGenerales[]` en `tarifasGralChofer` y
 * `tarifasGralCliente`. Matchea en las dos direcciones y clasifica cada no-match:
 * coincide sólo el orden, coincide sólo el nombre, o no coincide ninguno. Marca aparte un
 * nombre que coincide sólo ignorando mayúsculas y espacios.
 *
 * Los nombres de categoría son catálogo del negocio, no datos de clientes: van al resumen.
 */

const { DATOS, miles, tabla } = require('../lib/util');

const TARIFAS = ['tarifasGralChofer', 'tarifasGralCliente'];
const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const clave = (orden, nombre) => `${orden}|${nombre}`;

/** Clasifica `cat` contra la lista `contra` ({orden, nombre}). */
function comparar(cat, contra) {
  if (contra.some((c) => c.orden === cat.orden && c.nombre === cat.nombre)) return 'exacta';
  if (contra.some((c) => c.orden === cat.orden && norm(c.nombre) === norm(cat.nombre))) return 'sólo difiere en mayúsculas/espacios';
  const porOrden = contra.filter((c) => c.orden === cat.orden);
  const porNombre = contra.filter((c) => norm(c.nombre) === norm(cat.nombre));
  if (porOrden.length) return `coincide el orden, no el nombre (tarifa: "${porOrden.map((c) => c.nombre).join('", "')}")`;
  if (porNombre.length) return `coincide el nombre, no el orden (tarifa: orden ${porNombre.map((c) => c.orden).join(', ')})`;
  return 'no está';
}

module.exports = {
  id: 'm2-3-categorias',
  titulo: 'M2-3 — Categorías: vehículos contra la tarifa General',

  async medir({ lectura }) {
    const choferes = await lectura.coleccionCompleta(DATOS + 'choferes');
    const usadas = Object.create(null); // clave -> {orden, nombre, vehiculos}
    let vehiculos = 0;
    let sinCategoria = 0;
    for (const { data } of choferes) {
      for (const v of Array.isArray(data.vehiculo) ? data.vehiculo : []) {
        vehiculos++;
        const cat = v && v.categoria;
        if (!cat || typeof cat !== 'object') { sinCategoria++; continue; }
        const k = clave(cat.catOrden, cat.nombre);
        (usadas[k] ||= { orden: cat.catOrden, nombre: cat.nombre, vehiculos: 0 }).vehiculos++;
      }
    }
    const listaUsadas = Object.values(usadas).sort((a, b) => a.orden - b.orden || String(a.nombre).localeCompare(String(b.nombre)));

    const porTarifa = [];
    for (const t of TARIFAS) {
      const docs = await lectura.coleccionCompleta(DATOS + t);
      const cats = [];
      for (const { data } of docs) {
        for (const c of Array.isArray(data.cargasGenerales) ? data.cargasGenerales : []) {
          if (!cats.some((x) => x.orden === c.orden && x.nombre === c.nombre)) cats.push({ orden: c.orden, nombre: c.nombre });
        }
      }
      cats.sort((a, b) => a.orden - b.orden);
      const vehiculoContraTarifa = listaUsadas.map((u) => ({ ...u, resultado: comparar(u, cats) }));
      const tarifaContraVehiculos = cats.map((c) => ({ ...c, resultado: comparar(c, listaUsadas) }));
      porTarifa.push({ tarifa: t, documentos: docs.length, cats, vehiculoContraTarifa, tarifaContraVehiculos });
    }

    const md = [
      `- Vehículos: ${miles(vehiculos)} (sin categoría: ${miles(sinCategoria)})`,
      `- Categorías distintas usadas por vehículos: ${listaUsadas.length}`,
      '',
    ];
    for (const p of porTarifa) {
      const noExactasV = p.vehiculoContraTarifa.filter((x) => x.resultado !== 'exacta');
      const noUsadas = p.tarifaContraVehiculos.filter((x) => x.resultado !== 'exacta');
      md.push(
        `### Contra \`${p.tarifa}\` (${p.documentos} doc., ${p.cats.length} categorías)`,
        '',
        `- Categorías de vehículo sin match exacto: **${noExactasV.length}** ` +
          `(${miles(noExactasV.reduce((s, x) => s + x.vehiculos, 0))} vehículos)`,
        `- Categorías de la tarifa que ningún vehículo usa (exacto): **${noUsadas.length}**`,
        '',
        'Categorías de vehículo:',
        '',
        ...tabla(['catOrden', 'nombre', 'Vehículos', 'En la tarifa'],
          p.vehiculoContraTarifa.map((x) => [x.orden, x.nombre, x.vehiculos, x.resultado]), ['---:', '---', '---:', '---']),
        '',
        'Categorías de la tarifa (`cargasGenerales[]`):',
        '',
        ...tabla(['orden', 'nombre', 'Usada por vehículos'],
          p.tarifaContraVehiculos.map((x) => [x.orden, x.nombre, x.resultado]), ['---:', '---', '---']),
        '',
      );
    }

    return {
      resumenMd: md,
      detalleMd: [],
      resumenJson: {
        vehiculos, sinCategoria,
        categoriasVehiculo: listaUsadas,
        tarifas: porTarifa.map((p) => ({
          tarifa: p.tarifa, documentos: p.documentos, categorias: p.cats,
          vehiculoContraTarifa: p.vehiculoContraTarifa, tarifaContraVehiculos: p.tarifaContraVehiculos,
        })),
      },
    };
  },
};
