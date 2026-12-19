-- Production PostgreSQL 17 schema for AIHOT-Studio Control Plane (optional swap from FileStudioStore).

CREATE TABLE IF NOT EXISTS scenes (
  id text PRIMARY KEY,
  display_name text NOT NULL,
  subject text NOT NULL,
  domain text NOT NULL,
  engine_version text NOT NULL,
  sidecar_token text NOT NULL,
  active_release_id text,
  latest_version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scene_drafts (
  scene_id text PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1,
  bundle_json jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scene_releases (
  id text PRIMARY KEY,
  scene_id text NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  version integer NOT NULL,
  manifest_hash text NOT NULL,
  bundle_sha256 text NOT NULL,
  engine_version text NOT NULL,
  domain text NOT NULL,
  enabled_modules text[] NOT NULL DEFAULT '{}',
  files_json jsonb NOT NULL,
  diff_level text NOT NULL,
  changed_files text[] NOT NULL DEFAULT '{}',
  requires_nameplates boolean NOT NULL DEFAULT false,
  requires_migrate boolean NOT NULL DEFAULT false,
  has_source_changes boolean NOT NULL DEFAULT false,
  validation_summary jsonb NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scene_id, version)
);

CREATE TABLE IF NOT EXISTS scene_secrets (
  scene_id text NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  key text NOT NULL,
  ciphertext text NOT NULL,
  nonce text NOT NULL,
  tag text NOT NULL,
  key_version integer NOT NULL DEFAULT 1,
  masked_preview text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scene_id, key)
);

CREATE TABLE IF NOT EXISTS module_registry (
  name text PRIMARY KEY,
  version text NOT NULL,
  display_name text NOT NULL,
  description text NOT NULL,
  config_schema_json jsonb NOT NULL,
  env_keys text[] NOT NULL DEFAULT '{}',
  engine_compat text NOT NULL,
  enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS deploy_events (
  id text PRIMARY KEY,
  scene_id text NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  release_id text NOT NULL,
  version integer NOT NULL,
  phase text NOT NULL,
  level text,
  message text,
  log_excerpt text,
  timestamp timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deploy_events_scene_ts_idx ON deploy_events (scene_id, timestamp DESC);

CREATE TABLE IF NOT EXISTS sidecar_heartbeats (
  scene_id text PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,
  applied_release_id text NOT NULL,
  applied_version integer NOT NULL,
  applied_manifest_hash text NOT NULL,
  phase text NOT NULL,
  message text,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
