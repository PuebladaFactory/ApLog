import {
  idArchivo, idCategoria, idChoferRecreado, idInformeLiq, idInformeOp, idItemTablero, idLiquidacionVenta, idRegistroEventual, idTarifaGeneral, idTarifaMigrada,
  idVehiculo, textoIdLegado,
} from './ids-derivados.util';
import { motivoIdInvalido } from './validacion-plan.util';

describe('ids derivados de la migración (H0, para H1 y H5)', () => {
  it('chofer recreado: estable y desde el id legado, número o texto', () => {
    expect(idChoferRecreado(1700000000001)).toBe('mig_chofer_1700000000001');
    expect(idChoferRecreado('1700000000001')).toBe('mig_chofer_1700000000001');
    expect(idChoferRecreado(1700000000001)).toBe(idChoferRecreado(1700000000001));
  });

  it('chofer recreado: rechaza un id legado inválido', () => {
    for (const v of [0, '0', '', 'abc', 1.5, NaN, '12/3']) {
      expect(() => idChoferRecreado(v as number)).withContext(String(v)).toThrow();
    }
  });

  it('vehículo: del id de documento del chofer y la posición, no del dominio', () => {
    expect(idVehiculo('docChofer1', 0)).toBe('mig_vehiculo_docChofer1_0');
    expect(idVehiculo('docChofer1', 2)).toBe('mig_vehiculo_docChofer1_2');
    expect(idVehiculo('docChofer1', 0)).not.toBe(idVehiculo('docChofer2', 0));
  });

  it('vehículo: rechaza posición o chofer inválidos', () => {
    expect(() => idVehiculo('a/b', 0)).toThrow();
    expect(() => idVehiculo('', 0)).toThrow();
    expect(() => idVehiculo('x', -1)).toThrow();
    expect(() => idVehiculo('x', 1.5)).toThrow();
  });

  it('categoría: sin tildes, mayúsculas ni signos', () => {
    expect(idCategoria('ART/ACC. Personales')).toBe('mig_categoria_art_acc_personales');
    expect(idCategoria('  TÍTULO ')).toBe(idCategoria('Titulo'));
    expect(() => idCategoria(' / ')).toThrow();
  });

  it('archivo: el path codificado, sin barras y sin mezclar dos paths', () => {
    expect(idArchivo('legajos/ch1/foto 1.jpg')).toBe('legajos%2Fch1%2Ffoto%201.jpg');
    expect(motivoIdInvalido(idArchivo('legajos/ch1/foto 1.jpg'))).toBeNull();
    expect(idArchivo('legajos/ch1/a%2Fb')).not.toBe(idArchivo('legajos/ch1/a/b'));
  });

  it('tarifa: la General por su fecha y las demás por familia e idTarifa', () => {
    expect(idTarifaGeneral('2025-03-10')).toBe('mig_tarifa_General_2025-03-10');
    expect(idTarifaMigrada('PersCliente', '17000000000001')).toBe('mig_tarifa_PersCliente_17000000000001');
    expect(() => idTarifaGeneral('10/03/2025')).toThrow();
    expect(() => idTarifaMigrada('PersCliente', '')).toThrow();
  });

  it('item del tablero y registro de eventual: del id de documento de la operación', () => {
    expect(idItemTablero('op1')).toBe('mig_item_op1');
    expect(idRegistroEventual('op1')).toBe('mig_eventual_op1');
    for (const v of ['', 'a/b', 'undefined']) {
      expect(() => idItemTablero(v)).withContext(v).toThrow();
      expect(() => idRegistroEventual(v)).withContext(v).toThrow();
    }
  });

  it('InformeOp: de la operación y el lado; InformeLiq: del id de documento viejo', () => {
    expect(idInformeOp('op1', 'cliente')).toBe('mig_infop_op1_cliente');
    expect(idInformeOp('op1', 'chofer')).toBe('mig_infop_op1_chofer');
    expect(idInformeLiq('liq1')).toBe('mig_infliq_liq1');
    for (const v of ['', 'a/b', 'undefined']) {
      expect(() => idInformeOp(v, 'cliente')).withContext(v).toThrow();
      expect(() => idInformeLiq(v)).withContext(v).toThrow();
    }
  });

  it('liquidación de comisiones: del id de documento de su resumen', () => {
    expect(idLiquidacionVenta('r1')).toBe('mig_liqventa_r1');
    expect(() => idLiquidacionVenta('a/b')).toThrow();
  });

  it('los ids derivados son ids válidos de Firestore', () => {
    expect(motivoIdInvalido(idChoferRecreado(1700000000001))).toBeNull();
    expect(motivoIdInvalido(idVehiculo('docChofer1', 3))).toBeNull();
  });

  it('textoIdLegado: número entero distinto de 0, incluidos los de 16 dígitos', () => {
    expect(textoIdLegado(1700000000001123)).toBe('1700000000001123');
    expect(textoIdLegado(0)).toBeNull();
    expect(textoIdLegado('1700000000001')).toBeNull();
    expect(textoIdLegado(NaN)).toBeNull();
    expect(textoIdLegado(null)).toBeNull();
  });
});
