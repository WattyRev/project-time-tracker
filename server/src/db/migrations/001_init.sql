CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  notes TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);

-- Enforce case-insensitive uniqueness only among active projects so completing a
-- project immediately frees its name for reuse while preserving past history.
CREATE UNIQUE INDEX idx_projects_active_name
  ON projects (lower(name))
  WHERE status = 'active';

CREATE TABLE time_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_time_entries_project_started
  ON time_entries (project_id, started_at);

-- Guarantee at most one open (running) timer per project while permitting
-- multiple different projects to run concurrently.
CREATE UNIQUE INDEX idx_time_entries_one_open_per_project
  ON time_entries (project_id)
  WHERE ended_at IS NULL;
