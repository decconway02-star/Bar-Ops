import { db } from '@barops/db';
import { inventoryCounts } from '@barops/db/schema/inventory';
import { and, asc, eq, lte } from '@barops/db';

export interface ActualUsage {
  skuId: string;
  quantity: number;
  startingQuantity: number;
  endingQuantity: number;
}

export async function computeActualUsage(params: {
  locationId: string;
  shiftStart: Date;
  shiftEnd: Date;
}): Promise<ActualUsage[]> {
  const countsBefore = await db.query.inventoryCounts.findMany({
    where: and(
      eq(inventoryCounts.locationId, params.locationId),
      lte(inventoryCounts.countedAt, params.shiftStart),
    ),
    orderBy: [asc(inventoryCounts.countedAt)],
  });

  const countsDuringOrAfter = await db.query.inventoryCounts.findMany({
    where: and(
      eq(inventoryCounts.locationId, params.locationId),
      lte(inventoryCounts.countedAt, params.shiftEnd),
    ),
    orderBy: [asc(inventoryCounts.countedAt)],
  });

  const latestBefore = new Map<string, number>();
  for (const c of countsBefore) {
    latestBefore.set(c.skuId, Number(c.quantity));
  }

  const latestByEnd = new Map<string, number>();
  for (const c of countsDuringOrAfter) {
    latestByEnd.set(c.skuId, Number(c.quantity));
  }

  const skuIds = new Set<string>([...latestBefore.keys(), ...latestByEnd.keys()]);
  const results: ActualUsage[] = [];

  for (const skuId of skuIds) {
    const starting = latestBefore.get(skuId);
    const ending = latestByEnd.get(skuId);
    if (starting === undefined || ending === undefined) continue;
    results.push({
      skuId,
      startingQuantity: starting,
      endingQuantity: ending,
      quantity: Math.max(starting - ending, 0),
    });
  }

  return results;
}
