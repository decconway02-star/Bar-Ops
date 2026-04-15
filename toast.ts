import { ToastClient } from '../../integrations/toast/client';
import { normalizeToastOrder } from './normalizer';
import { writePourEvents } from './ingest';

export async function syncToastLocation(params: {
  clientId: string;
  clientSecret: string;
  restaurantGuid: string;
  locationId: string;
  startDate: Date;
  endDate: Date;
}): Promise<{ inserted: number }> {
  const client = new ToastClient(params.clientId, params.clientSecret, params.restaurantGuid);
  let page = 1;
  let totalInserted = 0;

  while (true) {
    const orders = await client.getOrdersInWindow({
      startDate: params.startDate,
      endDate: params.endDate,
      page,
    });

    if (orders.length === 0) break;

    const events = orders.flatMap((o) => normalizeToastOrder(o, params.locationId));
    const { inserted } = await writePourEvents(events);
    totalInserted += inserted;
    page += 1;
  }

  return { inserted: totalInserted };
}
