const FALLBACK_CHF_TO_EUR = 1.06;
const TIME_ZONE = 'Europe/Berlin';
const MAX_MAIL_CHARS = 30000;

export type EmailCategory = 'transfer_order' | 'advertising' | 'newsletter' | 'other';

export interface ExtractedLocation {
  country: string | null;
  postal_code: string | null;
  city: string | null;
  datetime: string | null;
}

export interface ExtractedOrder {
  platform: string | null;
  vehicle_make: string | null;
  vehicle_model: string | null;
  pickup: ExtractedLocation;
  delivery: ExtractedLocation;
  distance_km: number | null;
  price: number | null;
  currency: 'EUR' | 'CHF' | null;
}

export interface EmailAnalysis {
  is_transfer_order: boolean;
  category: EmailCategory;
  reason: string;
  score: { order: number; ad: number };
  order: ExtractedOrder | null;
}

/* ---------------------------------- Plattform ---------------------------------- */

const PLATFORM_PATTERNS: [string, RegExp][] = [
  ['MoveYourCar', /move[\s-]?your[\s-]?car/i],
  ['BahnExpress', /bahn[\s-]?express/i],
  ['DriveMe', /drive[\s-]?me\b/i],
  ['ONLOGIST', /onlogist/i],
  ['Movacar', /movacar/i],
  ['AutoFleet', /auto[\s-]?fleet/i],
];

export function detectPlatform(text: string): string | null {
  for (const [name, re] of PLATFORM_PATTERNS) if (re.test(text)) return name;
  return null;
}

/* ---------------------------------- Einstufung ---------------------------------- */

type Signal = [RegExp, number, string];

const ORDER_SIGNALS: Signal[] = [
  [/überf[üu]hr|ueberfuehr|fahrzeugtransfer|fahrzeugtransport|autotransport/i, 3, 'Überführung'],
  [/abhol/i, 2, 'Abholung'],
  [/ziel(ort|adresse)|liefer(ort|adresse|termin|datum|ung)|anlieferung|zustellort|abgabeort|[üu]e?bergabeort|entladeort/i, 2, 'Zielort'],
  [/kennzeichen/i, 1, 'Kennzeichen'],
  [/\b(fin|vin)\b|fahrgestell/i, 1, 'FIN'],
  [/fahrzeug|\bpkw\b|\bkfz\b/i, 1, 'Fahrzeug'],
  [/auftrag|\btour\b|transfer/i, 1, 'Auftrag'],
];

const AD_RULES: { re: RegExp; weight: number; label: string; group: 'newsletter' | 'advertising' }[] = [
  { re: /newsletter/i, weight: 3, label: 'Newsletter', group: 'newsletter' },
  { re: /abmelden|abbestellen|unsubscribe|austragen/i, weight: 1, label: 'Abmelde-Link', group: 'newsletter' },
  { re: /werbung|\banzeige\b|sponsored|promotion/i, weight: 2, label: 'Werbung', group: 'advertising' },
  {
    re: /rabatt|gutschein|\bsale\b|%\s?(off|rabatt)|sparen sie|jetzt kaufen|jetzt bestellen|sonderangebot|black friday|cyber monday/i,
    weight: 2,
    label: 'Rabatt/Verkauf',
    group: 'advertising',
  },
  {
    re: /banner|\blogo\b|web-?design|grafik-?design|flyer|\bseo\b|online-marketing|social[ -]media|homepage|webseite|website/i,
    weight: 2,
    label: 'Design/Marketing',
    group: 'advertising',
  },
];

/* ---------------------------------- Text-Helfer ---------------------------------- */

const SECTION_LABEL_ALLOWED =
  /^(datum|zeit|uhrzeit|termin|zeitraum|zeitfenster|adresse|anschrift|ort|plz|stadt|land|stra(ß|ss)e|am|ab|bis|von)\b/i;
const GENERIC_LABEL = /^[^:]{2,30}:/;

const PICKUP_LABEL =
  /^(abhol\w*|start(ort|adresse)?|pick-?up|abfahrt(sort)?|[üu]e?bernahme(ort)?|lade(ort|stelle)|belade(ort|stelle))\b[\s:–-]*/i;
const DELIVERY_LABEL =
  /^(ziel\w*|liefer\w*|anlieferung|zustell\w*|abgabe\w*|[üu]e?bergabe\w*|bestimmungsort|entlade\w*|drop-?off|delivery)\b[\s:–-]*/i;

function toLines(text: string): string[] {
  return text
    .split('\n')
    .map(l => l.replace(/^[\s•*\-–>|#]+/, '').trim())
    .filter(Boolean);
}

function collectSections(lines: string[], label: RegExp, other: RegExp): string {
  const parts: string[] = [];
  lines.forEach((line, i) => {
    if (!label.test(line)) return;
    parts.push(line.replace(label, '').trim());
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      const next = lines[j];
      if (other.test(next) || label.test(next)) break;
      if (GENERIC_LABEL.test(next) && !SECTION_LABEL_ALLOWED.test(next)) break;
      parts.push(next);
    }
  });
  return parts.join('\n');
}

/* ---------------------------------- Orte ---------------------------------- */

const PLZ_CITY =
  /(?<![\d.,:/+])(?:\b(D|DE|CH|A|AT)[\s-])?(\d{4,5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüßéèâ.\-]*(?:[ ][A-Za-zÄÖÜäöüßéèâ.\-()]+){0,4})/g;
const STREET_WORD = /(stra(ß|ss)e|str\.|weg|allee|platz|gasse)$/i;
const CITY_CONNECTORS = /^(am|an|der|im|in|bei|ob|vor|auf|a\.|i\.|a\.d\.)$/i;
const CITY_STOP =
  /^(abholung|lieferung|datum|uhrzeit|zeit|bis|ab|um|deutschland|schweiz|österreich|germany|switzerland|austria|tel\.?|telefon|kontakt)$/i;
const ROUTE_NOISE =
  /^(überführung|ueberfuehrung|auftrag|neuer|neue|neu|tour|transfer|fahrt|angebot|fahrzeug|von|ab|aus|re|fw|fwd|wg|aw)$/i;

function cleanCity(raw: string): string | null {
  const words = raw.replace(/[,;|]+.*$/, '').trim().split(/\s+/);
  const out: string[] = [];
  for (let i = 0; i < words.length && out.length < 4; i++) {
    const w = words[i].replace(/[.:]+$/, (m, offset, s) => (s.length <= 3 ? m : ''));
    if (!w || CITY_STOP.test(w) || STREET_WORD.test(w) || /\d/.test(w)) break;
    if (CITY_CONNECTORS.test(w)) {
      const next = words[i + 1];
      if (!next || !/^[A-ZÄÖÜ(]/.test(next)) break;
      out.push(w.toLowerCase());
      continue;
    }
    if (out.length > 0 && !/^[A-ZÄÖÜ(]/.test(w)) break;
    out.push(w);
  }
  while (out.length && CITY_CONNECTORS.test(out[out.length - 1])) out.pop();
  const city = out.join(' ').replace(/[-.]+$/, '').trim();
  return city.length >= 2 ? city : null;
}

function countryFor(prefix: string | undefined, plz: string, context: string): string {
  const p = prefix?.toUpperCase();
  if (p === 'D' || p === 'DE') return 'DE';
  if (p === 'CH') return 'CH';
  if (p === 'A' || p === 'AT') return 'AT';
  if (/schweiz|switzerland|suisse/i.test(context)) return plz.length === 4 ? 'CH' : 'DE';
  if (/österreich|oesterreich|austria/i.test(context)) return plz.length === 4 ? 'AT' : 'DE';
  return plz.length === 5 ? 'DE' : 'CH';
}

const SWISS_CITIES =
  /^(zürich|zuerich|basel|bern|genf|genève|geneve|luzern|st\. ?gallen|lausanne|winterthur|lugano|zug|biel|thun|chur|schaffhausen|aarau|olten|solothurn|fribourg|freiburg im üechtland|neuchâtel|sion|baden)$/i;
const AUSTRIAN_CITIES =
  /^(wien|graz|linz|salzburg|innsbruck|klagenfurt|villach|wels|st\. ?pölten|dornbirn|bregenz|feldkirch|steyr|leoben)$/i;

function countryForCity(city: string): string {
  if (SWISS_CITIES.test(city)) return 'CH';
  if (AUSTRIAN_CITIES.test(city)) return 'AT';
  return 'DE';
}

interface Place {
  country: string | null;
  postal_code: string | null;
  city: string | null;
}

function findPlaces(text: string): Place[] {
  const places: Place[] = [];
  for (const m of text.matchAll(PLZ_CITY)) {
    const city = cleanCity(m[3]);
    if (!city) continue;
    places.push({ country: countryFor(m[1], m[2], text), postal_code: m[2], city });
  }
  return places;
}

function capitalizedRun(side: string, takeLast: boolean): string | null {
  const words = side
    .replace(/[^\wÄÖÜäöüßéè.\- ]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !ROUTE_NOISE.test(w));
  if (takeLast) {
    const run: string[] = [];
    for (let i = words.length - 1; i >= 0; i--) {
      const w = words[i];
      if (/^[A-ZÄÖÜ]/.test(w) || (CITY_CONNECTORS.test(w) && run.length)) run.unshift(w);
      else break;
      if (run.length >= 3) break;
    }
    return run.length ? cleanCity(run.join(' ')) : null;
  }
  const start = words.findIndex(w => /^[A-ZÄÖÜ]/.test(w));
  return start >= 0 ? cleanCity(words.slice(start).join(' ')) : null;
}

function placeFromSide(side: string, isLeft: boolean, context: string): Place | null {
  const places = findPlaces(side);
  if (places.length) return isLeft ? places[places.length - 1] : places[0];
  const city = capitalizedRun(side, isLeft);
  return city ? { country: null, postal_code: null, city } : null;
}

function findRoute(subject: string, body: string): { from: Place; to: Place } | null {
  const candidates = [subject, ...body.split('\n')];
  const arrow = /([^\n:>→➔]{2,60}?)\s*(?:->|=>|—>|→|➔|\s>\s)\s*([^\n]{2,60})/;
  const vonNach = /\bvon\s+(.{2,60}?)\s+nach\s+([^\n]{2,60})/i;
  for (const line of candidates) {
    const m = line.match(arrow) || line.match(vonNach);
    if (!m) continue;
    const from = placeFromSide(m[1], true, line);
    const to = placeFromSide(m[2].replace(/[(|,].*$/, ''), false, line);
    if (from?.city && to?.city && from.city !== to.city) return { from, to };
  }
  return null;
}

/* ---------------------------------- Datum & Uhrzeit ---------------------------------- */

interface DateParts {
  y: number | null;
  m: number;
  d: number;
}
interface TimeParts {
  h: number;
  min: number;
}

const DATE_DE = /(?<![\d.])(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}|\d{2}))?(?![\d])/g;
const DATE_ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const TIME_RE = /(?<![\d.:])([01]?\d|2[0-3])(?::([0-5]\d)(?!\d)|\.([0-5]\d)\s*uhr|\s*uhr)/gi;

function findDates(text: string): DateParts[] {
  const hits: { idx: number; date: DateParts }[] = [];
  for (const m of text.matchAll(DATE_DE)) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    if (d < 1 || d > 31 || mo < 1 || mo > 12) continue;
    let y: number | null = m[3] ? Number(m[3]) : null;
    if (y !== null && y < 100) y += 2000;
    hits.push({ idx: m.index ?? 0, date: { y, m: mo, d } });
  }
  for (const m of text.matchAll(DATE_ISO)) {
    hits.push({ idx: m.index ?? 0, date: { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } });
  }
  const today = berlinToday();
  for (const m of text.matchAll(/\b(übermorgen|uebermorgen|morgen|heute)\b/gi)) {
    const word = m[1].toLowerCase();
    const add = word.startsWith('heute') ? 0 : word === 'morgen' ? 1 : 2;
    const dt = new Date(Date.UTC(today.y, today.m - 1, today.d + add));
    hits.push({ idx: m.index ?? 0, date: { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() } });
  }
  return hits.sort((a, b) => a.idx - b.idx).map(h => h.date);
}

function findTimes(text: string): TimeParts[] {
  const withoutDates = text.replace(DATE_DE, ' ').replace(DATE_ISO, ' ');
  return [...withoutDates.matchAll(TIME_RE)].map(m => ({ h: Number(m[1]), min: Number(m[2] ?? m[3] ?? 0) }));
}

function tzOffsetMs(utcMs: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(utcMs))
      .map(p => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - utcMs;
}

function berlinToday(): { y: number; m: number; d: number } {
  const local = new Date(Date.now() + tzOffsetMs(Date.now()));
  return { y: local.getUTCFullYear(), m: local.getUTCMonth() + 1, d: local.getUTCDate() };
}

function zonedToIso(date: DateParts, time: TimeParts): string | null {
  let year = date.y ?? berlinToday().y;
  const build = (y: number) => {
    const guess = Date.UTC(y, date.m - 1, date.d, time.h, time.min);
    const check = new Date(guess);
    if (check.getUTCMonth() !== date.m - 1 || check.getUTCDate() !== date.d) return null;
    return guess - tzOffsetMs(guess);
  };
  let ms = build(year);
  if (ms === null) return null;
  if (date.y === null && ms < Date.now() - 7 * 86400000) {
    year += 1;
    ms = build(year);
    if (ms === null) return null;
  }
  return new Date(ms).toISOString();
}

/* ---------------------------------- Kilometer & Preis ---------------------------------- */

export function parseAmount(raw: string): number | null {
  let s = raw.replace(/[’'\s]/g, '').replace(/[,.]-+$/, '');
  if (!/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const decimalSep = lastComma > lastDot ? ',' : '.';
    const thousandSep = decimalSep === ',' ? '.' : ',';
    s = s.split(thousandSep).join('').replace(decimalSep, '.');
  } else if (lastComma >= 0) {
    s = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastDot >= 0) {
    if (/\.\d{3}$/.test(s) || (s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const DISTANCE_RE =
  /(?:ca\.?\s*)?(\d{1,3}(?:[.'’]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)\s*(?:km|kilometer)\b(?!\s*\/\s*h|\/h)/gi;
const DISTANCE_CONTEXT = /entfernung|distanz|strecke|kilometer|route|fahrt|gesamt|\bkm\b/i;

function findDistance(lines: string[]): number | null {
  let fallback: number | null = null;
  for (const line of lines) {
    for (const m of line.matchAll(DISTANCE_RE)) {
      const n = parseAmount(m[1]);
      if (n === null || n < 1 || n > 3000) continue;
      if (/entfernung|distanz|strecke|fahrstrecke|route|gesamt/i.test(line)) return Math.round(n);
      if (fallback === null && DISTANCE_CONTEXT.test(line) && !/leer|anfahrt|reichweite/i.test(line)) fallback = Math.round(n);
    }
  }
  return fallback;
}

const CURRENCY_BEFORE = /(CHF|EUR|€|SFr\.?|Fr\.)\s*(\d[\d.,'’]*(?:[,.]-+)?)/gi;
const CURRENCY_AFTER = /(\d[\d.,'’]*)\s*(?:[,.]-+\s*)?(CHF|EUR|€|Euro|Franken|SFr\.?|Fr\.)(?![a-zäöü])/gi;
const PRICE_GOOD = /preis|vergütung|verguetung|honorar|betrag|lohn|netto|summe|angebot|gage|fee|price|pauschal|vergüt/i;
const PRICE_BAD = /maut|tank|sprit|spesen|bahn|ticket|kaution|vignette|parken|selbstbehalt|strafe|gebühr/i;

function toCurrency(token: string): 'EUR' | 'CHF' {
  return /chf|fr\.|franken|sfr/i.test(token) ? 'CHF' : 'EUR';
}

function findPrice(lines: string[]): { price: number; currency: 'EUR' | 'CHF' } | null {
  let best: { price: number; currency: 'EUR' | 'CHF'; score: number } | null = null;
  for (const line of lines) {
    const hits: { amount: string; cur: string }[] = [];
    for (const m of line.matchAll(CURRENCY_BEFORE)) hits.push({ amount: m[2], cur: m[1] });
    for (const m of line.matchAll(CURRENCY_AFTER)) hits.push({ amount: m[1], cur: m[2] });
    for (const hit of hits) {
      const price = parseAmount(hit.amount);
      if (price === null || price < 5 || price > 20000) continue;
      let score = 0;
      if (PRICE_GOOD.test(line)) score += 2;
      if (/brutto|inkl/i.test(line)) score -= 0.5;
      if (PRICE_BAD.test(line)) score -= 3;
      if (!best || score > best.score) best = { price, currency: toCurrency(hit.cur), score };
    }
  }
  return best && best.score > -3 ? { price: best.price, currency: best.currency } : null;
}

/* ---------------------------------- Fahrzeug ---------------------------------- */

const BRANDS = [
  'Mercedes-Benz', 'Mercedes', 'Volkswagen', 'VW', 'Audi', 'BMW', 'Opel', 'Ford', 'Škoda', 'Skoda', 'Seat', 'Cupra',
  'Renault', 'Peugeot', 'Citroën', 'Citroen', 'Fiat', 'Toyota', 'Hyundai', 'Kia', 'Nissan', 'Mazda', 'Volvo', 'Tesla',
  'Porsche', 'Mini', 'Smart', 'Dacia', 'Jeep', 'Land Rover', 'Range Rover', 'Jaguar', 'Lexus', 'Honda', 'Suzuki',
  'Mitsubishi', 'Subaru', 'Alfa Romeo', 'Lancia', 'Polestar', 'BYD', 'Iveco', 'Lynk & Co', 'Ferrari', 'Lamborghini',
  'Maserati', 'Bentley', 'Aston Martin', 'Rolls-Royce', 'Chevrolet', 'Dodge', 'Cadillac', 'Abarth', 'NIO', 'XPeng',
  'MG', 'DS', 'MAN',
];
const AMBIGUOUS_BRANDS = new Set(['MG', 'DS', 'MAN', 'Smart', 'Seat', 'Mini']);
const BRAND_ALIASES: Record<string, string> = {
  vw: 'Volkswagen',
  mercedes: 'Mercedes-Benz',
  citroen: 'Citroën',
  skoda: 'Škoda',
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const brandAlternation = [...BRANDS].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
const BRAND_ANY_CASE = new RegExp(`(?<![\\w-])(${brandAlternation})(?![\\w])`, 'i');
const BRAND_STRICT = new RegExp(
  `(?<![\\w-])(${[...BRANDS]
    .filter(b => !AMBIGUOUS_BRANDS.has(b))
    .flatMap(b => [b, b.toUpperCase()])
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|')})(?![\\w])`
);
const MODEL_TOKEN = /^(?:[A-Z0-9][\w\-.+]*|e-\w+|[a-z]+[A-Z0-9][\w\-.+]*|[a-z]{1,2})$/;
const MODEL_STOP = /^(kennzeichen|fin|vin|farbe|baujahr|ez|erstzulassung|abholung|lieferung|km|mit|und|in|von|nach)$/i;
const VEHICLE_LABEL = /^(fahrzeug\w*|kfz|pkw|auto|vehicle|car)\s*[:\-–]\s*(.+)$/i;
const MAKE_LABEL = /^(marke|hersteller|fabrikat)\s*[:\-–]\s*(.+)$/i;
const MODEL_LABEL = /^(modell|typ|fahrzeugmodell|model)\s*[:\-–]\s*(.+)$/i;
const GENERIC_VEHICLE = /^(pkw|lkw|transporter|auto|fahrzeug|kfz|limousine|kombi|suv)$/i;

function canonicalBrand(raw: string): string {
  const alias = BRAND_ALIASES[raw.toLowerCase()];
  if (alias) return alias;
  return BRANDS.find(b => b.toLowerCase() === raw.toLowerCase()) ?? raw;
}

function cutModel(raw: string, strictTokens: boolean): string | null {
  const words = raw.replace(/[,;|(].*$/, '').trim().split(/\s+/);
  const out: string[] = [];
  for (const w of words) {
    if (!w || MODEL_STOP.test(w) || out.length >= 4) break;
    if (strictTokens && !MODEL_TOKEN.test(w)) break;
    out.push(w);
  }
  const model = out.join(' ').replace(/[-.:/]+$/, '').trim();
  return model && !GENERIC_VEHICLE.test(model) ? model : null;
}

function splitVehicle(value: string, strictTokens: boolean): { make: string | null; model: string | null } {
  const m = value.match(strictTokens ? BRAND_STRICT : BRAND_ANY_CASE);
  if (!m || m.index === undefined) return { make: null, model: strictTokens ? null : cutModel(value, false) };
  const rest = value.slice(m.index + m[1].length).replace(/^[\s\-:]+/, '');
  return { make: canonicalBrand(m[1]), model: cutModel(rest, strictTokens) };
}

function findVehicle(lines: string[], fullText: string): { make: string | null; model: string | null } {
  let make: string | null = null;
  let model: string | null = null;
  for (const line of lines) {
    const mk = line.match(MAKE_LABEL);
    if (mk && !make) make = canonicalBrand(cutModel(mk[2], false) ?? mk[2].trim());
    const md = line.match(MODEL_LABEL);
    if (md && !model) model = cutModel(md[2], false);
    const vh = line.match(VEHICLE_LABEL);
    if (vh && (!make || !model)) {
      const split = splitVehicle(vh[2], false);
      make = make ?? split.make;
      model = model ?? split.model;
    }
  }
  if (!make) {
    const split = splitVehicle(fullText, true);
    make = split.make;
    model = model ?? split.model;
  }
  return { make, model };
}

/* ---------------------------------- Hauptfunktion ---------------------------------- */

function emptyLocation(): ExtractedLocation {
  return { country: null, postal_code: null, city: null, datetime: null };
}

export function extractOrder(subject: string, body: string, from = ''): ExtractedOrder {
  const lines = toLines(`${subject}\n${body}`);
  const pickupSection = collectSections(lines, PICKUP_LABEL, DELIVERY_LABEL);
  const deliverySection = collectSections(lines, DELIVERY_LABEL, PICKUP_LABEL);

  const pickup = emptyLocation();
  const delivery = emptyLocation();

  const pickupPlace = findPlaces(pickupSection)[0];
  const deliveryPlace = findPlaces(deliverySection)[0];
  if (pickupPlace) Object.assign(pickup, pickupPlace);
  if (deliveryPlace) Object.assign(delivery, deliveryPlace);

  if (!pickup.city || !delivery.city) {
    const all = findPlaces(body);
    const distinct = all.filter((p, i) => all.findIndex(q => q.postal_code === p.postal_code) === i);
    const route = findRoute(subject, body);
    const routeHasPlz = Boolean(route?.from.postal_code && route?.to.postal_code);
    const [from, to] =
      route && (routeHasPlz || distinct.length < 2) ? [route.from, route.to] : [distinct[0], distinct[1]];
    if (!pickup.city && from) Object.assign(pickup, from);
    if (!delivery.city && to && to.city !== pickup.city) Object.assign(delivery, to);
  }

  if (pickup.city && !pickup.country) pickup.country = countryForCity(pickup.city);
  if (delivery.city && !delivery.country) delivery.country = countryForCity(delivery.city);

  const allDates = findDates(body);
  const pickupDate = findDates(pickupSection)[0] ?? allDates[0] ?? null;
  const deliveryDate =
    findDates(deliverySection)[0] ??
    allDates.find(d => pickupDate && (d.d !== pickupDate.d || d.m !== pickupDate.m)) ??
    null;
  const pickupTime = findTimes(pickupSection)[0] ?? { h: 8, min: 0 };
  const deliveryTimes = findTimes(deliverySection);
  const deliveryTime = deliveryTimes[deliveryTimes.length - 1] ?? { h: 18, min: 0 };

  if (pickupDate) pickup.datetime = zonedToIso(pickupDate, pickupTime);
  if (deliveryDate) delivery.datetime = zonedToIso(deliveryDate, deliveryTime);
  if (!delivery.datetime && pickupDate && deliverySection && findTimes(deliverySection).length) {
    delivery.datetime = zonedToIso(pickupDate, deliveryTime);
  }
  if (pickup.datetime && delivery.datetime && delivery.datetime < pickup.datetime) delivery.datetime = null;

  const price = findPrice(lines);
  const vehicle = findVehicle(lines, `${subject}\n${body}`);

  return {
    platform: detectPlatform(`${from}\n${subject}\n${body}`),
    vehicle_make: vehicle.make,
    vehicle_model: vehicle.model,
    pickup,
    delivery,
    distance_km: findDistance(lines),
    price: price?.price ?? null,
    currency: price?.currency ?? null,
  };
}

export function analyzeEmail(subject: string, rawBody: string, from = ''): EmailAnalysis {
  const body = rawBody.replace(/\r/g, '').replace(/\u00a0/g, ' ').slice(0, MAX_MAIL_CHARS);
  const text = `${from}\n${subject}\n${body}`;

  const orderHits: string[] = [];
  let orderScore = 0;
  for (const [re, weight, label] of ORDER_SIGNALS) {
    if (re.test(text)) {
      orderScore += weight;
      orderHits.push(label);
    }
  }

  const adHits: string[] = [];
  const groupScore = { newsletter: 0, advertising: 0 };
  for (const rule of AD_RULES) {
    if (rule.re.test(text)) {
      groupScore[rule.group] += rule.weight;
      adHits.push(rule.label);
    }
  }
  const adScore = groupScore.newsletter + groupScore.advertising;

  const order = extractOrder(subject, body, from);
  if (order.platform) {
    orderScore += 2;
    orderHits.push(order.platform);
  }
  if (order.distance_km) orderScore += 1;
  if (order.price) orderScore += 1;

  const hasRoute = Boolean(order.pickup.city && order.delivery.city);
  const adsDominate = adScore >= 3 && orderScore < adScore + 3;
  const isOrder = !adsDominate && orderScore >= 4 && (hasRoute || orderScore >= 7);

  if (isOrder) {
    return {
      is_transfer_order: true,
      category: 'transfer_order',
      reason: `Auftragsmerkmale: ${orderHits.join(', ')}${hasRoute ? '' : ' (Route unvollständig)'}`,
      score: { order: orderScore, ad: adScore },
      order,
    };
  }

  const category: EmailCategory =
    adScore === 0 ? 'other' : groupScore.newsletter >= groupScore.advertising ? 'newsletter' : 'advertising';
  const reason = adHits.length
    ? `Keine Überführung – erkannt: ${adHits.join(', ')}`
    : `Keine ausreichenden Auftragsmerkmale (${orderHits.join(', ') || 'keine'})`;
  return { is_transfer_order: false, category, reason, score: { order: orderScore, ad: adScore }, order: null };
}

/* ---------------------------------- Allgemeine Helfer ---------------------------------- */

export async function getChfToEurRate(): Promise<number> {
  try {
    const res = await fetch('https://api.frankfurter.dev/v1/latest?base=CHF&symbols=EUR', {
      next: { revalidate: 3600 },
    });
    if (!res.ok) return FALLBACK_CHF_TO_EUR;
    const data = await res.json();
    const rate = Number(data?.rates?.EUR);
    return Number.isFinite(rate) && rate > 0 ? rate : FALLBACK_CHF_TO_EUR;
  } catch {
    return FALLBACK_CHF_TO_EUR;
  }
}

export function toIsoOrFallback(value: string | null | undefined, fallback: Date): string {
  if (value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return fallback.toISOString();
}

const HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', szlig: 'ß',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', eacute: 'é', egrave: 'è', ndash: '–', rarr: '→',
};

export function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&([a-zA-Z]+);/g, (m, name) => HTML_ENTITIES[name] ?? m)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}
