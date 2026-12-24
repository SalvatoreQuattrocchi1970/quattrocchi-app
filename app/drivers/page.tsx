'use client';
import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { UserCheck, UserX, ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export default function DriversPage() {
  const [drivers, setDrivers] = useState<any[]>([]);
  useEffect(() => { loadDrivers(); }, []);
  async function loadDrivers() { const { data } = await supabase.from('profiles').select('*').eq('role', 'driver').order('created_at', { ascending: false }); if (data) setDrivers(data); }
  async function setStatus(id: string, status: 'approved' | 'blocked') { await supabase.from('profiles').update({ status, driver_license_verified: status === 'approved', insurance_verified: status === 'approved' }).eq('id', id); loadDrivers(); }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex items-center gap-3"><Link href="/" className="p-2 rounded-lg bg-zinc-800 text-amber-400"><ArrowLeft className="w-5 h-5" /></Link><h1 className="text-2xl font-extrabold text-white">Fahrer-Verwaltung</h1></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {drivers.map(d => (
            <div key={d.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-3">
              <div className="flex justify-between"><div><h3 className="font-bold text-white">{d.first_name} {d.last_name}</h3><p className="text-xs text-amber-400">{d.company_name} · {d.tax_id_or_vat}</p></div><span className="px-2.5 py-1 rounded-full text-xs font-bold bg-zinc-800 text-amber-400">{d.status}</span></div>
              <div className="text-xs text-zinc-400">{d.email} · {d.phone} · {d.preferred_language?.toUpperCase()} / {d.preferred_currency}</div>
              <div className="flex gap-2 pt-2">
                <button onClick={() => setStatus(d.id, 'approved')} className="flex-1 bg-emerald-500 text-zinc-950 font-bold py-2 rounded-lg text-xs flex items-center justify-center gap-1 cursor-pointer"><UserCheck className="w-3.5 h-3.5" /> Freischalten</button>
                <button onClick={() => setStatus(d.id, 'blocked')} className="bg-zinc-800 hover:bg-red-950 text-red-400 px-3 py-2 rounded-lg text-xs flex items-center gap-1 cursor-pointer"><UserX className="w-3.5 h-3.5" /> Sperren</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
