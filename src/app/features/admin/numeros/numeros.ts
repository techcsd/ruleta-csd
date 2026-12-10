import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { CategoriasService } from '../../../core/data/categorias.service';
import { NumerosService } from '../../../core/data/numeros.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { RealtimeService } from '../../../core/data/realtime.service';
import { Participante } from '../../../core/models/participante.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Modal } from '../../../shared/ui/modal/modal';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { ETIQUETA_ESTADO, EstadoNumero, coincideBusqueda, contarNumeros, estadoNumero, listaDeNumeros, mensajeEliminar, siguienteNumero } from '../../../shared/utils/numeros';
import { listarNumeros, parsearRangos } from '../../../shared/utils/rangos';
import { AdminContexto } from '../admin-contexto';
import { ImportarLista } from './importar-lista/importar-lista';

type FiltroEstado = 'todos' | EstadoNumero;

// Números: la hoja de asignación. Cada participante ES un número del sorteo; la categoría es el
// secreto detrás de él. Todo se administra a nivel de sorteo (no de categoría).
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
  private readonly numerosSvc = inject(NumerosService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);

  // en el móvil los formularios arrancan plegados: lo que se usa durante el evento es la hoja
  protected readonly movil = typeof matchMedia === 'function' && matchMedia('(max-width: 768px)').matches;
  protected readonly cargando = signal(false);
  protected readonly etiquetaEstado = ETIQUETA_ESTADO;
  protected readonly estados = Object.entries(ETIQUETA_ESTADO) as [EstadoNumero, string][];
  // categorías con premios por entregar (para detectar "Categoría sin premios")
  private readonly conPremios = signal<ReadonlySet<string>>(new Set());
  // resultados vigentes del sorteo: con alguno no se puede renumerar
  protected readonly vigentes = signal(0);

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

  // asignación por rangos
  protected readonly rangoTexto = signal('');
  protected readonly rangoCategoria = signal('');
  protected readonly rangoError = signal('');
  protected readonly moviendo = signal(false);
  protected readonly renumerando = signal(false);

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
        if (!this.rangoCategoria() || !cats.some((c) => c.id === this.rangoCategoria())) this.rangoCategoria.set(cats[0]?.id ?? '');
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
    const { con, vigentes } = await this.numerosSvc.categoriasConPremiosYVigentes(sorteoId, this.categorias.categorias());
    this.conPremios.set(con);
    this.vigentes.set(vigentes);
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
      this.toast.ok(`${nuevo.nombre} agregado con el número ${nuevo.numero}.`);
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
    if (!(await this.confirm.confirmar({ titulo: 'Eliminar número', mensaje: `Se eliminará el Nº ${p.numero ?? '—'} (${p.nombre}) de la hoja.` }))) return;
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
      this.toast.ok(`El Nº ${p.numero} vuelve a estar disponible.`);
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  // ---- número editable en la fila ----------------------------------------------------------

  protected async cambiarNumero(p: Participante, ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const texto = input.value.trim();
    const nuevo = texto === '' ? null : Number(texto);
    if (nuevo === p.numero) return;
    if (nuevo !== null && (!Number.isInteger(nuevo) || nuevo < 1)) {
      this.toast.error('El número debe ser un entero mayor que cero.');
      input.value = p.numero === null ? '' : String(p.numero);
      return;
    }
    try {
      await this.numerosSvc.asignarNumero(p.id, nuevo);
      await this.recargar();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
      input.value = p.numero === null ? '' : String(p.numero); // deshace lo escrito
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
    const numeros = lista.map((p) => p.numero).filter((n): n is number => n !== null);
    const ok = await this.confirm.confirmar({
      titulo: soloPruebas ? 'Borrar los números de prueba' : 'Eliminar números',
      mensaje: mensajeEliminar(numeros, lista.length - numeros.length),
      textoConfirmar: 'Eliminar',
      peligro: true,
    });
    if (!ok) return;
    this.masivo.set(true);
    try {
      const r = await this.svc.eliminarVarios(lista.map((p) => p.id));
      if (r.omitidos > 0) {
        // aviso, no error: el resto del lote sí se borró
        const cuales = listaDeNumeros(r.omitidosNumeros);
        const frase = r.omitidos === 1 ? `El número ${cuales} no se eliminó` : `Los números ${cuales} no se eliminaron`;
        this.toast.info(`Se eliminaron ${r.borrados}. ${frase} porque ya ganaron un premio.`);
      } else {
        this.toast.ok(`${r.borrados} ${r.borrados === 1 ? 'número eliminado' : 'números eliminados'}.`);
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
      this.toast.ok(esPrueba ? `${n} ${n === 1 ? 'número marcado' : 'números marcados'} como de prueba.` : `${n} ${n === 1 ? 'número vuelve' : 'números vuelven'} al sorteo.`);
      this.limpiarSeleccion();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.masivo.set(false);
    }
  }

  protected imprimir(): void {
    void this.router.navigate(['/admin/numeros/imprimir']);
  }

  protected async cambiarSeleccionados(presente: boolean): Promise<void> {
    const ids = [...this.seleccion()];
    if (!ids.length) return;
    this.masivo.set(true);
    try {
      await this.svc.alternarActivoVarios(ids, presente);
      this.toast.ok(`${ids.length} ${ids.length === 1 ? 'número marcado' : 'números marcados'} como ${presente ? 'presentes' : 'no presentes'}.`);
      this.limpiarSeleccion();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.masivo.set(false);
    }
  }

  // ---- asignación por rangos (RC23) ---------------------------------------------------------

  protected async moverRango(): Promise<void> {
    this.rangoError.set('');
    const sid = this.ctx.sorteoId();
    const destino = this.rangoCategoria();
    if (!sid || !destino) {
      this.rangoError.set('Elige la categoría de destino.');
      return;
    }
    const r = parsearRangos(this.rangoTexto());
    if (r.error) {
      this.rangoError.set(r.error);
      return;
    }
    const porNumero = new Map(this.svc.participantes().filter((p) => p.numero !== null).map((p) => [p.numero as number, p]));
    const existen = r.numeros.filter((n) => porNumero.has(n));
    const faltan = r.numeros.filter((n) => !porNumero.has(n));
    const aMover = existen.filter((n) => porNumero.get(n)!.categoria_id !== destino);
    const nombreDestino = this.nombreCategoria().get(destino) ?? '';

    if (!existen.length) {
      this.rangoError.set(`Ninguno de esos números existe en este sorteo (${listarNumeros(faltan)}).`);
      return;
    }
    if (!aMover.length) {
      this.rangoError.set(`Esos números ya están en ${nombreDestino}.`);
      return;
    }
    const mensaje =
      `Se moverán ${aMover.length} ${aMover.length === 1 ? 'número' : 'números'} a ${nombreDestino}.` +
      (faltan.length ? ` ${faltan.length} ${faltan.length === 1 ? 'número no existe' : 'números no existen'} en este sorteo (${listarNumeros(faltan)}).` : '');
    if (!(await this.confirm.confirmar({ titulo: 'Mover números', mensaje, textoConfirmar: 'Mover', peligro: false }))) return;

    this.moviendo.set(true);
    try {
      const movidos = await this.numerosSvc.moverNumeros(sid, aMover, destino);
      this.toast.ok(`${movidos} ${movidos === 1 ? 'número movido' : 'números movidos'} a ${nombreDestino}.`);
      this.rangoTexto.set('');
      await this.recargar();
      this.anunciar();
    } catch (e) {
      this.rangoError.set((e as Error).message);
    } finally {
      this.moviendo.set(false);
    }
  }

  protected async renumerar(): Promise<void> {
    const sid = this.ctx.sorteoId();
    if (!sid || this.vigentes() > 0) return;
    const n = this.svc.participantes().length;
    const ok = await this.confirm.confirmar({
      titulo: 'Renumerar 1…N',
      mensaje: `Se reasignarán los números 1 a ${n} en el orden categoría → participante → nombre. Se perderá la numeración actual (también la que hayas editado a mano).`,
      textoConfirmar: 'Renumerar',
      peligro: true,
    });
    if (!ok) return;
    this.renumerando.set(true);
    try {
      const total = await this.numerosSvc.renumerar(sid, 1);
      this.toast.ok(`${total} números reasignados (1 a ${total}).`);
      await this.recargar();
      this.anunciar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.renumerando.set(false);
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

  // abre y muestra la sección de asignación por rangos
  protected irARangos(): void {
    const d = document.getElementById('rangos-det') as HTMLDetailsElement | null;
    if (!d) return;
    d.open = true;
    d.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
