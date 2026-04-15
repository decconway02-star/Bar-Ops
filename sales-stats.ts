import { db } from '@barops/db';
import { pourEvents } from '@barops/db/schema/pos-events';
import { and, between, eq, inArray } from '@barops/db';

export interface MenuItemSalesStats {
  menuItemExternalId: string;
  menuItemName: string;
  unitsSold: number;
  revenueCents: number;
  averagePriceCents: number;
}

export async function loadMenuItemSales(params: {
  locationId: string;
  windowStart: Date;
  windowEnd: Date;
  menuItemExternalIds?: string[];
}): Promise<Map<string, MenuItemSalesStats>> {
  const whereClauses = [
    eq(pourEvents.locationId, params.locationId),
    between(pourEvents.soldAt, params.windowStart, params.windowEnd),
    eq(pourEvents.isVoided, false),
  ];
  if (params.menuItemExternalIds && params.menuItemExternalIds.length > 0) {
    whereClauses.push(inArray(pourEvents.menuItemExternalId, params.menuItemExternalIds));
  }

  const rows = await db.query.pourEvents.findMany({
    where: and(...whereClauses),
  });

  const stats = new Map<string, MenuItemSalesStats>();
  for (const row of rows) {
    const key = row.menuItemExternalId;
    const existing = stats.get(key) ?? {
      menuItemExternalId: key,
      menuItemName: row.menuItemName,
      unitsSold: 0,
      revenueCents: 0,
      averagePriceCents: 0,
    };
    existing.unitsSold += Number(row.quantity);
    existing.revenueCents += row.netCents;
    stats.set(key, existing);
  }

  for (const s of stats.values()) {
    s.averagePriceCents =
      s.unitsSold > 0 ? Math.round(s.revenueCents / s.unitsSold) : 0;
  }

  return stats;
}
