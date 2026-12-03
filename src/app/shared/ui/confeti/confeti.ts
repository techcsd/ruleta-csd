import { Component, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';

interface Particula {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vr: number;
  color: string;
  vida: number;
}

const COLORES = ['#F57C00', '#FFB74D', '#FFFFFF', '#1E88E5', '#2E9E5B', '#E8478B', '#F2B705', '#8E44AD'];

// Confeti en canvas, sin librerías: `lanzar()` dispara una ráfaga desde la parte baja.
@Component({
  selector: 'app-confeti',
  template: '<canvas #lienzo aria-hidden="true"></canvas>',
  styleUrl: './confeti.scss',
})
export class Confeti {
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private particulas: Particula[] = [];
  private raf = 0;
  private ultimo = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.raf));
  }

  lanzar(cantidad = 160): void {
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = this.lienzo().nativeElement;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = window.innerWidth * dpr;
    cv.height = window.innerHeight * dpr;
    const ancho = cv.width;
    const alto = cv.height;
    for (let i = 0; i < cantidad; i++) {
      const lado = i % 2 === 0 ? 0.12 : 0.88; // dos cañones, izquierda y derecha
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.1 + (lado < 0.5 ? 0.35 : -0.35);
      const vel = (14 + Math.random() * 16) * dpr;
      this.particulas.push({
        x: ancho * lado,
        y: alto * 0.95,
        vx: Math.cos(ang) * vel,
        vy: Math.sin(ang) * vel,
        w: (6 + Math.random() * 7) * dpr,
        h: (9 + Math.random() * 9) * dpr,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.4,
        color: COLORES[Math.floor(Math.random() * COLORES.length)],
        vida: 1,
      });
    }
    if (!this.raf) {
      this.ultimo = performance.now();
      this.raf = requestAnimationFrame((t) => this.paso(t, dpr));
    }
  }

  private paso(ahora: number, dpr: number): void {
    const cv = this.lienzo().nativeElement;
    const g = cv.getContext('2d');
    if (!g) return;
    const dt = Math.min(2, (ahora - this.ultimo) / 16.67);
    this.ultimo = ahora;
    g.clearRect(0, 0, cv.width, cv.height);
    for (const p of this.particulas) {
      p.vy += 0.42 * dpr * dt; // gravedad
      p.vx *= 0.992;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.vida -= 0.0045 * dt;
      g.save();
      g.globalAlpha = Math.max(0, Math.min(1, p.vida * 1.6));
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.color;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
    }
    this.particulas = this.particulas.filter((p) => p.vida > 0 && p.y < cv.height + 40);
    if (this.particulas.length) {
      this.raf = requestAnimationFrame((t) => this.paso(t, dpr));
    } else {
      this.raf = 0;
      g.clearRect(0, 0, cv.width, cv.height);
    }
  }
}
