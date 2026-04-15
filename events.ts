import { TicketmasterClient, type LocalEvent } from '../../integrations/ticketmaster/client';

export async function fetchLocalEvents(params: {
  apiKey: string;
  lat: number;
  lon: number;
  radiusMiles: number;
  startDate: Date;
  endDate: Date;
}): Promise<LocalEvent[]> {
  const client = new TicketmasterClient(params.apiKey);
  return client.listEvents({
    lat: params.lat,
    lon: params.lon,
    radiusMiles: params.radiusMiles,
    startDate: params.startDate,
    endDate: params.endDate,
  });
}

export function computeEventFactor(events: LocalEvent[], horizonDays: number): number {
  if (events.length === 0 || horizonDays <= 0) return 1;

  const totalAttendance = events.reduce((sum, e) => sum + (e.expectedAttendance ?? 2000), 0);
  const avgPerDay = totalAttendance / horizonDays;

  const lift = Math.min(0.35, avgPerDay / 40000);
  return 1 + lift;
}
