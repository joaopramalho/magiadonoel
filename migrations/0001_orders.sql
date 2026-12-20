CREATE TABLE orders(
 id TEXT PRIMARY KEY,method TEXT NOT NULL,amount INTEGER NOT NULL,details TEXT,
 session TEXT UNIQUE,response TEXT,status TEXT NOT NULL DEFAULT 'pending',
 created INTEGER NOT NULL,paid INTEGER,authorized_test INTEGER NOT NULL DEFAULT 0,
 expires INTEGER NOT NULL);
CREATE INDEX recent ON orders(created);
CREATE INDEX expiry ON orders(expires);
CREATE TABLE jobs(
 id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
 stage TEXT NOT NULL DEFAULT 'queued',attempt INTEGER NOT NULL DEFAULT 0,
 available INTEGER NOT NULL DEFAULT 0,lease TEXT,until_ms INTEGER,
 started INTEGER,ended INTEGER,object_key TEXT,reason TEXT,metrics TEXT,external_id TEXT);
CREATE INDEX waiting ON jobs(stage,available);
CREATE TRIGGER on_paid AFTER UPDATE OF paid ON orders WHEN OLD.paid IS NULL AND NEW.paid IS NOT NULL
 BEGIN INSERT OR IGNORE INTO jobs(id) VALUES(NEW.id); END;
CREATE TRIGGER on_test AFTER INSERT ON orders WHEN NEW.authorized_test=1
 BEGIN INSERT INTO jobs(id) VALUES(NEW.id); END;
CREATE TABLE attempts(job TEXT REFERENCES jobs(id) ON DELETE CASCADE, num INTEGER,
 started INTEGER,ended INTEGER,reason TEXT,metrics TEXT,external_id TEXT,PRIMARY KEY(job,num));
CREATE TABLE steps(job TEXT REFERENCES jobs(id) ON DELETE CASCADE,num INTEGER,stage TEXT,ts INTEGER);
CREATE INDEX history ON steps(job,num);
CREATE TRIGGER claim_attempt AFTER UPDATE OF lease ON jobs WHEN NEW.lease IS NOT NULL AND NEW.lease IS NOT OLD.lease
 BEGIN
 UPDATE attempts SET ended=NEW.started,reason='lease_expired' WHERE job=NEW.id AND ended IS NULL;
 INSERT INTO attempts(job,num,started) VALUES(NEW.id,NEW.attempt,NEW.started);
 END;
CREATE TRIGGER record_step AFTER UPDATE OF stage ON jobs
 BEGIN
 INSERT INTO steps VALUES(NEW.id,NEW.attempt,NEW.stage,unixepoch()*1000);
 UPDATE attempts SET ended=NEW.ended,reason=NEW.reason,metrics=NEW.metrics,external_id=NEW.external_id
 WHERE job=NEW.id AND num=NEW.attempt AND ended IS NULL;
 END;
CREATE TABLE generators(id TEXT PRIMARY KEY,seen INTEGER);
CREATE TABLE assets(key TEXT PRIMARY KEY,expires INTEGER);
CREATE TABLE links(hash TEXT PRIMARY KEY, job TEXT REFERENCES jobs(id) ON DELETE CASCADE,expires INTEGER);
CREATE INDEX by_job ON links(job);
CREATE TABLE rates(key TEXT PRIMARY KEY,until_ms INTEGER,count INTEGER);
