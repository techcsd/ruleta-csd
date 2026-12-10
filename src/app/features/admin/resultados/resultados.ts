import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { CategoriasService } from '../../../core/data/categorias.service';
import { PremiosService } from '../../../core/data/premios.service';
import { RealtimeService } from '../../../core/data/realtime.service';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { ResultadoAdmin } from '../../../core/models/resultado.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { IconoPremio } from '../../../shared/ui/icono-premio/icono-premio';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { etiquetaUnidad } from '../../../shared/utils/premios';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-resultados',
  imports: [DatePipe, DecimalPipe, Boton, Skeleton, IconoPremio],
  templateUrl: './resultados.html',
})
export class AdminResultados {
  protected readonly ctx = inject(AdminContexto);
  private readonly svc = inject(ResultadosService);
  private readonly categoriasSvc = inject(CategoriasService);
  private readonly premiosSvc = inject(PremiosService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly realtime = inject(RealtimeService);
  protected readonly ausentando = signal<string | null>(null);

  protected readonly resultados = signal<ResultadoAdmin[]>([]);
  protected readonly cargando = signal(false);
  protected readonly cargado = signal(false);
  // por defecto solo los vigentes; los anulados (reinicio de resultados) se pueden consultar
  protected readonly verAnulados = signal(false);
  protected readonly unidad = etiquetaUnidad;
  // cantidad total de cada premio (para mostrar "2 de 2")
  private readonly cantidades = signal(new Map<string, number>());

  protected maxCantidad(r: ResultadoAdmin): number | null {
    return r.premio_id ? (this.cantidades().get(r.premio_id) ?? null) : null;
  }

  constructor() {
    effect(() => {
      const id = this.ctx.sorteoId();
      const anulados = this.verAnulados();
      if (id) void this.cargar(id, anulados);
    });
  }

  // Misma acción y confirmación que en Control en vivo.
  protected async noEstabaPresente(r: ResultadoAdmin): Promise<void> {
    if (this.ausentando()) return;
    const quien = `${r.nombre_participante}${r.numero_participante !== null ? ` (Nº ${r.numero_participante})` : ''}`;
    const ok = await this.confirm.confirmar({
      titulo: 'No estaba presente',
      mensaje: `¿Marcar a ${quien} como no presente? Se anula su resultado y el ${r.premio_descripcion} vuelve al stock.`,
      textoConfirmar: 'Sí, no estaba',
      peligro: true,
    });
    if (!ok) return;
    this.ausentando.set(r.id);
    try {
      const f = await this.svc.marcarAusente(r.id);
      this.toast.ok(`Premio devuelto al stock: ${f.premio_descripcion} · el número ${f.numero ?? '—'} queda fuera.`);
      const s = this.ctx.sorteoId();
      if (s) this.realtime.anunciarCambioNumeros(s);
      await this.cargar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.ausentando.set(null);
    }
  }

  protected async cargar(id = this.ctx.sorteoId(), anulados = this.verAnulados()): Promise<void> {
    if (!id) return;
    this.cargando.set(true);
    try {
      const ids = this.categoriasSvc.categorias().map((c) => c.id);
      const [lista, premios] = await Promise.all([this.svc.listarAdmin(id, anulados), ids.length ? this.premiosSvc.listarDeCategorias(ids) : Promise.resolve([])]);
      this.cantidades.set(new Map(premios.map((p) => [p.id, p.cantidad])));
      this.resultados.set(lista);
      this.cargado.set(true);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }
}
