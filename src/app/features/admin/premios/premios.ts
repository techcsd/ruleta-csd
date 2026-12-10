import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ArticulosService } from '../../../core/data/articulos.service';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ColaService } from '../../../core/data/cola.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { PremiosService } from '../../../core/data/premios.service';
import { RealtimeService } from '../../../core/data/realtime.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { StockService } from '../../../core/data/stock.service';
import { Categoria } from '../../../core/models/categoria.model';
import { Premio } from '../../../core/models/premio.model';
import { Articulo, ResumenStock } from '../../../core/models/stock.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { IconoPremio } from '../../../shared/ui/icono-premio/icono-premio';
import { Modal } from '../../../shared/ui/modal/modal';
import { SelectorIcono } from '../../../shared/ui/selector-icono/selector-icono';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { PremioCola, UnidadCola, mezclar, mismoOrden, moverA, moverUno, premiosEnOrden, unidadesSaltadas } from '../../../shared/utils/cola';
import { avisoFaltan, coberturaPorCategoria } from '../../../shared/utils/cobertura';
import { formatoMoneda } from '../../../shared/utils/moneda';
import { AdminContexto } from '../admin-contexto';
import { ImportarPremios } from '../categorias/importar-premios/importar-premios';

type Pestana = 'premios' | 'orden' | 'catalogo';

interface GrupoPremios {
  categoria: Categoria;
  filas: { p: Premio; entregados: number }[];
}

interface BorradorPremio {
  id?: string;
  categoriaId: string;
  descripcion: string;
  valor: string;
  cantidad: number;
  activo: boolean;
  premium: boolean;
  icono: string | null;
  articuloId: string | null;
}

interface BorradorArticulo {
  id: string;
  nombre: string;
  valor: string;
  nota: string;
  activo: boolean;
  icono: string | null;
}

// Premios: la vista completa de los premios del sorteo agrupados por categoría, con lo que el modal de categoría no sabe
// hacer (mover, borrar, ícono) y el catálogo de artículos en una pestaña. El modal de categoría sigue funcionando igual.
@Component({
  selector: 'app-admin-premios',
  imports: [FormsModule, RouterLink, Modal, Boton, Skeleton, IconoPremio, SelectorIcono, ImportarPremios],
  templateUrl: './premios.html',
  styleUrl: './premios.scss',
})
export class AdminPremios {
  protected readonly ctx = inject(AdminContexto);
  protected readonly categoriasSvc = inject(CategoriasService);
  protected readonly premiosSvc = inject(PremiosService);
  protected readonly articulosSvc = inject(ArticulosService);
  private readonly resultadosSvc = inject(ResultadosService);
  private readonly stockSvc = inject(StockService);
  private readonly colaSvc = inject(ColaService);
  private readonly participantesSvc = inject(ParticipantesService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly dinero = formatoMoneda;
  protected readonly pestana = signal<Pestana>('premios');
  protected readonly cargando = signal(false);
  protected readonly resumen = signal<ResumenStock | null>(null);
  // unidades entregadas (resultados vigentes) por premio
  private readonly entregadosPorPremio = signal<ReadonlyMap<string, number>>(new Map());

  // RE-04 / RE-10: la cola calculada por la base (una fila por unidad) y el orden que se está editando
  protected readonly cola = signal<UnidadCola[]>([]);
  protected readonly premiosCola = computed<PremioCola[]>(() => premiosEnOrden(this.cola()));
  protected readonly saltadas = computed(() => unidadesSaltadas(this.cola()));
  private readonly elegiblesPorPremio = computed(() => new Map(this.premiosCola().map((p) => [p.premio_id, p])));
  // orden local (ids de premio); null = sin tocar, se muestra el de la cola
  protected readonly ordenLocal = signal<string[] | null>(null);
  protected readonly ordenGuardado = computed(() => this.premiosCola().map((p) => p.premio_id));
  protected readonly ordenActual = computed(() => this.ordenLocal() ?? this.ordenGuardado());
  protected readonly filasOrden = computed(() => {
    const m = this.elegiblesPorPremio();
    return this.ordenActual().map((id) => m.get(id)).filter((p): p is PremioCola => !!p);
  });
  protected readonly ordenSucio = computed(() => !!this.ordenLocal() && !mismoOrden(this.ordenLocal()!, this.ordenGuardado()));
  protected readonly guardandoOrden = signal(false);
  protected readonly arrastrando = signal<number | null>(null);

  // Cobertura por categoría: ¿hay premios para toda la gente? (los que faltan se avisan, no se bloquean)
  protected readonly cobertura = computed(() => coberturaPorCategoria(this.categoriasSvc.categorias(), this.participantesSvc.participantes(), this.premiosSvc.premios()));
  protected readonly coberturaPorId = computed(() => new Map(this.cobertura().map((c) => [c.categoria_id, c])));
  protected readonly categoriasConFaltantes = computed(() => this.cobertura().filter((c) => c.faltan > 0));
  protected readonly totalFaltan = computed(() => this.categoriasConFaltantes().reduce((s, c) => s + c.faltan, 0));
  protected readonly avisoFaltan = avisoFaltan;

  // filtros y selección
  protected readonly filtroCategoria = signal('');
  protected readonly busqueda = signal('');
  protected readonly seleccion = signal<ReadonlySet<string>>(new Set());
  protected readonly masivo = signal(false);

  // alta / edición de un premio
  protected readonly modalPremio = signal(false);
  protected readonly borrador = signal<BorradorPremio | null>(null);
  protected readonly tocado = signal(false);
  protected readonly guardando = signal(false);

  // mover
  protected readonly moviendo = signal<Premio | null>(null);
  protected readonly destino = signal('');
  protected readonly trabajandoMover = signal(false);

  // importar
  protected readonly importAbierto = signal(false);

  // catálogo
  protected readonly catalogo = signal<Articulo[]>([]);
  protected readonly usos = signal<ReadonlyMap<string, number>>(new Map());
  protected readonly cargandoCatalogo = signal(false);
  protected readonly articulo = signal<BorradorArticulo | null>(null);
  protected readonly guardandoArticulo = signal(false);

  protected readonly grupos = computed<GrupoPremios[]>(() => {
    const cat = this.filtroCategoria();
    const q = sinAcentos(this.busqueda().trim());
    const entregados = this.entregadosPorPremio();
    const porCategoria = new Map<string, Premio[]>();
    for (const p of this.premiosSvc.premios()) porCategoria.set(p.categoria_id, [...(porCategoria.get(p.categoria_id) ?? []), p]);
    return this.categoriasSvc
      .categorias()
      .filter((c) => !cat || c.id === cat)
      .map((c) => ({
        categoria: c,
        filas: (porCategoria.get(c.id) ?? [])
          .filter((p) => !q || sinAcentos(p.descripcion).includes(q))
          .map((p) => ({ p, entregados: entregados.get(p.id) ?? 0 })),
      }))
      .filter((g) => g.filas.length > 0);
  });
  protected readonly visibles = computed(() => this.grupos().flatMap((g) => g.filas));
  protected readonly nSeleccion = computed(() => this.seleccion().size);
  protected readonly visiblesSeleccionados = computed(() => this.visibles().filter((f) => this.seleccion().has(f.p.id)).length);
  protected readonly todosSel = computed(() => this.visibles().length > 0 && this.visiblesSeleccionados() === this.visibles().length);
  protected readonly algunosSel = computed(() => this.visiblesSeleccionados() > 0 && !this.todosSel());
  protected readonly hayPremios = computed(() => this.premiosSvc.premios().length > 0);

  constructor() {
    effect(() => {
      const sid = this.ctx.sorteoId();
      if (!sid) return;
      untracked(() => void this.cargar(sid));
    });
  }

  protected async cargar(sid = this.ctx.sorteoId()): Promise<void> {
    if (!sid) return;
    this.cargando.set(true);
    this.seleccion.set(new Set());
    try {
      await this.ctx.iniciar(); // las categorías deben estar antes de pedir sus premios
      const ids = this.categoriasSvc.categorias().map((c) => c.id);
      const [, resultados, resumen, cola] = await Promise.all([
        this.premiosSvc.cargarDeSorteo(ids),
        this.resultadosSvc.listarAdmin(sid, false),
        this.stockSvc.resumen(sid).catch(() => null),
        this.colaSvc.cola(sid).catch(() => [] as UnidadCola[]),
        this.participantesSvc.cargarSorteo(sid).catch(() => undefined),
      ]);
      this.cola.set(cola);
      this.ordenLocal.set(null);
      const m = new Map<string, number>();
      for (const r of resultados) if (r.premio_id) m.set(r.premio_id, (m.get(r.premio_id) ?? 0) + 1);
      this.entregadosPorPremio.set(m);
      this.resumen.set(resumen);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  // ---- selección ----------------------------------------------------------------------------------------------

  protected alternar(id: string): void {
    this.seleccion.update((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }
  protected alternarTodos(): void {
    const ids = this.visibles().map((f) => f.p.id);
    this.seleccion.update((s) => (this.todosSel() ? new Set([...s].filter((id) => !ids.includes(id))) : new Set([...s, ...ids])));
  }
  protected limpiarSeleccion(): void {
    this.seleccion.set(new Set());
  }

  // ---- orden del sorteo (RE-04) y elegibles (RE-10) ------------------------------------------------------------

  // Elegibles de un premio con unidades pendientes; null si no está en la cola o ya se entregó todo.
  protected elegiblesDe(premioId: string): number | null {
    const p = this.elegiblesPorPremio().get(premioId);
    return p && p.pendientes > 0 ? p.elegibles : null;
  }

  protected subir(i: number): void {
    this.ordenLocal.set(moverUno(this.ordenActual(), i, -1));
  }
  protected bajar(i: number): void {
    this.ordenLocal.set(moverUno(this.ordenActual(), i, 1));
  }
  protected empezarArrastre(i: number, ev: DragEvent): void {
    this.arrastrando.set(i);
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', String(i)); // Firefox exige datos para iniciar el arrastre
    }
  }
  protected soltarEn(i: number, ev: DragEvent): void {
    ev.preventDefault();
    const desde = this.arrastrando();
    this.arrastrando.set(null);
    if (desde !== null && desde !== i) this.ordenLocal.set(moverA(this.ordenActual(), desde, i));
  }
  protected mezclarOrden(): void {
    this.ordenLocal.set(mezclar(this.ordenActual()));
    this.toast.info('Orden propuesto al azar. Pulsa «Guardar orden» para que valga.');
  }
  protected descartarOrden(): void {
    this.ordenLocal.set(null);
  }
  protected async guardarOrden(): Promise<void> {
    const sid = this.ctx.sorteoId();
    const ids = this.ordenLocal();
    if (!sid || !ids || this.guardandoOrden()) return;
    this.guardandoOrden.set(true);
    try {
      await this.colaSvc.fijarOrden(ids);
      this.cola.set(await this.colaSvc.cola(sid));
      this.ordenLocal.set(null);
      this.realtime.anunciarCambioNumeros(sid); // la presentación recarga el premio actual
      this.toast.ok('Orden del sorteo guardado.');
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardandoOrden.set(false);
    }
  }

  protected motivoBloqueo(entregados: number): string {
    return entregados > 0 ? `Ya entregó ${entregados} ${entregados === 1 ? 'unidad' : 'unidades'}. Desactívalo si no quieres que siga saliendo.` : '';
  }
  protected nombreCategoria(id: string): string {
    return this.categoriasSvc.categorias().find((c) => c.id === id)?.nombre ?? '—';
  }

  // ---- alta / edición ------------------------------------------------------------------------------------------

  protected nuevo(): void {
    void this.articulosSvc.cargar().catch(() => undefined);
    const cat = this.filtroCategoria() || this.ctx.categoriaId() || this.categoriasSvc.categorias()[0]?.id || '';
    this.borrador.set({ categoriaId: cat, descripcion: '', valor: '', cantidad: 1, activo: true, premium: false, icono: null, articuloId: null });
    this.tocado.set(false);
    this.modalPremio.set(true);
  }

  protected editar(p: Premio): void {
    void this.articulosSvc.cargar().catch(() => undefined);
    this.borrador.set({
      id: p.id,
      categoriaId: p.categoria_id,
      descripcion: p.descripcion,
      valor: p.valor?.toString() ?? '',
      cantidad: p.cantidad,
      activo: p.activo,
      premium: p.premium ?? false,
      icono: p.icono ?? null,
      articuloId: p.articulo_id ?? null,
    });
    this.tocado.set(false);
    this.modalPremio.set(true);
  }

  protected cambiarBorrador(cambios: Partial<BorradorPremio>): void {
    this.borrador.update((b) => (b ? { ...b, ...cambios } : b));
  }

  // Elegir un artículo del catálogo COPIA nombre, monto sugerido e ícono (igual que en el modal de categoría).
  protected alEscribir(texto: string): void {
    const b = this.borrador();
    if (!b) return;
    const art = this.articulosSvc.buscar(texto);
    if (art) {
      this.cambiarBorrador({
        descripcion: art.nombre,
        articuloId: art.id,
        icono: art.icono ?? b.icono,
        ...(b.valor.trim() === '' && art.valor_sugerido !== null ? { valor: String(art.valor_sugerido) } : {}),
      });
    } else {
      this.cambiarBorrador({ descripcion: texto, articuloId: null });
    }
  }

  protected get descripcionInvalida(): boolean {
    return (this.borrador()?.descripcion.trim().length ?? 0) < 2;
  }
  protected get valorInvalido(): boolean {
    const v = this.borrador()?.valor.trim() ?? '';
    return v !== '' && (isNaN(Number(v)) || Number(v) < 0);
  }
  protected get cantidadInvalida(): boolean {
    const c = this.borrador()?.cantidad ?? 0;
    return !Number.isInteger(c) || c < 1;
  }

  protected async guardar(ev?: Event): Promise<void> {
    ev?.preventDefault();
    this.tocado.set(true);
    const b = this.borrador();
    if (!b || !b.categoriaId || this.descripcionInvalida || this.valorInvalido || this.cantidadInvalida) return;
    this.guardando.set(true);
    try {
      const cuerpo = {
        articulo_id: b.articuloId,
        descripcion: b.descripcion.trim(),
        valor: b.valor.trim() === '' ? null : Number(b.valor),
        cantidad: b.cantidad,
        activo: b.activo,
        premium: b.premium,
        icono: b.icono,
      };
      if (b.id) await this.premiosSvc.actualizar(b.id, cuerpo);
      else {
        const orden = Math.max(-1, ...this.premiosSvc.premios().filter((p) => p.categoria_id === b.categoriaId).map((p) => p.orden)) + 1;
        await this.premiosSvc.crear({ ...cuerpo, categoria_id: b.categoriaId, orden });
      }
      this.toast.ok(b.id ? 'Premio actualizado.' : 'Premio creado.');
      this.modalPremio.set(false);
      void this.refrescarResumen();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }

  private async refrescarResumen(): Promise<void> {
    const sid = this.ctx.sorteoId();
    if (!sid) return;
    this.resumen.set(await this.stockSvc.resumen(sid).catch(() => this.resumen()));
  }

  // ---- mover ----------------------------------------------------------------------------------------------------

  protected abrirMover(p: Premio): void {
    this.moviendo.set(p);
    this.destino.set(this.categoriasSvc.categorias().find((c) => c.id !== p.categoria_id)?.id ?? '');
  }

  protected async confirmarMover(): Promise<void> {
    const p = this.moviendo();
    const dest = this.destino();
    if (!p || !dest || dest === p.categoria_id) return;
    this.trabajandoMover.set(true);
    try {
      await this.premiosSvc.mover(p.id, dest);
      this.toast.ok(`“${p.descripcion}” ahora está en ${this.nombreCategoria(dest)}.`);
      this.moviendo.set(null);
      await this.cargar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.trabajandoMover.set(false);
    }
  }

  // ---- borrar ---------------------------------------------------------------------------------------------------

  protected async borrar(p: Premio): Promise<void> {
    const ok = await this.confirm.confirmar({
      titulo: 'Borrar premio',
      mensaje: `Se borrará “${p.descripcion}” (${p.cantidad} ${p.cantidad === 1 ? 'unidad' : 'unidades'}). Esta acción no se puede deshacer.`,
      textoConfirmar: 'Borrar',
      peligro: true,
    });
    if (!ok) return;
    try {
      await this.premiosSvc.eliminar(p.id);
      this.toast.ok('Premio borrado.');
      await this.cargar();
    } catch (e) {
      // la base manda: si ya entregó unidades (la pantalla estaba desactualizada) se ofrece desactivarlo en su lugar (E9)
      await this.ofrecerDesactivar(p, (e as Error).message);
    }
  }

  private async ofrecerDesactivar(p: Premio, motivo: string): Promise<void> {
    if (!p.activo || !/ya entreg/i.test(motivo)) {
      this.toast.error(motivo);
      return;
    }
    const ok = await this.confirm.confirmar({
      titulo: 'No se puede borrar: ya entregó unidades',
      mensaje: `“${p.descripcion}” ya entregó unidades, así que el histórico no se toca. ¿Quieres desactivarlo para que no siga saliendo?`,
      textoConfirmar: 'Desactivar',
      peligro: false,
    });
    if (!ok) return;
    try {
      await this.premiosSvc.actualizar(p.id, { activo: false });
      this.toast.ok('Premio desactivado.');
      await this.cargar();
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected async borrarSeleccion(): Promise<void> {
    const ids = [...this.seleccion()];
    if (!ids.length || this.masivo()) return;
    const nombres = this.premiosSvc.premios().filter((p) => ids.includes(p.id)).map((p) => p.descripcion);
    const ok = await this.confirm.confirmar({
      titulo: 'Borrar premios',
      mensaje: `Se borrarán ${ids.length} ${ids.length === 1 ? 'premio' : 'premios'}: ${nombres.slice(0, 8).join(', ')}${nombres.length > 8 ? ` …y ${nombres.length - 8} más` : ''}. Los que ya entregaron unidades no se borran. Esta acción no se puede deshacer.`,
      textoConfirmar: 'Borrar',
      peligro: true,
    });
    if (!ok) return;
    this.masivo.set(true);
    try {
      const r = await this.premiosSvc.eliminarVarios(ids);
      if (r.omitidos > 0) {
        this.toast.info(`Se borraron ${r.borrados}. No se borraron (ya entregaron unidades): ${r.omitidosNombres.join(', ')}. Desactívalos si no quieres que sigan saliendo.`);
      } else {
        this.toast.ok(`${r.borrados} ${r.borrados === 1 ? 'premio borrado' : 'premios borrados'}.`);
      }
      await this.cargar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.masivo.set(false);
    }
  }

  protected async alImportar(): Promise<void> {
    await this.ctx.cargarCategorias();
    await this.cargar();
  }

  // ---- catálogo -------------------------------------------------------------------------------------------------

  protected async abrirCatalogo(): Promise<void> {
    this.pestana.set('catalogo');
    this.cargandoCatalogo.set(true);
    try {
      const [lista, usos] = await Promise.all([this.articulosSvc.cargarTodos(), this.articulosSvc.usos()]);
      this.catalogo.set(lista);
      this.usos.set(usos);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargandoCatalogo.set(false);
    }
  }

  protected editarArticulo(a: Articulo): void {
    this.articulo.set({ id: a.id, nombre: a.nombre, valor: a.valor_sugerido?.toString() ?? '', nota: a.nota ?? '', activo: a.activo, icono: a.icono ?? null });
  }

  protected cambiarArticulo(cambios: Partial<BorradorArticulo>): void {
    this.articulo.update((a) => (a ? { ...a, ...cambios } : a));
  }

  protected get articuloInvalido(): boolean {
    const a = this.articulo();
    if (!a) return true;
    const v = a.valor.trim();
    return a.nombre.trim().length < 2 || (v !== '' && (isNaN(Number(v)) || Number(v) < 0));
  }

  // Fija el ícono directamente desde la fila (el sitio natural: una vez al año, 17 artículos).
  protected async fijarIcono(a: Articulo, icono: string | null): Promise<void> {
    try {
      await this.articulosSvc.actualizar(a.id, { icono });
      this.catalogo.update((l) => l.map((x) => (x.id === a.id ? { ...x, icono } : x)));
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected async guardarArticulo(ev?: Event): Promise<void> {
    ev?.preventDefault();
    const a = this.articulo();
    if (!a || this.articuloInvalido) return;
    this.guardandoArticulo.set(true);
    try {
      const fila = await this.articulosSvc.actualizar(a.id, {
        nombre: a.nombre,
        valor_sugerido: a.valor.trim() === '' ? null : Number(a.valor),
        nota: a.nota.trim() || null,
        activo: a.activo,
        icono: a.icono,
      });
      this.catalogo.update((l) => l.map((x) => (x.id === fila.id ? fila : x)));
      this.articulo.set(null);
      this.toast.ok('Artículo actualizado. Los premios ya creados no cambian.');
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardandoArticulo.set(false);
    }
  }

  protected async eliminarArticulo(a: Articulo): Promise<void> {
    const n = this.usos().get(a.id) ?? 0;
    const ok = await this.confirm.confirmar({
      titulo: 'Quitar del catálogo',
      mensaje: n
        ? `“${a.nombre}” lo usan ${n} ${n === 1 ? 'premio' : 'premios'}: se desactivará (dejará de sugerirse) y los premios no cambian.`
        : `Se borrará “${a.nombre}” del catálogo. Esta acción no se puede deshacer.`,
      textoConfirmar: n ? 'Desactivar' : 'Borrar',
      peligro: !n,
    });
    if (!ok) return;
    try {
      const r = await this.articulosSvc.eliminar(a.id);
      if (r === 'desactivado') {
        this.toast.info(`Se desactivó: lo usan ${n} ${n === 1 ? 'premio' : 'premios'}. Dejará de sugerirse.`);
        this.catalogo.update((l) => l.map((x) => (x.id === a.id ? { ...x, activo: false } : x)));
      } else {
        this.toast.ok('Artículo borrado.');
        this.catalogo.update((l) => l.filter((x) => x.id !== a.id));
      }
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }
}

const sinAcentos = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
