import { cancelOrder } from './ordering.ts';
import type { Order, Store } from './ordering.ts';
import { DomainError } from './types.ts';
import type { Status } from './types.ts';

/** Status comes from timestamps, so no background job is needed (API-6). */
export function refresh(o: Order, now: Date, speed = 1) {
  const eta = (o.etaAt.getTime() - o.placedAt.getTime()) / 60_000;
  const steps: [Status, number][] = [['PLACED', 0], ['ACCEPTED', 1], ['PREPARING', 3], ['OUT_FOR_DELIVERY', Math.max(4, eta * 0.6)], ['DELIVERED', Math.max(5, eta)]];
  const at = (min: number) => new Date(o.placedAt.getTime() + (min * 60_000) / speed);
  const timeline = steps.filter(([, m]) => at(m) <= now).map(([status, m]) => ({ status, at: at(m).toISOString() }));
  if (o.status !== 'CANCELLED') o.status = timeline.at(-1)!.status;
  return { order_id: o.id, status: o.status, eta_at: o.etaAt.toISOString(),
    timeline: o.status === 'CANCELLED' ? [{ status: 'CANCELLED' as const, at: now.toISOString() }] : timeline };
}

function find(s: Store, userId: string, orderId?: string): Order {
  const mine = [...s.orders.values()].filter(o => o.userId === userId);
  const o = orderId ? mine.find(x => x.id === orderId) : mine.at(-1);
  if (!o) throw new DomainError('NOT_FOUND', 'Order not found', 'Check the order id');
  return o;
}

export const track = (s: Store, userId: string, orderId?: string, now = new Date(), speed = 1) => refresh(find(s, userId, orderId), now, speed);

export function cancel(s: Store, userId: string, orderId: string, now = new Date(), speed = 1) {
  refresh(find(s, userId, orderId), now, speed);
  return cancelOrder(s, userId, orderId);
}
