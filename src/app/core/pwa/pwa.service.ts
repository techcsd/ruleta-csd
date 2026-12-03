import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';
import { ToastService } from '../../shared/ui/toast/toast.service';

// Aviso de nueva versión (con botón para recargar) y estado de conexión.
@Injectable({ providedIn: 'root' })
export class PwaService {
  private readonly sw = inject(SwUpdate, { optional: true });
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _enLinea = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
  readonly enLinea = this._enLinea.asReadonly();

  iniciar(): void {
    const subir = () => this._enLinea.set(true);
    const bajar = () => this._enLinea.set(false);
    window.addEventListener('online', subir);
    window.addEventListener('offline', bajar);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('online', subir);
      window.removeEventListener('offline', bajar);
    });

    if (!this.sw?.isEnabled) return;
    const sub = this.sw.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
      .subscribe(() => {
        this.toast.conAccion('Hay una nueva versión de la Ruleta.', 'Actualizar', () => {
          void this.sw!.activateUpdate().finally(() => document.location.reload());
        });
      });
    const t = setInterval(() => void this.sw!.checkForUpdate().catch(() => undefined), 30 * 60 * 1000);
    this.destroyRef.onDestroy(() => {
      sub.unsubscribe();
      clearInterval(t);
    });
  }
}
