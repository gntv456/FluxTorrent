-- 0581: self-unban credential lifecycle + independent risk alert latch.
--
-- 1) A self-unban token belongs to one continuous status=2 episode. Any update
--    of users.status must invalidate a previously issued token: an administrator
--    restore, mute, appeal overturn or automated ban/re-ban must never leave a
--    usable old credential behind. This trigger is the DB-wide single rule;
--    account status writers do not need to remember to clear token columns.
--    A single-admin ban still issues a fresh token afterwards (0576).
--    Status=2 -> status=2 writes also clear: an explicit re-ban is a new event;
--    none of the non-notifying batch/worker paths may revive an old token.
--    Cleanup below removes already-stale tokens before the trigger starts.
UPDATE users
   SET self_unban_token_hash = NULL,
       self_unban_token_expires_at = NULL
 WHERE status <> 2
   AND (self_unban_token_hash IS NOT NULL
        OR self_unban_token_expires_at IS NOT NULL);
--
CREATE OR REPLACE FUNCTION clear_self_unban_token_on_status_write()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    -- Both a real transition and an explicit status=2 rewrite invalidate the
    -- old credential. A subsequent single-user ban handler may issue anew.
    IF NEW.status IS DISTINCT FROM OLD.status OR NEW.status = 2 THEN
        NEW.self_unban_token_hash := NULL;
        NEW.self_unban_token_expires_at := NULL;
    END IF;
    RETURN NEW;
END;
$$;
--
DROP TRIGGER IF EXISTS trg_users_self_unban_token_status ON users;
CREATE TRIGGER trg_users_self_unban_token_status
    BEFORE UPDATE OF status ON users
    FOR EACH ROW
    EXECUTE FUNCTION clear_self_unban_token_on_status_write();
--
-- 2) Risk-band notification hysteresis needs its own remembered state. The
--    displayed band still changes at the ordinary threshold (watch=40); only
--    this latch is held inside the +4 / -4 dead band. Existing rows start at
--    their current display band so the migration itself cannot cause a flood.
ALTER TABLE user_risk_scores ADD COLUMN IF NOT EXISTS notified_band text;
UPDATE user_risk_scores
   SET notified_band = band
 WHERE notified_band IS NULL;
ALTER TABLE user_risk_scores ALTER COLUMN notified_band SET DEFAULT 'none';
ALTER TABLE user_risk_scores ALTER COLUMN notified_band SET NOT NULL;
