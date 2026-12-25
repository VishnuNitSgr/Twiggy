import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { addToCart, etaMinutes, placeOrder, previewOrder } from '../../../packages/domain/src/ordering.ts';
import type { Store } from '../../../packages/domain/src/ordering.ts';
import { menu, search } from '../../../packages/domain/src/search.ts';
import { cancel, track } from '../../../packages/domain/src/lifecycle.ts';
import { normalise, stricter } from '../../../packages/domain/src/guardrails.ts';
import { DomainError } from '../../../packages/domain/src/types.ts';

export function cartView(s: Store, p: any) {
  const c = s.carts.get(p.userId);
  const items = [...(c?.items ?? [])].map(([id, qty]) => ({ dish_id: id, name: (s.dishes.get(id) as any).name as string, price: s.dishes.get(id)!.price, qty }));
  const r = c && s.restaurants.get(c.restaurantId!);
  const eta = items.length ? etaMinutes(r!, p, Math.max(...items.map(i => s.dishes.get(i.dish_id)!.prepMin))) : 0;
  return { items, total: items.reduce((t, i) => t + i.price * i.qty, 0), eta_min: eta,
    constraints: { diet: stricter(p.diet, c?.diet), allergens: [...normalise(p.allergens), ...(c?.extraAllergens ?? [])], budget: c?.budget ?? p.budget ?? null },
    warnings: [] as string[] };
}

export function buildMcp(s: Store, p: any, now: () => Date) {
  const server = new McpServer({ name: 'twiggy', version: '0.1.0' });
  const speed = Number(process.env.SIM_SPEED) || 1;
  const str = z.string(), n = z.number();
  const diet = z.enum(['nonveg', 'eggetarian', 'veg', 'jain']);
  const status = z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']);
  const hit = z.object({ id: str, name: str, price: n, spice_level: n, eta_min: n });
  const place = z.object({ id: str, name: str, rating: n, is_open: z.boolean(), eta_min: n, dishes: z.array(hit) });
  const dish = z.object({ id: str, restaurantId: str, name: str, price: n, vegType: str, jainFriendly: z.boolean(),
    spiceLevel: n, allergens: z.array(str), prepMin: n, rating: n });
  const words = z.array(str).max(10).optional(), money = n.positive().optional();

  const tool = (name: string, description: string, inputSchema: any, outputSchema: any, run: (a: any) => object) =>
    server.registerTool(name, { description, inputSchema, outputSchema }, async (a: any) => {
      try {
        const out: any = JSON.parse(JSON.stringify(run(a)));
        return { structuredContent: out, content: [{ type: 'text' as const, text: JSON.stringify(out) }] };
      } catch (e) {
        const err = e instanceof DomainError ? { code: e.code, message: e.message, next_step: e.nextStep }
          : { code: 'BAD_REQUEST', message: 'Request failed', next_step: 'Check the arguments' };
        return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(err) }] };
      }
    });

  const view = () => cartView(s, p);
  const cartOut = { items: z.array(z.object({ dish_id: str, name: str, price: n, qty: n })), total: n, eta_min: n,
    constraints: z.object({ diet, allergens: z.array(str), budget: n.nullable() }), warnings: z.array(str) };
  const orderOut = { order_id: str, status, eta_at: str, timeline: z.array(z.object({ status, at: str })) };

  tool('search_restaurants', 'Find restaurants in the user’s city with dishes that are safe for them.',
    { cuisine: str.optional(), veg_only: z.boolean().optional(), max_price: money, min_rating: n.optional(), max_eta_min: money,
      spice: n.int().min(1).max(5).optional(), exclude_allergens: words, query: str.max(80).optional(), limit: n.int().min(1).max(20).optional() },
    { restaurants: z.array(place) },
    a => ({ restaurants: search(s, p, { ...a, vegOnly: a.veg_only, maxPrice: a.max_price, minRating: a.min_rating, maxEtaMin: a.max_eta_min, excludeAllergens: a.exclude_allergens }, now()) }));

  tool('get_menu', 'Dishes at one restaurant that this user can eat.', { restaurant_id: str, exclude_allergens: words },
    { dishes: z.array(dish), hidden_count: n }, a => menu(s, p, a.restaurant_id, a.exclude_allergens));

  tool('add_to_cart', 'Set a dish quantity (0 removes). Set budget only to a figure the user stated. Set replace_cart only after the user agrees.',
    { dish_id: str, qty: n.int().min(0).max(20), exclude_allergens: words, diet: z.enum(['nonveg', 'eggetarian', 'veg', 'jain']).optional(), budget: money, replace_cart: z.boolean().optional() },
    cartOut, a => { addToCart(s, p.userId, { ...a, dishId: a.dish_id, excludeAllergens: a.exclude_allergens, replaceCart: a.replace_cart }, now()); return view(); });

  tool('view_cart', 'Show the cart and active constraints.', {}, cartOut, view);

  tool('preview_order', 'Get a confirmation id. Show the preview to the user and wait for approval before place_order. Set acknowledge_high_value only after the user agrees to an amount above 2000.',
    { acknowledge_high_value: z.boolean().optional() },
    { confirmation_id: str, expires_at: str, items: z.array(z.object({ dishId: str, name: str, unitPrice: n, qty: n })), total: n, eta_min: n, address: str },
    a => { const v = previewOrder(s, p.userId, a.acknowledge_high_value, now());
      return { confirmation_id: v.confirmationId, expires_at: v.expiresAt, items: v.items, total: v.total, eta_min: v.etaMin, address: p.address ?? `${p.city} city centre` }; });

  tool('place_order', 'Place the order. Only after the user has approved the preview.', { confirmation_id: str },
    { order_id: str, status, eta_at: str },
    a => { const o = placeOrder(s, p.userId, a.confirmation_id, now()); return { order_id: o.id, status: o.status, eta_at: o.etaAt }; });

  tool('track_order', 'Track an order (latest if no id).', { order_id: str.optional() }, orderOut,
    a => track(s, p.userId, a.order_id, now(), speed));

  tool('cancel_order', 'Cancel an order that is PLACED or ACCEPTED.', { order_id: str }, { order_id: str, status },
    a => { const o = cancel(s, p.userId, a.order_id, now(), speed); return { order_id: o.id, status: o.status }; });

  return server;
}
