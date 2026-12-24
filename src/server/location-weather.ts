import type { CompanionWeatherSnapshot, LocationSearchResult, WeatherForecastDay } from '../types.ts';

const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const GEO_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const weatherCache = new Map<string, CacheEntry<CompanionWeatherSnapshot>>();
const geoCache = new Map<string, CacheEntry<LocationSearchResult[]>>();

function weatherKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

export function clearWeatherCacheForLocation(lat?: number | null, lon?: number | null): void {
  if (typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)) {
    weatherCache.delete(weatherKey(lat, lon));
  } else {
    weatherCache.clear();
  }
}

export function wmoCodeToCondition(
  code: number,
  isDay = true
): { condition: string; icon: WeatherForecastDay['icon'] } {
  if (code === 0) return { condition: isDay ? 'Clear sky' : 'Clear night', icon: 'sun' };
  if (code === 1) return { condition: isDay ? 'Mainly clear' : 'Mostly clear', icon: 'sun' };
  if (code === 2) return { condition: 'Partly cloudy', icon: 'cloud-sun' };
  if (code === 3) return { condition: 'Overcast', icon: 'cloud' };
  if (code === 45 || code === 48) return { condition: 'Foggy / misty', icon: 'fog' };
  if (code >= 51 && code <= 55) return { condition: 'Light drizzle', icon: 'rain' };
  if (code === 56 || code === 57) return { condition: 'Freezing drizzle', icon: 'rain' };
  if (code === 61) return { condition: 'Light rain', icon: 'rain' };
  if (code === 63) return { condition: 'Moderate rain', icon: 'rain' };
  if (code === 65) return { condition: 'Heavy rain', icon: 'rain' };
  if (code === 66 || code === 67) return { condition: 'Freezing rain', icon: 'rain' };
  if (code >= 71 && code <= 77) return { condition: 'Snowfall', icon: 'snow' };
  if (code === 80) return { condition: 'Light rain showers', icon: 'rain' };
  if (code === 81) return { condition: 'Moderate rain showers', icon: 'rain' };
  if (code === 82) return { condition: 'Heavy rain showers', icon: 'rain' };
  if (code === 85 || code === 86) return { condition: 'Snow showers', icon: 'snow' };
  if (code === 95) return { condition: 'Thunderstorm', icon: 'storm' };
  if (code === 96 || code === 99) return { condition: 'Thunderstorm with hail', icon: 'storm' };
  return { condition: 'Mild conditions', icon: 'cloud-sun' };
}

export function getLocalDateTimeAndSeason(timezone: string, latitude: number): {
  localDate: string;
  localTime: string;
  season: string;
} {
  let safeTz = 'Asia/Kolkata';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    safeTz = timezone;
  } catch {
    safeTz = 'Asia/Kolkata';
  }
  const now = new Date();
  const localDate = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now);
  const localTime = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  const monthNum = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: safeTz, month: 'numeric' }).format(now)
  );

  // Tropical South Asia / Northern vs Southern hemisphere seasonal note
  const isIndiaRegion = latitude >= 6 && latitude <= 36;
  let season = 'Mild';
  if (isIndiaRegion) {
    if (monthNum >= 3 && monthNum <= 5) season = 'Summer';
    else if (monthNum >= 6 && monthNum <= 9) season = 'Southwest Monsoon';
    else if (monthNum >= 10 && monthNum <= 11) season = 'Northeast Monsoon / Post-monsoon';
    else season = 'Winter / Cool season';
  } else if (latitude >= 0) {
    if (monthNum >= 3 && monthNum <= 5) season = 'Spring';
    else if (monthNum >= 6 && monthNum <= 8) season = 'Summer';
    else if (monthNum >= 9 && monthNum <= 11) season = 'Autumn';
    else season = 'Winter';
  } else {
    if (monthNum >= 3 && monthNum <= 5) season = 'Autumn';
    else if (monthNum >= 6 && monthNum <= 8) season = 'Winter';
    else if (monthNum >= 9 && monthNum <= 11) season = 'Spring';
    else season = 'Summer';
  }

  return { localDate, localTime, season };
}

function formatClockFromIso(iso: string | undefined): string | null {
  if (!iso) return null;
  const match = iso.match(/T(\d{2}):(\d{2})/);
  if (!match) return iso;
  let hh = Number(match[1]);
  const mm = match[2];
  const suffix = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12 || 12;
  return `${hh}:${mm} ${suffix}`;
}

function formatDayLabel(dateIso: string, idx: number): string {
  if (idx === 0) return 'Today';
  if (idx === 1) return 'Tomorrow';
  const parsed = new Date(`${dateIso}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(parsed);
}

/**
 * Search real cities/places worldwide via Open-Meteo Geocoding API (no API key required).
 */
export async function searchLocations(query: string): Promise<LocationSearchResult[]> {
  const cleaned = query.trim().replace(/\s+/g, ' ').slice(0, 80);
  if (cleaned.length < 2) return [];

  const cacheKey = cleaned.toLowerCase();
  const cached = geoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  // Normalize common Tamil Nadu / India shorthand names for better geocoding hits
  const aliasMap: Record<string, string> = {
    ooty: 'Udhagamandalam',
    kovai: 'Coimbatore',
    cbe: 'Coimbatore',
    madras: 'Chennai',
    trichy: 'Tiruchirappalli',
    pondy: 'Puducherry',
    pondicherry: 'Puducherry',
    kodai: 'Kodaikanal',
    vizag: 'Visakhapatnam',
    bangalore: 'Bengaluru',
  };
  const lookup = aliasMap[cacheKey] || cleaned;

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(lookup)}&count=8&language=en&format=json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) {
    throw new Error(`Location lookup returned HTTP ${res.status}.`);
  }
  const data = (await res.json()) as {
    results?: Array<{
      name: string;
      admin1?: string;
      country?: string;
      latitude: number;
      longitude: number;
      timezone?: string;
    }>;
  };
  const results: LocationSearchResult[] = (data.results ?? []).map((item) => {
    const city = item.name;
    const state = item.admin1 || '';
    const country = item.country || '';
    const displayName = [city, state, country].filter(Boolean).join(', ');
    return {
      name: cleaned.length <= 20 && aliasMap[cacheKey] ? `${city} (${cleaned})` : city,
      city,
      state,
      country,
      latitude: item.latitude,
      longitude: item.longitude,
      timezone: item.timezone || 'UTC',
      displayName,
    };
  });

  geoCache.set(cacheKey, { value: results, expiresAt: Date.now() + GEO_CACHE_TTL_MS });
  return results;
}

/**
 * Reverse geocode GPS coordinates to city/state/country/timezone using BigDataCloud
 * (free, CORS-friendly, no key) with Open-Meteo timezone resolution.
 */
export async function reverseGeocodeLocation(
  latitude: number,
  longitude: number
): Promise<LocationSearchResult> {
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw new Error('Invalid latitude or longitude.');
  }

  let city = '';
  let state = '';
  let country = '';
  let timezone = 'Asia/Kolkata';

  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=en`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (res.ok) {
      const data = (await res.json()) as {
        city?: string;
        locality?: string;
        principalSubdivision?: string;
        countryName?: string;
      };
      city = data.city || data.locality || '';
      state = data.principalSubdivision || '';
      country = data.countryName || '';
    }
  } catch {
    // Fallback below uses coordinates + Open-Meteo timezone
  }

  try {
    const tzRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m&timezone=auto&forecast_days=1`,
      { signal: AbortSignal.timeout(6_000) }
    );
    if (tzRes.ok) {
      const tzData = (await tzRes.json()) as { timezone?: string };
      if (tzData.timezone) timezone = tzData.timezone;
    }
  } catch {
    // Keep fallback timezone
  }

  if (!city) {
    city = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
  }

  return {
    name: city,
    city,
    state,
    country,
    latitude: lat,
    longitude: lon,
    timezone,
    displayName: [city, state, country].filter(Boolean).join(', '),
  };
}

/**
 * Fetch real live weather from Open-Meteo (10-minute cache per rounded lat/lon).
 * Never fabricates temperatures or conditions on failure.
 */
export async function getWeatherForLocation(params: {
  latitude?: number | null;
  longitude?: number | null;
  city: string;
  state?: string;
  country?: string;
  timezone?: string;
  forceRefresh?: boolean;
}): Promise<CompanionWeatherSnapshot> {
  let lat = params.latitude;
  let lon = params.longitude;
  let city = params.city.trim();
  let state = params.state?.trim() || '';
  let country = params.country?.trim() || '';
  let timezone = params.timezone?.trim() || 'Asia/Kolkata';

  if (!city && (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon))) {
    return {
      ok: false,
      city: '',
      state,
      country,
      latitude: 0,
      longitude: 0,
      timezone,
      ...getLocalDateTimeAndSeason(timezone, 11),
      temperature: 0,
      feelsLike: 0,
      weatherCode: -1,
      condition: 'Unavailable',
      icon: 'cloud',
      humidity: 0,
      windSpeed: 0,
      precipitation: 0,
      rainProbability: null,
      isDay: true,
      sunrise: null,
      sunset: null,
      forecast: [],
      retrievedAt: new Date().toISOString(),
      error: 'No city configured for weather lookup.',
    };
  }

  try {
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      const matches = await searchLocations(city);
      if (matches.length === 0) {
        return {
          ok: false,
          city,
          state,
          country,
          latitude: 0,
          longitude: 0,
          timezone,
          ...getLocalDateTimeAndSeason(timezone, 11),
          temperature: 0,
          feelsLike: 0,
          weatherCode: -1,
          condition: 'Unavailable',
          icon: 'cloud',
          humidity: 0,
          windSpeed: 0,
          precipitation: 0,
          rainProbability: null,
          isDay: true,
          sunrise: null,
          sunset: null,
          forecast: [],
          retrievedAt: new Date().toISOString(),
          error: `Could not resolve coordinates for "${city}".`,
        };
      }
      lat = matches[0].latitude;
      lon = matches[0].longitude;
      city = matches[0].city;
      state = matches[0].state || state;
      country = matches[0].country || country;
      timezone = matches[0].timezone || timezone;
    }

    const key = weatherKey(lat, lon);
    if (!params.forceRefresh) {
      const cached = weatherCache.get(key);
      if (cached && cached.expiresAt > Date.now()) {
        const freshDt = getLocalDateTimeAndSeason(cached.value.timezone, cached.value.latitude);
        return {
          ...cached.value,
          city: city || cached.value.city,
          state: state || cached.value.state,
          country: country || cached.value.country,
          ...freshDt,
          cached: true,
        };
      }
    }

    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
      `&longitude=${encodeURIComponent(lon)}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m,is_day` +
      `&hourly=precipitation_probability` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset` +
      `&timezone=auto&forecast_days=5`;

    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) {
      throw new Error(`Weather service returned HTTP ${res.status}.`);
    }

    const data = (await res.json()) as {
      timezone?: string;
      current?: {
        time?: string;
        temperature_2m?: number;
        relative_humidity_2m?: number;
        apparent_temperature?: number;
        precipitation?: number;
        rain?: number;
        weather_code?: number;
        wind_speed_10m?: number;
        is_day?: number;
      };
      hourly?: {
        time?: string[];
        precipitation_probability?: Array<number | null>;
      };
      daily?: {
        time?: string[];
        weather_code?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: Array<number | null>;
        sunrise?: string[];
        sunset?: string[];
      };
    };

    const resolvedTz = data.timezone || timezone;
    const current = data.current;
    if (!current || typeof current.temperature_2m !== 'number') {
      throw new Error('Weather service returned incomplete current conditions.');
    }

    const isDay = current.is_day !== 0;
    const code = Number(current.weather_code ?? 0);
    const { condition, icon } = wmoCodeToCondition(code, isDay);

    // Match current hour rain probability from hourly array
    let rainProbability: number | null = null;
    if (current.time && data.hourly?.time && data.hourly?.precipitation_probability) {
      const hourPrefix = current.time.slice(0, 13);
      const idx = data.hourly.time.findIndex((t) => t.startsWith(hourPrefix));
      if (idx >= 0 && typeof data.hourly.precipitation_probability[idx] === 'number') {
        rainProbability = data.hourly.precipitation_probability[idx] as number;
      }
    }

    const dailyTimes = data.daily?.time ?? [];
    const forecast: WeatherForecastDay[] = dailyTimes.slice(0, 5).map((dateStr, idx) => {
      const dCode = Number(data.daily?.weather_code?.[idx] ?? 0);
      const mapped = wmoCodeToCondition(dCode, true);
      return {
        date: dateStr,
        dayLabel: formatDayLabel(dateStr, idx),
        weatherCode: dCode,
        condition: mapped.condition,
        icon: mapped.icon,
        tempMax: Math.round(data.daily?.temperature_2m_max?.[idx] ?? 0),
        tempMin: Math.round(data.daily?.temperature_2m_min?.[idx] ?? 0),
        rainProbability:
          typeof data.daily?.precipitation_probability_max?.[idx] === 'number'
            ? (data.daily.precipitation_probability_max[idx] as number)
            : null,
        sunrise: formatClockFromIso(data.daily?.sunrise?.[idx]),
        sunset: formatClockFromIso(data.daily?.sunset?.[idx]),
      };
    });

    if (rainProbability === null && forecast[0]?.rainProbability !== null && forecast[0]?.rainProbability !== undefined) {
      rainProbability = forecast[0].rainProbability;
    }

    const dt = getLocalDateTimeAndSeason(resolvedTz, lat);
    const snapshot: CompanionWeatherSnapshot = {
      ok: true,
      city,
      state,
      country,
      latitude: lat,
      longitude: lon,
      timezone: resolvedTz,
      ...dt,
      temperature: Math.round(current.temperature_2m * 10) / 10,
      feelsLike: Math.round((current.apparent_temperature ?? current.temperature_2m) * 10) / 10,
      weatherCode: code,
      condition,
      icon,
      humidity: Math.round(current.relative_humidity_2m ?? 0),
      windSpeed: Math.round((current.wind_speed_10m ?? 0) * 10) / 10,
      precipitation: Math.round((current.precipitation ?? current.rain ?? 0) * 10) / 10,
      rainProbability,
      isDay,
      sunrise: forecast[0]?.sunrise ?? null,
      sunset: forecast[0]?.sunset ?? null,
      forecast,
      retrievedAt: new Date().toISOString(),
      cached: false,
    };

    weatherCache.set(key, { value: snapshot, expiresAt: Date.now() + WEATHER_CACHE_TTL_MS });
    return snapshot;
  } catch (err) {
    return {
      ok: false,
      city,
      state,
      country,
      latitude: typeof lat === 'number' ? lat : 0,
      longitude: typeof lon === 'number' ? lon : 0,
      timezone,
      ...getLocalDateTimeAndSeason(timezone, typeof lat === 'number' ? lat : 11),
      temperature: 0,
      feelsLike: 0,
      weatherCode: -1,
      condition: 'Unavailable',
      icon: 'cloud',
      humidity: 0,
      windSpeed: 0,
      precipitation: 0,
      rainProbability: null,
      isDay: true,
      sunrise: null,
      sunset: null,
      forecast: [],
      retrievedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'Live weather service is temporarily unavailable.',
    };
  }
}

export function getCachedWeatherSnapshot(
  lat?: number | null,
  lon?: number | null
): CompanionWeatherSnapshot | null {
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  const entry = weatherCache.get(weatherKey(lat, lon));
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return {
    ...entry.value,
    ...getLocalDateTimeAndSeason(entry.value.timezone, entry.value.latitude),
    cached: true,
  };
}

/**
 * Formats verified real-time environmental context for the companion system prompt.
 */
export function buildLocationWeatherPromptBlock(params: {
  hometown: string;
  currentCity: string;
  state?: string;
  country?: string;
  timezone: string;
  latitude?: number | null;
  weather?: CompanionWeatherSnapshot | null;
}): string {
  const lat = typeof params.latitude === 'number' ? params.latitude : 11;
  const dt = getLocalDateTimeAndSeason(params.timezone, lat);
  const fullLoc = [params.currentCity, params.state, params.country].filter(Boolean).join(', ');
  const lines = [
    `CURRENT FICTIONAL CHARACTER LOCATION & ENVIRONMENT (keep strictly separate from hometown "${params.hometown}" and from the user's real-life location):`,
    `- Character's hometown: ${params.hometown}`,
    `- Character's current location: ${fullLoc || params.currentCity}`,
    `- Local date & time there: ${dt.localDate}, ${dt.localTime} (${params.timezone})`,
    `- Current season: ${dt.season}`,
  ];

  if (params.weather?.ok) {
    const w = params.weather;
    lines.push(
      `- Verified live weather (Open-Meteo, retrieved ${w.retrievedAt}): ${w.temperature}°C (feels like ${w.feelsLike}°C), ${w.condition}, humidity ${w.humidity}%, wind ${w.windSpeed} km/h, precipitation ${w.precipitation} mm${w.rainProbability !== null ? `, rain probability ${w.rainProbability}%` : ''}.`
    );
    if (w.sunrise || w.sunset) {
      lines.push(`- Sunrise: ${w.sunrise ?? 'N/A'} | Sunset: ${w.sunset ?? 'N/A'}`);
    }
    if (w.forecast.length > 0) {
      lines.push(
        `- 5-day forecast: ${w.forecast
          .map((d) => `${d.dayLabel}: ${d.condition} ${d.tempMin}°-${d.tempMax}°C${d.rainProbability !== null ? ` (${d.rainProbability}% rain)` : ''}`)
          .join('; ')}`
      );
    }
    lines.push(
      `- When asked directly about weather/climate/rain/temperature, quote these exact live figures naturally in the user's language (Tamil, Tanglish, or English). In normal weather, do NOT force climate talk into unrelated conversations. Never invent different temperatures.`
    );
  } else if (params.weather && !params.weather.ok) {
    lines.push(
      `- Live weather check FAILED (${params.weather.error || 'service unavailable'}). Do NOT invent or guess a temperature or say whether it is definitely raining — honestly mention you couldn't check the live weather right now.`
    );
  } else {
    lines.push(
      `- Live weather was not fetched on this turn. Do NOT invent or guess live temperatures or rain conditions.`
    );
  }

  lines.push(
    `- Local awareness: Be naturally familiar with ${params.currentCity}'s famous places, regional food, local culture, festivals, and nearby tourist attractions. For time-sensitive events/festivals happening right now, rely only on verified web/weather info provided.`
  );

  return lines.join('\n');
}

/**
 * Detects explicit fictional character location changes in English, Tamil, or Tanglish.
 * e.g., "Nee ippo Ooty-la iruka", "Now you are in Chennai", "Move to Kodaikanal", "நீ இப்போ மதுரையில் இருக்க"
 */
export function detectLocationChangeIntent(prompt: string): { isChange: boolean; city: string | null } {
  const cleaned = prompt.trim();
  const patterns: RegExp[] = [
    // Tanglish: "nee ippo Ooty-la iruka" / "ippo nee Chennai la irukra" / "Ooty la iruka nee"
    /(?:nee|ne|ni)\s+(?:ippo|ipo|now)?\s*(?:at|in)?\s*([a-zA-Z][a-zA-Z\s]{1,35}?)(?:-|\s)+(?:la|le|il|l)\s+(?:iruka|irukka|irukra|irukkura|irukkinga|irukkey|irukke)\b/i,
    /(?:ippo|ipo)\s+(?:nee|ne|ni)\s+([a-zA-Z][a-zA-Z\s]{1,35}?)(?:-|\s)+(?:la|le|il|l)\s+(?:iruka|irukka|irukra|irukkura|irukkey|irukke)\b/i,
    // English: "now you are in Ooty", "you're in Chennai now", "set your location to Madurai", "move to Kodaikanal", "imagine you are in Goa"
    /(?:now\s+)?you(?:'re|\s+are|\s+r)\s+(?:currently\s+)?(?:in|at)\s+([a-zA-Z][a-zA-Z\s]{1,35}?)(?:\s+now|\s+right\s+now|[.!?,]|$)/i,
    /(?:move|travel|go|shift|change|set)(?:\s+your)?(?:\s+current)?(?:\s+location)?\s+to\s+([a-zA-Z][a-zA-Z\s]{1,35}?)(?:\s+now|[.!?,]|$)/i,
    /(?:imagine|pretend|assume)\s+(?:you(?:'re|\s+are)|nee)\s+(?:in|at)\s+([a-zA-Z][a-zA-Z\s]{1,35}?)(?:[.!?,]|$)/i,
    // Tamil: "நீ இப்போ ஊட்டியில் இருக்க" / "இப்போ நீ சென்னையில் இருக்க"
    /(?:நீ\s+இப்போ|இப்போ\s+நீ|நீ\s+தற்போது)\s+([\u0B80-\u0BFFa-zA-Z\s]{2,35}?)(?:யில்|இல்|ல)\s+(?:இருக்க|இருக்குற|இருக்காய்|இருக்கிறாய்)/,
  ];

  const stopWords = new Set([
    'home',
    'house',
    'room',
    'bed',
    'mood',
    'love',
    'mind',
    'heart',
    'veetla',
    'veetu',
    'office',
    'school',
    'college',
    'there',
    'here',
    'inga',
    'anga',
    'online',
    'chat',
    'sleep',
    'thoongu',
  ]);

  for (const re of patterns) {
    const match = cleaned.match(re);
    if (match?.[1]) {
      const candidate = match[1]
        .replace(/^(the|a|an|my|our|ippo|ipo|currently)\s+/i, '')
        .replace(/\s+(now|today|la|le|il|da|di|chellam|baby|dear)$/i, '')
        .trim();
      if (candidate.length >= 2 && !stopWords.has(candidate.toLowerCase())) {
        return { isChange: true, city: candidate };
      }
    }
  }
  return { isChange: false, city: null };
}

/**
 * Detects live weather / climate questions in English, Tamil, and Tanglish.
 */
export function detectWeatherIntent(prompt: string): boolean {
  const lower = prompt.toLowerCase();
  return /\b(weather|temperature|temp|climate|forecast|humidity|wind|rain|raining|rainy|sunny|hot|cold|cool|chilly|sunrise|sunset|mazhai|mazha|peiyutha|peyutha|peyyudha|peyyutha|veyil|kulir|kulira|pani|vaanilai|vanilai)\b/i.test(
    lower
  ) || /(மழை|வானிலை|வெயில்|குளிர்|பனி|வெப்பம்|பெய்யுதா|பெய்து)/.test(prompt);
}

/**
 * Detects local awareness questions (places, food, festivals, attractions).
 */
export function detectLocalPlaceIntent(prompt: string): boolean {
  const lower = prompt.toLowerCase();
  return /\b(famous place|famous food|tourist|visit|attractions?|festival|culture|special food|sapadu|saapadu|ooru|local|nearby|sightseeing|must visit|best place|enga polaam|enna special|what to eat|where to go)\b/i.test(
    lower
  ) || /(புகழ்பெற்ற|சுற்றுலா|திருவிழா|உணவு|சிறப்பு)/.test(prompt);
}
