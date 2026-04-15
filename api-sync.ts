import {
  DistributorApiClient,
  type DistributorClientConfig,
} from '../../integrations/distributor/client';
import { normalizeApiItem } from './normalizer';
import { writeCatalogItems, type CatalogWriteResult } from './ingest';

export async function syncDistributorApi(params: {
  supplierId: string;
  clientConfig: DistributorClientConfig;
  deactivateMissing?: boolean;
}): Promise<CatalogWriteResult> {
  const client = new DistributorApiClient(params.clientConfig);
  let cursor: string | undefined;
  const totals: CatalogWriteResult = { inserted: 0, updated: 0, deactivated: 0 };
  const collected: ReturnType<typeof normalizeApiItem>[] = [];

  do {
    const page = await client.listCatalog({ cursor });
    for (const item of page.items) {
      const normalized = normalizeApiItem(item, params.supplierId);
      collected.push(normalized);
    }
    cursor = page.nextCursor;
  } while (cursor);

  const result = await writeCatalogItems(collected, {
    deactivateMissing: params.deactivateMissing,
  });
  totals.inserted += result.inserted;
  totals.updated += result.updated;
  totals.deactivated += result.deactivated;

  return totals;
}
