import { Component, inject } from '@angular/core';
import { Boton } from '../boton/boton';
import { Modal } from '../modal/modal';
import { ConfirmService } from './confirm.service';

@Component({
  selector: 'app-confirm-modal',
  imports: [Modal, Boton],
  templateUrl: './confirm-modal.html',
  styleUrl: './confirm-modal.scss',
})
export class ConfirmModal {
  protected readonly confirm = inject(ConfirmService);
}
