import { db } from '@barops/db';
import { skus } from '@barops/db/schema/catalog';
import { and, eq } from '@barops/db';
import { scanInputSchema, type ScanInput } from '@barops/shared/validators/inventory';
import { normalizeScanInput } from './normalizer';
import { writeInventoryCounts } from './ingest';

export async function ingestScan(input: ScanInput): Promise<
  | { ok: true; inserted: number }
  | { ok: false; error: 'unknown_barcode' | 'write_failed'; barcode: string }
> {
  const parsed = scanInputSchema.parse(input);

  const sku = await db.query.skus.findFirst({
    where: and(eq(skus.locationId, parsed.locationId), eq(skus.barcode, parsed.barcode)),
  });

  if (!sku) {
    return { ok: false, error: 'unknown_barcode', barcode: parsed.barcode };
  }

  const normalized = normalizeScanInput(parsed, {
    skuExternalId: sku.externalId,
    skuName: sku.name,
  });

  const result = await writeInventoryCounts([normalized]);
  if (result.inserted === 0) {
    return { ok: false, error: 'write_failed', barcode: parsed.barcode };
  }
  return { ok: true, inserted: result.inserted };
}
