import { db } from '@barops/db';
import { supplierCatalog } from '@barops/db/schema/suppliers';
import { and, eq, inArray } from '@barops/db';

export interface SupplierOption {
  catalogId: string;
  supplierId: string;
  supplierSku: string;
  unitPriceCents: number;
  casePriceCents: number;
  unitsPerCase: number;
  leadTimeDays: number;
  minimumOrderQuantity: number;
}

export async function loadSupplierOptionsForSkus(
  linkedSkuToSupplierSku: Map<string, { supplierIds: string[]; supplierSkus: string[] }>,
): Promise<Map<string, SupplierOption[]>> {
  const allSupplierIds = new Set<string>();
  const allSupplierSkus = new Set<string>();
  for (const v of linkedSkuToSupplierSku.values()) {
    for (const id of v.supplierIds) allSupplierIds.add(id);
    for (const s of v.supplierSkus) allSupplierSkus.add(s);
  }
  if (allSupplierIds.size === 0 || allSupplierSkus.size === 0) {
    return new Map();
  }

  const rows = await db.query.supplierCatalog.findMany({
    where: and(
      inArray(supplierCatalog.supplierId, Array.from(allSupplierIds)),
      inArray(supplierCatalog.supplierSku, Array.from(allSupplierSkus)),
      eq(supplierCatalog.isActive, true),
    ),
  });

  const bySku = new Map<string, SupplierOption[]>();
  for (const [skuId, link] of linkedSkuToSupplierSku) {
    const allowed = rows.filter(
      (r) => link.supplierIds.includes(r.supplierId) && link.supplierSkus.includes(r.supplierSku),
    );
    const options = allowed.map((r) => ({
      catalogId: r.id,
      supplierId: r.supplierId,
      supplierSku: r.supplierSku,
      unitPriceCents: r.unitPriceCents,
      casePriceCents: r.casePriceCents,
      unitsPerCase: r.unitsPerCase,
      leadTimeDays: r.leadTimeDays,
      minimumOrderQuantity: r.minimumOrderQuantity,
    }));
    if (options.length > 0) bySku.set(skuId, options);
  }

  return bySku;
}

export function pickPreferredSupplier(options: SupplierOption[]): SupplierOption | null {
  if (options.length === 0) return null;
  return [...options].sort((a, b) => {
    const aCost = a.casePriceCents / Math.max(a.unitsPerCase, 1);
    const bCost = b.casePriceCents / Math.max(b.unitsPerCase, 1);
    if (aCost !== bCost) return aCost - bCost;
    return a.leadTimeDays - b.leadTimeDays;
  })[0]!;
}
