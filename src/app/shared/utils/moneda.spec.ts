import { describe, expect, it } from 'vitest';
import { formatoMoneda } from './moneda';

describe('formatoMoneda', () => {
  it('usa coma de miles y punto decimal (es-DO)', () => {
    expect(formatoMoneda(1234)).toBe('RD$ 1,234.00');
    expect(formatoMoneda(1234567.5)).toBe('RD$ 1,234,567.50');
  });

  it('formatea cero y negativos', () => {
    expect(formatoMoneda(0)).toBe('RD$ 0.00');
    expect(formatoMoneda(-50)).toBe('RD$ -50.00');
  });

  it('null y undefined dan raya', () => {
    expect(formatoMoneda(null)).toBe('—');
    expect(formatoMoneda(undefined)).toBe('—');
  });
});
