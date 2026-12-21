-- Source environment is reserved before calling a payment provider. Prior
-- orders remain sandbox. live_payment is only set after confirmed payment.
ALTER TABLE orders ADD COLUMN checkout_mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (checkout_mode IN ('sandbox','live'));
ALTER TABLE orders ADD COLUMN provider_payment TEXT;
CREATE INDEX orders_provider_payment ON orders(provider_payment);
