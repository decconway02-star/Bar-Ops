import type { NormalizedPourEvent } from '@barops/shared/validators/pos';
import type { SquareOrder } from '../../integrations/square/client';
import type { ToastOrder } from '../../integrations/toast/client';

export function normalizeSquareOrder(
  order: SquareOrder,
  locationId: string,
): NormalizedPourEvent[] {
  if (!order.line_items || order.state !== 'COMPLETED') return [];

  const soldAt = new Date(order.closed_at ?? order.created_at);
  const staffExternalId = order.tenders?.[0]?.employee_id ?? null;

  return order.line_items.map((li) => {
    const quantity = Number(li.quantity);
    const gross = li.gross_sales_money?.amount ?? 0;
    const discount = li.total_discount_money?.amount ?? 0;
    const net = li.total_money?.amount ?? Math.max(gross - discount, 0);
    const unitPrice = li.base_price_money?.amount ?? (quantity > 0 ? Math.round(gross / quantity) : 0);

    return {
      locationId,
      provider: 'square' as const,
      externalTransactionId: order.id,
      externalLineItemId: li.uid,
      soldAt,
      menuItemExternalId: li.catalog_object_id ?? li.uid,
      menuItemName: li.name,
      quantity,
      unitPriceCents: unitPrice,
      grossCents: gross,
      discountCents: discount,
      netCents: net,
      isVoided: false,
      isComped: discount > 0 && net === 0,
      staffExternalId,
      rawPayload: li,
    };
  });
}

export function normalizeToastOrder(
  order: ToastOrder,
  locationId: string,
): NormalizedPourEvent[] {
  const events: NormalizedPourEvent[] = [];

  for (const check of order.checks) {
    const soldAt = new Date(check.closedDate ?? check.openedDate);
    const staffExternalId = check.server?.guid ?? null;

    for (const sel of check.selections) {
      const quantity = sel.quantity;
      const unitPrice = Math.round((sel.preDiscountPrice / Math.max(quantity, 1)) * 100);
      const gross = Math.round(sel.preDiscountPrice * 100);
      const discount = Math.round(
        (sel.appliedDiscounts ?? []).reduce((sum, d) => sum + d.discountAmount, 0) * 100,
      );
      const net = Math.round(sel.receiptLinePrice * 100);

      events.push({
        locationId,
        provider: 'toast',
        externalTransactionId: order.guid,
        externalLineItemId: sel.guid,
        soldAt,
        menuItemExternalId: sel.item?.guid ?? sel.externalId ?? sel.guid,
        menuItemName: sel.displayName,
        quantity,
        unitPriceCents: unitPrice,
        grossCents: gross,
        discountCents: discount,
        netCents: net,
        isVoided: sel.voided || check.voided || order.voided,
        isComped: discount > 0 && net === 0,
        staffExternalId,
        rawPayload: sel,
      });
    }
  }

  return events;
}
