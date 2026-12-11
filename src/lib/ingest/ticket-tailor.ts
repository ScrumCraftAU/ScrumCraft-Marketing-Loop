/**
 * Ticket Tailor orders → daily metric observations (SCM-169). Pure helpers, kept
 * dependency-free for `node --test`; the API calls live in ticket-tailor-pull.ts.
 *
 * Counting rules (Ticket Tailor is the source of truth for bookings):
 *   - bookings  = paid orders (total > 0) with status completed; cancelled orders don't count
 *   - seats     = valid issued event tickets on those orders
 *   - revenue   = order total less refunds, AUD incl. GST (Ticket Tailor's own total), paid orders only
 *   - unpaid    = orders still pending (offline payment: Zip pay later or bank transfer not yet
 *                 received), counted apart as unpaid_orders / unpaid_revenue and NOT in revenue
 *                 (SCM-438, 10 Dec 2026). When one is paid Ticket Tailor marks it completed and the
 *                 next pull moves it from unpaid to paid on its order day (see reconcileFrom).
 *   - free sign-ups = $0 completed orders (e.g. the free Registered Scrum Basics), a lead
 *                 signal kept apart from bookings
 * Each order counts on the Adelaide day it was created.
 */
import type { Observation } from "./ga4.ts";
import { adelaideDay } from "./days.ts";

export interface TtOrder {
  id: string;
  created_at: number; // unix seconds
  status: string;
  total: number; // minor units (cents)
  refund_amount?: number | null;
  currency?: { base_multiplier?: number; code?: string } | null;
  issued_tickets?: { status?: string }[] | null;
}

export interface TtEvent {
  id: string;
  name?: string | null;
  status?: string | null;
  private?: string | boolean | null;
  hidden?: string | boolean | null;
  start?: { unix?: number | null; date?: string | null } | null;
  max_tickets_sold_per_occurrence?: number | null;
  ticket_types?: { price?: number | null; quantity_issued?: number | null; quantity_total?: number | null }[] | null;
}

/** Courses are scheduled months ahead, so 60 days would often show nothing (SCM-311, 7 Nov 2026). */
export const FILL_RATE_HORIZON_DAYS = 180;

const isYes = (v: string | boolean | null | undefined) => v === true || v === "true";

/**
 * Course calendar snapshot, two daily signals:
 *  - ticket_tailor.upcoming_courses: how many published paid public courses are scheduled ahead,
 *    with NO horizon cap, so the loop sees the whole calendar and not just the near window. Without
 *    this the fill rate below reads as the entire calendar (it reported "only two public dates" when
 *    five were scheduled, because the other three start beyond the horizon).
 *  - ticket_tailor.fill_rate: seats sold / capacity for the courses starting within
 *    FILL_RATE_HORIZON_DAYS, overall and per course (course:<name> <date>). Capacity is the event's
 *    ticket cap if it has one, otherwise the ticket types added up. Free events are left out, they're
 *    sign-ups rather than seats. With no upcoming near-term course no fill rate is stored, because 0%
 *    would read as a course that isn't selling; the count is still stored (0 = nothing scheduled).
 */
export function fillRateSnapshot(events: TtEvent[], day: string, nowUnix: number): Observation[] {
  const until = nowUnix + FILL_RATE_HORIZON_DAYS * 86_400;
  const upcoming = events.flatMap((e) => {
    const start = e.start?.unix ?? 0;
    const types = e.ticket_types ?? [];
    if (start < nowUnix || e.status !== "published" || isYes(e.private) || isYes(e.hidden)) return [];
    if (!types.some((t) => (t.price ?? 0) > 0)) return [];
    const capacity = e.max_tickets_sold_per_occurrence || types.reduce((sum, t) => sum + (t.quantity_total ?? 0), 0);
    if (capacity <= 0) return [];
    return [{ label: `${(e.name ?? e.id).trim().toLowerCase()} ${e.start?.date ?? ""}`.trim(), capacity, sold: types.reduce((sum, t) => sum + (t.quantity_issued ?? 0), 0), start }];
  });
  const out: Observation[] = [{ metric_key: "ticket_tailor.upcoming_courses", date: day, dimension: "", value: upcoming.length }];
  const near = upcoming.filter((c) => c.start < until);
  if (near.length) {
    const metric_key = "ticket_tailor.fill_rate";
    const total = (key: "sold" | "capacity") => near.reduce((sum, c) => sum + c[key], 0);
    out.push(
      { metric_key, date: day, dimension: "", value: total("sold") / total("capacity") },
      ...near.map((c) => ({ metric_key, date: day, dimension: `course:${c.label}`, value: c.sold / c.capacity })),
    );
  }
  return out;
}

/**
 * Earliest Adelaide day a pull must reach back to, so an order paid long after it was booked moves
 * from unpaid to paid revenue on its order day. `unpaidDays` are the order days of orders pending
 * now and of days already stored with unpaid orders (those orders may just have been paid).
 * Returns null when the normal window already covers them. Capped at `maxDays` back.
 */
export function reconcileFrom(windowStart: string, unpaidDays: (string | null | undefined)[], yesterday: string, maxDays = 400): number | null {
  const earliest = unpaidDays.filter((d): d is string => !!d && d < windowStart).sort()[0];
  if (!earliest) return null;
  const span = Math.round((Date.parse(yesterday) - Date.parse(earliest)) / 86_400_000) + 1;
  return Math.min(span, maxDays);
}

export function ordersToObservations(orders: TtOrder[], days: string[]): { observations: Observation[]; warnings: string[] } {
  const warnings: string[] = [];
  const zero = () => new Map(days.map((d) => [d, 0]));
  const bookings = zero(), seats = zero(), revenue = zero(), free = zero(), unpaid = zero(), unpaidRevenue = zero();

  for (const o of orders) {
    const day = adelaideDay(o.created_at * 1000);
    if (!day || !bookings.has(day) || (o.status !== "completed" && o.status !== "pending")) continue;
    const multiplier = o.currency?.base_multiplier || 100;
    if (o.currency?.code && o.currency.code.toLowerCase() !== "aud") warnings.push(`order ${o.id} is in ${o.currency.code}, counted as AUD`);
    const net = (o.total - (o.refund_amount ?? 0)) / multiplier;
    if (o.status === "pending") {
      if (o.total > 0) {
        unpaid.set(day, unpaid.get(day)! + 1);
        unpaidRevenue.set(day, unpaidRevenue.get(day)! + net);
      }
    } else if (o.total > 0) {
      bookings.set(day, bookings.get(day)! + 1);
      revenue.set(day, revenue.get(day)! + net);
      seats.set(day, seats.get(day)! + (o.issued_tickets ?? []).filter((t) => (t.status ?? "valid") === "valid").length);
    } else {
      free.set(day, free.get(day)! + 1);
    }
  }

  const rows = (key: string, m: Map<string, number>) => [...m].map(([date, value]) => ({ metric_key: key, date, dimension: "", value }));
  return {
    observations: [
      ...rows("ticket_tailor.orders", bookings),
      ...rows("ticket_tailor.tickets", seats),
      ...rows("ticket_tailor.revenue", revenue),
      ...rows("ticket_tailor.free_signups", free),
      ...rows("ticket_tailor.unpaid_orders", unpaid),
      ...rows("ticket_tailor.unpaid_revenue", unpaidRevenue),
    ],
    warnings: [...new Set(warnings)],
  };
}
