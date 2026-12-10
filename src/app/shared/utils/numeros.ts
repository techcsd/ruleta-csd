import { Participante } from '../../core/models/participante.model';

// Lógica pura de la pantalla Números (hoja de asignación): estado de cada número, contadores,
// búsqueda y siguiente número libre. Refleja las reglas del pozo de ruleta.numeros_en_juego().

// Ronda 5: el número ya no cuenta para nada (no hay estado «sin número»); `numero` queda en la base, deprecado.
export type EstadoNumero = 'en-juego' | 'ya-gano' | 'ausente' | 'sin-premios' | 'prueba';

export const ETIQUETA_ESTADO: Record<EstadoNumero, string> = {
  'en-juego': 'En juego',
  'ya-gano': 'Ya ganó',
  ausente: 'Ausente',
  'sin-premios': 'Categoría sin premios',
  prueba: 'De prueba',
};

type Base = Pick<Participante, 'activo' | 'ya_gano' | 'categoria_id'> & { es_prueba?: boolean };

// Precedencia: de prueba → ausente → ya ganó → categoría sin premios → en juego.
// "Categoría sin premios" es la exclusión silenciosa (RC13): hay que verla ANTES del evento.
export function estadoNumero(p: Base, permitirRepetidos: boolean, categoriasConPremios: ReadonlySet<string>): EstadoNumero {
  if (p.es_prueba) return 'prueba'; // antes que cualquier otro estado: no entra al sorteo pase lo que pase
  if (!p.activo) return 'ausente';
  if (p.ya_gano && !permitirRepetidos) return 'ya-gano';
  if (!categoriasConPremios.has(p.categoria_id)) return 'sin-premios';
  return 'en-juego';
}

export interface ContadoresNumeros {
  // participantes del sorteo (antes «números»)
  numeros: number;
  presentes: number;
  enJuego: number;
  yaGanaron: number;
  // números marcados como de prueba (cuentan en `numeros`, pero no en presentes / en juego / ya ganaron)
  pruebas: number;
}

export function contarNumeros(lista: readonly Base[], permitirRepetidos: boolean, categoriasConPremios: ReadonlySet<string>): ContadoresNumeros {
  const c: ContadoresNumeros = { numeros: 0, presentes: 0, enJuego: 0, yaGanaron: 0, pruebas: 0 };
  for (const p of lista) {
    c.numeros++;
    if (p.es_prueba) {
      c.pruebas++;
      continue;
    }
    if (p.activo) c.presentes++;
    if (p.ya_gano) c.yaGanaron++;
    if (estadoNumero(p, permitirRepetidos, categoriasConPremios) === 'en-juego') c.enJuego++;
  }
  return c;
}

// Siguiente número libre: continúa desde el mayor que ya existe en el sorteo.
export const siguienteNumero = (lista: readonly Pick<Participante, 'numero'>[]): number =>
  lista.reduce((mx, p) => Math.max(mx, p.numero ?? 0), 0) + 1;

const sinAcentos = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Búsqueda por nombre (sin acentos ni mayúsculas). Ronda 5: ya no se busca por número.
export function coincideBusqueda(p: Pick<Participante, 'nombre'>, consulta: string): boolean {
  const q = sinAcentos(consulta.trim());
  return !q || sinAcentos(p.nombre).includes(q);
}

// Rango de números que recibirían N nombres nuevos: "71 a 104".
export function rangoNuevo(desde: number, cantidad: number): { desde: number; hasta: number } | null {
  return cantidad > 0 ? { desde, hasta: desde + cantidad - 1 } : null;
}

// "4, 5, 9, 12" con tope: pasados `max` números se lista el principio y se añade "…y N más".
export function listaDeNumeros(numeros: readonly number[], max = 15): string {
  const orden = [...numeros].sort((a, b) => a - b);
  const lista = orden.slice(0, max).join(', ');
  return orden.length > max ? `${lista} …y ${orden.length - max} más` : lista;
}

// Mensaje de la confirmación del borrado masivo (ronda 5: nombra a las personas, no a los números).
export function mensajeEliminar(nombres: readonly string[], max = 8): string {
  const n = nombres.length;
  const lista = nombres.slice(0, max).join(', ') + (n > max ? ` …y ${n - max} más` : '');
  return `Se ${n === 1 ? 'eliminará 1 participante' : `eliminarán ${n} participantes`}: ${lista}. Esta acción no se puede deshacer.`;
}

// Confirmación de «Mover a categoría»: cuántos se mueven y a dónde; avisa de los que ya ganaron (su resultado no cambia).
export function mensajeMover(cuantos: number, destino: string, yaGanaron: number): string {
  const base = `Se ${cuantos === 1 ? 'moverá 1 participante' : `moverán ${cuantos} participantes`} a la categoría «${destino}».`;
  const aviso = yaGanaron > 0 ? ` ${yaGanaron} ${yaGanaron === 1 ? 'ya ganó' : 'ya ganaron'} un premio: su resultado no cambia, pero a partir de ahora solo podrán ganar los premios de la nueva categoría.` : '';
  return base + aviso;
}
