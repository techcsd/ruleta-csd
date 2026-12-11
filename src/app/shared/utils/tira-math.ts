// Matemática pura de la tira de números (sin DOM), para poder probarla.
//
// El carril es una fila de fichas de ancho `ancho` separadas por `gap`; paso = ancho + gap.
// El marcador está fijo en el centro de la ventana. Con el carril desplazado `x` px (translateX),
// bajo el marcador queda el punto del carril situado en `anchoVentana / 2 - x`.
import { SegmentoNumero } from '../../core/models/participante.model';

export const LARGO_CARRETE = 45; // fichas del carrete de un giro (~45)
export const INDICE_GANADOR = 38; // la ficha ganadora va cerca del final
export const COLA_MIN = 6; // fichas tras la ganadora: el carril nunca muestra vacío detrás del marcador
export const PREFIJO_MITAD = 10; // fichas a cada lado de la central en reposo
export const FICHAS_REPOSO = PREFIJO_MITAD * 2 + 1; // 21
export const DESFASE_FICHA_MAX = 0.35; // ±35 % del ancho de la ficha
export const CONTRA_PX = 20; // preparación: el carril se escapa ~20 px a la derecha antes de lanzarse
export const CONTRA_MS = 320;

export type Aleatorio = () => number;

export interface Ficha {
  clave: string;
  id: string;
  etiqueta: string;
}

export const aFichas = (lista: SegmentoNumero[]): Ficha[] => lista.map((s, i) => ({ clave: String(i), id: s.id, etiqueta: s.etiqueta }));

export const mismoPozo = (a: SegmentoNumero[], b: SegmentoNumero[]): boolean =>
  a.length === b.length && a.every((s, i) => s.id === b[i].id && s.etiqueta === b[i].etiqueta);

// Elige al azar un elemento del pozo, sin repetir `excluirId` ni el anterior cuando hay alternativas.
function elegir(pozo: SegmentoNumero[], rnd: Aleatorio, excluirId?: string, anteriorId?: string): SegmentoNumero {
  let candidatos = pozo.filter((s) => s.id !== excluirId);
  if (candidatos.length === 0) return pozo[0];
  const sinRepetir = candidatos.filter((s) => s.id !== anteriorId);
  if (sinRepetir.length) candidatos = sinRepetir;
  return candidatos[Math.min(candidatos.length - 1, Math.floor(rnd() * candidatos.length))];
}

// Tira en reposo: números del pozo al azar (se admiten repeticiones, no consecutivas).
export function construirReposo(pozo: SegmentoNumero[], rnd: Aleatorio = Math.random, n = FICHAS_REPOSO): SegmentoNumero[] {
  if (!pozo.length) return [];
  if (pozo.length === 1) return [pozo[0]];
  const salida: SegmentoNumero[] = [];
  for (let i = 0; i < n; i++) salida.push(elegir(pozo, rnd, undefined, salida[i - 1]?.id));
  return salida;
}

export interface OpcionesCarrete {
  // fichas ya visibles en reposo (se conservan para que no haya salto al lanzar)
  prefijo?: SegmentoNumero[];
  cola?: number;
  indiceGanador?: number;
  rnd?: Aleatorio;
}

// Carrete de un giro: el ganador aparece EXACTAMENTE UNA VEZ, en `indiceGanador`; el resto son números
// del pozo al azar (repeticiones esperables: debe parecer una lluvia de números). Devuelve null si el
// ganador no está en el pozo. El ganador llega por su id; su nombre solo se muestra al terminar la animación.
export function construirCarrete(pozo: SegmentoNumero[], ganadorId: string, op: OpcionesCarrete = {}): SegmentoNumero[] | null {
  const ganador = pozo.find((s) => s.id === ganadorId);
  if (!ganador) return null;
  if (pozo.length < 2) return [ganador];
  const rnd = op.rnd ?? Math.random;
  const indiceGanador = op.indiceGanador ?? INDICE_GANADOR;
  const cola = Math.max(COLA_MIN, op.cola ?? COLA_MIN);
  const carrete: SegmentoNumero[] = [];
  for (let i = 0; i < indiceGanador; i++) {
    const previo = op.prefijo?.[i];
    // una ficha del prefijo que ya fuera el ganador se cambia: el ganador solo debe estar en su sitio
    carrete.push(previo && previo.id !== ganadorId ? previo : elegir(pozo, rnd, ganadorId, carrete[i - 1]?.id));
  }
  carrete.push(ganador);
  for (let i = 0; i < cola; i++) carrete.push(elegir(pozo, rnd, ganadorId, carrete[carrete.length - 1].id));
  return carrete;
}

export const paso = (ancho: number, gap: number): number => ancho + gap;

// translateX que deja la ficha `indice` centrada bajo el marcador.
export const centrarX = (indice: number, anchoVentana: number, ancho: number, gap: number): number =>
  anchoVentana / 2 - (indice * paso(ancho, gap) + ancho / 2);

// Desfase final aleatorio dentro de la ficha (±35 % de su ancho): nunca cae dos veces en el centro exacto.
export const desfaseFinal = (ancho: number, rnd: Aleatorio = Math.random): number => (rnd() * 2 - 1) * DESFASE_FICHA_MAX * ancho;

// Punto del carril bajo el marcador.
export const posicionBajoMarcador = (x: number, anchoVentana: number): number => anchoVentana / 2 - x;

// Ficha que está bajo el marcador (la separación cuenta como la ficha de su izquierda).
export function indiceBajoMarcador(x: number, anchoVentana: number, ancho: number, gap: number, total: number): number {
  const i = Math.floor(posicionBajoMarcador(x, anchoVentana) / paso(ancho, gap));
  return Math.max(0, Math.min(total - 1, i));
}

// Distancia (px) del marcador al centro de la ficha `indice` para un desplazamiento `x`.
export const distanciaAlCentro = (x: number, indice: number, anchoVentana: number, ancho: number, gap: number): number =>
  posicionBajoMarcador(x, anchoVentana) - (indice * paso(ancho, gap) + ancho / 2);

// Tamaño de ficha según el ancho de la ventana (≈ 7 fichas visibles). Ronda 5: con NOMBRES el mínimo sube de 84 a 160 px
// (84 px no sirve para un nombre); en una ventana estrecha caben menos fichas, no más apretadas.
export const ANCHO_FICHA_MIN = 160;
export const anchoFicha = (anchoVentana: number): number => Math.max(ANCHO_FICHA_MIN, Math.min(440, Math.round(anchoVentana / 7)));
export const separacion = (ancho: number): number => Math.round(ancho * 0.1);

// Fichas mínimas que debe tener la tira para que no parezca vacía ni «amañada» ante el público (una sola carta, dos...).
export const FICHAS_MINIMAS = 8;

// Si quedan pocos elegibles se completa la tira con nombres de relleno (gente que ya no puede ganar este premio).
// Los de relleno nunca coinciden con un elegible ni se repiten; el ganador sigue saliendo SOLO del pozo real.
export function completarPozo(real: SegmentoNumero[], relleno: SegmentoNumero[], minimo = FICHAS_MINIMAS): SegmentoNumero[] {
  if (!real.length || real.length >= minimo || !relleno.length) return real;
  const vistos = new Set(real.map((s) => s.id));
  const extra: SegmentoNumero[] = [];
  for (const r of relleno) {
    if (real.length + extra.length >= minimo) break;
    if (!vistos.has(r.id)) {
      vistos.add(r.id);
      extra.push(r);
    }
  }
  return [...real, ...extra];
}
