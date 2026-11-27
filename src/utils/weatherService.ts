import { DistrictData, WeatherSnapshot } from '../types/bhumi';

export const ESTIMATED_WEATHER_LABEL =
  'Estimated seasonal baseline — not a live forecast';
export const LIVE_WEATHER_LABEL = 'Live weather (Open-Meteo)';
export const UNAVAILABLE_WEATHER_LABEL = 'Weather unavailable';

function describeWmoCode(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code <= 3) return 'Partly Cloudy';
  if (code === 45 || code === 48) return 'Morning Fog / Mist';
  if (code >= 51 && code <= 57) return 'Light Drizzle';
  if (code >= 61 && code <= 65) return 'Monsoon Rain';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Fair Agricultural Weather';
}

export function buildUnavailableWeather(locationLabel: string): WeatherSnapshot {
  return {
    source: 'unavailable',
    sourceLabel: UNAVAILABLE_WEATHER_LABEL,
    locationLabel,
    lat: 0,
    lng: 0,
    temperatureC: 28,
    humidityPct: 55,
    rainfallMm: 0,
    windKph: null,
    condition: 'Live weather unavailable',
    weatherCode: -1,
    fetchedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    forecast: [],
  };
}

/**
 * Seasonal monthly baseline used ONLY when live Open-Meteo cannot be reached.
 * Never fabricates daily weather waves or fixed wind speeds.
 */
export function buildIllustrativeWeather(
  district: DistrictData | null | undefined,
  customLabel?: string
): WeatherSnapshot {
  if (!district || !district.monthlyRainfall || district.monthlyRainfall.length === 0) {
    return buildUnavailableWeather(customLabel ?? 'Selected Location');
  }

  const monthIdx = new Date().getMonth();
  const currentMonth = district.monthlyRainfall[monthIdx] ?? district.monthlyRainfall[6];
  const dailyRainAvg = Number((currentMonth.mm / 30).toFixed(1));
  const days = ['Today', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7'];

  const forecast = days.map((dayLabel, i) => ({
    date: `baseline+${i}`,
    dayLabel,
    tempMaxC: Number((currentMonth.tempC + 4).toFixed(1)),
    tempMinC: Number((currentMonth.tempC - 4).toFixed(1)),
    rainMm: dailyRainAvg,
    condition: 'Seasonal monthly avg (baseline)',
  }));

  return {
    source: 'illustrative-baseline',
    sourceLabel: ESTIMATED_WEATHER_LABEL,
    locationLabel: customLabel ?? district.name,
    lat: district.lat,
    lng: district.lng,
    temperatureC: currentMonth.tempC,
    humidityPct: district.avgHumidityPct,
    rainfallMm: dailyRainAvg,
    windKph: null,
    condition: `${currentMonth.month} seasonal average (~${currentMonth.mm} mm/mo)`,
    weatherCode: -1,
    fetchedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    forecast,
  };
}

export async function fetchOpenMeteoWeather(
  lat: number,
  lng: number,
  locationLabel: string,
  fallbackDistrict?: DistrictData | null
): Promise<WeatherSnapshot> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum` +
      `&timezone=Asia%2FKolkata&forecast_days=7`;

    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timeout);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    const current = data.current;
    const daily = data.daily;

    const forecast = (daily.time as string[]).map((dateStr: string, idx: number) => {
      const d = new Date(dateStr);
      const dayLabel =
        idx === 0
          ? 'Today'
          : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });
      return {
        date: dateStr,
        dayLabel,
        tempMaxC: Number(daily.temperature_2m_max[idx].toFixed(1)),
        tempMinC: Number(daily.temperature_2m_min[idx].toFixed(1)),
        rainMm: Number((daily.precipitation_sum[idx] ?? 0).toFixed(1)),
        condition: describeWmoCode(daily.weather_code[idx] ?? 0),
      };
    });

    return {
      source: 'live-open-meteo',
      sourceLabel: LIVE_WEATHER_LABEL,
      locationLabel,
      lat,
      lng,
      temperatureC: Number(current.temperature_2m.toFixed(1)),
      humidityPct: Math.round(current.relative_humidity_2m),
      rainfallMm: Number((current.precipitation ?? 0).toFixed(1)),
      windKph:
        typeof current.wind_speed_10m === 'number'
          ? Number(current.wind_speed_10m.toFixed(1))
          : null,
      condition: describeWmoCode(current.weather_code ?? 0),
      weatherCode: current.weather_code ?? 0,
      fetchedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      forecast,
    };
  } catch {
    window.clearTimeout(timeout);
    return buildIllustrativeWeather(fallbackDistrict, locationLabel);
  }
}

export async function geocodeLocationName(
  query: string
): Promise<{ name: string; lat: number; lng: number } | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      query
    )}&count=1&language=en&format=json`;
    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.results || data.results.length === 0) return null;
    const first = data.results[0];
    return {
      name: `${first.name}${first.admin1 ? `, ${first.admin1}` : ''}`,
      lat: first.latitude,
      lng: first.longitude,
    };
  } catch {
    window.clearTimeout(timeout);
    return null;
  }
}
