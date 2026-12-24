'use client';
import React, { useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { Lock, UserPlus } from 'lucide-react';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reg, setReg] = useState({ first_name: '', last_name: '', company_name: '', tax_id_or_vat: '', phone: '', home_base_city: '', preferred_language: 'de', preferred_currency: 'EUR' });

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setMsg('');
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) { setMsg('Anmeldung fehlgeschlagen: ' + (error?.message || 'Zugangsdaten prüfen')); setLoading(false); return; }
    if (email.trim().toLowerCase() === 'quattrocchi-fahrzeugtransferlogistik@gmx.ch') {
      window.location.href = '/';
      return;
    }
    const { data: profile, error: profErr } = await supabase.from('profiles').select('role, status').eq('id', data.user.id).maybeSingle();
    if (profErr) { setMsg('DB-Info: ' + profErr.message); setLoading(false); return; }
    if (profile?.role === 'admin') window.location.href = '/';
    else if (profile?.status === 'approved') window.location.href = '/driver';
    else { await supabase.auth.signOut(); setMsg('Status: ' + (profile?.status || 'in Prüfung')); }
    setLoading(false);
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault(); setLoading(true); setMsg('');
    const { data: authData, error: authError } = await supabase.auth.signUp({ email, password });
    if (authError || !authData.user) { setMsg('Fehler: ' + (authError?.message || 'Registrierung fehlgeschlagen')); setLoading(false); return; }
    const { error: profErr } = await supabase.from('profiles').insert([{ id: authData.user.id, role: 'driver', status: 'pending', email, ...reg }]);
    if (profErr) setMsg('Profilfehler: ' + profErr.message);
    else { setMsg('Bewerbung erfolgreich! Quattrocchi schaltet dich frei.'); setMode('login'); }
    setLoading(false);
  }

  const btnActive = "py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 bg-amber-400 text-zinc-950 cursor-pointer";
  const btnIdle = "py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 bg-transparent text-zinc-400 cursor-pointer";

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-zinc-900 border border-zinc-800 rounded-2xl p-8 shadow-2xl">
        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-amber-400 text-zinc-950 font-black text-2xl flex items-center justify-center mx-auto mb-3">Q</div>
          <h1 className="text-2xl font-extrabold text-white">QUATTROCCHI TOURENPLANER</h1>
          <p className="text-xs text-amber-400 uppercase tracking-widest mt-1">European Vehicle Transfer</p>
        </div>
        <div className="grid grid-cols-2 bg-zinc-950 p-1 rounded-xl border border-zinc-800 mb-6">
          <button type="button" onClick={() => setMode('login')} className={mode === 'login' ? btnActive : btnIdle}><Lock className="w-4 h-4" /> Anmelden</button>
          <button type="button" onClick={() => setMode('register')} className={mode === 'register' ? btnActive : btnIdle}><UserPlus className="w-4 h-4" /> Fahrer werden</button>
        </div>
        {msg && <div className="mb-4 p-3 rounded-xl bg-zinc-800 border border-amber-400 text-amber-300 text-xs">{msg}</div>}
        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="E-Mail-Adresse" className="w-full bg-zinc-800 border border-zinc-700 rounded-xl p-3 text-sm text-white" />
            <input type="password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="Passwort" className="w-full bg-zinc-800 border border-zinc-700 rounded-xl p-3 text-sm text-white" />
            <button type="submit" disabled={loading} className="w-full bg-amber-400 text-zinc-950 font-extrabold py-3.5 rounded-xl text-sm cursor-pointer">{loading ? 'Prüfe...' : 'Einloggen'}</button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input type="text" required placeholder="Vorname *" value={reg.first_name} onChange={e => setReg({ ...reg, first_name: e.target.value })} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white" />
              <input type="text" required placeholder="Nachname *" value={reg.last_name} onChange={e => setReg({ ...reg, last_name: e.target.value })} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="text" required placeholder="Firma *" value={reg.company_name} onChange={e => setReg({ ...reg, company_name: e.target.value })} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white" />
              <input type="text" required placeholder="USt-IdNr. *" value={reg.tax_id_or_vat} onChange={e => setReg({ ...reg, tax_id_or_vat: e.target.value })} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input type="email" required placeholder="E-Mail *" value={email} onChange={e => setEmail(e.target.value)} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white" />
              <input type="tel" required placeholder="Telefon *" value={reg.phone} onChange={e => setReg({ ...reg, phone: e.target.value })} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <input type="text" placeholder="Stadt" value={reg.home_base_city} onChange={e => setReg({ ...reg, home_base_city: e.target.value })} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white" />
              <select value={reg.preferred_language} onChange={e => setReg({ ...reg, preferred_language: e.target.value })} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white"><option value="de">DE</option><option value="en">EN</option><option value="it">IT</option><option value="fr">FR</option></select>
              <select value={reg.preferred_currency} onChange={e => setReg({ ...reg, preferred_currency: e.target.value })} className="bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white"><option value="EUR">EUR</option><option value="CHF">CHF</option></select>
            </div>
            <input type="password" required minLength={6} placeholder="Passwort (min. 6 Zeichen) *" value={password} onChange={e => setPassword(e.target.value)} className="w-full bg-zinc-800 border border-zinc-700 rounded-xl p-2.5 text-sm text-white" />
            <button type="submit" disabled={loading} className="w-full bg-amber-400 text-zinc-950 font-extrabold py-3 rounded-xl text-sm cursor-pointer">{loading ? 'Sende...' : 'Als Subunternehmer bewerben'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
