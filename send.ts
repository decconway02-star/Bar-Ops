import { db } from '@barops/db';
import { purchaseOrders, purchaseOrderLines } from '@barops/db/schema/reorders';
import { locations } from '@barops/db/schema/locations';
import { suppliers } from '@barops/db/schema/suppliers';
import { eq } from '@barops/db';
import {
  createPurchaseOrderInputSchema,
  type CreatePurchaseOrderInput,
  type PurchaseOrderStatus,
} from '@barops/shared/validators/purchase-order';
import { buildPurchaseOrderFromRecommendations } from './po-builder';
import { formatPurchaseOrderEmail } from './email-formatter';
import { ResendEmailSender, type EmailSender } from '../../integrations/email/sender';
import { DistributorOrderClient } from '../../integrations/distributor/order-api';

export interface SendPurchaseOrderResult {
  purchaseOrderId: string;
  poNumber: string;
  status: PurchaseOrderStatus;
  externalReference: string | null;
}

export interface SendDeps {
  emailSender?: EmailSender;
}

function generatePoNumber(locationCode: string): string {
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `PO-${locationCode}-${stamp}-${rand}`;
}

export async function createAndSendPurchaseOrder(
  input: CreatePurchaseOrderInput,
  deps: SendDeps = {},
): Promise<SendPurchaseOrderResult> {
  const parsed = createPurchaseOrderInputSchema.parse(input);

  const location = await db.query.locations.findFirst({
    where: eq(locations.id, parsed.locationId),
  });
  if (!location) throw new Error(`location not found: ${parsed.locationId}`);

  const supplier = await db.query.suppliers.findFirst({
    where: eq(suppliers.id, parsed.supplierId),
  });
  if (!supplier) throw new Error(`supplier not found: ${parsed.supplierId}`);

  const built = await buildPurchaseOrderFromRecommendations({
    locationId: parsed.locationId,
    supplierId: parsed.supplierId,
    recommendationIds: parsed.recommendationIds,
  });

  if (built.lines.length === 0) {
    throw new Error('no line items to order');
  }

  const poNumber = generatePoNumber(location.code ?? 'LOC');
  const createdAt = new Date();

  const [inserted] = await db
    .insert(purchaseOrders)
    .values({
      locationId: parsed.locationId,
      supplierId: parsed.supplierId,
      poNumber,
      status: 'approved',
      channel: parsed.channel,
      subtotalCents: built.subtotalCents,
      notes: parsed.notes ?? null,
      requestedDeliveryDate: parsed.requestedDeliveryDate ?? null,
      approvedByUserId: parsed.approvedByUserId,
      recommendationIds: built.recommendationIds,
      createdAt,
    })
    .returning({ id: purchaseOrders.id });

  const purchaseOrderId = inserted!.id;

  await db.insert(purchaseOrderLines).values(
    built.lines.map((line) => ({
      purchaseOrderId,
      skuId: line.skuId,
      supplierSku: line.supplierSku,
      skuName: line.skuName,
      caseQuantity: line.caseQuantity,
      unitQuantity: line.unitQuantity.toString(),
      unitPriceCents: line.unitPriceCents,
      casePriceCents: line.casePriceCents,
      lineTotalCents: line.lineTotalCents,
    })),
  );

  let status: PurchaseOrderStatus = 'sent';
  let externalReference: string | null = null;
  let failureReason: string | null = null;

  try {
    if (parsed.channel === 'email') {
      const sender =
        deps.emailSender ??
        new ResendEmailSender(
          requireEnv('RESEND_API_KEY'),
          process.env.PO_FROM_EMAIL ?? 'orders@barops.ai',
        );

      if (!supplier.orderEmail) {
        throw new Error(`supplier ${supplier.name} has no order email configured`);
      }

      const formatted = formatPurchaseOrderEmail({
        poNumber,
        locationName: location.name,
        locationAddress: location.address ?? null,
        supplierName: supplier.name,
        supplierContactName: supplier.contactName ?? null,
        requestedDeliveryDate: parsed.requestedDeliveryDate ?? null,
        notes: parsed.notes ?? null,
        lines: built.lines,
        subtotalCents: built.subtotalCents,
      });

      const result = await sender.send({
        to: supplier.orderEmail,
        cc: supplier.ccEmails ?? undefined,
        subject: formatted.subject,
        text: formatted.text,
        html: formatted.html,
        replyTo: location.replyToEmail ?? undefined,
      });

      externalReference = result.messageId;
    } else if (parsed.channel === 'distributor_api') {
      if (!supplier.apiBaseUrl || !supplier.apiKey || !supplier.apiAccountId) {
        throw new Error(`supplier ${supplier.name} missing distributor API config`);
      }
      const client = new DistributorOrderClient(supplier.apiBaseUrl, supplier.apiKey);
      const response = await client.submitOrder({
        accountId: supplier.apiAccountId,
        purchaseOrderNumber: poNumber,
        requestedDeliveryDate: parsed.requestedDeliveryDate?.toISOString(),
        notes: parsed.notes ?? undefined,
        lines: built.lines.map((l) => ({
          supplierSku: l.supplierSku,
          caseQuantity: l.caseQuantity,
        })),
      });
      externalReference = response.externalOrderId;
      status = response.status === 'accepted' ? 'acknowledged' : 'sent';
    } else {
      status = 'approved';
    }
  } catch (err) {
    status = 'failed';
    failureReason = err instanceof Error ? err.message : String(err);
  }

  await db
    .update(purchaseOrders)
    .set({
      status,
      externalReference,
      sentAt: status === 'failed' ? null : new Date(),
      failureReason,
    })
    .where(eq(purchaseOrders.id, purchaseOrderId));

  if (status === 'failed') {
    throw new Error(`purchase order send failed: ${failureReason ?? 'unknown error'}`);
  }

  return { purchaseOrderId, poNumber, status, externalReference };
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
