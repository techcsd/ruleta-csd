import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { PremiosService } from '../../../core/data/premios.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { RealtimeService } from '../../../core/data/realtime.service';
import { Participante } from '../../../core/models/participante.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Modal } from '../../../shared/ui/modal/modal';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { ETIQUETA_ESTADO, EstadoNumero, coincideBusqueda, contarNumeros, estadoNumero, mensajeEliminar, mensajeMover, siguienteNumero } from '../../../shared/utils/numeros';
import { AdminContexto } from '../admin-contexto';
import { ImportarLista } from './importar-lista/importar-lista';

type FiltroEstado = 'todos' | EstadoNumero;

// Participantes (ruta `numeros`, que se conserva por los enlaces guardados): la hoja del sorteo. Desde la ronda 5 no hay
// números en la interfaz: cada persona está en una categoría y cada premio se sortea entre la suya. Se reparte en bloque
// con «Mover a categoría» (selección + filtro + búsqueda).
@Component({
  selector: 'app-admin-numeros',
  imports: [FormsModule, Modal, Boton, Skeleton, ImportarLista],
  templateUrl: './numeros.html',
  styleUrl: './numeros.scss',
})
export class AdminNumeros {
  protected readonly ctx = inject(AdminContexto);
  protected readonly categorias = inject(CategoriasService);
  protected readonly svc = inject(ParticipantesService);
  private readonly realtime = inject(RealtimeService);
  private readonly premiosSvc = inject(PremiosService);
  private readonly resultadosSvc = inject(ResultadosService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly ruta = inject(ActivatedRoute);

  // en el móvil los formularios arrancan plegados: lo que se usa durante el evento es la hoja
  protected readonly movil = typeof matchMedia === 'function' && matchMedia('(max-width: 768px)').matches;
  protected readonly cargando = signal(false);
  protected readonly etiquetaEstado = ETIQUETA_ESTADO;
  protected readonly estados = Object.entries(ETIQUETA_ESTADO) as [EstadoNumero, string][];
  // categorías con premios por entregar (para detectar "Categoría sin premios")
  private readonly conPremios = signal<ReadonlySet<string>>(new Set());

  // filtros
  protected readonly filtroCategoria = signal('');
  protected readonly filtroEstado = signal<FiltroEstado>('todos');
  protected readonly busqueda = signal('');

  // alta de uno / importación
  protected readonly nuevaCategoria = signal('');
  protected readonly nuevoNombre = signal('');
  protected readonly errorNuevo = signal('');
  protected readonly agregando = signal(false);
  protected readonly importAbierto = signal(false);

  // edición
  protected readonly editando = signal<Participante | null>(null);
  protected readonly editNombre = signal('');
  protected readonly editNota = signal('');
  protected readonly guardando = signal(false);

  // selección masiva
  protected readonly seleccion = signal<ReadonlySet<string>>(new Set());
  protected readonly masivo = signal(false);

  // RE-02: mover a otra categoría
  protected readonly moverAbierto = signal(false);
  protected readonly moverDestino = signal('');
  protected readonly moviendo = signal(false);

  private readonly permitirRepetidos = computed(() => this.ctx.sorteo()?.permitir_repetidos ?? false);
  protected readonly nombreCategoria = computed(() => new Map(this.categorias.categorias().map((c) => [c.id, c.nombre])));

  protected readonly filas = computed(() =>
    this.svc.participantes().map((p) => ({ p, estado: estadoNumero(p, this.permitirRepetidos(), this.conPremios()) })),
  );
  protected readonly visibles = computed(() => {
    const cat = this.filtroCategoria();
    const est = this.filtroEstado();
    const q = this.busqueda();
    return this.filas().filter((f) => (!cat || f.p.categoria_id === cat) && (est === 'todos' || f.estado === est) && coincideBusqueda(f.p, q));
  });
  protected readonly contadores = computed(() => contarNumeros(this.svc.participantes(), this.permitirRepetidos(), this.conPremios()));
  protected readonly sinPremios = computed(() => this.filas().filter((f) => f.estado === 'sin-premios').length);
  // para la revisión con IA del importador: todos los del sorteo con número y categoría
  protected readonly personasCalidad = computed(() => {
    const cats = new Map(this.categorias.categorias().map((c) => [c.id, c.nombre]));
    return this.svc.participantes().map((p) => ({ id: p.id, numero: p.numero, nombre: p.nombre, categoria: cats.get(p.categoria_id) }));
  });
  protected readonly siguiente = computed(() => siguienteNumero(this.svc.participantes()));
  protected readonly nSeleccion = computed(() => this.seleccion().size);
  // seleccionados que el filtro actual oculta: borrar algo que no se ve es justo lo que no queremos (RD-12)
  protected readonly fueraDelFiltro = computed(() => {
    const vis = new Set(this.visibles().map((f) => f.p.id));
    let n = 0;
    for (const id of this.seleccion()) if (!vis.has(id)) n++;
    return n;
  });
  // casilla de la cabecera: marca/desmarca lo VISIBLE; indeterminada con selección parcial
  protected readonly visiblesSeleccionados = computed(() => {
    const sel = this.seleccion();
    return this.visibles().filter((f) => sel.has(f.p.id)).length;
  });
  protected readonly todosVisiblesSel = computed(() => this.visibles().length > 0 && this.visiblesSeleccionados() === this.visibles().length);
  protected readonly algunosVisiblesSel = computed(() => this.visiblesSeleccionados() > 0 && !this.todosVisiblesSel());
  protected readonly pruebas = computed(() => this.svc.participantes().filter((p) => p.es_prueba));
  protected readonly existentesImport = computed(() => {
    const cid = this.nuevaCategoria();
    return this.svc.participantes().filter((p) => p.categoria_id === cid).map((p) => p.nombre);
  });

  constructor() {
    effect(() => {
      const sorteoId = this.ctx.sorteoId();
      if (!sorteoId) return;
      untracked(() => void this.cargar(sorteoId));
    });
    effect(() => {
      const cats = this.categorias.categorias();
      untracked(() => {
        if (!this.nuevaCategoria() || !cats.some((c) => c.id === this.nuevaCategoria())) this.nuevaCategoria.set(this.ctx.categoriaId() ?? cats[0]?.id ?? '');
      });
    });
    // enlace desde Inventario: /admin/numeros?estado=sin-premios filtra justo esos números
    const estado = this.ruta.snapshot.queryParamMap.get('estado');
    if (estado && estado in ETIQUETA_ESTADO) this.filtroEstado.set(estado as EstadoNumero);
  }

  private async cargar(sorteoId: string): Promise<void> {
    this.cargando.set(true);
    this.seleccion.set(new Set());
    try {
      // las categorías las carga el shell: sin esperarlas, "categoría sin premios" saldría para todos
      await this.ctx.iniciar();
      // participantes, premios y resultados no dependen entre sí: un solo viaje en paralelo
      await Promise.all([this.svc.cargarSorteo(sorteoId), this.refrescarPremiosYResultados(sorteoId)]);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  private async refrescarPremiosYResultados(sorteoId: string): Promise<void> {
    // categorías con premios por entregar: detectan «Categoría sin premios» (RC13)
    const premios = await this.premiosSvc.listarDeCategorias(this.categorias.categorias().filter((c) => c.activa).map((c) => c.id)).catch(() => []);
    const entregados = await this.resultadosSvc.listarAdmin(sorteoId, false).catch(() => []);
    const usados = new Map<string, number>();
    for (const r of entregados) if (r.premio_id) usados.set(r.premio_id, (usados.get(r.premio_id) ?? 0) + 1);
    const con = new Set<string>();
    for (const p of premios) if (p.activo && p.cantidad > (usados.get(p.id) ?? 0)) con.add(p.categoria_id);
    this.conPremios.set(con);
  }

  private async recargar(): Promise<void> {
    const sid = this.ctx.sorteoId();
    if (!sid) return;
    await Promise.all([this.svc.cargarSorteo(sid), this.refrescarPremiosYResultados(sid)]);
  }

  // Avisa a las pantallas públicas (anon no recibe Realtime de participantes).
  private anunciar(): void {
    const sid = this.ctx.sorteoId();
    if (sid) this.realtime.anunciarCambioNumeros(sid);
  }

  // ---- alta / edición ---------------------------------------------------------------------

  protected async agregar(ev: Event): Promise<void> {
    ev.preventDefault();
    const cid = this.nuevaCategoria();
    const nombre = this.nuevoNombre().trim();
    this.errorNuevo.set('');
    if (!cid) return;
    if (nombre.length < 2) {
      this.errorNuevo.set('Escribe un nombre (mínimo 2 caracteres).');
      return;
    }
    if (this.svc.participantes().some((p) => p.categoria_id === cid && p.nombre.toLowerCase() === nombre.replace(/\s+/g, ' ').toLowerCase())) {
      this.errorNuevo.set('Ya existe alguien con ese nombre en esa categoría.');
      return;
    }
    this.agregando.set(true);
    try {
      const nuevo = await this.svc.crear(cid, nombre);
      this.nuevoNombre.set('');
      this.toast.ok(`${nuevo.nombre} agregado.`);
      await this.recargar();
      this.anunciar();
    } catch (e) {
      this.errorNuevo.set((e as Error).message);
    } finally {
      this.agregando.set(false);
    }
  }

  protected abrirEdicion(p: Participante): void {
    this.editando.set(p);
    this.editNombre.set(p.nombre);
    this.editNota.set(p.nota ?? '');
  }

  protected async guardarEdicion(ev?: Event): Promise<void> {
    ev?.preventDefault();
    const p = this.editando();
    if (!p || this.editNombre().trim().length < 2) return;
    this.guardando.set(true);
    try {
      await this.svc.actualizar(p.id, { nombre: this.editNombre(), nota: this.editNota().trim() || null });
      this.editando.set(null);
      this.toast.ok('Actualizado.');
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }

  protected async eliminar(p: Participante): Promise<void> {
    if (!(await this.confirm.confirmar({ titulo: 'Eliminar participante', mensaje: `Se eliminará a ${p.nombre} de la hoja.` }))) return;
    try {
      await this.svc.eliminar(p.id);
      await this.recargar();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected async reiniciarUno(p: Participante): Promise<void> {
    try {
      await this.svc.reiniciarYaGano({ id: p.id });
      this.toast.ok(`${p.nombre} vuelve a estar disponible.`);
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  // ---- presente / ausente -------------------------------------------------------------------

  protected async alternarActivo(p: Participante, ev: Event): Promise<void> {
    try {
      await this.svc.alternarActivo(p.id, (ev.target as HTMLInputElement).checked);
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected alternarSeleccion(id: string): void {
    this.seleccion.update((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }
  protected seleccionarVisibles(): void {
    this.seleccion.set(new Set(this.visibles().map((f) => f.p.id)));
  }
  protected limpiarSeleccion(): void {
    this.seleccion.set(new Set());
  }
  protected alternarTodosVisibles(): void {
    if (this.todosVisiblesSel()) {
      const vis = new Set(this.visibles().map((f) => f.p.id));
      this.seleccion.update((s) => new Set([...s].filter((id) => !vis.has(id))));
    } else {
      this.seleccion.update((s) => new Set([...s, ...this.visibles().map((f) => f.p.id)]));
    }
  }

  private seleccionados(): Participante[] {
    const sel = this.seleccion();
    return this.svc.participantes().filter((p) => sel.has(p.id));
  }

  // ---- borrado masivo (RD-10) y marca de prueba (RD-11) ----------------------------------------------------

  protected async eliminarSeleccion(): Promise<void> {
    await this.borrar(this.seleccionados());
  }

  protected async borrarPruebas(): Promise<void> {
    await this.borrar(this.pruebas(), true);
  }

  // Confirma nombrando los números y borra con la RPC: los que ya ganaron un premio vigente NO se borran (E10).
  private async borrar(lista: Participante[], soloPruebas = false): Promise<void> {
    if (!lista.length || this.masivo()) return;
    const ok = await this.confirm.confirmar({
      titulo: soloPruebas ? 'Borrar los participantes de prueba' : 'Eliminar participantes',
      mensaje: mensajeEliminar(lista.map((p) => p.nombre)),
      textoConfirmar: 'Eliminar',
      peligro: true,
    });
    if (!ok) return;
    this.masivo.set(true);
    try {
      const r = await this.svc.eliminarVarios(lista.map((p) => p.id));
      if (r.omitidos > 0) {
        // aviso, no error: el resto del lote sí se borró
        const cuales = r.omitidosNombres.slice(0, 8).join(', ') + (r.omitidosNombres.length > 8 ? '…' : '');
        const frase = r.omitidos === 1 ? `${cuales} no se eliminó` : `${cuales} no se eliminaron`;
        this.toast.info(`Se eliminaron ${r.borrados}. ${frase} porque ya ganaron un premio.`);
      } else {
        this.toast.ok(`${r.borrados} ${r.borrados === 1 ? 'participante eliminado' : 'participantes eliminados'}.`);
      }
      this.limpiarSeleccion();
      await this.recargar();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.masivo.set(false);
    }
  }

  protected async marcarPrueba(esPrueba: boolean): Promise<void> {
    const lista = this.seleccionados();
    if (!lista.length || this.masivo()) return;
    // E12: se puede marcar a quien ya ganó, pero su resultado sigue contando
    const ganadores = esPrueba ? lista.filter((p) => p.ya_gano).length : 0;
    if (ganadores > 0) {
      const ok = await this.confirm.confirmar({
        titulo: 'Marcar como de prueba',
        mensaje: `${ganadores} de los seleccionados ya ganaron un premio. Su resultado sigue contando; anúlalo desde Resultados si hace falta.`,
        textoConfirmar: 'Marcar igualmente',
        peligro: false,
      });
      if (!ok) return;
    }
    this.masivo.set(true);
    try {
      const n = await this.svc.marcarPrueba(lista.map((p) => p.id), esPrueba);
      this.toast.ok(esPrueba ? `${n} ${n === 1 ? 'participante marcado' : 'participantes marcados'} como de prueba.` : `${n} ${n === 1 ? 'participante vuelve' : 'participantes vuelven'} al sorteo.`);
      this.limpiarSeleccion();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.masivo.set(false);
    }
  }

  protected async cambiarSeleccionados(presente: boolean): Promise<void> {
    const ids = [...this.seleccion()];
    if (!ids.length) return;
    this.masivo.set(true);
    try {
      await this.svc.alternarActivoVarios(ids, presente);
      this.toast.ok(`${ids.length} ${ids.length === 1 ? 'participante marcado' : 'participantes marcados'} como ${presente ? 'presentes' : 'ausentes'}.`);
      this.limpiarSeleccion();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.masivo.set(false);
    }
  }

  // ---- preferenciales (premios premium) ---------------------------------------------------------

  protected async marcarPreferencial(valor: boolean): Promise<void> {
    const ids = [...this.seleccion()];
    if (!ids.length || this.masivo()) return;
    this.masivo.set(true);
    try {
      await this.svc.marcarPreferencial(ids, valor);
      this.toast.ok(valor ? `${ids.length} ${ids.length === 1 ? 'participante marcado' : 'participantes marcados'} como preferencial.` : `Preferencia quitada a ${ids.length}.`);
      this.limpiarSeleccion();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.masivo.set(false);
    }
  }

  protected async alternarPreferencial(p: Participante): Promise<void> {
    try {
      await this.svc.marcarPreferencial([p.id], !p.preferencial);
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  // ---- mover a otra categoría (RE-02) ---------------------------------------------------------

  protected abrirMover(): void {
    const sel = this.seleccionados();
    if (!sel.length) return;
    // destino por defecto: la primera categoría distinta de la de la mayoría (la que más probablemente se quiere repartir)
    const cats = this.categorias.categorias();
    this.moverDestino.set(cats.find((c) => sel.some((p) => p.categoria_id !== c.id))?.id ?? cats[0]?.id ?? '');
    this.moverAbierto.set(true);
  }

  protected readonly resumenMover = computed(() => {
    const sel = this.seleccionados();
    const destino = this.moverDestino();
    const mover = sel.filter((p) => p.categoria_id !== destino);
    return {
      total: sel.length,
      aMover: mover.length,
      yaGanaron: mover.filter((p) => p.ya_gano).length,
      texto: mover.length ? mensajeMover(mover.length, this.nombreCategoria().get(destino) ?? '', mover.filter((p) => p.ya_gano).length) : 'Todos los seleccionados ya están en esa categoría.',
    };
  });

  protected async confirmarMover(): Promise<void> {
    const destino = this.moverDestino();
    const ids = this.seleccionados().filter((p) => p.categoria_id !== destino).map((p) => p.id);
    if (!destino || !ids.length || this.moviendo()) return;
    this.moviendo.set(true);
    try {
      await this.svc.moverACategoria(ids, destino);
      this.toast.ok(`${ids.length} ${ids.length === 1 ? 'participante movido' : 'participantes movidos'} a ${this.nombreCategoria().get(destino) ?? 'la categoría'}.`);
      this.moverAbierto.set(false);
      this.limpiarSeleccion();
      await this.recargar();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.moviendo.set(false);
    }
  }

  // Cambio rápido de categoría desde la propia fila (mismo RPC que «Mover»)
  protected async cambiarCategoria(p: Participante, el: HTMLSelectElement): Promise<void> {
    const destino = el.value;
    if (!destino || destino === p.categoria_id || this.moviendo()) return;
    this.moviendo.set(true);
    try {
      await this.svc.moverACategoria([p.id], destino);
      this.toast.ok(`${p.nombre} pasó a ${this.nombreCategoria().get(destino) ?? 'la categoría'}.`);
      await this.recargar();
      this.anunciar();
    } catch (e) {
      el.value = p.categoria_id;
      this.toast.error((e as Error).message);
    } finally {
      this.moviendo.set(false);
    }
  }

  protected abrirImport(): void {
    if (this.nuevaCategoria()) this.importAbierto.set(true);
  }

  protected async alImportar(): Promise<void> {
    await this.recargar();
    this.anunciar();
  }

  protected nombreDeCategoria(id: string): string {
    return this.nombreCategoria().get(id) ?? '—';
  }

  protected claseEstado(e: EstadoNumero): string {
    return e === 'en-juego' ? 'badge--ok' : e === 'ya-gano' ? 'badge--info' : e === 'ausente' || e === 'prueba' ? '' : 'badge--warn';
  }

}
