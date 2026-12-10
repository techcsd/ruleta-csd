import { describe, expect, it } from 'vitest';
import { avisoFaltan, coberturaPorCategoria } from './cobertura';

const cats = [{ id: 'a', nombre: 'Categoria A' }, { id: 'b', nombre: 'Categoria B' }];

describe('cobertura por categoría', () => {
  it('11 participantes y 10 premios: falta 1', () => {
    const personas = Array.from({ length: 11 }, () => ({ categoria_id: 'a' }));
    const premios = [{ categoria_id: 'a', cantidad: 4, activo: true }, { categoria_id: 'a', cantidad: 6, activo: true }];
    const [a, b] = coberturaPorCategoria(cats, personas, premios);
    expect(a).toMatchObject({ personas: 11, unidades: 10, faltan: 1, sobran: 0 });
    expect(b).toMatchObject({ personas: 0, unidades: 0, faltan: 0, sobran: 0 });
    expect(avisoFaltan(a)).toBe('Categoria A: 11 participantes y 10 premios — queda 1 persona sin premio posible: agrega 1 premio más.');
  });

  it('no cuenta a los de prueba ni los premios desactivados; sobran unidades si hay de más', () => {
    const personas = [{ categoria_id: 'a' }, { categoria_id: 'a', es_prueba: true }];
    const premios = [{ categoria_id: 'a', cantidad: 3, activo: true }, { categoria_id: 'a', cantidad: 9, activo: false }];
    expect(coberturaPorCategoria(cats, personas, premios)[0]).toMatchObject({ personas: 1, unidades: 3, faltan: 0, sobran: 2 });
  });

  it('el aviso pluraliza', () => {
    expect(avisoFaltan({ categoria_id: 'd', nombre: 'Categoria D', personas: 49, unidades: 10, faltan: 39, sobran: 0 })).toBe(
      'Categoria D: 49 participantes y 10 premios — quedan 39 personas sin premio posible: agrega 39 premios más.',
    );
  });
});
