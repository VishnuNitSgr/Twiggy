import { readFileSync } from 'node:fs';
import type { Store } from './ordering.ts';

const read = (name: string): any[] => JSON.parse(readFileSync(new URL(`../../../data/${name}.json`, import.meta.url), 'utf8'));

const clean = (s: string) => s.replace(/[\u0000-\u001f<>`*_\[\]{}]/g, '').slice(0, 80);

/** Loads the dataset, keeping its ids. Descriptions are dropped so they can never reach a model (G-INJ). */
export function loadStore(): Store {
  return {
    restaurants: new Map(read('restaurants').map(r => [r.id, { id: r.id, name: clean(r.name), city: r.city, cuisine: r.cuisine,
      lat: r.lat, lng: r.lng, rating: r.rating, openHours: r.open_hours, isOpen: r.is_open }])),
    dishes: new Map(read('dishes').map(d => [d.id, { id: d.id, restaurantId: d.restaurant_id, name: clean(d.name), price: d.price,
      vegType: d.veg_type, jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens,
      prepMin: d.prep_minutes, rating: d.rating }])),
    profiles: new Map(), carts: new Map(), confirmations: new Map(), orders: new Map(),
  };
}
