'use client';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { Package, Sparkles, Users, TrendingUp, Euro, Truck, ShieldCheck, LogOut } from 'lucide-react';

export default function ChefDashboardPage() {
  const [stats, setStats] = useState({ openOrders: 0, approvedDrivers: 0, pendingDrivers: 0, totalRevenueEur: 0, totalNetProfitEur: 0 });
  const [recentTours, setRecentTours] = useState<any[]>([]);

  useEffect(() => { loadStats(); }, []);

  async function loadStats() {
    const [oRes, tRes, dRes] = await Promise.all([
      supabase.from('orders').select('id, status'),
      supabase.from('tours').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('id, status').eq('role', 'driver'),
    ]);
    const orders = oRes.data || [], tours = tRes.data || [], drivers = dRes.data || [];
    setStats({
      openOrders: orders.filter(o => o.status === 'new').length,
      approvedDrivers: drivers.filter(d => d.status === 'approved').length,
      pendingDrivers: drivers.filter(d => d.status === 'pending').length,
      totalRevenueEur: tours.reduce((s, t) => s + Number(t.total_revenue_eur || 0), 0),
      totalNetProfitEur: tours.reduce((s, t) => s + Number(t.net_profit_eur || 0), 0),
    });
    setRecentTours(tours.slice(0, 5));
  }

  async function logout() {
    await supabase.auth.signOut();
    window.location.href = '/login';
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <nav className="bg-zinc-900 border-b border-zinc-800 px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-400 text-zinc-950 font-black flex items-center justify-center text-lg">Q</div>
            <div>
              <span className="font-extrabold text-white block leading-none">QUATTROCCHI TOURENPLANER</span>
              <span className="text-[11px] text-amber-400 font-semibold uppercase">Chef-Modus · Smart Transfer Management</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link href="/" className="px-3.5 py-2 rounded-lg bg-amber-400 text-zinc-950 font-bold">Übersicht</Link>
            <Link href="/orders" className="px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white">Aufträge ({stats.openOrders})</Link>
            <Link href="/planner" className="px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white">KI-Planer</Link>
            <Link href="/drivers" className="px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white">Fahrer ({stats.approvedDrivers})</Link>
            <button onClick={logout} className="px-3 py-2 rounded-lg bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"><LogOut className="w-4 h-4" /></button>
          </div>
        </div>
      </nav>
      <main className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5">
            <div className="flex justify-between text-zinc-400 text-xs uppercase font-bold"><span>Reingewinn</span><TrendingUp className="w-4 h-4 text-emerald-400" /></div>
            <div className="text-3xl font-extrabold text-emerald-400 mt-2">{stats.totalNetProfitEur.toFixed(2)} €</div>
          </div>
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5">
            <div className="flex justify-between text-zinc-400 text-xs uppercase font-bold"><span>Gesamtumsatz</span><Euro className="w-4 h-4 text-amber-400" /></div>
            <div className="text-3xl font-extrabold text-white mt-2">{stats.totalRevenueEur.toFixed(2)} €</div>
          </div>
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5">
            <div className="flex justify-between text-zinc-400 text-xs uppercase font-bold"><span>Offene Aufträge</span><Package className="w-4 h-4 text-amber-400" /></div>
            <div className="text-3xl font-extrabold text-white mt-2">{stats.openOrders}</div>
          </div>
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5">
            <div className="flex justify-between text-zinc-400 text-xs uppercase font-bold"><span>Aktive Fahrer</span><Users className="w-4 h-4 text-amber-400" /></div>
            <div className="text-3xl font-extrabold text-white mt-2">{stats.approvedDrivers}</div>
            <div className="text-xs text-amber-400 mt-1">{stats.pendingDrivers} neue Bewerbung(en)</div>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link href="/orders" className="bg-zinc-900 border border-zinc-800 hover:border-amber-400/50 rounded-2xl p-6 block">
            <Package className="w-7 h-7 text-amber-400 mb-2" />
            <h2 className="font-bold text-white">1. Aufträge einspeisen</h2>
            <p className="text-sm text-zinc-400 mt-1">CSV importieren oder Einzelaufträge in EUR/CHF anlegen.</p>
          </Link>
          <Link href="/planner" className="bg-zinc-900 border border-zinc-800 hover:border-amber-400/50 rounded-2xl p-6 block">
            <Sparkles className="w-7 h-7 text-amber-400 mb-2" />
            <h2 className="font-bold text-white">2. Touren optimieren</h2>
            <p className="text-sm text-zinc-400 mt-1">Anschlussfahrten erkennen & Touren freigeben.</p>
          </Link>
          <Link href="/drivers" className="bg-zinc-900 border border-zinc-800 hover:border-amber-400/50 rounded-2xl p-6 block">
            <ShieldCheck className="w-7 h-7 text-amber-400 mb-2" />
            <h2 className="font-bold text-white">3. Fahrer freischalten</h2>
            <p className="text-sm text-zinc-400 mt-1">Subunternehmer prüfen & freischalten.</p>
          </Link>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-zinc-800 font-bold text-white flex items-center gap-2">
            <Truck className="w-5 h-5 text-amber-400" /> Letzte freigegebene Touren
          </div>
          {recentTours.length === 0 ? (
            <div className="p-6 text-center text-sm text-zinc-500">Noch keine Touren freigegeben.</div>
          ) : (
            <div>
              {recentTours.map(t => (
                <div key={t.id} className="p-4 border-b border-zinc-800 flex justify-between items-center">
                  <div>
                    <div className="font-semibold text-white text-sm">{t.title}</div>
                    <div className="text-xs text-amber-400">{t.status}</div>
                  </div>
                  <div className="font-extrabold text-emerald-400">+{Number(t.net_profit_eur).toFixed(2)} €</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
