import { OpenWeatherClient, type DailyForecast } from '../../integrations/openweather/client';

export async function fetchWeatherForecast(params: {
  apiKey: string;
  lat: number;
  lon: number;
  days: number;
}): Promise<DailyForecast[]> {
  const client = new OpenWeatherClient(params.apiKey);
  return client.getDailyForecast({ lat: params.lat, lon: params.lon, days: params.days });
}

export function computeWeatherFactor(forecast: DailyForecast[]): number {
  if (forecast.length === 0) return 1;

  let sum = 0;
  for (const day of forecast) {
    let factor = 1;

    if (day.tempC >= 24) factor += 0.1;
    else if (day.tempC >= 18) factor += 0.05;
    else if (day.tempC <= 5) factor -= 0.08;

    if (day.precipMm >= 10) factor -= 0.1;
    else if (day.precipMm >= 3) factor -= 0.04;

    if (day.weatherMain === 'Thunderstorm' || day.weatherMain === 'Snow') factor -= 0.1;

    sum += Math.max(factor, 0.6);
  }

  return sum / forecast.length;
}
