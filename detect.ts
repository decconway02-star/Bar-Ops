import { db } from '@barops/db';
import { alertLog } from '@barops/db/schema/audit-log';
import { varianceRecords } from '@barops/db/schema/variance';
import {
  varianceThresholdsSchema,
  type ShiftWindow,
  type VarianceResult,
  type VarianceThresholds,
} from '@barops/shared/validators/variance';
import { computeTheoreticalUsage, resolveSkusById } from './theoretical-usage';
import { computeActualUsage } from './actual-usage';
import { scoreVariance } from './scoring';

export interface DetectVarianceResult {
  results: VarianceResult[];
  alertsWritten: number;
}

const ALERTABLE = new Set(['medium', 'high', 'critical']);

export async function detectVariance(params: {
  shift: ShiftWindow;
  thresholds?: Partial<VarianceThresholds>;
}): Promise<DetectVarianceResult> {
  const thresholds = varianceThresholdsSchema.parse(params.thresholds ?? {});
  const shift = params.shift;

  const [theoretical, actual] = await Promise.all([
    computeTheoreticalUsage({
      locationId: shift.locationId,
      shiftStart: shift.shiftStart,
      shiftEnd: shift.shiftEnd,
    }),
    computeActualUsage({
      locationId: shift.locationId,
      shiftStart: shift.shiftStart,
      shiftEnd: shift.shiftEnd,
    }),
  ]);

  const theoreticalMap = new Map(theoretical.map((t) => [t.skuId, t.quantity]));
  const actualMap = new Map(actual.map((a) => [a.skuId, a.quantity]));
  const allSkuIds = new Set<string>([...theoreticalMap.keys(), ...actualMap.keys()]);

  const skuMeta = await resolveSkusById(Array.from(allSkuIds));
  const results: VarianceResult[] = [];
  let alertsWritten = 0;

  for (const skuId of allSkuIds) {
    const theoreticalQty = theoreticalMap.get(skuId) ?? 0;
    const actualQty = actualMap.get(skuId) ?? 0;
    const score = scoreVariance({
      theoretical: theoreticalQty,
      actual: actualQty,
      thresholds,
    });

    const result: VarianceResult = {
      locationId: shift.locationId,
      skuId,
      shiftStart: shift.shiftStart,
      shiftEnd: shift.shiftEnd,
      theoreticalUsage: theoreticalQty,
      actualUsage: actualQty,
      varianceAmount: score.varianceAmount,
      variancePct: score.variancePct,
      severity: score.severity,
      reason: score.reason,
    };
    results.push(result);

    await db.insert(varianceRecords).values({
      locationId: shift.locationId,
      skuId,
      shiftStart: shift.shiftStart,
      shiftEnd: shift.shiftEnd,
      shiftLabel: shift.shiftLabel,
      theoreticalUsage: theoreticalQty.toString(),
      actualUsage: actualQty.toString(),
      varianceAmount: score.varianceAmount.toString(),
      variancePct: score.variancePct.toString(),
      severity: score.severity,
      reason: score.reason,
    });

    if (ALERTABLE.has(score.severity)) {
      const meta = skuMeta.get(skuId);
      await db.insert(alertLog).values({
        locationId: shift.locationId,
        category: 'variance',
        severity: score.severity,
        title: `Variance flagged: ${meta?.name ?? skuId}`,
        body: score.reason,
        payload: {
          skuId,
          skuName: meta?.name ?? null,
          shiftStart: shift.shiftStart.toISOString(),
          shiftEnd: shift.shiftEnd.toISOString(),
          shiftLabel: shift.shiftLabel,
          theoreticalUsage: theoreticalQty,
          actualUsage: actualQty,
          varianceAmount: score.varianceAmount,
          variancePct: score.variancePct,
        },
      });
      alertsWritten++;
    }
  }

  return { results, alertsWritten };
}
