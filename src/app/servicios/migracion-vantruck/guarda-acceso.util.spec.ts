import { RolUsuario } from 'src/app/interfaces/usuario';
import { rechazoAcceso } from './guarda-acceso.util';

const ROLES: RolUsuario[] = ['dev', 'admin', 'manager', 'user', 'demo'];

describe('rechazoAcceso — guarda de las herramientas de la migración (H0)', () => {
  it('pf-logistics: rechazado siempre, para simular y para ejecutar, con cualquier rol', () => {
    for (const rol of ROLES) {
      expect(rechazoAcceso('pf-logistics', rol, 'simular')).toContain('pf-logistics');
      expect(rechazoAcceso('pf-logistics', rol, 'ejecutar')).toContain('pf-logistics');
    }
  });

  it('vantruck-logistics con dev: simular y ejecutar', () => {
    expect(rechazoAcceso('vantruck-logistics', 'dev', 'simular')).toBeNull();
    expect(rechazoAcceso('vantruck-logistics', 'dev', 'ejecutar')).toBeNull();
  });

  it('demoapplog con dev: sólo simular', () => {
    expect(rechazoAcceso('demoapplog', 'dev', 'simular')).toBeNull();
    expect(rechazoAcceso('demoapplog', 'dev', 'ejecutar')).toContain('sólo se puede simular');
  });

  it('los otros cuatro roles: rechazados en los dos proyectos permitidos y en los dos modos', () => {
    for (const rol of ROLES.filter(r => r !== 'dev')) {
      for (const proyecto of ['vantruck-logistics', 'demoapplog']) {
        expect(rechazoAcceso(proyecto, rol, 'simular')).withContext(`${proyecto} ${rol}`).toContain('rol dev');
        expect(rechazoAcceso(proyecto, rol, 'ejecutar')).withContext(`${proyecto} ${rol}`).toContain('rol dev');
      }
    }
  });

  it('sin sesión (rol null o undefined): rechazado', () => {
    expect(rechazoAcceso('vantruck-logistics', null, 'simular')).not.toBeNull();
    expect(rechazoAcceso('vantruck-logistics', undefined, 'ejecutar')).not.toBeNull();
  });

  it('cualquier otro proyecto: rechazado aunque sea dev (lista de permitidos, no de prohibidos)', () => {
    for (const proyecto of ['otro-proyecto', 'lplog-31164', '', 'Vantruck-Logistics', 'vantruck-logistics ']) {
      expect(rechazoAcceso(proyecto, 'dev', 'simular')).withContext(proyecto).toContain('no está entre los permitidos');
      expect(rechazoAcceso(proyecto, 'dev', 'ejecutar')).withContext(proyecto).not.toBeNull();
    }
  });

  it('un proyecto con nombre de propiedad de Object no se cuela', () => {
    expect(rechazoAcceso('constructor', 'dev', 'simular')).not.toBeNull();
    expect(rechazoAcceso('__proto__', 'dev', 'ejecutar')).not.toBeNull();
  });
});
