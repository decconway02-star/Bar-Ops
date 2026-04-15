import { db } from '@barops/db';
import { pourEvents } from '@barops/db/schema/pos-events';
import { normalizedPourEventSchema, type NormalizedPourEvent } from '@barops/shared/validators/pos';

export async function writePourEvents(
  events: NormalizedPourEvent[],
): Promise<{ inserted: number }> {
  if (events.length === 0) return { inserted: 0 };

  const validated = events.map((e) => normalizedPourEventSchema.parse(e));

  const rows = validated.map((e) => ({
    locationId: e.locationId,
    provider: e.provider,
    externalTransactionId: e.externalTransactionId,
    externalLineItemId: e.externalLineItemId,
    soldAt: e.soldAt,
    menuItemExternalId: e.menuItemExternalId,
    menuItemName: e.menuItemName,
    quantity: e.quantity.toString(),
    unitPriceCents: e.unitPriceCents,
    grossCents: e.grossCents,
    discountCents: e.discountCents,
    netCents: e.netCents,
    isVoided: e.isVoided,
    isComped: e.isComped,
    staffExternalId: e.staffExternalId,
    rawPayload: e.rawPayload,
  }));

  const result = await db
    .insert(pourEvents)
    .values(rows)
    .onConflictDoNothing({
      target: [pourEvents.provider, pourEvents.externalTransactionId, pourEvents.externalLineItemId],
    })
    .returning({ id: pourEvents.id });

  return { inserted: result.length };
}
