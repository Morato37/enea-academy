/*
  # Shared-project notifications open the project itself

  Until now a "Project shared" notification linked to /selections, where the user still had to
  pick the project. It now links to /selections?project=<id>, which opens that project directly.

  1. notify_project_shared() writes the new link.
  2. Existing project_share notifications get the new link too.
*/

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
          '/selections?project=' || NEW.project_id,
          NEW.owner_id,
          NEW.project_id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION notify_project_shared() FROM PUBLIC, anon, authenticated;

UPDATE notifications
SET link = '/selections?project=' || project_id
WHERE type = 'project_share' AND project_id IS NOT NULL AND link = '/selections';
