import { Routes } from '@angular/router';
import { adminGuard } from './core/auth/admin.guard';

// En pantallas pequeñas el panel abre directo en el control en vivo.
const aterrizajeAdmin = () => (typeof matchMedia === 'function' && matchMedia('(max-width: 768px)').matches ? 'control' : 'sorteos');

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./features/publico/vista-publica').then((m) => m.VistaPublica),
  },
  {
    path: 'presentacion',
    loadComponent: () => import('./features/presentacion/presentacion').then((m) => m.Presentacion),
  },
  {
    path: 'admin/login',
    loadComponent: () => import('./features/admin/login/login').then((m) => m.Login),
  },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () => import('./features/admin/admin-shell/admin-shell').then((m) => m.AdminShell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: aterrizajeAdmin },
      { path: 'control', loadComponent: () => import('./features/admin/control/control').then((m) => m.AdminControl) },
      { path: 'sorteos', loadComponent: () => import('./features/admin/sorteos/sorteos').then((m) => m.AdminSorteos) },
      { path: 'categorias', loadComponent: () => import('./features/admin/categorias/categorias').then((m) => m.AdminCategorias) },
      { path: 'participantes', loadComponent: () => import('./features/admin/participantes/participantes').then((m) => m.AdminParticipantes) },
      { path: 'preseleccion', loadComponent: () => import('./features/admin/preseleccion/preseleccion').then((m) => m.AdminPreseleccion) },
      { path: 'resultados', loadComponent: () => import('./features/admin/resultados/resultados').then((m) => m.AdminResultados) },
      { path: '**', redirectTo: '' },
    ],
  },
  { path: '**', redirectTo: '' },
];
