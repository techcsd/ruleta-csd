import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Categoria } from '../models/categoria.model';
import { Participante, SegmentoRuleta } from '../models/participante.model';
import { PremioDisponible } from '../models/premio.model';
import { GanadorGiro, ResultadoPublico } from '../models/resultado.model';
import { Sorteo } from '../models/sorteo.model';
import { RuletaWheel } from '../../shared/ui/ruleta-wheel/ruleta-wheel';
import { coloresSegmentos } from '../../shared/utils/paleta-segmentos';
import { agruparGanadoresPorPremio, primerDisponible, todosAgotados } from '../../shared/utils/premios';
import { INTERVALO_SONDEO_MS, decidirRefresco, mismaLista, sorteoCambio } from '../../shared/utils/refresco';
import { CategoriasService } from './categorias.service';
import { GiroError, GiroService } from './giro.service';
import { ParticipantesService } from './participantes.service';
import { PremiosService } from './premios.service';
import { RealtimeService, SuscripcionCambios, SuscripcionGiros } from './realtime.service';
import { ResultadosService } from './resultados.service';
import { SorteosService } from './sorteos.service';
import { SupabaseService } from '../supabase/supabase.service';

export type FaseTransicion = 'reposo' | 'saliendo' | 'entrando';

const SALIDA_MS = 250;
const ENTRADA_MS = 300;
const LIMITE_REFRESCO_MS = 12_000;
const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const movimientoReducido = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const claveGanador = (g: Pick<ResultadoPublico, 'premio_id' | 'premio_cantidad_indice' | 'nombre_participante' | 'girado_en'>): string =>
  g.premio_id ? `${g.premio_id}|${g.premio_cantidad_indice}|${g.nombre_participante}` : `${g.girado_en}|${g.nombre_participante}`;

// Estado y flujo compartido por la vista pública y el modo presentación.
// Se provee por componente (no root): cada pantalla tiene su propia sesión.
//
// REGLA DE PRIVACIDAD: el ganador devuelto por el servidor vive solo en una variable local
// de girar() hasta que termina la animación. Nada del giro (ganador, preselección) se
// escribe en signals/DOM antes de `ganadorRevelado`. Por eso las pantallas secundarias solo
// recargan los participantes cuando el listado público (retrasado 8 s en servidor) cambia.
@Injectable()
export class RuletaSesion {
  private readonly auth = inject(AuthService);
  private readonly sorteosSvc = inject(SorteosService);
  private readonly categoriasSvc = inject(CategoriasService);
  private readonly participantesSvc = inject(ParticipantesService);
  private readonly premiosSvc = inject(PremiosService);
  private readonly resultadosSvc = inject(ResultadosService);
  private readonly giroSvc = inject(GiroService);
  private readonly realtime = inject(RealtimeService);
  private readonly sb = inject(SupabaseService);
  private readonly destroyRef = inject(DestroyRef);

  // true SOLO hasta que la primera consulta responde: el "no hay sorteo activo" nunca se muestra antes.
  readonly cargando = signal(true);
  readonly errorCarga = signal('');
  readonly sinConexion = signal(false);
  readonly sorteo = signal<Sorteo | null>(null);
  readonly categorias = signal<Categoria[]>([]);
  // categoría cuyo CONTENIDO se muestra (rueda, premios) y categoría destino (chip resaltado al instante)
  readonly categoriaId = signal<string | null>(null);
  readonly categoriaDestino = signal<string | null>(null);
  readonly transicion = signal<FaseTransicion>('reposo');
  readonly participantes = signal<Participante[]>([]);
  readonly premios = signal<PremioDisponible[]>([]);
  readonly premioId = signal<string | null>(null);
  // Lo que dibuja la rueda: se actualiza explícitamente (nunca en mitad de un giro).
  readonly segmentos = signal<SegmentoRuleta[]>([]);
  readonly ocupado = signal(false);
  readonly errorGiro = signal('');
  readonly ganadorRevelado = signal<GanadorGiro | null>(null);

  private readonly ganadoresServidor = signal<ResultadoPublico[]>([]);
  private readonly ganadoresLocales = signal<ResultadoPublico[]>([]);
  private readonly clavesNuevas = new Set<string>();
  private ganadoresCargados = false;

  readonly categoria = computed(() => this.categorias().find((c) => c.id === this.categoriaId()) ?? null);
  readonly indiceCategoria = computed(() => Math.max(0, this.categorias().findIndex((c) => c.id === this.categoriaId())));
  readonly premio = computed(() => this.premios().find((p) => p.premio_id === this.premioId()) ?? null);
  // El color de la categoría es un ACENTO (puntero, aro, chips); la rueda usa su propia paleta.
  readonly acento = computed(() => this.categoria()?.color ?? '#F57C00');
  readonly colores = computed(() => coloresSegmentos(this.segmentos().length, this.indiceCategoria()));
  readonly agotadosTodos = computed(() => todosAgotados(this.premios()));
  readonly sinPremios = computed(() => !!this.categoria() && this.premios().length === 0);
  // Habilitador: lo arma un admin (Sorteos / Control en vivo). Sin cuenta, sin botón gris: o hay botón o no hay nada.
  readonly giroHabilitado = computed(() => !!this.sorteo()?.giro_habilitado);
  readonly puedeGirar = computed(() => this.giroHabilitado() && (this.premio()?.restantes ?? 0) > 0 && this.segmentos().length > 0);
  readonly elegibles = computed(() => {
    const rep = this.sorteo()?.permitir_repetidos ?? false;
    return this.participantes().filter((p) => p.activo && (rep || !p.ya_gano));
  });

  // Ganadores del evento, más reciente primero (servidor + giros locales aún sin confirmar).
  readonly ganadores = computed<ResultadoPublico[]>(() => {
    const srv = this.ganadoresServidor();
    const claves = new Set(srv.map(claveGanador));
    return [...this.ganadoresLocales().filter((l) => !claves.has(claveGanador(l))), ...srv];
  });
  readonly ganadoresPorPremio = computed(() => agruparGanadoresPorPremio(this.ganadores()));

  private suscripcionGiros?: SuscripcionGiros;
  private sorteoSuscrito: string | null = null;
  private suscripcionCambios?: SuscripcionCambios;
  private temporizador?: ReturnType<typeof setInterval>;
  private debounce?: ReturnType<typeof setTimeout>;
  private enVuelo = false;
  private iniciada = false;
  private secuenciaCambio = 0;
  private turnoRefresco = 0;

  private readonly alVolverVisible = () => {
    if (!document.hidden) void this.refrescar();
  };
  private readonly alVolverLaRed = () => void this.refrescar();

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.suscripcionGiros?.cerrar();
      this.suscripcionCambios?.cerrar();
      clearInterval(this.temporizador);
      clearTimeout(this.debounce);
      document.removeEventListener('visibilitychange', this.alVolverVisible);
      window.removeEventListener('online', this.alVolverLaRed);
    });
  }

  async iniciar(): Promise<void> {
    if (this.iniciada) return;
    this.iniciada = true;
    await this.auth.inicializar();
    // Dos mecanismos independientes (si falla uno, el otro cubre):
    //  1) Realtime sobre sorteos / categorias / premios;
    //  2) sondeo cada 5 s que corre SIEMPRE, incluso sin sorteo activo, en pausa durante un giro o con la pestaña oculta.
    this.suscripcionCambios = this.realtime.suscribirCambios(() => this.programarRefresco());
    this.temporizador = setInterval(() => void this.refrescar(), INTERVALO_SONDEO_MS);
    document.addEventListener('visibilitychange', this.alVolverVisible);
    window.addEventListener('online', this.alVolverLaRed);
    await this.cargarTodo(false);
  }

  // Varios eventos de Realtime seguidos (p. ej. editar un premio) se agrupan en un único refresco.
  private programarRefresco(): void {
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.refrescar(), 400);
  }

  // Sondeo / Realtime: nunca durante un giro, con la tarjeta del ganador abierta, en un cambio de categoría
  // ni con la pestaña oculta (al volver a verse se refresca al instante).
  async refrescar(): Promise<void> {
    if (document.hidden || this.enVuelo || this.ocupado() || this.ganadorRevelado() || this.transicion() !== 'reposo' || this.cargando()) return;
    this.enVuelo = true;
    const turno = ++this.turnoRefresco;
    try {
      // Con la red caída una consulta puede quedarse colgada mucho rato: si pasa del límite se
      // abandona (su resultado tardío se ignora) para que el siguiente ciclo del sondeo pueda recuperarse.
      await this.conLimite(this.ejecutarRefresco(turno), LIMITE_REFRESCO_MS);
      this.sinConexion.set(false);
    } catch {
      this.turnoRefresco++; // invalida la consulta abandonada
      this.sinConexion.set(true); // se conserva lo que había; el siguiente ciclo reintenta
    } finally {
      this.enVuelo = false;
    }
  }

  private async ejecutarRefresco(turno: number): Promise<void> {
    const nuevo = await this.sorteosSvc.obtenerActivo();
    if (turno !== this.turnoRefresco) return;
    const accion = decidirRefresco(this.sorteo(), nuevo, !!this.errorCarga());
    if (accion === 'recarga-total') await this.cargarTodo(true);
    else if (accion === 'actualizar' && nuevo) await this.actualizarLigero(nuevo);
  }

  private conLimite<T>(p: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolver, rechazar) => {
      const t = setTimeout(() => rechazar(new Error('Tiempo de espera agotado')), ms);
      p.then(
        (v) => {
          clearTimeout(t);
          resolver(v);
        },
        (e) => {
          clearTimeout(t);
          rechazar(e);
        },
      );
    });
  }

  private async cargarTodo(silencioso: boolean): Promise<void> {
    if (!silencioso) this.cargando.set(true);
    try {
      const sorteo = await this.sorteosSvc.obtenerActivo();
      if (!sorteo) {
        this.sorteo.set(null);
        this.categorias.set([]);
        this.categoriaId.set(null);
        this.categoriaDestino.set(null);
        this.participantes.set([]);
        this.premios.set([]);
        this.premioId.set(null);
        this.segmentos.set([]);
        this.ganadoresServidor.set([]);
        this.cerrarCanalGiros();
        this.errorCarga.set('');
        return;
      }
      const cats = (await this.categoriasSvc.listar(sorteo.id)).filter((c) => c.activa);
      this.sorteo.set(sorteo); // sorteo y categorías entran juntos: sin parpadeo de "sin categorías"
      this.categorias.set(cats);
      const cid = cats[0]?.id ?? null;
      this.categoriaId.set(cid);
      this.categoriaDestino.set(cid);
      this.ganadoresCargados = false;
      await Promise.all([this.cargarParticipantes(), this.cargarPremios(true), this.refrescarGanadores()]);
      this.sincronizarRueda();
      this.abrirCanalGiros(sorteo.id);
      this.errorCarga.set('');
      this.sinConexion.set(false);
    } catch (e) {
      // con datos ya mostrados se conservan; sin datos se muestra el error (el sondeo reintenta)
      if (!this.sorteo() && !this.categorias().length) this.errorCarga.set(this.sb.mensajeError(e));
      else this.sinConexion.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  // Mismo sorteo: habilitador, categorías, premios y (si hubo un giro ajeno) ganadores + participantes.
  private async actualizarLigero(nuevo: Sorteo): Promise<void> {
    if (sorteoCambio(this.sorteo(), nuevo)) this.sorteo.set(nuevo);

    const cats = (await this.categoriasSvc.listar(nuevo.id)).filter((c) => c.activa);
    const previas = this.categorias();
    const igual = cats.length === previas.length && cats.every((c, i) => c.id === previas[i].id && c.nombre === previas[i].nombre && c.color === previas[i].color);
    if (!igual) {
      this.categorias.set(cats);
      if (!cats.some((c) => c.id === this.categoriaId())) {
        const cid = cats[0]?.id ?? null;
        this.categoriaId.set(cid);
        this.categoriaDestino.set(cid);
        await this.cargarParticipantes();
        this.sincronizarRueda();
      }
    }
    await this.cargarPremios(false);

    const antes = this.ganadoresServidor().length;
    await this.refrescarGanadores();
    if (this.ganadoresServidor().length !== antes) {
      // el listado público va 8 s por detrás: ya es seguro actualizar la rueda sin adelantar nada
      await this.cargarParticipantes();
      this.sincronizarRueda();
    }
  }

  private abrirCanalGiros(sorteoId: string): void {
    if (this.sorteoSuscrito === sorteoId) return;
    this.cerrarCanalGiros();
    this.sorteoSuscrito = sorteoId;
    this.suscripcionGiros = this.realtime.suscribirGiros(sorteoId, () => {
      // el aviso llega al terminar el giro en otra pantalla; el servidor oculta giros de <8 s
      setTimeout(() => void this.recargarTrasGiroAjeno(), 3000);
    });
  }

  private cerrarCanalGiros(): void {
    this.suscripcionGiros?.cerrar();
    this.suscripcionGiros = undefined;
    this.sorteoSuscrito = null;
  }

  private async recargarTrasGiroAjeno(): Promise<void> {
    if (this.ocupado() || this.ganadorRevelado()) return;
    try {
      await Promise.all([this.refrescarGanadores(), this.cargarParticipantes(), this.cargarPremios(false)]);
      this.sincronizarRueda();
    } catch {
      // el sondeo lo recupera
    }
  }

  async cargarParticipantes(): Promise<void> {
    const cid = this.categoriaId();
    if (!cid) {
      this.participantes.set([]);
      return;
    }
    this.participantes.set(await this.participantesSvc.listar(cid));
  }

  async cargarPremios(forzarAuto: boolean): Promise<void> {
    const cid = this.categoriaId();
    this.aplicarPremios(cid ? await this.premiosSvc.disponibles(cid) : [], forzarAuto);
  }

  // Conserva el premio elegido mientras le queden unidades; si no, salta al primero que tenga.
  private aplicarPremios(lista: PremioDisponible[], forzarAuto: boolean): void {
    this.premios.set(lista);
    const actual = lista.find((p) => p.premio_id === this.premioId());
    if (!forzarAuto && actual && actual.restantes > 0) return;
    this.premioId.set((primerDisponible(lista) ?? lista[0])?.premio_id ?? null);
  }

  async refrescarGanadores(): Promise<void> {
    const s = this.sorteo();
    if (!s) return;
    try {
      const lista = await this.resultadosSvc.resultadosPublicos(s.id);
      if (this.ganadoresCargados) {
        const previas = new Set([...this.ganadoresServidor(), ...this.ganadoresLocales()].map(claveGanador));
        for (const g of lista) if (!previas.has(claveGanador(g))) this.clavesNuevas.add(claveGanador(g));
      }
      this.ganadoresCargados = true;
      this.ganadoresServidor.set(lista);
      // los locales ya confirmados salen solos de `ganadores`; los que el servidor no confirma
      // (p. ej. un reinicio los anuló) se descartan pasado el retraso de 8 s
      this.ganadoresLocales.update((l) => l.filter((x) => Date.now() - Date.parse(x.girado_en) < 20_000));
    } catch {
      // silencioso: se reintenta en el siguiente sondeo
    }
  }

  // Para resaltar solo los ganadores que llegan después de la carga inicial.
  esNuevo(g: ResultadoPublico): boolean {
    return this.clavesNuevas.has(claveGanador(g));
  }
  clave(g: ResultadoPublico): string {
    return claveGanador(g);
  }

  // Copia los participantes elegibles a la rueda (solo fuera de un giro). Si nada cambió no toca la rueda.
  sincronizarRueda(): void {
    if (this.ocupado()) return;
    const nueva = this.elegibles().map((p) => ({ id: p.id, nombre: p.nombre }));
    if (!mismaLista(nueva, this.segmentos())) this.segmentos.set(nueva);
  }

  // Cambio de categoría con transición: la rueda y los textos se desvanecen, se cambia el contenido
  // con todo oculto y vuelven a entrar. Los datos se piden mientras dura el fundido de salida.
  async elegirCategoria(id: string): Promise<void> {
    if (this.ocupado() || id === this.categoriaDestino()) return;
    const turno = ++this.secuenciaCambio;
    this.categoriaDestino.set(id);
    this.errorGiro.set('');
    const sinAnimacion = movimientoReducido();
    this.transicion.set(sinAnimacion ? 'reposo' : 'saliendo');
    try {
      const [participantes, premios] = await Promise.all([
        this.participantesSvc.listar(id),
        this.premiosSvc.disponibles(id),
        sinAnimacion ? Promise.resolve() : esperar(SALIDA_MS),
      ]);
      if (turno !== this.secuenciaCambio) return; // otro clic más reciente
      this.categoriaId.set(id);
      this.participantes.set(participantes);
      this.aplicarPremios(premios, true);
      this.segmentos.set(this.elegibles().map((p) => ({ id: p.id, nombre: p.nombre })));
      if (!sinAnimacion) {
        this.transicion.set('entrando');
        await esperar(ENTRADA_MS);
        if (turno === this.secuenciaCambio) this.transicion.set('reposo');
      }
    } catch (e) {
      if (turno !== this.secuenciaCambio) return;
      this.errorGiro.set(this.sb.mensajeError(e));
      this.categoriaDestino.set(this.categoriaId());
      this.transicion.set('reposo');
    }
  }

  // Cambio de premio dentro de la categoría (los participantes no cambian).
  elegirPremio(id: string): void {
    if (this.ocupado() || id === this.premioId()) return;
    const p = this.premios().find((x) => x.premio_id === id);
    if (!p || p.restantes <= 0) return;
    this.premioId.set(id);
    this.errorGiro.set('');
  }

  // Categoría anterior / siguiente (flechas del teclado en presentación).
  async moverCategoria(delta: 1 | -1): Promise<void> {
    const cats = this.categorias();
    if (cats.length < 2) return;
    const i = cats.findIndex((c) => c.id === this.categoriaDestino());
    await this.elegirCategoria(cats[(i + delta + cats.length) % cats.length].id);
  }

  // Pide el ganador a PostgreSQL y anima la rueda hasta él. El resultado se publica
  // (signal `ganadorRevelado`) solo cuando la animación ha terminado.
  async girar(rueda: RuletaWheel): Promise<void> {
    const pid = this.premioId();
    if (this.ocupado() || !pid || !this.puedeGirar()) return;
    this.ocupado.set(true);
    this.errorGiro.set('');
    this.ganadorRevelado.set(null);
    try {
      const ganador = await this.giroSvc.girar(pid); // variable local: no se expone aún
      const animado = await rueda.girarHasta(ganador.participante_id);
      if (!animado) {
        // lista de la rueda desactualizada: sin animación no hay forma honesta de mostrarlo
        // en el segmento correcto; se anuncia el resultado igualmente.
        await esperar(400);
      }
      const publico: ResultadoPublico = {
        nombre_participante: ganador.nombre,
        categoria_nombre: ganador.categoria_nombre,
        premio_descripcion: ganador.premio_descripcion,
        premio_valor: ganador.premio_valor,
        girado_en: new Date().toISOString(),
        premio_id: ganador.premio_id,
        premio_cantidad_indice: ganador.premio_cantidad_indice,
        premio_cantidad: ganador.premio_cantidad,
      };
      this.clavesNuevas.add(claveGanador(publico));
      this.ganadoresLocales.update((l) => [publico, ...l]);
      // contadores y habilitador, ya sin riesgo de adelantar nada: la animación terminó
      this.premios.update((l) => l.map((p) => (p.premio_id === ganador.premio_id ? { ...p, entregados: ganador.premio_cantidad - ganador.restantes, restantes: ganador.restantes } : p)));
      this.sorteo.update((s) => (s && s.auto_bloquear_tras_giro ? { ...s, giro_habilitado: false } : s));
      this.ganadorRevelado.set(ganador);
      this.suscripcionGiros?.notificar();
    } catch (e) {
      this.errorGiro.set(e instanceof GiroError ? e.message : 'No se pudo girar la ruleta. Intenta de nuevo.');
      if (e instanceof GiroError) setTimeout(() => void this.refrescar(), 300); // p. ej. se bloqueó o se agotó: se resincroniza
    } finally {
      this.ocupado.set(false);
    }
  }

  // Al cerrar la tarjeta del ganador: la rueda ya puede refrescarse sin spoilear nada.
  async descartarGanador(): Promise<void> {
    if (!this.ganadorRevelado()) return;
    this.ganadorRevelado.set(null);
    try {
      await this.cargarParticipantes();
      await this.cargarPremios(false);
    } catch {
      // se mantiene la lista anterior
    }
    this.sincronizarRueda();
    void this.refrescarGanadores();
    void this.refrescar();
  }

  // Tras iniciar sesión en contexto (modal): recarga lo que depende de ser admin.
  async alIniciarSesion(): Promise<void> {
    await this.auth.inicializar();
  }
}
