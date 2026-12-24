import type { RawOrder } from '@/lib/tourOptimizer';

export interface GeoPoint { lat: number; lon: number }

export const BASE = {
  label: '12526 Berlin-Bohnsdorf',
  postalCode: '12526',
  city: 'Berlin-Bohnsdorf',
  point: { lat: 52.3935, lon: 13.5555 } as GeoPoint,
};

export const PLANNER_RULES = {
  maxConnectionTransferMin: 120,
  handoverBufferMin: 30,
  longDistanceThresholdKm: 100,
  longDistanceEurPerKm: 0.18,
  roadFactor: 1.3,
  vehicleSpeedKmh: 75,
  regionalSpeedKmh: 45,
  regionalOverheadMin: 15,
  longDistanceSpeedKmh: 90,
  longDistanceOverheadMin: 30,
  maxTourHours: 168,
  maxChainLength: 3,
  maxResults: 40,
};

export type StepKind = 'hin' | 'auftrag' | 'transfer' | 'rueck' | 'warten';
export type TravelMode = 'Nahverkehr' | 'Fernverkehr' | 'Überführung' | 'Wartezeit';

export interface TourStep {
  kind: StepKind;
  mode: TravelMode;
  label: string;
  start: string;
  end: string;
  km: number;
  costEur: number;
  order?: RawOrder;
}

export interface ChainTour {
  tempId: string;
  title: string;
  orders: RawOrder[];
  steps: TourStep[];
  revenueEur: number;
  ticketCostEur: number;
  netProfitEur: number;
  durationHours: number;
  hourlyWageEur: number;
  vehicleKm: number;
  transitKm: number;
  startsAt: string;
  endsAt: string;
}

function field(o: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const v = o?.[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  return '';
}

export function normalizeCountry(country: string | null | undefined, postalCode: string): string {
  const c = (country || '').trim().toLowerCase();
  if (['ch', 'che', 'schweiz', 'switzerland', 'suisse', 'svizzera'].includes(c)) return 'CH';
  if (['at', 'aut', 'österreich', 'oesterreich', 'austria'].includes(c)) return 'AT';
  if (['de', 'deu', 'deutschland', 'germany'].includes(c)) return 'DE';
  if (/^[a-z]{2}$/.test(c)) return c.toUpperCase();
  return /^\d{4}$/.test(postalCode.trim()) ? 'CH' : 'DE';
}

export function geoKey(country: string | null | undefined, postalCode: string | null | undefined): string | null {
  const plz = (postalCode || '').trim().replace(/\s+/g, '');
  if (!/^\d{4,5}$/.test(plz) || /^0+$/.test(plz)) return null;
  return `${normalizeCountry(country, plz)}-${plz}`;
}

function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

interface Transit { km: number; minutes: number; costEur: number; mode: TravelMode }

export function estimateTransit(a: GeoPoint, b: GeoPoint): Transit {
  const r = PLANNER_RULES;
  const km = haversineKm(a, b) * r.roadFactor;
  if (km < 3) return { km, minutes: 15, costEur: 0, mode: 'Nahverkehr' };
  if (km <= r.longDistanceThresholdKm) {
    return { km, minutes: r.regionalOverheadMin + (km / r.regionalSpeedKmh) * 60, costEur: 0, mode: 'Nahverkehr' };
  }
  return {
    km,
    minutes: r.longDistanceOverheadMin + (km / r.longDistanceSpeedKmh) * 60,
    costEur: km * r.longDistanceEurPerKm,
    mode: 'Fernverkehr',
  };
}

interface GeoOrder {
  order: RawOrder;
  pickup: GeoPoint;
  delivery: GeoPoint;
  driveKm: number;
  driveMin: number;
  pPlz: string;
  pCity: string;
  dPlz: string;
  dCity: string;
  pStart: string;
  dEnd: string;
  rev: number;
}

const MIN = 60_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
const iso = (t: number) => new Date(t).toISOString();

function parseTime(val: string, fallback: number): number {
  if (!val) return fallback;
  const t = new Date(val).getTime();
  return Number.isNaN(t) ? fallback : t;
}

function scheduleChain(chain: GeoOrder[]): ChainTour | null {
  const r = PLANNER_RULES;
  const steps: TourStep[] = [];
  let ticket = 0;
  let transitKm = 0;
  let vehicleKm = 0;

  const defaultStart = Date.now() + 60 * MIN;
  const firstPickupAt = parseTime(chain[0].pStart, defaultStart);

  const hin = estimateTransit(BASE.point, chain[0].pickup);
  const tourStart = firstPickupAt - hin.minutes * MIN;
  steps.push({ kind: 'hin', mode: hin.mode, label: `${BASE.label} → ${chain[0].pPlz} ${chain[0].pCity}`, start: iso(tourStart), end: iso(firstPickupAt), km: round2(hin.km), costEur: round2(hin.costEur) });
  ticket += hin.costEur;
  transitKm += hin.km;

  let clock = firstPickupAt;
  for (let i = 0; i < chain.length; i++) {
    const g = chain[i];
    const earliest = parseTime(g.pStart, clock);
    if (clock < earliest) {
      if (earliest - clock > 24 * 60 * MIN) return null;
      steps.push({ kind: 'warten', mode: 'Wartezeit', label: `Warten in ${g.pCity} bis Abholfenster`, start: iso(clock), end: iso(earliest), km: 0, costEur: 0 });
      clock = earliest;
    }

    const driveStart = clock + r.handoverBufferMin * MIN;
    const driveEnd = driveStart + g.driveMin * MIN;
    const deadline = g.dEnd ? new Date(g.dEnd).getTime() : Number.NaN;
    if (!Number.isNaN(deadline) && deadline > earliest && driveEnd > deadline + 240 * MIN) return null;

    const raw = g.order as unknown as Record<string, unknown>;
    const make = field(raw, 'vehicle_make', 'Marke', 'Fahrzeugmarke');
    const model = field(raw, 'vehicle_model', 'Modell', 'Fahrzeugmodell');
    const vehicle = [make, model].filter(Boolean).join(' ');
    steps.push({
      kind: 'auftrag',
      mode: 'Überführung',
      label: `Auftrag ${i + 1}${vehicle ? ` (${vehicle})` : ''}: ${g.pPlz} ${g.pCity} → ${g.dPlz} ${g.dCity}`,
      start: iso(clock),
      end: iso(driveEnd + r.handoverBufferMin * MIN),
      km: round2(g.driveKm),
      costEur: 0,
      order: g.order,
    });
    vehicleKm += g.driveKm;
    clock = driveEnd + r.handoverBufferMin * MIN;

    const next = chain[i + 1];
    if (next) {
      const t = estimateTransit(g.delivery, next.pickup);
      if (t.minutes > r.maxConnectionTransferMin) return null;
      steps.push({ kind: 'transfer', mode: t.mode, label: `Transfer ${g.dCity} → ${next.pCity}`, start: iso(clock), end: iso(clock + t.minutes * MIN), km: round2(t.km), costEur: round2(t.costEur) });
      ticket += t.costEur;
      transitKm += t.km;
      clock += t.minutes * MIN;
    }
  }

  const last = chain[chain.length - 1];
  const rueck = estimateTransit(last.delivery, BASE.point);
  const tourEnd = clock + rueck.minutes * MIN;
  steps.push({ kind: 'rueck', mode: rueck.mode, label: `${last.dPlz} ${last.dCity} → ${BASE.label}`, start: iso(clock), end: iso(tourEnd), km: round2(rueck.km), costEur: round2(rueck.costEur) });
  ticket += rueck.costEur;
  transitKm += rueck.km;

  const hours = Math.max(0.5, (tourEnd - tourStart) / (60 * MIN));
  const revenue = chain.reduce((s, g) => s + g.rev, 0);
  const profit = revenue - ticket;
  const prefix = chain.length > 1 ? `${chain.length}er-Kette` : 'Einzelfahrt';
  const route = [chain[0].pCity, ...chain.map(g => g.dCity)].join(' → ');

  return {
    tempId: chain.map(g => g.order.id).join('_'),
    title: `${prefix}: ${route}`,
    orders: chain.map(g => g.order),
    steps,
    revenueEur: round2(revenue),
    ticketCostEur: round2(ticket),
    netProfitEur: round2(profit),
    durationHours: round2(hours),
    hourlyWageEur: round2(profit / hours),
    vehicleKm: Math.round(vehicleKm),
    transitKm: Math.round(transitKm),
    startsAt: iso(tourStart),
    endsAt: iso(tourEnd),
  };
}

export interface PlanResult { tours: ChainTour[]; skippedOrders: RawOrder[] }

export function planTourChains(orders: RawOrder[], coords: Record<string, GeoPoint>): PlanResult {
  const r = PLANNER_RULES;
  const skippedOrders: RawOrder[] = [];
  const geo: GeoOrder[] = [];

  for (const order of orders) {
    const raw = order as unknown as Record<string, unknown>;
    const pCountry = field(raw, 'pickup_country', 'Abholland') || 'DE';
    const dCountry = field(raw, 'delivery_country', 'Lieferland') || 'DE';
    const pPlz = field(raw, 'pickup_postal_code', 'Abholpostleitzahl', 'Abhol-PLZ');
    const dPlz = field(raw, 'delivery_postal_code', 'Lieferpostleitzahl', 'Liefer-PLZ');
    const pCity = field(raw, 'pickup_city', 'Abholort', 'Abholstadt');
    const dCity = field(raw, 'delivery_city', 'Lieferort', 'Lieferstadt', 'Zielort');
    const pStart = field(raw, 'pickup_window_start', 'Abholzeit', 'Abholung');
    const dEnd = field(raw, 'delivery_window_end', 'Lieferzeit', 'Lieferung');
    const dist = Number(field(raw, 'distance_km', 'Entfernung', 'Kilometer') || 0);
    const rev = Number(field(raw, 'revenue_eur', 'Umsatz', 'Preis', 'original_price') || 0);

    const pk = geoKey(pCountry, pPlz);
    const dk = geoKey(dCountry, dPlz);
    const pickup = pk ? coords[pk] : undefined;
    const delivery = dk ? coords[dk] : undefined;
    if (!pickup || !delivery) { skippedOrders.push(order); continue; }
    const driveKm = dist > 0 ? dist : haversineKm(pickup, delivery) * r.roadFactor;
    geo.push({ order, pickup, delivery, driveKm, driveMin: (driveKm / r.vehicleSpeedKmh) * 60, pPlz, pCity, dPlz, dCity, pStart, dEnd, rev });
  }

  const tours: ChainTour[] = [];
  const extend = (chain: GeoOrder[]) => {
    const tour = scheduleChain(chain);
    if (!tour) return;
    tours.push(tour);
    if (chain.length >= r.maxChainLength) return;
    for (const next of geo) {
      if (chain.includes(next)) continue;
      extend([...chain, next]);
    }
  };
  for (const g of geo) extend([g]);

  tours.sort((a, b) => b.hourlyWageEur - a.hourlyWageEur);
  return { tours: tours.slice(0, r.maxResults), skippedOrders };
}

