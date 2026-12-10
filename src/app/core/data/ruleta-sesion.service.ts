import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SegmentoNumero } from '../models/participante.model';
import { PremioRespaldo } from '../models/premio.model';
import { GanadorGiro, ResultadoPublico } from '../models/resultado.model';
import { Sorteo } from '../models/sorteo.model';
import { TiraNumeros } from '../../shared/ui/tira-numeros/tira-numeros';
import { INTERVALO_SONDEO_MS, decidirRefresco, firmaGanadores, sorteoCambio } from '../../shared/utils/refresco';
import { mismoPozo } from '../../shared/utils/tira-math';
import { GiroError, GiroService } from './giro.service';
import { EstadoPublico, EstadoPublicoService } from './estado-publico.service';
import { NumerosService } from './numeros.service';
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
// Flujo (ronda 3): sorteo → números → giro. La pantalla solo conoce NÚMEROS: nombres y categorías
// únicamente llegan dentro del resultado de un giro (y el nombre solo tras la animación).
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
  private readonly numerosSvc = inject(NumerosService);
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
  readonly totalNumeros = signal(0);
  readonly totalUnidades = signal(0);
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
  // tras revelar un giro, el contador "quedan N" usa lo que dijo el servidor sin recargar el pozo
  private readonly restantesRevelados = signal<number | null>(null);

  readonly modoRespaldo = computed(() => !!this.sorteo()?.respaldo_premio_id);
  readonly acento = computed(() => (this.modoRespaldo() ? ACENTO_RESPALDO : ACENTO_NORMAL));
  readonly enJuego = computed(() => this.restantesRevelados() ?? this.numeros().length);
  // Habilitador: lo arma un admin (Sorteos / Control en vivo). Sin cuenta, sin botón gris: o hay botón o no hay nada.
  readonly giroHabilitado = computed(() => !!this.sorteo()?.giro_habilitado);
  readonly puedeGirar = computed(
    () => this.giroHabilitado() && this.enJuego() > 0 && (!this.modoRespaldo() || (this.premioRespaldo()?.restantes ?? 0) > 0),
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
    this.suscripcionCambios = this.realtime.suscribirCambios(() => {
      this.programarRefresco();
      void this.revisarSolicitud();
    });
    this.temporizador = setInterval(() => void this.cicloSondeo(), INTERVALO_SONDEO_MS);
    document.addEventListener('visibilitychange', this.alVolverVisible);
    window.addEventListener('online', this.alVolverLaRed);
    await this.cargarTodo(false);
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
      // RD-04: un solo viaje. Si la RPC falla por lo que sea (incluido "no existe" si el SQL 19 aún no está
      // aplicado) se cae, sin avisar, al camino de siempre (más abajo): sorteo + pozo + conteos + ganadores.
      const estado = await this.intentarEstadoPublico();
      const sorteo = estado ? estado.sorteo : await this.sorteosSvc.obtenerActivo();
      if (!sorteo) {
        this.sorteo.set(null);
        this.numeros.set([]);
        this.totalNumeros.set(0);
        this.totalUnidades.set(0);
        this.premioRespaldo.set(null);
        this.restantesRevelados.set(null);
        this.ganadoresServidor.set([]);
        this.cerrarCanalGiros();
        this.errorCarga.set('');
        return;
      }
      this.ganadoresCargados = false;
      // lo que ya estaba pedido antes de abrir esta pantalla no cuenta (solo las peticiones nuevas)
      this.solicitudVista = Math.max(this.solicitudVista, sorteo.giro_solicitud ?? 0);
      // sorteo, pozo y ganadores entran juntos: sin parpadeo
      if (estado) {
        this.aplicarPozo(estado.numeros, estado.conteos, estado.premioRespaldo);
        this.aplicarGanadores(estado.ganadores);
      } else {
        // RESPALDO (camino anterior a la ronda 4): tres consultas en paralelo una vez conocido el sorteo
        await Promise.all([this.cargarPozo(sorteo), this.refrescarGanadores(sorteo.id)]);
      }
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

  private async intentarEstadoPublico(): Promise<EstadoPublico | null> {
    try {
      return await this.estadoSvc.estadoPublico();
    } catch {
      return null;
    }
  }

  private aplicarPozo(numeros: SegmentoNumero[], conteos: { numeros: number; unidades: number }, premio: PremioRespaldo | null): void {
    if (!mismoPozo(numeros, this.numeros())) this.numeros.set(numeros);
    this.totalNumeros.set(conteos.numeros);
    this.totalUnidades.set(conteos.unidades);
    this.premioRespaldo.set(premio);
    this.restantesRevelados.set(null);
  }

  // Pozo (normal o de respaldo), totales y premio de respaldo del sorteo dado.
  private async cargarPozo(sorteo: Sorteo): Promise<void> {
    const respaldoId = sorteo.respaldo_premio_id;
    const [numeros, conteos, premio] = await Promise.all([
      respaldoId ? this.numerosSvc.respaldo(sorteo.id) : this.numerosSvc.enJuego(sorteo.id),
      this.numerosSvc.conteos(sorteo.id),
      respaldoId ? this.numerosSvc.premioRespaldo(respaldoId) : Promise.resolve(null),
    ]);
    this.aplicarPozo(numeros, conteos, premio);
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
    if (sorteoCambio(this.sorteo(), nuevo)) this.sorteo.set(nuevo);
    const modoCambio = (nuevo.respaldo_premio_id ?? null) !== modoAntes;

    const antes = firmaGanadores(this.ganadoresServidor());
    await this.refrescarGanadores(nuevo.id);
    // el listado público va 8 s por detrás: ya es seguro actualizar el pozo sin adelantar nada
    if (modoCambio || firmaGanadores(this.ganadoresServidor()) !== antes) await this.cargarPozo(nuevo);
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
    this.ganadorRevelado.set(null); // en remoto cierra al instante la tarjeta anterior
    try {
      const respaldoId = s.respaldo_premio_id;
      // variable local: no se expone aún
      const ganador = remoto
        ? await this.giroSvc.girarRemoto(s.id)
        : respaldoId
          ? await this.giroSvc.rifaRespaldo(s.id, respaldoId)
          : await this.giroSvc.girarNumero(s.id);
      if (!ganador) return; // nadie lo pidió o ya lo atendió otra presentación
      const animado = await tira.girarHasta(ganador.participante_id);
      if (!animado) {
        // pozo de la tira desactualizado: sin animación no hay forma honesta de mostrarlo bajo el
        // marcador; se anuncia el resultado igualmente.
        await esperar(400);
      }
      const enRespaldo = remoto ? !!this.sorteo()?.respaldo_premio_id : !!respaldoId;
      const publico: ResultadoPublico = {
        numero_participante: ganador.numero,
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
      // contadores y habilitador, ya sin riesgo de adelantar nada: la animación terminó
      this.restantesRevelados.set(ganador.numeros_restantes);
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

  // Al cerrar la tarjeta del ganador: el pozo ya puede refrescarse sin spoilear nada (el ganador, y
  // cualquier número cuya categoría se agotó, salen de la tira; el modo respaldo se re-evalúa).
  async descartarGanador(): Promise<void> {
    if (!this.ganadorRevelado()) return;
    this.ganadorRevelado.set(null);
    try {
      const fresco = await this.sorteosSvc.obtenerActivo();
      if (fresco) {
        this.sorteo.set(fresco);
        await this.cargarPozo(fresco);
      }
    } catch {
      // se mantiene el pozo anterior
    }
    void this.refrescarGanadores();
    void this.refrescar();
  }

  // Tras iniciar sesión en contexto (modal): recarga lo que depende de ser admin.
  async alIniciarSesion(): Promise<void> {
    await this.auth.inicializar();
  }
}
