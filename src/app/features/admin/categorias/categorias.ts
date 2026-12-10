import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ArticulosService } from '../../../core/data/articulos.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { Participante } from '../../../core/models/participante.model';
import { PremiosService } from '../../../core/data/premios.service';
import { Categoria } from '../../../core/models/categoria.model';
import { Premio } from '../../../core/models/premio.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Modal } from '../../../shared/ui/modal/modal';
import { SelectorIcono } from '../../../shared/ui/selector-icono/selector-icono';
import { SelectorColor } from '../../../shared/ui/selector-color/selector-color';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { HEX_RE, PALETA_RULETA } from '../../../shared/utils/paleta';
import { AdminContexto } from '../admin-contexto';
import { ImportarPremios } from './importar-premios/importar-premios';

// Premio dentro del formulario de la categoría (se guarda todo junto al pulsar "Guardar").
interface PremioBorrador {
  clave: number;
  id?: string; // existe en BD
  descripcion: string;
  valor: string;
  cantidad: number;
  activo: boolean;
  articuloId: string | null; // enlace al catálogo (la descripción y el monto son una COPIA)
  guardarEnCatalogo: boolean;
  icono: string | null; // clave del set de íconos; null = automático (se adivina por el nombre)
}

@Component({
  selector: 'app-admin-categorias',
  imports: [FormsModule, DecimalPipe, Modal, Boton, SelectorColor, SelectorIcono, Skeleton, ImportarPremios],
  templateUrl: './categorias.html',
  styleUrl: './categorias.scss',
})
export class AdminCategorias {
  protected readonly ctx = inject(AdminContexto);
  protected readonly svc = inject(CategoriasService);
  protected readonly premiosSvc = inject(PremiosService);
  protected readonly articulosSvc = inject(ArticulosService);
  private readonly partSvc = inject(ParticipantesService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly modalAbierto = signal(false);
  protected readonly editando = signal<Categoria | null>(null);
  protected readonly nombre = signal('');
  protected readonly color = signal(PALETA_RULETA[0].hex);
  protected readonly borradores = signal<PremioBorrador[]>([]);
  protected readonly tocado = signal(false);
  protected readonly guardando = signal(false);
  protected readonly cargandoPremios = signal(false);
  private claveSiguiente = 1;

  // premios guardados, por categoría (para el resumen de cada fila)
  protected readonly premiosPorCategoria = computed(() => {
    const mapa = new Map<string, Premio[]>();
    for (const p of this.premiosSvc.premios()) mapa.set(p.categoria_id, [...(mapa.get(p.categoria_id) ?? []), p]);
    return mapa;
  });

  // participantes del sorteo por categoría (solo lectura) y categorías con la lista desplegada
  private readonly participantes = signal<Participante[]>([]);
  protected readonly abiertas = signal<ReadonlySet<string>>(new Set());
  protected readonly participantesPorCategoria = computed(() => {
    const mapa = new Map<string, Participante[]>();
    for (const p of this.participantes()) mapa.set(p.categoria_id, [...(mapa.get(p.categoria_id) ?? []), p]);
    return mapa;
  });

  // Marca / desmarca a un participante como preferencial (pesa más al sortear un premio premium).
  protected async alternarPreferencial(p: Participante): Promise<void> {
    const nuevo = !p.preferencial;
    try {
      await this.partSvc.marcarPreferencial([p.id], nuevo);
      this.participantes.update((l) => l.map((x) => (x.id === p.id ? { ...x, preferencial: nuevo } : x)));
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected alternarParticipantes(id: string): void {
    const n = new Set(this.abiertas());
    if (!n.delete(id)) n.add(id);
    this.abiertas.set(n);
  }

  private async cargarParticipantes(): Promise<void> {
    const sorteoId = this.ctx.sorteoId();
    if (!sorteoId) return;
    try {
      this.participantes.set(await this.partSvc.listarSorteo(sorteoId));
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  constructor() {
    effect(() => {
      this.svc.categorias(); // al cambiar las categorías o el sorteo se vuelve a pedir
      void this.cargarParticipantes();
    });
    // al cambiar las categorías (otro sorteo, alta, baja) se vuelven a pedir sus premios
    effect(() => {
      const ids = this.svc.categorias().map((c) => c.id);
      void this.cargarPremios(ids);
    });
  }

  private async cargarPremios(ids: string[]): Promise<void> {
    this.cargandoPremios.set(true);
    try {
      await this.premiosSvc.cargarDeSorteo(ids);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargandoPremios.set(false);
    }
  }

  protected get nombreInvalido(): boolean {
    return this.nombre().trim().length < 2;
  }
  protected get colorInvalido(): boolean {
    return !HEX_RE.test(this.color());
  }
  protected valorInvalido(p: PremioBorrador): boolean {
    const v = p.valor.trim();
    return v !== '' && (isNaN(Number(v)) || Number(v) < 0);
  }
  protected descripcionInvalida(p: PremioBorrador): boolean {
    return p.descripcion.trim().length < 2;
  }
  protected cantidadInvalida(p: PremioBorrador): boolean {
    return !Number.isInteger(p.cantidad) || p.cantidad < 1;
  }
  protected get premiosInvalidos(): boolean {
    return this.borradores().some((p) => this.descripcionInvalida(p) || this.valorInvalido(p) || this.cantidadInvalida(p));
  }

  private nuevoBorrador(): PremioBorrador {
    return { clave: this.claveSiguiente++, descripcion: '', valor: '', cantidad: 1, activo: true, articuloId: null, guardarEnCatalogo: false, icono: null };
  }

  // ---- importar premios desde un documento (Excel/CSV, PDF, Word o foto) -----------------------------------
  protected readonly importAbierto = signal(false);

  protected async alImportarPremios(): Promise<void> {
    await this.ctx.cargarCategorias();
    await this.cargarPremios(this.svc.categorias().map((c) => c.id));
  }

  protected nueva(): void {
    void this.articulosSvc.cargar().catch(() => undefined);
    this.editando.set(null);
    this.nombre.set('');
    // sugiere el siguiente color de la paleta
    this.color.set(PALETA_RULETA[this.svc.categorias().length % PALETA_RULETA.length].hex);
    this.borradores.set([this.nuevoBorrador()]);
    this.tocado.set(false);
    this.modalAbierto.set(true);
  }

  protected editar(c: Categoria): void {
    void this.articulosSvc.cargar().catch(() => undefined);
    this.editando.set(c);
    this.nombre.set(c.nombre);
    this.color.set(c.color);
    this.borradores.set(
      (this.premiosPorCategoria().get(c.id) ?? []).map((p) => ({
        clave: this.claveSiguiente++,
        id: p.id,
        descripcion: p.descripcion,
        valor: p.valor?.toString() ?? '',
        cantidad: p.cantidad,
        activo: p.activo,
        articuloId: p.articulo_id ?? null,
        guardarEnCatalogo: false,
        icono: p.icono ?? null,
      })),
    );
    this.tocado.set(false);
    this.modalAbierto.set(true);
  }

  // ---- lista de premios del formulario ---------------------------------------------

  protected agregarPremio(): void {
    this.borradores.update((l) => [...l, this.nuevoBorrador()]);
  }

  protected cambiarPremio(clave: number, cambios: Partial<PremioBorrador>): void {
    this.borradores.update((l) => l.map((p) => (p.clave === clave ? { ...p, ...cambios } : p)));
  }

  // Al escribir/elegir un artículo del catálogo se COPIA su nombre y monto sugerido al premio (snapshot):
  // si el monto ya estaba escrito se respeta.
  protected alEscribirPremio(p: PremioBorrador, texto: string): void {
    const art = this.articulosSvc.buscar(texto);
    if (art) {
      this.cambiarPremio(p.clave, {
        descripcion: art.nombre,
        articuloId: art.id,
        guardarEnCatalogo: false,
        // el ícono se COPIA igual que la descripción y el monto (si el artículo no tiene, se conserva el del premio)
        icono: art.icono ?? p.icono,
        ...(p.valor.trim() === '' && art.valor_sugerido !== null ? { valor: String(art.valor_sugerido) } : {}),
      });
    } else {
      this.cambiarPremio(p.clave, { descripcion: texto, articuloId: null });
    }
  }

  protected cambiarCantidad(p: PremioBorrador, delta: number): void {
    this.cambiarPremio(p.clave, { cantidad: Math.max(1, (Number.isInteger(p.cantidad) ? p.cantidad : 1) + delta) });
  }

  protected fijarCantidad(p: PremioBorrador, valor: unknown): void {
    const n = Math.floor(Number(valor));
    this.cambiarPremio(p.clave, { cantidad: Number.isFinite(n) ? n : 0 });
  }

  // un premio ya guardado solo se desactiva; uno recién añadido se puede quitar
  protected quitarBorrador(clave: number): void {
    this.borradores.update((l) => l.filter((p) => p.clave !== clave));
  }

  protected moverPremio(i: number, delta: -1 | 1): void {
    this.borradores.update((l) => {
      const j = i + delta;
      if (j < 0 || j >= l.length) return l;
      const copia = [...l];
      [copia[i], copia[j]] = [copia[j], copia[i]];
      return copia;
    });
  }

  // ---- guardar -----------------------------------------------------------------------

  protected async guardar(ev?: Event): Promise<void> {
    ev?.preventDefault();
    this.tocado.set(true);
    const sid = this.ctx.sorteoId();
    if (!sid || this.nombreInvalido || this.colorInvalido || this.premiosInvalidos) return;
    this.guardando.set(true);
    try {
      const datos = { nombre: this.nombre().trim(), color: this.color() };
      const e = this.editando();
      let categoriaId: string;
      if (e) {
        await this.svc.actualizar(e.id, datos);
        categoriaId = e.id;
      } else {
        const c = await this.svc.crear({ ...datos, sorteo_id: sid });
        if (!this.ctx.categoriaId()) this.ctx.elegirCategoria(c.id);
        categoriaId = c.id;
      }
      let orden = 0;
      for (const p of this.borradores()) {
        // "Guardar este premio en el catálogo": se crea el artículo y se enlaza (si ya existe se reutiliza)
        let articuloId = p.articuloId;
        if (!articuloId && p.guardarEnCatalogo && p.descripcion.trim().length >= 2) {
          const existente = this.articulosSvc.buscar(p.descripcion);
          articuloId = (existente ?? (await this.articulosSvc.crear(p.descripcion, p.valor.trim() === '' ? null : Number(p.valor), p.icono))).id;
        }
        const cuerpo = {
          articulo_id: articuloId,
          descripcion: p.descripcion.trim(),
          valor: p.valor.trim() === '' ? null : Number(p.valor),
          cantidad: p.cantidad,
          activo: p.activo,
          icono: p.icono,
          orden: orden++,
        };
        if (p.id) await this.premiosSvc.actualizar(p.id, cuerpo);
        else await this.premiosSvc.crear({ ...cuerpo, categoria_id: categoriaId });
      }
      this.toast.ok(e ? 'Categoría actualizada.' : 'Categoría creada.');
      this.modalAbierto.set(false);
    } catch (err) {
      this.toast.error((err as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActiva(c: Categoria, ev: Event): Promise<void> {
    try {
      await this.svc.actualizar(c.id, { activa: (ev.target as HTMLInputElement).checked });
    } catch (err) {
      this.toast.error((err as Error).message);
    }
  }

  protected async mover(c: Categoria, delta: -1 | 1): Promise<void> {
    const ids = this.svc.categorias().map((x) => x.id);
    const i = ids.indexOf(c.id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await this.svc.reordenar(ids);
    } catch (err) {
      this.toast.error((err as Error).message);
    }
  }

  protected async eliminar(c: Categoria): Promise<void> {
    const ok = await this.confirm.confirmar({
      titulo: 'Eliminar categoría',
      mensaje: `Se eliminará “${c.nombre}” con todos sus participantes, premios y preselección. Esta acción no se puede deshacer.`,
    });
    if (!ok) return;
    try {
      await this.svc.eliminar(c.id);
      await this.ctx.cargarCategorias();
      this.toast.ok('Categoría eliminada.');
    } catch (err) {
      this.toast.error((err as Error).message);
    }
  }
}
