import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SegmentoNumero } from '../models/participante.model';
import { PremioActual, PremioRespaldo } from '../models/premio.model';
import { GanadorGiro, ResultadoPublico } from '../models/resultado.model';
import { Sorteo } from '../models/sorteo.model';
import { TiraNumeros } from '../../shared/ui/tira-numeros/tira-numeros';
import { INTERVALO_SONDEO_MS, decidirRefresco, firmaGanadores, sorteoCambio } from '../../shared/utils/refresco';
import { mismoPozo } from '../../shared/utils/tira-math';
import { GiroError, GiroService } from './giro.service';
import { EstadoPublico, EstadoPublicoService } from './estado-publico.service';
import { RealtimeService, SuscripcionCambios, SuscripcionGiros } from './realtime.service';
import { ResultadosService } from './resultados.service';
import { SorteosService } from './sorteos.service';
import { SupabaseService } from '../supabase/supabase.service';

const LIMITE_REFRESCO_MS = 12_000;
const LIMITE_GANADORES = 100;
export const ACENTO_NORMAL = '#F57C00';
// el modo respaldo lleva otro acento para que nadie confunda las dos rifas
export const ACENTO_RESPALDO = '#8E44AD';
// RD-09: tras un fallo se reintenta a los 800 ms y a los 2 s; el tercer fallo seguido marca "sin conexión"
const REINTENTOS_MS = [800, 2000];
const FALLOS_SIN_CONEXION = 3;
const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const claveGanador = (g: Pick<ResultadoPublico, 'premio_id' | 'premio_cantidad_indice' | 'nombre_participante' | 'girado_en'>): string =>
  g.premio_id ? `${g.premio_id}|${g.premio_cantidad_indice}|${g.nombre_participante}` : `${g.girado_en}|${g.nombre_participante}`;

// Estado y flujo compartido por la vista pública y el modo presentación.
// Se provee por componente (no root): cada pantalla tiene su propia sesión.
//
// Flujo (ronda 5): sorteo → premio actual (público a propósito) + elegibles (nombres de quien puede ganarlo) → giro.
// El motor está invertido: premio de la cola → su categoría → nombre al azar (girar_premio_actual). La pantalla nunca
// conoce categorías; el nombre del GANADOR solo llega dentro del resultado de un giro (y se publica tras la animación).
//
// REGLA DE PRIVACIDAD: el ganador devuelto por el servidor vive solo en una variable local
// de girar() hasta que termina la animación. Nada del giro se escribe en signals/DOM antes de
// `ganadorRevelado`. Por eso las pantallas secundarias solo recargan el pozo cuando el listado
// público (retrasado 8 s en servidor) cambia, cuando llega el aviso Broadcast, o al cerrar la tarjeta.
@Injectable()
export class RuletaSesion {
  private readonly auth = inject(AuthService);
  private readonly sorteosSvc = inject(SorteosService);
  private readonly estadoSvc = inject(EstadoPublicoService);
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
  // lo que dibuja la tira: se actualiza explícitamente (nunca en mitad de un giro)
  readonly numeros = signal<SegmentoNumero[]>([]);
  // relleno visual de la tira cuando quedan pocos elegibles (nombres de quien ya no puede ganar este premio)
  readonly relleno = signal<SegmentoNumero[]>([]);
  // el premio que se sortea ahora (null: no queda ninguno / modo respaldo). Cambia al CERRAR la tarjeta del ganador,
  // nunca durante la revelación: si la cabecera cambiara antes, delataría que el giro terminó.
  readonly premioActual = signal<PremioActual | null>(null);
  readonly premioRespaldo = signal<PremioRespaldo | null>(null);
  readonly ocupado = signal(false);
  readonly errorGiro = signal('');
  readonly ganadorRevelado = signal<GanadorGiro | null>(null);
  // sube cada vez que un admin pide un giro (desde el móvil) y ESTA pantalla debe ejecutarlo (solo la presentación lo activa)
  readonly solicitudGiro = signal(0);
  private atiendeSolicitudes = false;
  private solicitudVista = 0;

  private readonly ganadoresServidor = signal<ResultadoPublico[]>([]);
  private readonly ganadoresLocales = signal<ResultadoPublico[]>([]);
  private readonly clavesNuevas = new Set<string>();
  private ganadoresCargados = false;
  // lo que el servidor anunció como próximo premio en la respuesta del giro: solo se usa al cerrar la tarjeta
  // si no se puede recargar el estado
  private proximoPendiente: { descripcion: string; icono: string | null } | null = null;

  readonly modoRespaldo = computed(() => !!this.sorteo()?.respaldo_premio_id);
  readonly acento = computed(() => (this.modoRespaldo() ? ACENTO_RESPALDO : ACENTO_NORMAL));
  readonly enJuego = computed(() => this.numeros().length);
  // Habilitador: lo arma un admin (Sorteos / Control en vivo). Sin cuenta, sin botón gris: o hay botón o no hay nada.
  readonly giroHabilitado = computed(() => !!this.sorteo()?.giro_habilitado);
  // Con la ruleta bloqueada NO se muestra el premio (ni el de respaldo): se revela al habilitar.
  readonly enPausa = computed(() => !!this.sorteo() && !this.giroHabilitado());
  // Tira que se dibuja: en pausa el servidor no manda a nadie, así que se pintan fichas «?» de adorno (sin datos reales).
  readonly numerosTira = computed<SegmentoNumero[]>(() =>
    this.enPausa() ? Array.from({ length: 24 }, (_, i) => ({ id: `pausa-${i}`, etiqueta: '?' })) : this.numeros(),
  );
  readonly premioVisible = computed(() => (this.giroHabilitado() ? this.premioActual() : null));
  readonly premioRespaldoVisible = computed(() => (this.giroHabilitado() ? this.premioRespaldo() : null));
  // hay que tener a quién sortear y algo que sortear: el premio actual (o el de respaldo con unidades)
  readonly puedeGirar = computed(
    () =>
      this.giroHabilitado() &&
      this.enJuego() > 0 &&
      (this.modoRespaldo() ? (this.premioRespaldo()?.restantes ?? 0) > 0 : !!this.premioActual()),
  );

  // Ganadores del evento, más reciente primero (servidor + giros locales aún sin confirmar).
  readonly ganadores = computed<ResultadoPublico[]>(() => {
    const srv = this.ganadoresServidor();
    const claves = new Set(srv.map(claveGanador));
    return [...this.ganadoresLocales().filter((l) => !claves.has(claveGanador(l))), ...srv];
  });

  private suscripcionGiros?: SuscripcionGiros;
  private sorteoSuscrito: string | null = null;
  private suscripcionCambios?: SuscripcionCambios;
  private temporizador?: ReturnType<typeof setInterval>;
  private debounce?: ReturnType<typeof setTimeout>;
  private enVuelo = false;
  private iniciada = false;
  private turnoRefresco = 0;
  private enVueloSolicitud = false;
  private fallosSeguidos = 0;
  private temporizadorReintento?: ReturnType<typeof setTimeout>;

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
      clearTimeout(this.debouncePozo);
      clearTimeout(this.temporizadorReintento);
      document.removeEventListener('visibilitychange', this.alVolverVisible);
      window.removeEventListener('online', this.alVolverLaRed);
    });
  }

  // La presentación atiende las peticiones de giro remoto; la vista pública no.
  activarSolicitudesRemotas(): void {
    this.atiendeSolicitudes = true;
  }

  async iniciar(): Promise<void> {
    if (this.iniciada) return;
    this.iniciada = true;
    // RD-05: la sesión se restaura en paralelo (solo decide el texto del menú); el giro lo valida el servidor.
    void this.auth.inicializar();
    // Dos mecanismos independientes (si falla uno, el otro cubre):
    //  1) Realtime sobre sorteos / categorias / premios (los cambios de presentes/números llegan por Broadcast);
    //  2) sondeo cada 5 s que corre SIEMPRE, incluso sin sorteo activo, en pausa durante un giro o con la pestaña oculta.
    this.suscripcionCambios = this.realtime.suscribirCambios(
      () => {
        this.programarRefresco();
        void this.revisarSolicitud();
      },
      // un admin cambió premios (p. ej. «Sortear este ahora» o el orden de la cola): se recarga el premio actual.
      // recargarNumeros ya calla durante un giro y con la tarjeta del ganador abierta.
      () => this.programarRecargaPozo(),
    );
    this.temporizador = setInterval(() => void this.cicloSondeo(), INTERVALO_SONDEO_MS);
    document.addEventListener('visibilitychange', this.alVolverVisible);
    window.addEventListener('online', this.alVolverLaRed);
    await this.cargarTodo(false);
  }

  private debouncePozo?: ReturnType<typeof setTimeout>;
  // Guardar el orden de la cola actualiza muchas filas de `premios` seguidas: se agrupan en una sola recarga.
  // true desde que un admin cambia los premios hasta que el pozo se recarga (si llega un giro entre medias, se recarga antes)
  private pozoSucio = false;
  private programarRecargaPozo(): void {
    this.pozoSucio = true;
    clearTimeout(this.debouncePozo);
    this.debouncePozo = setTimeout(() => void this.recargarNumeros(false), 600);
  }

  // Varios eventos de Realtime seguidos (p. ej. editar un premio) se agrupan en un único refresco.
  private programarRefresco(): void {
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.refrescar(), 400);
  }

  // Sondeo / Realtime: nunca durante un giro, con la tarjeta del ganador abierta ni con la pestaña
  // oculta (al volver a verse se refresca al instante).
  // RD-08: un ciclo pide el sorteo UNA vez y lo reparte. Las guardas de cada rama siguen siendo distintas:
  // refrescar() calla con la tarjeta abierta; revisarSolicitud() NO (el giro remoto debe llegar aunque el TV
  // enseñe al ganador anterior).
  private async cicloSondeo(): Promise<void> {
    if (!this.puedeRefrescar() && !this.puedeRevisarSolicitud()) return;
    const fuente = this.sorteosSvc.obtenerActivo();
    await Promise.all([this.refrescar(fuente), this.revisarSolicitud(fuente)]);
  }

  private puedeRefrescar(): boolean {
    return !(document.hidden || this.enVuelo || this.ocupado() || this.ganadorRevelado() || this.cargando());
  }

  private puedeRevisarSolicitud(): boolean {
    return this.atiendeSolicitudes && !this.cargando() && !this.enVueloSolicitud;
  }

  // `fuente`: consulta del sorteo ya lanzada por el ciclo del sondeo (si no, pide la suya).
  async refrescar(fuente?: Promise<Sorteo | null>): Promise<void> {
    if (!this.puedeRefrescar()) {
      void fuente?.catch(() => undefined); // la consulta compartida no debe quedar sin atender
      return;
    }
    clearTimeout(this.temporizadorReintento); // los reintentos no se encolan: un ciclo nuevo los cancela
    this.enVuelo = true;
    const turno = ++this.turnoRefresco;
    try {
      // Con la red caída una consulta puede quedarse colgada mucho rato: si pasa del límite se
      // abandona (su resultado tardío se ignora) para que el siguiente ciclo del sondeo pueda recuperarse.
      await this.conLimite(this.ejecutarRefresco(turno, fuente), LIMITE_REFRESCO_MS);
      this.fallosSeguidos = 0;
      this.sinConexion.set(false);
    } catch {
      this.turnoRefresco++; // invalida la consulta abandonada
      // se conserva lo que había en pantalla; reintento rápido y, tras 3 fallos seguidos, aviso discreto
      this.fallosSeguidos++;
      if (this.fallosSeguidos >= FALLOS_SIN_CONEXION) this.sinConexion.set(true);
      const espera = REINTENTOS_MS[this.fallosSeguidos - 1];
      if (espera !== undefined) this.temporizadorReintento = setTimeout(() => void this.refrescar(), espera);
    } finally {
      this.enVuelo = false;
    }
  }

  private async ejecutarRefresco(turno: number, fuente?: Promise<Sorteo | null>): Promise<void> {
    const nuevo = await (fuente ?? this.sorteosSvc.obtenerActivo());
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
      // RD-04 / RE-09: un solo viaje (estado_publico v2). Antes (ronda 4) había un camino de respaldo que pedía
      // sorteo + numeros_en_juego + conteos + ganadores por separado: se quitó porque ya no puede funcionar
      // (numeros_en_juego devuelve números y el motor es otro). Si la RPC falla se propaga al catch: el reintento
      // y el chip "Sin conexión" de la ronda 4 se encargan.
      const estado = await this.estadoSvc.estadoPublico();
      const sorteo = estado.sorteo;
      if (!sorteo) {
        this.sorteo.set(null);
        this.numeros.set([]);
        this.premioActual.set(null);
        this.premioRespaldo.set(null);
        this.ganadoresServidor.set([]);
        this.cerrarCanalGiros();
        this.errorCarga.set('');
        return;
      }
      this.ganadoresCargados = false;
      // lo que ya estaba pedido antes de abrir esta pantalla no cuenta (solo las peticiones nuevas)
      this.solicitudVista = Math.max(this.solicitudVista, sorteo.giro_solicitud ?? 0);
      // sorteo, premio actual, elegibles y ganadores entran juntos: sin parpadeo
      this.aplicarPozo(estado);
      this.aplicarGanadores(estado.ganadores);
      this.sorteo.set(sorteo);
      this.abrirCanalGiros(sorteo.id);
      this.errorCarga.set('');
      this.fallosSeguidos = 0;
      this.sinConexion.set(false);
    } catch (e) {
      // con datos ya mostrados se conservan; sin datos se muestra el error (el sondeo reintenta)
      if (!this.sorteo()) this.errorCarga.set(this.sb.mensajeError(e));
      else this.sinConexion.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  // Premio actual + elegibles + premio de respaldo (todo sale de estado_publico v2). La tira solo se toca si la lista cambió.
  private aplicarPozo(e: Pick<EstadoPublico, 'elegibles' | 'relleno' | 'premioActual' | 'premioRespaldo'>): void {
    const cambio = !mismoPozo(e.elegibles, this.numeros());
    if (cambio) this.numeros.set(e.elegibles);
    // el relleno solo se renueva si cambió el pozo (o no había): un sondeo no debe rehacer la tira
    if (cambio || !this.relleno().length) this.relleno.set(e.relleno);
    this.premioActual.set(e.premioActual);
    this.premioRespaldo.set(e.premioRespaldo);
    this.proximoPendiente = null;
  }

  // Recarga el pozo desde estado_publico (un solo viaje). Solo se llama FUERA de un giro y con la tarjeta cerrada.
  private async cargarPozo(sorteo: Sorteo): Promise<void> {
    const e = await this.estadoSvc.estadoPublico(sorteo.id);
    if (e.sorteo) this.aplicarPozo(e);
  }

  // ¿Un admin pidió un giro? Se consulta aparte de refrescar(): debe atenderse aunque haya una tarjeta abierta.
  // Solo la presentación lo hace. Una petición nueva sube `solicitudGiro` y el componente gira.
  private async revisarSolicitud(fuente?: Promise<Sorteo | null>): Promise<void> {
    if (!this.puedeRevisarSolicitud()) {
      void fuente?.catch(() => undefined);
      return;
    }
    this.enVueloSolicitud = true;
    try {
      const s = await (fuente ?? this.sorteosSvc.obtenerActivo());
      // solo peticiones nuevas y aún sin reclamar (si el Broadcast directo ya lo atendió, no se repite)
      if (!s || (s.giro_solicitud ?? 0) <= this.solicitudVista || (s.giro_atendido ?? 0) >= (s.giro_solicitud ?? 0)) return;
      this.solicitudVista = s.giro_solicitud;
      if (this.ocupado()) return; // ya está girando: se ignora el toque repetido
      if (this.sorteo()?.id === s.id) this.sorteo.set(s); // trae giro_habilitado = true
      this.solicitudGiro.update((n) => n + 1);
    } catch {
      // el siguiente sondeo lo reintenta
    } finally {
      this.enVueloSolicitud = false;
    }
  }

  // Mismo sorteo: habilitador, modo respaldo y (si hubo un giro ajeno o un cambio de modo) ganadores + pozo.
  private async actualizarLigero(nuevo: Sorteo): Promise<void> {
    const modoAntes = this.sorteo()?.respaldo_premio_id ?? null;
    const habilitadaAntes = !!this.sorteo()?.giro_habilitado;
    if (sorteoCambio(this.sorteo(), nuevo)) this.sorteo.set(nuevo);
    const modoCambio = (nuevo.respaldo_premio_id ?? null) !== modoAntes;

    const antes = firmaGanadores(this.ganadoresServidor());
    await this.refrescarGanadores(nuevo.id);
    // el listado público va 8 s por detrás: ya es seguro actualizar el pozo sin adelantar nada
    // al habilitar/bloquear el servidor muestra/oculta el premio: se recarga el pozo
    const habilitacionCambio = !!nuevo.giro_habilitado !== habilitadaAntes;
    if (modoCambio || habilitacionCambio || firmaGanadores(this.ganadoresServidor()) !== antes) await this.cargarPozo(nuevo);
  }

  private abrirCanalGiros(sorteoId: string): void {
    if (this.sorteoSuscrito === sorteoId) return;
    this.cerrarCanalGiros();
    this.sorteoSuscrito = sorteoId;
    this.suscripcionGiros = this.realtime.suscribirGiros(sorteoId, {
      // el aviso llega al terminar el giro en otra pantalla; el servidor oculta giros de <8 s
      alGiro: () => setTimeout(() => void this.recargarNumeros(true), 3000),
      // un admin marcó presentes/ausentes, movió o importó números
      alCambioNumeros: () => void this.recargarNumeros(true),
      // orden directa del móvil: la presentación gira al instante (el servidor valida la petición del admin)
      alOrdenGiro: () => {
        if (this.atiendeSolicitudes && !this.ocupado()) this.solicitudGiro.update((n) => n + 1);
      },
    });
  }

  private cerrarCanalGiros(): void {
    this.suscripcionGiros?.cerrar();
    this.suscripcionGiros = undefined;
    this.sorteoSuscrito = null;
  }

  // Recarga pozo (y ganadores) fuera de un giro y sin la tarjeta abierta. Si la tarjeta está abierta el
  // pozo se recarga igualmente al cerrarla (descartarGanador).
  async recargarNumeros(conGanadores = false): Promise<void> {
    const s = this.sorteo();
    if (!s || this.ocupado() || this.ganadorRevelado()) return;
    try {
      const fresco = (await this.sorteosSvc.obtenerActivo()) ?? s;
      if (this.ocupado() || this.ganadorRevelado()) return; // empezó un giro mientras se consultaba
      if (sorteoCambio(this.sorteo(), fresco)) this.sorteo.set(fresco);
      await Promise.all([this.cargarPozo(fresco), conGanadores ? this.refrescarGanadores(fresco.id) : Promise.resolve()]);
      this.pozoSucio = false;
    } catch {
      // el sondeo lo recupera
    }
  }

  async refrescarGanadores(sorteoId = this.sorteo()?.id): Promise<void> {
    if (!sorteoId) return;
    try {
      const lista = await this.resultadosSvc.resultadosPublicos(sorteoId, LIMITE_GANADORES);
      this.aplicarGanadores(lista);
    } catch {
      // silencioso: se reintenta en el siguiente sondeo
    }
  }

  private aplicarGanadores(lista: ResultadoPublico[]): void {
    if (this.ganadoresCargados) {
      const previas = new Set([...this.ganadoresServidor(), ...this.ganadoresLocales()].map(claveGanador));
      for (const g of lista) if (!previas.has(claveGanador(g))) this.clavesNuevas.add(claveGanador(g));
    }
    this.ganadoresCargados = true;
    this.ganadoresServidor.set(lista);
    // los locales ya confirmados salen solos de `ganadores`; los que el servidor no confirma
    // (p. ej. un reinicio o un "no estaba presente" los anuló) se descartan pasado el retraso de 8 s + margen
    this.ganadoresLocales.update((l) => l.filter((x) => Date.now() - Date.parse(x.girado_en) < 12_000));
  }

  // Para resaltar solo los ganadores que llegan después de la carga inicial.
  esNuevo(g: ResultadoPublico): boolean {
    return this.clavesNuevas.has(claveGanador(g));
  }
  clave(g: ResultadoPublico): string {
    return claveGanador(g);
  }

  // Pide el ganador a PostgreSQL y anima la tira hasta él. El resultado se publica
  // (signal `ganadorRevelado`) solo cuando la animación ha terminado.
  //
  // `remoto`: el giro lo ordenó un admin desde el móvil. Un solo viaje al servidor (girar_remoto reclama la petición
  // y gira); no hace falta que el estado local esté al día, el servidor valida todo.
  async girar(tira: TiraNumeros, remoto = false): Promise<void> {
    const s = this.sorteo();
    if (!s || this.ocupado()) return;
    if (remoto ? this.enJuego() <= 0 : !this.puedeGirar()) return;
    this.ocupado.set(true);
    this.errorGiro.set('');
    const habiaTarjeta = !!this.ganadorRevelado();
    this.ganadorRevelado.set(null); // en remoto cierra al instante la tarjeta anterior
    try {
      // El premio que se sortea lo decide el servidor al girar. Si un admin lo cambió («Sortear este ahora») mientras la tarjeta
      // del ganador anterior seguía abierta (o hace un instante), esta pantalla no lo recargó (calla con la tarjeta abierta):
      // la cabecera mostraría el premio viejo y la tira el pozo viejo. Se sincroniza ANTES de girar (después, el ganador ya
      // no estaría en el pozo).
      if (habiaTarjeta || this.pozoSucio) {
        try {
          await this.cargarPozo(s);
          this.pozoSucio = false;
        } catch {
          // sin conexión: se gira igualmente con lo que hay
        }
      }
      const respaldoId = s.respaldo_premio_id;
      // variable local: no se expone aún
      const ganador = remoto
        ? await this.giroSvc.girarRemoto(s.id)
        : respaldoId
          ? await this.giroSvc.rifaRespaldo(s.id, respaldoId)
          : await this.giroSvc.girarPremioActual(s.id);
      if (!ganador) return; // nadie lo pidió o ya lo atendió otra presentación
      // red de seguridad: la cabecera siempre debe decir el premio que de verdad se está entregando
      if (!this.sorteo()?.respaldo_premio_id &&this.premioActual()?.premio_id !== ganador.premio_id) {
        this.premioActual.set({
          premio_id: ganador.premio_id,
          descripcion: ganador.premio_descripcion,
          valor: ganador.premio_valor,
          icono: ganador.icono ?? null,
          unidad_indice: ganador.premio_cantidad_indice,
          cantidad: ganador.premio_cantidad,
        });
      }
      const animado = await tira.girarHasta(ganador.participante_id);
      if (!animado) {
        // pozo de la tira desactualizado: sin animación no hay forma honesta de mostrarlo bajo el
        // marcador; se anuncia el resultado igualmente.
        await esperar(400);
      }
      const enRespaldo = remoto ? !!this.sorteo()?.respaldo_premio_id : !!respaldoId;
      const publico: ResultadoPublico = {
        nombre_participante: ganador.nombre,
        premio_descripcion: ganador.premio_descripcion,
        premio_valor: ganador.premio_valor,
        girado_en: new Date().toISOString(),
        premio_id: ganador.premio_id,
        premio_cantidad_indice: ganador.premio_cantidad_indice,
        premio_cantidad: ganador.premio_cantidad,
        es_respaldo: enRespaldo,
        icono: ganador.icono ?? null,
      };
      this.clavesNuevas.add(claveGanador(publico));
      this.ganadoresLocales.update((l) => [publico, ...l]);
      // habilitador y stock del respaldo, ya sin riesgo de adelantar nada: la animación terminó.
      // La cabecera NO cambia de premio aquí: el próximo se anuncia al cerrar la tarjeta (descartarGanador).
      this.proximoPendiente = ganador.proximo_descripcion ? { descripcion: ganador.proximo_descripcion, icono: ganador.proximo_icono ?? null } : null;
      this.premioRespaldo.update((p) => (p && p.premio_id === ganador.premio_id ? { ...p, entregados: ganador.premio_cantidad - ganador.restantes, restantes: ganador.restantes } : p));
      this.sorteo.update((x) => (x && x.auto_bloquear_tras_giro ? { ...x, giro_habilitado: false } : x));
      this.ganadorRevelado.set(ganador);
      this.suscripcionGiros?.notificar();
    } catch (e) {
      this.errorGiro.set(e instanceof GiroError ? e.message : 'No se pudo girar la ruleta (falló la conexión o el servidor). Pide el giro otra vez.');
      if (e instanceof GiroError) setTimeout(() => void this.resincronizar(), 300); // p. ej. se bloqueó o se agotó
    } finally {
      this.ocupado.set(false);
    }
  }

  private async resincronizar(): Promise<void> {
    await this.refrescar();
    await this.recargarNumeros(true);
  }

  // Al cerrar la tarjeta del ganador: el estado ya puede refrescarse sin spoilear nada. Aquí (y no antes) la cabecera
  // anuncia el próximo premio y el ganador sale de la tira; el modo respaldo se re-evalúa.
  async descartarGanador(): Promise<void> {
    if (!this.ganadorRevelado()) return;
    const proximo = this.proximoPendiente;
    this.ganadorRevelado.set(null);
    try {
      const e = await this.estadoSvc.estadoPublico();
      if (e.sorteo) {
        this.sorteo.set(e.sorteo);
        this.aplicarPozo(e);
      }
    } catch {
      // sin conexión: se anuncia lo que dijo el servidor en la respuesta del giro; la tira se recarga en el siguiente sondeo
      if (proximo && !this.modoRespaldo()) {
        this.premioActual.set({ premio_id: '', descripcion: proximo.descripcion, valor: null, icono: proximo.icono, unidad_indice: 0, cantidad: 0 });
      }
    }
    void this.refrescarGanadores();
    void this.refrescar();
  }

  // Tras iniciar sesión en contexto (modal): recarga lo que depende de ser admin.
  async alIniciarSesion(): Promise<void> {
    await this.auth.inicializar();
  }
}
