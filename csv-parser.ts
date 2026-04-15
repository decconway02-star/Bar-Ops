import { csvRowSchema, type CsvRow } from '@barops/shared/validators/inventory';

export interface ParsedCsvResult {
  rows: CsvRow[];
  errors: Array<{ line: number; message: string }>;
}

export function parseCsv(content: string): ParsedCsvResult {
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { rows: [], errors: [{ line: 0, message: 'empty CSV' }] };
  }

  const header = splitCsvLine(lines[0]!).map((h) => h.trim().toLowerCase());
  const rows: CsvRow[] = [];
  const errors: ParsedCsvResult['errors'] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]!);
    if (cells.length !== header.length) {
      errors.push({ line: i + 1, message: `expected ${header.length} cells, got ${cells.length}` });
      continue;
    }

    const record: Record<string, string> = {};
    header.forEach((key, idx) => {
      record[key] = cells[idx]!.trim();
    });

    const parsed = csvRowSchema.safeParse(record);
    if (!parsed.success) {
      errors.push({ line: i + 1, message: parsed.error.issues.map((x) => x.message).join('; ') });
      continue;
    }

    rows.push(parsed.data);
  }

  return { rows, errors };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }

  out.push(current);
  return out;
}
