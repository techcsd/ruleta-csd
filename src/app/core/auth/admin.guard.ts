import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const adminGuard: CanActivateFn = async () => {
  // inyectar ANTES de cualquier await (después ya no hay contexto de inyección)
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.inicializar();
  return auth.esAdmin() ? true : router.createUrlTree(['/admin/login']);
};
