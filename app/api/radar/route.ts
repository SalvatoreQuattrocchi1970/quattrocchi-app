import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { generateOptimalTours, RawOrder } from '@/lib/tourOptimizer';
import { analyzeEmail, detectPlatform, getChfToEurRate, stripHtml, toIsoOrFallback } from '@/lib/emailOrderExtractor';

function normalizePlatform(given: string | null | undefined, mailText: string): string {
  return (given && detectPlatform(given)) || detectPlatform(mailText) || given?.trim() || 'Direkt';
}

function textOrNull(value: unknown): string | null {
  const s = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  return s ? s : null;
}

function numberOrNull(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );

    const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    await supabase
      .from('orders')
      .update({ status: 'expired' })
      .eq('status', 'new')
      .lt('created_at', cutoff24h);

    const subject = String(body.subject || '');
    const rawText = body.text ? String(body.text) : body.html ? stripHtml(String(body.html)) : '';
    const mailText = rawText || (body.order ? '' : JSON.stringify(body));

    // Ignorierte E-Mails bekommen bewusst HTTP 200, damit Make.com keinen Fehler meldet.
    if (!body.order && !subject && !mailText) {
      return NextResponse.json({ ok: true, ignored: true, category: 'other', reason: 'Leere E-Mail' });
    }

    // Strukturierte Aufträge (body.order) überspringen die Prüfung, E-Mails laufen durch den Regel-Parser.
    let extracted;
    if (body.order) {
      const o = body.order;
      extracted = {
        platform: textOrNull(body.platform),
        vehicle_make: textOrNull(o.vehicle_make),
        vehicle_model: textOrNull(o.vehicle_model),
        pickup: { country: textOrNull(o.pickup_country), postal_code: textOrNull(o.pickup_postal_code), city: textOrNull(o.pickup_city), datetime: textOrNull(o.pickup_window_start) },
        delivery: { country: textOrNull(o.delivery_country), postal_code: textOrNull(o.delivery_postal_code), city: textOrNull(o.delivery_city), datetime: textOrNull(o.delivery_window_end) },
        distance_km: numberOrNull(o.distance_km),
        price: numberOrNull(o.price),
        currency: String(o.currency || 'EUR').toUpperCase() === 'CHF' ? ('CHF' as const) : ('EUR' as const),
      };
    } else {
      const analysis = analyzeEmail(subject, mailText, String(body.from || ''));
      if (!analysis.is_transfer_order || !analysis.order) {
        return NextResponse.json({
          ok: true,
          ignored: true,
          category: analysis.category,
          reason: analysis.reason,
          score: analysis.score,
        });
      }
      extracted = analysis.order;
    }

    const platformName = normalizePlatform(extracted.platform, `${subject} ${mailText}`);

    let platformId: string | null = null;
    if (platformName !== 'Direkt') {
      const { data: existing } = await supabase.from('platforms').select('id').ilike('name', platformName).maybeSingle();
      if (existing) platformId = existing.id;
      else {
        const { data: created } = await supabase.from('platforms').insert([{ name: platformName }]).select('id').single();
        if (created) platformId = created.id;
      }
    }

    const currency = extracted.currency === 'CHF' ? 'CHF' : 'EUR';
    const originalPrice = numberOrNull(extracted.price) ?? 0;
    const chfRate = currency === 'CHF' ? await getChfToEurRate() : 1;
    const revenueEur = Number((originalPrice * chfRate).toFixed(2));

    const now = new Date();
    const pickupStart = toIsoOrFallback(extracted.pickup.datetime, now);
    const pickupCity = textOrNull(extracted.pickup.city) || 'Unbekannt';
    const deliveryCity = textOrNull(extracted.delivery.city) || 'Unbekannt';

    const newOrder = {
      platform_id: platformId,
      vehicle_make: textOrNull(extracted.vehicle_make),
      vehicle_model: textOrNull(extracted.vehicle_model),
      pickup_country: (textOrNull(extracted.pickup.country) || 'DE').toUpperCase(),
      pickup_postal_code: textOrNull(extracted.pickup.postal_code) || '00000',
      pickup_city: pickupCity,
      pickup_window_start: pickupStart,
      delivery_country: (textOrNull(extracted.delivery.country) || 'DE').toUpperCase(),
      delivery_postal_code: textOrNull(extracted.delivery.postal_code) || '00000',
      delivery_city: deliveryCity,
      delivery_window_end: toIsoOrFallback(extracted.delivery.datetime, new Date(new Date(pickupStart).getTime() + 86400000)),
      distance_km: numberOrNull(extracted.distance_km),
      original_price: originalPrice,
      original_currency: currency,
      revenue_eur: revenueEur,
      status: 'new',
    };

    const { error: insertError } = await supabase.from('orders').insert([newOrder]);
    if (insertError) throw new Error(insertError.message);

    const { data: openOrders } = await supabase
      .from('orders')
      .select('*')
      .eq('status', 'new')
      .gte('created_at', cutoff24h);

    const tours = generateOptimalTours((openOrders || []) as RawOrder[], {
      maxEmptyKmBetweenOrders: 60,
      costPerEmptyKmEur: 0.35,
      driverSharePercent: 55,
      minProfitEur: 10
    });

    const best = tours[0];
    const priceLabel = currency === 'CHF'
      ? `${revenueEur.toFixed(2)} EUR / ${originalPrice.toFixed(2)} CHF`
      : `${revenueEur.toFixed(2)} EUR`;
    const cleanTitle = `[${platformName}] ${pickupCity} -> ${deliveryCity} (${priceLabel})`
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
      .replace(/[^\x20-\x7E]/g, '');

    const vehicleLabel = [newOrder.vehicle_make, newOrder.vehicle_model].filter(Boolean).join(' ') || 'PKW';
    const msg = best
      ? `Beste Kombi: ${best.title} | Dein Gewinn: +${best.netProfitEur.toFixed(0)} EUR`
      : `${newOrder.distance_km ?? '?'} km | Fahrzeug: ${vehicleLabel} - Jetzt im Planer pruefen!`;

    await fetch(['https:/', 'ntfy.sh', 'quattrocchi-radar-9821'].join('/'), {
      method: 'POST',
      headers: { 'Title': cleanTitle, 'Priority': 'high', 'Tags': 'truck,bell' },
      body: msg
    });

    return NextResponse.json({ ok: true, ignored: false, platform: platformName, order: newOrder, chfToEurRate: chfRate, bestTour: best || null, pushed: true });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
