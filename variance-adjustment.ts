import { db } from '@barops/db';
import { varianceRecords } from '@barops/db/schema/variance';
import { and, eq, gte } from '@barops/db';

export async function loadVarianceAdjustments(params: {
  locationId: string;
  sinceDays: number;
  now?: Date;
}): Promise<Map<string, number>> {
  const since = new Date((params.now ?? new Date()).getTime() - params.sinceDays * 86_400_000);

  const rows = await db.query.varianceRecords.findMany({
    where: and(
      eq(varianceRecords.locationId, params.locationId),
      gte(varianceRecords.shiftStart, since),
    ),
  });

  const byShift = new Map<string, { theoretical: number; actual: number }>();
  for (const row of rows) {
    const key = row.skuId;
    const agg = byShift.get(key) ?? { theoretical: 0, actual: 0 };
    agg.theoretical += Number(row.theoreticalUsage);
    agg.actual += Number(row.actualUsage);
    byShift.set(key, agg);
  }

  const adjustments = new Map<string, number>();
  for (const [skuId, agg] of byShift) {
    if (agg.theoretical <= 0) {
      adjustments.set(skuId, 0);
      continue;
    }
    const raw = (agg.actual - agg.theoretical) / agg.theoretical;
    adjustments.set(skuId, Math.max(-0.2, Math.min(0.3, raw)));
  }

  return adjustments;
}
