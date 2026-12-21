import { readFileSync } from 'node:fs';
import type { Store } from './ordering.ts';

const read = (name: string): any[] => JSON.parse(readFileSync(new URL(`../../../data/${name}.json`, import.meta.url), 'utf8'));

/** Loads the dataset, keeping its ids. Descriptions are dropped so they can never reach a model (G-INJ). */
export function loadStore(): Store {
  return {
    restaurants: new Map(read('restaurants').map(r => [r.id, { id: r.id, name: r.name, city: r.city, cuisine: r.cuisine,
      lat: r.lat, lng: r.lng, rating: r.rating, openHours: r.open_hours, isOpen: r.is_open }])),
    dishes: new Map(read('dishes').map(d => [d.id, { id: d.id, restaurantId: d.restaurant_id, name: d.name, price: d.price,
      vegType: d.veg_type, jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens,
      prepMin: d.prep_minutes, rating: d.rating }])),
    profiles: new Map(), carts: new Map(), confirmations: new Map(), orders: new Map(),
  };
}
