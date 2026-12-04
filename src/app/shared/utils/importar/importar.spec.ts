import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { calcularEscala, imagenDemasiadoPesada } from './imagen';
import { leerDocx, leerXlsx, tipoDeArchivo } from './lectores';
import { construirRevision, limpiarPrefijo, motivoBasura, nombresAImportar, reclasificar, resumenRevision } from './revision';
import { columnaSugerida, columnasConDatos, detectarEncabezado, extraerColumna, nombreColumna, parseCsv } from './tabla';
import { lineasDeItems } from './texto-pdf';

// ---------------------------------------------------------------------------------------------
describe('Excel: elegir la columna de nombres', () => {
  async function libro(filas: (string | number)[][]): Promise<ArrayBuffer> {
    const wb = new ExcelJS.Workbook();
    const hoja = wb.addWorksheet('Hoja1');
    filas.forEach((f) => hoja.addRow(f));
    const buf = await wb.xlsx.writeBuffer();
    return buf as ArrayBuffer;
  }

  it('lee un .xlsx real con varias columnas y sugiere la columna "Nombre"', async () => {
    const datos = await libro([
      ['No.', 'Nombre', 'Cargo'],
      [1, 'María Pérez', 'Ingeniera'],
      [2, 'Juan Rodríguez', 'Maestro'],
      [3, 'Ana Santos', 'Contable'],
    ]);
    const tabla = await leerXlsx(datos);
    expect(columnasConDatos(tabla)).toEqual([0, 1, 2]);
    const enc = detectarEncabezado(tabla);
    expect(enc).toBe(true);
    const col = columnaSugerida(tabla, enc);
    expect(col).toBe(1);
    expect(extraerColumna(tabla, col, enc)).toEqual(['María Pérez', 'Juan Rodríguez', 'Ana Santos']);
  });

  it('sin encabezado sugiere la columna con más pinta de nombres y no omite la primera fila', async () => {
    const tabla = await leerXlsx(
      await libro([
        [1, 'María Pérez'],
        [2, 'Juan Rodríguez'],
      ]),
    );
    expect(detectarEncabezado(tabla)).toBe(false);
    const col = columnaSugerida(tabla, false);
    expect(col).toBe(1);
    expect(extraerColumna(tabla, col, false)).toHaveLength(2);
  });

  it('con una sola columna no hace falta selector', async () => {
    const tabla = await leerXlsx(await libro([['Nombre'], ['Ana Santos'], ['Luis Díaz']]));
    expect(columnasConDatos(tabla)).toEqual([0]);
  });

  it('un archivo que no es Excel da un error en español', async () => {
    await expect(leerXlsx(new TextEncoder().encode('esto no es un xlsx').buffer as ArrayBuffer)).rejects.toThrow(/Excel/);
  });

  it('nombra las columnas como Excel', () => {
    expect([0, 1, 25, 26, 27].map(nombreColumna)).toEqual(['A', 'B', 'Z', 'AA', 'AB']);
  });
});

describe('CSV', () => {
  it('detecta el delimitador (coma o punto y coma) y respeta las comillas', () => {
    expect(parseCsv('Nombre;Cargo\nAna;Jefa')).toEqual([['Nombre', 'Cargo'], ['Ana', 'Jefa']]);
    expect(parseCsv('"Pérez, María",Obra\nJuan,Oficina')).toEqual([['Pérez, María', 'Obra'], ['Juan', 'Oficina']]);
  });
  it('ignora el BOM y las filas vacías', () => {
    expect(parseCsv('﻿Nombre\n\nAna\n')).toEqual([['Nombre'], ['Ana']]);
  });
});

describe('tipo de archivo', () => {
  it('reconoce los formatos admitidos', () => {
    expect(tipoDeArchivo({ name: 'lista.XLSX' })).toBe('xlsx');
    expect(tipoDeArchivo({ name: 'lista.xls' })).toBe('xls');
    expect(tipoDeArchivo({ name: 'a.csv' })).toBe('csv');
    expect(tipoDeArchivo({ name: 'a.docx' })).toBe('docx');
    expect(tipoDeArchivo({ name: 'a.pdf' })).toBe('pdf');
    expect(tipoDeArchivo({ name: 'foto.jpg', type: 'image/jpeg' })).toBe('imagen');
    expect(tipoDeArchivo({ name: 'a.exe' })).toBe('desconocido');
  });
});

// ---------------------------------------------------------------------------------------------
describe('Word: líneas de un .docx', () => {
  async function docx(cuerpoXml: string): Promise<File> {
    const zip = new JSZip();
    zip.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    );
    zip.file(
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    );
    zip.file(
      'word/document.xml',
      '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + cuerpoXml + '</w:body></w:document>',
    );
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    return new File([bytes], 'lista.docx');
  }
  const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;

  it('extrae un nombre por párrafo', async () => {
    const lineas = await leerDocx(await docx(p('María Pérez') + p('Juan Rodríguez') + p('Ana Santos')));
    expect(lineas).toEqual(['María Pérez', 'Juan Rodríguez', 'Ana Santos']);
  });

  it('extrae los nombres que están en una tabla (cada celda es una línea)', async () => {
    const celda = (t: string) => `<w:tc>${p(t)}</w:tc>`;
    const tabla = `<w:tbl><w:tr>${celda('1')}${celda('María Pérez')}</w:tr><w:tr>${celda('2')}${celda('Juan Rodríguez')}</w:tr></w:tbl>`;
    const lineas = await leerDocx(await docx(tabla));
    expect(lineas).toContain('María Pérez');
    expect(lineas).toContain('Juan Rodríguez');
    // los números de fila caen en la revisión como "solo números"
    const rev = construirRevision(lineas, []);
    expect(rev.filas.filter((f) => f.estado === 'ok').map((f) => f.nombre)).toEqual(['María Pérez', 'Juan Rodríguez']);
  });

  it('un archivo dañado da un error en español', async () => {
    await expect(leerDocx(new File([new Uint8Array([1, 2, 3])], 'mal.docx'))).rejects.toThrow(/Word/);
  });
});

// ---------------------------------------------------------------------------------------------
describe('PDF: líneas a partir de los fragmentos de texto', () => {
  const it_ = (str: string, x: number, y: number) => ({ str, transform: [1, 0, 0, 1, x, y] });

  it('agrupa por línea de arriba abajo y ordena por X', () => {
    const lineas = lineasDeItems([it_('Pérez', 80, 700), it_('María', 20, 700), it_('Juan Rodríguez', 20, 680), it_('Lista', 20, 740)]);
    expect(lineas).toEqual(['Lista', 'María Pérez', 'Juan Rodríguez']);
  });

  it('tolera pequeñas diferencias de altura en la misma línea y descarta vacíos', () => {
    const lineas = lineasDeItems([it_('Ana', 10, 500), it_('Santos', 60, 502), it_('  ', 100, 500), it_('Luis Díaz', 10, 480)]);
    expect(lineas).toEqual(['Ana Santos', 'Luis Díaz']);
  });

  it('sin texto devuelve una lista vacía (PDF escaneado)', () => {
    expect(lineasDeItems([])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe('revisión: deduplicación y basura', () => {
  it('quita numeración y viñetas', () => {
    expect(limpiarPrefijo('1. María Pérez')).toBe('María Pérez');
    expect(limpiarPrefijo('12) Ana  Santos')).toBe('Ana Santos');
    expect(limpiarPrefijo('• Juan')).toBe('Juan');
    expect(limpiarPrefijo('- Pedro')).toBe('Pedro');
  });

  it('los que ya existen se marcan y se excluyen por defecto', () => {
    const r = construirRevision(['Ana Santos', 'Luis Díaz'], ['ana santos']);
    expect(r.filas.find((f) => f.nombre === 'Ana Santos')).toMatchObject({ estado: 'existe', incluir: false });
    expect(r.filas.find((f) => f.nombre === 'Luis Díaz')).toMatchObject({ estado: 'ok', incluir: true });
    expect(resumenRevision(r.filas)).toMatchObject({ aImportar: 1, existentes: 1 });
  });

  it('los repetidos dentro de la lista se colapsan (sin distinguir mayúsculas)', () => {
    const r = construirRevision(['Ana Santos', 'ANA  santos', 'Luis'], []);
    expect(r.filas).toHaveLength(2);
    expect(r.colapsados).toBe(1);
  });

  it('la basura se marca pero se sigue mostrando: encabezados, números y vacíos', () => {
    const r = construirRevision(['NOMBRE', 'No.', '12345', '', 'A', 'María Pérez'], []);
    const estados = Object.fromEntries(r.filas.map((f) => [f.nombre, f.estado]));
    expect(estados['NOMBRE']).toBe('basura');
    expect(estados['No.']).toBe('basura');
    expect(estados['12345']).toBe('basura');
    expect(estados['A']).toBe('basura');
    expect(estados['María Pérez']).toBe('ok');
    expect(r.filas.some((f) => f.nombre === '')).toBe(false); // vacío ni se muestra
    expect(nombresAImportar(r.filas)).toEqual(['María Pérez']); // la basura no entra salvo que el usuario la incluya
  });

  it('el usuario decide: puede incluir una fila sospechosa', () => {
    const r = construirRevision(['Mr. X', 'NOMBRE'], []);
    const filas = r.filas.map((f) => (f.nombre === 'NOMBRE' ? { ...f, incluir: true } : f));
    expect(nombresAImportar(filas)).toContain('NOMBRE');
  });

  it('motivoBasura da la razón', () => {
    expect(motivoBasura('123')).toBe('solo números');
    expect(motivoBasura('Nombre')).toBe('parece un encabezado');
    expect(motivoBasura('x'.repeat(100))).toBe('demasiado largo');
    expect(motivoBasura('María')).toBeNull();
  });

  it('al editar una fila se reclasifica: un nombre editado que ya existe pasa a "existe"', () => {
    const r = construirRevision(['Luis Díaz'], ['Ana Santos']);
    const editada = r.filas.map((f) => ({ ...f, nombre: 'ana santos' }));
    const nueva = reclasificar(editada, ['Ana Santos']);
    expect(nueva[0]).toMatchObject({ estado: 'existe', incluir: false });
  });

  it('al editar, dos filas iguales dejan la segunda como repetida y excluida', () => {
    const r = construirRevision(['Luis Díaz', 'Pedro Gil'], []);
    const editada = r.filas.map((f) => ({ ...f, nombre: 'Luis Díaz' }));
    const nueva = reclasificar(editada, []);
    expect(nueva[0].estado).toBe('ok');
    expect(nueva[1]).toMatchObject({ estado: 'repetido', incluir: false });
  });

  it('nombresAImportar normaliza espacios y no repite', () => {
    const r = construirRevision(['  Ana   Santos '], []);
    expect(nombresAImportar([...r.filas, { ...r.filas[0], id: 99 }])).toEqual(['Ana Santos']);
  });
});

// ---------------------------------------------------------------------------------------------
describe('imágenes', () => {
  it('reduce a un máximo de 2000 px en el lado mayor sin agrandar', () => {
    expect(calcularEscala(4000, 3000)).toBeCloseTo(0.5);
    expect(calcularEscala(1000, 4000)).toBeCloseTo(0.5);
    expect(calcularEscala(1500, 900)).toBe(1);
  });
  it('rechaza archivos de más de 8 MB', () => {
    expect(imagenDemasiadoPesada(8 * 1024 * 1024)).toBe(false);
    expect(imagenDemasiadoPesada(8 * 1024 * 1024 + 1)).toBe(true);
  });
});
