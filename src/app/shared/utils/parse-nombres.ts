import { ResultadoParseo } from '../../core/models/participante.model';

export const normalizarNombre = (n: string): string => n.replace(/\s+/g, ' ').trim();
const clave = (n: string): string => normalizarNombre(n).toLowerCase();

// Parsea texto pegado: un nombre por línea (también acepta comas o punto y coma).
// Recorta, ignora vacíos y deduplica sin distinguir mayúsculas, tanto dentro del
// propio texto como contra los nombres que ya existen.
export function parseNombres(texto: string, existentes: readonly string[] = []): ResultadoParseo {
  const vistos = new Set(existentes.map(clave));
  const nuevos: string[] = [];
  const duplicados: string[] = [];
  for (const crudo of texto.split(/[\r\n,;]+/)) {
    const nombre = normalizarNombre(crudo);
    if (!nombre) continue;
    const k = nombre.toLowerCase();
    if (vistos.has(k)) {
      duplicados.push(nombre);
    } else {
      vistos.add(k);
      nuevos.push(nombre);
    }
  }
  return { nuevos, duplicados };
}
