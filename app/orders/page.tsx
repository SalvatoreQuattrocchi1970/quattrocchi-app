'use client';
import React, { useState, useEffect } from 'react';
import Papa from 'papaparse';
import { supabase } from '@/lib/supabaseClient';
import { Upload, PlusCircle, Trash2, ArrowLeft, Globe } from 'lucide-react';
import Link from 'next/link';

export default function OrdersPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [platforms, setPlatforms] = useState<any[]>([]);
  const [selPlatform, setSelPlatform] = useState('');
  const [newPlatform, setNewPlatform] = useState('');
  const [currency, setCurrency] = useState<'EUR' | 'CHF'>('EUR');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ vehicle_make: '', vehicle_model: '', pickup_country: 'DE', pickup_postal_code: '', pickup_city: '', pickup_window_start: '', delivery_country: 'DE', delivery_postal_code: '', delivery_city: '', delivery_window_end: '', distance_km: '', price: '' });

  useEffect(() => { loadPlatforms(); loadOrders(); }, []);

  async function loadPlatforms() {
    const { data } = await supabase.from('platforms').select('*').order('name');
    if (data) { setPlatforms(data); if (!selPlatform && data.length > 0) setSelPlatform(data[0].id); }
  }

  async function addPlatform(e: React.FormEvent) {
    e.preventDefault();
    if (!newPlatform.trim()) return;
    const { data, error } = await supabase.from('platforms').insert([{ name: newPlatform.trim() }]).select().single();
    if (!error && data) { setNewPlatform(''); setSelPlatform(data.id); setMsg('Plattform gespeichert: ' + data.name); loadPlatforms(); } else if (error) { setMsg('Fehler: ' + error.message); }
  }

  async function loadOrders() {
    const { data } = await supabase.from('orders').select('*, platforms(name)').order('created_at', { ascending: false });
    if (data) setOrders(data);
  }

  async function addOrder(e: React.FormEvent) {
    e.preventDefault();
    const p = parseFloat(form.price);
    const eur = currency === 'CHF' ? Number((p * 1.06).toFixed(2)) : p;
    const { error } = await supabase.from('orders').insert([{ platform_id: selPlatform || null, vehicle_make: form.vehicle_make, vehicle_model: form.vehicle_model, pickup_country: form.pickup_country, pickup_postal_code: form.pickup_postal_code, pickup_city: form.pickup_city, pickup_window_start: new Date(form.pickup_window_start).toISOString(), delivery_country: form.delivery_country, delivery_postal_code: form.delivery_postal_code, delivery_city: form.delivery_city, delivery_window_end: new Date(form.delivery_window_end).toISOString(), distance_km: form.distance_km ? parseFloat(form.distance_km) : null, original_price: p, original_currency: currency, revenue_eur: eur, status: 'new' }]);
    if (!error) { setMsg('Auftrag gespeichert!'); loadOrders(); }
  }

  function csvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    }
  async function delOrder(id: string) { await supabase.from('orders').delete().eq('id', id); loadOrders(); }
  const h = React.createElement;
  return h('div', { className: 'min-h-screen bg-zinc-950 text-zinc-100 p-6' },
    h('div', { className: 'max-w-6xl mx-auto space-y-6' },
      h('div', { className: 'flex flex-wrap justify-between items-center gap-4' },
        h('div', { className: 'flex items-center gap-3' },
          h(Link, { href: '/', className: 'p-2 rounded-lg bg-zinc-800 text-amber-400' }, h(ArrowLeft, { className: 'w-5 h-5' })),
          h('h1', { className: 'text-2xl font-extrabold text-white' }, 'Auftragszentrale')
        ),
        h('div', { className: 'flex items-center gap-2' },
          h('select', { value: selPlatform, onChange: (e: any) => setSelPlatform(e.target.value), className: 'bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm text-amber-400 font-bold' }, platforms.map(p => h('option', { key: p.id, value: p.id }, p.name))),
          h('label', { className: 'cursor-pointer bg-amber-400 text-zinc-950 font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 text-sm' }, h(Upload, { className: 'w-4 h-4' }), ' CSV importieren', h('input', { type: 'file', accept: '.csv', onChange: csvUpload, className: 'hidden' }))
        )
      ),
      msg ? h('div', { className: 'p-3 bg-emerald-950 border border-emerald-600 text-emerald-300 rounded-xl text-sm' }, msg) : null,
      h('form', { onSubmit: addPlatform, className: 'bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex flex-wrap items-center gap-3' },
        h(Globe, { className: 'w-5 h-5 text-amber-400' }),
        h('span', { className: 'text-sm font-bold text-white' }, 'Neue Plattform:'),
        h('input', { type: 'text', placeholder: 'z.B. ONLOGIST, Movacar, AutoFleet...', value: newPlatform, onChange: (e: any) => setNewPlatform(e.target.value), className: 'flex-1 bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white' }),
        h('button', { type: 'submit', className: 'bg-amber-400 text-zinc-950 font-bold px-4 py-2 rounded-xl text-sm cursor-pointer' }, '+ Speichern')
      ),
      h('form', { onSubmit: addOrder, className: 'bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4' },
        h('div', { className: 'flex justify-between items-center' },
          h('h2', { className: 'font-bold text-amber-400 flex items-center gap-2' }, h(PlusCircle, { className: 'w-5 h-5' }), ' Neuen Auftrag erfassen'),
          h('select', { value: selPlatform, onChange: (e: any) => setSelPlatform(e.target.value), className: 'bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1 text-sm text-amber-400 font-bold' }, platforms.map(p => h('option', { key: p.id, value: p.id }, p.name)))
        ),
        h('div', { className: 'grid grid-cols-1 md:grid-cols-4 gap-3' },
          h('input', { type: 'text', placeholder: 'Marke', value: form.vehicle_make, onChange: (e: any) => setForm({ ...form, vehicle_make: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2.5 text-sm text-white' }),
          h('input', { type: 'text', placeholder: 'Modell', value: form.vehicle_model, onChange: (e: any) => setForm({ ...form, vehicle_model: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2.5 text-sm text-white' }),
          h('input', { type: 'number', placeholder: 'Kilometer', value: form.distance_km, onChange: (e: any) => setForm({ ...form, distance_km: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2.5 text-sm text-white' }),
          h('div', { className: 'flex gap-2' },
            h('input', { type: 'number', required: true, placeholder: 'Preis *', step: '0.01', value: form.price, onChange: (e: any) => setForm({ ...form, price: e.target.value }), className: 'w-full bg-zinc-800 border border-zinc-700 rounded-lg p-2.5 text-sm text-white' }),
            h('select', { value: currency, onChange: (e: any) => setCurrency(e.target.value as any), className: 'bg-zinc-800 border border-zinc-700 rounded-lg px-2 text-sm text-amber-400 font-bold' }, h('option', { value: 'EUR' }, 'EUR'), h('option', { value: 'CHF' }, 'CHF'))
          )
        ),
        h('div', { className: 'grid grid-cols-1 md:grid-cols-2 gap-4' },
          h('div', { className: 'space-y-2 bg-zinc-950 p-4 rounded-xl border border-zinc-800' },
            h('div', { className: 'text-xs font-bold text-amber-400' }, 'ABHOLUNG'),
            h('div', { className: 'grid grid-cols-3 gap-2' },
              h('input', { type: 'text', placeholder: 'Land', value: form.pickup_country, onChange: (e: any) => setForm({ ...form, pickup_country: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white' }),
              h('input', { type: 'text', required: true, placeholder: 'PLZ *', value: form.pickup_postal_code, onChange: (e: any) => setForm({ ...form, pickup_postal_code: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white' }),
              h('input', { type: 'text', required: true, placeholder: 'Stadt *', value: form.pickup_city, onChange: (e: any) => setForm({ ...form, pickup_city: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white' })
            ),
            h('input', { type: 'datetime-local', required: true, value: form.pickup_window_start, onChange: (e: any) => setForm({ ...form, pickup_window_start: e.target.value }), className: 'w-full bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white' })
          ),
          h('div', { className: 'space-y-2 bg-zinc-950 p-4 rounded-xl border border-zinc-800' },
            h('div', { className: 'text-xs font-bold text-amber-400' }, 'ZIELORT'),
            h('div', { className: 'grid grid-cols-3 gap-2' },
              h('input', { type: 'text', placeholder: 'Land', value: form.delivery_country, onChange: (e: any) => setForm({ ...form, delivery_country: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white' }),
              h('input', { type: 'text', required: true, placeholder: 'PLZ *', value: form.delivery_postal_code, onChange: (e: any) => setForm({ ...form, delivery_postal_code: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white' }),
              h('input', { type: 'text', required: true, placeholder: 'Stadt *', value: form.delivery_city, onChange: (e: any) => setForm({ ...form, delivery_city: e.target.value }), className: 'bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white' })
            ),
            h('input', { type: 'datetime-local', required: true, value: form.delivery_window_end, onChange: (e: any) => setForm({ ...form, delivery_window_end: e.target.value }), className: 'w-full bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white' })
          )
        ),
        h('button', { type: 'submit', className: 'w-full bg-amber-400 text-zinc-950 font-extrabold py-3 rounded-xl text-sm cursor-pointer' }, 'Auftrag speichern')
      ),
      h('div', { className: 'bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden' },
        h('div', { className: 'p-4 border-b border-zinc-800 font-bold text-white' }, 'Aktuelle Auftraege (' + orders.length + ')'),
        orders.map(o => h('div', { key: o.id, className: 'p-4 border-b border-zinc-800 flex justify-between items-center' },
          h('div', null,
            h('div', { className: 'font-bold text-white text-sm' }, o.pickup_city + ' -> ' + o.delivery_city + ' (' + (o.platforms?.name || 'Direkt') + ')'),
            h('div', { className: 'text-xs text-zinc-400' }, (o.vehicle_make || '') + ' ' + (o.vehicle_model || '') + ' - ' + o.revenue_eur + ' EUR')
          ),
          h('button', { onClick: () => delOrder(o.id), className: 'text-zinc-500 hover:text-red-400 cursor-pointer' }, h(Trash2, { className: 'w-4 h-4' }))
        ))
      )
    )
  );
}
