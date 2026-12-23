import { Component, Input, OnInit, inject } from '@angular/core';
import { HerramientaMigracion } from 'src/app/servicios/migracion-vantruck/herramienta-migracion';
import { EjecutorMigracionService } from 'src/app/servicios/migracion-vantruck/ejecutor-migracion.service';
import { ResultadoEjecucion, Simulacion } from 'src/app/servicios/migracion-vantruck/ejecutor-migracion';
import { EntradaBitacora } from 'src/app/servicios/migracion-vantruck/bitacora.util';

/** Panel genérico de una herramienta de la migración a Vantruck (runbook, "Herramientas
 *  por construir"): título, paso, proyecto, estado según la bitácora, Simular, resultado,
 *  confirmación escrita, Ejecutar y progreso. Toda la lógica vive en el ejecutor común. */
@Component({
  selector: 'app-panel-herramienta-migracion',
  standalone: false,
  templateUrl: './panel-herramienta-migracion.component.html',
})
export class PanelHerramientaMigracionComponent implements OnInit {

  @Input({ required: true }) herramienta!: HerramientaMigracion;

  readonly MAX_LISTA = 50;

  private ejecutor = inject(EjecutorMigracionService);

  readonly proyecto = this.ejecutor.proyecto;
  ultima: EntradaBitacora | null = null;
  errorEstado = '';
  simulacion: Simulacion | null = null;
  resultado: ResultadoEjecucion | null = null;
  textoConfirmacion = '';
  ocupado = false;
  progreso = '';
  error = '';

  ngOnInit(): void {
    void this.refrescarEstado();
  }

  get puedeEjecutar(): boolean {
    return !!this.simulacion
      && this.simulacion.bloqueos.length === 0
      && this.simulacion.problemas.length === 0
      && this.textoConfirmacion.trim() === this.proyecto
      && !this.ocupado;
  }

  get filasEscrituras(): [string, number][] {
    return Object.entries(this.simulacion?.escrituras ?? {}).sort(([a], [b]) => a.localeCompare(b));
  }

  get filasConteos(): [string, number][] {
    return Object.entries(this.simulacion?.conteos ?? {});
  }

  async refrescarEstado(): Promise<void> {
    this.errorEstado = '';
    try {
      this.ultima = await this.ejecutor.estado(this.herramienta);
    } catch (e: unknown) {
      this.ultima = null;
      this.errorEstado = `No se pudo leer la bitácora: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  async simular(): Promise<void> {
    this.error = '';
    this.resultado = null;
    this.textoConfirmacion = '';
    this.ocupado = true;
    try {
      this.simulacion = await this.ejecutor.simular(this.herramienta, m => (this.progreso = m));
      this.ultima = this.simulacion.ultima;
    } catch (e: unknown) {
      this.simulacion = null;
      this.error = e instanceof Error ? e.message : String(e);
    } finally {
      this.ocupado = false;
      this.progreso = '';
    }
  }

  async ejecutar(): Promise<void> {
    if (!this.puedeEjecutar) return;
    this.error = '';
    this.ocupado = true;
    try {
      this.resultado = await this.ejecutor.ejecutar(this.herramienta, this.textoConfirmacion, m => (this.progreso = m));
      this.simulacion = null;
    } catch (e: unknown) {
      this.error = e instanceof Error ? e.message : String(e);
      // Si los conteos cambiaron, el ejecutor dejó la simulación nueva: se muestra esa.
      this.simulacion = this.ejecutor.simulacionVigente(this.herramienta.id);
    } finally {
      this.ocupado = false;
      this.progreso = '';
      this.textoConfirmacion = '';
      await this.refrescarEstado();
    }
  }

  descargarInforme(): void {
    if (!this.simulacion) return;
    const nombre = `informe-${this.simulacion.herramienta}-${this.simulacion.proyecto}-${this.simulacion.instante.replace(/[:.]/g, '-')}.json`;
    const blob = new Blob([JSON.stringify(this.simulacion, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    a.click();
    URL.revokeObjectURL(url);
  }
}
