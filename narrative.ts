import type { RoiReportKpis } from '@barops/shared/validators/roi-report';

export function buildNarrative(params: {
  locationName: string;
  kpis: RoiReportKpis;
  topVarianceCount: number;
  supplierCount: number;
  pricingCount: number;
}): string {
  const { kpis } = params;
  const totalDollars = (kpis.totalSavingsCents / 100).toFixed(0);
  const variancePct = (kpis.varianceReductionPct * 100).toFixed(1);
  const pourCostDelta =
    ((kpis.baselinePourCostPct - kpis.pourCostPct) * 100).toFixed(1);

  return [
    `In the last 30 days at ${params.locationName}, BarOps AI delivered an estimated $${totalDollars} in captured savings and margin lift.`,
    `Variance has improved by ${variancePct}% versus the prior 30-day baseline, reducing over-pour and shrinkage across ${params.topVarianceCount} tracked SKUs.`,
    `Pour cost moved from ${(kpis.baselinePourCostPct * 100).toFixed(1)}% to ${(kpis.pourCostPct * 100).toFixed(1)}% (${pourCostDelta} pts).`,
    `Automated reorder optimization across ${params.supplierCount} suppliers cut rush orders and stockout risk, and ${params.pricingCount} pricing actions are projected to lift contribution margin without hurting velocity.`,
    `This package is the deployment proof document — recommended to circulate to ownership for sign-off and renewal.`,
  ].join(' ');
}
