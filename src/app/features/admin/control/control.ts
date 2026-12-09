import { Component, DestroyRef, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RealtimeChannel } from '@supabase/supabase-js';
import { NumerosService } from '../../../core/data/numeros.service';
import { RealtimeService } from '../../../core/data/realtime.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { SorteosService } from '../../../core/data/sorteos.service';
import { ResultadoAdmin } from '../../../core/models/resultado.model';
import { SupabaseService } from '../../../core/supabase/supabase.service';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';

// Control en vivo (móvil primero): arma la ruleta, ve cuántos números quedan y deshace un giro
// cuyo ganador no está en la sala ("No estaba presente"). Nada de esto se pinta en la pantalla proyectada.
@Component({
  selector: 'app-admin-control',
  imports: [RouterLink, Skeleton],
  templateUrl: './control.html',
  styleUrl: './control.scss',
})
export class AdminControl implements OnInit {
  protected readonly ctx = inject(AdminContexto);
  protected readonly sorteos = inject(SorteosService);
  private readonly numerosSvc = inject(NumerosService);
  private readonly resSvc = inject(ResultadosService);
  private readonly realtime = inject(RealtimeService);
  private readonly sb = inject(SupabaseService).client;
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly ultimos = signal<ResultadoAdmin[]>([]);
  protected readonly enJuego = signal<number | null>(null);
  protected readonly cargando = signal(true);
  protected readonly sinConexion = signal(false);
  protected readonly cambiandoHabilitador = signal(false);
  protected readonly ausentando = signal<string | null>(null);

  private canal?: RealtimeChannel;
  private temporizador?: ReturnType<typeof setInterval>;
  private silencioHasta = 0;

  protected readonly activo = this.sorteos.activo;
  protected readonly modoRespaldo = computed(() => !!this.activo()?.respaldo_premio_id);

  constructor() {
    this.destroyRef.onDestroy(() => {
      clearInterval(this.temporizador);
      if (this.canal) void this.sb.removeChannel(this.canal);
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.ctx.iniciar();
      await this.sondear(true);
    } catch {
      this.sinConexion.set(true);
    }
    this.cargando.set(false);
    this.temporizador = setInterval(() => {
      if (!document.hidden) void this.sondear();
    }, 3000);
    this.canal = this.sb
      .channel('control-resultados')
      .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'resultados' }, () => void this.sondear(true))
      .on('postgres_changes', { event: 'UPDATE', schema: 'ruleta', table: 'sorteos' }, () => void this.sondear(true))
      .subscribe();
  }

  // Habilitador + números en juego + últimos giros vigentes.
  private async sondear(forzar = false): Promise<void> {
    if (!forzar && Date.now() < this.silencioHasta) return;
    try {
      await this.sorteos.refrescarActivo();
      const s = this.sorteos.activo();
      if (!s) {
        this.ultimos.set([]);
        this.enJuego.set(null);
      } else {
        const [res, pozo] = await Promise.all([
          this.resSvc.listarAdmin(s.id),
          s.respaldo_premio_id ? this.numerosSvc.respaldo(s.id) : this.numerosSvc.enJuego(s.id),
        ]);
        this.ultimos.set(res.slice(0, 5));
        this.enJuego.set(pozo.length);
      }
      this.sinConexion.set(false);
    } catch {
      this.sinConexion.set(true);
    }
  }

  // El interruptor que se toca delante de la gente: arma / bloquea la ruleta.
  protected async alternarHabilitador(): Promise<void> {
    const s = this.activo();
    if (!s || this.cambiandoHabilitador()) return;
    this.cambiandoHabilitador.set(true);
    try {
      await this.sorteos.alternar(s.id, 'giro_habilitado', !s.giro_habilitado);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cambiandoHabilitador.set(false);
      this.silencioHasta = Date.now() + 1500;
    }
  }

  // RC16: el ganador no está en la sala. Se anula su resultado, queda fuera del bote y el premio vuelve al stock.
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
      const f = await this.resSvc.marcarAusente(r.id);
      this.toast.ok(`Premio devuelto al stock: ${f.premio_descripcion} · el número ${f.numero ?? '—'} queda fuera.`);
      const s = this.activo();
      if (s) this.realtime.anunciarCambioNumeros(s.id);
      await this.sondear(true);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.ausentando.set(null);
    }
  }
}
