import { NextResponse } from 'next/server';

type Point = { lat: number; lon: number };

const cache = new Map<string, Point | null>([
  ['DE-12526', { lat: 52.3935, lon: 13.5555 }],
  ['DE-04109', { lat: 51.3397, lon: 12.3731 }],
]);
const KEY_PATTERN = /^[A-Z]{2}-\d{4,5}$/;
const MAX_KEYS = 200;

async function lookup(key: string): Promise<Point | null> {
  if (cache.has(key)) return cache.get(key) ?? null;
  const [country, plz] = key.split('-');

  try {
    const url = 'https://' + 'nominatim.openstreetmap.org/search?postalcode=' + encodeURIComponent(plz) + '&countrycodes=' + country.toLowerCase() + '&format=json&limit=1';
    const nomRes = await fetch(url, {
      headers: { 'User-Agent': 'QuattrocchiTourenplaner/1.0' },
      next: { revalidate: 60 * 60 * 24 * 30 },
      signal: AbortSignal.timeout(6000),
    });
    if (nomRes.ok) {
      const nomData = await nomRes.json();
      const first = nomData?.[0];
      if (first && Number.isFinite(Number(first.lat)) && Number.isFinite(Number(first.lon))) {
        const pt = { lat: Number(first.lat), lon: Number(first.lon) };
        cache.set(key, pt);
        return pt;
      }
    }
  } catch {
    // Fallback unten nutzen
  }

  try {
    const zipUrl =  'https://' + 'api.zippopotam.us/' + country.toLowerCase() + '/' + plz;
    const res = await fetch(zipUrl, {
      next: { revalidate: 60 * 60 * 24 * 30 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const place = data?.places?.[0];
    const point = place ? { lat: Number(place.latitude), lon: Number(place.longitude) } : null;
    const valid = point && Number.isFinite(point.lat) && Number.isFinite(point.lon) ? point : null;
    if (valid) cache.set(key, valid);
    return valid;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('keys') || '';
  const keys = [...new Set(raw.split(',').map(k => k.trim().toUpperCase()).filter(k => KEY_PATTERN.test(k)))].slice(0, MAX_KEYS);

  const result: Record<string, Point> = {};
  for (let i = 0; i < keys.length; i += 5) {
    const batch = keys.slice(i, i + 5);
    const points = await Promise.all(batch.map(lookup));
    batch.forEach((k, idx) => { const p = points[idx]; if (p) result[k] = p; });
  }
  return NextResponse.json({ coords: result });
}
