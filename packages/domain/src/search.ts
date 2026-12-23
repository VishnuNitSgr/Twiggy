import { assertOpen, assertSafe, normalise } from './guardrails.ts';
import { etaMinutes } from './ordering.ts';
import type { Store } from './ordering.ts';
import { DomainError } from './types.ts';
import type { Dish, Profile, Restaurant } from './types.ts';

export type Filters = { cuisine?: string; vegOnly?: boolean; maxPrice?: number; minRating?: number; maxEtaMin?: number;
  spice?: number; excludeAllergens?: string[]; query?: string; limit?: number };
type R = Restaurant & { name: string; city: string; cuisine: string; rating: number };
type D = Dish & { spiceLevel: number; rating: number };

function safe(d: Dish, p: Profile, extra: string[]): boolean {
  try { assertSafe(d, p.diet, extra); return true; }
  catch (e) { if (e instanceof DomainError) return false; throw e; }
}
const blocked = (p: Profile, more: string[] = []) => [...normalise(p.allergens), ...normalise(more)];
const isOpen = (r: Restaurant, now: Date) => { try { assertOpen(r, now); return true; } catch { return false; } };

export function search(s: Store, p: Profile & { city: string }, f: Filters = {}, now = new Date()) {
  const no = blocked(p, f.excludeAllergens);
  const q = f.query?.toLowerCase();
  const dishes = [...s.dishes.values()] as D[];
  return ([...s.restaurants.values()] as R[])
    .filter(r => r.city === p.city && r.rating >= (f.minRating ?? 0)
      && (!f.cuisine || r.cuisine.toLowerCase() === f.cuisine.toLowerCase()))
    .map(r => {
      const matches = dishes.filter(d => d.restaurantId === r.id && safe(d, p, no)
        && (!f.vegOnly || d.vegType === 'veg') && d.price <= (f.maxPrice ?? Infinity)
        && d.spiceLevel >= (f.spice ?? 1) && (!q || d.name.toLowerCase().includes(q)))
        .map(d => ({ id: d.id, name: d.name, price: d.price, spice_level: d.spiceLevel, eta_min: etaMinutes(r, p, d.prepMin) }))
        .filter(d => d.eta_min <= (f.maxEtaMin ?? Infinity));
      return { id: r.id, name: r.name, rating: r.rating, is_open: isOpen(r, now),
        eta_min: Math.min(...matches.map(d => d.eta_min)), dishes: matches.slice(0, 3) };
    })
    .filter(r => r.dishes.length)
    .sort((a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating)
    .slice(0, f.limit ?? 5);
}

export function menu(s: Store, p: Profile, restaurantId: string, exclude: string[] = []) {
  if (!s.restaurants.has(restaurantId)) throw new DomainError('NOT_FOUND', 'Restaurant not found', 'Search again');
  const no = blocked(p, exclude);
  const all = [...s.dishes.values()].filter(d => d.restaurantId === restaurantId);
  const dishes = all.filter(d => safe(d, p, no));
  return { dishes, hidden_count: all.length - dishes.length };
}
