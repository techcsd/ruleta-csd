import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { NumerosService } from '../../../core/data/numeros.service';
import { SorteosService } from '../../../core/data/sorteos.service';
import { StockService } from '../../../core/data/stock.service';
import { PremioSobrante } from '../../../core/models/stock.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { IconoPremio } from '../../../shared/ui/icono-premio/icono-premio';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { formatoMoneda } from '../../../shared/utils/moneda';
import { AdminContexto } from '../admin-contexto';

// Rifa de respaldo: se elige un premio SOBRANTE y se sortea entre los PRESENTES (sin mirar categorías).
@Component({
  selector: 'app-admin-respaldo',
  imports: [Boton, Skeleton, IconoPremio],
  templateUrl: './respaldo.html',
  styleUrl: './respaldo.scss',
})
export class AdminRespaldo {
  protected readonly ctx = inject(AdminContexto);
  private readonly stockSvc = inject(StockService);
  private readonly numerosSvc = inject(NumerosService);
  private readonly sorteosSvc = inject(SorteosService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly cargando = signal(false);
  protected readonly sobrantes = signal<PremioSobrante[]>([]);
  protected readonly presentes = signal(0);
  protected readonly trabajando = signal<string | null>(null);
  protected readonly dinero = formatoMoneda;

  protected readonly unidades = computed(() => this.sobrantes().reduce((s, p) => s + p.restantes, 0));
  protected readonly monto = computed(() => this.sobrantes().reduce((s, p) => s + (p.valor ?? 0) * p.restantes, 0));
  protected readonly armado = computed(() => this.ctx.sorteo()?.respaldo_premio_id ?? null);
  protected readonly premioArmado = computed(() => this.sobrantes().find((p) => p.premio_id === this.armado()) ?? null);

  constructor() {
    effect(() => {
      const sid = this.ctx.sorteoId();
      if (!sid) return;
      untracked(() => void this.cargar(sid));
    });
  }

  protected async cargar(sorteoId = this.ctx.sorteoId()): Promise<void> {
    if (!sorteoId) return;
    this.cargando.set(true);
    try {
      const [sobrantes, pozo] = await Promise.all([this.stockSvc.premiosSobrantes(sorteoId), this.numerosSvc.respaldo(sorteoId)]);
      this.sobrantes.set(sobrantes);
      this.presentes.set(pozo.length);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  protected async rifar(p: PremioSobrante): Promise<void> {
    const s = this.ctx.sorteo();
    if (!s) return;
    if (s.estado !== 'activo') {
      this.toast.error('El sorteo no está activo: actívalo en “Sorteos” para que la pantalla pública entre en modo respaldo.');
      return;
    }
    const ok = await this.confirm.confirmar({
      titulo: 'Rifar este premio',
      mensaje: `La pantalla pública pasará a modo respaldo y rifará “${p.descripcion}” entre los ${this.presentes()} presentes. El sorteo normal se pausa hasta que salgas del modo respaldo.`,
      textoConfirmar: 'Activar respaldo',
      peligro: false,
    });
    if (!ok) return;
    this.trabajando.set(p.premio_id);
    try {
      await this.sorteosSvc.fijarRespaldo(s.id, p.premio_id);
      this.toast.ok('Modo respaldo activo. Ahora habilita la ruleta en Control en vivo y gira.');
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.trabajando.set(null);
    }
  }

  protected async salir(): Promise<void> {
    const s = this.ctx.sorteo();
    if (!s) return;
    this.trabajando.set('salir');
    try {
      await this.sorteosSvc.fijarRespaldo(s.id, null);
      this.toast.ok('Saliste del modo respaldo: la pantalla pública vuelve al sorteo normal.');
      await this.cargar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.trabajando.set(null);
    }
  }
}
