-- Existing checkouts are sandbox. Future live webhooks must explicitly set
-- live_payment=1 after verifying the payment, in the same update as paid.
ALTER TABLE orders ADD COLUMN live_payment INTEGER NOT NULL DEFAULT 0;
CREATE TABLE video_mail(
 job TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
 state TEXT NOT NULL DEFAULT 'pending',
 nonce TEXT NOT NULL DEFAULT (lower(hex(randomblob(24)))),
 attempts INTEGER NOT NULL DEFAULT 0, available INTEGER NOT NULL DEFAULT 0,
 first_try INTEGER, sent INTEGER, reason TEXT
);
CREATE INDEX video_mail_due ON video_mail(state,available);
CREATE TRIGGER mail_on_ready AFTER UPDATE OF stage ON jobs
 WHEN NEW.stage='ready' AND OLD.stage!='ready'
 BEGIN
 INSERT OR IGNORE INTO video_mail(job) VALUES(NEW.id);
 END;
