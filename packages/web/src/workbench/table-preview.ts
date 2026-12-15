export const largestPreviewedRowCount = 1000;

export interface TablePreview {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly hiddenRowCount: number;
}

const csvDelimiters = [',', ';', '\t'] as const;

function delimiterOf(text: string, name: string): string {
  if (name.toLowerCase().endsWith('.tsv')) return '\t';
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const countOf = (delimiter: string) => firstLine.split(delimiter).length;
  return csvDelimiters.reduce((best, each) => (countOf(each) > countOf(best) ? each : best));
}

function recordsOf(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  const endRecord = () => {
    records.push([...record, field]);
    record = [];
    field = '';
  };
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (quoted) {
      if (character !== '"') field += character;
      else if (text.charAt(index + 1) === '"') {
        field += '"';
        index += 1;
      } else quoted = false;
    } else if (character === '"' && field === '') quoted = true;
    else if (character === delimiter) {
      record.push(field);
      field = '';
    } else if (character === '\n') endRecord();
    else if (character !== '\r') field += character;
  }
  if (field !== '' || record.length > 0) endRecord();
  return records.filter((each) => each.length > 1 || each[0] !== '');
}

export function tablePreviewOf(text: string, name: string): TablePreview {
  const content = text.replace(/^﻿/, '');
  const [header = [], ...rows] = recordsOf(content, delimiterOf(content, name));
  return {
    header,
    rows: rows.slice(0, largestPreviewedRowCount),
    hiddenRowCount: Math.max(0, rows.length - largestPreviewedRowCount),
  };
}
