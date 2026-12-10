import { Component, DestroyRef, ElementRef, computed, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SonidoService } from '../../core/audio/sonido.service';
import { AuthService } from '../../core/auth/auth.service';
import { RuletaSesion } from '../../core/data/ruleta-sesion.service';
import { Confeti } from '../../shared/ui/confeti/confeti';
import { LoginModal } from '../../shared/ui/login-modal/login-modal';
import { Modal } from '../../shared/ui/modal/modal';
import { IconoPremio } from '../../shared/ui/icono-premio/icono-premio';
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
  imports: [DecimalPipe, RouterLink, IconoPremio, TiraNumeros, TarjetaGanador, Confeti, LoginModal, Modal, Skeleton],
  providers: [RuletaSesion],
  templateUrl: './presentacion.html',
  styleUrl: './presentacion.scss',
  host: {
    '(document:keydown)': 'tecla($event)',
    '(document:mousemove)': 'actividadRaton()',
    '(document:pointerdown)': 'actividadRaton()',
    '(document:click)': 'clicFuera($event)',
    '(document:fullscreenchange)': 'sincronizarPantallaCompleta()',
  },
})
export class Presentacion implements OnInit {
  protected readonly s = inject(RuletaSesion);
  protected readonly auth = inject(AuthService);
  protected readonly sonido = inject(SonidoService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly anfitrion = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly tira = viewChild(TiraNumeros);
  protected readonly confeti = viewChild(Confeti);
  private readonly botonMenu = viewChild<ElementRef<HTMLButtonElement>>('botonMenu');

  protected readonly loginAbierto = signal(false);
  protected readonly ayudaAbierta = signal(false);
  // menú "···" de la esquina (RD-01): con él abierto, Espacio lo cierra y NO gira
  protected readonly menuAbierto = signal(false);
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
    // un giro (por teclado, botón o móvil) cierra el menú
    effect(() => {
      if (this.s.ocupado()) untracked(() => this.menuAbierto.set(false));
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

  // ---- menú "···" ------------------------------------------------------------------

  private itemsMenu(): HTMLElement[] {
    return Array.from(this.anfitrion.nativeElement.querySelectorAll<HTMLElement>('.pres__menu [role="menuitem"]'));
  }

  protected alternarMenu(): void {
    if (this.menuAbierto()) this.cerrarMenu();
    else {
      this.menuAbierto.set(true);
      // el foco entra al menú en cuanto se pinta
      setTimeout(() => this.itemsMenu()[0]?.focus());
    }
  }

  protected cerrarMenu(devolverFoco = true): void {
    if (!this.menuAbierto()) return;
    this.menuAbierto.set(false);
    if (devolverFoco) this.botonMenu()?.nativeElement.focus();
  }

  // clic fuera del menú (y fuera de su botón) lo cierra
  protected clicFuera(ev: MouseEvent): void {
    if (!this.menuAbierto()) return;
    const destino = ev.target as HTMLElement | null;
    if (destino?.closest('.pres__menu-ancla')) return;
    this.cerrarMenu(false);
  }

  // Elegir una opción: se ejecuta y el menú se cierra.
  protected elegir(accion: 'sonido' | 'pantalla' | 'atajos' | 'entrar' | 'panel'): void {
    this.cerrarMenu(accion === 'sonido' || accion === 'pantalla');
    if (accion === 'sonido') this.sonido.alternarSilencio();
    else if (accion === 'pantalla') void this.alternarPantallaCompleta();
    else if (accion === 'atajos') this.ayudaAbierta.set(true);
    else if (accion === 'entrar') this.abrirLogin();
  }

  // Teclado con el menú abierto: Esc cierra, Espacio cierra (NO gira), flechas y Tab circulan dentro.
  private teclaConMenu(ev: KeyboardEvent): void {
    const items = this.itemsMenu();
    const i = items.indexOf(document.activeElement as HTMLElement);
    switch (ev.key) {
      case 'Escape':
      case ' ':
        ev.preventDefault();
        this.cerrarMenu();
        break;
      case 'ArrowDown':
        ev.preventDefault();
        items[(i + 1) % items.length]?.focus();
        break;
      case 'ArrowUp':
        ev.preventDefault();
        items[(i <= 0 ? items.length : i) - 1]?.focus();
        break;
      case 'Tab':
        // foco atrapado: el Tab recorre solo las opciones del menú
        ev.preventDefault();
        items[ev.shiftKey ? (i <= 0 ? items.length : i) - 1 : (i + 1) % items.length]?.focus();
        break;
    }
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

    // con el menú abierto, ninguna tecla gira: Espacio lo cierra (nadie debe girar por accidente buscando el sonido)
    if (this.menuAbierto() && !this.s.ganadorRevelado()) {
      this.teclaConMenu(ev);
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
