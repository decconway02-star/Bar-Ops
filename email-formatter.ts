import type { PoLineItem } from '@barops/shared/validators/purchase-order';

export interface EmailFormatParams {
  poNumber: string;
  locationName: string;
  locationAddress: string | null;
  supplierName: string;
  supplierContactName: string | null;
  requestedDeliveryDate: Date | null;
  notes: string | null;
  lines: PoLineItem[];
  subtotalCents: number;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function formatPurchaseOrderEmail(params: EmailFormatParams): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `Purchase Order ${params.poNumber} — ${params.locationName}`;

  const greeting = params.supplierContactName
    ? `Hi ${params.supplierContactName},`
    : `Hi ${params.supplierName} team,`;

  const delivery = params.requestedDeliveryDate
    ? params.requestedDeliveryDate.toISOString().split('T')[0]
    : 'At your earliest convenience';

  const textLines = [
    greeting,
    '',
    `Please process the following purchase order for ${params.locationName}.`,
    '',
    `PO Number: ${params.poNumber}`,
    `Requested Delivery: ${delivery}`,
    params.locationAddress ? `Deliver To: ${params.locationAddress}` : null,
    '',
    'Items:',
    ...params.lines.map(
      (l) =>
        `  - ${l.skuName} (${l.supplierSku}) — ${l.caseQuantity} case(s) @ ${formatCents(
          l.casePriceCents,
        )} = ${formatCents(l.lineTotalCents)}`,
    ),
    '',
    `Subtotal: ${formatCents(params.subtotalCents)}`,
    params.notes ? '' : null,
    params.notes ? `Notes: ${params.notes}` : null,
    '',
    'Please confirm receipt and expected delivery date.',
    '',
    'Thank you,',
    params.locationName,
  ].filter((l): l is string => l !== null);

  const text = textLines.join('\n');

  const htmlRows = params.lines
    .map(
      (l) => `
      <tr>
        <td style="padding:6px 10px;border-bottom:1px solid #eee">${escapeHtml(l.skuName)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #eee">${escapeHtml(l.supplierSku)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right">${l.caseQuantity}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right">${formatCents(l.casePriceCents)}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right">${formatCents(l.lineTotalCents)}</td>
      </tr>`,
    )
    .join('');

  const html = `
  <div style="font-family:system-ui,sans-serif;max-width:640px">
    <p>${escapeHtml(greeting)}</p>
    <p>Please process the following purchase order for <strong>${escapeHtml(params.locationName)}</strong>.</p>
    <p>
      <strong>PO Number:</strong> ${escapeHtml(params.poNumber)}<br/>
      <strong>Requested Delivery:</strong> ${escapeHtml(delivery)}<br/>
      ${params.locationAddress ? `<strong>Deliver To:</strong> ${escapeHtml(params.locationAddress)}` : ''}
    </p>
    <table style="border-collapse:collapse;width:100%">
      <thead>
        <tr>
          <th style="text-align:left;padding:6px 10px;border-bottom:2px solid #333">Item</th>
          <th style="text-align:left;padding:6px 10px;border-bottom:2px solid #333">Supplier SKU</th>
          <th style="text-align:right;padding:6px 10px;border-bottom:2px solid #333">Cases</th>
          <th style="text-align:right;padding:6px 10px;border-bottom:2px solid #333">Case Price</th>
          <th style="text-align:right;padding:6px 10px;border-bottom:2px solid #333">Line Total</th>
        </tr>
      </thead>
      <tbody>${htmlRows}</tbody>
      <tfoot>
        <tr>
          <td colspan="4" style="padding:8px 10px;text-align:right"><strong>Subtotal</strong></td>
          <td style="padding:8px 10px;text-align:right"><strong>${formatCents(params.subtotalCents)}</strong></td>
        </tr>
      </tfoot>
    </table>
    ${params.notes ? `<p><strong>Notes:</strong> ${escapeHtml(params.notes)}</p>` : ''}
    <p>Please confirm receipt and expected delivery date.</p>
    <p>Thank you,<br/>${escapeHtml(params.locationName)}</p>
  </div>`.trim();

  return { subject, text, html };
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
