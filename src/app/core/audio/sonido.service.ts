import { Injectable, signal } from '@angular/core';

const CLAVE = 'ruleta-csd-silencio';

// Sonidos sintetizados con Web Audio (sin archivos). El contexto se crea en el primer
// gesto del usuario para respetar el bloqueo de autoplay de los navegadores.
@Injectable({ providedIn: 'root' })
export class SonidoService {
  private ctx?: AudioContext;
  private ultimoTick = 0;
  private readonly _silenciado = signal(this.leer());
  readonly silenciado = this._silenciado.asReadonly();
  // false hasta que el navegador permite sonar (hace falta un toque/tecla en la pantalla una vez)
  private readonly _listo = signal(false);
  readonly listo = this._listo.asReadonly();

  constructor() {
    if (typeof document !== 'undefined') {
      const abrir = () => this.desbloquear();
      document.addEventListener('pointerdown', abrir, { once: true, passive: true });
      document.addEventListener('keydown', abrir, { once: true });
    }
  }

  private leer(): boolean {
    try {
      return localStorage.getItem(CLAVE) === '1'; // por defecto: sonido activado
    } catch {
      return false;
    }
  }

  alternarSilencio(): void {
    const v = !this._silenciado();
    this._silenciado.set(v);
    try {
      localStorage.setItem(CLAVE, v ? '1' : '0');
    } catch {
      // sin almacenamiento: se queda en memoria
    }
    if (!v) this.desbloquear();
  }

  desbloquear(): void {
    try {
      this.ctx ??= new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      this.ctx.onstatechange = () => this._listo.set(this.ctx?.state === 'running');
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this._listo.set(this.ctx.state === 'running');
    } catch {
      // sin Web Audio: se ignora
    }
  }

  // Tic corto cuando el puntero cruza un segmento (limitado a ~1 cada 40 ms).
  tick(): void {
    const c = this.ctx;
    if (!c || this._silenciado() || c.state !== 'running') return;
    const ahora = c.currentTime;
    if (ahora - this.ultimoTick < 0.04) return;
    this.ultimoTick = ahora;
    this.tono(c, 1250 + Math.random() * 120, ahora, 0.035, 'square', 0.05);
  }

  // Fanfarria breve al revelar al ganador.
  fanfarria(): void {
    const c = this.ctx;
    if (!c || this._silenciado() || c.state !== 'running') return;
    const t = c.currentTime + 0.02;
    const notas = [523.25, 659.25, 783.99, 1046.5]; // Do Mi Sol Do
    notas.forEach((f, i) => this.tono(c, f, t + i * 0.11, 0.22, 'triangle', 0.16));
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => this.tono(c, f, t + 0.5, 0.9, 'sawtooth', 0.05));
  }

  private tono(c: AudioContext, freq: number, inicio: number, dur: number, tipo: OscillatorType, vol: number): void {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = tipo;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, inicio);
    gain.gain.exponentialRampToValueAtTime(vol, inicio + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, inicio + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(inicio);
    osc.stop(inicio + dur + 0.02);
  }
}
