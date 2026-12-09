-- Unpaid offline orders kept out of booking revenue (SCM-438, 10 Dec 2026).
--
-- Ticket Tailor marks an order "pending" when the buyer picks an offline payment (Zip pay later or a
-- bank transfer invoice) and no money has arrived yet. The pull counted pending orders as bookings and
-- revenue, so $5,500 of unpaid Zip bookings (two overseas buyers who never applied for Zip) sat in
-- marketing-sourced revenue. Bookings, seats and revenue now count completed (paid) orders only, and
-- pending orders are reported apart. When a pending order is paid, Ticket Tailor marks it completed and
-- the next pull, which reaches back to the oldest unpaid order day, moves it into revenue on its order day.
update public.metrics set description = 'Paid Ticket Tailor orders (completed), by order date. Unpaid offline orders are in ticket_tailor.unpaid_orders' where key = 'ticket_tailor.orders';
update public.metrics set description = 'Valid event tickets on paid (completed) Ticket Tailor orders' where key = 'ticket_tailor.tickets';
update public.metrics set description = 'Paid (completed) Ticket Tailor order totals less refunds (AUD, incl. GST). Unpaid offline orders are in ticket_tailor.unpaid_revenue' where key = 'ticket_tailor.revenue';

insert into public.metrics
  (key, name, description, source_id, funnel_stage, indicator, unit, direction, aggregation, formula, is_north_star, sort_order, active) values
  ('ticket_tailor.unpaid_orders',  'Unpaid offline bookings',        'Ticket Tailor orders still pending an offline payment (Zip pay later or bank transfer), by order date', 'ticket_tailor', 'conversion', 'leading', 'count', 'up_good', 'sum', null, false, 36, true),
  ('ticket_tailor.unpaid_revenue', 'Unpaid offline booking value',   'Value of Ticket Tailor orders still pending an offline payment (AUD, incl. GST), not counted in revenue', 'ticket_tailor', 'revenue', 'leading', 'aud', 'up_good', 'sum', null, false, 41, true)
on conflict (key) do nothing;
