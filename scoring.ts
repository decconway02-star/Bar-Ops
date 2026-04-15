import type { VarianceSeverity, VarianceThresholds } from '@barops/shared/validators/variance';

export function scoreVariance(params: {
  theoretical: number;
  actual: number;
  thresholds: VarianceThresholds;
}): { severity: VarianceSeverity; variancePct: number; varianceAmount: number; reason: string } {
  const varianceAmount = params.actual - params.theoretical;
  const absAmount = Math.abs(varianceAmount);
  const denominator = Math.max(params.theoretical, 1e-6);
  const variancePct = varianceAmount / denominator;
  const absPct = Math.abs(variancePct);

  let severity: VarianceSeverity = 'info';
  if (absAmount < params.thresholds.minAbsoluteUnits) {
    severity = 'info';
  } else if (absPct >= params.thresholds.criticalPct) {
    severity = 'critical';
  } else if (absPct >= params.thresholds.highPct) {
    severity = 'high';
  } else if (absPct >= params.thresholds.mediumPct) {
    severity = 'medium';
  } else if (absPct >= params.thresholds.lowPct) {
    severity = 'low';
  }

  const direction = varianceAmount > 0 ? 'over-pour/shrinkage' : 'under-pour/surplus';
  const reason = `Actual ${params.actual.toFixed(2)} vs theoretical ${params.theoretical.toFixed(
    2,
  )} (${(variancePct * 100).toFixed(1)}% ${direction})`;

  return { severity, variancePct, varianceAmount, reason };
}
