// Reconstruye líneas de texto a partir de los fragmentos que devuelve pdf.js (getTextContent).
export interface ItemTexto {
  str: string;
  transform: number[]; // [a, b, c, d, x, y]
}

// Agrupa por coordenada Y (con tolerancia) de arriba abajo, y dentro de cada línea por X.
export function lineasDeItems(items: readonly ItemTexto[], tolerancia = 3): string[] {
  const utiles = items.filter((i) => i.str.trim() !== '');
  const ordenados = [...utiles].sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  const lineas: { y: number; items: ItemTexto[] }[] = [];
  for (const it of ordenados) {
    const y = it.transform[5];
    const linea = lineas.find((l) => Math.abs(l.y - y) <= tolerancia);
    if (linea) linea.items.push(it);
    else lineas.push({ y, items: [it] });
  }
  return lineas
    .sort((a, b) => b.y - a.y)
    .map((l) =>
      l.items
        .sort((a, b) => a.transform[4] - b.transform[4])
        .map((i) => i.str.trim())
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
}
