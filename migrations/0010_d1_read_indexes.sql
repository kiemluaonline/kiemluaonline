-- Additive indexes only; no data or business-rule changes.
-- Apply with D1 migrations during a low-traffic period.
CREATE INDEX IF NOT EXISTS idx_attempts_consumed_by ON task_attempts(consumed_by) WHERE consumed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_risk_user_event_detail ON risk_events(user_id,event_type,detail);
CREATE INDEX IF NOT EXISTS idx_risk_user_created ON risk_events(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_completions_vn_day ON task_completions(date(created_at,'+7 hours'),status,task_id);
CREATE INDEX IF NOT EXISTS idx_attempts_return_vn_day ON task_attempts(date(datetime(-available_at/1000,'unixepoch'),'+7 hours'),task_id) WHERE available_at<0;
