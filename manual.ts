import { db } from '@barops/db';
import { inventoryCounts, inventoryItems } from '@barops/db/schema/inventory';
import { skus } from '@barops/db/schema/catalog';
import { eq } from '@barops/db';
import { manualCountInputSchema, type ManualCountInput } from '@barops/shared/validators/inventory';

export async function ingestManualCount(
  input: ManualCountInput,
): Promise<{ ok: true; countId: string } | { ok: false; error: 'unknown_sku' }> {
  const parsed = manualCountInputSchema.parse(input);

  const sku = await db.query.skus.findFirst({ where: eq(skus.id, parsed.skuId) });
  if (!sku || sku.locationId !== parsed.locationId) {
    return { ok: false, error: 'unknown_sku' };
  }

  const countedAt = new Date();

  const [inserted] = await db
    .insert(inventoryCounts)
    .values({
      locationId: parsed.locationId,
      skuId: parsed.skuId,
      storageAreaId: parsed.storageAreaId ?? null,
      quantity: parsed.quantity.toString(),
      unit: parsed.unit,
      countedAt,
      source: 'manual',
      countedByUserId: parsed.countedByUserId ?? null,
      notes: parsed.notes ?? null,
      rawPayload: parsed,
    })
    .returning({ id: inventoryCounts.id });

  await db
    .insert(inventoryItems)
    .values({
      locationId: parsed.locationId,
      skuId: parsed.skuId,
      storageAreaId: parsed.storageAreaId ?? null,
      onHandQuantity: parsed.quantity.toString(),
      unit: parsed.unit,
      lastCountedAt: countedAt,
    })
    .onConflictDoUpdate({
      target: [inventoryItems.locationId, inventoryItems.skuId, inventoryItems.storageAreaId],
      set: {
        onHandQuantity: parsed.quantity.toString(),
        unit: parsed.unit,
        lastCountedAt: countedAt,
      },
    });

  return { ok: true, countId: inserted!.id };
}
