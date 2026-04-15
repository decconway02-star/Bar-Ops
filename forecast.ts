import { db } from '@barops/db';
import { demandForecasts } from '@barops/db/schema/forecasts';
import { locations } from '@barops/db/schema/locations';
import { eq } from '@barops/db';
import {
  demandForecastRowSchema,
  type DemandForecastRow,
  type ForecastHorizon,
  type ForecastSignal,
} from '@barops/shared/validators/forecast';
import { loadSkuHistory } from './history';
import { blendBaseline, computeSeasonalityFactor } from './seasonality';
import { computeWeatherFactor, fetchWeatherForecast } from './weather';
import { computeEventFactor, fetchLocalEvents } from './events';

const HORIZON_DAYS: Record<ForecastHorizon, number> = { '7d': 7, '14d': 14 };

export interface GenerateForecastsResult {
  rowsWritten: number;
  forecasts: DemandForecastRow[];
}

export async function generateForecastsForLocation(params: {
  locationId: string;
  horizons?: ForecastHorizon[];
  now?: Date;
  openWeatherApiKey?: string;
  ticketmasterApiKey?: string;
}): Promise<GenerateForecastsResult> {
  const now = params.now ?? new Date();
  const horizons = params.horizons ?? ['7d', '14d'];

  const location = await db.query.locations.findFirst({
    where: eq(locations.id, params.locationId),
  });
  if (!location) {
    throw new Error(`location not found: ${params.locationId}`);
  }

  const [d30, d60, d90] = await Promise.all([
    loadSkuHistory({
      locationId: params.locationId,
      windowStart: daysBefore(now, 30),
      windowEnd: now,
    }),
    loadSkuHistory({
      locationId: params.locationId,
      windowStart: daysBefore(now, 60),
      windowEnd: now,
    }),
    loadSkuHistory({
      locationId: params.locationId,
      windowStart: daysBefore(now, 90),
      windowEnd: now,
    }),
  ]);

  const byWindow = {
    d30: toMap(d30),
    d60: toMap(d60),
    d90: toMap(d90),
  };

  const skuIds = new Set<string>([
    ...byWindow.d30.keys(),
    ...byWindow.d60.keys(),
    ...byWindow.d90.keys(),
  ]);

  const maxHorizonDays = Math.max(...horizons.map((h) => HORIZON_DAYS[h]));
  const horizonEnd = daysAfter(now, maxHorizonDays);

  const hasCoords = location.latitude !== null && location.longitude !== null;

  const [weatherForecast, localEvents] = await Promise.all([
    hasCoords && params.openWeatherApiKey
      ? fetchWeatherForecast({
          apiKey: params.openWeatherApiKey,
          lat: Number(location.latitude),
          lon: Number(location.longitude),
          days: maxHorizonDays,
        }).catch(() => [])
      : Promise.resolve([]),
    hasCoords && params.ticketmasterApiKey
      ? fetchLocalEvents({
          apiKey: params.ticketmasterApiKey,
          lat: Number(location.latitude),
          lon: Number(location.longitude),
          radiusMiles: 10,
          startDate: now,
          endDate: horizonEnd,
        }).catch(() => [])
      : Promise.resolve([]),
  ]);

  const weatherFactor = computeWeatherFactor(weatherForecast);
  const forecasts: DemandForecastRow[] = [];
  const generatedAt = now;

  for (const horizon of horizons) {
    const days = HORIZON_DAYS[horizon];
    const forecastStart = now;
    const forecastEnd = daysAfter(now, days);

    const horizonEvents = localEvents.filter(
      (e) => e.start >= forecastStart && e.start <= forecastEnd,
    );
    const eventFactor = computeEventFactor(horizonEvents, days);

    for (const skuId of skuIds) {
      const windows = {
        d30: byWindow.d30.get(skuId) ?? 0,
        d60: byWindow.d60.get(skuId) ?? 0,
        d90: byWindow.d90.get(skuId) ?? 0,
      };

      const baselineDaily = blendBaseline(windows);
      if (baselineDaily <= 0) continue;

      const seasonalityFactor = computeSeasonalityFactor(windows);
      const signals: ForecastSignal = {
        weatherFactor,
        eventFactor,
        seasonalityFactor,
      };

      const combinedFactor = weatherFactor * eventFactor * seasonalityFactor;
      const dailyAverage = baselineDaily * combinedFactor;
      const projectedQuantity = dailyAverage * days;

      const confidenceBand = projectedQuantity * 0.2;
      const confidenceLow = Math.max(0, projectedQuantity - confidenceBand);
      const confidenceHigh = projectedQuantity + confidenceBand;

      forecasts.push({
        locationId: params.locationId,
        skuId,
        horizon,
        forecastStart,
        forecastEnd,
        projectedQuantity,
        dailyAverage,
        confidenceLow,
        confidenceHigh,
        baselineDailyAverage: baselineDaily,
        signals,
        generatedAt,
      });
    }
  }

  const validated = forecasts.map((f) => demandForecastRowSchema.parse(f));
  let rowsWritten = 0;

  for (const row of validated) {
    await db
      .insert(demandForecasts)
      .values({
        locationId: row.locationId,
        skuId: row.skuId,
        horizon: row.horizon,
        forecastStart: row.forecastStart,
        forecastEnd: row.forecastEnd,
        projectedQuantity: row.projectedQuantity.toString(),
        dailyAverage: row.dailyAverage.toString(),
        confidenceLow: row.confidenceLow.toString(),
        confidenceHigh: row.confidenceHigh.toString(),
        baselineDailyAverage: row.baselineDailyAverage.toString(),
        weatherFactor: row.signals.weatherFactor.toString(),
        eventFactor: row.signals.eventFactor.toString(),
        seasonalityFactor: row.signals.seasonalityFactor.toString(),
        generatedAt: row.generatedAt,
      })
      .onConflictDoUpdate({
        target: [
          demandForecasts.locationId,
          demandForecasts.skuId,
          demandForecasts.horizon,
          demandForecasts.forecastStart,
        ],
        set: {
          forecastEnd: row.forecastEnd,
          projectedQuantity: row.projectedQuantity.toString(),
          dailyAverage: row.dailyAverage.toString(),
          confidenceLow: row.confidenceLow.toString(),
          confidenceHigh: row.confidenceHigh.toString(),
          baselineDailyAverage: row.baselineDailyAverage.toString(),
          weatherFactor: row.signals.weatherFactor.toString(),
          eventFactor: row.signals.eventFactor.toString(),
          seasonalityFactor: row.signals.seasonalityFactor.toString(),
          generatedAt: row.generatedAt,
        },
      });
    rowsWritten++;
  }

  return { rowsWritten, forecasts: validated };
}

function daysBefore(date: Date, days: number): Date {
  return new Date(date.getTime() - days * 86_400_000);
}

function daysAfter(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

function toMap(rows: { skuId: string; dailyAverage: number }[]): Map<string, number> {
  return new Map(rows.map((r) => [r.skuId, r.dailyAverage]));
}
