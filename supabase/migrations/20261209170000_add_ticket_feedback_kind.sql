/*
  # Feedback next to tickets

  Users can now send feedback instead of a support ticket. Feedback lives in the same table as
  tickets (so comments, "me too" votes and notifications keep working), but it has no status
  and no priority: nobody works it through open → in progress → resolved.

  1. `tickets.kind` (text, NOT NULL, default 'ticket') — 'ticket' | 'feedback'.
     Existing rows stay tickets.
  2. `status` and `priority` may now be NULL, and must be NULL for feedback; tickets still need
     a status. Because feedback has no status, it never counts as an "open ticket".
  3. notify_ticket_created(): admins get "New feedback: …" for feedback instead of "New ticket: …".
     The status trigger never fires for feedback, since its status is never set.
*/

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'ticket';

ALTER TABLE tickets DROP CONSTRAINT IF EXISTS valid_kind;
ALTER TABLE tickets ADD CONSTRAINT valid_kind CHECK (kind IN ('ticket', 'feedback'));

ALTER TABLE tickets ALTER COLUMN status DROP NOT NULL;

ALTER TABLE tickets DROP CONSTRAINT IF EXISTS status_matches_kind;
ALTER TABLE tickets ADD CONSTRAINT status_matches_kind CHECK (
  (kind = 'ticket' AND status IS NOT NULL)
  OR (kind = 'feedback' AND status IS NULL AND priority IS NULL)
);

CREATE INDEX IF NOT EXISTS idx_tickets_kind ON tickets(kind);

CREATE OR REPLACE FUNCTION notify_ticket_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO notifications (user_id, type, title, body, link, actor_id, ticket_id)
  SELECT up.id,
         'ticket_new',
         CASE WHEN NEW.kind = 'feedback' THEN 'New feedback: ' ELSE 'New ticket: ' END || NEW.title,
         COALESCE(notification_user_label(NEW.user_id), 'Someone')
           || CASE WHEN NEW.kind = 'feedback' THEN ' sent feedback' ELSE ' opened a support ticket' END
           || CASE WHEN NEW.priority = 'high' THEN ' (high priority)' ELSE '' END || '.',
         '/tickets?ticket=' || NEW.id,
         NEW.user_id,
         NEW.id
  FROM user_profiles up
  WHERE up.role = 'admin' AND up.id <> NEW.user_id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION notify_ticket_created() FROM PUBLIC, anon, authenticated;
