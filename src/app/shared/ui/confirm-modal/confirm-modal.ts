import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Boton } from '../boton/boton';
import { Modal } from '../modal/modal';
import { ConfirmService } from './confirm.service';

@Component({
  selector: 'app-confirm-modal',
  imports: [Modal, Boton, FormsModule],
  templateUrl: './confirm-modal.html',
  styleUrl: './confirm-modal.scss',
})
export class ConfirmModal {
  protected readonly confirm = inject(ConfirmService);
  protected readonly texto = signal('');
  protected readonly coincide = computed(() => {
    const esperado = this.confirm.pendiente()?.escribir;
    return !esperado || this.texto().trim().toLowerCase() === esperado.trim().toLowerCase();
  });

  constructor() {
    effect(() => {
      this.confirm.pendiente();
      this.texto.set('');
    });
  }
}
