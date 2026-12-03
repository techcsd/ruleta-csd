import { Component, inject, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PwaService } from './core/pwa/pwa.service';
import { ConfirmModal } from './shared/ui/confirm-modal/confirm-modal';
import { Toast } from './shared/ui/toast/toast';

@Component({
  imports: [RouterOutlet, Toast, ConfirmModal],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App implements OnInit {
  protected readonly pwa = inject(PwaService);

  ngOnInit(): void {
    this.pwa.iniciar();
  }
}
