// DEPRECATED (ronda 5, RE-03): imprimir los números ya no tiene sentido (los números se repartían al azar en la puerta y
// no coincidían con los del sistema). Sin ruta ni entrada de menú: el archivo se conserva, igual que RuletaWheel y
// preseleccion. /admin/numeros/imprimir redirige a Participantes.
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { Boton } from '../../../shared/ui/boton/boton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { FILAS_HOJA, OPCIONES_IMPRESION_INICIALES, paginarNumeros } from '../../../shared/utils/imprimir-numeros';
import { AdminContexto } from '../admin-contexto';

// Vista imprimible de los números para repartir (fuera del shell del panel: la hoja no lleva menú).
// A4, 2 columnas × 5 filas (10 por hoja), blanco y negro. PRIVACIDAD: solo número y nombre, nunca la categoría.
@Component({
  selector: 'app-numeros-imprimir',
  imports: [RouterLink, Boton],
  templateUrl: './numeros-imprimir.html',
  styleUrl: './numeros-imprimir.scss',
})
export class NumerosImprimir {
  protected readonly ctx = inject(AdminContexto);
  private readonly svc = inject(ParticipantesService);
  private readonly toast = inject(ToastService);

  protected readonly cargando = signal(true);
  protected readonly incluirAusentes = signal(OPCIONES_IMPRESION_INICIALES.incluirAusentes);
  protected readonly incluirPrueba = signal(OPCIONES_IMPRESION_INICIALES.incluirPrueba);
  protected readonly filasPorHoja = FILAS_HOJA;

  protected readonly hojas = computed(() =>
    paginarNumeros(this.svc.participantes(), { incluirAusentes: this.incluirAusentes(), incluirPrueba: this.incluirPrueba() }),
  );
  protected readonly total = computed(() => this.hojas().reduce((n, h) => n + h.length, 0));

  constructor() {
    effect(() => {
      const sid = this.ctx.sorteoId();
      if (!sid) return;
      untracked(() => void this.cargar(sid));
    });
    void this.ctx.iniciar().catch(() => this.toast.error('No se pudieron cargar los sorteos.'));
  }

  private async cargar(sid: string): Promise<void> {
    this.cargando.set(true);
    try {
      await this.svc.cargarSorteo(sid);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  protected imprimir(): void {
    window.print();
  }
}
