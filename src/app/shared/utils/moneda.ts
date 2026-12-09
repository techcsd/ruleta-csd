const FORMATO = new Intl.NumberFormat('es-DO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// RD$ 1,234.00 · null/undefined → —
export function formatoMoneda(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `RD$ ${FORMATO.format(n)}`;
}
