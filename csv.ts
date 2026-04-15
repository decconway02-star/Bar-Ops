import { parseCsv } from './csv-parser';
import { normalizeCsvRow } from './normalizer';
import { writeInventoryCounts, type WriteResult } from './ingest';

export interface CsvIngestResult extends WriteResult {
  parseErrors: Array<{ line: number; message: string }>;
}

export async function ingestCsv(params: {
  content: string;
  locationId: string;
  countedByUserId: string | null;
}): Promise<CsvIngestResult> {
  const { rows, errors } = parseCsv(params.content);
  const normalized = rows.map((r) =>
    normalizeCsvRow(r, {
      locationId: params.locationId,
      countedByUserId: params.countedByUserId,
    }),
  );

  const result = await writeInventoryCounts(normalized);
  return { ...result, parseErrors: errors };
}
