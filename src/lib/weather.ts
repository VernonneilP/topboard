import { httpGet } from "./tauri";
import type { WeatherData } from "./types";

interface Geo { lat: number; lon: number; name: string }

async function geocode(city: string): Promise<Geo> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`;
  const j = JSON.parse(await httpGet(url));
  const r = j.results?.[0];
  if (!r) throw new Error(`city not found: ${city}`);
  return { lat: r.latitude, lon: r.longitude, name: r.name };
}

export async function fetchWeather(city: string, units: "c" | "f", cached: WeatherData | null): Promise<WeatherData> {
  const geo: Geo =
    cached && cached.city.toLowerCase() === city.trim().toLowerCase()
      ? { lat: cached.lat, lon: cached.lon, name: cached.city }
      : await geocode(city.trim());
  const unit = units === "f" ? "&temperature_unit=fahrenheit&wind_speed_unit=mph" : "";
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}` +
    `&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto${unit}`;
  const j = JSON.parse(await httpGet(url));
  return {
    at: Date.now(),
    city: geo.name,
    lat: geo.lat,
    lon: geo.lon,
    temp: j.current.temperature_2m,
    feels: j.current.apparent_temperature,
    code: j.current.weather_code,
    isDay: j.current.is_day === 1,
    wind: j.current.wind_speed_10m,
    hi: j.daily.temperature_2m_max[0],
    lo: j.daily.temperature_2m_min[0],
    rain: j.daily.precipitation_probability_max?.[0] ?? 0,
  };
}

export type WxIcon = "sun" | "moon" | "cloud-sun" | "cloud-moon" | "cloud" | "fog" | "drizzle" | "rain" | "snow" | "storm";

export function wmo(code: number, isDay: boolean): { label: string; icon: WxIcon } {
  if (code === 0) return { label: "Clear", icon: isDay ? "sun" : "moon" };
  if (code <= 2) return { label: "Partly cloudy", icon: isDay ? "cloud-sun" : "cloud-moon" };
  if (code === 3) return { label: "Overcast", icon: "cloud" };
  if (code <= 48) return { label: "Fog", icon: "fog" };
  if (code <= 57) return { label: "Drizzle", icon: "drizzle" };
  if (code <= 67) return { label: "Rain", icon: "rain" };
  if (code <= 77) return { label: "Snow", icon: "snow" };
  if (code <= 82) return { label: "Showers", icon: "rain" };
  if (code <= 86) return { label: "Snow showers", icon: "snow" };
  return { label: "Thunderstorm", icon: "storm" };
}
