import { Sorteo } from '../../core/models/sorteo.model';

// Qué hacer tras consultar el sorteo activo en el sondeo de la vista pública.
export type AccionRefresco = 'nada' | 'recarga-total' | 'actualizar';

export const INTERVALO_SONDEO_MS = 5000;

// Campos del sorteo que el público ve: si ninguno cambió no se vuelve a pintar nada.
export function sorteoCambio(a: Sorteo | null, b: Sorteo | null): boolean {
  if (!a || !b) return a !== b;
  return (
    a.id !== b.id ||
    a.estado !== b.estado ||
    a.nombre !== b.nombre ||
    a.giro_habilitado !== b.giro_habilitado ||
    a.auto_bloquear_tras_giro !== b.auto_bloquear_tras_giro ||
    (a.respaldo_premio_id ?? null) !== (b.respaldo_premio_id ?? null) ||
    a.permitir_repetidos !== b.permitir_repetidos
  );
}

// Decisión pura del sondeo (probada en refresco.spec.ts):
//  - había un error de carga: se reintenta todo;
//  - apareció, desapareció o cambió el sorteo activo: recarga completa;
//  - mismo sorteo: solo se actualizan sus datos (habilitador, categorías, premios, ganadores).
export function decidirRefresco(actual: Sorteo | null, nuevo: Sorteo | null, hayErrorDeCarga: boolean): AccionRefresco {
  if (hayErrorDeCarga) return 'recarga-total';
  if (!actual && !nuevo) return 'nada';
  if (!actual || !nuevo || actual.id !== nuevo.id) return 'recarga-total';
  return 'actualizar';
}

// Huella del listado público de ganadores: cambia al entrar uno nuevo, al anularse uno o al salir el más
// antiguo del límite (la longitud sola no lo detectaría con 100 filas).
export function firmaGanadores(lista: readonly { premio_id: string | null; premio_cantidad_indice: number | null; girado_en: string }[]): string {
  const f = lista[0];
  return `${lista.length}|${f ? `${f.premio_id}|${f.premio_cantidad_indice}|${f.girado_en}` : ''}`;
}

// ¿Mismo contenido de rueda? Evita reiniciar la rotación cuando nada cambió.
export function mismaLista(a: readonly { id: string; nombre: string }[], b: readonly { id: string; nombre: string }[]): boolean {
  return a.length === b.length && a.every((x, i) => x.id === b[i].id && x.nombre === b[i].nombre);
}
