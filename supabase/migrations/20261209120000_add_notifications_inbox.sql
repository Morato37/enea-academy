/*
  # Notifications inbox

  One inbox per user, shown as a bell with an unread counter next to the cart. Every notification
  is a row for one recipient; the database writes them itself (triggers below), so the app never
  inserts notifications directly.

  1. New table `announcements` — news an admin sends to all users
    - `id` (uuid, PK)
    - `title` (text), `body` (text)
    - `link` (text, nullable) — optional in-app path or URL to open
    - `created_by` (uuid, FK → auth.users, default auth.uid())
    - `created_at`

  2. New table `notifications`
    - `id` (uuid, PK)
    - `user_id` (uuid, FK → auth.users) — the recipient
    - `type` (text) — ticket_new | ticket_comment | ticket_status | project_share | announcement
    - `title` (text), `body` (text)
    - `link` (text, nullable) — where clicking the notification goes
    - `actor_id` (uuid, nullable) — who caused it
    - `ticket_id`, `project_id`, `announcement_id` (nullable, cascade delete): deleting the
      source removes its notifications too
    - `read_at` (timestamptz, nullable) — null while unread
    - `created_at`

  3. Triggers that write notifications
    - new ticket                → every admin except the author
    - new ticket comment        → the ticket's author and every admin, except the commenter
    - ticket status changed     → the ticket's author, unless they changed it themselves
    - project shared            → the user it was shared with
    - announcement published    → every user in user_profiles

  4. Security
    - Users see, mark as read and delete only their own notifications. They can change only
      `read_at`; there is no INSERT policy, rows come only from the SECURITY DEFINER triggers.
    - Only admins can read, create and delete announcements.

  5. Realtime: `notifications` joins the supabase_realtime publication, so the bell updates at once
    (the app also polls once a minute as a fallback).
*/

-- =====================================================
-- announcements
-- =====================================================

CREATE TABLE IF NOT EXISTS announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) > 0),
  body text NOT NULL DEFAULT '',
  link text,
  created_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins_select_announcements" ON announcements;
CREATE POLICY "admins_select_announcements" ON announcements FOR SELECT
  TO authenticated USING (is_admin((select auth.uid())));

DROP POLICY IF EXISTS "admins_insert_announcements" ON announcements;
CREATE POLICY "admins_insert_announcements" ON announcements FOR INSERT
  TO authenticated WITH CHECK (is_admin((select auth.uid())));

DROP POLICY IF EXISTS "admins_delete_announcements" ON announcements;
CREATE POLICY "admins_delete_announcements" ON announcements FOR DELETE
  TO authenticated USING (is_admin((select auth.uid())));

-- =====================================================
-- notifications
-- =====================================================

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('ticket_new', 'ticket_comment', 'ticket_status', 'project_share', 'announcement')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link text,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ticket_id uuid REFERENCES tickets(id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
  announcement_id uuid REFERENCES announcements(id) ON DELETE CASCADE,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications(user_id) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_ticket_id_idx ON notifications(ticket_id);
CREATE INDEX IF NOT EXISTS notifications_project_id_idx ON notifications(project_id);
CREATE INDEX IF NOT EXISTS notifications_announcement_id_idx ON notifications(announcement_id);

DROP POLICY IF EXISTS "select_own_notifications" ON notifications;
CREATE POLICY "select_own_notifications" ON notifications FOR SELECT
  TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "update_own_notifications" ON notifications;
CREATE POLICY "update_own_notifications" ON notifications FOR UPDATE
  TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "delete_own_notifications" ON notifications;
CREATE POLICY "delete_own_notifications" ON notifications FOR DELETE
  TO authenticated USING ((select auth.uid()) = user_id);

-- Users may only flip read_at; everything else stays as the trigger wrote it.
REVOKE ALL ON notifications FROM anon, authenticated;
GRANT SELECT, DELETE ON notifications TO authenticated;
GRANT UPDATE (read_at) ON notifications TO authenticated;

-- =====================================================
-- helpers
-- =====================================================

CREATE OR REPLACE FUNCTION notification_user_label(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(NULLIF(trim(full_name), ''), email, 'Someone')
  FROM user_profiles WHERE id = p_user_id
$$;

REVOKE ALL ON FUNCTION notification_user_label(uuid) FROM PUBLIC, anon, authenticated;

-- =====================================================
-- tickets → admins
-- =====================================================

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
         'New ticket: ' || NEW.title,
         COALESCE(notification_user_label(NEW.user_id), 'Someone') || ' opened a support ticket'
           || CASE WHEN NEW.priority = 'high' THEN ' (high priority)' ELSE '' END || '.',
         '/tickets?ticket=' || NEW.id,
         NEW.user_id,
         NEW.id
  FROM user_profiles up
  WHERE up.role = 'admin' AND up.id <> NEW.user_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_ticket_created ON tickets;
CREATE TRIGGER notify_ticket_created
  AFTER INSERT ON tickets
  FOR EACH ROW EXECUTE FUNCTION notify_ticket_created();

-- =====================================================
-- ticket status → author
-- =====================================================

CREATE OR REPLACE FUNCTION notify_ticket_status_changed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_label text;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF auth.uid() IS NOT NULL AND auth.uid() = NEW.user_id THEN
    RETURN NEW;
  END IF;
  v_label := CASE NEW.status
    WHEN 'open' THEN 'Open'
    WHEN 'in_progress' THEN 'In Progress'
    WHEN 'resolved' THEN 'Resolved'
    WHEN 'closed' THEN 'Closed'
    ELSE NEW.status END;
  INSERT INTO notifications (user_id, type, title, body, link, actor_id, ticket_id)
  VALUES (NEW.user_id, 'ticket_status',
          'Ticket ' || lower(v_label) || ': ' || NEW.title,
          'The status of your ticket changed to "' || v_label || '".',
          '/tickets?ticket=' || NEW.id,
          auth.uid(),
          NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_ticket_status_changed ON tickets;
CREATE TRIGGER notify_ticket_status_changed
  AFTER UPDATE OF status ON tickets
  FOR EACH ROW EXECUTE FUNCTION notify_ticket_status_changed();

-- =====================================================
-- ticket comments → author + admins
-- =====================================================

CREATE OR REPLACE FUNCTION notify_ticket_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket tickets%ROWTYPE;
  v_actor text;
BEGIN
  SELECT * INTO v_ticket FROM tickets WHERE id = NEW.ticket_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  v_actor := COALESCE(notification_user_label(NEW.user_id), 'Someone');

  INSERT INTO notifications (user_id, type, title, body, link, actor_id, ticket_id)
  SELECT recipient,
         'ticket_comment',
         'New comment on: ' || v_ticket.title,
         v_actor || ': ' || left(NEW.comment, 200) || CASE WHEN length(NEW.comment) > 200 THEN '…' ELSE '' END,
         '/tickets?ticket=' || v_ticket.id,
         NEW.user_id,
         v_ticket.id
  FROM (
    SELECT v_ticket.user_id AS recipient
    UNION
    SELECT id FROM user_profiles WHERE role = 'admin'
  ) r
  WHERE recipient <> NEW.user_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_ticket_comment ON ticket_comments;
CREATE TRIGGER notify_ticket_comment
  AFTER INSERT ON ticket_comments
  FOR EACH ROW EXECUTE FUNCTION notify_ticket_comment();

-- =====================================================
-- project shares → recipient
-- =====================================================

CREATE OR REPLACE FUNCTION notify_project_shared()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_project text;
BEGIN
  SELECT name INTO v_project FROM projects WHERE id = NEW.project_id;
  INSERT INTO notifications (user_id, type, title, body, link, actor_id, project_id)
  VALUES (NEW.shared_with_user_id, 'project_share',
          'Project shared: ' || COALESCE(v_project, 'a project'),
          COALESCE(notification_user_label(NEW.owner_id), 'Someone') || ' shared "'
            || COALESCE(v_project, 'a project') || '" with you'
            || CASE WHEN NEW.permission = 'edit' THEN ' (can edit).' ELSE ' (view only).' END,
          '/selections',
          NEW.owner_id,
          NEW.project_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_project_shared ON project_shares;
CREATE TRIGGER notify_project_shared
  AFTER INSERT ON project_shares
  FOR EACH ROW EXECUTE FUNCTION notify_project_shared();

-- =====================================================
-- announcements → everyone
-- =====================================================

CREATE OR REPLACE FUNCTION notify_announcement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO notifications (user_id, type, title, body, link, actor_id, announcement_id)
  SELECT up.id, 'announcement', NEW.title, NEW.body, NULLIF(trim(NEW.link), ''), NEW.created_by, NEW.id
  FROM user_profiles up
  JOIN auth.users u ON u.id = up.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_announcement ON announcements;
CREATE TRIGGER notify_announcement
  AFTER INSERT ON announcements
  FOR EACH ROW EXECUTE FUNCTION notify_announcement();

-- Trigger functions are not meant to be called directly.
REVOKE ALL ON FUNCTION notify_ticket_created() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION notify_ticket_status_changed() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION notify_ticket_comment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION notify_project_shared() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION notify_announcement() FROM PUBLIC, anon, authenticated;

-- =====================================================
-- realtime
-- =====================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
  END IF;
END $$;
