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
  // RE-03 (ronda 5): imprimir números ya no existe. El enlace guardado lleva a Participantes; el componente queda DEPRECATED en el repo.
  { path: 'admin/numeros/imprimir', pathMatch: 'full', redirectTo: 'admin/numeros' },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () => import('./features/admin/admin-shell/admin-shell').then((m) => m.AdminShell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: aterrizajeAdmin },
      { path: 'control', loadComponent: () => import('./features/admin/control/control').then((m) => m.AdminControl) },
      { path: 'sorteos', loadComponent: () => import('./features/admin/sorteos/sorteos').then((m) => m.AdminSorteos) },
      { path: 'categorias', loadComponent: () => import('./features/admin/categorias/categorias').then((m) => m.AdminCategorias) },
      { path: 'premios', loadComponent: () => import('./features/admin/premios/premios').then((m) => m.AdminPremios) },
      { path: 'numeros', loadComponent: () => import('./features/admin/numeros/numeros').then((m) => m.AdminNumeros) },
      // los marcadores de la ronda 2 siguen funcionando
      { path: 'participantes', pathMatch: 'full', redirectTo: 'numeros' },
      { path: 'revision', loadComponent: () => import('./features/admin/revision/revision').then((m) => m.AdminRevision) },
      { path: 'inventario', loadComponent: () => import('./features/admin/inventario/inventario').then((m) => m.AdminInventario) },
      { path: 'respaldo', loadComponent: () => import('./features/admin/respaldo/respaldo').then((m) => m.AdminRespaldo) },
      // DEPRECATED (ronda 3): el amaño ahora es la asignación de números a categorías. La pantalla, el servicio y la
      // tabla siguen en el repo pero ya no tienen ruta ni entrada en el menú.
      { path: 'preseleccion', pathMatch: 'full', redirectTo: 'numeros' },
      { path: 'resultados', loadComponent: () => import('./features/admin/resultados/resultados').then((m) => m.AdminResultados) },
      { path: '**', redirectTo: '' },
    ],
  },
  { path: '**', redirectTo: '' },
];
