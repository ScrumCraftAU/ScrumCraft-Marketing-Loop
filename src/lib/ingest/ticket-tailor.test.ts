import { test } from "node:test";
import assert from "node:assert/strict";
import { fillRateSnapshot, ordersToObservations, reconcileFrom, type TtEvent, type TtOrder } from "./ticket-tailor.ts";

const unix = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const aud = { base_multiplier: 100, code: "aud" };

test("fill rate covers the near window, upcoming_courses the whole calendar", () => {
  const now = unix("2026-11-07T00:00:00Z");
  const paid = (quantity_total: number, quantity_issued: number) => ({ price: 150000, quantity_total, quantity_issued });
  const course = (over: Partial<TtEvent>): TtEvent => ({ id: "ev", name: "RSM", status: "published", private: "false", hidden: "false", start: { unix: unix("2027-03-04T00:00:00Z"), date: "2027-03-04" }, max_tickets_sold_per_occurrence: null, ticket_types: [paid(10, 0), paid(2, 1)], ...over });
  const events = [
    course({ id: "ev_1" }), // near, 1 of 12, counting every ticket type
    course({ id: "ev_2", name: "RPO", start: { unix: unix("2027-04-01T00:00:00Z"), date: "2027-04-01" }, max_tickets_sold_per_occurrence: 4, ticket_types: [paid(10, 3)] }), // near, the cap wins, 3 of 4
    // Beyond the 180-day horizon: counts toward upcoming_courses but not the fill rate.
    course({ id: "ev_3", start: { unix: unix("2027-10-01T00:00:00Z"), date: "2027-10-01" } }),
    // All left out of both: past, draft, private, hidden and free.
    course({ start: { unix: unix("2026-11-01T00:00:00Z") } }),
    course({ status: "draft" }),
    course({ private: "true" }),
    course({ hidden: "true" }),
    course({ ticket_types: [{ price: 0, quantity_total: 100, quantity_issued: 50 }] }),
  ];
  const obs = fillRateSnapshot(events, "2026-11-06", now);
  const v = (key: string, dim: string) => obs.find((o) => o.metric_key === key && o.dimension === dim)?.value;
  assert.equal(obs.length, 4);
  assert.equal(v("ticket_tailor.upcoming_courses", ""), 3); // the two near courses plus the far one
  assert.equal(v("ticket_tailor.fill_rate", ""), 4 / 16);
  assert.equal(v("ticket_tailor.fill_rate", "course:rsm 2027-03-04"), 1 / 12);
  assert.equal(v("ticket_tailor.fill_rate", "course:rpo 2027-04-01"), 3 / 4);
  // Nothing upcoming: count 0, and no fill rate rows (0% would read as a course that isn't selling).
  assert.deepEqual(fillRateSnapshot([], "2026-11-06", now), [{ metric_key: "ticket_tailor.upcoming_courses", date: "2026-11-06", dimension: "", value: 0 }]);
});

test("paid bookings, seats, revenue, free sign-ups and unpaid orders per Adelaide day", () => {
  const days = ["2026-05-12", "2026-05-13"];
  const orders: TtOrder[] = [
    // 12 May 9:19am Adelaide: one Scrum@Scale seat, $1,500
    { id: "or_1", created_at: unix("2026-05-11T23:49:09Z"), status: "completed", total: 150000, currency: aud, issued_tickets: [{ status: "valid" }] },
    // 12 May: certification package (store product, no ticket), $199
    { id: "or_2", created_at: unix("2026-05-12T03:00:00Z"), status: "completed", total: 19900, currency: aud, issued_tickets: null },
    // 13 May Adelaide (14:40 UTC on the 12th): offline payment (Zip or bank transfer) not yet received, partly refunded: unpaid, not revenue (SCM-438)
    { id: "or_3", created_at: unix("2026-05-12T14:40:00Z"), status: "pending", total: 22500, refund_amount: 2500, currency: aud, issued_tickets: [{ status: "valid" }, { status: "voided" }] },
    // 13 May: free Registered Scrum Basics sign-up
    { id: "or_4", created_at: unix("2026-05-13T01:00:00Z"), status: "completed", total: 0, currency: aud },
    // cancelled test order: ignored
    { id: "or_5", created_at: unix("2026-05-13T02:00:00Z"), status: "cancelled", total: 0, currency: aud },
    // outside the window: ignored
    { id: "or_6", created_at: unix("2026-04-01T02:00:00Z"), status: "completed", total: 19900, currency: aud },
  ];
  const { observations, warnings } = ordersToObservations(orders, days);
  const v = (k: string, d: string) => observations.find((o) => o.metric_key === k && o.date === d)?.value;
  assert.deepEqual(warnings, []);
  assert.equal(v("ticket_tailor.orders", "2026-05-12"), 2);
  assert.equal(v("ticket_tailor.revenue", "2026-05-12"), 1699);
  assert.equal(v("ticket_tailor.tickets", "2026-05-12"), 1);
  assert.equal(v("ticket_tailor.orders", "2026-05-13"), 0);
  assert.equal(v("ticket_tailor.revenue", "2026-05-13"), 0);
  assert.equal(v("ticket_tailor.tickets", "2026-05-13"), 0);
  assert.equal(v("ticket_tailor.unpaid_orders", "2026-05-13"), 1);
  assert.equal(v("ticket_tailor.unpaid_revenue", "2026-05-13"), 200);
  assert.equal(v("ticket_tailor.unpaid_orders", "2026-05-12"), 0);
  assert.equal(v("ticket_tailor.free_signups", "2026-05-13"), 1);
  assert.equal(v("ticket_tailor.free_signups", "2026-05-12"), 0);
  assert.equal(observations.length, 12);
});

test("a pending order paid later moves from unpaid to paid revenue, counted once", () => {
  const days = ["2026-10-20"];
  const order = (status: string): TtOrder => ({ id: "or_85522597", created_at: unix("2026-10-19T21:08:58Z"), status, total: 150000, currency: aud, issued_tickets: [{ status: "valid" }] });
  const v = (obs: { metric_key: string; value: number }[], k: string) => obs.find((o) => o.metric_key === k)?.value;
  const before = ordersToObservations([order("pending")], days).observations;
  assert.equal(v(before, "ticket_tailor.revenue"), 0);
  assert.equal(v(before, "ticket_tailor.unpaid_revenue"), 1500);
  const after = ordersToObservations([order("completed")], days).observations;
  assert.equal(v(after, "ticket_tailor.revenue"), 1500);
  assert.equal(v(after, "ticket_tailor.orders"), 1);
  assert.equal(v(after, "ticket_tailor.unpaid_revenue"), 0);
  const cancelled = ordersToObservations([order("cancelled")], days).observations;
  assert.equal(v(cancelled, "ticket_tailor.revenue"), 0);
  assert.equal(v(cancelled, "ticket_tailor.unpaid_revenue"), 0);
});

test("reconcileFrom widens the pull window back to the oldest unpaid order day", () => {
  assert.equal(reconcileFrom("2026-11-26", [], "2026-12-09"), null);
  assert.equal(reconcileFrom("2026-11-26", ["2026-12-01", null], "2026-12-09"), null);
  assert.equal(reconcileFrom("2026-11-26", ["2026-11-09", "2026-10-20"], "2026-12-09"), 51);
  assert.equal(reconcileFrom("2026-11-26", ["2025-01-01"], "2026-12-09"), 400);
});
