import { describe, expect, it } from 'vitest';
import { OPCIONES_IMPRESION_INICIALES, paginarNumeros } from './imprimir-numeros';

// 24 participantes con categoría: la salida no puede mencionarla en ningún sitio
const gente = Array.from({ length: 24 }, (_, i) => ({
  numero: i + 1,
  nombre: `Persona ${i + 1}`,
  activo: true,
  es_prueba: false,
  categoria_id: 'cat-secreta-oro-123',
  categoria_nombre: 'Gerencia VIP',
}));

describe('RD-20: paginarNumeros', () => {
  it('24 participantes → 3 hojas de 10, 10 y 4', () => {
    expect(paginarNumeros(gente).map((h) => h.length)).toEqual([10, 10, 4]);
  });

  it('sin ausentes se recalcula la paginación', () => {
    const lista = gente.map((p) => (p.numero % 2 === 0 ? { ...p, activo: false } : p)); // 12 presentes
    expect(paginarNumeros(lista, { incluirAusentes: false, incluirPrueba: false }).map((h) => h.length)).toEqual([10, 2]);
    expect(paginarNumeros(lista, { incluirAusentes: true, incluirPrueba: false }).map((h) => h.length)).toEqual([10, 10, 4]);
  });

  it('por defecto: ausentes sí, de prueba no; con la casilla entran', () => {
    const lista = [...gente.slice(0, 8), { ...gente[8], es_prueba: true }, { ...gente[9], es_prueba: true }];
    expect(OPCIONES_IMPRESION_INICIALES).toEqual({ incluirAusentes: true, incluirPrueba: false });
    expect(paginarNumeros(lista).flat()).toHaveLength(8);
    expect(paginarNumeros(lista, { incluirAusentes: true, incluirPrueba: true }).flat()).toHaveLength(10);
  });

  it('ordena por número y descarta los que no tienen', () => {
    const r = paginarNumeros([{ ...gente[2] }, { ...gente[0], numero: null }, { ...gente[1] }]).flat();
    expect(r.map((t) => t.numero)).toEqual([2, 3]);
  });

  it('sin participantes no hay hojas', () => {
    expect(paginarNumeros([])).toEqual([]);
  });

  it('OBLIGATORIA: la salida no contiene la categoría (ni id, ni nombre) en ningún sitio', () => {
    const texto = JSON.stringify(paginarNumeros(gente));
    expect(texto).not.toContain('categoria');
    expect(texto).not.toContain('cat-secreta-oro-123');
    expect(texto).not.toContain('Gerencia VIP');
    for (const t of paginarNumeros(gente).flat()) expect(Object.keys(t).sort()).toEqual(['nombre', 'numero']);
  });
});
