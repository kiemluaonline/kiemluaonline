-- Retention marker for compacted member-facing task details.
-- Keep the task completion core row for lifetime counters, Admin audit and partner reward recovery.
ALTER TABLE task_completions ADD COLUMN member_details_pruned_at TEXT;
CREATE INDEX IF NOT EXISTS idx_completions_retention
 ON task_completions(status,created_at,member_details_pruned_at);
CREATE INDEX IF NOT EXISTS idx_card_redemptions_delivered_retention
 ON card_redemptions(status,delivered_at);
