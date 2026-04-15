export function computeSeasonalityFactor(
  windows: { d30: number; d60: number; d90: number },
): number {
  const { d30, d60, d90 } = windows;
  if (d90 <= 0 && d60 <= 0 && d30 <= 0) return 1;
  if (d90 <= 0) return d30 > 0 ? d30 / Math.max(d60, d30) : 1;

  const recentVsLongTerm = d30 / Math.max(d90, 1e-6);
  return Math.max(0.7, Math.min(1.4, recentVsLongTerm));
}

export function blendBaseline(windows: { d30: number; d60: number; d90: number }): number {
  return windows.d30 * 0.5 + windows.d60 * 0.3 + windows.d90 * 0.2;
}
