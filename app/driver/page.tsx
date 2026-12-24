'use client';
import React, { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { CheckCircle, LogOut } from 'lucide-react';

export default function DriverPortalPage() {
  const [lang, setLang] = useState<'de' | 'en' | 'it' | 'fr'>('de');
  const [profile, setProfile] = useState<any>(null);
  const [tours, setTours] = useState<any[]>([]);

  useEffect(() => { loadData(); }, []);
  async function loadData() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data: prof } = await supabase.from('profiles').select('*').eq('id', user.id).single();
    if (prof) { setProfile(prof); if (prof.preferred_language) setLang(prof.preferred_language); }
    const { data: tData } = await supabase.from('tours').select('*').order('created_at', { ascending: false });
    if (tData) setTours(tData);
  }

  async function acceptTour(id: string) { if (!profile) return; await supabase.from('tours').update({ assigned_driver_id: profile.id, status: 'assigned' }).eq('id', id); loadData(); }
  async function completeTour(id: string) { await supabase.from('tours').update({ status: 'completed' }).eq('id', id); loadData(); }
  async function logout() { await supabase.auth.signOut(); window.location.href = '/login'; }

  const titles: Record<string, string> = { de: 'Fahrer-Portal', en: 'Driver Portal', it: 'Portale Autista', fr: 'Portail Chauffeur' };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex justify-between items-center bg-zinc-900 p-4 rounded-2xl border border-zinc-800">
          <div><h1 className="font-extrabold text-white">{titles[lang]}</h1><p className="text-xs text-amber-400">QUATTROCCHI</p></div>
          <div className="flex items-center gap-2">
            <select value={lang} onChange={e => setLang(e.target.value as any)} className="bg-zinc-800 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-amber-400"><option value="de">DE</option><option value="en">EN</option><option value="it">IT</option><option value="fr">FR</option></select>
            <button onClick={logout} className="p-2 bg-zinc-800 rounded-lg text-zinc-400 cursor-pointer"><LogOut className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="space-y-4">
          {tours.map(t => (
            <div key={t.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-3">
              <div className="flex justify-between items-start"><h3 className="font-bold text-white">{t.title}</h3><div className="font-extrabold text-amber-400 text-lg">{Number(t.driver_payout_amount).toFixed(2)} €</div></div>
              {t.status === 'offered' && <button onClick={() => acceptTour(t.id)} className="w-full bg-amber-400 text-zinc-950 font-extrabold py-3 rounded-xl text-sm cursor-pointer">Tour annehmen / Accept</button>}
              {t.status === 'assigned' && <button onClick={() => completeTour(t.id)} className="w-full bg-emerald-500 text-zinc-950 font-extrabold py-3 rounded-xl text-sm flex items-center justify-center gap-2 cursor-pointer"><CheckCircle className="w-4 h-4" /> Tour abschließen / Complete</button>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
