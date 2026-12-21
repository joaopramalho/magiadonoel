-- Optional marketing attribution, collected only from consenting adults at checkout.
-- Cascade deletion follows the order's existing retention policy.
CREATE TABLE IF NOT EXISTS meta_purchases(
 order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
 fbp TEXT,fbc TEXT,ua TEXT NOT NULL,ip TEXT,
 attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS meta_purchases_due ON meta_purchases(next_attempt);
