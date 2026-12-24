-- A frame has its own slot: it can sit on top of a static or animated avatar.
UPDATE shop_items SET config = config || '{"slot":"avatar_frame"}'::jsonb
WHERE kind = 'avatar_frame'
  AND config->>'slot' IS DISTINCT FROM 'avatar_frame';

-- Use kind for this slot even when an operator supplies a legacy SKU config.
CREATE OR REPLACE FUNCTION dressup_one_per_slot() RETURNS trigger AS $$
DECLARE
    new_slot TEXT;
BEGIN
    IF NOT NEW.wearing THEN
        RETURN NEW;
    END IF;
    SELECT CASE WHEN kind = 'avatar_frame' THEN 'avatar_frame'
                ELSE config->>'slot' END INTO new_slot
    FROM shop_items WHERE id = NEW.item_id;
    IF EXISTS (
        SELECT 1 FROM user_dressups ud JOIN shop_items si ON si.id = ud.item_id
        WHERE ud.user_id = NEW.user_id AND ud.id <> NEW.id AND ud.wearing
          AND CASE WHEN si.kind = 'avatar_frame' THEN 'avatar_frame'
                   ELSE si.config->>'slot' END = new_slot
    ) THEN
        RAISE EXCEPTION 'duplicate wearing for slot %', new_slot;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE VIEW avatar_frame_items AS
SELECT si.id AS item_id, f.id AS frame_id
FROM shop_items si
JOIN avatar_frames f
  ON f.id::text = COALESCE(si.config->>'frame_id', si.config->>'avatar_url')
WHERE si.kind = 'avatar_frame';

-- Create a SKU only when the catalog has none. An inactive SKU stays inactive.
INSERT INTO shop_items (name, kind, price, config)
SELECT '头像框 · ' || f.name, 'avatar_frame', GREATEST(f.price, 0),
       jsonb_build_object('dressup', true, 'slot', 'avatar_frame',
                          'frame_id', f.id)
FROM avatar_frames f
WHERE NOT EXISTS (SELECT 1 FROM avatar_frame_items m WHERE m.frame_id = f.id);

CREATE OR REPLACE FUNCTION sync_avatar_frame_item() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO shop_items (name, kind, price, config)
        SELECT '头像框 · ' || NEW.name, 'avatar_frame', GREATEST(NEW.price, 0),
               jsonb_build_object('dressup', true, 'slot', 'avatar_frame',
                                  'frame_id', NEW.id)
        WHERE NOT EXISTS (
            SELECT 1 FROM avatar_frame_items WHERE frame_id = NEW.id
        );
    ELSIF TG_OP = 'UPDATE' AND OLD.price IS DISTINCT FROM NEW.price THEN
        UPDATE shop_items si SET price = GREATEST(NEW.price, 0)
        FROM avatar_frame_items m
        WHERE m.item_id = si.id AND m.frame_id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_avatar_frame_item_trg ON avatar_frames;
CREATE TRIGGER sync_avatar_frame_item_trg
    AFTER INSERT OR UPDATE OF price ON avatar_frames
    FOR EACH ROW EXECUTE FUNCTION sync_avatar_frame_item();

-- Recover the old endpoint's verified purchases (and worn free frames).
-- Do not fabricate an order, debit/refund points, or duplicate active ownership.
WITH legacy AS (
    SELECT l.user_id, f.id AS frame_id, min(l.created_at) AS acquired_at
    FROM spark_ledger l
    JOIN avatar_frames f ON f.id = l.ref_id
    JOIN users u ON u.id = l.user_id
    WHERE l.kind = 'shop' AND l.ref_type = 'avatar_frame' AND l.amount < 0
      AND l.idempotency_key = 'frame:' || l.user_id || ':' || f.id
    GROUP BY l.user_id, f.id
    UNION ALL
    SELECT u.id, f.id, now()
    FROM users u JOIN avatar_frames f ON f.id = u.avatar_frame_id
    WHERE f.price = 0
), canonical AS (
    SELECT DISTINCT ON (m.frame_id) m.frame_id, m.item_id
    FROM avatar_frame_items m JOIN shop_items si ON si.id = m.item_id
    ORDER BY m.frame_id, si.active DESC, m.item_id
)
INSERT INTO user_dressups (user_id, item_id, source, created_at)
SELECT l.user_id, c.item_id, 'buy', min(l.acquired_at)
FROM legacy l JOIN canonical c USING (frame_id)
WHERE NOT EXISTS (
    SELECT 1 FROM user_dressups ud
    JOIN avatar_frame_items m ON m.item_id = ud.item_id
    WHERE ud.user_id = l.user_id AND m.frame_id = l.frame_id
      AND (ud.expires_at IS NULL OR ud.expires_at > now())
)
GROUP BY l.user_id, c.item_id
ON CONFLICT (user_id, item_id) DO UPDATE
    SET expires_at = NULL, source = 'buy'
    WHERE user_dressups.expires_at <= now();

-- Retain the displayed frame if backed by a live entitlement. Prefer the
-- existing wearing row if multiple historical SKUs map to the same frame.
CREATE TEMP TABLE avatar_frame_wear_backfill ON COMMIT DROP AS
SELECT DISTINCT ON (u.id) u.id AS user_id, ud.item_id
FROM users u
JOIN avatar_frame_items m ON m.frame_id = u.avatar_frame_id
JOIN user_dressups ud ON ud.user_id = u.id AND ud.item_id = m.item_id
WHERE ud.expires_at IS NULL OR ud.expires_at > now()
ORDER BY u.id, ud.wearing DESC, ud.item_id;

UPDATE user_dressups ud SET wearing = FALSE
FROM shop_items si
WHERE si.id = ud.item_id AND si.kind = 'avatar_frame' AND ud.wearing
  AND NOT EXISTS (SELECT 1 FROM avatar_frame_wear_backfill b
                  WHERE b.user_id = ud.user_id AND b.item_id = ud.item_id);

UPDATE user_dressups ud SET wearing = TRUE
FROM avatar_frame_wear_backfill b
WHERE ud.user_id = b.user_id AND ud.item_id = b.item_id AND NOT ud.wearing;

-- Display endpoints share the same active-wearing check, including expiry.
CREATE OR REPLACE VIEW worn_avatar_frames AS
SELECT u.id AS user_id, f.id, f.css, f.image_url
FROM users u JOIN avatar_frames f ON f.id = u.avatar_frame_id
WHERE EXISTS (
    SELECT 1 FROM user_dressups ud
    JOIN avatar_frame_items m ON m.item_id = ud.item_id
    WHERE ud.user_id = u.id AND m.frame_id = f.id AND ud.wearing
      AND (ud.expires_at IS NULL OR ud.expires_at > now())
);

-- Replace only the untouched seed. The shared CSS allowlist stays unchanged.
UPDATE avatar_frames
SET css = 'border-color: #d99419; box-shadow: '
          '2px -2px 0 1px #eb510e, -2px -2px 0 1px #d99419, '
          '-2px 2px 0 1px #2e7d43, 2px 2px 0 1px #2f7bd9;'
WHERE name = '彩虹描边' AND css =
    'box-shadow: 0 0 0 3px transparent; border: 3px solid; border-image: '
    'linear-gradient(45deg,#eb510e,#d99419,#2e7d43,#2f7bd9) 1;';
