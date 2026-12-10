import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SegmentoNumero } from '../../../core/models/participante.model';
import {
  COLA_MIN,
  DESFASE_FICHA_MAX,
  INDICE_GANADOR,
  anchoFicha,
  centrarX,
  construirCarrete,
  construirReposo,
  desfaseFinal,
  distanciaAlCentro,
  indiceBajoMarcador,
} from '../../utils/tira-math';
import { TiraNumeros } from './tira-numeros';

const pozo = (n: number): SegmentoNumero[] => Array.from({ length: n }, (_, i) => ({ id: `id-${i + 1}`, etiqueta: i === 0 ? "EMMANUEL ENRIQUE PERALTA SANABRIA" : `PERSONA ${i + 1}` }));
// generador pseudo-aleatorio determinista (mulberry32)
const semilla = (s: number) => () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('construirCarrete', () => {
  it('contiene al ganador EXACTAMENTE una vez, en el índice esperado, para cualquier pozo y semilla', () => {
    for (const n of [2, 3, 10, 104]) {
      for (let s = 1; s <= 40; s++) {
        const p = pozo(n);
        const ganador = p[s % n];
        const carrete = construirCarrete(p, ganador.id, { rnd: semilla(s * 7 + n) })!;
        expect(carrete[INDICE_GANADOR].id).toBe(ganador.id);
        expect(carrete.filter((f) => f.id === ganador.id)).toHaveLength(1);
        expect(carrete.length).toBe(INDICE_GANADOR + 1 + COLA_MIN);
        // todo sale del pozo (solo números: el carrete no sabe de nombres)
        expect(carrete.every((f) => p.some((x) => x.id === f.id && x.etiqueta === f.etiqueta))).toBe(true);
      }
    }
  });

  it('un prefijo que ya traía al ganador lo pierde: sigue apareciendo una sola vez', () => {
    const p = pozo(6);
    const prefijo = construirReposo(p, semilla(3));
    const ganador = prefijo[4]; // el ganador está visible en reposo
    const carrete = construirCarrete(p, ganador.id, { prefijo, rnd: semilla(9) })!;
    expect(carrete.filter((f) => f.id === ganador.id)).toHaveLength(1);
    expect(carrete[INDICE_GANADOR].id).toBe(ganador.id);
    // el resto del prefijo se conserva tal cual (sin saltos visibles)
    prefijo.forEach((f, i) => {
      if (f.id !== ganador.id) expect(carrete[i]).toEqual(f);
    });
  });

  it('la cola crece con la ventana pero nunca baja del mínimo', () => {
    const p = pozo(8);
    expect(construirCarrete(p, 'id-3', { cola: 2 })!.length).toBe(INDICE_GANADOR + 1 + COLA_MIN);
    expect(construirCarrete(p, 'id-3', { cola: 11 })!.length).toBe(INDICE_GANADOR + 1 + 11);
  });

  it('devuelve null si el ganador no está en el pozo y una sola ficha si el pozo es de uno', () => {
    expect(construirCarrete(pozo(5), 'otro')).toBeNull();
    expect(construirCarrete(pozo(1), 'id-1')).toEqual([{ id: 'id-1', etiqueta: 'EMMANUEL ENRIQUE PERALTA SANABRIA' }]);
  });
});

describe('anchoFicha', () => {
  it('RE-08: nunca devuelve menos de 160 px', () => {
    for (const w of [0, 100, 320, 600, 1000, 1119]) expect(anchoFicha(w)).toBeGreaterThanOrEqual(160);
  });

  it('escala con la pantalla (≈1/7 de la ventana) entre 84 y 440 px', () => {
    expect(anchoFicha(300)).toBe(160); // móvil: mínimo para un nombre (RE-08: antes 84)
    expect(anchoFicha(1500)).toBe(214);
    expect(anchoFicha(3240)).toBe(440); // 4K: máximo
    expect(anchoFicha(10_000)).toBe(440);
  });
});

describe('desplazamiento final', () => {
  it('deja al ganador centrado dentro de su ficha (±35 % del ancho) para cualquier tamaño y semilla', () => {
    for (const [ventana, ancho, gap] of [
      [900, 128, 13],
      [1920, 168, 17],
      [360, 84, 8],
    ]) {
      const total = INDICE_GANADOR + 1 + COLA_MIN;
      for (let s = 1; s <= 200; s++) {
        const x = centrarX(INDICE_GANADOR, ventana, ancho, gap) + desfaseFinal(ancho, semilla(s));
        expect(indiceBajoMarcador(x, ventana, ancho, gap, total)).toBe(INDICE_GANADOR);
        expect(Math.abs(distanciaAlCentro(x, INDICE_GANADOR, ventana, ancho, gap))).toBeLessThanOrEqual(DESFASE_FICHA_MAX * ancho + 1e-9);
      }
    }
  });

  it('sin desfase cae justo en el centro; nunca dos veces seguidas el mismo punto', () => {
    expect(distanciaAlCentro(centrarX(5, 900, 128, 13), 5, 900, 128, 13)).toBeCloseTo(0);
    const a = desfaseFinal(128, semilla(1));
    const b = desfaseFinal(128, semilla(2));
    expect(a).not.toBe(b);
  });
});

describe('TiraNumeros: nombres', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('RE-08: pinta el nombre tal como está guardado (sin number ni mayúsculas forzadas) y el largo lleva recorte CSS, no JS', async () => {
    const fixture = TestBed.createComponent(TiraNumeros);
    fixture.componentRef.setInput('numeros', [{ id: 'a', etiqueta: 'EMMANUEL ENRIQUE PERALTA SANABRIA' }, { id: 'b', etiqueta: 'EL FLACO' }]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const textos = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.tira__nombre')).map((e) => e.textContent?.trim());
    expect(textos).toContain('EMMANUEL ENRIQUE PERALTA SANABRIA');
    expect(textos).toContain('EL FLACO');
    expect(textos.every((t) => t === t?.toUpperCase())).toBe(true);
    expect((fixture.nativeElement as HTMLElement).querySelector('.tira__num')).toBeNull();
  });
});

describe('TiraNumeros: incógnita (presentación)', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('con `ocultar` las fichas muestran «?» y no el nombre; al girar aparecen los nombres', async () => {
    const fixture = TestBed.createComponent(TiraNumeros);
    fixture.componentRef.setInput('numeros', [{ id: 'a', etiqueta: 'ANA PEREZ' }, { id: 'b', etiqueta: 'EL FLACO' }]);
    fixture.componentRef.setInput('ocultar', true);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const textos = () => Array.from(el.querySelectorAll('.tira__nombre')).map((e) => e.textContent?.trim());
    expect(textos().every((t) => t === '?')).toBe(true);
    expect(el.textContent).not.toContain('ANA PEREZ');
    fixture.componentInstance.girando.set(true); // empieza el giro: los nombres se ven
    fixture.detectChanges();
    expect(textos().some((t) => t === 'ANA PEREZ' || t === 'EL FLACO')).toBe(true);
    fixture.componentInstance.girando.set(false);
    fixture.detectChanges();
    expect(textos().every((t) => t === '?')).toBe(true);
  });
});

describe('TiraNumeros', () => {
  afterEach(() => vi.unstubAllGlobals());

  function montar(numeros: SegmentoNumero[]) {
    const fixture = TestBed.createComponent(TiraNumeros);
    fixture.componentRef.setInput('numeros', numeros);
    fixture.detectChanges();
    return fixture;
  }

  it('girarHasta devuelve false para un id fuera del pozo y no anima nada', async () => {
    const fixture = montar(pozo(5));
    await fixture.whenStable();
    const cruces = vi.fn();
    const terminado = vi.fn();
    fixture.componentInstance.segmentoCruzado.subscribe(cruces);
    fixture.componentInstance.giroTerminado.subscribe(terminado);
    expect(await fixture.componentInstance.girarHasta('no-existe')).toBe(false);
    expect(fixture.componentInstance.girando()).toBe(false);
    expect(terminado).not.toHaveBeenCalled();
  });

  it('con el pozo vacío muestra "no queda nadie" y girarHasta devuelve false', async () => {
    const fixture = montar([]);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No queda nadie en juego');
    expect(await fixture.componentInstance.girarHasta('id-1')).toBe(false);
  });

  it('pozo de uno: renderiza la única ficha y girarHasta resuelve con ella', async () => {
    const fixture = montar(pozo(1));
    await fixture.whenStable();
    const fichas = (fixture.nativeElement as HTMLElement).querySelectorAll('.tira__ficha');
    expect(fichas).toHaveLength(1);
    expect(fichas[0].textContent?.trim()).toBe('EMMANUEL ENRIQUE PERALTA SANABRIA');
    const terminado = vi.fn();
    fixture.componentInstance.giroTerminado.subscribe(terminado);
    expect(await fixture.componentInstance.girarHasta('id-1')).toBe(true);
    expect(terminado).toHaveBeenCalledWith({ id: 'id-1', etiqueta: 'EMMANUEL ENRIQUE PERALTA SANABRIA' });
  }, 5000);

  it('prefers-reduced-motion: sin deslizamiento, resuelve tras el fundido y el ganador queda bajo el marcador', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }));
    const fixture = montar(pozo(30));
    await fixture.whenStable();
    const terminado = vi.fn();
    const cruces = vi.fn();
    fixture.componentInstance.giroTerminado.subscribe(terminado);
    fixture.componentInstance.segmentoCruzado.subscribe(cruces);
    expect(await fixture.componentInstance.girarHasta('id-17')).toBe(true);
    expect(terminado).toHaveBeenCalledWith({ id: 'id-17', etiqueta: 'PERSONA 17' });
    expect(cruces).not.toHaveBeenCalled(); // sin deslizamiento no hay tics
    expect(fixture.componentInstance.girando()).toBe(false);
    // el número ganador está en la ficha del índice esperado
    const fichas = (fixture.nativeElement as HTMLElement).querySelectorAll('.tira__ficha');
    expect(fichas[INDICE_GANADOR].textContent?.trim()).toBe('PERSONA 17');
  }, 8000);

  it('el DOM solo contiene números: ningún id ni nombre de participante', async () => {
    const fixture = montar(pozo(12));
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).innerHTML).not.toContain('id-');
  });
});
