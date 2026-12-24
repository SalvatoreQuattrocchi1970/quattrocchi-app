export interface RawOrder { id: string; external_order_id: string | null; vehicle_make: string | null; vehicle_model: string | null; pickup_country: string; pickup_postal_code: string; pickup_city: string; pickup_window_start: string; delivery_country: string; delivery_postal_code: string; delivery_city: string; delivery_window_end: string; distance_km: number | null; revenue_eur: number; }
export interface OptimizerSettings { maxEmptyKmBetweenOrders: number; costPerEmptyKmEur: number; driverSharePercent: number; minProfitEur: number; }
export interface SuggestedTour { tempId: string; title: string; orders: RawOrder[]; totalRevenueEur: number; totalDistanceKm: number; emptyDistanceKm: number; estimatedCostsEur: number; suggestedDriverPayoutEur: number; netProfitEur: number; score: number; }
function estKm(a: RawOrder, b: RawOrder): number {
  const cA = a.delivery_city.trim().toLowerCase(), cB = b.pickup_city.trim().toLowerCase();
  const zA = a.delivery_postal_code.trim(), zB = b.pickup_postal_code.trim();
  if (cA === cB && zA === zB) return 0;
  if (cA === cB) return 12;
  if (a.delivery_country === b.pickup_country && zA.slice(0, 2) === zB.slice(0, 2)) return 35;
  return 999;
}
function isTimeOk(a: RawOrder, b: RawOrder, km: number): boolean {
  return new Date(b.pickup_window_start).getTime() >= new Date(a.delivery_window_end).getTime() + (45 + km) * 60000;
}
export function generateOptimalTours(orders: RawOrder[], s: OptimizerSettings): SuggestedTour[] {
  const res: SuggestedTour[] = [];
  const calc = (chain: RawOrder[], emptyKm: number): SuggestedTour => {
    const rev = chain.reduce((sum, o) => sum + Number(o.revenue_eur || 0), 0);
    const paid = chain.reduce((sum, o) => sum + Number(o.distance_km || 250), 0);
    const costs = Number((emptyKm * s.costPerEmptyKmEur + 25).toFixed(2));
    const payout = Number(((rev - costs) * (s.driverSharePercent / 100)).toFixed(2));
    const profit = Number((rev - costs - payout).toFixed(2));
    const prefix = chain.length > 1 ? chain.length + 'er-Kette' : 'Einzelfahrt';
    const route = [chain[0].pickup_city, ...chain.map(o => o.delivery_city)].join(' -> ');
    return { tempId: chain.map(o => o.id).join('_'), title: prefix + ': ' + route, orders: chain, totalRevenueEur: Number(rev.toFixed(2)), totalDistanceKm: paid + emptyKm, emptyDistanceKm: emptyKm, estimatedCostsEur: costs, suggestedDriverPayoutEur: payout, netProfitEur: profit, score: profit + chain.length * 25 - emptyKm * 0.5 };
  };
  for (let i = 0; i < orders.length; i++) {
    const t1 = calc([orders[i]], 30); if (t1.netProfitEur >= s.minProfitEur) res.push(t1);
    for (let j = 0; j < orders.length; j++) {
      if (i === j) continue;
      const g1 = estKm(orders[i], orders[j]);
      if (g1 <= s.maxEmptyKmBetweenOrders && isTimeOk(orders[i], orders[j], g1)) {
        const t2 = calc([orders[i], orders[j]], g1 + 30); if (t2.netProfitEur >= s.minProfitEur) res.push(t2);
      }
    }
  }
  return res.sort((a, b) => b.score - a.score);
}
