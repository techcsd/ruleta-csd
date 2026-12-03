import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../core/auth/auth.service';
import { Boton } from '../boton/boton';
import { Modal } from '../modal/modal';

// Login en contexto: se abre sobre la vista pública o la presentación sin navegar.
@Component({
  selector: 'app-login-modal',
  imports: [FormsModule, Modal, Boton],
  templateUrl: './login-modal.html',
  styleUrl: './login-modal.scss',
})
export class LoginModal {
  private readonly auth = inject(AuthService);

  readonly abierto = input(false);
  readonly oscuro = input(false);
  readonly cerrar = output<void>();
  readonly exito = output<void>();

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly error = signal('');
  protected readonly enviando = signal(false);
  protected readonly tocado = signal(false);

  protected get emailInvalido(): boolean {
    return !/^\S+@\S+\.\S+$/.test(this.email().trim());
  }

  protected async enviar(ev?: Event): Promise<void> {
    ev?.preventDefault();
    this.tocado.set(true);
    this.error.set('');
    if (this.emailInvalido || !this.password()) return;
    this.enviando.set(true);
    try {
      const r = await this.auth.iniciarSesion(this.email(), this.password());
      if (r.ok) {
        this.password.set('');
        this.tocado.set(false);
        this.exito.emit();
        this.cerrar.emit();
      } else {
        this.error.set(r.error ?? 'No se pudo iniciar sesión.');
      }
    } catch {
      this.error.set('Sin conexión. Revisa tu internet e intenta de nuevo.');
    } finally {
      this.enviando.set(false);
    }
  }
}
