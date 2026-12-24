import type { RawOrder } from '@/lib/tourOptimizer';

export interface GeoPoint { lat: number; lon: number }

export const BASE = {
  label: '12526 Berlin-Bohnsdorf',
  postalCode: '12526',
  city: 'Berlin-Bohnsdorf',
  point: { lat: 52.3935, lon: 13.5555 } as GeoPoint,
};

export const PLANNER_RULES = {
  maxConnectionTransferMin: 60,
  handoverBufferMin: 30,
  longDistanceThresholdKm: 100,
  longDistanceEurPerKm: 0.18,
  roadFactor: 1.3,
  vehicleSpeedKmh: 75,
  regionalSpeedKmh: 45,
  regionalOverheadMin: 15,
  longDistanceSpeedKmh: 90,
  longDistanceOverheadMin: 30,
  maxTourHours: 72,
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

function field(o: any, ...keys: string[]): string {
  for (const k of keys) {
    if (o && o[k] !== undefined && o[k] !== null && String(o[k]).trim() !== '') {
      return String(o[k]).trim();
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

function scheduleChain(chain: GeoOrder[], reasons?: string[]): ChainTour | null {
  const r = PLANNER_RULES;
  const steps: TourStep[] = [];
  let ticket = 0;
  let transitKm = 0;
  let vehicleKm = 0;

  const firstPickupAt = new Date(chain[0].pStart).getTime();
  if (Number.isNaN(firstPickupAt)) {
    reasons?.push(`Ungültige Abholzeit: "${chain[0].pStart}"`);
    return null;
  }

  const hin = estimateTransit(BASE.point, chain[0].pickup);
  const tourStart = firstPickupAt - hin.minutes * MIN;
  steps.push({ kind: 'hin', mode: hin.mode, label: `${BASE.label} → ${chain[0].pPlz} ${chain[0].pCity}`, start: iso(tourStart), end: iso(firstPickupAt), km: round2(hin.km), costEur: round2(hin.costEur) });
  ticket += hin.costEur;
  transitKm += hin.km;

  let clock = firstPickupAt;
  for (let i = 0; i < chain.length; i++) {
    const g = chain[i];
    const earliest = new Date(g.pStart).getTime();
    if (Number.isNaN(earliest)) {
      reasons?.push(`Ungültige Abholzeit bei Auftrag ${i + 1}: "${g.pStart}"`);
      return null;
    }
    if (clock < earliest) {
      steps.push({ kind: 'warten', mode: 'Wartezeit', label: `Warten in ${g.pCity} bis Abholfenster`, start: iso(clock), end: iso(earliest), km: 0, costEur: 0 });
      clock = earliest;
    }

    const driveStart = clock + r.handoverBufferMin * MIN;
    const driveEnd = driveStart + g.driveMin * MIN;
    const deadline = g.dEnd ? new Date(g.dEnd).getTime() : Number.NaN;
    if (!Number.isNaN(deadline) && deadline > earliest && driveEnd > deadline + 180 * MIN) {
      reasons?.push(`Lieferzeit überschritten (${g.pCity} → ${g.dCity}): Ankunft ${new Date(driveEnd).toLocaleString('de-DE')} > Lieferzeit ${new Date(deadline).toLocaleString('de-DE')}`);
      return null;
    }

    const make = field(g.order, 'vehicle_make', 'Marke', 'Fahrzeugmarke');
    const model = field(g.order, 'vehicle_model', 'Modell', 'Fahrzeugmodell');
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
      if (t.minutes > r.maxConnectionTransferMin) {
        reasons?.push(`Anschluss zu lang (${Math.round(t.minutes)} min > ${r.maxConnectionTransferMin} min)`);
        return null;
      }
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

  const hours = (tourEnd - tourStart) / (60 * MIN);
  if (hours <= 0 || hours > r.maxTourHours) {
    reasons?.push(`Tour-Dauer ungültig: ${hours.toFixed(1)} Std. (max. ${r.maxTourHours} Std.)`);
    return null;
  }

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

export interface PlanResult { tours: ChainTour[]; skippedOrders: RawOrder[]; debugReasons?: string[] }

export function planTourChains(orders: RawOrder[], coords: Record<string, GeoPoint>): PlanResult {
  const r = PLANNER_RULES;
  const skippedOrders: RawOrder[] = [];
  const geo: GeoOrder[] = [];
  const debugReasons: string[] = [];

  for (const order of orders) {
    const pCountry = field(order, 'pickup_country', 'Abholland') || 'DE';
    const dCountry = field(order, 'delivery_country', 'Lieferland') || 'DE';
    const pPlz = field(order, 'pickup_postal_code', 'Abholpostleitzahl', 'Abhol-PLZ');
    const dPlz = field(order, 'delivery_postal_code', 'Lieferpostleitzahl', 'Liefer-PLZ');
    const pCity = field(order, 'pickup_city', 'Abholort', 'Abholstadt');
    const dCity = field(order, 'delivery_city', 'Lieferort', 'Lieferstadt', 'Zielort');
    const pStart = field(order, 'pickup_window_start', 'Abholzeit', 'Abholung');
    const dEnd = field(order, 'delivery_window_end', 'Lieferzeit', 'Lieferung');
    const dist = Number(field(order, 'distance_km', 'Entfernung', 'Kilometer') || 0);
    const rev = Number(field(order, 'revenue_eur', 'Umsatz', 'Preis', 'original_price') || 0);

    const pk = geoKey(pCountry, pPlz);
    const dk = geoKey(dCountry, dPlz);
    const pickup = pk ? coords[pk] : undefined;
    const delivery = dk ? coords[dk] : undefined;
    if (!pickup || !delivery) {
      debugReasons.push(`Keine Koordinaten für ${pk || pPlz} oder ${dk || dPlz} (geladene Keys: ${Object.keys(coords).join(', ') || 'keine'})`);
      skippedOrders.push(order);
      continue;
    }
    const driveKm = dist > 0 ? dist : haversineKm(pickup, delivery) * r.roadFactor;
    geo.push({ order, pickup, delivery, driveKm, driveMin: (driveKm / r.vehicleSpeedKmh) * 60, pPlz, pCity, dPlz, dCity, pStart, dEnd, rev });
  }

  const tours: ChainTour[] = [];
  const extend = (chain: GeoOrder[]) => {
    const tour = scheduleChain(chain, debugReasons);
    if (!tour) return;
    tours.push(tour);

