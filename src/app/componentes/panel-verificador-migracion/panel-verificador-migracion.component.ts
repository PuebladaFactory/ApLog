import { Component, Input, inject } from '@angular/core';
import { HerramientaRegistrada, InformeVerificacion, ResultadoControl } from 'src/app/servicios/migracion-vantruck/h8-verificador.util';
import { VerificadorMigracionService } from 'src/app/servicios/migracion-vantruck/h8-verificador.service';

/** Panel de H8, el verificador del modelo nuevo (runbook, 4.14, V1). Sólo lee: un botón, el veredicto, los
 *  controles por grupo y los conteos. La lógica vive en `VerificadorMigracionService`. */
@Component({
  selector: 'app-panel-verificador-migracion',
  standalone: false,
  templateUrl: './panel-verificador-migracion.component.html',
})
export class PanelVerificadorMigracionComponent {

  @Input({ required: true }) herramientas!: readonly HerramientaRegistrada[];

  readonly MAX_PROBLEMAS = 10;

  private verificador = inject(VerificadorMigracionService);

  readonly proyecto = this.verificador.proyecto;
  informe: InformeVerificacion | null = null;
  grupos: { grupo: string; controles: ResultadoControl[] }[] = [];
  ocupado = false;
  progreso = '';
  error = '';

  async verificar(): Promise<void> {
    this.error = '';
    this.informe = null;
    this.ocupado = true;
    try {
      this.informe = await this.verificador.verificar(this.herramientas, m => (this.progreso = m));
      this.grupos = this.agrupar(this.informe.controles);
    } catch (e: unknown) {
      this.error = e instanceof Error ? e.message : String(e);
    } finally {
      this.ocupado = false;
      this.progreso = '';
    }
  }

  private agrupar(controles: readonly ResultadoControl[]): { grupo: string; controles: ResultadoControl[] }[] {
    return [...new Set(controles.map(c => c.grupo))].map(grupo => ({ grupo, controles: controles.filter(c => c.grupo === grupo) }));
  }

  descargarInforme(): void {
    if (!this.informe) return;
    const blob = new Blob([JSON.stringify(this.informe, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `informe-H8-${this.informe.proyecto}-${this.informe.instante.replace(/[:.]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
