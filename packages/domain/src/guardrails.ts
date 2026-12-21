import { DomainError } from './types.ts';
import type { Diet, Dish, Restaurant } from './types.ts';

const TREE_NUTS = ['almond', 'cashew', 'walnut', 'pistachio', 'hazelnut'];
const WORDS: Record<string, string[]> = {
  peanut: ['peanut'], peanuts: ['peanut'], groundnut: ['peanut'], groundnuts: ['peanut'],
  'tree nut': ['tree_nut'], tree_nut: ['tree_nut'], 'tree nuts': ['tree_nut'], nuts: ['peanut', 'tree_nut'],
  dairy: ['dairy'], milk: ['dairy'], gluten: ['gluten'], wheat: ['gluten'], soy: ['soy'],
  egg: ['egg'], eggs: ['egg'], fish: ['fish'], shellfish: ['shellfish'], sesame: ['sesame'],
  ...Object.fromEntries(TREE_NUTS.map(n => [n, ['tree_nut']])),
};

/** Unknown words throw instead of being ignored (G-SYN). */
export function normalise(words: string[]): string[] {
  return [...new Set(words.flatMap(w => {
    const key = w.trim().toLowerCase();
    if (!Object.hasOwn(WORDS, key)) throw new DomainError('ALLERGEN_BLOCKED', `Unknown allergen: ${key}`, 'Ask the user which allergen they mean');
    return WORDS[key];
  }))];
}

const RANK: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
export const stricter = (a: Diet, b: Diet = a): Diet => (RANK[b] > RANK[a] ? b : a);

/** Fails closed: missing data makes a dish ineligible. */
export function assertSafe(dish: Dish, diet: Diet, allergens: string[]): void {
  let found: string[] | undefined;
  try { found = dish.allergens && normalise(dish.allergens); } catch { found = undefined; }
  if (!found || found.some(a => allergens.includes(a)))
    throw new DomainError('ALLERGEN_BLOCKED', `${dish.name} is not safe for these allergens`, 'Choose another dish');
  const eggFree = dish.vegType === 'veg' && !found.includes('egg');
  const ok = diet === 'nonveg' ? dish.vegType !== undefined
    : diet === 'eggetarian' ? dish.vegType === 'veg' || dish.vegType === 'egg'
    : diet === 'veg' ? eggFree
    : eggFree && dish.jainFriendly === true;
  if (!ok) throw new DomainError('DIET_BLOCKED', `${dish.name} does not fit a ${diet} diet`, 'Choose another dish');
}

export function assertOpen(r: Restaurant, now: Date): void {
  const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const [from, to] = r.openHours.split('-');
  const open = r.isOpen && (from <= to ? t >= from && t < to : t >= from || t < to);
  if (!open) throw new DomainError('RESTAURANT_CLOSED', 'Restaurant is closed', 'Pick an open restaurant');
}
