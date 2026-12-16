/* ---------------------------------------------------------------------------
   lib/weather.ts — today's weather for the settled-in city, from a credible
   public source, with the source link the person can verify against.

   Open-Meteo (keyless, public API) by the city's own coordinates. The fetcher
   is injectable so the suite pins the request without network, same pattern
   as areas.ts / speech.ts. No key, no data: the caller then uses the polite
   chatbot fallback rather than guessing weather.
   --------------------------------------------------------------------------- */

export interface WeatherNow {
  city: string;
  temperatureC: number | null;
  condition: string;
  rainMm: number | null;
  windKmh: number | null;
  /** YYYY-MM-DD, the day this reading is for — "latest" means today. */
  asOf: string;
  sourceName: string;
  sourceUrl: string;
}

export const WEATHER_SOURCE_NAME = "Open-Meteo (open-meteo.com)";
export const WEATHER_SOURCE_URL = "https://open-meteo.com/";

let fetcherForTests: typeof fetch | null = null;
export function setWeatherFetcherForTests(f: typeof fetch | null): void {
  fetcherForTests = f;
}

const TIMEOUT_MS = 10_000;

/** Today's weather for a city, or null when no credible reading is available. */
export async function weatherForCity(cityName: string, lat: number, lng: number): Promise<WeatherNow | null> {
  try {
    const doFetch = fetcherForTests ?? fetch;
    const url =
      "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lng +
      "&current=temperature_2m,precipitation,wind_speed_10m,weather_code&timezone=auto";
    const res = await doFetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      current?: { time?: string; temperature_2m?: number; precipitation?: number; wind_speed_10m?: number; weather_code?: number };
    };
    const c = data.current;
    if (!c || c.temperature_2m === undefined) return null;
    return {
      city: cityName,
      temperatureC: Math.round(c.temperature_2m),
      condition: weatherCodeToText(c.weather_code ?? -1),
      rainMm: c.precipitation ?? null,
      windKmh: c.wind_speed_10m != null ? Math.round(c.wind_speed_10m) : null,
      asOf: (c.time ?? new Date().toISOString()).slice(0, 10),
      sourceName: WEATHER_SOURCE_NAME,
      sourceUrl: WEATHER_SOURCE_URL,
    };
  } catch {
    return null;
  }
}

function weatherCodeToText(code: number): string {
  if (code === 0) return "clear sky";
  if (code <= 3) return "partly cloudy";
  if (code <= 48) return "foggy";
  if (code <= 57) return "drizzle";
  if (code <= 67) return "rain";
  if (code <= 77) return "snow";
  if (code <= 82) return "rain showers";
  if (code <= 86) return "snow showers";
  if (code <= 95) return "thunderstorm";
  return "stormy";
}
