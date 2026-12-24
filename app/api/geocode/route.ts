import { NextResponse } from 'next/server';

type Point = { lat: number; lon: number };

const cache = new Map<string, Point | null>();
const KEY_PATTERN = /^[A-Z]{2}-\d{4,5}$/;
const MAX_KEYS = 200;

async function lookup(key: string): Promise<Point | null> {
  if (cache.has(key)) return cache.get(key) ?? null;
  const [country, plz] = key.split('-');
  try {
    const res = await fetch(`https://api.zippopotam.us/${country.toLowerCase()}/${plz}`, {
      next: { revalidate: 60 * 60 * 24 * 30 },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      if (res.status === 404) cache.set(key, null);
      return null;
    }
    const data = await res.json();
    const place = data?.places?.[0];
    const point = place ? { lat: Number(place.latitude), lon: Number(place.longitude) } : null;
    const valid = point && Number.isFinite(point.lat) && Number.isFinite(point.lon) ? point : null;
    cache.set(key, valid);
    return valid;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('keys') || '';
  const keys = [...new Set(raw.split(',').map(k => k.trim().toUpperCase()).filter(k => KEY_PATTERN.test(k)))].slice(0, MAX_KEYS);

  const result: Record<string, Point> = {};
  for (let i = 0; i < keys.length; i += 10) {
    const batch = keys.slice(i, i + 10);
    const points = await Promise.all(batch.map(lookup));
    batch.forEach((k, idx) => { const p = points[idx]; if (p) result[k] = p; });
  }
  return NextResponse.json({ coords: result });
}
