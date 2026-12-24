'use client';
import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';
import type { RawOrder } from '@/lib/tourOptimizer';
import { BASE, PLANNER_RULES, geoKey, planTourChains, type ChainTour, type GeoPoint } from '@/lib/chainPlanner';
import { TourCard } from '@/components/planner/tour-card';
import { Sparkles, ArrowLeft, MapPin, AlertTriangle } from 'lucide-react';
import Link from 'next/link';

type Driver = { id: string; first_name: string | null; last_name: string | null };

export default function PlannerPage() {
  const [orders, setOrders] = useState<RawOrder[]>([]);
  const [tours, setTours] = useState<ChainTour[]>([]);
  const [skipped, setSkipped] = useState<RawOrder[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [selDriver, setSelDriver] = useState<Record<string, string>>({});
  const [calculating, setCalculating] = useState(false);
  const [calculated, setCalculated] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => { loadData(); }, []);
  async function loadData() {
    const [oRes, dRes] = await Promise.all([
      supabase.from('orders').select('*').eq('status', 'new'),
      supabase.from('profiles').select('id, first_name, last_name').eq('role', 'driver').eq('status', 'approved'),
    ]);
    if (oRes.data) setOrders(oRes.data as RawOrder[]);
    if (dRes.data) setDrivers(dRes.data as Driver[]);
  }

  async function runPlanner() {
    setCalculating(true);
    setMsg(null);
    try {
      const keys = new Set<string>();
      orders.forEach((o: any) => {
        const p = geoKey(o.pickup_country || o.Abholland || 'DE', o.pickup_postal_code || o.Abholpostleitzahl);
        const d = geoKey(o.delivery_country || o.Lieferland || 'DE', o.delivery_postal_code || o.Lieferpostleitzahl);
        if (p) keys.add(p);
        if (d) keys.add(d);
      });
      let coords: Record<string, GeoPoint> = {};
      if (keys.size > 0) {
        const res = await fetch(`/api/geocode?keys=${encodeURIComponent([...keys].join(','))}`);
        if (!res.ok) throw new Error('PLZ-Koordinaten konnten nicht geladen werden.');
        coords = (await res.json()).coords || {};
      }
      const result = planTourChains(orders, coords);
      setTours(result.tours);
      setSkipped(result.skippedOrders);
      setCalculated(true);
      if (result.tours.length === 0) {
        const first: any = orders[0] || {};
        setMsg({
          type: 'error',
          text: `Diagnose: Gesuchte PLZ=[${[...keys].join(', ')}] | Gefunden=[${Object.keys(coords).join(', ')}] | Start=${first.pickup_window_start || first.Abholzeit || 'leer'} | Ziel=${first.delivery_window_end || first.Lieferzeit || 'leer'}`,
        });
      }
    } catch (e) {
      setMsg({ type: 'error', text: e instanceof Error ? e.message : 'Berechnung fehlgeschlagen.' });
    } finally {
      setCalculating(false);
    }
  }

  async function approveTour(t: ChainTour) {
    setBusyId(t.tempId);
    setMsg(null);
    const dId = selDriver[t.tempId] || null;
    const { data: created, error } = await supabase.from('tours').insert([{
      title: t.title,
      status: dId ? 'assigned' : 'offered',
      assigned_driver_id: dId,
      total_distance_km: t.vehicleKm + t.transitKm,
      empty_distance_km: t.transitKm,
      total_revenue_eur: t.revenueEur,
      estimated_costs_eur: t.ticketCostEur,
      driver_payout_amount: t.netProfitEur,
      driver_payout_currency: 'EUR',
      net_profit_eur: t.netProfitEur,
      approved_by_admin_at: new Date().toISOString(),
    }]).select().single();
    if (error || !created) {
      setBusyId(null);
      setMsg({ type: 'error', text: 'Tour konnte nicht gespeichert werden: ' + (error?.message || 'unbekannter Fehler') });
      return;
    }
    const orderSteps = t.steps.filter(s => s.kind === 'auftrag' && s.order);
    await supabase.from('tour_steps').insert(orderSteps.map((s, i) => ({
      tour_id: created.id,
      order_id: s.order!.id,
      step_sequence: i + 1,
      description: s.label,
      planned_start: s.start,
      planned_end: s.end,
    })));
    const ids = t.orders.map(o => o.id);
    await supabase.from('orders').update({ status: 'planned' }).in('id', ids);
    setTours(list => list.filter(x => !x.orders.some(o => ids.includes(o.id))));
    setOrders(list => list.filter(o => !ids.includes(o.id)));
    setBusyId(null);
    setMsg({ type: 'ok', text: 'Tour freigegeben und an Fahrer übermittelt.' });
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6">
      <div className="max-w-6xl mx-auto flex flex-col gap-6">
        <header className="flex flex-wrap justify-between items-center gap-4">
          <div className="flex items-center gap-3">
            <Link href="/" className="p-2 rounded-lg bg-zinc-800 text-amber-400" aria-label="Zurück zur Übersicht"><ArrowLeft className="w-5 h-5" /></Link>
            <div className="flex flex-col">
              <h1 className="text-2xl font-extrabold text-white">KI-Planer · Touren optimieren</h1>
              <p className="text-xs text-zinc-400 flex items-center gap-1"><MapPin className="w-3 h-3" aria-hidden="true" /> Start &amp; Ziel: {BASE.label} (BER)</p>
            </div>
          </div>
          <button onClick={runPlanner} disabled={calculating} className="bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-zinc-950 font-extrabold px-5 py-2.5 rounded-xl flex items-center gap-2 text-sm cursor-pointer">
            <Sparkles className="w-4 h-4" aria-hidden="true" /> {calculating ? 'Berechne…' : `Touren berechnen (${orders.length} Aufträge)`}
          </button>
        </header>

        <section aria-label="Planungsregeln" className="flex flex-wrap gap-2 text-xs">
          {[
            `Anschluss max. ${PLANNER_RULES.maxConnectionTransferMin} min ÖPNV/Bahn`,
            `${PLANNER_RULES.handoverBufferMin} min Puffer je Übernahme/Übergabe`,
            'Nahverkehr 0,00 € (Deutschlandticket)',
            `Fernverkehr ab ${PLANNER_RULES.longDistanceThresholdKm} km: ${PLANNER_RULES.longDistanceEurPerKm.toFixed(2).replace('.', ',')} €/km (BahnCard 50)`,
            `Ketten aus 1 – ${PLANNER_RULES.maxChainLength} Aufträgen`,
          ].map(rule => (
            <span key={rule} className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300">{rule}</span>
          ))}
        </section>

        {msg && (
          <div role="status" className={`p-3 rounded-xl text-sm border ${msg.type === 'ok' ? 'bg-emerald-950 border-emerald-600 text-emerald-300' : 'bg-red-950 border-red-600 text-red-300'}`}>{msg.text}</div>
        )}

        {skipped.length > 0 && (
          <div className="flex gap-2 p-3 rounded-xl text-sm bg-zinc-900 border border-amber-400/40 text-zinc-300">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              {skipped.length} Auftrag/Aufträge ohne gültige PLZ wurden nicht eingeplant:{' '}
              {skipped.map((o: any) => `${o.pickup_postal_code || o.Abholpostleitzahl || '?'} ${o.pickup_city || o.Abholort || ''} → ${o.delivery_postal_code || o.Lieferpostleitzahl || '?'} ${o.delivery_city || o.Lieferort || ''}`).join('; ')}
            </p>
          </div>
        )}

        {calculated && tours.length === 0 && (
          <p className="p-8 text-center text-sm text-zinc-400 bg-zinc-900 border border-zinc-800 rounded-2xl">
            Keine machbare Tour gefunden. Prüfe Abhol- und Lieferzeiten der offenen Aufträge.
          </p>
        )}

        <div className="flex flex-col gap-4">
          {tours.map((t, i) => (
            <TourCard
              key={t.tempId}
              tour={t}
              rank={i + 1}
              drivers={drivers}
              selectedDriver={selDriver[t.tempId] || ''}
              onSelectDriver={id => setSelDriver(s => ({ ...s, [t.tempId]: id }))}
              onApprove={() => approveTour(t)}
              busy={busyId === t.tempId}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

