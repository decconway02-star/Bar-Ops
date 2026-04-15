import { SquareClient } from '../../integrations/square/client';
import { normalizeSquareOrder } from './normalizer';
import { writePourEvents } from './ingest';

export async function syncSquareLocation(params: {
  accessToken: string;
  locationId: string;
  squareLocationId: string;
  startAt: Date;
  endAt: Date;
}): Promise<{ inserted: number }> {
  const client = new SquareClient(params.accessToken);
  let cursor: string | undefined;
  let totalInserted = 0;

  do {
    const page = await client.searchOrders({
      locationIds: [params.squareLocationId],
      startAt: params.startAt,
      endAt: params.endAt,
      cursor,
    });

    const events = (page.orders ?? []).flatMap((o) => normalizeSquareOrder(o, params.locationId));
    const { inserted } = await writePourEvents(events);
    totalInserted += inserted;
    cursor = page.cursor;
  } while (cursor);

  return { inserted: totalInserted };
}
