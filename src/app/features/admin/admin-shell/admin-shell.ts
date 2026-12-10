import { Component, inject, OnInit } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { SorteosService } from '../../../core/data/sorteos.service';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './admin-shell.html',
  styleUrl: './admin-shell.scss',
})
export class AdminShell implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly sorteos = inject(SorteosService);
  protected readonly ctx = inject(AdminContexto);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly enlaces = [
    { ruta: 'control', texto: 'Control en vivo' },
    { ruta: 'sorteos', texto: 'Sorteos' },
    { ruta: 'categorias', texto: 'Categorías' },
    { ruta: 'premios', texto: 'Premios' },
    { ruta: 'numeros', texto: 'Participantes' },
    { ruta: 'revision', texto: 'Revisión de datos' },
    { ruta: 'inventario', texto: 'Inventario' },
    { ruta: 'respaldo', texto: 'Respaldo' },
    { ruta: 'resultados', texto: 'Resultados' },
  ];

  ngOnInit(): void {
    this.ctx.iniciar().catch(() => this.toast.error('No se pudieron cargar los sorteos.'));
  }

  protected async salir(): Promise<void> {
    await this.auth.cerrarSesion();
    await this.router.navigateByUrl('/');
  }

  protected cambiarSorteo(ev: Event): void {
    const id = (ev.target as HTMLSelectElement).value;
    this.ctx.elegirSorteo(id).catch(() => this.toast.error('No se pudieron cargar las categorías.'));
  }
}
