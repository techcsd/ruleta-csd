import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { Boton } from '../../../shared/ui/boton/boton';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, Boton],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly error = signal('');
  protected readonly enviando = signal(false);
  protected readonly tocado = signal(false);

  async ngOnInit(): Promise<void> {
    await this.auth.inicializar();
    if (this.auth.esAdmin()) await this.router.navigateByUrl('/admin');
  }

  protected get emailInvalido(): boolean {
    return !/^\S+@\S+\.\S+$/.test(this.email().trim());
  }

  protected async enviar(ev: Event): Promise<void> {
    ev.preventDefault();
    this.tocado.set(true);
    this.error.set('');
    if (this.emailInvalido || !this.password()) return;
    this.enviando.set(true);
    try {
      const r = await this.auth.iniciarSesion(this.email(), this.password());
      if (r.ok) await this.router.navigateByUrl('/admin');
      else this.error.set(r.error ?? 'No se pudo iniciar sesión.');
    } catch {
      this.error.set('Sin conexión. Revisa tu internet e intenta de nuevo.');
    } finally {
      this.enviando.set(false);
    }
  }
}
