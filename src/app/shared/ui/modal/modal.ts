import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'app-modal',
  templateUrl: './modal.html',
  styleUrl: './modal.scss',
  host: { '(document:keydown.escape)': 'alEscape()' },
})
export class Modal {
  readonly abierto = input(false);
  readonly titulo = input('');
  readonly ancho = input<'sm' | 'md' | 'lg'>('md');
  readonly oscuro = input(false);
  // mientras algo está en curso (importando, leyendo una foto…) el modal no se puede cerrar
  readonly bloqueado = input(false);
  readonly cerrar = output<void>();

  private readonly dialogo = viewChild<ElementRef<HTMLElement>>('dialogo');

  constructor() {
    // al abrir: enfoca el primer campo [autofocus] o el propio diálogo
    effect(() => {
      if (!this.abierto()) return;
      queueMicrotask(() => {
        const el = this.dialogo()?.nativeElement;
        (el?.querySelector<HTMLElement>('[autofocus]') ?? el)?.focus();
      });
    });
  }

  protected alEscape(): void {
    this.pedirCierre();
  }

  protected pedirCierre(): void {
    if (this.abierto() && !this.bloqueado()) this.cerrar.emit();
  }
}
