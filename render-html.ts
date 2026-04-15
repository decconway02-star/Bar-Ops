import type { RoiReport } from '@barops/shared/validators/roi-report';

function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderRoiReportHtml(report: RoiReport): string {
  const period = `${report.periodStart.toISOString().slice(0, 10)} — ${report.periodEnd.toISOString().slice(0, 10)}`;

  const varianceRows = report.topVarianceWins
    .map(
      (line) => `
      <tr>
        <td>${escapeHtml(line.skuName)}</td>
        <td style="text-align:right">${formatPct(line.baselinePct)}</td>
        <td style="text-align:right">${formatPct(line.currentPct)}</td>
        <td style="text-align:right">${formatPct(line.deltaPct)}</td>
        <td style="text-align:right">${formatCents(line.savingsCents)}</td>
      </tr>`,
    )
    .join('');

  const reorderRows = report.reorderSummary
    .map(
      (line) => `
      <tr>
        <td>${escapeHtml(line.supplierName)}</td>
        <td style="text-align:right">${line.ordersSent}</td>
        <td style="text-align:right">${line.unitsOrdered.toFixed(0)}</td>
        <td style="text-align:right">${formatCents(line.spendCents)}</td>
        <td style="text-align:right">${formatCents(line.savingsCents)}</td>
      </tr>`,
    )
    .join('');

  const pricingRows = report.pricingSummary
    .map(
      (line) => `
      <tr>
        <td>${escapeHtml(line.menuItemName)}</td>
        <td>${escapeHtml(line.action)}</td>
        <td style="text-align:right">${formatCents(line.priceDeltaCents)}</td>
        <td style="text-align:right">${line.unitsSold30d}</td>
        <td style="text-align:right">${formatCents(line.projectedLiftCents)}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>BarOps AI — 30-Day ROI Report — ${escapeHtml(report.locationName)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; padding: 40px; max-width: 900px; }
  h1 { font-size: 28px; margin: 0 0 4px 0; }
  h2 { font-size: 18px; margin: 32px 0 12px 0; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
  .period { color: #64748b; margin-bottom: 28px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
  .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; background: #f8fafc; }
  .kpi .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; }
  .kpi .value { font-size: 22px; font-weight: 700; margin-top: 6px; }
  .kpi .sub { font-size: 11px; color: #64748b; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; }
  th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; }
  .narrative { background: #f8fafc; border-left: 4px solid #0f172a; padding: 16px 20px; border-radius: 4px; line-height: 1.55; }
  footer { margin-top: 40px; font-size: 11px; color: #94a3b8; }
</style>
</head>
<body>
  <h1>30-Day ROI Proof — ${escapeHtml(report.locationName)}</h1>
  <div class="period">${escapeHtml(period)} · Generated ${report.generatedAt.toISOString().slice(0, 10)}</div>

  <div class="kpi-grid">
    <div class="kpi"><div class="label">Total Savings</div><div class="value">${formatCents(report.kpis.totalSavingsCents)}</div><div class="sub">Variance + purchasing + pricing</div></div>
    <div class="kpi"><div class="label">Variance Reduction</div><div class="value">${formatPct(report.kpis.varianceReductionPct)}</div><div class="sub">${formatPct(report.kpis.baselineVariancePct)} → ${formatPct(report.kpis.currentVariancePct)}</div></div>
    <div class="kpi"><div class="label">Pour Cost</div><div class="value">${formatPct(report.kpis.pourCostPct)}</div><div class="sub">Was ${formatPct(report.kpis.baselinePourCostPct)}</div></div>
    <div class="kpi"><div class="label">POS Revenue</div><div class="value">${formatCents(report.kpis.posRevenueCents)}</div><div class="sub">Trailing 30 days</div></div>
  </div>

  <h2>Executive Summary</h2>
  <div class="narrative">${escapeHtml(report.narrative)}</div>

  <h2>Top Variance Wins</h2>
  <table>
    <thead><tr><th>SKU</th><th>Baseline</th><th>Current</th><th>Δ</th><th>Savings</th></tr></thead>
    <tbody>${varianceRows || '<tr><td colspan="5">No variance data in window.</td></tr>'}</tbody>
  </table>

  <h2>Purchasing Optimization</h2>
  <table>
    <thead><tr><th>Supplier</th><th>Orders</th><th>Units</th><th>Spend</th><th>Est. Savings</th></tr></thead>
    <tbody>${reorderRows || '<tr><td colspan="5">No purchase orders in window.</td></tr>'}</tbody>
  </table>

  <h2>Pricing &amp; Menu Lift</h2>
  <table>
    <thead><tr><th>Menu Item</th><th>Action</th><th>Δ Price</th><th>Units 30d</th><th>Projected Lift</th></tr></thead>
    <tbody>${pricingRows || '<tr><td colspan="5">No pricing actions recommended.</td></tr>'}</tbody>
  </table>

  <footer>
    Generated by BarOps AI · Report ID ${escapeHtml(report.reportId)}
  </footer>
</body>
</html>`;
}
