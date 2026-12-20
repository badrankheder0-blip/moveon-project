-- Who an order's invoice is addressed to, as the customer gave it when
-- booking: themselves at their billing address, or someone else who pays.
-- Invoices read it before the profile address, which the planner never asked
-- for, so most invoices went out without a recipient address.
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "billing" jsonb;
