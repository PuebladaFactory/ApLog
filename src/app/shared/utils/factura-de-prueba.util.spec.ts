import { InformeLiqNuevo } from 'src/app/interfaces/informe-liq-nuevo';
import { PerfilFacturacion } from 'src/app/interfaces/perfil-facturacion';
import { ALICUOTAS_IVA } from 'src/app/interfaces/valores-fiscales';
import { cuitValido } from './datos-empresa.util';
import {
  ALICUOTA_IVA_DE_PRUEBA, ParametrosFacturaDePrueba, cargaManualDePrueba, cargaManualPosible, cuitSintetico,
  facturaDePrueba, perfilesDePrueba,
} from './factura-de-prueba.util';
import {
  datosDeCargaManual, rechazoCargaManual, totalFacturado, validarFacturaContraInforme,
} from './factura-electronica.util';

/* La factura del Generador de circuito (frente tipos de factura, B8, TF-17):
 * el generador es el testigo de las pruebas manuales en demo. Una Factura A
 * generada tiene que pasar la validación porque base + IVA = importe, no
 * porque el importe sea la base. */

describe('factura-de-prueba.util (B8)', () => {

  const CUIT_EMPRESA = 30711111111;
  const CUIT_ENTIDAD = 30798765430;
  const RI: PerfilFacturacion = { cuit: CUIT_ENTIDAD, razonSocial: 'Viva la Mezcla SA', condicionIva: 'responsable_inscripto' };
  const MONO: PerfilFacturacion = { cuit: 20333333334, razonSocial: 'Juan Pérez', condicionIva: 'monotributo' };

  function liq(tipo: InformeLiqNuevo['tipo'], total = 1000): Pick<InformeLiqNuevo, 'tipo' | 'entidad' | 'valores' | 'numeroInterno'> {
    return {
      tipo, numeroInterno: 'LQCL-00042',
      entidad: { id: 'e1', razonSocial: 'Viva la Mezcla SA', cuit: CUIT_ENTIDAD } as unknown as InformeLiqNuevo['entidad'],
      valores: { total } as InformeLiqNuevo['valores'],
    };
  }

  function generar(p: Partial<ParametrosFacturaDePrueba> & { liq: ParametrosFacturaDePrueba['liq'] }) {
    return facturaDePrueba({
      fecha: '2026-12-02', cuitEmpresa: CUIT_EMPRESA, perfil: null, perfilesDeLaEntidad: [], condFiscal: null, ...p,
    });
  }

  it('la alícuota de prueba es del catálogo', () => {
    expect(ALICUOTAS_IVA).toContain(ALICUOTA_IVA_DE_PRUEBA);
  });

  it('Factura A: importe = base + IVA, declara la línea de IVA y la validación da OK porque el invariante cierra', () => {
    const l = liq('cliente', 1000);
    const { datos, declaracion } = generar({ liq: l, perfil: RI, perfilesDeLaEntidad: [RI] });
    expect(datos.tipoCmp).toBe(1);
    expect(declaracion.impuestos).toEqual([{ tipo: 'iva', detalle: '', alicuota: 21, importe: 210 }]);
    expect(datos.importe).toBe(1210);
    expect(datos.importe).not.toBe(l.valores.total);
    expect(totalFacturado({ base: l.valores.total, impuestos: declaracion.impuestos })).toBe(datos.importe);
    expect(validarFacturaContraInforme(datos, l, declaracion)).toEqual({ importeOk: true, cuitOk: true, tipoOk: true });
  });

  it('el testigo sirve: con el importe en la base, la misma A da importeOk falso', () => {
    const l = liq('cliente', 1000);
    const { datos, declaracion } = generar({ liq: l, perfil: RI, perfilesDeLaEntidad: [RI] });
    expect(validarFacturaContraInforme({ ...datos, importe: l.valores.total }, l, declaracion).importeOk).toBeFalse();
  });

  it('Factura C: sin IVA, importe = base y sin líneas', () => {
    const l = liq('chofer', 1000);
    const { datos, declaracion } = generar({ liq: l, perfil: MONO, perfilesDeLaEntidad: [RI, MONO] });
    expect([datos.tipoCmp, datos.importe, declaracion.impuestos]).toEqual([11, 1000, []]);
    expect(validarFacturaContraInforme(datos, l, declaracion)).toEqual({ importeOk: true, cuitOk: true, tipoOk: true });
  });

  it('la letra sale del perfil elegido, no del tipo de liquidación', () => {
    const chofer = liq('chofer');
    expect(generar({ liq: chofer, perfil: RI, perfilesDeLaEntidad: [RI, MONO] }).datos.tipoCmp).toBe(1);
    expect(generar({ liq: chofer, perfil: MONO, perfilesDeLaEntidad: [RI, MONO] }).datos.tipoCmp).toBe(11);
  });

  it('sin perfiles, la letra sale de la condFiscal; sin nada, Factura A', () => {
    const proveedor = liq('proveedor');
    expect(generar({ liq: proveedor, condFiscal: 'Monotributista - Factura C' }).datos.tipoCmp).toBe(11);
    expect(generar({ liq: proveedor, condFiscal: 'Responsable Inscripto - Factura A' }).datos.tipoCmp).toBe(1);
    expect(generar({ liq: proveedor }).datos.tipoCmp).toBe(1);
  });

  it('el CUIT de la entidad en el comprobante es el del perfil: receptor en cliente, emisor en chofer', () => {
    const otro: PerfilFacturacion = { ...RI, cuit: cuitSintetico(30, 2000001) };
    const cl = generar({ liq: liq('cliente'), perfil: otro, perfilesDeLaEntidad: [RI, otro] }).datos;
    expect([cl.cuit, cl.nroDocRec]).toEqual([CUIT_EMPRESA, otro.cuit]);
    const ch = generar({ liq: liq('chofer'), perfil: MONO, perfilesDeLaEntidad: [RI, MONO] }).datos;
    expect([ch.cuit, ch.nroDocRec]).toEqual([MONO.cuit, CUIT_EMPRESA]);
  });

  it('carga manual: los mismos datos tipeados pasan rechazoCargaManual y vuelven idénticos', () => {
    const { datos } = generar({ liq: liq('cliente'), perfil: RI, perfilesDeLaEntidad: [RI] });
    const carga = cargaManualDePrueba(datos);
    expect(cargaManualPosible(datos)).toBeTrue();
    expect(rechazoCargaManual(carga)).toBeNull();
    const vuelta = datosDeCargaManual(carga);
    expect([vuelta.tipoCmp, vuelta.ptoVta, vuelta.nroCmp, vuelta.cuit, vuelta.nroDocRec, vuelta.importe, vuelta.fecha])
      .toEqual([datos.tipoCmp, datos.ptoVta, datos.nroCmp, datos.cuit, datos.nroDocRec, datos.importe, datos.fecha]);
  });

  it('carga manual imposible con un CUIT de entidad que no pasa el módulo 11', () => {
    const l = { ...liq('chofer'), entidad: { id: 'e2', cuit: 30712345678 } as unknown as InformeLiqNuevo['entidad'] };
    expect(cargaManualPosible(generar({ liq: l }).datos)).toBeFalse();
  });

  it('cuitSintetico da CUIT válidos y distintos', () => {
    // Del 1 al 200: incluye números cuyo primer intento da dígito verificador
    // 10 (antes saltaban al número siguiente y chocaban con él).
    const cuits = Array.from({ length: 200 }, (_, n) => cuitSintetico(30, 2000000 + n));
    expect(cuits.every(c => cuitValido(c))).toBeTrue();
    expect(new Set(cuits).size).toBe(cuits.length);
  });

  it('perfilesDePrueba: cliente y chofer con dos razones sociales (el chofer, A y C), proveedor con una', () => {
    const cl = perfilesDePrueba('cliente', 'Cliente', CUIT_ENTIDAD, 1);
    const ch = perfilesDePrueba('chofer', 'Chofer', null, 2);
    const pr = perfilesDePrueba('proveedor', 'Proveedor', CUIT_ENTIDAD, 3);
    expect([cl.length, ch.length, pr.length]).toEqual([2, 2, 1]);
    expect(cl[0].cuit).toBe(CUIT_ENTIDAD);
    expect(ch.map(p => p.condicionIva)).toEqual(['responsable_inscripto', 'monotributo']);
    for (const lista of [cl, ch, pr]) {
      expect(lista.every(p => cuitValido(p.cuit))).toBeTrue();
      expect(new Set(lista.map(p => p.cuit)).size).toBe(lista.length);
    }
  });
});
