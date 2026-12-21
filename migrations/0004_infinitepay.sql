-- Keep checkout access credentials separate from public payment identifiers.
ALTER TABLE orders ADD COLUMN provider_order TEXT;
ALTER TABLE orders ADD COLUMN provider_invoice TEXT;
ALTER TABLE orders ADD COLUMN provider_capture TEXT;
ALTER TABLE orders ADD COLUMN payment_expires INTEGER;
CREATE UNIQUE INDEX orders_provider_order ON orders(provider_order) WHERE provider_order IS NOT NULL;
CREATE UNIQUE INDEX orders_infinitepay_transaction ON orders(provider_payment)
 WHERE provider_payment LIKE 'infinitepay:%';
