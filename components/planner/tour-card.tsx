'use client';
import { CheckCircle, Clock, Train, TrainFront, Car, Hourglass, Home } from 'lucide-react';
import type { ChainTour, TourStep } from '@/lib/chainPlanner';

const fmtTime = (s: string) =>
  new Date(s).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const eur = (n: number) => n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

function durationLabel(hours: number) {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return `${h} h ${m.toString().padStart(2, '0')} min`;
}

function StepIcon({ step }: { step: TourStep }) {
  const cls = 'w-4 h-4';
  if (step.kind === 'auftrag') return <Car className={cls} aria-hidden="true" />;
  if (step.kind === 'warten') return <Hourglass className={cls} aria-hidden="true" />;
  if (step.kind === 'rueck') return <Home className={cls} aria-hidden="true" />;
  return step.mode === 'Fernverkehr' ? <TrainFront className={cls} aria-hidden="true" /> : <Train className={cls} aria-hidden="true" />;
}

const KIND_LABEL: Record<TourStep['kind'], string> = {
  hin: 'Hinfahrt',
  auftrag: 'Überführung',
  transfer: 'Transfer',
  rueck: 'Rückfahrt',
  warten: 'Wartezeit',
};

interface Props {
  tour: ChainTour;
  rank: number;
  drivers: { id: string; first_name: string | null; last_name: string | null }[];
  selectedDriver: string;
  onSelectDriver: (id: string) => void;
  onApprove: () => void;
  busy: boolean;
}

export function TourCard({ tour, rank, drivers, selectedDriver, onSelectDriver, onApprove, busy }: Props) {
  const selectId = `driver-${tour.tempId}`;
  return (
    <article className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 p-5">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-xs font-semibold text-amber-400">#{rank} · {fmtTime(tour.startsAt)} bis {fmtTime(tour.endsAt)}</span>
          <h3 className="text-lg font-bold text-white text-pretty">{tour.title}</h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {tour.vehicleKm} km Überführung · {tour.transitKm} km Bahn/ÖPNV · Dauer {durationLabel(tour.durationHours)}
          </p>
        </div>
        <div className="flex flex-col items-start md:items-end shrink-0">
          <span className="text-xs text-zinc-400">Netto-Stundenlohn</span>
          <span className="text-3xl font-extrabold text-amber-400 tabular-nums">{eur(tour.hourlyWageEur)}<span className="text-base text-zinc-400">/h</span></span>
        </div>
      </div>

      <dl className="grid grid-cols-2 md:grid-cols-4 gap-px bg-zinc-800 border-y border-zinc-800">
        <div className="bg-zinc-900 px-5 py-3"><dt className="text-xs text-zinc-400">Gesamtumsatz</dt><dd className="font-bold text-white tabular-nums">{eur(tour.revenueEur)}</dd></div>
        <div className="bg-zinc-900 px-5 py-3"><dt className="text-xs text-zinc-400">Ticketkosten (geschätzt)</dt><dd className="font-bold text-white tabular-nums">{eur(tour.ticketCostEur)}</dd></div>
        <div className="bg-zinc-900 px-5 py-3"><dt className="text-xs text-zinc-400">Reingewinn</dt><dd className="font-bold text-emerald-400 tabular-nums">{eur(tour.netProfitEur)}</dd></div>
        <div className="bg-zinc-900 px-5 py-3"><dt className="text-xs text-zinc-400">Gesamtdauer</dt><dd className="font-bold text-white tabular-nums">{durationLabel(tour.durationHours)}</dd></div>
      </dl>

      <ol className="flex flex-col p-5 gap-3" aria-label="Zeitplan">
        {tour.steps.map((step, i) => (
          <li key={i} className="flex gap-3">
            <div className={`flex items-center justify-center w-8 h-8 rounded-lg shrink-0 ${step.kind === 'auftrag' ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-800 text-zinc-300'}`}>
              <StepIcon step={step} />
            </div>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-1 md:gap-4 flex-1 min-w-0">
              <div className="flex flex-col min-w-0">
                <span className="text-xs font-semibold text-zinc-400">{KIND_LABEL[step.kind]} · {step.mode}</span>
                <span className="text-sm text-zinc-100 leading-relaxed">{step.label}</span>
              </div>
              <div className="flex items-center gap-3 text-xs text-zinc-400 shrink-0 tabular-nums">
                <span className="flex items-center gap-1"><Clock className="w-3 h-3" aria-hidden="true" />{fmtTime(step.start)} – {fmtTime(step.end).split(', ').pop()}</span>
                {step.km > 0 && <span>{Math.round(step.km)} km</span>}
                {step.kind !== 'auftrag' && step.kind !== 'warten' && (
                  <span className={step.costEur > 0 ? 'text-zinc-100' : 'text-emerald-400'}>{step.costEur > 0 ? eur(step.costEur) : 'D-Ticket'}</span>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>

      <div className="flex flex-col md:flex-row md:items-end gap-3 p-5 border-t border-zinc-800">
        <div className="flex flex-col gap-1 flex-1">
          <label htmlFor={selectId} className="text-xs text-zinc-400">Fahrer zuweisen</label>
          <select id={selectId} value={selectedDriver} onChange={e => onSelectDriver(e.target.value)} className="w-full bg-zinc-800 border border-zinc-700 rounded-lg p-2 text-sm text-white">
            <option value="">Offene Freigabe (alle Fahrer)</option>
            {drivers.map(d => <option key={d.id} value={d.id}>{d.first_name} {d.last_name}</option>)}
          </select>
        </div>
        <button onClick={onApprove} disabled={busy} className="md:w-56 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 font-extrabold py-2.5 px-4 rounded-xl text-sm flex items-center justify-center gap-2 cursor-pointer">
          <CheckCircle className="w-4 h-4" aria-hidden="true" /> {busy ? 'Wird freigegeben…' : 'Tour freigeben'}
        </button>
      </div>
    </article>
  );
}
