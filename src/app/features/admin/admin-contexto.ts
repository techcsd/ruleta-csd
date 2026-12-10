import { Injectable, computed, inject, signal } from '@angular/core';
import { CategoriasService } from '../../core/data/categorias.service';
import { SorteosService } from '../../core/data/sorteos.service';

// Qué sorteo / categoría se está administrando (compartido entre las pantallas de admin).
@Injectable({ providedIn: 'root' })
export class AdminContexto {
  private readonly sorteosSvc = inject(SorteosService);
  private readonly categoriasSvc = inject(CategoriasService);

  readonly sorteoId = signal<string | null>(null);
  readonly categoriaId = signal<string | null>(null);
  readonly listo = signal(false);

  readonly sorteo = computed(() => this.sorteosSvc.sorteos().find((s) => s.id === this.sorteoId()) ?? null);
  readonly categoria = computed(() => this.categoriasSvc.categorias().find((c) => c.id === this.categoriaId()) ?? null);

  private iniciando?: Promise<void>;

  iniciar(): Promise<void> {
    this.iniciando ??= this.arrancar();
    return this.iniciando;
  }

  private async arrancar(): Promise<void> {
    // con el sorteo ya elegido (navegación entre pantallas) sorteos y categorías no dependen el uno del otro
    if (this.sorteoId()) {
      await Promise.all([this.sorteosSvc.cargar(), this.cargarCategorias()]);
    } else {
      await this.sorteosSvc.cargar();
      const lista = this.sorteosSvc.sorteos();
      this.sorteoId.set((this.sorteosSvc.activo() ?? lista[0])?.id ?? null);
      await this.cargarCategorias();
    }
    this.listo.set(true);
  }

  async elegirSorteo(id: string): Promise<void> {
    this.sorteoId.set(id);
    this.categoriaId.set(null);
    await this.cargarCategorias();
  }

  elegirCategoria(id: string | null): void {
    this.categoriaId.set(id);
  }

  // Recarga las categorías del sorteo elegido y asegura una categoría seleccionada.
  async cargarCategorias(): Promise<void> {
    const sid = this.sorteoId();
    if (!sid) return;
    const cats = await this.categoriasSvc.cargar(sid);
    const actual = this.categoriaId();
    if (!actual || !cats.some((c) => c.id === actual)) {
      this.categoriaId.set(cats.find((c) => c.activa)?.id ?? cats[0]?.id ?? null);
    }
  }
}
