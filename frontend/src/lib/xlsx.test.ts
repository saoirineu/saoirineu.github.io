import { describe, expect, it } from 'vitest';

import { buildXlsx, columnName, crc32, excelDateSerial, sheetName, zipStored } from './xlsx';

const decoder = new TextDecoder();

/** Reads back a stored zip through its central directory, checking each entry's CRC. */
function unzipStored(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endOffset = bytes.length - 22;
  expect(view.getUint32(endOffset, true)).toBe(0x06054b50);
  const count = view.getUint16(endOffset + 10, true);
  let position = view.getUint32(endOffset + 16, true);
  const files = new Map<string, string>();
  for (let index = 0; index < count; index += 1) {
    expect(view.getUint32(position, true)).toBe(0x02014b50);
    const crc = view.getUint32(position + 16, true);
    const size = view.getUint32(position + 20, true);
    const nameLength = view.getUint16(position + 28, true);
    const localOffset = view.getUint32(position + 42, true);
    const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength));
    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true);
    const data = bytes.subarray(dataStart, dataStart + size);
    expect(crc32(data)).toBe(crc);
    files.set(name, decoder.decode(data));
    position += 46 + nameLength;
  }
  return files;
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('zipStored', () => {
  it('writes entries a zip reader finds again', () => {
    const files = unzipStored(zipStored([
      { name: 'a.txt', data: new TextEncoder().encode('alpha') },
      { name: 'dir/b.txt', data: new TextEncoder().encode('béta') }
    ]));
    expect([...files.entries()]).toEqual([['a.txt', 'alpha'], ['dir/b.txt', 'béta']]);
  });
});

describe('columnName', () => {
  it('counts columns as Excel does', () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
  });
});

describe('excelDateSerial', () => {
  it('counts days from 1899-12-30, and refuses anything but a day', () => {
    expect(excelDateSerial('1900-03-01')).toBe(61);
    expect(excelDateSerial('2026-12-17')).toBe(46373);
    expect(excelDateSerial('17/12/2026')).toBeNull();
  });
});

describe('sheetName', () => {
  it('drops the characters Excel refuses and keeps 31 at most', () => {
    expect(sheetName('Lavori 2026/12')).toBe('Lavori 2026 12');
    expect(sheetName('x'.repeat(40))).toHaveLength(31);
    expect(sheetName(' [] ')).toBe('Sheet1');
  });
});

describe('buildXlsx', () => {
  it('holds a workbook with one sheet, a bold header and typed cells', () => {
    const files = unzipStored(buildXlsx('Lavori', [
      ['Data', 'Chiesa', 'Partecipanti', 'Contributi'],
      [{ date: '2026-12-17' }, 'Stella <Azzurra> & co', 20, { money: 400.5 }],
      [null, undefined, '', { date: 'n/d' }]
    ]));
    expect([...files.keys()].sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml'
    ]);
    const sheet = files.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Data</t></is></c>');
    expect(sheet).toContain('<c r="A2" s="2"><v>46373</v></c>');
    expect(sheet).toContain('<t xml:space="preserve">Stella &lt;Azzurra&gt; &amp; co</t>');
    expect(sheet).toContain('<c r="C2"><v>20</v></c>');
    expect(sheet).toContain('<c r="D2" s="3"><v>400.5</v></c>');
    // Empty cells are left out; a malformed date stays as text.
    expect(sheet).toContain('<row r="3"><c r="D3" t="inlineStr"><is><t xml:space="preserve">n/d</t></is></c></row>');
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="Lavori" sheetId="1" r:id="rId1"/>');
  });
});
