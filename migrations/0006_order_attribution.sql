-- Order origin audit (UTM/fbclid/referrer). No child data. Cascade follows order retention.
CREATE TABLE IF NOT EXISTS order_attribution(
 order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
 utm_source TEXT,utm_medium TEXT,utm_campaign TEXT,utm_content TEXT,
 fbclid TEXT,referrer TEXT,channel TEXT NOT NULL DEFAULT 'direto',
 captured_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS order_attribution_channel ON order_attribution(channel);
