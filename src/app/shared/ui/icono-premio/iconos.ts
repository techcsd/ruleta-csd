// Set propio de íconos de premio: solo el CONTENIDO interno del <svg viewBox="0 0 24 24"> (trazo, currentColor).
// Copiados de la maqueta aprobada (RD-13). Para añadir uno: nueva entrada aquí + palabras en shared/utils/iconos.ts.
// La clave guardada en la base (articulos.icono / premios.icono) es el nombre de la entrada; una clave que no exista cae al adivinador.
export const ICONOS_PREMIO: Readonly<Record<string, string>> = {
  // Airfryer
  airfryer: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><rect x="7" y="7" width="10" height="7" rx="1.5"/><circle cx="17.2" cy="17.5" r="1.4"/><path d="M7 17.5h6"/>',
  // Microondas
  microondas: '<rect x="2" y="5" width="20" height="14" rx="2"/><rect x="5" y="8" width="10" height="8" rx="1"/><path d="M18.5 8.5v0M18.5 12v0M18.5 15.5v0"/>',
  // Tostadora
  tostadora: '<rect x="3" y="9" width="18" height="10" rx="2.5"/><path d="M7 9V6.5M12 9V6.5M17 9V6.5" opacity="0"/><path d="M7 12.5h7M17.5 12.5h.01M6 19v1.5M18 19v1.5"/><path d="M6.5 9c0-1.5 1-2.5 2.5-2.5h0M12.5 9c0-1.5 1-2.5 2.5-2.5h0"/>',
  // Televisor
  tv: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  // Abanico
  abanico: '<circle cx="12" cy="11" r="2"/><path d="M12 9c0-3 1-6 3.5-6S18 7 14 10M14 11c3 0 6 1 6 3.5S16 17 13 13M12 13c0 3-1 6-3.5 6S6 15 10 12M10 11c-3 0-6-1-6-3.5S8 5 11 9"/><path d="M9 21h6"/>',
  // Nevera
  nevera: '<rect x="5" y="2" width="14" height="20" rx="2.5"/><path d="M5 9h14"/><path d="M8 5.5v2M8 12v2.5"/>',
  // Estufa
  estufa: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M3 12h18"/><circle cx="7.5" cy="9.6" r=".9"/><circle cx="11" cy="9.6" r=".9"/><path d="M6 3.5v2.5M18 3.5v2.5"/>',
  // Licuadora
  licuadora: '<path d="M7 7h10l-1.3 9.4a2 2 0 0 1-2 1.6h-3.4a2 2 0 0 1-2-1.6Z"/><path d="M7 7 8.5 3h7L17 7"/><path d="M9.5 21h5"/>',
  // Cafetera
  cafetera: '<path d="M4 4h12v6a6 6 0 0 1-12 0Z"/><path d="M16 5.5h2.5a2.5 2.5 0 0 1 0 5H16"/><path d="M3 20h14"/>',
  // Plancha
  plancha: '<path d="M3 17h15a3 3 0 0 0 3-3v-1H8a5 5 0 0 0-5 4Z"/><path d="M11 13V9a2 2 0 0 1 2-2h5"/><path d="M4 20h13"/>',
  // Bono / efectivo
  bono: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M2 10h20"/><circle cx="17" cy="14.5" r="1.3"/><path d="M6 14.5h5"/>',
  // Tarjeta regalo
  'regalo-tarjeta': '<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M3 13h18M12 9v12"/><path d="M12 9S9.5 4.5 7.5 5.4 8.3 9 12 9s4.5-4.5 4.5-3.6S15.7 9 12 9Z"/>',
  // Celular
  celular: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M10.5 18.5h3"/>',
  // Audífonos
  audifonos: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="13.5" width="4" height="6.5" rx="1.8"/><rect x="17.5" y="13.5" width="4" height="6.5" rx="1.8"/>',
  // Bocina
  bocina: '<rect x="5" y="2" width="14" height="20" rx="2.5"/><circle cx="12" cy="15" r="3.3"/><circle cx="12" cy="6.5" r="1.3"/>',
  // Laptop
  laptop: '<rect x="3" y="5" width="18" height="11" rx="2"/><path d="M1.5 19.5h21"/>',
  // Reloj
  reloj: '<circle cx="12" cy="12" r="7.5"/><path d="M12 8.5V12l2.4 1.6"/>',
  // Olla / caldero
  olla: '<path d="M4 10h14v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Z"/><path d="M18 11.5h1.8a2 2 0 0 1 0 4H18"/><path d="M7.5 7V5M11 7V4.5M14.5 7V5"/>',
  // Cubiertos / hogar
  hogar: '<path d="M4 21V3M4 10c2.5 0 2.5-7 0-7"/><path d="M11 21v-7a3 3 0 0 0-3-3"/><path d="M11 21V3"/><path d="M17.5 21v-6c2 0 2.5-1 2.5-3V3"/><path d="M17.5 3v6"/>',
  // Bicicleta
  bicicleta: '<circle cx="5.5" cy="17" r="3.5"/><circle cx="18.5" cy="17" r="3.5"/><path d="M5.5 17 9 8h5l3 9M9 8h7"/>',
  // Genérico (regalo)
  regalo: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12.5h18M12 8v13"/><path d="M12 8S9 2.8 7 4s1 4 5 4 2.8-6.8 5-4-3 4-5 4Z"/>',
};

// Orden y rótulos para el selector de ícono del panel.
export const ICONOS_PREMIO_LISTA: readonly { clave: string; nombre: string }[] = [
  { clave: 'airfryer', nombre: 'Airfryer' },
  { clave: 'microondas', nombre: 'Microondas' },
  { clave: 'tostadora', nombre: 'Tostadora' },
  { clave: 'tv', nombre: 'Televisor' },
  { clave: 'abanico', nombre: 'Abanico' },
  { clave: 'nevera', nombre: 'Nevera' },
  { clave: 'estufa', nombre: 'Estufa' },
  { clave: 'licuadora', nombre: 'Licuadora' },
  { clave: 'cafetera', nombre: 'Cafetera' },
  { clave: 'plancha', nombre: 'Plancha' },
  { clave: 'bono', nombre: 'Bono / efectivo' },
  { clave: 'regalo-tarjeta', nombre: 'Tarjeta regalo' },
  { clave: 'celular', nombre: 'Celular' },
  { clave: 'audifonos', nombre: 'Audífonos' },
  { clave: 'bocina', nombre: 'Bocina' },
  { clave: 'laptop', nombre: 'Laptop' },
  { clave: 'reloj', nombre: 'Reloj' },
  { clave: 'olla', nombre: 'Olla / caldero' },
  { clave: 'hogar', nombre: 'Cubiertos / hogar' },
  { clave: 'bicicleta', nombre: 'Bicicleta' },
  { clave: 'regalo', nombre: 'Genérico (regalo)' },
];

export const ICONO_GENERICO = 'regalo';
