-- Independent credential intake; no task, reward or wallet changes.
CREATE TABLE IF NOT EXISTS gmail_submissions (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 email_masked TEXT NOT NULL,
 email_fingerprint TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','received')),
 consent_accepted_at TEXT NOT NULL,
 credential_ciphertext TEXT,
 credential_iv TEXT,
 credential_key_version TEXT NOT NULL DEFAULT 'v1' CHECK(credential_key_version='v1'),
 created_at TEXT NOT NULL,
 received_at TEXT,
 received_by TEXT REFERENCES users(id),
 credentials_expires_at TEXT NOT NULL,
 credentials_deleted_at TEXT,
 CHECK((credential_ciphertext IS NOT NULL AND credential_iv IS NOT NULL AND credentials_deleted_at IS NULL)
    OR (credential_ciphertext IS NULL AND credential_iv IS NULL AND credentials_deleted_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_gmail_submissions_user ON gmail_submissions(user_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_gmail_submissions_received ON gmail_submissions(status,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_gmail_submissions_expiry ON gmail_submissions(credentials_expires_at) WHERE credential_ciphertext IS NOT NULL;
CREATE TABLE IF NOT EXISTS gmail_submission_events (
 id TEXT PRIMARY KEY,
 submission_id TEXT NOT NULL REFERENCES gmail_submissions(id),
 actor_user_id TEXT REFERENCES users(id),
 action TEXT NOT NULL CHECK(action IN ('submitted','revealed','credentials_deleted','credentials_expired')),
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gmail_submission_events_record ON gmail_submission_events(submission_id,created_at);
