import { Component, DestroyRef, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SonidoService } from '../../core/audio/sonido.service';
import { AuthService } from '../../core/auth/auth.service';
import { RuletaSesion } from '../../core/data/ruleta-sesion.service';
import { Confeti } from '../../shared/ui/confeti/confeti';
import { LoginModal } from '../../shared/ui/login-modal/login-modal';
import { Modal } from '../../shared/ui/modal/modal';
import { Skeleton } from '../../shared/ui/skeleton/skeleton';
import { TarjetaGanador } from '../../shared/ui/tarjeta-ganador/tarjeta-ganador';
import { TiraNumeros } from '../../shared/ui/tira-numeros/tira-numeros';
import { ToastService } from '../../shared/ui/toast/toast.service';
import { etiquetaUnidad } from '../../shared/utils/premios';

// Modo presentación: pantalla completa oscura para proyector. Todo se maneja con teclado.
// Desde la ronda 3 no hay categorías en pantalla (←/→ desaparecen) ni selector de próximo giro (R):
// el "amaño" es la asignación de números a categorías, que se hace en el panel (Números).
@Component({
  selector: 'app-presentacion',
  imports: [DecimalPipe, RouterLink, TiraNumeros, TarjetaGanador, Confeti, LoginModal, Modal, Skeleton],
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
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly tira = viewChild(TiraNumeros);
  protected readonly confeti = viewChild(Confeti);

  protected readonly loginAbierto = signal(false);
  protected readonly ayudaAbierta = signal(false);
  protected readonly pantallaCompleta = signal(false);
  protected readonly cursorOculto = signal(false);
  // "Continuar sin sonido": oculta el aviso de arranque sin silenciar nada de forma permanente
  protected readonly omitirAvisoSonido = signal(false);

  private temporizadorCursor?: ReturnType<typeof setTimeout>;

  protected readonly ultimosGanadores = computed(() => this.s.ganadores().slice(0, 8));
  protected readonly entregados = computed(() => this.s.ganadores().length);
  protected readonly unidad = etiquetaUnidad;

  // Evita que el portátil apague o atenúe la pantalla en pleno evento (se pide de nuevo al volver a la pestaña).
  private bloqueoPantalla: { release(): Promise<void> } | null = null;
  private readonly alVolverVisible = () => {
    if (!document.hidden) void this.mantenerPantalla();
  };

  constructor() {
    // Giro remoto: un admin (el móvil) pidió girar. Esta pantalla lo ejecuta con su animación, sonido y revelación.
    effect(() => {
      if (this.s.solicitudGiro() > 0) untracked(() => this.atenderSolicitud());
    });
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.temporizadorCursor);
      document.removeEventListener('visibilitychange', this.alVolverVisible);
      void this.bloqueoPantalla?.release().catch(() => undefined);
    });
  }

  ngOnInit(): void {
    this.s.activarSolicitudesRemotas();
    void this.s.iniciar();
    this.actividadRaton();
    document.addEventListener('visibilitychange', this.alVolverVisible);
    void this.mantenerPantalla();
  }

  // Orden de giro desde el móvil: se ejecuta YA (sin esperar a refrescar nada). El servidor decide si es válida.
  private atenderSolicitud(): void {
    const t = this.tira();
    if (!t || this.s.ocupado()) return;
    this.sonido.desbloquear();
    void this.s.girar(t, true);
  }

  private async mantenerPantalla(): Promise<void> {
    try {
      const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
      if (wl && !this.bloqueoPantalla) {
        this.bloqueoPantalla = await wl.request('screen');
        // el sistema lo suelta al ocultar la pestaña: se vuelve a pedir al regresar
        (this.bloqueoPantalla as unknown as EventTarget).addEventListener?.('release', () => (this.bloqueoPantalla = null));
      }
    } catch {
      // sin soporte o sin permiso: no pasa nada
    }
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
    const t = this.tira();
    if (t) void this.s.girar(t);
  }

  // La tarjeta avisa cuando ya está en pantalla: fanfarria y confeti salen con su entrada.
  protected alEntrarTarjeta(): void {
    this.sonido.fanfarria();
    this.confeti()?.lanzar(220);
  }

  protected abrirLogin(): void {
    if (!this.auth.esAdmin()) this.loginAbierto.set(true);
  }

  // ---- teclado -------------------------------------------------------------------

  protected tecla(ev: KeyboardEvent): void {
    const destino = ev.target as HTMLElement | null;
    if (destino && /^(INPUT|TEXTAREA|SELECT)$/.test(destino.tagName)) return; // login modal, etc.
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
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
      case 'm':
      case 'M':
        this.sonido.alternarSilencio();
        break;
      case '?':
        this.ayudaAbierta.set(true);
        break;
    }
  }
}
