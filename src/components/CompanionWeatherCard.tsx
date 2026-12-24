import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  MapPin,
  RefreshCw,
  Sun,
  Sunrise,
  Sunset,
  Wind,
} from 'lucide-react';
import type { CompanionWeatherSnapshot, WeatherForecastDay } from '../types.ts';

function WeatherIcon({
  icon,
  className = 'h-5 w-5',
}: {
  icon: WeatherForecastDay['icon'];
  className?: string;
}) {
  switch (icon) {
    case 'sun':
      return <Sun className={`${className} text-amber-300`} />;
    case 'cloud-sun':
      return <CloudSun className={`${className} text-pink-200`} />;
    case 'fog':
      return <CloudFog className={`${className} text-zinc-300`} />;
    case 'rain':
      return <CloudRain className={`${className} text-sky-300`} />;
    case 'storm':
      return <CloudLightning className={`${className} text-purple-300`} />;
    case 'snow':
      return <CloudSnow className={`${className} text-cyan-200`} />;
    default:
      return <Cloud className={`${className} text-zinc-300`} />;
  }
}

interface CompanionWeatherCardProps {
  weather: CompanionWeatherSnapshot;
  locationChanged?: boolean;
  previousCity?: string;
  compact?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export function CompanionWeatherCard({
  weather,
  locationChanged,
  previousCity,
  compact = false,
  onRefresh,
  refreshing = false,
}: CompanionWeatherCardProps) {
  if (!weather.ok) {
    return (
      <div className="rounded-2xl border border-[#F472B6]/20 bg-[#1a1821] p-3.5 text-xs text-[#A1A1AA]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white">
            <MapPin className="h-3.5 w-3.5 text-[#F472B6]" />
            <span className="font-medium">{weather.city}</span>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="flex items-center gap-1 rounded-lg bg-[#29262F] px-2 py-1 text-[10px] text-[#F472B6] hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Retry</span>
            </button>
          )}
        </div>
        <p className="mt-1.5 text-[11px] text-amber-300/90">
          {weather.error || 'Live weather is temporarily unavailable right now.'}
        </p>
      </div>
    );
  }

  const placeLabel = [weather.city, weather.state, weather.country].filter(Boolean).join(', ');

  return (
    <div className="overflow-hidden rounded-2xl border border-[#F472B6]/25 bg-gradient-to-br from-[#231e2c] via-[#1a1821] to-[#141419] p-3.5 text-white shadow-sm">
      {locationChanged && (
        <div className="mb-2.5 flex items-center gap-1.5 rounded-lg bg-[#F472B6]/15 px-2.5 py-1 text-[10px] font-medium text-[#F472B6]">
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="truncate">
            Character location updated{previousCity ? `: ${previousCity} → ${weather.city}` : ` to ${weather.city}`}
          </span>
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#F472B6]" />
            <h4 className="truncate text-sm font-semibold text-white">{weather.city}</h4>
          </div>
          <p className="truncate text-[10px] text-[#A1A1AA]">
            {placeLabel}
          </p>
          <p className="mt-0.5 text-[10px] text-pink-200/80">
            {weather.localDate} · {weather.localTime} · {weather.season}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <WeatherIcon icon={weather.icon} className="h-7 w-7" />
          <div className="text-right">
            <div className="font-display text-xl font-semibold leading-none tabular-nums text-white">
              {Math.round(weather.temperature)}°C
            </div>
            <div className="mt-0.5 text-[10px] text-[#A1A1AA]">
              Feels {Math.round(weather.feelsLike)}°
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-white/10 pt-2.5 text-[11px] text-zinc-200">
        <span className="font-medium text-pink-200">{weather.condition}</span>
        <span className="flex items-center gap-1 text-[#A1A1AA]">
          <Droplets className="h-3 w-3 text-sky-300" />
          {weather.humidity}%
        </span>
        <span className="flex items-center gap-1 text-[#A1A1AA]">
          <Wind className="h-3 w-3 text-pink-300" />
          {weather.windSpeed} km/h
        </span>
        {weather.rainProbability !== null && (
          <span className="flex items-center gap-1 text-[#A1A1AA]">
            <CloudRain className="h-3 w-3 text-sky-300" />
            {weather.rainProbability}% rain
          </span>
        )}
        {!compact && weather.sunrise && (
          <span className="flex items-center gap-1 text-[#A1A1AA]">
            <Sunrise className="h-3 w-3 text-amber-300" />
            {weather.sunrise}
          </span>
        )}
        {!compact && weather.sunset && (
          <span className="flex items-center gap-1 text-[#A1A1AA]">
            <Sunset className="h-3 w-3 text-orange-300" />
            {weather.sunset}
          </span>
        )}
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="ml-auto flex items-center gap-1 rounded-lg bg-[#29262F] px-2 py-0.5 text-[10px] text-[#F472B6] hover:bg-white/10 disabled:opacity-50"
            title="Refresh live weather"
          >
            <RefreshCw className={`h-2.5 w-2.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        )}
      </div>

      {weather.forecast.length > 0 && (
        <div className={`mt-2.5 grid gap-1.5 border-t border-white/10 pt-2.5 ${compact ? 'grid-cols-3' : 'grid-cols-5'}`}>
          {weather.forecast.slice(0, compact ? 3 : 5).map((day) => (
            <div
              key={day.date}
              className="flex flex-col items-center rounded-xl bg-[#141419]/80 px-1.5 py-2 text-center"
            >
              <span className="text-[10px] font-medium text-[#A1A1AA]">{day.dayLabel}</span>
              <WeatherIcon icon={day.icon} className="my-1 h-4 w-4" />
              <span className="text-[10px] font-semibold tabular-nums text-white">
                {day.tempMax}° <span className="font-normal text-[#A1A1AA]">{day.tempMin}°</span>
              </span>
              {day.rainProbability !== null && day.rainProbability > 0 && (
                <span className="mt-0.5 text-[9px] text-sky-300 tabular-nums">{day.rainProbability}%</span>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between text-[9px] text-[#A1A1AA]/80">
        <span>Live data via Open-Meteo{weather.cached ? ' · cached' : ''}</span>
        <span>Updated {new Date(weather.retrievedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </div>
  );
}
