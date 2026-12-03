import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Categoria } from '../models/categoria.model';
import { Participante, SegmentoRuleta } from '../models/participante.model';
import { GanadorGiro, ResultadoPublico } from '../models/resultado.model';
import { Sorteo } from '../models/sorteo.model';
import { RuletaWheel } from '../../shared/ui/ruleta-wheel/ruleta-wheel';
import { coloresSegmentos } from '../../shared/utils/paleta-segmentos';
import { CategoriasService } from './categorias.service';
import { GiroError, GiroService } from './giro.service';
import { ParticipantesService } from './participantes.service';
import { RealtimeService, SuscripcionGiros } from './realtime.service';
import { ResultadosService } from './resultados.service';
import { SorteosService } from './sorteos.service';
import { SupabaseService } from '../supabase/supabase.service';

// Estado y flujo compartido por la vista pública y el modo presentación.
// Se provee por componente (no root): cada pantalla tiene su propia sesión.
//
// REGLA DE PRIVACIDAD: el ganador devuelto por el servidor vive solo en una variable local
// de girar() hasta que termina la animación. Nada del giro (ganador, preselección) se
// escribe en signals/DOM antes de `ganadorRevelado`.
@Injectable()
export class RuletaSesion {
  private readonly auth = inject(AuthService);
  private readonly sorteosSvc = inject(SorteosService);
  private readonly categoriasSvc = inject(CategoriasService);
  private readonly participantesSvc = inject(ParticipantesService);
  private readonly resultadosSvc = inject(ResultadosService);
  private readonly giroSvc = inject(GiroService);
  private readonly realtime = inject(RealtimeService);
  private readonly sb = inject(SupabaseService);
  private readonly destroyRef = inject(DestroyRef);

  readonly cargando = signal(true);
  readonly errorCarga = signal('');
  readonly sorteo = signal<Sorteo | null>(null);
  readonly categorias = signal<Categoria[]>([]);
  readonly categoriaId = signal<string | null>(null);
  readonly participantes = signal<Participante[]>([]);
  // Lo que dibuja la rueda: se actualiza explícitamente (nunca en mitad de un giro).
  readonly segmentos = signal<SegmentoRuleta[]>([]);
  readonly ocupado = signal(false);
  readonly errorGiro = signal('');
  readonly ganadorRevelado = signal<GanadorGiro | null>(null);

  private readonly ganadoresServidor = signal<ResultadoPublico[]>([]);
  private readonly ganadoresLocales = signal<ResultadoPublico[]>([]);

  readonly categoria = computed(() => this.categorias().find((c) => c.id === this.categoriaId()) ?? null);
  readonly colores = computed(() => coloresSegmentos(this.categoria()?.color ?? '#F57C00', this.segmentos().length));
  // Puede girar: el admin logueado, o cualquiera si el sorteo lo permite.
  readonly giroPermitido = computed(() => !!this.sorteo() && (this.auth.esAdmin() || !!this.sorteo()?.permitir_giro_publico));
  readonly elegibles = computed(() => {
    const rep = this.sorteo()?.permitir_repetidos ?? false;
    return this.participantes().filter((p) => p.activo && (rep || !p.ya_gano));
  });

  // Ganadores del evento, más reciente primero (servidor + giros locales aún sin confirmar).
  readonly ganadores = computed<ResultadoPublico[]>(() => {
    const srv = this.ganadoresServidor();
    const pendientes = this.ganadoresLocales().filter(
      (l) => !srv.some((s) => s.nombre_participante === l.nombre_participante && s.categoria_nombre === l.categoria_nombre && Math.abs(Date.parse(s.girado_en) - Date.parse(l.girado_en)) < 120_000),
    );
    return [...pendientes, ...srv];
  });

  private suscripcion?: SuscripcionGiros;
  private sondeo?: ReturnType<typeof setInterval>;
  private iniciada = false;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.suscripcion?.cerrar();
      clearInterval(this.sondeo);
    });
  }

  async iniciar(): Promise<void> {
    if (this.iniciada) return;
    this.iniciada = true;
    await this.auth.inicializar();
    await this.cargarTodo();
    this.sondeo = setInterval(() => {
      if (!document.hidden && !this.ocupado()) void this.refrescarGanadores();
    }, 10_000);
  }

  private async cargarTodo(): Promise<void> {
    this.cargando.set(true);
    this.errorCarga.set('');
    try {
      const sorteo = await this.sorteosSvc.obtenerActivo();
      this.sorteo.set(sorteo);
      if (!sorteo) {
        this.categorias.set([]);
        return;
      }
      const cats = (await this.categoriasSvc.listar(sorteo.id)).filter((c) => c.activa);
      this.categorias.set(cats);
      this.categoriaId.set(cats[0]?.id ?? null);
      await Promise.all([this.cargarParticipantes(), this.refrescarGanadores()]);
      this.sincronizarRueda();
      this.suscripcion?.cerrar();
      this.suscripcion = this.realtime.suscribirGiros(sorteo.id, () => {
        // el aviso llega al terminar el giro en otra pantalla; el servidor oculta giros de <8 s
        setTimeout(() => void this.recargarTrasGiroAjeno(), 3000);
      });
    } catch (e) {
      this.errorCarga.set(this.sb.mensajeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  private async recargarTrasGiroAjeno(): Promise<void> {
    if (this.ocupado() || this.ganadorRevelado()) return;
    await Promise.all([this.refrescarGanadores(), this.cargarParticipantes()]);
    this.sincronizarRueda();
  }

  async cargarParticipantes(): Promise<void> {
    const cid = this.categoriaId();
    if (!cid) {
      this.participantes.set([]);
      return;
    }
    this.participantes.set(await this.participantesSvc.listar(cid));
  }

  async refrescarGanadores(): Promise<void> {
    const s = this.sorteo();
    if (!s) return;
    try {
      this.ganadoresServidor.set(await this.resultadosSvc.resultadosPublicos(s.id));
      // los locales ya confirmados por el servidor se descartan solos en `ganadores`
    } catch {
      // silencioso: se reintenta en el siguiente sondeo
    }
  }

  // Copia los participantes elegibles a la rueda (solo fuera de un giro).
  sincronizarRueda(): void {
    if (this.ocupado()) return;
    this.segmentos.set(this.elegibles().map((p) => ({ id: p.id, nombre: p.nombre })));
  }

  async elegirCategoria(id: string): Promise<void> {
    if (this.ocupado() || id === this.categoriaId()) return;
    this.categoriaId.set(id);
    this.errorGiro.set('');
    try {
      await this.cargarParticipantes();
    } catch (e) {
      this.errorGiro.set(this.sb.mensajeError(e));
    }
    this.sincronizarRueda();
  }

  // Categoría anterior / siguiente (flechas del teclado en presentación).
  async moverCategoria(delta: 1 | -1): Promise<void> {
    const cats = this.categorias();
    if (cats.length < 2) return;
    const i = cats.findIndex((c) => c.id === this.categoriaId());
    await this.elegirCategoria(cats[(i + delta + cats.length) % cats.length].id);
  }

  // Pide el ganador a PostgreSQL y anima la rueda hasta él. El resultado se publica
  // (signal `ganadorRevelado`) solo cuando la animación ha terminado.
  async girar(rueda: RuletaWheel): Promise<void> {
    const cid = this.categoriaId();
    if (this.ocupado() || !cid || !this.giroPermitido()) return;
    this.ocupado.set(true);
    this.errorGiro.set('');
    this.ganadorRevelado.set(null);
    try {
      const ganador = await this.giroSvc.girar(cid); // variable local: no se expone aún
      const animado = await rueda.girarHasta(ganador.participante_id);
      if (!animado) {
        // lista de la rueda desactualizada: sin animación no hay forma honesta de mostrarlo
        // en el segmento correcto; se anuncia el resultado igualmente.
        await new Promise((r) => setTimeout(r, 400));
      }
      this.ganadoresLocales.update((l) => [
        { nombre_participante: ganador.nombre, categoria_nombre: ganador.categoria_nombre, premio_descripcion: ganador.premio_descripcion, premio_valor: ganador.premio_valor, girado_en: new Date().toISOString() },
        ...l,
      ]);
      this.ganadorRevelado.set(ganador);
      this.suscripcion?.notificar();
    } catch (e) {
      this.errorGiro.set(e instanceof GiroError ? e.message : 'No se pudo girar la ruleta. Intenta de nuevo.');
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
    } catch {
      // se mantiene la lista anterior
    }
    this.sincronizarRueda();
    void this.refrescarGanadores();
  }

  // Tras iniciar sesión en contexto (modal): recarga lo que depende de ser admin.
  async alIniciarSesion(): Promise<void> {
    await this.auth.inicializar();
  }
}
