/*
  # Booklet covers

  Stores the booklet covers made on the "Booklet Cover" page: an A4 landscape cover with a picture
  from the image search (Dropbox folder "1_COVER IMAGES"), the "enea landscape design" logo, the
  project name, a line with document type and date, and the location.

  1. New table `booklet_covers`
    - `id` (uuid, PK)
    - `owner_id` (uuid, FK → auth.users, default auth.uid())
    - `title` (text) — project name, the large line
    - `document_type` (text) — e.g. "Konzeptpräsentation"
    - `date_text` (text) — free text, e.g. "01.01.2026" or "Dezember 2026"
    - `location` (text) — e.g. "Stadt, Land"
    - `language` (text, 'de' | 'en')
    - `image_id` (text, nullable) — id of the picture in dropbox_images_index
    - `image_path` (text, nullable) — its Dropbox path, shown in the editor
    - `image_url` (text, nullable) — direct link used to draw the cover
    - `shade` (int, 0–80) — darkens the picture by this many percent, so white text stays legible
    - `created_at`, `updated_at`

  2. Security: RLS, each user reads and changes only their own covers (like bloom_calendars).
*/

CREATE TABLE IF NOT EXISTS booklet_covers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  document_type text NOT NULL DEFAULT '',
  date_text text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  language text NOT NULL DEFAULT 'de' CHECK (language IN ('de', 'en')),
  image_id text,
  image_path text,
  image_url text,
  shade integer NOT NULL DEFAULT 0 CHECK (shade BETWEEN 0 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE booklet_covers ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS booklet_covers_owner_id_idx ON booklet_covers(owner_id);

DROP POLICY IF EXISTS "select_own_booklet_covers" ON booklet_covers;
CREATE POLICY "select_own_booklet_covers" ON booklet_covers FOR SELECT
  TO authenticated USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS "insert_own_booklet_covers" ON booklet_covers;
CREATE POLICY "insert_own_booklet_covers" ON booklet_covers FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "update_own_booklet_covers" ON booklet_covers;
CREATE POLICY "update_own_booklet_covers" ON booklet_covers FOR UPDATE
  TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "delete_own_booklet_covers" ON booklet_covers;
CREATE POLICY "delete_own_booklet_covers" ON booklet_covers FOR DELETE
  TO authenticated USING (auth.uid() = owner_id);
