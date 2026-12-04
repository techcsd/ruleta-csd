import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SonidoService } from '../../core/audio/sonido.service';
import { AuthService } from '../../core/auth/auth.service';
import { PreseleccionService } from '../../core/data/preseleccion.service';
import { RuletaSesion } from '../../core/data/ruleta-sesion.service';
import { Participante } from '../../core/models/participante.model';
import { Confeti } from '../../shared/ui/confeti/confeti';
import { LoginModal } from '../../shared/ui/login-modal/login-modal';
import { Modal } from '../../shared/ui/modal/modal';
import { RuletaWheel } from '../../shared/ui/ruleta-wheel/ruleta-wheel';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { TarjetaGanador } from '../../shared/ui/tarjeta-ganador/tarjeta-ganador';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { etiquetaUnidad, nombreCortoPremio } from '../../shared/utils/premios';

const sinAcentos = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Modo presentación: pantalla completa oscura para proyector. Todo se maneja con teclado.
// Nada de la preselección se pinta aquí: el selector (R) solo aparece cuando se invoca.
@Component({
  selector: 'app-presentacion',
  imports: [DecimalPipe, RouterLink, RuletaWheel, TarjetaGanador, Confeti, LoginModal, Modal, Skeleton],
  providers: [RuletaSesion],
  templateUrl: './presentacion.html',
  styleUrl: './presentacion.scss',
  host: {
    '(document:keydown)': 'tecla($event)',
    '(document:mousemove)': 'actividadRaton()',
    '(document:pointerdown)': 'actividadRaton()',
    '(document:fullscreenchange)': 'sincronizarPantallaCompleta()',
  },
})
export class Presentacion implements OnInit {
  protected readonly s = inject(RuletaSesion);
  protected readonly auth = inject(AuthService);
  protected readonly sonido = inject(SonidoService);
  private readonly preSvc = inject(PreseleccionService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly rueda = viewChild(RuletaWheel);
  protected readonly confeti = viewChild(Confeti);

  protected readonly loginAbierto = signal(false);
  protected readonly ayudaAbierta = signal(false);
  protected readonly selectorAbierto = signal(false);
  protected readonly filtro = signal('');
  protected readonly pantallaCompleta = signal(false);
  protected readonly cursorOculto = signal(false);

  private temporizadorCursor?: ReturnType<typeof setTimeout>;

  // candidatos del selector rápido (máx. 9, filtrables al escribir)
  protected readonly candidatos = computed<Participante[]>(() => {
    const q = sinAcentos(this.filtro().trim());
    const lista = this.s.elegibles();
    return (q ? lista.filter((p) => sinAcentos(p.nombre).includes(q)) : lista).slice(0, 9);
  });

  protected readonly ultimosGanadores = computed(() => this.s.ganadores().slice(0, 8));
  protected readonly nombreCorto = nombreCortoPremio;
  protected readonly unidad = etiquetaUnidad;

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.temporizadorCursor));
  }

  ngOnInit(): void {
    void this.s.iniciar();
    this.actividadRaton();
  }

  // ---- ratón / pantalla completa -------------------------------------------------

  protected actividadRaton(): void {
    this.cursorOculto.set(false);
    clearTimeout(this.temporizadorCursor);
    this.temporizadorCursor = setTimeout(() => this.cursorOculto.set(true), 3000);
  }

  protected sincronizarPantallaCompleta(): void {
    this.pantallaCompleta.set(!!document.fullscreenElement);
  }

  protected async alternarPantallaCompleta(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      this.toast.info('Tu navegador no permitió la pantalla completa.');
    }
  }

  // ---- acciones ------------------------------------------------------------------

  protected girar(): void {
    this.sonido.desbloquear();
    const r = this.rueda();
    if (r) void this.s.girar(r);
  }

  // La tarjeta avisa cuando ya está en pantalla: fanfarria y confeti salen con su entrada.
  protected alEntrarTarjeta(): void {
    this.sonido.fanfarria();
    this.confeti()?.lanzar(220);
  }

  protected abrirLogin(): void {
    if (!this.auth.esAdmin()) this.loginAbierto.set(true);
  }

  private abrirSelector(): void {
    if (!this.auth.esAdmin()) return;
    this.filtro.set('');
    this.selectorAbierto.set(true);
  }

  private async elegirGanador(p: Participante): Promise<void> {
    this.selectorAbierto.set(false); // se cierra al instante
    const pid = this.s.premioId();
    if (!pid) return;
    try {
      await this.preSvc.fijar(pid, p.id);
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  private async limpiarGanador(): Promise<void> {
    this.selectorAbierto.set(false);
    const pid = this.s.premioId();
    if (!pid) return;
    try {
      await this.preSvc.limpiar(pid);
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  // ---- teclado -------------------------------------------------------------------

  protected tecla(ev: KeyboardEvent): void {
    const destino = ev.target as HTMLElement | null;
    if (destino && /^(INPUT|TEXTAREA|SELECT)$/.test(destino.tagName)) return; // login modal, etc.
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

    // selector rápido (R): números 1-9 eligen; 0 / Esc vuelven a aleatorio
    if (this.selectorAbierto()) {
      this.teclaSelector(ev);
      return;
    }

    if (this.loginAbierto()) return;
    if (this.ayudaAbierta()) {
      if (ev.key === '?' || ev.key === 'Escape') this.ayudaAbierta.set(false);
      return;
    }

    // con la tarjeta del ganador abierta, Espacio / Enter la cierran (Esc lo hace la tarjeta)
    if (this.s.ganadorRevelado()) {
      if (ev.key === ' ' || ev.key === 'Enter') {
        ev.preventDefault();
        void this.s.descartarGanador();
      }
      return;
    }

    switch (ev.key) {
      case ' ':
        ev.preventDefault();
        if (!ev.repeat && this.s.puedeGirar() && !this.s.ocupado()) this.girar();
        break;
      case 'f':
      case 'F':
        void this.alternarPantallaCompleta();
        break;
      case 'l':
      case 'L':
        this.abrirLogin();
        break;
      case 'r':
      case 'R':
        this.abrirSelector();
        break;
      case 'm':
      case 'M':
        this.sonido.alternarSilencio();
        break;
      case '?':
        this.ayudaAbierta.set(true);
        break;
      case 'ArrowRight':
        void this.s.moverCategoria(1);
        break;
      case 'ArrowLeft':
        void this.s.moverCategoria(-1);
        break;
    }
  }

  private teclaSelector(ev: KeyboardEvent): void {
    const k = ev.key;
    ev.preventDefault();
    if (k === 'r' || k === 'R') {
      this.selectorAbierto.set(false); // cerrar sin cambiar nada
    } else if (k === '0' || k === 'Escape') {
      void this.limpiarGanador();
    } else if (/^[1-9]$/.test(k)) {
      const p = this.candidatos()[Number(k) - 1];
      if (p) void this.elegirGanador(p);
    } else if (k === 'Backspace') {
      this.filtro.update((f) => f.slice(0, -1));
    } else if (k.length === 1 && !ev.repeat) {
      this.filtro.update((f) => (f + k).slice(0, 24));
    }
  }
}
