-- ============================================================================
-- DMVault Consolidated Database Schema
-- ============================================================================
-- Architecture:
--   - private schema: 33 internal tables with Row Level Security (not exposed
--     to PostgREST).
--   - api schema: 32 security_invoker views and RPC functions (the sole
--     client-facing interface).
--   - public schema: kept empty with default privileges revoked.
--   - Storage buckets: application-files (private), payment-proofs (private),
--     public-data (public brand assets).
--   - Realtime publication and initial lookup / role / permission seed data.
--
-- How to apply:
--   1. Run this file in the Supabase SQL Editor, or via psql:
--      psql "$DATABASE_URL" -f supabase/schema.sql
--   2. In Supabase Dashboard -> Settings -> API -> Exposed schemas, expose "api"
--      and remove "public".
-- ============================================================================

-- ============================================================================
-- Section: create schemas
-- ============================================================================

-- Migration: Create private + api schemas, revoke public defaults
-- Architecture: ALL tables in `private` (unreachable via PostgREST),
-- views/functions only in `api` (sole client-facing interface).

-- Revoke default privileges on public schema (left empty)
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, service_role;

-- Create schemas
CREATE SCHEMA private;
CREATE SCHEMA api;

-- Expose only 'api' to PostgREST (Dashboard → API Settings → Exposed schemas)
GRANT USAGE ON SCHEMA api TO authenticated, service_role;

-- ============================================================================
-- Section: create auth tables
-- ============================================================================

-- Migration: Login-module tables in `private` schema
-- Covers: RBAC (roles, permissions, role_permissions, user_permissions),
-- user profiles, encryption secrets, and audit logging.

-- ─── Enum ───────────────────────────────────────────────────────────────────

CREATE TYPE private.audit_severity AS ENUM ('warning', 'danger', 'neutral', 'notice');

-- ─── Roles ──────────────────────────────────────────────────────────────────

CREATE TABLE private.roles (
  role_id     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL UNIQUE,
  description text,
  is_system   boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.roles ENABLE ROW LEVEL SECURITY;

-- ─── Permissions ────────────────────────────────────────────────────────────

CREATE TABLE private.permissions (
  permission_id uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  key           text        NOT NULL UNIQUE,
  label         text        NOT NULL,
  description   text,
  category      text        NOT NULL,
  sort_order    integer     NOT NULL DEFAULT 0
);

ALTER TABLE private.permissions ENABLE ROW LEVEL SECURITY;

-- ─── User Profiles ──────────────────────────────────────────────────────────

CREATE TABLE private.user_profiles (
  user_id        uuid        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role           text        NOT NULL DEFAULT 'User' REFERENCES private.roles(name) ON DELETE RESTRICT,
  first_name     text,
  middle_name    text,
  last_name      text,
  is_active      boolean     NOT NULL DEFAULT true,
  contact_number text,
  address        text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.user_profiles ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_user_profiles_role ON private.user_profiles(role);

-- ─── Role ↔ Permission (join) ──────────────────────────────────────────────

CREATE TABLE private.role_permissions (
  role          text        NOT NULL REFERENCES private.roles(name) ON DELETE CASCADE,
  permission_id uuid        NOT NULL REFERENCES private.permissions(permission_id) ON DELETE CASCADE,
  granted_at    timestamptz NOT NULL DEFAULT now(),
  granted_by    uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  PRIMARY KEY (role, permission_id)
);

ALTER TABLE private.role_permissions ENABLE ROW LEVEL SECURITY;

-- ─── User ↔ Permission (direct grant, join) ────────────────────────────────

CREATE TABLE private.user_permissions (
  user_id       uuid        NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE CASCADE,
  permission_id uuid        NOT NULL REFERENCES private.permissions(permission_id) ON DELETE CASCADE,
  granted_at    timestamptz NOT NULL DEFAULT now(),
  granted_by    uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, permission_id)
);

ALTER TABLE private.user_permissions ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_user_permissions_user ON private.user_permissions(user_id);

-- ─── User Secrets (encryption keys) ─────────────────────────────────────────

CREATE TABLE private.user_secret (
  user_id                          uuid        PRIMARY KEY REFERENCES private.user_profiles(user_id) ON DELETE CASCADE,
  encrypted_private_key            text        NOT NULL,
  public_key                       text        NOT NULL,
  pk_salt                          text        NOT NULL,
  pk_nonce                         text        NOT NULL,
  recovery_encrypted_private_key   text,
  recovery_salt                    text,
  recovery_nonce                   text,
  created_at                       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.user_secret ENABLE ROW LEVEL SECURITY;

-- ─── Audit Logs ─────────────────────────────────────────────────────────────

CREATE TABLE private.audit_logs (
  log_id         uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id       uuid                  REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  details        text                  NOT NULL,
  severity_level private.audit_severity NOT NULL DEFAULT 'neutral',
  ip_address     inet,
  event_type     text                  NOT NULL,
  changes        jsonb,
  "timestamp"    timestamptz           NOT NULL DEFAULT now()
);

ALTER TABLE private.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_audit_logs_timestamp_event ON private.audit_logs("timestamp", event_type);
CREATE INDEX idx_audit_logs_actor ON private.audit_logs(actor_id);

-- ─── Grants on private tables ───────────────────────────────────────────────
-- authenticated/service_role access private tables ONLY through RLS policies.
-- These grants allow the roles to attempt queries; RLS determines what passes.

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA private TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA private TO service_role;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- ============================================================================
-- Section: create auth rls
-- ============================================================================

-- Migration: has_permission() helper + RLS policies for all login-module tables
-- Zero USING(true) — every policy has an ownership or permission predicate.

-- ─── Permission Check Helper ────────────────────────────────────────────────
-- Checks user_permissions (direct grant) first, then role_permissions via
-- user_profiles.role. System Admin bypasses all checks (matches old behavior).

CREATE FUNCTION private.has_permission(p_user_id uuid, p_permission_key text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_role text;
BEGIN
  -- Get user's role
  SELECT role INTO v_role
  FROM private.user_profiles
  WHERE user_id = p_user_id;

  -- No profile → no permissions
  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  -- System Admin has all permissions (cannot be restricted)
  IF v_role = 'System Admin' THEN
    RETURN true;
  END IF;

  -- Check direct user permission grant
  IF EXISTS (
    SELECT 1
    FROM private.user_permissions up
    JOIN private.permissions p ON p.permission_id = up.permission_id
    WHERE up.user_id = p_user_id
      AND p.key = p_permission_key
  ) THEN
    RETURN true;
  END IF;

  -- Check role-based permission
  IF EXISTS (
    SELECT 1
    FROM private.role_permissions rp
    JOIN private.permissions p ON p.permission_id = rp.permission_id
    WHERE rp.role = v_role
      AND p.key = p_permission_key
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION private.has_permission FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_permission TO authenticated;

-- ─── roles policies ─────────────────────────────────────────────────────────

CREATE POLICY "roles_select" ON private.roles
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

CREATE POLICY "roles_insert" ON private.roles
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

CREATE POLICY "roles_update" ON private.roles
  FOR UPDATE TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'permissions.manage'))
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

-- ─── permissions policies ───────────────────────────────────────────────────

CREATE POLICY "permissions_select" ON private.permissions
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

CREATE POLICY "permissions_insert" ON private.permissions
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

CREATE POLICY "permissions_update" ON private.permissions
  FOR UPDATE TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'permissions.manage'))
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

-- ─── role_permissions policies ──────────────────────────────────────────────

CREATE POLICY "role_permissions_select" ON private.role_permissions
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

CREATE POLICY "role_permissions_insert" ON private.role_permissions
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

CREATE POLICY "role_permissions_update" ON private.role_permissions
  FOR UPDATE TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'permissions.manage'))
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

CREATE POLICY "role_permissions_delete" ON private.role_permissions
  FOR DELETE TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

-- ─── user_permissions policies ──────────────────────────────────────────────

-- Users can see their own direct grants; admins see all
CREATE POLICY "user_permissions_select" ON private.user_permissions
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR private.has_permission((SELECT auth.uid()), 'permissions.manage')
  );

CREATE POLICY "user_permissions_insert" ON private.user_permissions
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

CREATE POLICY "user_permissions_delete" ON private.user_permissions
  FOR DELETE TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'permissions.manage'));

-- ─── user_profiles policies ─────────────────────────────────────────────────

-- Users can read their own profile; users.view grants read access to all
CREATE POLICY "user_profiles_select" ON private.user_profiles
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR private.has_permission((SELECT auth.uid()), 'users.view')
  );

CREATE POLICY "user_profiles_insert" ON private.user_profiles
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'users.create'));

-- Users can update their own profile; users.edit grants update access to all
CREATE POLICY "user_profiles_update" ON private.user_profiles
  FOR UPDATE TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR private.has_permission((SELECT auth.uid()), 'users.edit')
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR private.has_permission((SELECT auth.uid()), 'users.edit')
  );

-- ─── user_secret policies ───────────────────────────────────────────────────
-- Strictly own-row access. No permission override — encryption keys are personal.

CREATE POLICY "user_secret_select" ON private.user_secret
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "user_secret_insert" ON private.user_secret
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "user_secret_update" ON private.user_secret
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- ─── audit_logs policies ────────────────────────────────────────────────────

CREATE POLICY "audit_logs_select" ON private.audit_logs
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'audit_logs.view'));

-- Users can only insert audit entries as themselves
CREATE POLICY "audit_logs_insert" ON private.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (actor_id = (SELECT auth.uid()));

-- No UPDATE or DELETE policies — audit log is append-only

-- ============================================================================
-- Section: create auth functions views seed
-- ============================================================================

-- Migration: API views, functions, triggers, and seed data for login module

-- ══════════════════════════════════════════════════════════════════════════════
-- VIEWS (all security_invoker = on — RLS on private tables always applies)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW api.user_profiles
  WITH (security_invoker = on) AS
  SELECT user_id, role, first_name, middle_name, last_name,
         is_active, contact_number, address, created_at, updated_at
  FROM private.user_profiles
  WHERE is_active = true;

CREATE VIEW api.user_secret
  WITH (security_invoker = on) AS
  SELECT user_id, encrypted_private_key, public_key, pk_salt, pk_nonce,
         recovery_encrypted_private_key, recovery_salt, recovery_nonce, created_at
  FROM private.user_secret;

CREATE VIEW api.audit_logs
  WITH (security_invoker = on) AS
  SELECT log_id, actor_id, details, severity_level, ip_address,
         event_type, changes, "timestamp"
  FROM private.audit_logs;

CREATE VIEW api.roles
  WITH (security_invoker = on) AS
  SELECT role_id, name, description, is_system, created_at, updated_at
  FROM private.roles;

CREATE VIEW api.permissions
  WITH (security_invoker = on) AS
  SELECT permission_id, key, label, description, category, sort_order
  FROM private.permissions;

CREATE VIEW api.role_permissions
  WITH (security_invoker = on) AS
  SELECT role, permission_id, granted_at, granted_by
  FROM private.role_permissions;

CREATE VIEW api.user_permissions
  WITH (security_invoker = on) AS
  SELECT user_id, permission_id, granted_at, granted_by
  FROM private.user_permissions;

-- View grants
GRANT SELECT ON api.user_profiles TO authenticated, service_role;
GRANT SELECT ON api.user_secret TO authenticated, service_role;
GRANT SELECT ON api.audit_logs TO authenticated, service_role;
GRANT SELECT ON api.roles TO authenticated, service_role;
GRANT SELECT ON api.permissions TO authenticated, service_role;
GRANT SELECT ON api.role_permissions TO authenticated, service_role;
GRANT SELECT ON api.user_permissions TO authenticated, service_role;

-- Allow INSERT/UPDATE through simple views (they pass through to private tables)
GRANT INSERT, UPDATE ON api.user_profiles TO authenticated, service_role;
GRANT INSERT, UPDATE ON api.user_secret TO authenticated, service_role;
GRANT INSERT ON api.audit_logs TO authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON api.role_permissions TO authenticated, service_role;
GRANT INSERT, DELETE ON api.user_permissions TO authenticated, service_role;
GRANT INSERT, UPDATE ON api.roles TO authenticated, service_role;
GRANT INSERT, UPDATE ON api.permissions TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- FUNCTIONS
-- ══════════════════════════════════════════════════════════════════════════════

-- Get current user's own profile (SECURITY INVOKER — RLS applies)
CREATE FUNCTION api.get_my_profile()
RETURNS SETOF private.user_profiles
LANGUAGE sql
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT * FROM private.user_profiles
  WHERE user_id = (SELECT auth.uid());
$$;

REVOKE ALL ON FUNCTION api.get_my_profile FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.get_my_profile TO authenticated;

-- Log failed login attempts (called after 5 consecutive failures)
-- SECURITY DEFINER required: queries auth.users to resolve email → user_id
CREATE FUNCTION api.log_failed_login(p_email text, p_ip_address text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_name text;
  v_details text;
BEGIN
  -- Resolve email to user_id via auth.users + user_profiles
  SELECT up.user_id INTO v_actor_id
  FROM private.user_profiles up
  JOIN auth.users au ON au.id = up.user_id
  WHERE au.email = p_email
  LIMIT 1;

  IF v_actor_id IS NOT NULL THEN
    SELECT TRIM(
      COALESCE(LEFT(up.first_name, 1) || '. ', '') ||
      COALESCE(LEFT(up.middle_name, 1) || '. ', '') ||
      COALESCE(up.last_name, '')
    )
    INTO v_actor_name
    FROM private.user_profiles up
    WHERE up.user_id = v_actor_id;

    v_details := v_actor_name || ' Failed Login 5 times';
  ELSE
    v_details := 'Unknown Account tried to Login 5 times';
  END IF;

  INSERT INTO private.audit_logs (actor_id, details, severity_level, ip_address, event_type)
  VALUES (v_actor_id, v_details, 'warning', p_ip_address::inet, 'Failed Login');
END;
$$;

REVOKE ALL ON FUNCTION api.log_failed_login FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.log_failed_login TO authenticated;

-- Admin: create/update a user profile after invite
-- SECURITY DEFINER required: upserts profiles for other users
CREATE FUNCTION api.admin_create_user_profile(
  p_user_id uuid,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_role text DEFAULT 'User'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  UPDATE private.user_profiles
  SET first_name  = p_first_name,
      middle_name = p_middle_name,
      last_name   = p_last_name,
      role        = p_role
  WHERE user_id = p_user_id;

  -- If trigger hasn't fired yet (edge case), insert instead
  IF NOT FOUND THEN
    INSERT INTO private.user_profiles (user_id, first_name, middle_name, last_name, role, is_active)
    VALUES (p_user_id, p_first_name, p_middle_name, p_last_name, p_role, true);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION api.admin_create_user_profile FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.admin_create_user_profile TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- TRIGGERS
-- ══════════════════════════════════════════════════════════════════════════════

-- Auto-update updated_at on user_profiles and roles
CREATE FUNCTION private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER user_profiles_set_updated_at
  BEFORE UPDATE ON private.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER roles_set_updated_at
  BEFORE UPDATE ON private.roles
  FOR EACH ROW
  EXECUTE FUNCTION private.set_updated_at();

-- Auto-create profile row when a new auth user signs up
CREATE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  INSERT INTO private.user_profiles (user_id, role)
  VALUES (NEW.id, 'User');
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION private.handle_new_user();

-- ══════════════════════════════════════════════════════════════════════════════
-- SEED DATA
-- ══════════════════════════════════════════════════════════════════════════════

-- ─── Roles ──────────────────────────────────────────────────────────────────

INSERT INTO private.roles (name, description, is_system) VALUES
  ('User',               'Default role for new signups. No permissions until assigned by an admin.', false),
  ('System Admin',       'Full system access. Cannot be restricted.',                                true),
  ('User Admin',         'Manages user accounts and role assignments.',                               true),
  ('Application Officer','Manages filing forms and submissions.',                                     true),
  ('Finance Officer',    'Manages invoices, payments, and financial reports.',                        true),
  ('Auditor',            'Read-only access to audit logs.',                                           true),
  ('Patent Team',        'Handles patent applications and related files.',                            true),
  ('TM Team',            'Handles trademark applications and related files.',                         true),
  ('Copyright Team',     'Handles copyright applications and related files.',                         true);

-- ─── Permissions ────────────────────────────────────────────────────────────

INSERT INTO private.permissions (key, label, description, category, sort_order) VALUES
  ('users.reset_password',  'Reset User Password',      'Allows resetting a user''s password and encryption keys', 'Users',        5),
  ('dashboard.view',        'View Dashboard',            'Access the main dashboard page.',                          'Dashboard',    100),
  ('applications.view',     'View Applications',         'View client IP applications.',                             'Applications', 200),
  ('applications.edit',     'Edit Applications',         'Modify existing applications.',                            'Applications', 202),
  ('applications.archive',  'Archive Applications',      'Archive and restore IP applications.',                     'Applications', 203),
  ('files.view',            'View Files',                'Browse and view stored files.',                            'Files',        300),
  ('files.upload',          'Upload Files',              'Upload new files to the system.',                          'Files',        301),
  ('files.download',        'Download Files',            'Download decrypted files.',                                'Files',        302),
  ('files.revision',        'Upload Revision',           'Add revisions to existing files.',                         'Files',        303),
  ('files.archive',         'Archive Files',             'Archive and restore files.',                               'Files',        304),
  ('clients.view',          'View Client Profiles',      'View client profile information.',                         'Clients',      400),
  ('clients.edit',          'Edit Client Profiles',      'Modify client profile details.',                           'Clients',      401),
  ('clients.archive',       'Archive Clients',           'Archive and restore client profiles.',                     'Clients',      402),
  ('invoices.view',         'View Invoices',             'View invoices and payment history.',                       'Invoices',     500),
  ('invoices.create',       'Create Invoices',           'Create new invoices.',                                     'Invoices',     501),
  ('invoices.edit',         'Edit Invoices',             'Modify or cancel existing invoices.',                      'Invoices',     502),
  ('reports.view',          'View Reports',              'Access the reports section.',                              'Reports',      600),
  ('reports.generate',      'Generate Reports',          'Generate and export reports.',                             'Reports',      601),
  ('users.view',            'View Users',                'View the user management list.',                           'Users',        700),
  ('users.create',          'Create Users',              'Invite new users to the system.',                          'Users',        701),
  ('users.edit',            'Edit Users',                'Modify user profiles and roles.',                          'Users',        702),
  ('users.archive',         'Archive Users',             'Deactivate user accounts.',                                'Users',        703),
  ('forms.view',            'View Filing Forms',         'Access filing form templates.',                            'Forms',        800),
  ('forms.submit',          'Submit Filing Forms',       'Submit completed filing forms.',                           'Forms',        801),
  ('audit_logs.view',       'View Audit Logs',           'View system audit trail.',                                 'Audit Logs',   900),
  ('settings.view',         'View Account Settings',     'Access personal account settings.',                        'Settings',     1000),
  ('settings.company',      'Manage Company Settings',   'Edit company BIR registration info.',                      'Settings',     1001),
  ('permissions.manage',    'Manage Role Permissions',   'Configure permission assignments for roles.',              'Permissions',  1100);

-- ─── Role ↔ Permission Mappings ────────────────────────────────────────────

-- Helper to look up permission_id by key
CREATE FUNCTION private._seed_role_perm(p_role text, p_key text)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO private.role_permissions (role, permission_id)
  SELECT p_role, p.permission_id
  FROM private.permissions p
  WHERE p.key = p_key
  ON CONFLICT DO NOTHING;
END;
$$;

-- System Admin (minimal explicit grants — has_permission() bypasses checks)
SELECT private._seed_role_perm('System Admin', 'users.reset_password');

-- User Admin
SELECT private._seed_role_perm('User Admin', 'users.reset_password');
SELECT private._seed_role_perm('User Admin', 'users.view');
SELECT private._seed_role_perm('User Admin', 'users.edit');
SELECT private._seed_role_perm('User Admin', 'users.archive');
SELECT private._seed_role_perm('User Admin', 'settings.view');
SELECT private._seed_role_perm('User Admin', 'permissions.manage');

-- Application Officer
SELECT private._seed_role_perm('Application Officer', 'dashboard.view');
SELECT private._seed_role_perm('Application Officer', 'files.view');
SELECT private._seed_role_perm('Application Officer', 'forms.view');
SELECT private._seed_role_perm('Application Officer', 'forms.submit');
SELECT private._seed_role_perm('Application Officer', 'settings.view');

-- Auditor
SELECT private._seed_role_perm('Auditor', 'dashboard.view');
SELECT private._seed_role_perm('Auditor', 'audit_logs.view');
SELECT private._seed_role_perm('Auditor', 'settings.view');

-- Finance Officer
SELECT private._seed_role_perm('Finance Officer', 'dashboard.view');
SELECT private._seed_role_perm('Finance Officer', 'invoices.view');
SELECT private._seed_role_perm('Finance Officer', 'invoices.create');
SELECT private._seed_role_perm('Finance Officer', 'invoices.edit');
SELECT private._seed_role_perm('Finance Officer', 'reports.view');
SELECT private._seed_role_perm('Finance Officer', 'reports.generate');
SELECT private._seed_role_perm('Finance Officer', 'settings.view');

-- Patent Team
SELECT private._seed_role_perm('Patent Team', 'dashboard.view');
SELECT private._seed_role_perm('Patent Team', 'applications.view');
SELECT private._seed_role_perm('Patent Team', 'applications.edit');
SELECT private._seed_role_perm('Patent Team', 'files.view');
SELECT private._seed_role_perm('Patent Team', 'files.upload');
SELECT private._seed_role_perm('Patent Team', 'files.download');
SELECT private._seed_role_perm('Patent Team', 'clients.view');
SELECT private._seed_role_perm('Patent Team', 'clients.edit');
SELECT private._seed_role_perm('Patent Team', 'settings.view');

-- TM Team
SELECT private._seed_role_perm('TM Team', 'dashboard.view');
SELECT private._seed_role_perm('TM Team', 'applications.view');
SELECT private._seed_role_perm('TM Team', 'applications.edit');
SELECT private._seed_role_perm('TM Team', 'files.view');
SELECT private._seed_role_perm('TM Team', 'files.upload');
SELECT private._seed_role_perm('TM Team', 'files.download');
SELECT private._seed_role_perm('TM Team', 'clients.view');
SELECT private._seed_role_perm('TM Team', 'clients.edit');
SELECT private._seed_role_perm('TM Team', 'settings.view');

-- Copyright Team
SELECT private._seed_role_perm('Copyright Team', 'applications.view');
SELECT private._seed_role_perm('Copyright Team', 'applications.edit');
SELECT private._seed_role_perm('Copyright Team', 'files.view');
SELECT private._seed_role_perm('Copyright Team', 'files.upload');
SELECT private._seed_role_perm('Copyright Team', 'files.download');
SELECT private._seed_role_perm('Copyright Team', 'files.revision');
SELECT private._seed_role_perm('Copyright Team', 'clients.view');
SELECT private._seed_role_perm('Copyright Team', 'clients.edit');
SELECT private._seed_role_perm('Copyright Team', 'settings.view');

-- Clean up seed helper
DROP FUNCTION private._seed_role_perm;

-- ============================================================================
-- Section: lock down privileged functions
-- ============================================================================

-- Migration: Lock down privileged API functions (fix advisor lint 0029)
-- Applied to remote via Supabase MCP on 2026-07-28; file mirrors applied SQL.
-- All statements are idempotent so a later `supabase db push` re-apply is safe.
--
-- Previously both functions were SECURITY DEFINER with EXECUTE granted to
-- `authenticated`, meaning any signed-in user could:
--   * call admin_create_user_profile() to overwrite ANY user's profile,
--     including setting role = 'System Admin' (privilege escalation), and
--   * call log_failed_login() to pollute the audit trail with forged entries.
-- Both are now restricted to service_role (server-side use only).

-- ─── admin_create_user_profile ───────────────────────────────────────────────
-- SECURITY DEFINER is unnecessary here: service_role bypasses RLS and already
-- has INSERT/UPDATE on private.user_profiles. SECURITY INVOKER makes RLS the
-- safety net if EXECUTE is ever mistakenly granted to a user role again.
CREATE OR REPLACE FUNCTION api.admin_create_user_profile(
  p_user_id uuid,
  p_first_name text,
  p_middle_name text,
  p_last_name text,
  p_role text DEFAULT 'User'
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public
AS $$
BEGIN
  UPDATE private.user_profiles
  SET first_name  = p_first_name,
      middle_name = p_middle_name,
      last_name   = p_last_name,
      role        = p_role
  WHERE user_id = p_user_id;

  -- If trigger hasn't fired yet (edge case), insert instead
  IF NOT FOUND THEN
    INSERT INTO private.user_profiles (user_id, first_name, middle_name, last_name, role, is_active)
    VALUES (p_user_id, p_first_name, p_middle_name, p_last_name, p_role, true);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION api.admin_create_user_profile(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.admin_create_user_profile(uuid, text, text, text, text) TO service_role;

-- ─── log_failed_login ────────────────────────────────────────────────────────
-- Must remain SECURITY DEFINER: it resolves email -> user_id via auth.users,
-- which the service_role role cannot read. Hardened instead:
--   * search_path = '' with fully qualified identifiers (no search_path hijack)
--   * input length caps (email 254, IPv6 max 45) to bound log bloat
CREATE OR REPLACE FUNCTION api.log_failed_login(p_email text, p_ip_address text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_name text;
  v_details text;
  v_email text := LEFT(p_email, 254);
  v_ip text := LEFT(p_ip_address, 45);
BEGIN
  -- Resolve email to user_id via auth.users + user_profiles
  SELECT up.user_id INTO v_actor_id
  FROM private.user_profiles up
  JOIN auth.users au ON au.id = up.user_id
  WHERE au.email = v_email
  LIMIT 1;

  IF v_actor_id IS NOT NULL THEN
    SELECT TRIM(
      COALESCE(LEFT(up.first_name, 1) || '. ', '') ||
      COALESCE(LEFT(up.middle_name, 1) || '. ', '') ||
      COALESCE(up.last_name, '')
    )
    INTO v_actor_name
    FROM private.user_profiles up
    WHERE up.user_id = v_actor_id;

    v_details := v_actor_name || ' Failed Login 5 times';
  ELSE
    v_details := 'Unknown Account tried to Login 5 times';
  END IF;

  INSERT INTO private.audit_logs (actor_id, details, severity_level, ip_address, event_type)
  VALUES (v_actor_id, v_details, 'warning', v_ip::inet, 'Failed Login');
END;
$$;

REVOKE ALL ON FUNCTION api.log_failed_login(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.log_failed_login(text, text) TO service_role;

-- ============================================================================
-- Section: create application module
-- ============================================================================

-- Migration: Application module — client_profiles, ip_applications, lookup tables,
-- api views, RLS policies, get_my_permissions(), lookup seeds + demo seed data.
-- DMVault application module schema and RLS hardening:
--   * tables in `private`, security_invoker views in `api`
--   * inventor_names / contact_details as JSONB (not text[])
--   * team-based visibility enforced by RLS
--   * zero USING(true) policies; no DELETE policies (archive-only)
-- NOTE: cascade-archiving of files under an application is intentionally deferred —
-- file_metadata arrives with the files module; its migration must add a trigger
-- (or FK action) that archives child rows when ip_applications.is_archived flips.

-- ══════════════════════════════════════════════════════════════════════════════
-- ENUM
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TYPE private.ip_application_status AS ENUM (
  'Client Intake', 'Drafting', 'Filing', 'Examination', 'Publication', 'Grant', 'Completed'
);

-- ══════════════════════════════════════════════════════════════════════════════
-- TABLES
-- ══════════════════════════════════════════════════════════════════════════════

-- ─── Lookup: type_of_invention ────────────────────────────────────────────────

CREATE TABLE private.type_of_invention (
  id         bigint      PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  name       text        NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.type_of_invention ENABLE ROW LEVEL SECURITY;

-- ─── Lookup: pre_protection_status ────────────────────────────────────────────

CREATE TABLE private.pre_protection_status (
  id         bigint      PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  name       text        NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.pre_protection_status ENABLE ROW LEVEL SECURITY;

-- ─── Lookup: type_of_office_action ────────────────────────────────────────────

CREATE TABLE private.type_of_office_action (
  id         bigint      PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  name       text        NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.type_of_office_action ENABLE ROW LEVEL SECURITY;

-- ─── client_profiles ──────────────────────────────────────────────────────────

CREATE TABLE private.client_profiles (
  client_id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  is_individual      boolean     NOT NULL DEFAULT true,
  first_name         text        NOT NULL,
  last_name          text        NOT NULL,
  middle_name        text,
  email              text,
  mobile_number      text,
  nationality        text,
  company_name       text,
  company_address    text,
  tin                text,
  business_style     text,
  registered_address text,
  is_archived        boolean     NOT NULL DEFAULT false,
  archived_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.client_profiles ENABLE ROW LEVEL SECURITY;

-- ─── ip_applications ──────────────────────────────────────────────────────────

CREATE TABLE private.ip_applications (
  application_id           uuid                          PRIMARY KEY DEFAULT gen_random_uuid(),
  application_number       text,
  client_id                uuid                          NOT NULL REFERENCES private.client_profiles(client_id) ON DELETE RESTRICT,
  title_of_invention       text                          NOT NULL,
  type_of_invention_id     bigint                        NOT NULL REFERENCES private.type_of_invention(id) ON DELETE RESTRICT,
  pre_protection_status_id bigint                        REFERENCES private.pre_protection_status(id) ON DELETE SET NULL,
  type_of_office_action_id bigint                        REFERENCES private.type_of_office_action(id) ON DELETE SET NULL,
  status                   private.ip_application_status NOT NULL DEFAULT 'Client Intake',
  filling_date             date,
  ipophil_link             text,
  fees                     numeric(12, 2),
  deadline                 date,
  mailing_date             date,
  publication_date         date,
  inventor_names           jsonb                         NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(inventor_names) = 'array'),
  contact_details          jsonb                         NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(contact_details) = 'array'),
  link_to_folder           text,
  remarks                  text,
  team_assigned            text                          REFERENCES private.roles(name) ON DELETE SET NULL,
  is_archived              boolean                       NOT NULL DEFAULT false,
  archived_at              timestamptz,
  created_at               timestamptz                   NOT NULL DEFAULT now(),
  updated_at               timestamptz                   NOT NULL DEFAULT now()
);

ALTER TABLE private.ip_applications ENABLE ROW LEVEL SECURITY;

-- ─── Indexes ──────────────────────────────────────────────────────────────────
-- Every FK column gets an index; status/team are the hot RLS + filter columns.

CREATE INDEX idx_ip_applications_client ON private.ip_applications(client_id);
CREATE INDEX idx_ip_applications_status ON private.ip_applications(status);
CREATE INDEX idx_ip_applications_team ON private.ip_applications(team_assigned);
CREATE INDEX idx_ip_applications_type ON private.ip_applications(type_of_invention_id);
CREATE INDEX idx_ip_applications_created ON private.ip_applications(created_at DESC);
CREATE INDEX idx_ip_applications_active ON private.ip_applications(is_archived) WHERE is_archived = false;
CREATE INDEX idx_client_profiles_active ON private.client_profiles(is_archived) WHERE is_archived = false;

-- ─── updated_at triggers (reuses auth-module helper) ──────────────────────────

CREATE TRIGGER client_profiles_set_updated_at
  BEFORE UPDATE ON private.client_profiles
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE TRIGGER ip_applications_set_updated_at
  BEFORE UPDATE ON private.ip_applications
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ─── Grants on private tables ─────────────────────────────────────────────────
-- No DELETE for authenticated: removal happens via is_archived, never hard delete.

GRANT SELECT, INSERT, UPDATE ON private.client_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON private.ip_applications TO authenticated;
GRANT SELECT ON private.type_of_invention TO authenticated;
GRANT SELECT ON private.pre_protection_status TO authenticated;
GRANT SELECT ON private.type_of_office_action TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON private.client_profiles TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.ip_applications TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.type_of_invention TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.pre_protection_status TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.type_of_office_action TO service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- HELPER: current user's role name (mirrors has_permission() hardening)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION private.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT role FROM private.user_profiles WHERE user_id = (SELECT auth.uid());
$$;

REVOKE ALL ON FUNCTION private.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_role() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- RLS POLICIES
-- Team scoping: System Admin sees
-- everything; other roles only see applications assigned to their team.
-- ══════════════════════════════════════════════════════════════════════════════

-- ─── client_profiles ──────────────────────────────────────────────────────────

CREATE POLICY "client_profiles_select" ON private.client_profiles
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'clients.view'));

CREATE POLICY "client_profiles_insert" ON private.client_profiles
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'clients.edit'));

CREATE POLICY "client_profiles_update" ON private.client_profiles
  FOR UPDATE TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'clients.edit'))
  WITH CHECK (private.has_permission((SELECT auth.uid()), 'clients.edit'));

-- ─── ip_applications ──────────────────────────────────────────────────────────

CREATE POLICY "ip_applications_select" ON private.ip_applications
  FOR SELECT TO authenticated
  USING (
    private.has_permission((SELECT auth.uid()), 'applications.view')
    AND (
      private.current_user_role() = 'System Admin'
      OR team_assigned = private.current_user_role()
    )
  );

CREATE POLICY "ip_applications_insert" ON private.ip_applications
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission((SELECT auth.uid()), 'applications.edit')
    AND (
      private.current_user_role() = 'System Admin'
      OR team_assigned = private.current_user_role()
    )
  );

-- One UPDATE policy covers both editors and archivers; the app layer decides
-- which columns it writes (archive action only touches is_archived/archived_at).
CREATE POLICY "ip_applications_update" ON private.ip_applications
  FOR UPDATE TO authenticated
  USING (
    (
      private.has_permission((SELECT auth.uid()), 'applications.edit')
      OR private.has_permission((SELECT auth.uid()), 'applications.archive')
    )
    AND (
      private.current_user_role() = 'System Admin'
      OR team_assigned = private.current_user_role()
    )
  )
  WITH CHECK (
    (
      private.has_permission((SELECT auth.uid()), 'applications.edit')
      OR private.has_permission((SELECT auth.uid()), 'applications.archive')
    )
    AND (
      private.current_user_role() = 'System Admin'
      OR team_assigned = private.current_user_role()
    )
  );

-- ─── lookup tables (read-only for users with application access) ─────────────

CREATE POLICY "type_of_invention_select" ON private.type_of_invention
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'applications.view'));

CREATE POLICY "pre_protection_status_select" ON private.pre_protection_status
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'applications.view'));

CREATE POLICY "type_of_office_action_select" ON private.type_of_office_action
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'applications.view'));

-- ══════════════════════════════════════════════════════════════════════════════
-- API VIEWS (security_invoker = on — RLS on private tables always applies)
-- FK id columns are exposed so PostgREST can embed the related views.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW api.client_profiles
  WITH (security_invoker = on) AS
  SELECT client_id, is_individual, first_name, last_name, middle_name, email,
         mobile_number, nationality, company_name, company_address, tin,
         business_style, registered_address, is_archived, archived_at,
         created_at, updated_at
  FROM private.client_profiles
  WHERE is_archived = false;

CREATE VIEW api.ip_applications
  WITH (security_invoker = on) AS
  SELECT application_id, application_number, client_id, title_of_invention,
         type_of_invention_id, pre_protection_status_id, type_of_office_action_id,
         status, filling_date, ipophil_link, fees, deadline, mailing_date,
         publication_date, inventor_names, contact_details, link_to_folder,
         remarks, team_assigned, is_archived, archived_at, created_at, updated_at
  FROM private.ip_applications
  WHERE is_archived = false;

CREATE VIEW api.type_of_invention
  WITH (security_invoker = on) AS
  SELECT id, name, created_at FROM private.type_of_invention;

CREATE VIEW api.pre_protection_status
  WITH (security_invoker = on) AS
  SELECT id, name, created_at FROM private.pre_protection_status;

CREATE VIEW api.type_of_office_action
  WITH (security_invoker = on) AS
  SELECT id, name, created_at FROM private.type_of_office_action;

GRANT SELECT ON api.client_profiles TO authenticated, service_role;
GRANT SELECT ON api.ip_applications TO authenticated, service_role;
GRANT SELECT ON api.type_of_invention TO authenticated, service_role;
GRANT SELECT ON api.pre_protection_status TO authenticated, service_role;
GRANT SELECT ON api.type_of_office_action TO authenticated, service_role;

-- Allow INSERT/UPDATE through the simple views (RLS policies still gate writes)
GRANT INSERT, UPDATE ON api.client_profiles TO authenticated, service_role;
GRANT INSERT, UPDATE ON api.ip_applications TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- FUNCTION: effective permission keys for the current user
-- SECURITY DEFINER required: role_permissions / permissions are RLS-gated to
-- permissions.manage, so a plain invoker could not resolve its own grants.
-- Returns data for the CALLER only (same trust pattern as get_my_profile).
-- ══════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION api.get_my_permissions()
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_role text;
  v_keys text[];
BEGIN
  SELECT role INTO v_role
  FROM private.user_profiles
  WHERE user_id = (SELECT auth.uid());

  IF v_role IS NULL THEN
    RETURN '{}';
  END IF;

  -- System Admin bypasses all checks (matches private.has_permission)
  IF v_role = 'System Admin' THEN
    SELECT coalesce(array_agg(p.key ORDER BY p.key), '{}')
    INTO v_keys
    FROM private.permissions p;
    RETURN v_keys;
  END IF;

  SELECT coalesce(array_agg(DISTINCT p.key), '{}')
  INTO v_keys
  FROM private.permissions p
  WHERE EXISTS (
      SELECT 1
      FROM private.user_permissions up
      WHERE up.permission_id = p.permission_id
        AND up.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM private.role_permissions rp
      WHERE rp.permission_id = p.permission_id
        AND rp.role = v_role
    );

  RETURN v_keys;
END;
$$;

REVOKE ALL ON FUNCTION api.get_my_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_my_permissions() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- SEED DATA: lookup tables
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO private.type_of_invention (id, name) OVERRIDING SYSTEM VALUE VALUES
  (1, 'Patent'),
  (2, 'Utility Model'),
  (3, 'Industrial Design'),
  (4, 'Trademark'),
  (5, 'Copyright')
ON CONFLICT (id) DO NOTHING;

INSERT INTO private.pre_protection_status (id, name) OVERRIDING SYSTEM VALUE VALUES
  (1, 'IP Assessment'),
  (2, 'Awaiting full disclosure'),
  (3, 'For drafting'),
  (4, 'Awaiting requirements'),
  (5, 'Filed to IPOPHIL'),
  (6, 'With adverse information'),
  (7, 'For filling'),
  (8, 'Not for filling')
ON CONFLICT (id) DO NOTHING;

INSERT INTO private.type_of_office_action (id, name) OVERRIDING SYSTEM VALUE VALUES
  (1, 'Acknowledgement and Accordance of Filing Date'),
  (2, 'Registrability Report'),
  (3, 'Formality Examination Report'),
  (4, 'Subsequent Formality Examination Report'),
  (5, 'Notice of Publication'),
  (6, 'Substantive Examination Report'),
  (7, 'Subsequent Substantive Examination Report'),
  (8, 'Notice of Withdrawal'),
  (9, 'Notice of Revival'),
  (10, 'Notice of Allowance'),
  (11, 'Issuance of Registration Certificate'),
  (12, 'Issuance of LP Certificate'),
  (13, 'Supplementary Office Action'),
  (14, 'Notice of UM Conversion'),
  (15, 'Notice to Pay Annual Fee'),
  (16, 'Notice of Incomplete Application'),
  (17, 'Notice of Denial Request'),
  (18, 'Completion of Final Requirements')
ON CONFLICT (id) DO NOTHING;

-- Keep identity sequences ahead of the explicitly seeded ids
SELECT setval('private.type_of_invention_id_seq', (SELECT max(id) FROM private.type_of_invention));
SELECT setval('private.pre_protection_status_id_seq', (SELECT max(id) FROM private.pre_protection_status));
SELECT setval('private.type_of_office_action_id_seq', (SELECT max(id) FROM private.type_of_office_action));

-- ══════════════════════════════════════════════════════════════════════════════
-- DEMO SEED DATA (development/visual verification only — strip before cutover)
-- 4 clients + 10 applications across all statuses, types, and team assignments.
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO private.client_profiles (
  client_id, is_individual, first_name, last_name, middle_name, email,
  mobile_number, nationality, company_name, company_address
) VALUES
  ('a0000000-0000-4000-8000-000000000001', true,  'Juan',    'Dela Cruz', 'Mercado',  'juan.delacruz@example.com',   '+63 917 555 0101', 'Filipino', NULL, NULL),
  ('a0000000-0000-4000-8000-000000000002', true,  'Maria',   'Santos',    NULL,       'maria.santos@example.com',    '+63 918 555 0102', 'Filipino', NULL, NULL),
  ('a0000000-0000-4000-8000-000000000003', false, 'Ricardo', 'Lim',       'Tan',      'rlim@acmeventures.ph',       '+63 919 555 0103', 'Filipino', 'Acme Ventures Corp.', 'Legazpi Village, Makati City'),
  ('a0000000-0000-4000-8000-000000000004', false, 'Andrea',  'Reyes',     NULL,       'andrea@brightlabs.io',        '+63 920 555 0104', 'Filipino', 'BrightLabs Innovations Inc.', 'IT Park, Cebu City')
ON CONFLICT (client_id) DO NOTHING;

INSERT INTO private.ip_applications (
  application_id, application_number, client_id, title_of_invention,
  type_of_invention_id, pre_protection_status_id, type_of_office_action_id,
  status, filling_date, fees, deadline, publication_date, inventor_names,
  contact_details, team_assigned, remarks, created_at
) VALUES
  ('b0000000-0000-4000-8000-000000000001', '1-2026-000101', 'a0000000-0000-4000-8000-000000000001', 'Portable Water Purification Device',
   1, 5, 3, 'Filing', '2026-03-02', 18500.00, '2026-09-15', NULL,
   '["Juan M. Dela Cruz", "Elena Villanueva"]', '["juan.delacruz@example.com", "+63 917 555 0101"]',
   'Patent Team', 'Awaiting formality examination report.', '2026-02-18 09:24:00+00'),
  ('b0000000-0000-4000-8000-000000000002', '1-2026-000102', 'a0000000-0000-4000-8000-000000000001', 'Foldable Solar Charger',
   2, 3, NULL, 'Drafting', NULL, NULL, '2026-08-30', NULL,
   '["Juan M. Dela Cruz"]', '["juan.delacruz@example.com"]',
   'Patent Team', 'Claims under review by drafting team.', '2026-03-11 14:05:00+00'),
  ('b0000000-0000-4000-8000-000000000003', NULL, 'a0000000-0000-4000-8000-000000000002', 'Ergonomic Chair Shell',
   3, 2, NULL, 'Client Intake', NULL, NULL, NULL, NULL,
   '["Maria Santos", "Paolo Gutierrez"]', '["maria.santos@example.com"]',
   'Patent Team', 'Waiting for full disclosure documents.', '2026-06-25 08:40:00+00'),
  ('b0000000-0000-4000-8000-000000000004', '1-2026-000104', 'a0000000-0000-4000-8000-000000000003', 'KapeKabuhayan Logo',
   4, 5, 5, 'Publication', '2026-01-20', 5200.00, NULL, '2026-07-01',
   '["Acme Ventures Corp."]', '["rlim@acmeventures.ph"]',
   'TM Team', 'Published in e-Gazette; monitoring opposition period.', '2026-01-08 10:12:00+00'),
  ('b0000000-0000-4000-8000-000000000005', NULL, 'a0000000-0000-4000-8000-000000000003', 'SariSari Pay Word Mark',
   4, 1, NULL, 'Client Intake', NULL, NULL, NULL, NULL,
   '["Acme Ventures Corp."]', '["rlim@acmeventures.ph", "+63 919 555 0103"]',
   'TM Team', 'Initial IP assessment scheduled.', '2026-07-14 16:45:00+00'),
  ('b0000000-0000-4000-8000-000000000006', '1-2026-000106', 'a0000000-0000-4000-8000-000000000004', 'Barangay Accounting Software',
   5, 5, 11, 'Grant', '2025-11-05', 3200.00, NULL, NULL,
   '["Andrea Reyes", "Kiko Mercado"]', '["andrea@brightlabs.io"]',
   'Copyright Team', 'Certificate of registration issued.', '2025-10-22 11:30:00+00'),
  ('b0000000-0000-4000-8000-000000000007', '1-2026-000107', 'a0000000-0000-4000-8000-000000000004', 'Interactive Learning Modules',
   5, NULL, NULL, 'Completed', '2025-08-12', 2800.00, NULL, NULL,
   '["Andrea Reyes"]', '["andrea@brightlabs.io", "+63 920 555 0104"]',
   'Copyright Team', 'Deposited with NLB; case closed.', '2025-07-30 13:55:00+00'),
  ('b0000000-0000-4000-8000-000000000008', '1-2026-000108', 'a0000000-0000-4000-8000-000000000002', 'Rice Hull Briquetting Machine',
   1, 5, 6, 'Examination', '2026-02-27', 24000.00, '2026-10-01', NULL,
   '["Maria Santos", "Jose Rizalino"]', '["maria.santos@example.com"]',
   'Patent Team', 'Substantive examination report received; response drafting.', '2026-02-05 09:00:00+00'),
  ('b0000000-0000-4000-8000-000000000009', '1-2026-000109', 'a0000000-0000-4000-8000-000000000001', 'Multi-Function Farm Tool',
   2, 5, 1, 'Filing', '2026-05-19', 9500.00, '2026-11-20', NULL,
   '["Juan M. Dela Cruz", "Lorna Batumbakal"]', '["juan.delacruz@example.com"]',
   'Patent Team', NULL, '2026-05-02 15:20:00+00'),
  ('b0000000-0000-4000-8000-000000000010', '1-2026-000110', 'a0000000-0000-4000-8000-000000000003', 'Bamboo Lamp Series',
   3, 5, 5, 'Publication', '2026-04-07', 7300.00, NULL, '2026-07-22',
   '["Ricardo Lim"]', '["rlim@acmeventures.ph"]',
   'TM Team', 'Notice of publication acknowledged.', '2026-03-28 10:48:00+00'),
  ('b0000000-0000-4000-8000-000000000011', '1-2026-000111', 'a0000000-0000-4000-8000-000000000001', 'Smart Crop Irrigation System',
   1, 5, 6, 'Examination', '2026-03-10', 22500.00, '2026-10-15', NULL,
   '["Juan M. Dela Cruz", "Arnel Custodio"]', '["juan.delacruz@example.com"]',
   'Patent Team', 'Awaiting responses to examination report.', '2026-02-19 10:00:00+00'),
  ('b0000000-0000-4000-8000-000000000012', '1-2026-000112', 'a0000000-0000-4000-8000-000000000002', 'Eco-friendly Biodegradable Straws',
   2, 5, 2, 'Examination', '2026-04-12', 8200.00, '2026-11-01', NULL,
   '["Maria Santos"]', '["maria.santos@example.com"]',
   'Patent Team', 'Reviewing registrability report.', '2026-03-20 11:30:00+00'),
  ('b0000000-0000-4000-8000-000000000013', '1-2026-000113', 'a0000000-0000-4000-8000-000000000003', 'Modular Bamboo Wall Panels',
   3, 5, 5, 'Publication', '2026-05-01', 7500.00, NULL, '2026-08-25',
   '["Ricardo Lim", "Gerry Salcedo"]', '["rlim@acmeventures.ph"]',
   'TM Team', 'Monitoring publication period.', '2026-04-10 09:15:00+00'),
  ('b0000000-0000-4000-8000-000000000014', '1-2026-000114', 'a0000000-0000-4000-8000-000000000004', 'BrightPay Logo Mark',
   4, 5, 10, 'Grant', '2026-01-15', 5200.00, NULL, NULL,
   '["Andrea Reyes"]', '["andrea@brightlabs.io"]',
   'TM Team', 'Notice of allowance received, processing fees.', '2026-01-05 14:00:00+00'),
  ('b0000000-0000-4000-8000-000000000015', NULL, 'a0000000-0000-4000-8000-000000000001', 'IoT Household Power Monitor',
   1, 3, NULL, 'Drafting', NULL, NULL, '2026-09-30', NULL,
   '["Juan M. Dela Cruz"]', '["juan.delacruz@example.com"]',
   'Patent Team', 'Drafting of claims underway.', '2026-06-01 08:00:00+00'),
  ('b0000000-0000-4000-8000-000000000016', '1-2026-000116', 'a0000000-0000-4000-8000-000000000002', 'Hydroponic Nutrient Mixture',
   2, 5, 3, 'Filing', '2026-06-10', 9000.00, '2026-12-15', NULL,
   '["Maria Santos", "Dr. Felipe Castro"]', '["maria.santos@example.com"]',
   'Patent Team', 'Filing completed, awaiting formality exam.', '2026-05-28 10:30:00+00'),
  ('b0000000-0000-4000-8000-000000000017', '1-2026-000117', 'a0000000-0000-4000-8000-000000000003', 'Acme Logistics Tracking System',
   5, 5, 11, 'Grant', '2025-12-01', 3200.00, NULL, NULL,
   '["Ricardo Lim"]', '["rlim@acmeventures.ph"]',
   'Copyright Team', 'Registration certificate issued.', '2025-11-15 16:00:00+00'),
  ('b0000000-0000-4000-8000-000000000018', '1-2026-000118', 'a0000000-0000-4000-8000-000000000004', 'BrightOS Source Code v1',
   5, NULL, NULL, 'Completed', '2025-09-10', 2800.00, NULL, NULL,
   '["Andrea Reyes", "Lito Lapid"]', '["andrea@brightlabs.io"]',
   'Copyright Team', 'NLB deposit complete, closed.', '2025-08-20 13:00:00+00'),
  ('b0000000-0000-4000-8000-000000000019', NULL, 'a0000000-0000-4000-8000-000000000001', 'Self-cooling Beverage Can',
   1, 2, NULL, 'Client Intake', NULL, NULL, NULL, NULL,
   '["Juan M. Dela Cruz"]', '["juan.delacruz@example.com"]',
   'Patent Team', 'Awaiting complete technical specification.', '2026-07-20 09:00:00+00'),
  ('b0000000-0000-4000-8000-000000000020', '1-2026-000120', 'a0000000-0000-4000-8000-000000000002', 'Bamboo Fiber Textile Weave',
   3, 5, 1, 'Filing', '2026-07-01', 7800.00, '2027-01-05', NULL,
   '["Maria Santos"]', '["maria.santos@example.com"]',
   'TM Team', 'FDD issued, waiting for formal examination.', '2026-06-15 15:45:00+00'),
  ('b0000000-0000-4000-8000-000000000021', '1-2026-000121', 'a0000000-0000-4000-8000-000000000003', 'Acme Food Delivery App UI',
   3, 5, 3, 'Filing', '2026-07-05', 7300.00, '2027-01-10', NULL,
   '["Ricardo Lim", "Sarah Geronimo"]', '["rlim@acmeventures.ph"]',
   'TM Team', 'Formality examination report received.', '2026-06-20 11:00:00+00'),
  ('b0000000-0000-4000-8000-000000000022', '1-2026-000122', 'a0000000-0000-4000-8000-000000000004', 'Smart Ring Health Monitor',
   1, 5, 3, 'Filing', '2026-05-20', 18500.00, '2026-11-25', NULL,
   '["Andrea Reyes", "Vic Sotto"]', '["andrea@brightlabs.io"]',
   'Patent Team', 'Filing fee paid, awaiting office action.', '2026-05-05 10:20:00+00'),
  ('b0000000-0000-4000-8000-000000000023', '1-2026-000123', 'a0000000-0000-4000-8000-000000000001', 'Solar Powered Pest Trap',
   2, 5, 5, 'Publication', '2026-02-15', 9500.00, NULL, '2026-08-01',
   '["Juan M. Dela Cruz"]', '["juan.delacruz@example.com"]',
   'Patent Team', 'Published in e-Gazette.', '2026-02-01 14:15:00+00'),
  ('b0000000-0000-4000-8000-000000000024', '1-2026-000124', 'a0000000-0000-4000-8000-000000000002', 'Eco-Clean Cleaning Agent',
   4, 5, 11, 'Grant', '2026-01-10', 5200.00, NULL, NULL,
   '["Maria Santos"]', '["maria.santos@example.com"]',
   'TM Team', 'Certificate of registration received.', '2025-12-20 09:30:00+00'),
  ('b0000000-0000-4000-8000-000000000025', NULL, 'a0000000-0000-4000-8000-000000000003', 'Acme Fintech Architecture',
   5, 1, NULL, 'Client Intake', NULL, NULL, NULL, NULL,
   '["Ricardo Lim"]', '["rlim@acmeventures.ph"]',
   'Copyright Team', 'Assessment meeting scheduled.', '2026-07-25 16:30:00+00'),
  ('b0000000-0000-4000-8000-000000000026', '1-2026-000126', 'a0000000-0000-4000-8000-000000000004', 'BrightLabs Smart Plug firmware',
   5, 5, 1, 'Filing', '2026-06-25', 3200.00, '2026-12-30', NULL,
   '["Andrea Reyes"]', '["andrea@brightlabs.io"]',
   'Copyright Team', 'Acknowledgement of filing received.', '2026-06-18 13:40:00+00'),
  ('b0000000-0000-4000-8000-000000000027', '1-2026-000127', 'a0000000-0000-4000-8000-000000000001', 'Multi-Purpose Folding Ladder',
   2, 5, 10, 'Grant', '2026-02-10', 9500.00, NULL, NULL,
   '["Juan M. Dela Cruz"]', '["juan.delacruz@example.com"]',
   'Patent Team', 'Awaiting certificate print.', '2026-01-28 11:20:00+00'),
  ('b0000000-0000-4000-8000-000000000028', '1-2026-000128', 'a0000000-0000-4000-8000-000000000002', 'High-efficiency Heat Exchanger',
   1, 5, 6, 'Examination', '2026-03-25', 24000.00, '2026-10-30', NULL,
   '["Maria Santos", "Engr. Leo Valdez"]', '["maria.santos@example.com"]',
   'Patent Team', 'Drafting response to examination report.', '2026-03-05 10:10:00+00'),
  ('b0000000-0000-4000-8000-000000000029', '1-2026-000129', 'a0000000-0000-4000-8000-000000000003', 'Acme Office Partition Design',
   3, 5, 5, 'Publication', '2026-04-15', 7300.00, NULL, '2026-07-30',
   '["Ricardo Lim"]', '["rlim@acmeventures.ph"]',
   'TM Team', 'Notice of publication issued.', '2026-04-02 09:45:00+00'),
  ('b0000000-0000-4000-8000-000000000030', NULL, 'a0000000-0000-4000-8000-000000000004', 'BrightLabs Home Automation App UI',
   3, 3, NULL, 'Drafting', NULL, NULL, '2026-09-10', NULL,
   '["Andrea Reyes"]', '["andrea@brightlabs.io"]',
   'TM Team', 'Wireframes under review by client.', '2026-07-15 15:00:00+00')
ON CONFLICT (application_id) DO NOTHING;

-- ============================================================================
-- Section: create files module
-- ============================================================================

-- Migration: Files module — file_metadata, file_dek, file_ledger, storage bucket,
-- api views, RLS policies, atomic register RPCs, key directory, cascade archive
-- trigger, files.share permission seed.
--
-- Zero-knowledge design:
--   * Rows store ONLY ciphertext-adjacent metadata (wrapped DEKs, nonces, hashes).
--     Plaintext files and unwrapped keys never reach the server.
--   * Access is governed by envelope encryption (file_dek) + RBAC + team scoping:
--     a user sees a file's metadata when they uploaded it, administer the system,
--     belong to the parent application's team, or hold a wrapped DEK.
--   * Cross-table RLS checks go through SECURITY DEFINER boolean helpers — this
--     breaks policy recursion (file_metadata ↔ file_dek) the same way
--     has_permission() does for the RBAC graph.
--   * Storage objects live in a private bucket; every read requires a
--     policy-checked signed URL (zero unauthenticated reads).

-- ══════════════════════════════════════════════════════════════════════════════
-- TABLES
-- ══════════════════════════════════════════════════════════════════════════════

-- ─── file_metadata ────────────────────────────────────────────────────────────
-- One row per logical document; always points at the CURRENT version blob.
-- Old version blobs stay in storage at their versioned paths so the ledger
-- hash chain remains verifiable.

CREATE TABLE private.file_metadata (
  file_id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  uuid        NOT NULL REFERENCES private.ip_applications(application_id) ON DELETE RESTRICT,
  uploader_id     uuid        NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE RESTRICT,
  file_name       text        NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  mime_type       text        NOT NULL DEFAULT 'application/octet-stream',
  size            bigint      NOT NULL CHECK (size >= 0),
  storage_path    text        NOT NULL UNIQUE,
  original_hash   text        NOT NULL CHECK (original_hash ~ '^[0-9a-f]{64}$'),
  file_nonce      text        NOT NULL CHECK (file_nonce ~ '^[0-9a-f]{24}$'),
  current_version integer     NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  is_archived     boolean     NOT NULL DEFAULT false,
  archived_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.file_metadata ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_file_metadata_application ON private.file_metadata(application_id);
CREATE INDEX idx_file_metadata_uploader ON private.file_metadata(uploader_id);
CREATE INDEX idx_file_metadata_active ON private.file_metadata(is_archived) WHERE is_archived = false;

CREATE TRIGGER file_metadata_set_updated_at
  BEFORE UPDATE ON private.file_metadata
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ─── file_dek (wrapped per-user Data Encryption Keys) ─────────────────────────

CREATE TABLE private.file_dek (
  dek_id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id              uuid        NOT NULL REFERENCES private.file_metadata(file_id) ON DELETE CASCADE,
  user_id              uuid        NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE CASCADE,
  encrypted_dek        text        NOT NULL,
  dek_nonce            text        NOT NULL,
  ephemeral_public_key text        NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (file_id, user_id)
);

ALTER TABLE private.file_dek ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_file_dek_user ON private.file_dek(user_id);

-- ─── file_ledger (append-only version hash chain) ─────────────────────────────
-- hash = sha256("{uploader_id}-{timestamp_ms}-{file_hash}-{previous_block}").
-- The signature inputs (uploader_id, timestamp_ms, file_hash) are stored so the
-- chain can be fully recomputed client-side. No UPDATE/DELETE anywhere.

CREATE TABLE private.file_ledger (
  block_id       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id        uuid        NOT NULL REFERENCES private.file_metadata(file_id) ON DELETE CASCADE,
  sequence       integer     NOT NULL CHECK (sequence >= 1),
  previous_block text        NOT NULL DEFAULT '0',
  hash           text        NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  uploader_id    uuid        NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE RESTRICT,
  timestamp_ms   bigint      NOT NULL,
  file_hash      text        NOT NULL CHECK (file_hash ~ '^[0-9a-f]{64}$'),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (file_id, sequence)
);

ALTER TABLE private.file_ledger ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_file_ledger_file ON private.file_ledger(file_id);

-- ─── Grants on private tables ─────────────────────────────────────────────────
-- No DELETE for authenticated (archive-only). file_dek/file_ledger are
-- insert-once: no UPDATE grant either.

GRANT SELECT, INSERT, UPDATE ON private.file_metadata TO authenticated;
GRANT SELECT, INSERT ON private.file_dek TO authenticated;
GRANT SELECT, INSERT ON private.file_ledger TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON private.file_metadata TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.file_dek TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.file_ledger TO service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- RLS HELPER FUNCTIONS
-- SECURITY DEFINER required: policies on file_metadata and file_dek reference
-- each other's tables; evaluating them under invoker rights would recurse.
-- Boolean-return only, pinned search_path — same trust pattern as
-- private.has_permission().
-- ══════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION private.is_file_uploader(p_file_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.file_metadata fm
    WHERE fm.file_id = p_file_id
      AND fm.uploader_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION private.is_file_uploader(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_file_uploader(uuid, uuid) TO authenticated;

CREATE FUNCTION private.has_file_dek(p_file_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.file_dek d
    WHERE d.file_id = p_file_id
      AND d.user_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION private.has_file_dek(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_file_dek(uuid, uuid) TO authenticated;

-- Write-level access: uploader, System Admin, or a member of the team the
-- parent application is assigned to.
CREATE FUNCTION private.can_write_file(p_file_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.file_metadata fm
    JOIN private.ip_applications a ON a.application_id = fm.application_id
    JOIN private.user_profiles up ON up.user_id = p_user_id
    WHERE fm.file_id = p_file_id
      AND (
        fm.uploader_id = p_user_id
        OR up.role = 'System Admin'
        OR a.team_assigned = up.role
      )
  );
$$;

REVOKE ALL ON FUNCTION private.can_write_file(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_write_file(uuid, uuid) TO authenticated;

-- Read-level access: write access OR holding a wrapped DEK (envelope grant).
CREATE FUNCTION private.can_access_file(p_file_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT private.can_write_file(p_file_id, p_user_id)
      OR private.has_file_dek(p_file_id, p_user_id);
$$;

REVOKE ALL ON FUNCTION private.can_access_file(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_access_file(uuid, uuid) TO authenticated;

-- Upload-target check for a brand-new file: the parent application must be
-- manageable by the caller (System Admin or assigned team).
CREATE FUNCTION private.can_manage_application_files(p_application_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.ip_applications a
    JOIN private.user_profiles up ON up.user_id = p_user_id
    WHERE a.application_id = p_application_id
      AND (up.role = 'System Admin' OR a.team_assigned = up.role)
  );
$$;

REVOKE ALL ON FUNCTION private.can_manage_application_files(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_manage_application_files(uuid, uuid) TO authenticated;

-- Metadata-existence check that bypasses RLS (storage INSERT policy must not
-- treat an RLS-hidden row as "new file" and allow path squatting).
CREATE FUNCTION private.file_metadata_exists(p_file_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM private.file_metadata fm WHERE fm.file_id = p_file_id
  );
$$;

REVOKE ALL ON FUNCTION private.file_metadata_exists(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.file_metadata_exists(uuid) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- RLS POLICIES
-- ══════════════════════════════════════════════════════════════════════════════

-- ─── file_metadata ────────────────────────────────────────────────────────────

CREATE POLICY "file_metadata_select" ON private.file_metadata
  FOR SELECT TO authenticated
  USING (
    private.has_permission((SELECT auth.uid()), 'files.view')
    AND private.can_access_file(file_id, (SELECT auth.uid()))
  );

CREATE POLICY "file_metadata_insert" ON private.file_metadata
  FOR INSERT TO authenticated
  WITH CHECK (
    private.has_permission((SELECT auth.uid()), 'files.upload')
    AND uploader_id = (SELECT auth.uid())
    AND private.can_manage_application_files(application_id, (SELECT auth.uid()))
  );

-- One UPDATE policy covers revision pointers and archiving; the app layer
-- decides which columns it writes.
CREATE POLICY "file_metadata_update" ON private.file_metadata
  FOR UPDATE TO authenticated
  USING (
    (
      private.has_permission((SELECT auth.uid()), 'files.upload')
      OR private.has_permission((SELECT auth.uid()), 'files.revision')
      OR private.has_permission((SELECT auth.uid()), 'files.archive')
    )
    AND private.can_write_file(file_id, (SELECT auth.uid()))
  )
  WITH CHECK (
    (
      private.has_permission((SELECT auth.uid()), 'files.upload')
      OR private.has_permission((SELECT auth.uid()), 'files.revision')
      OR private.has_permission((SELECT auth.uid()), 'files.archive')
    )
    AND private.can_write_file(file_id, (SELECT auth.uid()))
  );

-- ─── file_dek ─────────────────────────────────────────────────────────────────
-- Users read their own wrapped DEKs; uploaders/admins read the access list.

CREATE POLICY "file_dek_select" ON private.file_dek
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR private.is_file_uploader(file_id, (SELECT auth.uid()))
    OR private.current_user_role() = 'System Admin'
  );

-- Uploaders seed the initial DEK set; files.share holders extend it.
CREATE POLICY "file_dek_insert" ON private.file_dek
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_file_uploader(file_id, (SELECT auth.uid()))
    OR (
      private.has_permission((SELECT auth.uid()), 'files.share')
      AND private.can_write_file(file_id, (SELECT auth.uid()))
    )
  );

-- No UPDATE/DELETE policies: access grants are append-only (revocation is a
-- future service-role concern).

-- ─── file_ledger ──────────────────────────────────────────────────────────────

CREATE POLICY "file_ledger_select" ON private.file_ledger
  FOR SELECT TO authenticated
  USING (
    private.has_permission((SELECT auth.uid()), 'files.view')
    AND private.can_access_file(file_id, (SELECT auth.uid()))
  );

CREATE POLICY "file_ledger_insert" ON private.file_ledger
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      private.has_permission((SELECT auth.uid()), 'files.upload')
      OR private.has_permission((SELECT auth.uid()), 'files.revision')
    )
    AND private.can_write_file(file_id, (SELECT auth.uid()))
    AND uploader_id = (SELECT auth.uid())
  );

-- No UPDATE/DELETE policies: the ledger is append-only by construction.

-- ══════════════════════════════════════════════════════════════════════════════
-- API VIEWS (security_invoker = on — RLS on private tables always applies)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW api.file_metadata
  WITH (security_invoker = on) AS
  SELECT file_id, application_id, uploader_id, file_name, mime_type, size,
         storage_path, original_hash, file_nonce, current_version,
         is_archived, archived_at, created_at, updated_at
  FROM private.file_metadata
  WHERE is_archived = false;

CREATE VIEW api.file_dek
  WITH (security_invoker = on) AS
  SELECT dek_id, file_id, user_id, encrypted_dek, dek_nonce,
         ephemeral_public_key, created_at
  FROM private.file_dek;

CREATE VIEW api.file_ledger
  WITH (security_invoker = on) AS
  SELECT block_id, file_id, sequence, previous_block, hash, uploader_id,
         timestamp_ms, file_hash, created_at
  FROM private.file_ledger;

GRANT SELECT ON api.file_metadata TO authenticated, service_role;
GRANT SELECT ON api.file_dek TO authenticated, service_role;
GRANT SELECT ON api.file_ledger TO authenticated, service_role;

GRANT INSERT, UPDATE ON api.file_metadata TO authenticated, service_role;
GRANT INSERT ON api.file_dek TO authenticated, service_role;
GRANT INSERT ON api.file_ledger TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- REGISTER RPCs
-- Multi-table writes wrapped in one atomic call. SECURITY INVOKER: table RLS
-- still gates every statement (upload permission, team scope, uploader match).
-- ══════════════════════════════════════════════════════════════════════════════

-- Atomic file registration: metadata row + wrapped DEK set + genesis ledger block.
-- p_dek_entries: [{"user_id","encrypted_dek","dek_nonce","ephemeral_public_key"}]
-- p_ledger:      {"hash","timestamp_ms"} (previous_block is always '0' for v1)
CREATE FUNCTION api.register_file(
  p_file_id uuid,
  p_application_id uuid,
  p_file_name text,
  p_mime_type text,
  p_size bigint,
  p_storage_path text,
  p_original_hash text,
  p_file_nonce text,
  p_dek_entries jsonb,
  p_ledger jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public
AS $$
BEGIN
  INSERT INTO private.file_metadata (
    file_id, application_id, uploader_id, file_name, mime_type, size,
    storage_path, original_hash, file_nonce, current_version
  ) VALUES (
    p_file_id, p_application_id, (SELECT auth.uid()), p_file_name, p_mime_type,
    p_size, p_storage_path, p_original_hash, p_file_nonce, 1
  );

  INSERT INTO private.file_dek (file_id, user_id, encrypted_dek, dek_nonce, ephemeral_public_key)
  SELECT p_file_id,
         (e->>'user_id')::uuid,
         e->>'encrypted_dek',
         e->>'dek_nonce',
         e->>'ephemeral_public_key'
  FROM jsonb_array_elements(p_dek_entries) AS e;

  INSERT INTO private.file_ledger (
    file_id, sequence, previous_block, hash, uploader_id, timestamp_ms, file_hash
  ) VALUES (
    p_file_id, 1, '0', p_ledger->>'hash', (SELECT auth.uid()),
    (p_ledger->>'timestamp_ms')::bigint, p_original_hash
  );
END;
$$;

REVOKE ALL ON FUNCTION api.register_file(uuid, uuid, text, text, bigint, text, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.register_file(uuid, uuid, text, text, bigint, text, text, text, jsonb, jsonb) TO authenticated;

-- Atomic revision: bump metadata pointer + append the next ledger block.
-- p_ledger: {"sequence","previous_block","hash","timestamp_ms"}
CREATE FUNCTION api.register_file_revision(
  p_file_id uuid,
  p_size bigint,
  p_storage_path text,
  p_original_hash text,
  p_file_nonce text,
  p_ledger jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public
AS $$
BEGIN
  UPDATE private.file_metadata
  SET size = p_size,
      storage_path = p_storage_path,
      original_hash = p_original_hash,
      file_nonce = p_file_nonce,
      current_version = current_version + 1
  WHERE file_id = p_file_id;

  -- RLS hid the row or it does not exist — surface as an error so the whole
  -- call rolls back instead of half-registering a revision.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'File not found or not accessible';
  END IF;

  INSERT INTO private.file_ledger (
    file_id, sequence, previous_block, hash, uploader_id, timestamp_ms, file_hash
  ) VALUES (
    p_file_id,
    (p_ledger->>'sequence')::integer,
    p_ledger->>'previous_block',
    p_ledger->>'hash',
    (SELECT auth.uid()),
    (p_ledger->>'timestamp_ms')::bigint,
    p_original_hash
  );
END;
$$;

REVOKE ALL ON FUNCTION api.register_file_revision(uuid, bigint, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.register_file_revision(uuid, bigint, text, text, text, jsonb) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- KEY DIRECTORY
-- SECURITY DEFINER required: user_secret RLS is strictly own-row, but public
-- keys are safe to publish by design (they can only encrypt, never decrypt).
-- Returns active users who HAVE an encryption keypair (the only valid share
-- targets). No secret material is exposed.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION api.list_key_directory()
RETURNS TABLE (
  user_id uuid,
  public_key text,
  first_name text,
  middle_name text,
  last_name text,
  role text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT up.user_id, us.public_key, up.first_name, up.middle_name, up.last_name, up.role
  FROM private.user_profiles up
  JOIN private.user_secret us ON us.user_id = up.user_id
  WHERE up.is_active = true
  ORDER BY up.last_name NULLS LAST, up.first_name NULLS LAST;
$$;

REVOKE ALL ON FUNCTION api.list_key_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_key_directory() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- CASCADE ARCHIVE TRIGGER
-- Archiving/restoring an application cascades to its files. SECURITY DEFINER:
-- the archiving actor may hold applications.archive without files.archive, and
-- the cascade must not silently no-op under invoker rights.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE FUNCTION private.cascade_archive_application_files()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.is_archived IS DISTINCT FROM OLD.is_archived THEN
    UPDATE private.file_metadata
    SET is_archived = NEW.is_archived,
        archived_at = CASE WHEN NEW.is_archived THEN now() ELSE NULL END
    WHERE application_id = NEW.application_id
      AND is_archived IS DISTINCT FROM NEW.is_archived;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.cascade_archive_application_files() FROM PUBLIC;

CREATE TRIGGER ip_applications_cascade_archive_files
  AFTER UPDATE OF is_archived ON private.ip_applications
  FOR EACH ROW EXECUTE FUNCTION private.cascade_archive_application_files();

-- ══════════════════════════════════════════════════════════════════════════════
-- STORAGE: private bucket + object policies (zero unauthenticated reads)
-- Object path convention: "{file_id}/{version}" (e.g. "<uuid>/1"). Blobs are
-- immutable — a revision writes a NEW path, never overwrites.
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO storage.buckets (id, name, public)
VALUES ('application-files', 'application-files', false)
ON CONFLICT (id) DO NOTHING;

-- Downloads only via signed URLs issued to users with files.download who can
-- access the parent file's metadata (envelope / team / uploader / admin).
CREATE POLICY "application_files_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'application-files'
    AND name ~ '^[0-9a-f-]{36}/[0-9]+$'
    AND private.has_permission((SELECT auth.uid()), 'files.download')
    AND private.can_access_file((string_to_array(name, '/'))[1]::uuid, (SELECT auth.uid()))
  );

-- Uploads: files.upload (new file — metadata registered after the blob lands)
-- or files.revision (existing file — must already have write access).
CREATE POLICY "application_files_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'application-files'
    AND name ~ '^[0-9a-f-]{36}/[0-9]+$'
    AND (
      private.has_permission((SELECT auth.uid()), 'files.upload')
      OR private.has_permission((SELECT auth.uid()), 'files.revision')
    )
    AND (
      NOT private.file_metadata_exists((string_to_array(name, '/'))[1]::uuid)
      OR private.can_write_file((string_to_array(name, '/'))[1]::uuid, (SELECT auth.uid()))
    )
  );

-- Deletes: only the object's owner, only so a failed registration can roll
-- back its just-uploaded blob. No UPDATE policy — blobs are immutable.
CREATE POLICY "application_files_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'application-files'
    AND owner_id = (SELECT auth.uid())::text
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- SEED: files.share permission + team grants
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO private.permissions (key, label, description, category, sort_order)
VALUES ('files.share', 'Share Files', 'Share file access with other users.', 'Files', 305)
ON CONFLICT (key) DO NOTHING;

INSERT INTO private.role_permissions (role, permission_id)
SELECT r.name, p.permission_id
FROM private.roles r, private.permissions p
WHERE p.key = 'files.share'
  AND r.name IN ('Patent Team', 'TM Team', 'Copyright Team')
ON CONFLICT DO NOTHING;

-- ============================================================================
-- Section: index file ledger uploader
-- ============================================================================

-- Migration: covering index for file_ledger.uploader_id FK (advisor lint 0001).

CREATE INDEX idx_file_ledger_uploader ON private.file_ledger(uploader_id);

-- ============================================================================
-- Section: add get team roles
-- ============================================================================

-- Migration: api.get_team_roles() — role names that are valid ip_applications
-- assignment targets for the Team Assigned dropdown on the application detail page.
--
-- A role qualifies as a "team" when it holds the applications.edit permission via
-- role_permissions (Patent Team / TM Team / Copyright Team today). New teams seeded
-- with applications.edit appear automatically — no app-code change required.
--
-- SECURITY DEFINER is required: role_permissions / permissions are RLS-gated to
-- permissions.manage, so a plain invoker could not resolve the grant graph.
-- Returns non-sensitive reference data (role names only) to any authenticated user
-- — same trust pattern as api.get_my_permissions().

CREATE FUNCTION api.get_team_roles()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT coalesce(array_agg(r.name ORDER BY r.name), '{}')
  FROM private.roles r
  WHERE EXISTS (
    SELECT 1
    FROM private.role_permissions rp
    JOIN private.permissions p ON p.permission_id = rp.permission_id
    WHERE rp.role = r.name
      AND p.key = 'applications.edit'
  );
$$;

REVOKE ALL ON FUNCTION api.get_team_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_team_roles() TO authenticated;

-- ============================================================================
-- Section: add key bootstrap completion
-- ============================================================================

-- A user_secret row is only considered usable after its recovery wrapping is
-- complete and the user has explicitly acknowledged the one-time recovery key.
ALTER TABLE private.user_secret
  ADD COLUMN recovery_confirmed_at timestamptz;

ALTER TABLE private.user_secret
  ADD CONSTRAINT user_secret_recovery_material_complete
  CHECK (
    (
      recovery_encrypted_private_key IS NULL
      AND recovery_salt IS NULL
      AND recovery_nonce IS NULL
      AND recovery_confirmed_at IS NULL
    )
    OR (recovery_encrypted_private_key IS NOT NULL AND recovery_salt IS NOT NULL AND recovery_nonce IS NOT NULL)
  );

CREATE OR REPLACE VIEW api.user_secret
  WITH (security_invoker = on) AS
  SELECT user_id, encrypted_private_key, public_key, pk_salt, pk_nonce,
         recovery_encrypted_private_key, recovery_salt, recovery_nonce,
         created_at, recovery_confirmed_at
  FROM private.user_secret;

-- ============================================================================
-- Section: add storage metrics
-- ============================================================================

-- Migration: Add api.get_storage_metrics() RPC to aggregate active file storage metrics
--
-- Calculates total size in bytes and total active file count from private.file_metadata.
-- SECURITY DEFINER with search_path pinned to private, storage, public.

CREATE OR REPLACE FUNCTION api.get_storage_metrics()
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, storage, public
AS $$
  SELECT json_build_object(
    'storage_size_bytes', COALESCE(SUM(size), 0),
    'total_files_count', COUNT(*)
  )
  FROM private.file_metadata
  WHERE is_archived = false;
$$;

REVOKE ALL ON FUNCTION api.get_storage_metrics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_storage_metrics() TO authenticated, service_role;

-- ============================================================================
-- Section: add client folder stats
-- ============================================================================

-- Migration: api.get_client_folder_stats() — Aggregates file count, application count, and storage used per client profile
--
-- Returns per-client folder statistics for all unarchived clients.
-- SECURITY DEFINER with search_path pinned to private, public.

CREATE OR REPLACE FUNCTION api.get_client_folder_stats()
RETURNS TABLE (
  client_id uuid,
  applications_count bigint,
  files_count bigint,
  storage_used_bytes bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT
    c.client_id,
    COUNT(DISTINCT a.application_id)::bigint AS applications_count,
    COUNT(f.file_id)::bigint AS files_count,
    COALESCE(SUM(f.size), 0)::bigint AS storage_used_bytes
  FROM private.client_profiles c
  LEFT JOIN private.ip_applications a ON a.client_id = c.client_id AND a.is_archived = false
  LEFT JOIN private.file_metadata f ON f.application_id = a.application_id AND f.is_archived = false
  WHERE c.is_archived = false
  GROUP BY c.client_id;
$$;

REVOKE ALL ON FUNCTION api.get_client_folder_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_client_folder_stats() TO authenticated, service_role;

-- ============================================================================
-- Section: harden stats functions
-- ============================================================================

-- Migration: Harden SECURITY DEFINER stats functions (fix advisor lint 0029)
-- Applied 2026-07-30
--
-- get_client_folder_stats() and get_storage_metrics() were SECURITY DEFINER
-- with EXECUTE granted to `authenticated` but no internal permission check,
-- meaning any signed-in user could call them regardless of role.
--
-- Fix: add a private.has_permission() guard inside each function body.
-- The EXECUTE grant and SECURITY DEFINER are intentionally kept — the
-- elevation is required to bypass RLS on private.file_metadata and
-- private.client_profiles. The guard enforces the business-level gate.
--
-- Note: the Supabase advisor lint 0029 will still fire (it checks grants,
-- not function bodies), but the real-world risk is fully mitigated.

-- ─── api.get_client_folder_stats() ──────────────────────────────────────────
-- Callers must hold clients.view, files.view, OR dashboard.view.
-- Returns an empty result set (not an error) on permission failure to avoid
-- leaking whether the table has data.

CREATE OR REPLACE FUNCTION api.get_client_folder_stats()
RETURNS TABLE (
  client_id uuid,
  applications_count bigint,
  files_count bigint,
  storage_used_bytes bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NOT (
    private.has_permission((SELECT auth.uid()), 'clients.view')
    OR private.has_permission((SELECT auth.uid()), 'files.view')
    OR private.has_permission((SELECT auth.uid()), 'dashboard.view')
  ) THEN
    RETURN; -- empty result set, no error
  END IF;

  RETURN QUERY
  SELECT
    c.client_id,
    COUNT(DISTINCT a.application_id)::bigint AS applications_count,
    COUNT(f.file_id)::bigint                 AS files_count,
    COALESCE(SUM(f.size), 0)::bigint         AS storage_used_bytes
  FROM private.client_profiles c
  LEFT JOIN private.ip_applications a
         ON a.client_id = c.client_id AND a.is_archived = false
  LEFT JOIN private.file_metadata f
         ON f.application_id = a.application_id AND f.is_archived = false
  WHERE c.is_archived = false
  GROUP BY c.client_id;
END;
$$;

-- Grants unchanged — EXECUTE is intentional (guarded internally now).
REVOKE ALL ON FUNCTION api.get_client_folder_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_client_folder_stats() TO authenticated, service_role;

-- ─── api.get_storage_metrics() ───────────────────────────────────────────────
-- Callers must hold dashboard.view OR files.view (shown on both pages).
-- Returns zeroed metrics (not an error) on permission failure.

CREATE OR REPLACE FUNCTION api.get_storage_metrics()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, storage, public
AS $$
BEGIN
  IF NOT (
    private.has_permission((SELECT auth.uid()), 'dashboard.view')
    OR private.has_permission((SELECT auth.uid()), 'files.view')
  ) THEN
    RETURN json_build_object('storage_size_bytes', 0, 'total_files_count', 0);
  END IF;

  RETURN (
    SELECT json_build_object(
      'storage_size_bytes', COALESCE(SUM(size), 0),
      'total_files_count',  COUNT(*)
    )
    FROM private.file_metadata
    WHERE is_archived = false
  );
END;
$$;

-- Grants unchanged.
REVOKE ALL ON FUNCTION api.get_storage_metrics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_storage_metrics() TO authenticated, service_role;

-- ============================================================================
-- Section: clear advisor lint 0029
-- ============================================================================

-- Migration: Clear advisor lint 0029 for all 5 remaining api.* SECURITY DEFINER functions
-- Applied 2026-07-30
--
-- Pattern: split each function into two layers.
--   private.<fn>_impl()  — SECURITY DEFINER, private schema (not REST-exposed → no lint)
--   api.<fn>()           — SECURITY INVOKER, thin REST wrapper (not DEFINER → no lint)
--
-- auth.uid() continues to resolve to the original caller inside SECURITY DEFINER
-- private functions because PostgREST sets the JWT GUC before execution, not the
-- function's security context. Permission guards and data scoping are unaffected.

-- ─── api.get_my_permissions() ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.get_my_permissions_impl()
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_role text;
  v_keys text[];
BEGIN
  SELECT role INTO v_role
  FROM private.user_profiles
  WHERE user_id = (SELECT auth.uid());

  IF v_role IS NULL THEN
    RETURN '{}';
  END IF;

  -- System Admin bypasses all checks (matches private.has_permission)
  IF v_role = 'System Admin' THEN
    SELECT coalesce(array_agg(p.key ORDER BY p.key), '{}')
    INTO v_keys
    FROM private.permissions p;
    RETURN v_keys;
  END IF;

  SELECT coalesce(array_agg(DISTINCT p.key), '{}')
  INTO v_keys
  FROM private.permissions p
  WHERE EXISTS (
      SELECT 1
      FROM private.user_permissions up
      WHERE up.permission_id = p.permission_id
        AND up.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM private.role_permissions rp
      WHERE rp.permission_id = p.permission_id
        AND rp.role = v_role
    );

  RETURN v_keys;
END;
$$;

GRANT EXECUTE ON FUNCTION private.get_my_permissions_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.get_my_permissions()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT private.get_my_permissions_impl();
$$;

REVOKE ALL ON FUNCTION api.get_my_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_my_permissions() TO authenticated;

-- ─── api.get_team_roles() ────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.get_team_roles_impl()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT coalesce(array_agg(r.name ORDER BY r.name), '{}')
  FROM private.roles r
  WHERE EXISTS (
    SELECT 1
    FROM private.role_permissions rp
    JOIN private.permissions p ON p.permission_id = rp.permission_id
    WHERE rp.role = r.name
      AND p.key = 'applications.edit'
  );
$$;

GRANT EXECUTE ON FUNCTION private.get_team_roles_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.get_team_roles()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT private.get_team_roles_impl();
$$;

REVOKE ALL ON FUNCTION api.get_team_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_team_roles() TO authenticated;

-- ─── api.list_key_directory() ────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.list_key_directory_impl()
RETURNS TABLE (
  user_id     uuid,
  public_key  text,
  first_name  text,
  middle_name text,
  last_name   text,
  role        text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT up.user_id, us.public_key, up.first_name, up.middle_name, up.last_name, up.role
  FROM private.user_profiles up
  JOIN private.user_secret us ON us.user_id = up.user_id
  WHERE up.is_active = true
  ORDER BY up.last_name NULLS LAST, up.first_name NULLS LAST;
$$;

GRANT EXECUTE ON FUNCTION private.list_key_directory_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.list_key_directory()
RETURNS TABLE (
  user_id     uuid,
  public_key  text,
  first_name  text,
  middle_name text,
  last_name   text,
  role        text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT * FROM private.list_key_directory_impl();
$$;

REVOKE ALL ON FUNCTION api.list_key_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_key_directory() TO authenticated;

-- ─── api.get_client_folder_stats() ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.get_client_folder_stats_impl()
RETURNS TABLE (
  client_id          uuid,
  applications_count bigint,
  files_count        bigint,
  storage_used_bytes bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NOT (
    private.has_permission((SELECT auth.uid()), 'clients.view')
    OR private.has_permission((SELECT auth.uid()), 'files.view')
    OR private.has_permission((SELECT auth.uid()), 'dashboard.view')
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    c.client_id,
    COUNT(DISTINCT a.application_id)::bigint AS applications_count,
    COUNT(f.file_id)::bigint                 AS files_count,
    COALESCE(SUM(f.size), 0)::bigint         AS storage_used_bytes
  FROM private.client_profiles c
  LEFT JOIN private.ip_applications a
         ON a.client_id = c.client_id AND a.is_archived = false
  LEFT JOIN private.file_metadata f
         ON f.application_id = a.application_id AND f.is_archived = false
  WHERE c.is_archived = false
  GROUP BY c.client_id;
END;
$$;

GRANT EXECUTE ON FUNCTION private.get_client_folder_stats_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.get_client_folder_stats()
RETURNS TABLE (
  client_id          uuid,
  applications_count bigint,
  files_count        bigint,
  storage_used_bytes bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT * FROM private.get_client_folder_stats_impl();
$$;

REVOKE ALL ON FUNCTION api.get_client_folder_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_client_folder_stats() TO authenticated, service_role;

-- ─── api.get_storage_metrics() ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.get_storage_metrics_impl()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, storage, public
AS $$
BEGIN
  IF NOT (
    private.has_permission((SELECT auth.uid()), 'dashboard.view')
    OR private.has_permission((SELECT auth.uid()), 'files.view')
  ) THEN
    RETURN json_build_object('storage_size_bytes', 0, 'total_files_count', 0);
  END IF;

  RETURN (
    SELECT json_build_object(
      'storage_size_bytes', COALESCE(SUM(size), 0),
      'total_files_count',  COUNT(*)
    )
    FROM private.file_metadata
    WHERE is_archived = false
  );
END;
$$;

GRANT EXECUTE ON FUNCTION private.get_storage_metrics_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.get_storage_metrics()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = private, storage, public
AS $$
  SELECT private.get_storage_metrics_impl();
$$;

REVOKE ALL ON FUNCTION api.get_storage_metrics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_storage_metrics() TO authenticated, service_role;

-- ============================================================================
-- Section: migrate remaining tables
-- ============================================================================

-- Migration: Migrate remaining tables (application_tasks, company_settings,
-- invoices, invoice_line_items, invoice_payments, notifications, backup_logs).
-- DMVault hardening:
--   * tables in `private`, security_invoker views in `api`
--   * scalar subqueries for (SELECT auth.uid()) in RLS policies
--   * zero USING(true) policies
--   * explicit foreign key constraints with ON DELETE actions

-- ══════════════════════════════════════════════════════════════════════════════
-- ENUMS & TYPES
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TYPE private.invoice_status AS ENUM (
  'Draft', 'Issued', 'Paid', 'Partially Paid', 'Overdue', 'Cancelled', 'Void'
);

-- ══════════════════════════════════════════════════════════════════════════════
-- TABLES (private schema)
-- ══════════════════════════════════════════════════════════════════════════════

-- ─── 1. application_tasks ────────────────────────────────────────────────────

CREATE TABLE private.application_tasks (
  task_id        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid        NOT NULL REFERENCES private.ip_applications(application_id) ON DELETE CASCADE,
  title          text        NOT NULL,
  description    text,
  is_completed   boolean     NOT NULL DEFAULT false,
  completed_by   uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  completed_at   timestamptz,
  created_by     uuid        NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE RESTRICT,
  created_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.application_tasks ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_application_tasks_app_id ON private.application_tasks(application_id);
CREATE INDEX idx_application_tasks_status ON private.application_tasks(application_id, is_completed);

-- ─── 2. company_settings ─────────────────────────────────────────────────────

CREATE TABLE private.company_settings (
  id                 integer     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name       text        NOT NULL,
  registered_address text        NOT NULL,
  tin                text        NOT NULL,
  vat_status         text        NOT NULL,
  contact_info       text        NOT NULL,
  printer_name       text,
  printer_tin        text,
  atp_number         text,
  atp_date_issued    date,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.company_settings ENABLE ROW LEVEL SECURITY;

-- Seed initial single row if missing
INSERT INTO private.company_settings (id, company_name, registered_address, tin, vat_status, contact_info)
VALUES (1, 'DMV IP Consultancy', 'Manila, Philippines', '000-000-000-000', 'VAT Registered', 'contact@dmvip.com')
ON CONFLICT (id) DO NOTHING;

-- ─── 3. invoices ──────────────────────────────────────────────────────────────

CREATE TABLE private.invoices (
  invoice_id       uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number   text                   UNIQUE,
  client_id        uuid                   NOT NULL REFERENCES private.client_profiles(client_id) ON DELETE RESTRICT,
  application_id   uuid                   NOT NULL REFERENCES private.ip_applications(application_id) ON DELETE RESTRICT,
  issue_date       date                   NOT NULL DEFAULT CURRENT_DATE,
  due_date         date,
  status           private.invoice_status NOT NULL DEFAULT 'Draft',
  notes            text,
  vatable_sales    numeric(12, 2)         NOT NULL DEFAULT 0.00,
  vat_amount       numeric(12, 2)         NOT NULL DEFAULT 0.00,
  vat_exempt_sales numeric(12, 2)         NOT NULL DEFAULT 0.00,
  zero_rated_sales numeric(12, 2)         NOT NULL DEFAULT 0.00,
  total_amount     numeric(12, 2)         NOT NULL DEFAULT 0.00,
  amount_paid      numeric(12, 2)         NOT NULL DEFAULT 0.00,
  ewt_amount       numeric(12, 2)         NOT NULL DEFAULT 0.00,
  created_by       uuid                   NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE RESTRICT,
  created_at       timestamptz            NOT NULL DEFAULT now(),
  updated_at       timestamptz            NOT NULL DEFAULT now()
);

ALTER TABLE private.invoices ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_invoices_client_id ON private.invoices(client_id);
CREATE INDEX idx_invoices_application_id ON private.invoices(application_id);
CREATE INDEX idx_invoices_status ON private.invoices(status);

-- ─── 4. invoice_line_items ────────────────────────────────────────────────────

CREATE TABLE private.invoice_line_items (
  line_item_id uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id   uuid           NOT NULL REFERENCES private.invoices(invoice_id) ON DELETE CASCADE,
  description  text           NOT NULL,
  quantity     integer        NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_cost    numeric(12, 2) NOT NULL DEFAULT 0.00,
  total_amount numeric(12, 2) NOT NULL DEFAULT 0.00,
  line_type    text           NOT NULL DEFAULT 'professional_fee',
  is_vatable   boolean        NOT NULL DEFAULT true,
  sort_order   integer        NOT NULL DEFAULT 0,
  created_at   timestamptz    NOT NULL DEFAULT now()
);

ALTER TABLE private.invoice_line_items ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_invoice_line_items_invoice_id ON private.invoice_line_items(invoice_id);

-- ─── 5. invoice_payments ─────────────────────────────────────────────────────

CREATE TABLE private.invoice_payments (
  payment_id       uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id       uuid           NOT NULL REFERENCES private.invoices(invoice_id) ON DELETE RESTRICT,
  receipt_number   text,
  amount           numeric(12, 2) NOT NULL CHECK (amount > 0),
  payment_date     date           NOT NULL DEFAULT CURRENT_DATE,
  payment_method   text           NOT NULL,
  ewt_amount       numeric(12, 2) NOT NULL DEFAULT 0.00,
  ewt_rate         numeric(5, 4),
  notes            text,
  proof_image_path text,
  recorded_by      uuid           NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE RESTRICT,
  created_at       timestamptz    NOT NULL DEFAULT now()
);

ALTER TABLE private.invoice_payments ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_invoice_payments_invoice_id ON private.invoice_payments(invoice_id);

-- ─── 6. notifications ─────────────────────────────────────────────────────────

CREATE TABLE private.notifications (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE CASCADE,
  actor_id   uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  title      text        NOT NULL,
  message    text        NOT NULL,
  link       text,
  is_read    boolean     NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.notifications ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_notifications_user_read ON private.notifications(user_id, is_read);
CREATE INDEX idx_notifications_user_created ON private.notifications(user_id, created_at DESC);

-- ─── 7. backup_logs ──────────────────────────────────────────────────────────

CREATE TABLE private.backup_logs (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  backup_type      text        NOT NULL,
  status           text        NOT NULL,
  db_file_name     text,
  db_file_size     bigint,
  storage_size     bigint,
  duration_seconds integer,
  error_message    text,
  triggered_by     uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  completed_at     timestamptz
);

ALTER TABLE private.backup_logs ENABLE ROW LEVEL SECURITY;

-- ══════════════════════════════════════════════════════════════════════════════
-- API VIEWS (api schema, security_invoker = on)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW api.application_tasks WITH (security_invoker = on) AS
SELECT * FROM private.application_tasks;
GRANT SELECT ON api.application_tasks TO authenticated, service_role;

CREATE VIEW api.company_settings WITH (security_invoker = on) AS
SELECT * FROM private.company_settings;
GRANT SELECT ON api.company_settings TO authenticated, service_role;

CREATE VIEW api.invoices WITH (security_invoker = on) AS
SELECT * FROM private.invoices;
GRANT SELECT ON api.invoices TO authenticated, service_role;

CREATE VIEW api.invoice_line_items WITH (security_invoker = on) AS
SELECT * FROM private.invoice_line_items;
GRANT SELECT ON api.invoice_line_items TO authenticated, service_role;

CREATE VIEW api.invoice_payments WITH (security_invoker = on) AS
SELECT * FROM private.invoice_payments;
GRANT SELECT ON api.invoice_payments TO authenticated, service_role;

CREATE VIEW api.notifications WITH (security_invoker = on) AS
SELECT * FROM private.notifications;
GRANT SELECT ON api.notifications TO authenticated, service_role;

CREATE VIEW api.backup_logs WITH (security_invoker = on) AS
SELECT * FROM private.backup_logs;
GRANT SELECT ON api.backup_logs TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- RLS POLICIES
-- ══════════════════════════════════════════════════════════════════════════════

-- ─── 1. application_tasks Policies ───────────────────────────────────────────

CREATE POLICY "application_tasks_select" ON private.application_tasks
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'applications.view'));

CREATE POLICY "application_tasks_insert" ON private.application_tasks
FOR INSERT TO authenticated
WITH CHECK (private.has_permission((SELECT auth.uid()), 'applications.edit'));

CREATE POLICY "application_tasks_update" ON private.application_tasks
FOR UPDATE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'applications.edit'))
WITH CHECK (private.has_permission((SELECT auth.uid()), 'applications.edit'));

CREATE POLICY "application_tasks_delete" ON private.application_tasks
FOR DELETE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'applications.edit'));

-- ─── 2. company_settings Policies ────────────────────────────────────────────

CREATE POLICY "company_settings_select" ON private.company_settings
FOR SELECT TO authenticated
USING (
  private.has_permission((SELECT auth.uid()), 'settings.view') OR
  private.has_permission((SELECT auth.uid()), 'invoices.view')
);

CREATE POLICY "company_settings_update" ON private.company_settings
FOR UPDATE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'settings.company'))
WITH CHECK (private.has_permission((SELECT auth.uid()), 'settings.company'));

-- ─── 3. invoices Policies ─────────────────────────────────────────────────────

CREATE POLICY "invoices_select" ON private.invoices
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'invoices.view'));

CREATE POLICY "invoices_insert" ON private.invoices
FOR INSERT TO authenticated
WITH CHECK (private.has_permission((SELECT auth.uid()), 'invoices.create'));

CREATE POLICY "invoices_update" ON private.invoices
FOR UPDATE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'invoices.edit'))
WITH CHECK (private.has_permission((SELECT auth.uid()), 'invoices.edit'));

-- ─── 4. invoice_line_items Policies ───────────────────────────────────────────

CREATE POLICY "invoice_line_items_select" ON private.invoice_line_items
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'invoices.view'));

CREATE POLICY "invoice_line_items_insert" ON private.invoice_line_items
FOR INSERT TO authenticated
WITH CHECK (
  private.has_permission((SELECT auth.uid()), 'invoices.edit') OR
  private.has_permission((SELECT auth.uid()), 'invoices.create')
);

CREATE POLICY "invoice_line_items_update" ON private.invoice_line_items
FOR UPDATE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'invoices.edit'))
WITH CHECK (private.has_permission((SELECT auth.uid()), 'invoices.edit'));

CREATE POLICY "invoice_line_items_delete" ON private.invoice_line_items
FOR DELETE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'invoices.edit'));

-- ─── 5. invoice_payments Policies ─────────────────────────────────────────────

CREATE POLICY "invoice_payments_select" ON private.invoice_payments
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'invoices.view'));

CREATE POLICY "invoice_payments_insert" ON private.invoice_payments
FOR INSERT TO authenticated
WITH CHECK (private.has_permission((SELECT auth.uid()), 'invoices.edit'));

CREATE POLICY "invoice_payments_update" ON private.invoice_payments
FOR UPDATE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'invoices.edit'))
WITH CHECK (private.has_permission((SELECT auth.uid()), 'invoices.edit'));

-- ─── 6. notifications Policies ────────────────────────────────────────────────

CREATE POLICY "notifications_select" ON private.notifications
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "notifications_update" ON private.notifications
FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "notifications_insert" ON private.notifications
FOR INSERT TO authenticated
WITH CHECK (
  actor_id = (SELECT auth.uid()) OR
  user_id = (SELECT auth.uid()) OR
  private.has_permission((SELECT auth.uid()), 'applications.edit')
);

CREATE POLICY "notifications_delete" ON private.notifications
FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

-- ─── 7. backup_logs Policies ──────────────────────────────────────────────────

CREATE POLICY "backup_logs_select" ON private.backup_logs
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'settings.view'));

CREATE POLICY "backup_logs_insert" ON private.backup_logs
FOR INSERT TO authenticated
WITH CHECK (private.has_permission((SELECT auth.uid()), 'settings.company'));

CREATE POLICY "backup_logs_update" ON private.backup_logs
FOR UPDATE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'settings.company'))
WITH CHECK (private.has_permission((SELECT auth.uid()), 'settings.company'));

-- ============================================================================
-- Section: dashboard rpc functions
-- ============================================================================

-- Migration: Dashboard statistics RPC functions
-- Provides two RPC functions for aggregated dashboard metrics:
--   1. api.get_dashboard_application_stats() -> application counts, weekly deadlines, active portfolio distribution, and non-archived case list
--   2. api.get_dashboard_revenue_stats() -> monthly revenue totals, previous month revenue totals, daily earnings trend, and peak day
-- Hardened with DMVault architecture:
--   * Functions split into private.*_impl (SECURITY DEFINER) and api.* (SECURITY INVOKER)
--   * Internal permission checks via private.has_permission(uid, 'dashboard.view')
--   * REVOKE ALL FROM PUBLIC / anon; GRANT EXECUTE to authenticated

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. APPLICATION STATS RPC
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.get_dashboard_application_stats_impl()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_caller_id uuid;
  v_today date := CURRENT_DATE;
  v_start_of_month date := date_trunc('month', v_today)::date;
  v_end_of_month date := (date_trunc('month', v_today) + interval '1 month - 1 day')::date;
  
  -- Monday of current week
  v_start_of_week date := (v_today - (extract(isodow from v_today)::integer - 1))::date;
  -- Sunday of current week
  v_end_of_week date := (v_start_of_week + 6)::date;

  v_new_this_month json;
  v_active_portfolio json;
  v_weekly_deadlines json;
  v_cases json;
BEGIN
  v_caller_id := (SELECT auth.uid());

  IF v_caller_id IS NULL OR NOT private.has_permission(v_caller_id, 'dashboard.view') THEN
    RAISE EXCEPTION 'Access denied: missing dashboard.view permission';
  END IF;

  -- 1. New Applications Filed This Month (grouped by type_of_invention)
  SELECT coalesce(
    json_agg(
      json_build_object(
        'type_name', t.name,
        'count', coalesce(c.count, 0)
      ) ORDER BY t.id
    ), '[]'::json
  ) INTO v_new_this_month
  FROM private.type_of_invention t
  LEFT JOIN (
    SELECT type_of_invention_id, count(*) AS count
    FROM private.ip_applications
    WHERE is_archived = false
      AND created_at >= v_start_of_month
      AND created_at <= (v_end_of_month + time '23:59:59')
    GROUP BY type_of_invention_id
  ) c ON t.id = c.type_of_invention_id;

  -- 2. Active Portfolio Distribution (all non-archived applications grouped by type_of_invention)
  SELECT coalesce(
    json_agg(
      json_build_object(
        'type_name', t.name,
        'count', coalesce(c.count, 0)
      ) ORDER BY t.id
    ), '[]'::json
  ) INTO v_active_portfolio
  FROM private.type_of_invention t
  LEFT JOIN (
    SELECT type_of_invention_id, count(*) AS count
    FROM private.ip_applications
    WHERE is_archived = false
    GROUP BY type_of_invention_id
  ) c ON t.id = c.type_of_invention_id;

  -- 3. Weekly Filing Deadlines (Monday through Sunday of current week)
  WITH week_days AS (
    SELECT generate_series(v_start_of_week, v_end_of_week, interval '1 day')::date AS d
  ),
  deadline_counts AS (
    SELECT 
      deadline,
      count(*) AS count
    FROM private.ip_applications
    WHERE is_archived = false
      AND deadline >= v_start_of_week
      AND deadline <= v_end_of_week
    GROUP BY deadline
  )
  SELECT coalesce(
    json_agg(
      json_build_object(
        'deadline_date', wd.d,
        'day_abbr', to_char(wd.d, 'Dy'),
        'full_day', to_char(wd.d, 'Day'),
        'count', coalesce(dc.count, 0),
        'is_today', (wd.d = v_today)
      ) ORDER BY wd.d
    ), '[]'::json
  ) INTO v_weekly_deadlines
  FROM week_days wd
  LEFT JOIN deadline_counts dc ON wd.d = dc.deadline;

  -- 4. Non-Archived Cases List (excluding Completed status)
  SELECT coalesce(
    json_agg(
      json_build_object(
        'application_id', a.application_id,
        'application_number', a.application_number,
        'title', a.title_of_invention,
        'client_id', a.client_id,
        'client_name', coalesce(c.company_name, trim(concat(c.first_name, ' ', c.last_name)), 'Unknown Client'),
        'type_name', coalesce(t.name, 'Patent'),
        'status', a.status,
        'deadline', a.deadline,
        'filing_date', coalesce(a.filling_date, a.created_at::date),
        'team_assigned', coalesce(a.team_assigned, 'Unassigned'),
        'remarks', a.remarks,
        'is_overdue', (
          a.deadline IS NOT NULL 
          AND a.deadline < v_today 
          AND a.status NOT IN ('Completed'::private.ip_application_status, 'Grant'::private.ip_application_status)
        )
      ) ORDER BY a.created_at DESC
    ), '[]'::json
  ) INTO v_cases
  FROM private.ip_applications a
  LEFT JOIN private.client_profiles c ON a.client_id = c.client_id
  LEFT JOIN private.type_of_invention t ON a.type_of_invention_id = t.id
  WHERE a.is_archived = false
    AND a.status != 'Completed'::private.ip_application_status;

  RETURN json_build_object(
    'new_this_month', v_new_this_month,
    'active_portfolio', v_active_portfolio,
    'weekly_deadlines', v_weekly_deadlines,
    'cases', v_cases
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_dashboard_application_stats_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_dashboard_application_stats_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.get_dashboard_application_stats()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT private.get_dashboard_application_stats_impl();
$$;

REVOKE ALL ON FUNCTION api.get_dashboard_application_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_dashboard_application_stats() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. REVENUE STATS RPC
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.get_dashboard_revenue_stats_impl()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_caller_id uuid;
  v_today date := CURRENT_DATE;
  v_start_of_month date := date_trunc('month', v_today)::date;
  v_end_of_month date := (date_trunc('month', v_today) + interval '1 month - 1 day')::date;
  v_start_of_prev_month date := date_trunc('month', v_today - interval '1 month')::date;
  v_end_of_prev_month date := (v_start_of_month - interval '1 day')::date;

  v_monthly_total numeric(12,2);
  v_prev_month_total numeric(12,2);
  v_daily_earnings json;
  v_peak_day json;
BEGIN
  v_caller_id := (SELECT auth.uid());

  IF v_caller_id IS NULL OR NOT private.has_permission(v_caller_id, 'dashboard.view') THEN
    RAISE EXCEPTION 'Access denied: missing dashboard.view permission';
  END IF;

  -- 1. Monthly Total Payments
  SELECT coalesce(SUM(amount), 0.00)
  INTO v_monthly_total
  FROM private.invoice_payments
  WHERE payment_date >= v_start_of_month AND payment_date <= v_end_of_month;

  -- 2. Previous Month Total Payments
  SELECT coalesce(SUM(amount), 0.00)
  INTO v_prev_month_total
  FROM private.invoice_payments
  WHERE payment_date >= v_start_of_prev_month AND payment_date <= v_end_of_prev_month;

  -- 3. Daily Earnings Breakdown (Full Month Timeline)
  WITH month_days AS (
    SELECT generate_series(v_start_of_month, v_end_of_month, interval '1 day')::date AS d
  ),
  daily_sums AS (
    SELECT 
      payment_date,
      SUM(amount) AS day_total
    FROM private.invoice_payments
    WHERE payment_date >= v_start_of_month AND payment_date <= v_end_of_month
    GROUP BY payment_date
  )
  SELECT coalesce(
    json_agg(
      json_build_object(
        'date', md.d,
        'total', coalesce(ds.day_total, 0.00)
      ) ORDER BY md.d
    ), '[]'::json
  ) INTO v_daily_earnings
  FROM month_days md
  LEFT JOIN daily_sums ds ON md.d = ds.payment_date;

  -- 4. Peak Single Day in Current Month
  SELECT json_build_object(
    'date', payment_date,
    'total', SUM(amount)
  ) INTO v_peak_day
  FROM private.invoice_payments
  WHERE payment_date >= v_start_of_month AND payment_date <= v_end_of_month
  GROUP BY payment_date
  ORDER BY SUM(amount) DESC
  LIMIT 1;

  IF v_peak_day IS NULL THEN
    v_peak_day := json_build_object('date', NULL, 'total', 0.00);
  END IF;

  RETURN json_build_object(
    'monthly_total', v_monthly_total,
    'prev_month_total', v_prev_month_total,
    'daily_earnings', v_daily_earnings,
    'peak_day', v_peak_day
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_dashboard_revenue_stats_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_dashboard_revenue_stats_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.get_dashboard_revenue_stats()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT private.get_dashboard_revenue_stats_impl();
$$;

REVOKE ALL ON FUNCTION api.get_dashboard_revenue_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_dashboard_revenue_stats() TO authenticated;

-- ============================================================================
-- Section: add file category
-- ============================================================================

-- Migration: Per-file document category for the files module.
-- Restores the FILE_CATEGORIES classification as a proper enum on
-- private.file_metadata, exposes it through api.file_metadata, and threads it
-- through api.register_file (defaults to 'Other' so existing callers — the
-- application-detail AddFileDialog flow — keep working unchanged).

-- ══════════════════════════════════════════════════════════════════════════════
-- ENUM + COLUMN
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TYPE private.file_category AS ENUM (
  'Specification',
  'Claims',
  'Abstract',
  'Drawings',
  'Declaration',
  'Assignment',
  'Power of Attorney',
  'Priority Document',
  'Other'
);

ALTER TABLE private.file_metadata
  ADD COLUMN category private.file_category NOT NULL DEFAULT 'Other';

-- ══════════════════════════════════════════════════════════════════════════════
-- API VIEW
-- The view lists columns explicitly, so it must be regenerated to surface the
-- new column (CREATE OR REPLACE cannot change a view's column set — drop and
-- recreate with the same security_invoker posture and grants).
-- ══════════════════════════════════════════════════════════════════════════════

DROP VIEW api.file_metadata;

CREATE VIEW api.file_metadata
  WITH (security_invoker = on) AS
  SELECT file_id, application_id, uploader_id, file_name, mime_type, size,
         storage_path, original_hash, file_nonce, current_version, category,
         is_archived, archived_at, created_at, updated_at
  FROM private.file_metadata
  WHERE is_archived = false;

GRANT SELECT ON api.file_metadata TO authenticated, service_role;
GRANT INSERT, UPDATE ON api.file_metadata TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- REGISTER RPC
-- New optional p_category parameter. The old 10-argument function is dropped
-- first: keeping it alongside an 11-argument overload with a defaulted tail
-- parameter would make 10-argument calls ambiguous for PostgREST.
-- ══════════════════════════════════════════════════════════════════════════════

DROP FUNCTION api.register_file(uuid, uuid, text, text, bigint, text, text, text, jsonb, jsonb);

CREATE FUNCTION api.register_file(
  p_file_id uuid,
  p_application_id uuid,
  p_file_name text,
  p_mime_type text,
  p_size bigint,
  p_storage_path text,
  p_original_hash text,
  p_file_nonce text,
  p_dek_entries jsonb,
  p_ledger jsonb,
  p_category private.file_category DEFAULT 'Other'
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public
AS $$
BEGIN
  INSERT INTO private.file_metadata (
    file_id, application_id, uploader_id, file_name, mime_type, size,
    storage_path, original_hash, file_nonce, current_version, category
  ) VALUES (
    p_file_id, p_application_id, (SELECT auth.uid()), p_file_name, p_mime_type,
    p_size, p_storage_path, p_original_hash, p_file_nonce, 1, p_category
  );

  INSERT INTO private.file_dek (file_id, user_id, encrypted_dek, dek_nonce, ephemeral_public_key)
  SELECT p_file_id,
         (e->>'user_id')::uuid,
         e->>'encrypted_dek',
         e->>'dek_nonce',
         e->>'ephemeral_public_key'
  FROM jsonb_array_elements(p_dek_entries) AS e;

  INSERT INTO private.file_ledger (
    file_id, sequence, previous_block, hash, uploader_id, timestamp_ms, file_hash
  ) VALUES (
    p_file_id, 1, '0', p_ledger->>'hash', (SELECT auth.uid()),
    (p_ledger->>'timestamp_ms')::bigint, p_original_hash
  );
END;
$$;

REVOKE ALL ON FUNCTION api.register_file(uuid, uuid, text, text, bigint, text, text, text, jsonb, jsonb, private.file_category) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.register_file(uuid, uuid, text, text, bigint, text, text, text, jsonb, jsonb, private.file_category) TO authenticated;

-- ============================================================================
-- Section: add invention type meta
-- ============================================================================

-- Migration: add display metadata (description + tag) to the type_of_invention
-- lookup so the intake form can render rich selectable cards driven by the DB
-- instead of hard-coded frontend copy.

-- ─── Columns ────────────────────────────────────────────────────────────────

ALTER TABLE private.type_of_invention
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tag         text NOT NULL DEFAULT '';

-- ─── Seed metadata for the existing lookup rows ─────────────────────────────

UPDATE private.type_of_invention SET
  description = 'Exclusive 20-year monopoly right for a new process, machine, or chemical composition.',
  tag         = 'Novel Technical Process / Apparatus'
WHERE name = 'Patent';

UPDATE private.type_of_invention SET
  description = 'Shorter 7-10 year protection for technical improvements with lower inventive step.',
  tag         = 'Incremental Innovation / Petty Patent'
WHERE name = 'Utility Model';

UPDATE private.type_of_invention SET
  description = 'Visual design and external configuration of an industrial or handicraft object.',
  tag         = 'Aesthetic Shape, Texture & Ornament'
WHERE name = 'Industrial Design';

UPDATE private.type_of_invention SET
  description = 'Distinctive sign or symbol identifying commercial origin of goods or services.',
  tag         = 'Logo, Brand Name, Slogan'
WHERE name = 'Trademark';

UPDATE private.type_of_invention SET
  description = 'Protection for original literary works, algorithmic firmware, and software source code.',
  tag         = 'Literary, Software, Source Code'
WHERE name = 'Copyright';

-- ─── Recreate the api view to expose the new columns ───────────────────────
-- The view is security_invoker; RLS on the base table already gates SELECT.

DROP VIEW IF EXISTS api.type_of_invention;

CREATE VIEW api.type_of_invention
  WITH (security_invoker = on) AS
  SELECT id, name, description, tag, created_at FROM private.type_of_invention;

GRANT SELECT ON api.type_of_invention TO authenticated, service_role;

-- ============================================================================
-- Section: notifications realtime
-- ============================================================================

-- Migration: Real-time notification delivery.
--
-- Architecture: AFTER INSERT trigger on private.notifications → realtime.send()
-- on a PRIVATE per-user channel (user:<id>:notifications). Clients subscribe
-- with { private: true }; Realtime Authorization (RLS on realtime.messages)
-- ensures a user can only ever join their own topic. Clients receive NO publish
-- permission — only the SECURITY DEFINER trigger function can broadcast, so
-- forged cross-user notifications are impossible.
--
-- Also fixes a silent gap: api.notifications granted SELECT only, so the
-- best-effort fan-out in /new-filing (and any future caller) could not insert
-- through the view.

-- ─── 1. View grants (DML through the security_invoker view) ─────────────────
-- RLS on private.notifications remains the enforcement layer:
--   insert → actor/self/applications.edit, update/delete → own rows only.

GRANT INSERT, UPDATE, DELETE ON api.notifications TO authenticated;
GRANT INSERT, UPDATE, DELETE ON api.notifications TO service_role;

-- ─── 2. Broadcast trigger ────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.broadcast_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(
    jsonb_build_object(
      'id',         NEW.id,
      'user_id',    NEW.user_id,
      'actor_id',   NEW.actor_id,
      'title',      NEW.title,
      'message',    NEW.message,
      'link',       NEW.link,
      'is_read',    NEW.is_read,
      'created_at', NEW.created_at
    ),
    'new_notification',                              -- event
    'user:' || NEW.user_id::text || ':notifications', -- topic (per-user)
    true                                             -- private channel
  );
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.broadcast_notification() FROM PUBLIC;

CREATE TRIGGER notifications_broadcast
  AFTER INSERT ON private.notifications
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_notification();

-- ─── 3. Realtime Authorization (RLS on realtime.messages) ───────────────────
-- Join = a SELECT probe against realtime.messages for the requested topic.
-- Users may only join their own notification topic. No INSERT policy is
-- created: clients can never publish, only the trigger (table owner) sends.

CREATE POLICY "notifications_receive_own" ON realtime.messages
FOR SELECT TO authenticated
USING (
  realtime.messages.extension = 'broadcast'
  AND (SELECT realtime.topic()) = 'user:' || (SELECT auth.uid())::text || ':notifications'
);

-- ============================================================================
-- Section: users module
-- ============================================================================

-- Migration: Users module — list users (with email + onboarding status) and
-- roles-with-permissions for the invite form's role picker.
--
-- Why SECURITY DEFINER impls are unavoidable here:
--   * list_users must read auth.users for the Email column — DMVault never
--     exposes auth.users through views, so a guarded DEFINER function in the
--     private schema is the only sanctioned path.
--   * list_roles_with_permissions reads private.roles / role_permissions /
--     permissions whose RLS requires `permissions.manage`; inviting a user
--     only requires `users.create`, so the guard is relaxed deliberately.
-- Pattern: private.<fn>_impl() SECURITY DEFINER (internal has_permission
-- guard, pinned search_path) + api.<fn>() SECURITY INVOKER wrapper — keeps
-- Supabase Security Advisor lint 0029 at zero.

-- ─── api.list_users() ────────────────────────────────────────────────────────
-- Full staff directory for the user management table, including archived
-- accounts (the api.user_profiles view filters is_active = true, so the
-- archive badge would otherwise be impossible) and each user's email.
-- has_secret mirrors DMVault onboarding truth: the key bootstrap is complete
-- (recovery_confirmed_at set).

CREATE FUNCTION private.list_users_impl()
RETURNS TABLE (
  user_id        uuid,
  role           text,
  first_name     text,
  middle_name    text,
  last_name      text,
  is_active      boolean,
  contact_number text,
  address        text,
  created_at     timestamptz,
  email          text,
  has_secret     boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'users.view') THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    up.user_id,
    up.role,
    up.first_name,
    up.middle_name,
    up.last_name,
    up.is_active,
    up.contact_number,
    up.address,
    up.created_at,
    au.email::text,
    (us.recovery_confirmed_at IS NOT NULL) AS has_secret
  FROM private.user_profiles up
  JOIN auth.users au ON au.id = up.user_id
  LEFT JOIN private.user_secret us ON us.user_id = up.user_id
  ORDER BY up.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION private.list_users_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_users_impl() TO authenticated;

CREATE FUNCTION api.list_users()
RETURNS TABLE (
  user_id        uuid,
  role           text,
  first_name     text,
  middle_name    text,
  last_name      text,
  is_active      boolean,
  contact_number text,
  address        text,
  created_at     timestamptz,
  email          text,
  has_secret     boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM private.list_users_impl();
$$;

REVOKE ALL ON FUNCTION api.list_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_users() TO authenticated, service_role;

-- ─── api.list_roles_with_permissions() ───────────────────────────────────────
-- Every role with its preset permissions (key/label/category, ordered by
-- sort_order). Drives the invite form's role cards: description + explicit
-- permission badges so admins see what each role can access before granting.

CREATE FUNCTION private.list_roles_with_permissions_impl()
RETURNS TABLE (
  name        text,
  description text,
  is_system   boolean,
  permissions jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'users.create') THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    r.name,
    r.description,
    r.is_system,
    COALESCE(
      (
        SELECT jsonb_agg(
                 jsonb_build_object(
                   'key',      p.key,
                   'label',    p.label,
                   'category', p.category
                 )
                 ORDER BY p.sort_order
               )
        FROM private.role_permissions rp
        JOIN private.permissions p ON p.permission_id = rp.permission_id
        WHERE rp.role = r.name
      ),
      '[]'::jsonb
    ) AS permissions
  FROM private.roles r
  ORDER BY r.name;
END;
$$;

REVOKE ALL ON FUNCTION private.list_roles_with_permissions_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_roles_with_permissions_impl() TO authenticated;

CREATE FUNCTION api.list_roles_with_permissions()
RETURNS TABLE (
  name        text,
  description text,
  is_system   boolean,
  permissions jsonb
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM private.list_roles_with_permissions_impl();
$$;

REVOKE ALL ON FUNCTION api.list_roles_with_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_roles_with_permissions() TO authenticated, service_role;

-- ============================================================================
-- Section: notification recipient rpc
-- ============================================================================

-- Migration: RLS-safe recipient resolution for notification fan-out.
--
-- Bug: assignment notifications silently never reached anyone. The fan-out in
-- /new-filing (and now application team reassignment) resolves recipients via
-- `fetchUserIdsByRoles()`, which selects from the api.user_profiles view with
-- the CALLER'S session. The user_profiles_select RLS policy only allows
-- seeing your own row unless you hold users.view — and the roles that submit
-- filings (Application Officer) or edit applications (Patent/TM/Copyright
-- Team) do not hold it. The recipient list therefore collapsed to zero rows
-- and insertNotificationBatch() early-returned: no rows, no broadcasts.
--
-- Fix: resolve recipients inside a SECURITY DEFINER function instead. It
-- bypasses the row-level gate but returns ONLY bare user_ids (no names,
-- emails, or other PII), and is itself permission-gated to callers who can
-- legitimately trigger a fan-out (forms.submit / applications.edit — System
-- Admin passes via the has_permission short-circuit).
--
-- Follows the established two-layer pattern (advisor lint 0029):
--   private.<fn>_impl() — SECURITY DEFINER, not REST-exposed
--   api.<fn>()          — SECURITY INVOKER thin wrapper, granted to authenticated

CREATE OR REPLACE FUNCTION private.get_user_ids_by_roles_impl(
  p_roles text[],
  p_exclude uuid DEFAULT NULL
)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  -- Only actors who can trigger a notification fan-out may resolve recipients.
  IF NOT (
    private.has_permission((SELECT auth.uid()), 'forms.submit')
    OR private.has_permission((SELECT auth.uid()), 'applications.edit')
  ) THEN
    RETURN '{}';
  END IF;

  IF p_roles IS NULL OR cardinality(p_roles) = 0 THEN
    RETURN '{}';
  END IF;

  RETURN (
    SELECT coalesce(array_agg(up.user_id ORDER BY up.user_id), '{}')
    FROM private.user_profiles up
    WHERE up.role = ANY (p_roles)
      AND up.is_active = true
      AND up.user_id IS DISTINCT FROM p_exclude
  );
END;
$$;

GRANT EXECUTE ON FUNCTION private.get_user_ids_by_roles_impl(text[], uuid) TO authenticated;

CREATE OR REPLACE FUNCTION api.get_user_ids_by_roles(
  p_roles text[],
  p_exclude uuid DEFAULT NULL
)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT private.get_user_ids_by_roles_impl(p_roles, p_exclude);
$$;

REVOKE ALL ON FUNCTION api.get_user_ids_by_roles(text[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_user_ids_by_roles(text[], uuid) TO authenticated;

-- ============================================================================
-- Section: notifications base table grants
-- ============================================================================

-- Migration: Base-table grants completing the notification fan-out grant chain.
--
-- Bug: inserting through api.notifications failed with
--   42501 'permission denied for table notifications'
-- even after the view-level INSERT grant (20260802000002). The
-- api.notifications view is security_invoker=on, so PostgreSQL also checks
-- privileges on the BASE TABLE as the invoking role — and
-- private.notifications never had any grants to begin with. Every other
-- private table behind an api view carries explicit base-table grants;
-- notifications was simply missing them.
--
-- RLS on private.notifications remains the enforcement layer: select → own
-- rows, insert → actor/self/applications.edit, update/delete → own rows.
-- These grants only allow the operation to reach the policy check.

GRANT SELECT, INSERT, UPDATE, DELETE ON private.notifications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.notifications TO service_role;

-- ============================================================================
-- Section: invoice base grants and numbering
-- ============================================================================

-- Migration: Fix missing base-table grants for the 20260801000001 tables and
-- port the invoice/receipt numbering + payment-sync triggers.
--
-- Root cause of the /invoices 42501 errors: security_invoker views check the
-- INVOKER's privileges on the underlying base tables, but 20260801000001 only
-- granted SELECT on the api.* views — never on the private.* tables (same bug
-- class as the notifications fix in 20260803000003). This grants the base
-- tables for all six tables from that migration (invoices, invoice_line_items,
-- invoice_payments, application_tasks, company_settings, backup_logs) plus the
-- matching DML grants on their api views.
--
-- the invoice_number / receipt_number
-- sequence generators and the update_invoice_on_payment bookkeeping trigger.
-- Functions live in `private` (not REST-exposed) with pinned search_path = ''.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. BASE TABLE GRANTS (authenticated — RLS still gates every row)
-- ══════════════════════════════════════════════════════════════════════════════

GRANT SELECT, INSERT, UPDATE ON private.invoices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.invoice_line_items TO authenticated;
GRANT SELECT, INSERT, UPDATE ON private.invoice_payments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.application_tasks TO authenticated;
GRANT SELECT, UPDATE ON private.company_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE ON private.backup_logs TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON private.invoices TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.invoice_line_items TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.invoice_payments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.application_tasks TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.company_settings TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.backup_logs TO service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. API VIEW DML GRANTS (auto-updatable security_invoker views)
-- ══════════════════════════════════════════════════════════════════════════════

GRANT SELECT, INSERT, UPDATE ON api.invoices TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON api.invoice_line_items TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON api.invoice_payments TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON api.application_tasks TO authenticated, service_role;
GRANT SELECT, UPDATE ON api.company_settings TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON api.backup_logs TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. NUMBERING SEQUENCES (INV-YYYY-000001 / RCT-YYYY-000001)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE SEQUENCE IF NOT EXISTS private.invoice_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS private.receipt_number_seq START 1;

GRANT USAGE ON private.invoice_number_seq TO authenticated, service_role;
GRANT USAGE ON private.receipt_number_seq TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. TRIGGER FUNCTIONS + TRIGGERS
-- ══════════════════════════════════════════════════════════════════════════════

-- Assigns the human-readable invoice number on insert (BIR receipt series).
CREATE OR REPLACE FUNCTION private.generate_invoice_number()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.invoice_number := 'INV-' || EXTRACT(YEAR FROM NEW.issue_date)::text
    || '-' || LPAD(nextval('private.invoice_number_seq')::text, 6, '0');
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_generate_invoice_number
BEFORE INSERT ON private.invoices
FOR EACH ROW EXECUTE FUNCTION private.generate_invoice_number();

-- Assigns the official receipt number when a payment is recorded.
CREATE OR REPLACE FUNCTION private.generate_receipt_number()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.receipt_number := 'RCT-' || EXTRACT(YEAR FROM NEW.payment_date)::text
    || '-' || LPAD(nextval('private.receipt_number_seq')::text, 6, '0');
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_generate_receipt_number
BEFORE INSERT ON private.invoice_payments
FOR EACH ROW EXECUTE FUNCTION private.generate_receipt_number();

-- Keeps invoices.amount_paid / ewt_amount / status in sync after a payment.
-- SECURITY DEFINER so the aggregate + status write are not silently filtered
-- by the caller's RLS visibility (a role could hold invoices.edit without
-- invoices.view); the function only performs system bookkeeping, and the
-- pinned search_path keeps it advisor-clean.
CREATE OR REPLACE FUNCTION private.update_invoice_on_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total_paid numeric;
  v_total_ewt numeric;
  v_invoice_total numeric;
  v_new_status private.invoice_status;
  v_current_status private.invoice_status;
BEGIN
  SELECT COALESCE(SUM(amount), 0), COALESCE(SUM(ewt_amount), 0)
    INTO v_total_paid, v_total_ewt
    FROM private.invoice_payments
    WHERE invoice_id = NEW.invoice_id;

  SELECT total_amount, status
    INTO v_invoice_total, v_current_status
    FROM private.invoices
    WHERE invoice_id = NEW.invoice_id;

  IF (v_total_paid + v_total_ewt) >= v_invoice_total THEN
    v_new_status := 'Paid';
  ELSIF v_total_paid > 0 THEN
    v_new_status := 'Partially Paid';
  ELSE
    v_new_status := v_current_status;
  END IF;

  UPDATE private.invoices
    SET amount_paid = v_total_paid,
        ewt_amount = v_total_ewt,
        status = v_new_status,
        updated_at = now()
    WHERE invoice_id = NEW.invoice_id;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_update_invoice_on_payment
AFTER INSERT ON private.invoice_payments
FOR EACH ROW EXECUTE FUNCTION private.update_invoice_on_payment();

-- ============================================================================
-- Section: user access module
-- ============================================================================

-- Migration: User access module — per-user permission overrides page backend.
--
-- 1. api.get_user_access(p_user_id) — two-tier lint-0029 RPC for the Edit
--    Access page: target profile + auth email + onboarding flag + the target's
--    direct user_permissions overrides, in one guarded call.
--    Why SECURITY DEFINER impl is unavoidable: the email column requires
--    reading auth.users, which DMVault never exposes through views.
--    Guard: permissions.manage (same gate as the page and every RBAC table's
--    RLS policies — a caller without it receives an empty result).
--
-- 2. roles_delete RLS policy + api.roles DELETE grant — enables deleting
--    CUSTOM roles from the Edit Access page. The system-role guard lives IN
--    the policy (is_system = false) so even direct Data API abuse cannot
--    delete system roles. FK ON DELETE RESTRICT on user_profiles.role remains
--    the backstop for in-use roles; role_permissions cascades.

-- ─── api.get_user_access(p_user_id) ──────────────────────────────────────────
-- Single-row jsonb payload:
--   { user_id, role, first_name, middle_name, last_name, is_active,
--     created_at, email, has_secret, override_ids: uuid[] }
-- Returns no rows when the caller lacks permissions.manage OR the target does
-- not exist (caller can't distinguish — no existence leak).

CREATE FUNCTION private.get_user_access_impl(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'permissions.manage') THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
           'user_id',      up.user_id,
           'role',         up.role,
           'first_name',   up.first_name,
           'middle_name',  up.middle_name,
           'last_name',    up.last_name,
           'is_active',    up.is_active,
           'created_at',   up.created_at,
           'email',        au.email,
           'has_secret',   (us.recovery_confirmed_at IS NOT NULL),
           'override_ids', COALESCE(
                             (SELECT jsonb_agg(uperm.permission_id)
                              FROM private.user_permissions uperm
                              WHERE uperm.user_id = up.user_id),
                             '[]'::jsonb
                           )
         )
    INTO v_result
  FROM private.user_profiles up
  JOIN auth.users au ON au.id = up.user_id
  LEFT JOIN private.user_secret us ON us.user_id = up.user_id
  WHERE up.user_id = p_user_id;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION private.get_user_access_impl(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_user_access_impl(uuid) TO authenticated;

CREATE FUNCTION api.get_user_access(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_user_access_impl(p_user_id);
$$;

REVOKE ALL ON FUNCTION api.get_user_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_user_access(uuid) TO authenticated, service_role;

-- ─── roles DELETE (custom roles only) ────────────────────────────────────────

CREATE POLICY "roles_delete" ON private.roles
  FOR DELETE TO authenticated
  USING (
    is_system = false
    AND private.has_permission((SELECT auth.uid()), 'permissions.manage')
  );

GRANT DELETE ON api.roles TO authenticated, service_role;

-- ============================================================================
-- Section: user profile detail
-- ============================================================================

-- Migration: User profile detail page (/users/[id]) — single-round-trip RPC
-- returning the target's full profile (with auth email + onboarding flag) and
-- their EFFECTIVE permission set with per-grant provenance.
--
-- Why a new RPC instead of reusing api.get_user_access:
--   * get_user_access is gated by permissions.manage (correct for the Edit
--     Access matrix) and lacks contact_number/address. The profile page is a
--     users.view surface — the same gate as the /users directory and the
--     details sheet — so it needs its own guarded function.
--   * The permission catalog views (roles / permissions / role_permissions)
--     are all RLS-gated by permissions.manage, so a users.view caller cannot
--     assemble the effective set client-side. Computing it here via
--     private.has_permission keeps the catalog locked down while giving the
--     UI truthful capability data.
--
-- Effective-permission semantics (mirrors private.has_permission exactly):
--   source 'system'   — System Admin: every catalog permission is granted.
--   source 'role'     — granted via the user's role preset (role_permissions).
--   source 'override' — granted via a direct user_permissions row. Overrides
--                       are additive-only, so a grant that is BOTH inherited
--                       and explicit is reported as 'role' (the preset alone
--                       would keep it if the override were removed).
--
-- Pattern: private.<fn>_impl() SECURITY DEFINER (internal has_permission
-- guard, pinned search_path) + api.<fn>() SECURITY INVOKER wrapper — keeps
-- Supabase Security Advisor lint 0029 at zero. Returns NULL both when the
-- target does not exist and when the caller lacks users.view (no existence
-- leak).

CREATE FUNCTION private.get_user_profile_detail_impl(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile  private.user_profiles%ROWTYPE;
  v_email    text;
  v_has_secret boolean;
  v_is_system_admin boolean;
  v_permissions jsonb;
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'users.view') THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_profile
  FROM private.user_profiles
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT au.email::text INTO v_email
  FROM auth.users au
  WHERE au.id = p_user_id;

  SELECT (us.recovery_confirmed_at IS NOT NULL) INTO v_has_secret
  FROM private.user_secret us
  WHERE us.user_id = p_user_id;

  v_is_system_admin := v_profile.role = 'System Admin';
  v_has_secret := COALESCE(v_has_secret, false);

  WITH effective AS (
    SELECT
      p.key,
      p.label,
      p.category,
      p.sort_order,
      CASE
        WHEN v_is_system_admin THEN 'system'
        WHEN EXISTS (
          SELECT 1 FROM private.role_permissions rp
          WHERE rp.role = v_profile.role AND rp.permission_id = p.permission_id
        ) THEN 'role'
        ELSE 'override'
      END AS source
    FROM private.permissions p
    WHERE v_is_system_admin
       OR private.has_permission(p_user_id, p.key)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'key', key,
        'label', label,
        'category', category,
        'source', source
      )
      ORDER BY sort_order
    ),
    '[]'::jsonb
  ) INTO v_permissions
  FROM effective;

  RETURN jsonb_build_object(
    'user_id',               v_profile.user_id,
    'role',                  v_profile.role,
    'first_name',            v_profile.first_name,
    'middle_name',           v_profile.middle_name,
    'last_name',             v_profile.last_name,
    'is_active',             v_profile.is_active,
    'contact_number',        v_profile.contact_number,
    'address',               v_profile.address,
    'created_at',            v_profile.created_at,
    'email',                 v_email,
    'has_secret',            v_has_secret,
    'effective_permissions', v_permissions
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_user_profile_detail_impl(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_user_profile_detail_impl(uuid) TO authenticated;

CREATE FUNCTION api.get_user_profile_detail(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_user_profile_detail_impl(p_user_id);
$$;

REVOKE ALL ON FUNCTION api.get_user_profile_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_user_profile_detail(uuid) TO authenticated, service_role;

-- ============================================================================
-- Section: payment proofs bucket
-- ============================================================================

-- Migration: Private storage bucket for invoice payment proof images.
--
-- Parity with the legacy system's receipts storage, hardened to DMVault
-- standards: a dedicated PRIVATE bucket (signed-URL-only reads, zero public
-- access) with storage RLS policies gated by the invoices permission keys.
-- Proofs are NOT zero-knowledge encrypted (user decision 2026-08-03): they are
-- operational receipts that any authorized finance staff must be able to view
-- and download instantly without a vault unlock or per-user DEK shares.
--
-- Object path convention: "{invoice_id}/{file_uuid}.{ext}" — the invoice
-- segment lets staff (and future cleanup jobs) locate all proofs for one
-- invoice. Blobs are immutable: no UPDATE/DELETE policy — a corrected payment
-- uploads a NEW proof image, preserving the audit trail.

-- ══════════════════════════════════════════════════════════════════════════════
-- BUCKET
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO storage.buckets (id, name, public)
VALUES ('payment-proofs', 'payment-proofs', false)
ON CONFLICT (id) DO NOTHING;

-- ══════════════════════════════════════════════════════════════════════════════
-- OBJECT POLICIES
-- ══════════════════════════════════════════════════════════════════════════════

-- Reads (signed-URL creation + download): anyone who can view invoices.
CREATE POLICY "payment_proofs_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.[A-Za-z0-9]+$'
    AND private.has_permission((SELECT auth.uid()), 'invoices.view')
  );

-- Uploads: only users who can record payments (invoices.edit).
CREATE POLICY "payment_proofs_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.[A-Za-z0-9]+$'
    AND private.has_permission((SELECT auth.uid()), 'invoices.edit')
  );

-- No UPDATE or DELETE policy: proofs are immutable once uploaded.

-- ============================================================================
-- Section: company settings history
-- ============================================================================

-- Migration: Company settings change history (powers the "Audit & Change
-- History" tab on /settings). Append-only snapshot table fed by an AFTER
-- UPDATE trigger on private.company_settings — every TIN/ATP revision is
-- preserved with its effective date range (valid_from → valid_to) and the
-- staff member responsible, supporting BIR/tax regulatory compliance.
--
-- DMVault hardening:
--   * table in `private`, security_invoker view in `api`
--   * append-only: authenticated callers get SELECT only — the SECURITY
--     DEFINER trigger is the sole writer (same pattern as file_ledger)
--   * pinned search_path on the trigger function

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. TABLE
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE private.company_settings_history (
  history_id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  settings_id        integer     NOT NULL REFERENCES private.company_settings(id) ON DELETE CASCADE,
  company_name       text        NOT NULL,
  registered_address text        NOT NULL,
  tin                text        NOT NULL,
  vat_status         text        NOT NULL,
  contact_info       text        NOT NULL,
  printer_name       text,
  printer_tin        text,
  atp_number         text,
  atp_date_issued    date,
  -- Who performed the update (NULL if the staff account is later removed).
  changed_by         uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  -- Effective window of THIS snapshot: it became current at valid_from
  -- (the row's previous updated_at) and was superseded at valid_to.
  valid_from         timestamptz NOT NULL,
  valid_to           timestamptz NOT NULL,
  changed_at         timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.company_settings_history ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_company_settings_history_changed_at
  ON private.company_settings_history(changed_at DESC);

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. TRIGGER — snapshot the OLD row on every update
-- ══════════════════════════════════════════════════════════════════════════════

-- SECURITY DEFINER is required: authenticated callers hold no INSERT grant on
-- the history table, so the trigger is the only writer (append-only).
CREATE FUNCTION private.log_company_settings_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO private.company_settings_history (
    settings_id,
    company_name, registered_address, tin, vat_status, contact_info,
    printer_name, printer_tin, atp_number, atp_date_issued,
    changed_by, valid_from, valid_to
  ) VALUES (
    OLD.id,
    OLD.company_name, OLD.registered_address, OLD.tin, OLD.vat_status, OLD.contact_info,
    OLD.printer_name, OLD.printer_tin, OLD.atp_number, OLD.atp_date_issued,
    (SELECT auth.uid()), OLD.updated_at, now()
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.log_company_settings_change() FROM PUBLIC;

CREATE TRIGGER trg_company_settings_history
  AFTER UPDATE ON private.company_settings
  FOR EACH ROW
  EXECUTE FUNCTION private.log_company_settings_change();

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. RLS — read-only for settings viewers; no write policies (trigger-only)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE POLICY "company_settings_history_select" ON private.company_settings_history
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'settings.view'));

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. GRANTS + API VIEW
-- ══════════════════════════════════════════════════════════════════════════════

-- Base-table grant is required: security_invoker views evaluate the caller's
-- privileges on BOTH the view and the underlying table (20260803000004 fix).
GRANT SELECT ON private.company_settings_history TO authenticated, service_role;

CREATE VIEW api.company_settings_history
WITH (security_invoker = on) AS
SELECT
  history_id,
  settings_id,
  company_name,
  registered_address,
  tin,
  vat_status,
  contact_info,
  printer_name,
  printer_tin,
  atp_number,
  atp_date_issued,
  changed_by,
  valid_from,
  valid_to,
  changed_at
FROM private.company_settings_history;

GRANT SELECT ON api.company_settings_history TO authenticated, service_role;

-- ============================================================================
-- Section: reports module
-- ============================================================================

-- Migration: Reports module — aggregate report RPCs
-- Three two-tier RPCs powering the /reports page:
--   1. api.get_report_filings(p_from, p_to) → Monthly Filing Report aggregates
--   2. api.get_report_client_stats()        → Client Statistics Report aggregates
--   3. api.get_report_audit(p_from, p_to)   → Data Integrity & Security aggregates
-- Hardened with DMVault architecture:
--   * private.*_impl (SECURITY DEFINER, SET search_path = '', fully qualified refs)
--     with internal permission guards via private.has_permission()
--   * api.* (SECURITY INVOKER wrappers) — the only REST surface
--   * Aggregates only: no raw table rows cross the security boundary. This is what
--     allows report viewers (e.g. Finance Officer) to see cross-module report data
--     without widening any base-table RLS policy.
--   * The Data Integrity report additionally requires audit_logs.view (defense in
--     depth — user names, IPs, and security event details stay Auditor-only).
--   * REVOKE ALL FROM PUBLIC/anon; GRANT EXECUTE to authenticated.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. MONTHLY FILING REPORT RPC
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.get_report_filings_impl(p_from date, p_to date)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_company json;
  v_by_type json;
  v_current_filings integer;
  v_current_revenue numeric(14, 2);
  v_prev_from date;
  v_prev_to date;
  v_prev_filings integer;
  v_prev_revenue numeric(14, 2);
  v_trend json;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL OR NOT private.has_permission(v_caller_id, 'reports.view') THEN
    RAISE EXCEPTION 'Access denied: missing reports.view permission';
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'Invalid date range';
  END IF;
  IF (p_to - p_from) > 1862 THEN
    RAISE EXCEPTION 'Date range too large (max ~5 years)';
  END IF;

  -- Company header (singleton settings row; used for report header/footer)
  SELECT json_build_object(
    'company_name', s.company_name,
    'contact_info', s.contact_info,
    'registered_address', s.registered_address
  ) INTO v_company
  FROM private.company_settings s
  ORDER BY s.id
  LIMIT 1;

  -- Current period: filings grouped by IP type
  SELECT coalesce(
    json_agg(
      json_build_object('name', x.name, 'filings', x.filings)
      ORDER BY x.filings DESC, x.name
    ),
    '[]'::json
  ) INTO v_by_type
  FROM (
    SELECT coalesce(t.name, 'Uncategorized') AS name, count(*)::integer AS filings
    FROM private.ip_applications a
    LEFT JOIN private.type_of_invention t ON t.id = a.type_of_invention_id
    WHERE a.filling_date >= p_from AND a.filling_date <= p_to
    GROUP BY t.name
  ) x;

  SELECT count(*)::integer INTO v_current_filings
  FROM private.ip_applications a
  WHERE a.filling_date >= p_from AND a.filling_date <= p_to;

  SELECT coalesce(sum(p.amount), 0)::numeric(14, 2) INTO v_current_revenue
  FROM private.invoice_payments p
  WHERE p.payment_date >= p_from AND p.payment_date <= p_to;

  -- Previous comparison window: a full-calendar-month range compares against the
  -- previous calendar month; any other range compares against the immediately
  -- preceding window of equal length. (Fixes the legacy inconsistency where custom
  -- ranges still compared against the selected calendar month.)
  IF p_from = date_trunc('month', p_from)::date
     AND p_to = (date_trunc('month', p_from) + interval '1 month - 1 day')::date THEN
    v_prev_from := (date_trunc('month', p_from) - interval '1 month')::date;
    v_prev_to := p_from - 1;
  ELSE
    v_prev_from := p_from - (p_to - p_from + 1);
    v_prev_to := p_from - 1;
  END IF;

  SELECT count(*)::integer INTO v_prev_filings
  FROM private.ip_applications a
  WHERE a.filling_date >= v_prev_from AND a.filling_date <= v_prev_to;

  SELECT coalesce(sum(p.amount), 0)::numeric(14, 2) INTO v_prev_revenue
  FROM private.invoice_payments p
  WHERE p.payment_date >= v_prev_from AND p.payment_date <= v_prev_to;

  -- 6-month filing trend, anchored at the month containing p_to
  WITH months AS (
    SELECT generate_series(
      date_trunc('month', p_to)::date - interval '5 months',
      date_trunc('month', p_to)::date,
      interval '1 month'
    )::date AS month_start
  ),
  counts AS (
    SELECT date_trunc('month', a.filling_date)::date AS month_start, count(*)::integer AS filings
    FROM private.ip_applications a
    WHERE a.filling_date >= (date_trunc('month', p_to)::date - interval '5 months')
      AND a.filling_date <= p_to
    GROUP BY 1
  )
  SELECT coalesce(
    json_agg(
      json_build_object('month', m.month_start, 'filings', coalesce(c.filings, 0))
      ORDER BY m.month_start
    ),
    '[]'::json
  ) INTO v_trend
  FROM months m
  LEFT JOIN counts c USING (month_start);

  RETURN json_build_object(
    'company', v_company,
    'range', json_build_object('from', p_from, 'to', p_to),
    'previous_range', json_build_object('from', v_prev_from, 'to', v_prev_to),
    'current', json_build_object(
      'total_filings', v_current_filings,
      'total_revenue', v_current_revenue,
      'by_type', v_by_type
    ),
    'previous', json_build_object(
      'total_filings', v_prev_filings,
      'total_revenue', v_prev_revenue
    ),
    'trend', v_trend
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_report_filings_impl(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_report_filings_impl(date, date) TO authenticated;

CREATE OR REPLACE FUNCTION api.get_report_filings(p_from date, p_to date)
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT private.get_report_filings_impl(p_from, p_to);
$$;

REVOKE ALL ON FUNCTION api.get_report_filings(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_report_filings(date, date) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. CLIENT STATISTICS REPORT RPC (all-time, period-independent)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.get_report_client_stats_impl()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_company json;
  v_total_clients integer;
  v_individual_clients integer;
  v_company_clients integer;
  v_nationalities json;
  v_top_clients json;
  v_total_filings integer;
  v_individual_filings integer;
  v_company_filings integer;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL OR NOT private.has_permission(v_caller_id, 'reports.view') THEN
    RAISE EXCEPTION 'Access denied: missing reports.view permission';
  END IF;

  SELECT json_build_object(
    'company_name', s.company_name,
    'contact_info', s.contact_info,
    'registered_address', s.registered_address
  ) INTO v_company
  FROM private.company_settings s
  ORDER BY s.id
  LIMIT 1;

  -- Client base totals (active clients only, matching api.client_profiles semantics)
  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE c.is_individual)::integer,
    count(*) FILTER (WHERE NOT c.is_individual)::integer
  INTO v_total_clients, v_individual_clients, v_company_clients
  FROM private.client_profiles c
  WHERE c.is_archived = false;

  -- Nationality ranking (active clients)
  SELECT coalesce(
    json_agg(
      json_build_object('nationality', x.nationality, 'clients', x.clients)
      ORDER BY x.clients DESC, x.nationality
    ),
    '[]'::json
  ) INTO v_nationalities
  FROM (
    SELECT coalesce(nullif(btrim(c.nationality), ''), 'Not Specified') AS nationality,
           count(*)::integer AS clients
    FROM private.client_profiles c
    WHERE c.is_archived = false
    GROUP BY 1
  ) x;

  -- Top 10 clients by filing count (all-time historical; archived clients included)
  SELECT coalesce(
    json_agg(
      json_build_object('name', x.name, 'client_type', x.client_type, 'filings', x.filings)
      ORDER BY x.filings DESC, x.name
    ),
    '[]'::json
  ) INTO v_top_clients
  FROM (
    SELECT
      coalesce(
        CASE
          WHEN NOT c.is_individual AND nullif(btrim(c.company_name), '') IS NOT NULL
            THEN btrim(c.company_name)
          ELSE nullif(concat_ws(' ', c.first_name, c.last_name), '')
        END,
        'Unknown Client'
      ) AS name,
      CASE WHEN c.is_individual THEN 'Individual' ELSE 'Company' END AS client_type,
      count(a.application_id)::integer AS filings
    FROM private.ip_applications a
    JOIN private.client_profiles c ON c.client_id = a.client_id
    GROUP BY c.client_id, c.is_individual, c.company_name, c.first_name, c.last_name
    ORDER BY count(a.application_id) DESC
    LIMIT 10
  ) x;

  -- Filing split by client type (all-time historical)
  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE c.is_individual)::integer,
    count(*) FILTER (WHERE NOT c.is_individual)::integer
  INTO v_total_filings, v_individual_filings, v_company_filings
  FROM private.ip_applications a
  JOIN private.client_profiles c ON c.client_id = a.client_id;

  RETURN json_build_object(
    'company', v_company,
    'total_clients', v_total_clients,
    'individual_clients', v_individual_clients,
    'company_clients', v_company_clients,
    'nationalities', v_nationalities,
    'top_clients', v_top_clients,
    'total_filings', v_total_filings,
    'individual_filings', v_individual_filings,
    'company_filings', v_company_filings
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_report_client_stats_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_report_client_stats_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.get_report_client_stats()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT private.get_report_client_stats_impl();
$$;

REVOKE ALL ON FUNCTION api.get_report_client_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_report_client_stats() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. DATA INTEGRITY & SECURITY REPORT RPC
--    Requires BOTH reports.view AND audit_logs.view (defense in depth).
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.get_report_audit_impl(p_from date, p_to date)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_company json;
  v_total integer;
  v_danger integer;
  v_warning integer;
  v_notice integer;
  v_neutral integer;
  v_unique_users integer;
  v_by_event json;
  v_top_users json;
  v_alerts json;
  v_trend json;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL OR NOT private.has_permission(v_caller_id, 'reports.view') THEN
    RAISE EXCEPTION 'Access denied: missing reports.view permission';
  END IF;
  IF NOT private.has_permission(v_caller_id, 'audit_logs.view') THEN
    RAISE EXCEPTION 'Access denied: missing audit_logs.view permission';
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'Invalid date range';
  END IF;
  IF (p_to - p_from) > 1862 THEN
    RAISE EXCEPTION 'Date range too large (max ~5 years)';
  END IF;

  SELECT json_build_object(
    'company_name', s.company_name,
    'contact_info', s.contact_info,
    'registered_address', s.registered_address
  ) INTO v_company
  FROM private.company_settings s
  ORDER BY s.id
  LIMIT 1;

  -- Severity distribution + unique active users in range
  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE l.severity_level::text = 'danger')::integer,
    count(*) FILTER (WHERE l.severity_level::text = 'warning')::integer,
    count(*) FILTER (WHERE l.severity_level::text = 'notice')::integer,
    count(*) FILTER (WHERE l.severity_level::text IS DISTINCT FROM 'danger'
                     AND l.severity_level::text IS DISTINCT FROM 'warning'
                     AND l.severity_level::text IS DISTINCT FROM 'notice')::integer,
    count(DISTINCT l.actor_id)::integer
  INTO v_total, v_danger, v_warning, v_notice, v_neutral, v_unique_users
  FROM private.audit_logs l
  WHERE l.timestamp >= p_from::timestamptz
    AND l.timestamp < (p_to + 1)::timestamptz;

  -- Event type breakdown
  SELECT coalesce(
    json_agg(
      json_build_object('event', x.event, 'count', x.count)
      ORDER BY x.count DESC, x.event
    ),
    '[]'::json
  ) INTO v_by_event
  FROM (
    SELECT coalesce(nullif(l.event_type, ''), 'Unknown') AS event, count(*)::integer AS count
    FROM private.audit_logs l
    WHERE l.timestamp >= p_from::timestamptz
      AND l.timestamp < (p_to + 1)::timestamptz
    GROUP BY 1
  ) x;

  -- Top 10 users by logged activity
  SELECT coalesce(
    json_agg(
      json_build_object('name', x.name, 'role', x.role, 'events', x.events)
      ORDER BY x.events DESC, x.name
    ),
    '[]'::json
  ) INTO v_top_users
  FROM (
    SELECT
      coalesce(nullif(concat_ws(' ', u.first_name, u.last_name), ''), 'Unknown User') AS name,
      coalesce(u.role, 'N/A') AS role,
      count(*)::integer AS events
    FROM private.audit_logs l
    LEFT JOIN private.user_profiles u ON u.user_id = l.actor_id
    WHERE l.actor_id IS NOT NULL
      AND l.timestamp >= p_from::timestamptz
      AND l.timestamp < (p_to + 1)::timestamptz
    GROUP BY l.actor_id, u.first_name, u.last_name, u.role
    ORDER BY count(*) DESC
    LIMIT 10
  ) x;

  -- Security alerts: 10 most recent danger/warning events
  SELECT coalesce(
    json_agg(
      json_build_object(
        'timestamp', x.ts,
        'severity', x.severity,
        'event_type', x.event_type,
        'details', x.details,
        'ip_address', x.ip
      )
      ORDER BY x.ts DESC
    ),
    '[]'::json
  ) INTO v_alerts
  FROM (
    SELECT
      l.timestamp AS ts,
      l.severity_level::text AS severity,
      coalesce(l.event_type, 'Unknown') AS event_type,
      coalesce(l.details, '') AS details,
      host(l.ip_address) AS ip
    FROM private.audit_logs l
    WHERE l.severity_level::text IN ('danger', 'warning')
      AND l.timestamp >= p_from::timestamptz
      AND l.timestamp < (p_to + 1)::timestamptz
    ORDER BY l.timestamp DESC
    LIMIT 10
  ) x;

  -- 6-month audit trail trend, anchored at the month containing p_to
  WITH months AS (
    SELECT generate_series(
      date_trunc('month', p_to)::date - interval '5 months',
      date_trunc('month', p_to)::date,
      interval '1 month'
    )::date AS month_start
  ),
  counts AS (
    SELECT date_trunc('month', l.timestamp)::date AS month_start, count(*)::integer AS events
    FROM private.audit_logs l
    WHERE l.timestamp >= (date_trunc('month', p_to)::date - interval '5 months')::timestamptz
      AND l.timestamp < (p_to + 1)::timestamptz
    GROUP BY 1
  )
  SELECT coalesce(
    json_agg(
      json_build_object('month', m.month_start, 'events', coalesce(c.events, 0))
      ORDER BY m.month_start
    ),
    '[]'::json
  ) INTO v_trend
  FROM months m
  LEFT JOIN counts c USING (month_start);

  RETURN json_build_object(
    'company', v_company,
    'range', json_build_object('from', p_from, 'to', p_to),
    'total_events', v_total,
    'danger_events', v_danger,
    'warning_events', v_warning,
    'notice_events', v_notice,
    'neutral_events', v_neutral,
    'unique_users', v_unique_users,
    'by_event_type', v_by_event,
    'top_users', v_top_users,
    'security_alerts', v_alerts,
    'trend', v_trend
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_report_audit_impl(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_report_audit_impl(date, date) TO authenticated;

CREATE OR REPLACE FUNCTION api.get_report_audit(p_from date, p_to date)
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT private.get_report_audit_impl(p_from, p_to);
$$;

REVOKE ALL ON FUNCTION api.get_report_audit(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_report_audit(date, date) TO authenticated;

-- ============================================================================
-- Section: reports wrapper search path
-- ============================================================================

;-- Migration: Pin search_path on reports api wrappers
-- The SECURITY INVOKER api.* wrappers from 20260804000005 were flagged by the
-- Supabase Security Advisor (lint 0011 function_search_path_mutable). Pinning
-- SET search_path = '' clears all three warnings; the wrappers already reference
-- the impl functions with fully qualified names.

CREATE OR REPLACE FUNCTION api.get_report_filings(p_from date, p_to date)
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_report_filings_impl(p_from, p_to);
$$;

REVOKE ALL ON FUNCTION api.get_report_filings(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_report_filings(date, date) TO authenticated;

CREATE OR REPLACE FUNCTION api.get_report_client_stats()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_report_client_stats_impl();
$$;

REVOKE ALL ON FUNCTION api.get_report_client_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_report_client_stats() TO authenticated;

CREATE OR REPLACE FUNCTION api.get_report_audit(p_from date, p_to date)
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_report_audit_impl(p_from, p_to);
$$;

REVOKE ALL ON FUNCTION api.get_report_audit(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_report_audit(date, date) TO authenticated;

-- ============================================================================
-- Section: archive module
-- ============================================================================

-- Migration: Archive module — archived-item views, list/restore RPCs, archive.purge seed
-- Powers the /archive hub page:
--   1. api.archived_* views (security_invoker) — hard-delete surface, service_role only
--   2. api.list_archived_items() — two-tier aggregate RPC with relational context
--      (file → application → client names, linked archived id sets for cascade offers)
--   3. api.restore_archived_items(p_items) — two-tier batch restore RPC, topological
--      order (clients → applications → files) with per-item skip reasons
--   4. archive.purge permission seed (System Admin only) — gates permanent deletion
--
-- Security notes:
--   * Authenticated users get NO grants on the archived views — listing goes through
--     the permission-filtered RPC; restores go through the guarded restore RPC;
--     hard deletes are performed by the server-side service client only (cron purge
--     and the archive.purge-gated manual action).
--   * No DELETE for authenticated anywhere: removal stays is_archived-driven.
--
-- Restore cascade semantics:
--   * Restoring an application flips is_archived → false, which fires the existing
--     ip_applications_cascade_archive_files trigger — its archived files come back
--     automatically. The restore RPC reports those as restored (idempotent).
--   * Restoring a client does NOT cascade to its applications (no such trigger);
--     the UI offers the linked archived applications as an explicit opt-in.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. ARCHIVED VIEWS (service_role-only hard-delete/read surface)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW api.archived_client_profiles
WITH (security_invoker = on) AS
SELECT client_id, is_individual, first_name, middle_name, last_name, email,
       company_name, is_archived, archived_at
FROM private.client_profiles
WHERE is_archived = true;

CREATE VIEW api.archived_ip_applications
WITH (security_invoker = on) AS
SELECT application_id, application_number, title_of_invention, status,
       client_id, is_archived, archived_at
FROM private.ip_applications
WHERE is_archived = true;

CREATE VIEW api.archived_file_metadata
WITH (security_invoker = on) AS
SELECT file_id, file_name, application_id, size, category, storage_path,
       is_archived, archived_at
FROM private.file_metadata
WHERE is_archived = true;

-- service_role only: the cron purge endpoint and the archive.purge-gated manual
-- action both run through the server-side service client. Authenticated users
-- never read or delete through these views directly.
GRANT SELECT, DELETE ON api.archived_client_profiles TO service_role;
GRANT SELECT, DELETE ON api.archived_ip_applications TO service_role;
GRANT SELECT, DELETE ON api.archived_file_metadata TO service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. api.list_archived_items() — archived rows WITH relational context
--    Categories are filtered by the caller's *.archive permissions.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.list_archived_items_impl()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_can_clients boolean;
  v_can_apps boolean;
  v_can_files boolean;
  v_clients json;
  v_applications json;
  v_files json;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Access denied: not authenticated';
  END IF;

  v_can_clients := private.has_permission(v_caller_id, 'clients.archive');
  v_can_apps := private.has_permission(v_caller_id, 'applications.archive');
  v_can_files := private.has_permission(v_caller_id, 'files.archive');

  IF NOT (v_can_clients OR v_can_apps OR v_can_files) THEN
    RAISE EXCEPTION 'Access denied: missing archive permission';
  END IF;

  -- Archived clients + linked application/file context
  IF v_can_clients THEN
    SELECT coalesce(json_agg(json_build_object(
      'client_id', c.client_id,
      'display_name', coalesce(
        CASE
          WHEN NOT c.is_individual AND nullif(btrim(c.company_name), '') IS NOT NULL
            THEN btrim(c.company_name)
          ELSE nullif(concat_ws(' ', c.first_name, c.last_name), '')
        END,
        'Unknown Client'
      ),
      'is_individual', c.is_individual,
      'email', c.email,
      'archived_at', c.archived_at,
      'archived_application_ids', coalesce(apps.ids, '[]'::json),
      'archived_application_count', coalesce(apps.cnt, 0),
      'active_application_count', coalesce(apps.active_cnt, 0),
      'archived_file_count', coalesce(f.cnt, 0)
    ) ORDER BY c.archived_at DESC), '[]'::json)
    INTO v_clients
    FROM private.client_profiles c
    LEFT JOIN LATERAL (
      SELECT json_agg(a.application_id) FILTER (WHERE a.is_archived = true) AS ids,
             count(*) FILTER (WHERE a.is_archived = true)::integer AS cnt,
             count(*) FILTER (WHERE a.is_archived = false)::integer AS active_cnt
      FROM private.ip_applications a
      WHERE a.client_id = c.client_id
    ) apps ON true
    LEFT JOIN LATERAL (
      SELECT count(*)::integer AS cnt
      FROM private.file_metadata f
      JOIN private.ip_applications a ON a.application_id = f.application_id
      WHERE a.client_id = c.client_id AND f.is_archived = true
    ) f ON true
    WHERE c.is_archived = true;
  ELSE
    v_clients := '[]'::json;
  END IF;

  -- Archived applications + parent client context + linked archived files
  IF v_can_apps THEN
    SELECT coalesce(json_agg(json_build_object(
      'application_id', a.application_id,
      'application_number', a.application_number,
      'title_of_invention', a.title_of_invention,
      'status', a.status,
      'archived_at', a.archived_at,
      'client_id', a.client_id,
      'client_name', coalesce(
        CASE
          WHEN c.client_id IS NULL THEN NULL
          WHEN NOT c.is_individual AND nullif(btrim(c.company_name), '') IS NOT NULL
            THEN btrim(c.company_name)
          ELSE nullif(concat_ws(' ', c.first_name, c.last_name), '')
        END,
        'Unknown Client'
      ),
      'client_is_archived', coalesce(c.is_archived, false),
      'archived_file_ids', coalesce(f.ids, '[]'::json),
      'archived_file_count', coalesce(f.cnt, 0),
      'active_file_count', coalesce(f.active_cnt, 0)
    ) ORDER BY a.archived_at DESC), '[]'::json)
    INTO v_applications
    FROM private.ip_applications a
    LEFT JOIN private.client_profiles c ON c.client_id = a.client_id
    LEFT JOIN LATERAL (
      SELECT json_agg(f.file_id) FILTER (WHERE f.is_archived = true) AS ids,
             count(*) FILTER (WHERE f.is_archived = true)::integer AS cnt,
             count(*) FILTER (WHERE f.is_archived = false)::integer AS active_cnt
      FROM private.file_metadata f
      WHERE f.application_id = a.application_id
    ) f ON true
    WHERE a.is_archived = true;
  ELSE
    v_applications := '[]'::json;
  END IF;

  -- Archived files + parent application/client context
  IF v_can_files THEN
    SELECT coalesce(json_agg(json_build_object(
      'file_id', f.file_id,
      'file_name', f.file_name,
      'category', f.category,
      'size', f.size,
      'archived_at', f.archived_at,
      'application_id', f.application_id,
      'application_title', a.title_of_invention,
      'application_is_archived', coalesce(a.is_archived, false),
      'client_id', a.client_id,
      'client_name', (
        SELECT coalesce(
          CASE
            WHEN NOT c.is_individual AND nullif(btrim(c.company_name), '') IS NOT NULL
              THEN btrim(c.company_name)
            ELSE nullif(concat_ws(' ', c.first_name, c.last_name), '')
          END,
          'Unknown Client'
        )
        FROM private.client_profiles c
        WHERE c.client_id = a.client_id
      )
    ) ORDER BY f.archived_at DESC), '[]'::json)
    INTO v_files
    FROM private.file_metadata f
    LEFT JOIN private.ip_applications a ON a.application_id = f.application_id
    WHERE f.is_archived = true;
  ELSE
    v_files := '[]'::json;
  END IF;

  RETURN json_build_object(
    'clients', v_clients,
    'applications', v_applications,
    'files', v_files
  );
END;
$$;

REVOKE ALL ON FUNCTION private.list_archived_items_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_archived_items_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.list_archived_items()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.list_archived_items_impl();
$$;

REVOKE ALL ON FUNCTION api.list_archived_items() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_archived_items() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. api.restore_archived_items(p_items) — batch restore, topological order
--    p_items: jsonb array of { "kind": "client"|"application"|"file", "id": uuid }
--    Returns jsonb array of { kind, id, restored, reason } where reason is one of
--    NULL (restored) | 'not_found' | 'no_permission' | 'parent_archived'.
--    Idempotent: an item that ends the call active reports restored = true even
--    when the app→files cascade trigger (not its own UPDATE) did the work.
--    The whole call runs as one transaction (function atomicity).
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.restore_archived_items_impl(p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_item jsonb;
  v_kind text;
  v_id uuid;
  v_results jsonb := '[]'::jsonb;
  v_parent_archived boolean;
  v_currently_archived boolean;
  v_updated integer;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Access denied: not authenticated';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Invalid payload: expected a JSON array';
  END IF;

  -- ── Pass 1: clients ────────────────────────────────────────────────────────
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item->>'kind';
    IF v_kind <> 'client' THEN CONTINUE; END IF;
    v_id := (v_item->>'id')::uuid;

    IF NOT private.has_permission(v_caller_id, 'clients.archive') THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'no_permission');
      CONTINUE;
    END IF;

    UPDATE private.client_profiles
    SET is_archived = false, archived_at = NULL
    WHERE client_id = v_id AND is_archived = true;
    GET DIAGNOSTICS v_updated = ROW_COUNT;

    IF v_updated = 0 AND EXISTS (
      SELECT 1 FROM private.client_profiles c
      WHERE c.client_id = v_id AND c.is_archived = false
    ) THEN
      -- Already active (e.g. duplicate payload entry) — treat as restored.
      v_updated := 1;
    END IF;

    v_results := v_results || jsonb_build_object(
      'kind', v_kind, 'id', v_id,
      'restored', v_updated > 0,
      'reason', CASE WHEN v_updated > 0 THEN NULL ELSE 'not_found' END);
  END LOOP;

  -- ── Pass 2: applications (parent client must be active by now) ─────────────
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item->>'kind';
    IF v_kind <> 'application' THEN CONTINUE; END IF;
    v_id := (v_item->>'id')::uuid;

    IF NOT private.has_permission(v_caller_id, 'applications.archive') THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'no_permission');
      CONTINUE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM private.ip_applications a
                   WHERE a.application_id = v_id) THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'not_found');
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM private.ip_applications a
      JOIN private.client_profiles c ON c.client_id = a.client_id
      WHERE a.application_id = v_id AND c.is_archived = true
    ) INTO v_parent_archived;

    IF v_parent_archived THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'parent_archived');
      CONTINUE;
    END IF;

    UPDATE private.ip_applications
    SET is_archived = false, archived_at = NULL
    WHERE application_id = v_id AND is_archived = true;
    -- cascade_archive_application_files trigger un-archives this app's files

    v_results := v_results || jsonb_build_object(
      'kind', v_kind, 'id', v_id, 'restored', true, 'reason', NULL);
  END LOOP;

  -- ── Pass 3: files (parent application must be active by now) ───────────────
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item->>'kind';
    IF v_kind <> 'file' THEN CONTINUE; END IF;
    v_id := (v_item->>'id')::uuid;

    IF NOT private.has_permission(v_caller_id, 'files.archive') THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'no_permission');
      CONTINUE;
    END IF;

    SELECT f.is_archived INTO v_currently_archived
    FROM private.file_metadata f
    WHERE f.file_id = v_id;

    IF v_currently_archived IS NULL THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'not_found');
      CONTINUE;
    END IF;

    IF v_currently_archived = false THEN
      -- Already active (typically via the app→files cascade trigger in pass 2).
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', true, 'reason', NULL);
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM private.file_metadata f
      JOIN private.ip_applications a ON a.application_id = f.application_id
      WHERE f.file_id = v_id AND a.is_archived = true
    ) INTO v_parent_archived;

    IF v_parent_archived THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'parent_archived');
      CONTINUE;
    END IF;

    UPDATE private.file_metadata
    SET is_archived = false, archived_at = NULL
    WHERE file_id = v_id AND is_archived = true;

    v_results := v_results || jsonb_build_object(
      'kind', v_kind, 'id', v_id, 'restored', true, 'reason', NULL);
  END LOOP;

  RETURN v_results;
END;
$$;

REVOKE ALL ON FUNCTION private.restore_archived_items_impl(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.restore_archived_items_impl(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION api.restore_archived_items(p_items jsonb)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.restore_archived_items_impl(p_items);
$$;

REVOKE ALL ON FUNCTION api.restore_archived_items(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.restore_archived_items(jsonb) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. SEED: archive.purge permission (System Admin only)
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO private.permissions (key, label, description, category, sort_order)
VALUES (
  'archive.purge',
  'Permanently Delete Archived Items',
  'Allows permanent deletion of archived items before the 30-day retention window ends.',
  'Archive',
  1
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO private.role_permissions (role, permission_id)
SELECT r.name, p.permission_id
FROM private.roles r, private.permissions p
WHERE p.key = 'archive.purge'
  AND r.name = 'System Admin'
ON CONFLICT DO NOTHING;

-- ============================================================================
-- Section: system health module
-- ============================================================================

-- Migration: System Health module — health_samples table, metrics/trends RPCs,
-- cron sample recorder, and the system.health permission seed.
-- Powers the /system/health page:
--   1. private.health_samples — 15-minute cron snapshots (query latency, active
--      connections, API ping RTT, storage probe) feeding the 24h/7d sparklines.
--      8-day rolling retention enforced inside record_health_sample().
--   2. api.health_ping() — trivial round-trip probe used to measure baseline
--      Vercel → Supabase REST latency (cron) and as the degraded-mode fallback.
--   3. api.get_system_metrics() — instantaneous DB/storage snapshot (ported from
--      extended with storage aggregates).
--   4. api.get_health_trends() — 24h + 7d sample windows for the trend charts.
--   5. api.record_health_sample() — service_role-only writer for the cron
--      endpoint (same single-tier pattern as api.log_failed_login).
--   6. system.health permission seed (System Admin only) — gates the page.
--
-- Security notes:
--   * Read RPCs follow the two-tier lint-0029 pattern: private.*_impl()
--     SECURITY DEFINER (pinned search_path='') + api.* SECURITY INVOKER wrapper.
--   * Impl guards allow service_role (cron) OR an authenticated caller holding
--     system.health. EXECUTE is never granted to anon.
--   * health_samples RLS: SELECT gated by system.health; no client writes —
--     inserts flow exclusively through api.record_health_sample (service_role).

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. TABLE: private.health_samples
-- ══════════════════════════════════════════════════════════════════════════════

CREATE TABLE private.health_samples (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sampled_at         timestamptz NOT NULL DEFAULT now(),
  -- Full api.get_system_metrics() round trip (network + real aggregate work).
  query_latency_ms   integer,
  active_connections integer,
  -- Baseline api.health_ping() round trip (network + gateway only).
  api_ping_ms        integer,
  -- False when the cron probe failed outright (metrics RPC unreachable).
  storage_ok         boolean NOT NULL DEFAULT true
);

CREATE INDEX health_samples_sampled_at_idx ON private.health_samples (sampled_at DESC);

ALTER TABLE private.health_samples ENABLE ROW LEVEL SECURITY;

-- Read-only for permission holders; writes happen via the service_role RPC below.
CREATE POLICY "health_samples_select" ON private.health_samples
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'system.health'));

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. FUNCTION: api.health_ping() — baseline REST round-trip probe
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION api.health_ping()
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT 1;
$$;

REVOKE ALL ON FUNCTION api.health_ping() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.health_ping() TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. FUNCTION: api.get_system_metrics() — instantaneous DB/storage snapshot
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.get_system_metrics_impl()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  db_size        bigint;
  active_conns   bigint;
  cache_hit      double precision;
  storage_bytes  bigint;
  files_count    bigint;
BEGIN
  -- service_role (cron sampler) or an authenticated system.health holder.
  IF current_setting('role', true) <> 'service_role'
     AND NOT private.has_permission((SELECT auth.uid()), 'system.health') THEN
    RAISE EXCEPTION 'access denied: missing permission system.health';
  END IF;

  SELECT pg_database_size(current_database()) INTO db_size;

  SELECT count(*) INTO active_conns FROM pg_stat_activity;

  SELECT
    CASE
      WHEN (sum(heap_blks_read) + sum(heap_blks_hit)) = 0 THEN 100.0
      ELSE (sum(heap_blks_hit)::double precision
            / (sum(heap_blks_read) + sum(heap_blks_hit))::double precision) * 100.0
    END INTO cache_hit
  FROM pg_statio_user_tables;

  SELECT COALESCE(sum(size), 0), count(*)
  INTO storage_bytes, files_count
  FROM private.file_metadata
  WHERE is_archived = false;

  RETURN json_build_object(
    'db_size_bytes',      db_size,
    'active_connections', active_conns,
    'cache_hit_ratio',    round(cache_hit::numeric, 2),
    'storage_size_bytes', storage_bytes,
    'total_files_count',  files_count
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_system_metrics_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_system_metrics_impl() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION api.get_system_metrics()
RETURNS json
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_system_metrics_impl();
$$;

REVOKE ALL ON FUNCTION api.get_system_metrics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_system_metrics() TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- 4. FUNCTION: api.get_health_trends() — 24h + 7d sample windows
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.get_health_trends_impl()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_setting('role', true) <> 'service_role'
     AND NOT private.has_permission((SELECT auth.uid()), 'system.health') THEN
    RAISE EXCEPTION 'access denied: missing permission system.health';
  END IF;

  RETURN json_build_object(
    'hours24', COALESCE((
      SELECT json_agg(row_to_json(s) ORDER BY s.sampled_at ASC)
      FROM (
        SELECT sampled_at, query_latency_ms, active_connections, api_ping_ms, storage_ok
        FROM private.health_samples
        WHERE sampled_at >= now() - interval '24 hours'
        ORDER BY sampled_at ASC
      ) s
    ), '[]'::json),
    'days7', COALESCE((
      SELECT json_agg(row_to_json(s) ORDER BY s.sampled_at ASC)
      FROM (
        SELECT sampled_at, query_latency_ms, active_connections, api_ping_ms, storage_ok
        FROM private.health_samples
        WHERE sampled_at >= now() - interval '7 days'
        ORDER BY sampled_at ASC
      ) s
    ), '[]'::json)
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_health_trends_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_health_trends_impl() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION api.get_health_trends()
RETURNS json
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_health_trends_impl();
$$;

REVOKE ALL ON FUNCTION api.get_health_trends() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_health_trends() TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- 5. FUNCTION: api.record_health_sample() — cron writer (service_role only)
--    Single-tier SECURITY DEFINER, same pattern as api.log_failed_login:
--    never executable by authenticated/anon, so lint-0029 does not apply.
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION api.record_health_sample(
  p_query_latency_ms   integer,
  p_active_connections integer,
  p_api_ping_ms        integer,
  p_storage_ok         boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO private.health_samples
    (query_latency_ms, active_connections, api_ping_ms, storage_ok)
  VALUES
    (p_query_latency_ms, p_active_connections, p_api_ping_ms, p_storage_ok);

  -- Rolling 8-day retention (7d chart + 1 day of slack), amortized per sample.
  DELETE FROM private.health_samples
  WHERE sampled_at < now() - interval '8 days';
END;
$$;

REVOKE ALL ON FUNCTION api.record_health_sample(integer, integer, integer, boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.record_health_sample(integer, integer, integer, boolean)
TO service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- 6. SEED: system.health permission (System Admin only)
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO private.permissions (key, label, description, category, sort_order)
VALUES (
  'system.health',
  'View System Health',
  'Allows viewing the System Health page: infrastructure metrics, platform status, and site analytics.',
  'System',
  400
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO private.role_permissions (role, permission_id)
SELECT 'System Admin', p.permission_id
FROM private.permissions p
WHERE p.key = 'system.health'
ON CONFLICT DO NOTHING;

-- ============================================================================
-- Section: account settings
-- ============================================================================

-- Migration: Account Settings module — active-session listing + own-rows audit read.
--
-- 1. `api.list_my_sessions()` — two-tier RPC exposing the caller's OWN
--    auth.sessions rows (user-agent, IP, AAL, activity timestamps) for the
--    /account/settings Active Sessions & Device Management card. The `auth`
--    schema is not exposed to the Data API, so a SECURITY DEFINER impl is
--    required. It is strictly caller-scoped (`user_id = auth.uid()`), which is
--    the documented lint-0029 exception class (same as api.get_my_profile /
--    api.get_my_permissions — hardened, returns only the caller's own rows).
-- 2. `audit_logs_select_own` RLS policy — every authenticated user may read
--    their OWN audit trail (actor_id = auth.uid()) through the existing
--    security_invoker `api.audit_logs` view. Powers the personal security
--    activity log on /account/settings. The permission-gated
--    `audit_logs_select` policy is unchanged; both are permissive policies,
--    so privileged readers keep full visibility while users gain self-only
--    transparency.

-- ─── 1. Active sessions RPC (two-tier) ──────────────────────────────────────

CREATE OR REPLACE FUNCTION private.list_my_sessions_impl()
RETURNS TABLE (
  session_id uuid,
  created_at timestamptz,
  last_active_at timestamptz,
  user_agent text,
  ip text,
  aal text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Caller-scoped by construction: no permission gate required — a user may
  -- always inspect their own sessions. auth.uid() is NULL for anon, which
  -- makes the predicate match zero rows.
  RETURN QUERY
  SELECT
    s.id,
    s.created_at,
    s.updated_at,
    s.user_agent,
    host(s.ip),
    s.aal::text
  FROM auth.sessions s
  WHERE s.user_id = (SELECT auth.uid())
    AND (s.not_after IS NULL OR s.not_after > now())
  ORDER BY s.updated_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION private.list_my_sessions_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_my_sessions_impl() TO authenticated;

CREATE OR REPLACE FUNCTION api.list_my_sessions()
RETURNS TABLE (
  session_id uuid,
  created_at timestamptz,
  last_active_at timestamptz,
  user_agent text,
  ip text,
  aal text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM private.list_my_sessions_impl();
$$;

REVOKE ALL ON FUNCTION api.list_my_sessions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_my_sessions() TO authenticated;

-- ─── 2. Own-rows audit read policy ──────────────────────────────────────────

CREATE POLICY audit_logs_select_own ON private.audit_logs
FOR SELECT TO authenticated
USING (actor_id = (SELECT auth.uid()));

-- ============================================================================
-- Section: timeline module
-- ============================================================================

-- Migration: Timeline module — task assignees + due dates, last-modified tracking
-- on ip_applications, and the list_user_names two-tier RPC.
-- DMVault hardening:
--   * FK columns with explicit ON DELETE behavior (SET NULL — history survives user archival)
--   * trigger keeps the previous actor for service-role writes (auth.uid() is null there)
--   * api.ip_applications recreated via CREATE OR REPLACE (column appended — grants persist)
--   * two-tier RPC (lint-0029 pattern): DEFINER impl in private + INVOKER api wrapper,
--     both pinned search_path = '', guarded by applications.view

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. application_tasks: assignee + sub-task due date
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE private.application_tasks
  ADD COLUMN assigned_to uuid REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  ADD COLUMN due_date    date;

CREATE INDEX idx_application_tasks_assigned ON private.application_tasks(assigned_to)
  WHERE assigned_to IS NOT NULL;
CREATE INDEX idx_application_tasks_due ON private.application_tasks(due_date)
  WHERE due_date IS NOT NULL;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. ip_applications.last_modified_by — WHO touched the card last (issue 4)
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE private.ip_applications
  ADD COLUMN last_modified_by uuid REFERENCES private.user_profiles(user_id) ON DELETE SET NULL;

-- All app-layer writes go through the RLS session client, so auth.uid() is the
-- real staff user. Service-role writes (cron/system) leave the previous actor intact.
CREATE FUNCTION private.set_last_modified_by()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.last_modified_by := coalesce((SELECT auth.uid()), OLD.last_modified_by);
  RETURN NEW;
END;
$$;

CREATE TRIGGER ip_applications_set_last_modified_by
  BEFORE UPDATE ON private.ip_applications
  FOR EACH ROW
  EXECUTE FUNCTION private.set_last_modified_by();

-- Recreate the api view with the new column appended at the end
-- (CREATE OR REPLACE keeps existing GRANTs; explicit column list required).
CREATE OR REPLACE VIEW api.ip_applications
  WITH (security_invoker = on) AS
  SELECT application_id, application_number, client_id, title_of_invention,
         type_of_invention_id, pre_protection_status_id, type_of_office_action_id,
         status, filling_date, ipophil_link, fees, deadline, mailing_date,
         publication_date, inventor_names, contact_details, link_to_folder,
         remarks, team_assigned, is_archived, archived_at, created_at, updated_at,
         last_modified_by
  FROM private.ip_applications
  WHERE is_archived = false;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. api.list_user_names(p_ids) — RLS-safe staff name directory
-- ══════════════════════════════════════════════════════════════════════════════
-- Why: api.user_profiles is gated behind users.view, which team/paralegal roles
-- do NOT hold — embedding user_profiles for assignee / last-modified names would
-- silently return null (same bug class as the forms notification fan-out).
-- This returns ONLY display-safe columns (names + role + active flag) for
-- collaboration UI, guarded by applications.view. p_ids NULL = all users.

CREATE FUNCTION private.list_user_names_impl(p_ids uuid[] DEFAULT NULL)
RETURNS TABLE (
  user_id     uuid,
  first_name  text,
  middle_name text,
  last_name   text,
  role        text,
  is_active   boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'applications.view') THEN
    RAISE EXCEPTION 'access denied: missing applications.view' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.user_id, p.first_name, p.middle_name, p.last_name, p.role, p.is_active
  FROM private.user_profiles p
  WHERE p_ids IS NULL OR p.user_id = ANY(p_ids)
  ORDER BY p.first_name, p.last_name;
END;
$$;

REVOKE ALL ON FUNCTION private.list_user_names_impl(uuid[]) FROM PUBLIC;
-- The INVOKER wrapper executes the impl AS the caller, so authenticated needs
-- EXECUTE here; the internal has_permission guard remains the enforcement point.
GRANT EXECUTE ON FUNCTION private.list_user_names_impl(uuid[]) TO authenticated;

CREATE FUNCTION api.list_user_names(p_ids uuid[] DEFAULT NULL)
RETURNS TABLE (
  user_id     uuid,
  first_name  text,
  middle_name text,
  last_name   text,
  role        text,
  is_active   boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM private.list_user_names_impl(p_ids);
$$;

REVOKE ALL ON FUNCTION api.list_user_names(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.list_user_names(uuid[]) TO authenticated;

-- ============================================================================
-- Section: backup schedule
-- ============================================================================

-- Migration: backup_schedule singleton powering the /settings/backups schedule gate.
-- The GitHub Actions backup workflow keeps a FIXED nightly cron (02:00 UTC); this row
-- decides whether a given night actually executes (daily / weekly / monthly / paused).
-- Schedule edits therefore take effect instantly, stay behind RLS, and are audited —
-- no app-generated commits to the workflow file.
-- DMVault hardening:
--   * table in `private`, security_invoker view in `api`
--   * scalar subqueries for (SELECT auth.uid()) in RLS policies
--   * zero USING(true) policies; singleton row — no INSERT/DELETE policies

CREATE TABLE private.backup_schedule (
  id           integer     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  frequency    text        NOT NULL DEFAULT 'daily'
                           CHECK (frequency IN ('daily', 'weekly', 'monthly')),
  -- ISO-8601 day of week: 1 = Monday … 7 = Sunday (matches `date +%u` in the workflow)
  day_of_week  smallint    NOT NULL DEFAULT 1 CHECK (day_of_week BETWEEN 1 AND 7),
  -- Capped at 28 so the schedule is valid in every month
  day_of_month smallint    NOT NULL DEFAULT 1 CHECK (day_of_month BETWEEN 1 AND 28),
  enabled      boolean     NOT NULL DEFAULT true,
  updated_by   uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.backup_schedule ENABLE ROW LEVEL SECURITY;

INSERT INTO private.backup_schedule (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE VIEW api.backup_schedule WITH (security_invoker = on) AS
SELECT * FROM private.backup_schedule;

GRANT SELECT, UPDATE ON private.backup_schedule TO authenticated;
GRANT SELECT, UPDATE ON private.backup_schedule TO service_role;
GRANT SELECT, UPDATE ON api.backup_schedule TO authenticated, service_role;

CREATE POLICY "backup_schedule_select" ON private.backup_schedule
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'settings.view'));

CREATE POLICY "backup_schedule_update" ON private.backup_schedule
FOR UPDATE TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'settings.company'))
WITH CHECK (private.has_permission((SELECT auth.uid()), 'settings.company'));

-- ============================================================================
-- Section: file dek service delete
-- ============================================================================

-- Fresh password resets rotate the X25519 keypair; the user's wrapped DEKs
-- become permanently undecryptable and are purged by the server-side service
-- client in the /reset-password action. Authenticated users never delete
-- through this view directly — mirrors the archived_* service-delete grant
-- pattern (20260805000001_archive_module.sql).
GRANT DELETE ON api.file_dek TO service_role;

-- ============================================================================
-- Section: extend file category enum
-- ============================================================================

-- Migration: Extend private.file_category with prosecution-workflow categories.
-- The application-detail overhaul surfaces an "Upload as" picker beside the
-- vault dropzone; formality filings, IPOPHL official actions, and client
-- correspondence are the categories staff reach for most. Purely additive —
-- existing rows and the 'Other' default are untouched.

ALTER TYPE private.file_category ADD VALUE IF NOT EXISTS 'Formality';
ALTER TYPE private.file_category ADD VALUE IF NOT EXISTS 'Official Action';
ALTER TYPE private.file_category ADD VALUE IF NOT EXISTS 'Client Correspondence';

-- ============================================================================
-- Section: fix application tasks view
-- ============================================================================

-- Migration: Fix api.application_tasks missing assigned_to + due_date.
-- Root cause: the view was created in 20260801000001 as SELECT * — Postgres
-- expands `*` at view-creation time, so the columns added to
-- private.application_tasks by 20260806000002 (timeline module) never appeared
-- in the api view. PostgREST then rejected writes to `assigned_to`
-- (PGRST204 schema-cache miss) and reads of `due_date` (42703).
-- Fix mirrors the api.ip_applications recreation in 20260806000002:
-- CREATE OR REPLACE with an explicit column list (new columns appended at the
-- end keeps existing GRANTs and dependent objects intact).

CREATE OR REPLACE VIEW api.application_tasks
  WITH (security_invoker = on) AS
  SELECT task_id, application_id, title, description, is_completed,
         completed_by, completed_at, created_by, created_at,
         assigned_to, due_date
  FROM private.application_tasks;

-- Defensive: CREATE OR REPLACE preserves GRANTs, restate the full DML set from
-- 20260803000004 so the view stays usable even if rebuilt manually later.
GRANT SELECT, INSERT, UPDATE, DELETE ON api.application_tasks TO authenticated, service_role;

-- Force PostgREST to pick up the new view columns immediately.
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Section: system details backups permissions
-- ============================================================================

-- Migration: system.details + system.backups view permissions — /settings → /system/* re-gate.
-- Powers the renamed /system/details (Company Details) and /system/backups
-- (Backups & Recovery) pages:
--   1. system.details + system.backups permission seeds (System Admin only) —
--      each page now has its own dedicated view key, like system.health.
--   2. RLS SELECT policies re-pointed from the retired settings.view:
--      company_settings (+ history) → system.details (the invoices.view OR
--      clause is preserved so Finance can still render BIR invoices);
--      backup_schedule + backup_logs → system.backups.
--   3. settings.view retirement — the key gated both pages but was seeded to
--      every role, which exposed Company Details and Backups to normal users.
--      All role/user grants are removed and the dead key is deleted so it can
--      no longer be assigned from the permission management UI.
--
-- Security notes:
--   * System Admin receives explicit role_permissions rows (matching the
--     system.health / archive.purge precedent) and also resolves every key
--     implicitly via private.get_my_permissions_impl().
--   * Write gates are untouched: settings.company still guards every UPDATE
--     policy and server action on these tables.
--   * No function body references settings.view (verified via pg_proc), so
--     deleting the key leaves no dangling references.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. SEED: system.details + system.backups permissions (System Admin only)
-- ══════════════════════════════════════════════════════════════════════════════

INSERT INTO private.permissions (key, label, description, category, sort_order)
VALUES
  (
    'system.details',
    'View Company Details',
    'Allows viewing the Company Details page: BIR registration info and change history.',
    'System',
    401
  ),
  (
    'system.backups',
    'View Backups & Recovery',
    'Allows viewing the Backups & Recovery page: backup schedule, run history, and restore controls.',
    'System',
    402
  )
ON CONFLICT (key) DO NOTHING;

INSERT INTO private.role_permissions (role, permission_id)
SELECT 'System Admin', p.permission_id
FROM private.permissions p
WHERE p.key IN ('system.details', 'system.backups')
ON CONFLICT DO NOTHING;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. RLS: re-point SELECT policies from settings.view to the new dedicated keys
-- ══════════════════════════════════════════════════════════════════════════════

DROP POLICY "company_settings_select" ON private.company_settings;
CREATE POLICY "company_settings_select" ON private.company_settings
FOR SELECT TO authenticated
USING (
  private.has_permission((SELECT auth.uid()), 'system.details') OR
  private.has_permission((SELECT auth.uid()), 'invoices.view')
);

DROP POLICY "company_settings_history_select" ON private.company_settings_history;
CREATE POLICY "company_settings_history_select" ON private.company_settings_history
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'system.details'));

DROP POLICY "backup_schedule_select" ON private.backup_schedule;
CREATE POLICY "backup_schedule_select" ON private.backup_schedule
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'system.backups'));

DROP POLICY "backup_logs_select" ON private.backup_logs;
CREATE POLICY "backup_logs_select" ON private.backup_logs
FOR SELECT TO authenticated
USING (private.has_permission((SELECT auth.uid()), 'system.backups'));

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. RETIRE: settings.view — strip every grant, then delete the dead key
-- ══════════════════════════════════════════════════════════════════════════════

DELETE FROM private.role_permissions rp
USING private.permissions p
WHERE p.permission_id = rp.permission_id
  AND p.key = 'settings.view';

DELETE FROM private.user_permissions up
USING private.permissions p
WHERE p.permission_id = up.permission_id
  AND p.key = 'settings.view';

DELETE FROM private.permissions
WHERE key = 'settings.view';

-- ============================================================================
-- Section: restore cascade file reporting
-- ============================================================================

-- Migration: Restore cascade file reporting. restore_archived_items reports the
-- files un-archived by the ip_applications_cascade_archive_files trigger
--
-- Gap: restoring an application (directly, or as a client's linked child) flips
-- is_archived → false, which fires the cascade trigger and silently un-archives
-- the application's files. Those files never appeared in the RPC outcome list,
-- so the /archive server action only audit-logged items explicitly present in
-- the restore payload, so cascade-restored files left no "Restored File" trail.
--
-- Fix: pass 2 (applications) snapshots each app's archived files BEFORE the
-- UPDATE; when the UPDATE actually flips the row (firing the trigger), the
-- snapshot files are appended to the outcome list as restored file rows. Each
-- cascade row carries its file_name in a `name` field so the audit trail stays
-- complete even when the actor cannot read the file row through RLS afterward
-- (e.g. restoring another team's application with only applications.archive).
-- Pass 3 skips payload files already reported via the cascade (no duplicates).

CREATE OR REPLACE FUNCTION private.restore_archived_items_impl(p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_item jsonb;
  v_kind text;
  v_id uuid;
  v_results jsonb := '[]'::jsonb;
  v_parent_archived boolean;
  v_currently_archived boolean;
  v_updated integer;
  v_archived_files jsonb;
  v_cascade_file_ids jsonb := '[]'::jsonb;
  v_file jsonb;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Access denied: not authenticated';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Invalid payload: expected a JSON array';
  END IF;

  -- ── Pass 1: clients ───────────────────────────────────────────────────────
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item->>'kind';
    IF v_kind <> 'client' THEN CONTINUE; END IF;
    v_id := (v_item->>'id')::uuid;

    IF NOT private.has_permission(v_caller_id, 'clients.archive') THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'no_permission');
      CONTINUE;
    END IF;

    UPDATE private.client_profiles
    SET is_archived = false, archived_at = NULL
    WHERE client_id = v_id AND is_archived = true;
    GET DIAGNOSTICS v_updated = ROW_COUNT;

    IF v_updated = 0 AND EXISTS (
      SELECT 1 FROM private.client_profiles c
      WHERE c.client_id = v_id AND c.is_archived = false
    ) THEN
      -- Already active (e.g. duplicate payload entry), treat as restored.
      v_updated := 1;
    END IF;

    v_results := v_results || jsonb_build_object(
      'kind', v_kind, 'id', v_id,
      'restored', v_updated > 0,
      'reason', CASE WHEN v_updated > 0 THEN NULL ELSE 'not_found' END);
  END LOOP;

  -- ── Pass 2: applications (parent client must be active by now) ────────────
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item->>'kind';
    IF v_kind <> 'application' THEN CONTINUE; END IF;
    v_id := (v_item->>'id')::uuid;

    IF NOT private.has_permission(v_caller_id, 'applications.archive') THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'no_permission');
      CONTINUE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM private.ip_applications a
                   WHERE a.application_id = v_id) THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'not_found');
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM private.ip_applications a
      JOIN private.client_profiles c ON c.client_id = a.client_id
      WHERE a.application_id = v_id AND c.is_archived = true
    ) INTO v_parent_archived;

    IF v_parent_archived THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'parent_archived');
      CONTINUE;
    END IF;

    -- Snapshot the app's archived files BEFORE the update, because afterwards the
    -- cascade trigger has already flipped them to is_archived = false.
    SELECT coalesce(
      jsonb_agg(jsonb_build_object('id', f.file_id, 'name', f.file_name)),
      '[]'::jsonb
    )
    INTO v_archived_files
    FROM private.file_metadata f
    WHERE f.application_id = v_id AND f.is_archived = true;

    UPDATE private.ip_applications
    SET is_archived = false, archived_at = NULL
    WHERE application_id = v_id AND is_archived = true;
    -- cascade_archive_application_files trigger un-archives this app's files
    GET DIAGNOSTICS v_updated = ROW_COUNT;

    v_results := v_results || jsonb_build_object(
      'kind', v_kind, 'id', v_id, 'restored', true, 'reason', NULL);

    -- The trigger just un-archived the snapshot files: report each as a
    -- restored file outcome so the caller writes one audit entry per file.
    IF v_updated > 0 THEN
      FOR v_file IN SELECT * FROM jsonb_array_elements(v_archived_files) LOOP
        v_cascade_file_ids := v_cascade_file_ids || to_jsonb(v_file->>'id');
        v_results := v_results || jsonb_build_object(
          'kind', 'file',
          'id', (v_file->>'id')::uuid,
          'restored', true,
          'reason', NULL,
          'name', v_file->>'name');
      END LOOP;
    END IF;
  END LOOP;

  -- ── Pass 3: files (parent application must be active by now) ──────────────
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_kind := v_item->>'kind';
    IF v_kind <> 'file' THEN CONTINUE; END IF;
    v_id := (v_item->>'id')::uuid;

    IF v_cascade_file_ids ? v_id::text THEN
      -- Already reported as restored via the application cascade in pass 2.
      CONTINUE;
    END IF;

    IF NOT private.has_permission(v_caller_id, 'files.archive') THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'no_permission');
      CONTINUE;
    END IF;

    SELECT f.is_archived INTO v_currently_archived
    FROM private.file_metadata f
    WHERE f.file_id = v_id;

    IF v_currently_archived IS NULL THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'not_found');
      CONTINUE;
    END IF;

    IF v_currently_archived = false THEN
      -- Already active (e.g. restored by an earlier payload entry's cascade).
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', true, 'reason', NULL);
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM private.file_metadata f
      JOIN private.ip_applications a ON a.application_id = f.application_id
      WHERE f.file_id = v_id AND a.is_archived = true
    ) INTO v_parent_archived;

    IF v_parent_archived THEN
      v_results := v_results || jsonb_build_object(
        'kind', v_kind, 'id', v_id, 'restored', false, 'reason', 'parent_archived');
      CONTINUE;
    END IF;

    UPDATE private.file_metadata
    SET is_archived = false, archived_at = NULL
    WHERE file_id = v_id AND is_archived = true;

    v_results := v_results || jsonb_build_object(
      'kind', v_kind, 'id', v_id, 'restored', true, 'reason', NULL);
  END LOOP;

  RETURN v_results;
END;
$$;

REVOKE ALL ON FUNCTION private.restore_archived_items_impl(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.restore_archived_items_impl(jsonb) TO authenticated;

-- ============================================================================
-- Section: audit logs realtime
-- ============================================================================

-- Migration: Real-time audit log delivery.
--
-- Architecture: AFTER INSERT trigger on private.audit_logs → realtime.send()
-- on the PRIVATE shared channel (audit-logs). Clients subscribe with
-- { private: true }; Realtime Authorization (RLS on realtime.messages)
-- ensures only users holding the audit_logs.view permission can join the
-- topic. Clients receive NO publish permission, only the SECURITY DEFINER
-- trigger function can broadcast, so forged log events are impossible.
--
-- Unlike notifications (per-user topics), audit logs are permission-scoped:
-- every viewer sees the same stream, so a single shared topic suffices.
--
-- The payload is deliberately slim, because the `changes` diff can be large and
-- realtime broadcast payloads are size-limited, so the page treats the
-- message as a ping and re-fetches rows through its server load.

-- --- 1. Broadcast trigger ----------------------------------------------------

CREATE OR REPLACE FUNCTION private.broadcast_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(
    jsonb_build_object(
      'log_id',         NEW.log_id,
      'event_type',     NEW.event_type,
      'severity_level', NEW.severity_level,
      'details',        NEW.details,
      'timestamp',      NEW."timestamp"
    ),
    'new_audit_log', -- event
    'audit-logs',    -- topic (shared, permission-gated)
    true             -- private channel
  );
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.broadcast_audit_log() FROM PUBLIC;

CREATE TRIGGER audit_logs_broadcast
  AFTER INSERT ON private.audit_logs
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_audit_log();

-- --- 2. Realtime Authorization (RLS on realtime.messages) -------------------
-- Join = a SELECT probe against realtime.messages for the requested topic.
-- Only holders of audit_logs.view may join the shared topic, using the same
-- predicate guarding the table itself. No INSERT policy is created: clients
-- can never publish, only the trigger (table owner) sends.

CREATE POLICY "audit_logs_receive_permitted" ON realtime.messages
FOR SELECT TO authenticated
USING (
  realtime.messages.extension = 'broadcast'
  AND (SELECT realtime.topic()) = 'audit-logs'
  AND private.has_permission((SELECT auth.uid()), 'audit_logs.view')
);

-- ============================================================================
-- Section: applications filling date integrity
-- ============================================================================

-- Migration: Filing-date integrity for ip_applications
--
-- Gap: the Monthly Filing Report (api.get_report_filings) and every other
-- filing-date consumer (dashboard cases list, prosecution timeline, client
-- filings card) key off private.ip_applications.filling_date, but nothing
-- populated that column unless the editor explicitly typed a date into the
-- detail form. Applications that were filed (application_number assigned by
-- IPOPHL, or status advanced to 'Filing' or beyond) kept filling_date = NULL,
-- so the report's Total Filings never moved when applications were filed
-- inside the selected period; the only date those rows carried was created_at
-- (the intake date), which is not the filing month.
--
-- Fix, two parts:
--   1. BEFORE INSERT OR UPDATE trigger: a row that evidences filing
--      (application_number present, or status at/past 'Filing') must always
--      carry a filing date; when the writer omits it, default to the write day.
--   2. One-time backfill for already-filed rows: filling_date := updated_at.
--      updated_at is the best available proxy for the filing moment, whereas created_at
--      is the intake date, while updated_at tracks the last filing-related edit
--      (e.g. the application_number assignment).
--
-- Notes:
--   * The trigger re-defaults filling_date to CURRENT_DATE if a filed row is
--     written with it cleared; filing date cannot be lost once evidenced.
--   * Un-filed rows (Client Intake / Drafting with no application_number) are
--     untouched, so intake pipelines never appear in filing reports.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. DEFAULT-ON-WRITE TRIGGER
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION private.ip_applications_default_filling_date()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- The enum compares fine against unknown-typed literals, so no
  -- schema-qualified cast is needed despite search_path = ''.
  IF NEW.filling_date IS NULL
     AND (
       NEW.application_number IS NOT NULL
       OR NEW.status IN ('Filing', 'Examination', 'Publication', 'Grant', 'Completed')
     ) THEN
    NEW.filling_date := CURRENT_DATE;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ip_applications_default_filling_date
  BEFORE INSERT OR UPDATE ON private.ip_applications
  FOR EACH ROW
  EXECUTE FUNCTION private.ip_applications_default_filling_date();

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. BACKFILL ALREADY-FILED ROWS
-- ══════════════════════════════════════════════════════════════════════════════
-- The SET clause assigns NEW.filling_date before BEFORE-triggers run, so the
-- trigger above sees a non-null date and does not override the proxy value.

UPDATE private.ip_applications
SET filling_date = updated_at::date
WHERE filling_date IS NULL
  AND (
    application_number IS NOT NULL
    OR status IN ('Filing', 'Examination', 'Publication', 'Grant', 'Completed')
  );

-- ============================================================================
-- Section: files realtime
-- ============================================================================

-- Migration: Real-time vault file list delivery.
--
-- Architecture: AFTER triggers on private.file_metadata (upload, revision,
-- rename, archive, delete) and private.file_dek (share grant / revocation)
-- broadcast a slim ping via realtime.send() on the per-application PRIVATE
-- channel `application:<id>:files`. Clients (the shared VaultWorkspace on
-- /files/[id] and /application/[id]) subscribe with { private: true };
-- Realtime Authorization (RLS on realtime.messages) restricts a topic to
-- users who can already read that application's files (System Admin /
-- assigned team / uploader / wrapped-DEK holder, all gated on files.view).
--
-- The payload is a ping, not a row: clients debounce bursts (bulk shares,
-- multi-uploads) into a single server-load refetch, so every cell still
-- arrives through RLS, so the channel only carries timing, never data.
-- Clients receive NO publish permission: only the SECURITY DEFINER trigger
-- functions (table owner) can broadcast, so forged file events are
-- impossible.

-- --- 1. Topic-join authorization helper -------------------------------------
-- Mirrors the file_metadata_select read model without recursing through RLS
-- (SECURITY DEFINER, boolean-only, pinned search_path, using the same trust pattern as
-- private.can_access_file).

CREATE FUNCTION private.can_stream_application_files(p_application_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT private.has_permission(p_user_id, 'files.view')
    AND (
      -- System Admin or the assigned team follows every change live...
      private.can_manage_application_files(p_application_id, p_user_id)
      -- ...otherwise the caller must hold read access to at least one file
      -- of the application (uploader or wrapped-DEK holder).
      OR EXISTS (
        SELECT 1
        FROM private.file_metadata fm
        WHERE fm.application_id = p_application_id
          AND private.can_access_file(fm.file_id, p_user_id)
      )
    );
$$;

REVOKE ALL ON FUNCTION private.can_stream_application_files(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_stream_application_files(uuid, uuid) TO authenticated;

-- --- 2. Broadcast triggers --------------------------------------------------

CREATE OR REPLACE FUNCTION private.broadcast_file_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(
    jsonb_build_object(
      'file_id',        COALESCE(NEW.file_id, OLD.file_id),
      'application_id', COALESCE(NEW.application_id, OLD.application_id),
      'kind',           'metadata',
      'op',             TG_OP
    ),
    'files_changed', -- event
    'application:' || COALESCE(NEW.application_id, OLD.application_id)::text || ':files', -- topic
    true             -- private channel
  );
  -- application_id is immutable in the app layer; if a future migration ever
  -- moves a file between applications, the old section's listeners must hear
  -- it too or their view goes stale.
  IF TG_OP = 'UPDATE' AND NEW.application_id <> OLD.application_id THEN
    PERFORM realtime.send(
      jsonb_build_object(
        'file_id',        OLD.file_id,
        'application_id', OLD.application_id,
        'kind',           'metadata',
        'op',             TG_OP
      ),
      'files_changed',
      'application:' || OLD.application_id::text || ':files',
      true
    );
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.broadcast_file_change() FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.broadcast_file_access_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_file_id uuid;
  v_application_id uuid;
BEGIN
  v_file_id := COALESCE(NEW.file_id, OLD.file_id);

  SELECT fm.application_id INTO v_application_id
  FROM private.file_metadata fm
  WHERE fm.file_id = v_file_id;

  -- Cascade-deleted grants (file removal) arrive with the metadata row
  -- already gone; the file_metadata trigger's own DELETE ping covers those.
  IF v_application_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- The grant subject's user_id stays out of the payload on purpose: topic
  -- subscribers include non-uploaders who cannot read other users' file_dek
  -- rows, and the refetch resolves access through RLS anyway.
  PERFORM realtime.send(
    jsonb_build_object(
      'file_id',        v_file_id,
      'application_id', v_application_id,
      'kind',           'access',
      'op',             TG_OP
    ),
    'files_changed',
    'application:' || v_application_id::text || ':files',
    true
  );
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.broadcast_file_access_change() FROM PUBLIC;

CREATE TRIGGER file_metadata_broadcast
  AFTER INSERT OR UPDATE OR DELETE ON private.file_metadata
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_file_change();

-- Grants are append-only for clients (revocation is service-role), so UPDATE
-- never fires; DELETE covers the service-role revocation path.
CREATE TRIGGER file_dek_broadcast
  AFTER INSERT OR DELETE ON private.file_dek
  FOR EACH ROW EXECUTE FUNCTION private.broadcast_file_access_change();

-- --- 3. Realtime Authorization (RLS on realtime.messages) -------------------
-- Join = a SELECT probe against realtime.messages for the requested topic.
-- The application id is lifted out of the topic and re-checked against the
-- file read model. No INSERT policy is created: clients can never publish,
-- only the triggers (table owner) send.

CREATE POLICY "application_files_receive_permitted" ON realtime.messages
FOR SELECT TO authenticated
USING (
  realtime.messages.extension = 'broadcast'
  AND (SELECT realtime.topic()) ~ '^application:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:files$'
  AND private.can_stream_application_files(
    (substring((SELECT realtime.topic()) FROM 'application:([0-9a-f-]{36}):files$'))::uuid,
    (SELECT auth.uid())
  )
);

-- ============================================================================
-- Section: file integrity scans
-- ============================================================================

-- Migration: Storage integrity scans — ciphertext hashes + scan history.
-- Adds private.file_metadata.encrypted_hash (SHA-256 of the stored ciphertext,
-- recorded atomically at upload/revision time) so a server-side scanner can
-- verify blobs were not swapped WITHOUT decrypting them (zero-knowledge
-- preserved: a ciphertext hash reveals nothing about the plaintext).
--
-- Two history tables back the daily GitHub Actions scan
-- (scripts/integrity-scan.mjs → .github/workflows/integrity-scan.yml):
--   * private.file_integrity_scans         — one row per scan run
--   * private.file_integrity_scan_results  — one row per file per run
--
-- Only the service-role scanner writes; app users read through api views
-- gated on files.view. Result rows deliberately have NO file FK (file_name /
-- storage_path / version are denormalized) so history survives file purges.

-- ══════════════════════════════════════════════════════════════════════════════
-- CIPHERTEXT HASH COLUMN
-- Nullable: rows uploaded before this migration carry no baseline until the
-- one-off backfill (node scripts/integrity-scan.mjs --backfill) records it.
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE private.file_metadata
  ADD COLUMN encrypted_hash text
  CHECK (encrypted_hash IS NULL OR encrypted_hash ~ '^[0-9a-f]{64}$');

-- ══════════════════════════════════════════════════════════════════════════════
-- TABLES
-- ══════════════════════════════════════════════════════════════════════════════

-- ─── file_integrity_scans (one row per scan run) ─────────────────────────────

CREATE TABLE private.file_integrity_scans (
  scan_id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  status            text        NOT NULL DEFAULT 'running'
                                CHECK (status IN ('running', 'completed', 'failed')),
  triggered_by      text        NOT NULL DEFAULT 'schedule'
                                CHECK (triggered_by IN ('schedule', 'manual')),
  started_at        timestamptz NOT NULL DEFAULT now(),
  completed_at      timestamptz,
  duration_seconds  integer     CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  files_total       integer     NOT NULL DEFAULT 0,
  files_verified    integer     NOT NULL DEFAULT 0,
  files_mismatched  integer     NOT NULL DEFAULT 0,
  files_missing     integer     NOT NULL DEFAULT 0,
  files_errored     integer     NOT NULL DEFAULT 0,
  files_no_baseline integer     NOT NULL DEFAULT 0,
  error_message     text,
  created_at        timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.file_integrity_scans ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_file_integrity_scans_started
  ON private.file_integrity_scans(started_at DESC);

-- ─── file_integrity_scan_results (one row per file per run) ──────────────────
-- file_id has no FK on purpose: purged files must not erase their audit trail.

CREATE TABLE private.file_integrity_scan_results (
  result_id     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id       uuid        NOT NULL REFERENCES private.file_integrity_scans(scan_id) ON DELETE CASCADE,
  file_id       uuid,
  file_name     text        NOT NULL,
  storage_path  text        NOT NULL,
  version       integer     NOT NULL CHECK (version >= 1),
  expected_hash text        CHECK (expected_hash IS NULL OR expected_hash ~ '^[0-9a-f]{64}$'),
  actual_hash   text        CHECK (actual_hash IS NULL OR actual_hash ~ '^[0-9a-f]{64}$'),
  status        text        NOT NULL
                            CHECK (status IN ('verified', 'mismatch', 'missing', 'error', 'no_baseline')),
  size_bytes    bigint      CHECK (size_bytes IS NULL OR size_bytes >= 0),
  error_message text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.file_integrity_scan_results ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_file_integrity_scan_results_scan
  ON private.file_integrity_scan_results(scan_id);
CREATE INDEX idx_file_integrity_scan_results_file
  ON private.file_integrity_scan_results(file_id);

-- ─── Grants on private tables ─────────────────────────────────────────────────
-- App users only ever READ scan history; the service-role scanner writes.

GRANT SELECT ON private.file_integrity_scans TO authenticated;
GRANT SELECT ON private.file_integrity_scan_results TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON private.file_integrity_scans TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.file_integrity_scan_results TO service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- RLS POLICIES
-- ══════════════════════════════════════════════════════════════════════════════

CREATE POLICY "file_integrity_scans_select" ON private.file_integrity_scans
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'files.view'));

CREATE POLICY "file_integrity_scan_results_select" ON private.file_integrity_scan_results
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'files.view'));

-- No INSERT/UPDATE/DELETE policies for authenticated: only the service-role
-- scanner (RLS-bypassed) records runs and results.


-- ══════════════════════════════════════════════════════════════════════════════
-- API VIEWS (security_invoker = on — RLS on private tables always applies)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE VIEW api.file_integrity_scans
  WITH (security_invoker = on) AS
  SELECT scan_id, status, triggered_by, started_at, completed_at,
         duration_seconds, files_total, files_verified, files_mismatched,
         files_missing, files_errored, files_no_baseline, error_message,
         created_at
  FROM private.file_integrity_scans;

CREATE VIEW api.file_integrity_scan_results
  WITH (security_invoker = on) AS
  SELECT result_id, scan_id, file_id, file_name, storage_path, version,
         expected_hash, actual_hash, status, size_bytes, error_message,
         created_at
  FROM private.file_integrity_scan_results;

GRANT SELECT ON api.file_integrity_scans TO authenticated, service_role;
GRANT SELECT ON api.file_integrity_scan_results TO authenticated, service_role;

-- Scanner writes through the views (auto-updatable) like the other crons.
GRANT INSERT, UPDATE ON api.file_integrity_scans TO service_role;
GRANT INSERT ON api.file_integrity_scan_results TO service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- API VIEW: file_metadata — regenerated to surface encrypted_hash.
-- The view lists columns explicitly, so it must be dropped and recreated with
-- the same security_invoker posture and grants (CREATE OR REPLACE cannot
-- change a view's column set).
-- ══════════════════════════════════════════════════════════════════════════════

DROP VIEW api.file_metadata;

CREATE VIEW api.file_metadata
  WITH (security_invoker = on) AS
  SELECT file_id, application_id, uploader_id, file_name, mime_type, size,
         storage_path, original_hash, encrypted_hash, file_nonce,
         current_version, category, is_archived, archived_at, created_at,
         updated_at
  FROM private.file_metadata
  WHERE is_archived = false;

GRANT SELECT ON api.file_metadata TO authenticated, service_role;
GRANT INSERT, UPDATE ON api.file_metadata TO authenticated, service_role;

-- ══════════════════════════════════════════════════════════════════════════════
-- REGISTER RPCs — new optional p_encrypted_hash tail parameter.
-- The old overloads are dropped first: keeping them alongside defaulted-tail
-- replacements would make calls ambiguous for PostgREST (same maneuver as the
-- p_category migration). DEFAULT NULL keeps pre-deploy clients working until
-- the new upload bundle ships.
-- ══════════════════════════════════════════════════════════════════════════════

DROP FUNCTION api.register_file(uuid, uuid, text, text, bigint, text, text, text, jsonb, jsonb, private.file_category);

CREATE FUNCTION api.register_file(
  p_file_id uuid,
  p_application_id uuid,
  p_file_name text,
  p_mime_type text,
  p_size bigint,
  p_storage_path text,
  p_original_hash text,
  p_file_nonce text,
  p_dek_entries jsonb,
  p_ledger jsonb,
  p_category private.file_category DEFAULT 'Other',
  p_encrypted_hash text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public
AS $$
BEGIN
  INSERT INTO private.file_metadata (
    file_id, application_id, uploader_id, file_name, mime_type, size,
    storage_path, original_hash, encrypted_hash, file_nonce, current_version,
    category
  ) VALUES (
    p_file_id, p_application_id, (SELECT auth.uid()), p_file_name, p_mime_type,
    p_size, p_storage_path, p_original_hash, p_encrypted_hash, p_file_nonce, 1,
    p_category
  );

  INSERT INTO private.file_dek (file_id, user_id, encrypted_dek, dek_nonce, ephemeral_public_key)
  SELECT p_file_id,
         (e->>'user_id')::uuid,
         e->>'encrypted_dek',
         e->>'dek_nonce',
         e->>'ephemeral_public_key'
  FROM jsonb_array_elements(p_dek_entries) AS e;

  INSERT INTO private.file_ledger (
    file_id, sequence, previous_block, hash, uploader_id, timestamp_ms, file_hash
  ) VALUES (
    p_file_id, 1, '0', p_ledger->>'hash', (SELECT auth.uid()),
    (p_ledger->>'timestamp_ms')::bigint, p_original_hash
  );
END;
$$;

REVOKE ALL ON FUNCTION api.register_file(uuid, uuid, text, text, bigint, text, text, text, jsonb, jsonb, private.file_category, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.register_file(uuid, uuid, text, text, bigint, text, text, text, jsonb, jsonb, private.file_category, text) TO authenticated;

DROP FUNCTION api.register_file_revision(uuid, bigint, text, text, text, jsonb);

CREATE FUNCTION api.register_file_revision(
  p_file_id uuid,
  p_size bigint,
  p_storage_path text,
  p_original_hash text,
  p_file_nonce text,
  p_ledger jsonb,
  p_encrypted_hash text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public
AS $$
BEGIN
  UPDATE private.file_metadata
  SET size = p_size,
      storage_path = p_storage_path,
      original_hash = p_original_hash,
      encrypted_hash = p_encrypted_hash,
      file_nonce = p_file_nonce,
      current_version = current_version + 1
  WHERE file_id = p_file_id;

  -- RLS hid the row or it does not exist — surface as an error so the whole
  -- call rolls back instead of half-registering a revision.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'File not found or not accessible';
  END IF;

  INSERT INTO private.file_ledger (
    file_id, sequence, previous_block, hash, uploader_id, timestamp_ms, file_hash
  ) VALUES (
    p_file_id,
    (p_ledger->>'sequence')::integer,
    p_ledger->>'previous_block',
    p_ledger->>'hash',
    (SELECT auth.uid()),
    (p_ledger->>'timestamp_ms')::bigint,
    p_original_hash
  );
END;
$$;

REVOKE ALL ON FUNCTION api.register_file_revision(uuid, bigint, text, text, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.register_file_revision(uuid, bigint, text, text, text, jsonb, text) TO authenticated;

-- ============================================================================
-- Section: integrity scan prune grant
-- ============================================================================

-- Migration: allow the service-role scanner to prune scan history through the
-- api view (scripts/integrity-scan.mjs deletes runs older than 90 days at the
-- end of each scan; per-file results cascade via the scan_id FK).

GRANT DELETE ON api.file_integrity_scans TO service_role;

-- ============================================================================
-- Section: official document numbers
-- ============================================================================

-- Migration: User-entered "official" document numbers for invoices + payments.
--
-- DMVault does not run a payment portal — invoices/payments are recorded here
-- after the fact, so the real invoice/receipt is issued elsewhere (BIR-registered
-- booklet or an external payment gateway). These columns let staff record that
-- actual externally-issued number; the UI displays it as the primary reference.
--
-- The auto-generated invoice_number / receipt_number (INV-YYYY-000001 /
-- RCT-YYYY-000001, trg_generate_invoice_number / trg_generate_receipt_number)
-- are kept and continue to be assigned — they are now treated as internal,
-- system-only IDs (immutable, so audit-log text matching stays stable).
--
-- No UNIQUE constraint on the official numbers on purpose: they originate from
-- external systems the user does not control, so duplicates must not hard-fail
-- record-keeping.
--
-- The api views must be REPLACED because Postgres expands SELECT * at view
-- creation time — base-table columns added later do not surface until the view
-- is recreated. CREATE OR REPLACE VIEW preserves ownership, grants, and the
-- security_invoker option, and appending columns at the end is allowed.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. NEW COLUMNS (nullable — existing rows simply have no official number yet)
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE private.invoices
  ADD COLUMN IF NOT EXISTS official_invoice_number text;

ALTER TABLE private.invoice_payments
  ADD COLUMN IF NOT EXISTS official_receipt_number text;

COMMENT ON COLUMN private.invoices.official_invoice_number IS
  'Externally-issued invoice number entered by staff (the real BIR/portal ID). Primary display number; invoice_number remains the internal system ID.';
COMMENT ON COLUMN private.invoice_payments.official_receipt_number IS
  'Externally-issued receipt number entered by staff (the real OR/portal ID). Primary display number; receipt_number remains the internal system ID.';

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. REFRESH API VIEWS so PostgREST exposes the new columns
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE VIEW api.invoices WITH (security_invoker = on) AS
SELECT * FROM private.invoices;

CREATE OR REPLACE VIEW api.invoice_payments WITH (security_invoker = on) AS
SELECT * FROM private.invoice_payments;

-- ============================================================================
-- Section: email otp second factor
-- ============================================================================

-- Migration: Email OTP second factor (alternative login verification)
-- Adds an "Other way to verify" (email code) path that sits alongside the
-- mandatory TOTP factor. The SvelteKit server generates a 6-digit code and
-- stores only its SHA-256 hash; the DB never sees the plaintext code.
--
-- Security posture (mirrors `log_failed_login`):
--   * `private.email_otp_codes` lives behind RLS and is unreachable via PostgREST.
--   * Both RPCs are SECURITY INVOKER (run as service_role, which bypasses RLS) and
--     are granted to `service_role` exclusively; `authenticated`/`anon` get nothing.
--   * Codes are 5-minute, single-use, throttle issuance (60s) and cap at 5 attempts.

-- --- Table: one outstanding code per user at a time ---------------------------

CREATE TABLE IF NOT EXISTS private.email_otp_codes (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES private.user_profiles(user_id) ON DELETE CASCADE,
  code_hash   text        NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    integer     NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.email_otp_codes ENABLE ROW LEVEL SECURITY;

-- The RPCs run as service_role (SECURITY INVOKER); grant it the minimal table
-- privileges needed to issue + verify codes. authenticated/anon get nothing
-- (the deny-all RLS policy below is belt-and-suspenders).
GRANT SELECT, INSERT, UPDATE ON private.email_otp_codes TO service_role;

CREATE INDEX IF NOT EXISTS idx_email_otp_codes_user_created
  ON private.email_otp_codes (user_id, created_at DESC);

-- No direct client access: the table is reachable only through the
-- service_role-only RPCs below. An explicit deny-all policy keeps the
-- "policies on every table" invariant without ever permitting a row.
DROP POLICY IF EXISTS email_otp_codes_deny_all ON private.email_otp_codes;
CREATE POLICY email_otp_codes_deny_all ON private.email_otp_codes
  FOR ALL
  TO authenticated
  USING (false)
  WITH CHECK (false);

-- --- issue_email_otp ----------------------------------------------------------
-- Stores a fresh 64-hex SHA-256 hash with a 5-minute expiry. Invalidates any
-- prior outstanding code and refuses to issue more than once per 60 seconds.

CREATE OR REPLACE FUNCTION api.issue_email_otp(p_user_id uuid, p_code_hash text)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_recent bigint;
BEGIN
  SELECT count(*) INTO v_recent
  FROM private.email_otp_codes
  WHERE user_id = p_user_id
    AND created_at > now() - interval '60 seconds';

  IF v_recent > 0 THEN
    RAISE EXCEPTION 'EMAIL_OTP_RATE_LIMITED';
  END IF;

  UPDATE private.email_otp_codes
  SET consumed_at = now()
  WHERE user_id = p_user_id
    AND consumed_at IS NULL;

  INSERT INTO private.email_otp_codes (user_id, code_hash, expires_at)
  VALUES (p_user_id, LEFT(p_code_hash, 128), now() + interval '5 minutes');
END;
$$;

REVOKE ALL ON FUNCTION api.issue_email_otp(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.issue_email_otp(uuid, text) TO service_role;

-- --- verify_email_otp ---------------------------------------------------------
-- Compares the caller-supplied hash against the latest outstanding code. Each
-- call increments the attempt counter; the 5th failed attempt consumes the code.

CREATE OR REPLACE FUNCTION api.verify_email_otp(p_user_id uuid, p_code_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_attempts integer;
BEGIN
  SELECT id, attempts
    INTO v_id, v_attempts
  FROM private.email_otp_codes
  WHERE user_id = p_user_id
    AND consumed_at IS NULL
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN false;
  END IF;

  UPDATE private.email_otp_codes
  SET attempts = attempts + 1
  WHERE id = v_id;

  IF (SELECT code_hash FROM private.email_otp_codes WHERE id = v_id) = LEFT(p_code_hash, 128) THEN
    UPDATE private.email_otp_codes
    SET consumed_at = now()
    WHERE user_id = p_user_id
      AND consumed_at IS NULL;
    RETURN true;
  END IF;

  IF v_attempts + 1 >= 5 THEN
    UPDATE private.email_otp_codes
    SET consumed_at = now()
    WHERE id = v_id;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION api.verify_email_otp(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.verify_email_otp(uuid, text) TO service_role;

-- ============================================================================
-- Section: invoice number as primary
-- ============================================================================

-- Migration: Make invoice_number / receipt_number the user-entered "official"
-- document numbers, and remove the auto-generated system IDs entirely.
--
-- Prior state (20260818000001) kept two parallel numbers per record:
--   * invoice_number / receipt_number: auto-generated system IDs (INV-YYYY-...,
--     RCT-YYYY-...) via trg_generate_invoice_number / trg_generate_receipt_number.
--   * official_invoice_number / official_receipt_number: the real number the
--     staff member enters from the BIR booklet / payment portal.
--
-- Now the real number is the only number. Staff enter it directly into
-- invoice_number / receipt_number (required), so the generation triggers,
-- trigger functions, and sequences are no longer needed and are dropped.
-- invoice_number keeps its existing UNIQUE constraint (the app surfaces a
-- friendly "already exists" error on 23505). receipt_number was never unique
-- and stays that way (external systems own those series).
--
-- Any official numbers already recorded are copied into the primary columns
-- first so nothing is lost (only when the primary column is empty).

-- -----------------------------------------------------------------------------
-- 0. DROP the api views first: they SELECT * and would otherwise pin the
--    official_* columns, blocking the ALTER TABLE ... DROP COLUMN below.
-- -----------------------------------------------------------------------------

DROP VIEW IF EXISTS api.invoice_payments;
DROP VIEW IF EXISTS api.invoices;

-- -----------------------------------------------------------------------------
-- 1. BACKFILL: preserve any already-entered official numbers.
-- -----------------------------------------------------------------------------

UPDATE private.invoices
   SET invoice_number = official_invoice_number
 WHERE official_invoice_number IS NOT NULL
   AND official_invoice_number <> ''
   AND (invoice_number IS NULL OR invoice_number = '');

UPDATE private.invoice_payments
   SET receipt_number = official_receipt_number
 WHERE official_receipt_number IS NOT NULL
   AND official_receipt_number <> ''
   AND (receipt_number IS NULL OR receipt_number = '');

-- -----------------------------------------------------------------------------
-- 2. DROP the now-redundant official_* columns.
-- -----------------------------------------------------------------------------

ALTER TABLE private.invoices
  DROP COLUMN IF EXISTS official_invoice_number;

ALTER TABLE private.invoice_payments
  DROP COLUMN IF EXISTS official_receipt_number;

-- -----------------------------------------------------------------------------
-- 3. DROP the auto-numbering machinery (triggers -> functions -> sequences).
-- -----------------------------------------------------------------------------

DROP TRIGGER IF EXISTS trg_generate_invoice_number ON private.invoices;
DROP TRIGGER IF EXISTS trg_generate_receipt_number ON private.invoice_payments;

DROP FUNCTION IF EXISTS private.generate_invoice_number();
DROP FUNCTION IF EXISTS private.generate_receipt_number();

DROP SEQUENCE IF EXISTS private.invoice_number_seq;
DROP SEQUENCE IF EXISTS private.receipt_number_seq;

-- -----------------------------------------------------------------------------
-- 4. RECREATE the api views (without the dropped columns) and re-grant.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE VIEW api.invoices WITH (security_invoker = on) AS
SELECT * FROM private.invoices;

CREATE OR REPLACE VIEW api.invoice_payments WITH (security_invoker = on) AS
SELECT * FROM private.invoice_payments;

GRANT SELECT, INSERT, UPDATE ON api.invoices TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON api.invoice_payments TO authenticated, service_role;

-- ============================================================================
-- Section: user delete
-- ============================================================================

-- Migration: Permanent user deletion (archived accounts only).
--
-- Deleting a staff account must NOT erase the work that account did in the
-- system. The account's own data (profile, encryption keys, permission
-- grants, notification queue, 2FA codes) is removed via the existing
-- ON DELETE CASCADE chain from auth.users → user_profiles, while the rows
-- the user AUTHORED (files, ledger blocks, invoices, payments, tasks) survive.
--
-- Those five author columns are currently NOT NULL + ON DELETE RESTRICT, so a
-- hard delete would be blocked. This migration:
--   1. Adds a nullable "name snapshot" column to each, so attribution is
--      preserved even after the author's profile is gone.
--   2. Flips the five FKs to ON DELETE SET NULL (author id clears, name stays).
--   3. Adds a BEFORE DELETE trigger on user_profiles that stamps the deleted
--      user's display name onto any rows still pointing at them, before the
--      FK SET NULL action fires. This runs regardless of which path triggers
--      the delete (GoTrue cascade included).
--   4. Seeds a `users.delete` permission (System Admin + User Admin), distinct
--      from `users.archive` so the two are independently revocable.
--
-- NOTE: surfacing the new *_name columns in the files/invoice/task/payment
-- views is a separate, follow-up change.

-- -----------------------------------------------------------------------------
-- 1. Name snapshot columns
-- -----------------------------------------------------------------------------

ALTER TABLE private.file_metadata
  ADD COLUMN uploader_name text;

ALTER TABLE private.file_ledger
  ADD COLUMN uploader_name text;

ALTER TABLE private.application_tasks
  ADD COLUMN created_by_name text;

ALTER TABLE private.invoices
  ADD COLUMN created_by_name text;

ALTER TABLE private.invoice_payments
  ADD COLUMN recorded_by_name text;

-- -----------------------------------------------------------------------------
-- 2. Unblock deletion: RESTRICT -> SET NULL on the five author FKs
-- -----------------------------------------------------------------------------
-- The inline FKs were created without explicit names, so Postgres named them
-- <table>_<column>_fkey.

ALTER TABLE private.file_metadata
  DROP CONSTRAINT IF EXISTS file_metadata_uploader_id_fkey,
  ALTER COLUMN uploader_id DROP NOT NULL,
  ADD CONSTRAINT file_metadata_uploader_id_fkey
    FOREIGN KEY (uploader_id) REFERENCES private.user_profiles(user_id) ON DELETE SET NULL;

ALTER TABLE private.file_ledger
  DROP CONSTRAINT IF EXISTS file_ledger_uploader_id_fkey,
  ALTER COLUMN uploader_id DROP NOT NULL,
  ADD CONSTRAINT file_ledger_uploader_id_fkey
    FOREIGN KEY (uploader_id) REFERENCES private.user_profiles(user_id) ON DELETE SET NULL;

ALTER TABLE private.application_tasks
  DROP CONSTRAINT IF EXISTS application_tasks_created_by_fkey,
  ALTER COLUMN created_by DROP NOT NULL,
  ADD CONSTRAINT application_tasks_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES private.user_profiles(user_id) ON DELETE SET NULL;

ALTER TABLE private.invoices
  DROP CONSTRAINT IF EXISTS invoices_created_by_fkey,
  ALTER COLUMN created_by DROP NOT NULL,
  ADD CONSTRAINT invoices_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES private.user_profiles(user_id) ON DELETE SET NULL;

ALTER TABLE private.invoice_payments
  DROP CONSTRAINT IF EXISTS invoice_payments_recorded_by_fkey,
  ALTER COLUMN recorded_by DROP NOT NULL,
  ADD CONSTRAINT invoice_payments_recorded_by_fkey
    FOREIGN KEY (recorded_by) REFERENCES private.user_profiles(user_id) ON DELETE SET NULL;

-- -----------------------------------------------------------------------------
-- 3. Snapshot trigger
-- -----------------------------------------------------------------------------
-- SECURITY DEFINER + pinned search_path: the delete may originate from the
-- GoTrue cascade (service_role), but this must keep working under any caller.

CREATE FUNCTION private.snapshot_deleted_user_name()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text;
BEGIN
  v_name := nullif(
    btrim(concat_ws(
      ' ',
      nullif(btrim(OLD.first_name), ''),
      nullif(btrim(OLD.middle_name), ''),
      nullif(btrim(OLD.last_name), '')
    )),
    ''
  );

  IF v_name IS NULL THEN
    v_name := 'Deleted User';
  END IF;

  UPDATE private.file_metadata
     SET uploader_name = v_name
   WHERE uploader_id = OLD.user_id
     AND uploader_name IS NULL;

  UPDATE private.file_ledger
     SET uploader_name = v_name
   WHERE uploader_id = OLD.user_id
     AND uploader_name IS NULL;

  UPDATE private.application_tasks
     SET created_by_name = v_name
   WHERE created_by = OLD.user_id
     AND created_by_name IS NULL;

  UPDATE private.invoices
     SET created_by_name = v_name
   WHERE created_by = OLD.user_id
     AND created_by_name IS NULL;

  UPDATE private.invoice_payments
     SET recorded_by_name = v_name
   WHERE recorded_by = OLD.user_id
     AND recorded_by_name IS NULL;

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION private.snapshot_deleted_user_name() FROM PUBLIC, anon;

CREATE TRIGGER user_profiles_snapshot_deleted_name
  BEFORE DELETE ON private.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.snapshot_deleted_user_name();

-- -----------------------------------------------------------------------------
-- 4. users.delete permission
-- -----------------------------------------------------------------------------

INSERT INTO private.permissions (key, label, description, category, sort_order)
VALUES
  ('users.delete', 'Delete Users', 'Permanently delete archived user accounts.', 'Users', 704)
ON CONFLICT (key) DO NOTHING;

SELECT private._seed_role_perm('System Admin', 'users.delete');
SELECT private._seed_role_perm('User Admin', 'users.delete');

-- ============================================================================
-- Section: surface user snapshot names
-- ============================================================================

-- Migration: Surface user-deletion name snapshots in the api views.
--
-- Follow-up to 20260828000001_user_delete.sql: the five author-name snapshot
-- columns existed in the private tables but were never exposed through the
-- api.* views (three of which used SELECT *, which froze at CREATE time).
-- This rebuilds every affected view with the snapshot column included so
-- PostgREST returns it.  The views are still security_invoker, and the
-- grants are re-issued exactly as before.

-- -----------------------------------------------------------------------------
-- 1. api.file_metadata
-- -----------------------------------------------------------------------------

DROP VIEW IF EXISTS api.file_metadata;

CREATE VIEW api.file_metadata
  WITH (security_invoker = on) AS
  SELECT file_id, application_id, uploader_id, uploader_name, file_name,
         mime_type, size, storage_path, original_hash, encrypted_hash,
         file_nonce, current_version, category, is_archived, archived_at,
         created_at, updated_at
  FROM private.file_metadata
  WHERE is_archived = false;

GRANT SELECT ON api.file_metadata TO authenticated, service_role;
GRANT INSERT, UPDATE ON api.file_metadata TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. api.file_ledger
-- -----------------------------------------------------------------------------

DROP VIEW IF EXISTS api.file_ledger;

CREATE VIEW api.file_ledger
  WITH (security_invoker = on) AS
  SELECT block_id, file_id, sequence, previous_block, hash, uploader_id,
         uploader_name, timestamp_ms, file_hash, created_at
  FROM private.file_ledger;

GRANT SELECT ON api.file_ledger TO authenticated, service_role;
GRANT INSERT ON api.file_ledger TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. api.application_tasks
-- -----------------------------------------------------------------------------

DROP VIEW IF EXISTS api.application_tasks;

CREATE VIEW api.application_tasks
  WITH (security_invoker = on) AS
  SELECT task_id, application_id, title, description, is_completed,
         completed_by, completed_at, created_by, created_by_name,
         created_at, assigned_to, due_date
  FROM private.application_tasks;

GRANT SELECT ON api.application_tasks TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. api.invoices
-- -----------------------------------------------------------------------------

DROP VIEW IF EXISTS api.invoices;

CREATE VIEW api.invoices
  WITH (security_invoker = on) AS
  SELECT invoice_id, invoice_number, client_id, application_id, issue_date,
         due_date, status, notes, vatable_sales, vat_amount, vat_exempt_sales,
         zero_rated_sales, total_amount, amount_paid, ewt_amount, created_by,
         created_by_name, created_at, updated_at, official_invoice_number
  FROM private.invoices;

GRANT SELECT ON api.invoices TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. api.invoice_payments
-- -----------------------------------------------------------------------------

DROP VIEW IF EXISTS api.invoice_payments;

CREATE VIEW api.invoice_payments
  WITH (security_invoker = on) AS
  SELECT payment_id, invoice_id, receipt_number, amount, payment_date,
         payment_method, ewt_amount, ewt_rate, notes, proof_image_path,
         recorded_by, recorded_by_name, created_at, official_receipt_number
  FROM private.invoice_payments;

GRANT SELECT ON api.invoice_payments TO authenticated, service_role;

-- ============================================================================
-- Section: login lockout
-- ============================================================================

-- =============================================================================
-- Login Lockout & Audit Hardening
-- Replaces the in-memory Map + simple log_failed_login with:
--   1. DB-persisted attempt tracking (survives restarts / multi-instance)
--   2. Escalating lockout: 1m → 5m → 15m → 60m → 24h (never permanent)
--   3. Rolling 15-minute window (idle reset)
--   4. Enumeration-safe: known-account threshold = 5, unknown = 3
--   5. Audit-log write happens inside process_failed_login at threshold
--   6. Successful login clears all attempts via reset_login_attempts
-- =============================================================================

-- 1. ─── login_attempts table ──────────────────────────────────────────────────

CREATE TABLE private.login_attempts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text NOT NULL,
  ip_address      inet,
  is_known        boolean,                    -- NULL=unresolved, TRUE=exists in auth.users
  attempted_at    timestamptz NOT NULL DEFAULT now(),
  locked_until    timestamptz,                -- NULL = not locked
  lockout_tier    int NOT NULL DEFAULT 0      -- 0=no lockout, 1-5 escalation
);

CREATE INDEX idx_login_attempts_email_time
  ON private.login_attempts(email, attempted_at DESC);

ALTER TABLE private.login_attempts ENABLE ROW LEVEL SECURITY;

-- Deny-all RLS: accessed only via SECURITY INVOKER RPCs with service_role
CREATE POLICY login_attempts_deny_all ON private.login_attempts
  FOR ALL TO authenticated, anon
  USING (false);

GRANT SELECT, INSERT, UPDATE, DELETE ON private.login_attempts TO service_role;
-- 2. ─── pre_check_login_lockout ──────────────────────────────────────────────
-- Lightweight read: returns lockout status with NO side effects.
-- Called BEFORE signInWithPassword to avoid hammering Supabase Auth.

CREATE FUNCTION api.pre_check_login_lockout(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_locked boolean := false;
  v_locked_until timestamptz;
  v_lockout_tier int;
BEGIN
  SELECT la.locked_until, la.lockout_tier
  INTO v_locked_until, v_lockout_tier
  FROM private.login_attempts la
  WHERE la.email = p_email
    AND la.locked_until > now()
  ORDER BY la.locked_until DESC
  LIMIT 1;

  v_locked := v_locked_until IS NOT NULL;

  RETURN jsonb_build_object(
    'locked', v_locked,
    'locked_until', v_locked_until,
    'lockout_tier', COALESCE(v_lockout_tier, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION api.pre_check_login_lockout(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.pre_check_login_lockout(text) TO service_role;
-- 3. ─── process_failed_login ─────────────────────────────────────────────────
-- Called AFTER a failed signInWithPassword.
--  - Inserts a row into private.login_attempts
--  - Checks if account exists in auth.users → sets is_known
--  - Counts recent (15-min window) attempts per email
--  - If threshold reached (5 known / 3 unknown), applies escalating lockout
--    and writes to private.audit_logs
--  - Returns JSON with full status

CREATE FUNCTION api.process_failed_login(p_email text, p_ip_address text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_count int;
  v_is_locked boolean := false;
  v_locked_until timestamptz;
  v_lockout_tier int := 0;
  v_is_known boolean := false;
  v_actor_id uuid;
  v_actor_name text;
  v_details text;
  v_threshold int;
  v_email text := LEFT(p_email, 254);
  v_ip inet;
BEGIN
  -- Parse IP safely (invalid input → NULL)
  BEGIN
    IF p_ip_address IS NOT NULL AND p_ip_address <> '' THEN
      v_ip := LEFT(p_ip_address, 45)::inet;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_ip := NULL;
  END;

  -- Check if account exists in auth.users (used ONLY internally, never exposed)
  SELECT au.id INTO v_actor_id
  FROM auth.users au
  WHERE au.email = v_email
  LIMIT 1;

  v_is_known := v_actor_id IS NOT NULL;
  v_threshold := CASE WHEN v_is_known THEN 5 ELSE 3 END;

  -- Insert this failed attempt
  INSERT INTO private.login_attempts (email, ip_address, is_known)
  VALUES (v_email, v_ip, v_is_known);

  -- Count attempts in the rolling 15-minute window (exclude locked-out rows)
  SELECT count(*) INTO v_count
  FROM private.login_attempts la
  WHERE la.email = v_email
    AND la.attempted_at > now() - interval '15 minutes'
    AND (la.locked_until IS NULL OR la.locked_until <= now());

  -- Check if threshold is reached
  IF v_count >= v_threshold THEN
    -- Determine escalation tier from previous lockouts
    SELECT COALESCE(MAX(la.lockout_tier), 0) + 1 INTO v_lockout_tier
    FROM private.login_attempts la
    WHERE la.email = v_email
      AND la.locked_until IS NOT NULL;

    IF v_lockout_tier > 5 THEN
      v_lockout_tier := 5;
    END IF;

    -- Escalating durations: 1m → 5m → 15m → 60m → 24h
    v_locked_until := CASE v_lockout_tier
      WHEN 1 THEN now() + interval '1 minute'
      WHEN 2 THEN now() + interval '5 minutes'
      WHEN 3 THEN now() + interval '15 minutes'
      WHEN 4 THEN now() + interval '60 minutes'
      WHEN 5 THEN now() + interval '24 hours'
    END;

    v_is_locked := true;

    -- Stamp the most recent attempt row with lockout metadata
    UPDATE private.login_attempts la
    SET locked_until = v_locked_until, lockout_tier = v_lockout_tier
    WHERE la.id = (
      SELECT la2.id FROM private.login_attempts la2
      WHERE la2.email = v_email
      ORDER BY la2.attempted_at DESC
      LIMIT 1
    );

    -- ── Build audit log entry ─────────────────────────────────────────────
    IF v_is_known THEN
      SELECT TRIM(
        COALESCE(LEFT(up.first_name, 1) || '. ', '') ||
        COALESCE(LEFT(up.middle_name, 1) || '. ', '') ||
        COALESCE(up.last_name, '')
      )
      INTO v_actor_name
      FROM private.user_profiles up
      WHERE up.user_id = v_actor_id;

      v_details := v_actor_name || ' Failed Login '
        || v_threshold || ' times (tier ' || v_lockout_tier || ')';
    ELSE
      v_details := 'Unknown Account tried to Login '
        || v_threshold || ' times';
    END IF;

    INSERT INTO private.audit_logs (actor_id, details, severity_level, ip_address, event_type)
    VALUES (v_actor_id, v_details, 'warning', v_ip, 'Failed Login');
  END IF;

  RETURN jsonb_build_object(
    'locked', v_is_locked,
    'is_known', v_is_known,
    'attempt_count', v_count,
    'lockout_tier', v_lockout_tier,
    'locked_until', v_locked_until
  );
END;
$$;

REVOKE ALL ON FUNCTION api.process_failed_login(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.process_failed_login(text, text) TO service_role;

-- 4. ─── reset_login_attempts ─────────────────────────────────────────────────
-- Called on successful login. Clears ALL attempt history and lockout state.

CREATE FUNCTION api.reset_login_attempts(p_email text)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM private.login_attempts WHERE email = p_email;
END;
$$;

REVOKE ALL ON FUNCTION api.reset_login_attempts(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.reset_login_attempts(text) TO service_role;

-- 5. ─── Drop old log_failed_login (replaced by process_failed_login) ──────────
DROP FUNCTION IF EXISTS api.log_failed_login(text, text);

-- ============================================================================
-- Section: client report rpc
-- ============================================================================

-- Migration: Individual Client Report RPC
-- Adds a fourth two-tier report RPC powering the /reports "Client Report" view:
--   api.get_report_client(p_client_id, p_from, p_to) → single-client portfolio
--   aggregates (profile + filings + billing + deadlines) scoped to one client.
--
-- Follows the same hardened pattern as 20260804000005:
--   * private.get_report_client_impl (SECURITY DEFINER, SET search_path = '',
--     fully qualified refs) with internal permission guards
--   * api.get_report_client (SECURITY INVOKER wrapper, SET search_path = ''),
--     the only REST surface
--   * Aggregates + bounded summary lists only; no raw cross-module rows leak.
--   * Guards: reports.view AND clients.view (the entry point is the client
--     detail page, which already requires clients.view; this prevents a pure
--     reports.view holder from reading application-level detail).
--   * REVOKE ALL FROM PUBLIC/anon; GRANT EXECUTE to authenticated.

CREATE OR REPLACE FUNCTION private.get_report_client_impl(p_client_id uuid, p_from date, p_to date)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_company json;
  v_client json;
  v_total_filings integer;
  v_total_fees numeric(14, 2);
  v_by_type json;
  v_by_status json;
  v_total_invoiced numeric(14, 2);
  v_invoice_count integer;
  v_total_paid numeric(14, 2);
  v_outstanding numeric(14, 2);
  v_deadlines json;
  v_trend json;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL OR NOT private.has_permission(v_caller_id, 'reports.view') THEN
    RAISE EXCEPTION 'Access denied: missing reports.view permission';
  END IF;
  IF NOT private.has_permission(v_caller_id, 'clients.view') THEN
    RAISE EXCEPTION 'Access denied: missing clients.view permission';
  END IF;

  IF p_client_id IS NULL THEN
    RAISE EXCEPTION 'Invalid client id';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'Invalid date range';
  END IF;
  IF (p_to - p_from) > 1862 THEN
    RAISE EXCEPTION 'Date range too large (max ~5 years)';
  END IF;

  -- Company header (singleton settings row; used for report header/footer)
  SELECT json_build_object(
    'company_name', s.company_name,
    'contact_info', s.contact_info,
    'registered_address', s.registered_address
  ) INTO v_company
  FROM private.company_settings s
  ORDER BY s.id
  LIMIT 1;

  -- Client profile header (the report's subject)
  SELECT json_build_object(
    'client_id', c.client_id,
    'is_individual', c.is_individual,
    'first_name', c.first_name,
    'middle_name', c.middle_name,
    'last_name', c.last_name,
    'email', c.email,
    'mobile_number', c.mobile_number,
    'nationality', c.nationality,
    'company_name', c.company_name,
    'tin', c.tin,
    'business_style', c.business_style,
    'registered_address', c.registered_address,
    'created_at', c.created_at
  ) INTO v_client
  FROM private.client_profiles c
  WHERE c.client_id = p_client_id;

  IF v_client IS NULL THEN
    RAISE EXCEPTION 'Client not found';
  END IF;
  -- Current period filings grouped by IP type
  SELECT coalesce(
    json_agg(
      json_build_object('name', x.name, 'filings', x.filings)
      ORDER BY x.filings DESC, x.name
    ),
    '[]'::json
  ) INTO v_by_type
  FROM (
    SELECT coalesce(t.name, 'Uncategorized') AS name, count(*)::integer AS filings
    FROM private.ip_applications a
    LEFT JOIN private.type_of_invention t ON t.id = a.type_of_invention_id
    WHERE a.client_id = p_client_id
      AND a.filling_date >= p_from AND a.filling_date <= p_to
    GROUP BY t.name
  ) x;

  -- Current period filings grouped by pipeline status
  SELECT coalesce(
    json_agg(
      json_build_object('status', x.status, 'count', x.count)
      ORDER BY x.count DESC, x.status
    ),
    '[]'::json
  ) INTO v_by_status
  FROM (
    SELECT a.status::text AS status, count(*)::integer AS count
    FROM private.ip_applications a
    WHERE a.client_id = p_client_id
      AND a.filling_date >= p_from AND a.filling_date <= p_to
    GROUP BY a.status
  ) x;

  -- Total filings + fees for the period
  SELECT count(*)::integer, coalesce(sum(a.fees), 0)::numeric(14, 2)
  INTO v_total_filings, v_total_fees
  FROM private.ip_applications a
  WHERE a.client_id = p_client_id
    AND a.filling_date >= p_from AND a.filling_date <= p_to;

  -- Billing: total invoiced + invoice count for the period
  SELECT coalesce(sum(i.total_amount), 0)::numeric(14, 2), count(*)::integer
  INTO v_total_invoiced, v_invoice_count
  FROM private.invoices i
  WHERE i.client_id = p_client_id
    AND i.issue_date >= p_from AND i.issue_date <= p_to;

  -- Billing: payments received in the period (joined through invoices)
  SELECT coalesce(sum(p.amount), 0)::numeric(14, 2)
  INTO v_total_paid
  FROM private.invoice_payments p
  JOIN private.invoices i ON i.invoice_id = p.invoice_id
  WHERE i.client_id = p_client_id
    AND p.payment_date >= p_from AND p.payment_date <= p_to;

  -- Outstanding balance: open receivables (net of payments + EWT), all-time.
  -- Draft/Cancelled/Void are excluded and only positive balances count.
  SELECT coalesce(sum(i.total_amount - i.amount_paid - i.ewt_amount), 0)::numeric(14, 2)
  INTO v_outstanding
  FROM private.invoices i
  WHERE i.client_id = p_client_id
    AND i.status NOT IN ('Draft', 'Paid', 'Cancelled', 'Void')
    AND (i.total_amount - i.amount_paid - i.ewt_amount) > 0;

  -- Deadlines falling within the period (bounded summary list)
  SELECT coalesce(
    json_agg(
      json_build_object(
        'application_id', x.application_id,
        'application_number', x.application_number,
        'title_of_invention', x.title_of_invention,
        'type_of_invention', x.type_name,
        'status', x.status,
        'deadline', x.deadline
      )
      ORDER BY x.deadline, x.title_of_invention
    ),
    '[]'::json
  ) INTO v_deadlines
  FROM (
    SELECT a.application_id,
           a.application_number,
           a.title_of_invention,
           coalesce(t.name, 'Uncategorized') AS type_name,
           a.status::text AS status,
           a.deadline::text AS deadline
    FROM private.ip_applications a
    LEFT JOIN private.type_of_invention t ON t.id = a.type_of_invention_id
    WHERE a.client_id = p_client_id
      AND a.deadline >= p_from AND a.deadline <= p_to
    ORDER BY a.deadline, a.title_of_invention
    LIMIT 50
  ) x;

  -- 6-month filing trend, anchored at the month containing p_to
  WITH months AS (
    SELECT generate_series(
      date_trunc('month', p_to)::date - interval '5 months',
      date_trunc('month', p_to)::date,
      interval '1 month'
    )::date AS month_start
  ),
  counts AS (
    SELECT date_trunc('month', a.filling_date)::date AS month_start, count(*)::integer AS filings
    FROM private.ip_applications a
    WHERE a.client_id = p_client_id
      AND a.filling_date >= (date_trunc('month', p_to)::date - interval '5 months')
      AND a.filling_date <= p_to
    GROUP BY 1
  )
  SELECT coalesce(
    json_agg(
      json_build_object('month', m.month_start, 'filings', coalesce(c.filings, 0))
      ORDER BY m.month_start
    ),
    '[]'::json
  ) INTO v_trend
  FROM months m
  LEFT JOIN counts c USING (month_start);

  RETURN json_build_object(
    'company', v_company,
    'client', v_client,
    'range', json_build_object('from', p_from, 'to', p_to),
    'current', json_build_object(
      'total_filings', v_total_filings,
      'total_fees', v_total_fees,
      'by_type', v_by_type,
      'by_status', v_by_status
    ),
    'billing', json_build_object(
      'total_invoiced', v_total_invoiced,
      'total_paid', v_total_paid,
      'outstanding_balance', v_outstanding,
      'invoice_count', v_invoice_count
    ),
    'deadlines', v_deadlines,
    'trend', v_trend
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_report_client_impl(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_report_client_impl(uuid, date, date) TO authenticated;

CREATE OR REPLACE FUNCTION api.get_report_client(p_client_id uuid, p_from date, p_to date)
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_report_client_impl(p_client_id, p_from, p_to);
$$;

REVOKE ALL ON FUNCTION api.get_report_client(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_report_client(uuid, date, date) TO authenticated;

-- ============================================================================
-- Section: root account foundation
-- ============================================================================

-- Migration: Root account foundation — System Admin immunity + Root marker.
--
-- Delivers RC-1 (D9/I10): nobody below Root can demote, archive, or delete a
-- System Admin, plus the `private.root_accounts` marker the Root exception
-- needs. Root itself is bootstrapped in RC-4; until then the immunity rule
-- means NO ONE can demote/archive/delete a System Admin (promotion to System
-- Admin is unchanged).
--
-- Design notes:
--   * The marker is a singleton (partial unique index on a constant) so a
--     second row is impossible for ANY writer, service_role included.
--   * RLS SELECT is self-only (`user_id = auth.uid()`), doubling as the
--     server-side is-root oracle ("row exists => caller is Root").
--   * No INSERT/UPDATE/DELETE policies for `authenticated` — the marker is
--     written only by the RC-4 bootstrap runbook via service_role.
--   * System Admin immunity triggers exempt service_role / GoTrue contexts
--     (auth.uid() is NULL) because they cannot be distinguished server-side;
--     the hard-delete guard lives in the app action instead.

-- ─── 1. Root marker table ────────────────────────────────────────────────────

CREATE TABLE private.root_accounts (
  user_id    uuid        PRIMARY KEY REFERENCES private.user_profiles(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.root_accounts ENABLE ROW LEVEL SECURITY;

-- Singleton guard: a second insert is impossible for ANY writer.
CREATE UNIQUE INDEX root_accounts_singleton ON private.root_accounts ((true));

-- Self-only SELECT doubles as the is-root oracle. No write policies: the
-- marker is immutable to app callers and set only by the runbook (service_role).
CREATE POLICY "root_accounts_select" ON private.root_accounts
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Table-level grant so api.is_root() (SECURITY INVOKER) can run the self-only
-- SELECT on the caller's behalf; RLS still constrains it to the caller's row.
GRANT SELECT ON TABLE private.root_accounts TO authenticated;

-- ─── 2. is-root oracle RPC ───────────────────────────────────────────────────
-- True only for the signed-in Root (RLS self-only). Fail-closed for
-- service_role / a missing JWT (auth.uid() is NULL there).

CREATE FUNCTION api.is_root()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.root_accounts
    WHERE user_id = (SELECT auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION api.is_root() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.is_root() TO authenticated, service_role;

-- ─── 3. Governance guard triggers ────────────────────────────────────────────
-- Root immutability: the Root row itself can never be demoted or archived,
-- and the marker row can never be deleted.
-- System Admin immunity: an authenticated non-Root session can never demote,
-- archive, or delete a System Admin.

-- Does the current session belong to Root?
CREATE FUNCTION private.is_current_session_root()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.root_accounts
    WHERE user_id = (SELECT auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION private.is_current_session_root() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_current_session_root() TO authenticated;

-- BEFORE UPDATE: reject demote/archive of the Root row (any caller), and
-- demote/archive of a System Admin by an authenticated non-Root session.
CREATE FUNCTION private.guard_user_governance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_demote  boolean := (OLD.role = 'System Admin' AND NEW.role <> 'System Admin');
  v_archive boolean := (OLD.is_active = true AND NEW.is_active = false);
BEGIN
  -- Root row is immutable: never demote or archive the Root account.
  IF EXISTS (SELECT 1 FROM private.root_accounts WHERE user_id = NEW.user_id) THEN
    IF v_demote OR v_archive THEN
      RAISE EXCEPTION 'The Root account cannot be demoted or archived.';
    END IF;
  END IF;

  -- System Admin immunity: only Root may demote/archive a System Admin.
  IF OLD.role = 'System Admin' AND (v_demote OR v_archive) THEN
    IF (SELECT auth.uid()) IS NOT NULL
       AND NOT private.is_current_session_root() THEN
      RAISE EXCEPTION 'Only the Root account can demote or archive a System Admin.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_user_governance() FROM PUBLIC, anon;

CREATE TRIGGER user_profiles_guard_governance
  BEFORE UPDATE ON private.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_user_governance();

-- BEFORE DELETE: reject deleting a System Admin profile by an authenticated
-- non-Root session. (Authenticated callers have no DELETE policy on
-- user_profiles today; this is defense-in-depth for any future delete path
-- that is not the GoTrue service-role cascade, where auth.uid() is NULL.)
CREATE FUNCTION private.guard_system_admin_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.role = 'System Admin' THEN
    IF (SELECT auth.uid()) IS NOT NULL
       AND NOT private.is_current_session_root() THEN
      RAISE EXCEPTION 'Only the Root account can delete a System Admin.';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_system_admin_delete() FROM PUBLIC, anon;

CREATE TRIGGER user_profiles_guard_system_admin_delete
  BEFORE DELETE ON private.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_system_admin_delete();

-- BEFORE DELETE on the marker itself: the Root marker row is immutable.
CREATE FUNCTION private.guard_root_account_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'The Root account marker cannot be deleted.';
END;
$$;

REVOKE ALL ON FUNCTION private.guard_root_account_delete() FROM PUBLIC, anon;

CREATE TRIGGER root_accounts_guard_delete
  BEFORE DELETE ON private.root_accounts
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_root_account_delete();

-- ============================================================================
-- Section: root account invisible
-- ============================================================================

-- Migration: Root account invisibility — hide Root on read paths.
--
-- Delivers RC-2 (D7). Two read paths are made Root-invisible so no staff
-- member ever sees the Root authority as a directory row or a profile page:
--
--   1. `private.list_users_impl` — the `/users` directory RPC now drops the
--      Root row, so `api.list_users` (and everything built on it: the /users
--      table, global search) never lists Root. The NOT EXISTS filter is part
--      of the query itself (not RLS), so it applies to EVERY caller —
--      service_role included — matching D7's "directory RPC itself never
--      returns Root".
--
--   2. `private.get_user_profile_detail_impl` — the profile detail RPC now
--      returns NULL when the target is Root unless the caller IS Root
--      (auth.uid() = target). The existing "target missing -> NULL" + the
--      /users/[id] layout "no target -> 404" path then bounce a direct URL to
--      Root's profile for everyone else, with no existence leak either way.
--
-- Root still works as an ordinary System Admin everywhere else (key
-- directory, timeline assignee picker, team/task assignment). D7 hides Root
-- from the GOVERNANCE directory (/users) and its profile surface, NOT from
-- the operational pickers Root must stay in to receive shares/assignments.
--
-- Grants are preserved: `CREATE OR REPLACE FUNCTION` keeps the existing
-- REVOKE/GRANT from 20260803000001 / 20260804000002.

-- ─── 1. Root excluded from the /users directory RPC ─────────────────────────

CREATE OR REPLACE FUNCTION private.list_users_impl()
RETURNS TABLE (
  user_id        uuid,
  role           text,
  first_name     text,
  middle_name    text,
  last_name      text,
  is_active      boolean,
  contact_number text,
  address        text,
  created_at     timestamptz,
  email          text,
  has_secret     boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'users.view') THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    up.user_id,
    up.role,
    up.first_name,
    up.middle_name,
    up.last_name,
    up.is_active,
    up.contact_number,
    up.address,
    up.created_at,
    au.email::text,
    (us.recovery_confirmed_at IS NOT NULL) AS has_secret
  FROM private.user_profiles up
  JOIN auth.users au ON au.id = up.user_id
  LEFT JOIN private.user_secret us ON us.user_id = up.user_id
  WHERE NOT EXISTS (
    SELECT 1 FROM private.root_accounts ra WHERE ra.user_id = up.user_id
  )
  ORDER BY up.created_at DESC;
END;
$$;

-- ─── 2. Root hidden from the profile detail RPC (D7) ─────────────────────────

CREATE OR REPLACE FUNCTION private.get_user_profile_detail_impl(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile  private.user_profiles%ROWTYPE;
  v_email    text;
  v_has_secret boolean;
  v_is_system_admin boolean;
  v_permissions jsonb;
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'users.view') THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_profile
  FROM private.user_profiles
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Invisible Root (D7): deny Root's profile to everyone except Root itself.
  -- service_role carries no auth.uid(), so it is denied too — no directory
  -- RPC ever reveals Root. Returning NULL matches the "not found" shape.
  IF EXISTS (SELECT 1 FROM private.root_accounts ra WHERE ra.user_id = p_user_id) THEN
    IF (SELECT auth.uid()) IS DISTINCT FROM p_user_id THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT au.email::text INTO v_email
  FROM auth.users au
  WHERE au.id = p_user_id;

  SELECT (us.recovery_confirmed_at IS NOT NULL) INTO v_has_secret
  FROM private.user_secret us
  WHERE us.user_id = p_user_id;

  v_is_system_admin := v_profile.role = 'System Admin';
  v_has_secret := COALESCE(v_has_secret, false);

  WITH effective AS (
    SELECT
      p.key,
      p.label,
      p.category,
      p.sort_order,
      CASE
        WHEN v_is_system_admin THEN 'system'
        WHEN EXISTS (
          SELECT 1 FROM private.role_permissions rp
          WHERE rp.role = v_profile.role AND rp.permission_id = p.permission_id
        ) THEN 'role'
        ELSE 'override'
      END AS source
    FROM private.permissions p
    WHERE v_is_system_admin
       OR private.has_permission(p_user_id, p.key)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'key', key,
        'label', label,
        'category', category,
        'source', source
      )
      ORDER BY sort_order
    ),
    '[]'::jsonb
  ) INTO v_permissions
  FROM effective;

  RETURN jsonb_build_object(
    'user_id',               v_profile.user_id,
    'role',                  v_profile.role,
    'first_name',            v_profile.first_name,
    'middle_name',           v_profile.middle_name,
    'last_name',             v_profile.last_name,
    'is_active',             v_profile.is_active,
    'contact_number',        v_profile.contact_number,
    'address',               v_profile.address,
    'created_at',            v_profile.created_at,
    'email',                 v_email,
    'has_secret',            v_has_secret,
    'effective_permissions', v_permissions
  );
END;
$$;

-- ============================================================================
-- Section: root account bootstrap
-- ============================================================================

-- Migration: Root account bootstrap — service-role-only write path (RC-4).
--
-- Delivers the DB half of RC-4 (I7 inert guard): the one-time handover runbook
-- (scripts/bootstrap-root.mjs) must create the singleton `private.root_accounts`
-- marker WITHOUT exposing that table to the Data API. `private` is unreachable
-- via PostgREST by design, and a plain `api` view would break D7 (Root
-- invisibility) by letting staff read the marker. So the marker write is a
-- service-role-only RPC pair:
--
--   * api.is_root_bootstrapped()  — inert-guard read (marker exists = Root live).
--   * api.bootstrap_root(...)     — atomic count guard + marker INSERT + the
--                                   `Root Bootstrap` / `Root Bootstrap Attempt
--                                   Blocked` audit entries (NULL actor).
--
-- The SECURITY DEFINER impl bodies write `private.root_accounts` and
-- `private.audit_logs` directly (postgres owns both tables, bypassing RLS);
-- the `api` wrappers are SECURITY INVOKER and granted to service_role ONLY
-- (REVOKE from PUBLIC / anon / authenticated), so no signed-in staff can
-- observe or invoke the bootstrap path (D7 preserved).

-- ─── 1. Inert read guard (impl) ──────────────────────────────────────────────

CREATE FUNCTION private.is_root_bootstrapped_impl()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM private.root_accounts);
$$;

REVOKE ALL ON FUNCTION private.is_root_bootstrapped_impl() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_root_bootstrapped_impl() TO service_role;

-- ─── 2. Atomic bootstrap (impl) — count guard + marker INSERT + audit ────────

CREATE FUNCTION private.bootstrap_root_impl(p_user_id uuid, p_email text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- I7: inert bootstrap — a second run is refused and audited, never replayed.
  -- The singleton index would reject the INSERT anyway; this gives a clean,
  -- audited refusal instead of a raw unique-violation.
  IF EXISTS (SELECT 1 FROM private.root_accounts) THEN
    INSERT INTO private.audit_logs (actor_id, details, severity_level, event_type)
    VALUES (
      NULL,
      'Root bootstrap attempt blocked: a Root account already exists (email ' || COALESCE(p_email, 'unknown') || ').',
      'warning',
      'Root Bootstrap Attempt Blocked'
    );
    RETURN false;
  END IF;

  INSERT INTO private.root_accounts (user_id) VALUES (p_user_id);

  INSERT INTO private.audit_logs (actor_id, details, severity_level, event_type)
  VALUES (
    NULL,
    'Root account bootstrapped (email ' || COALESCE(p_email, 'unknown') || '). Credentials and TOTP are set by Root via the normal invite/setup flows.',
    'danger',
    'Root Bootstrap'
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION private.bootstrap_root_impl(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.bootstrap_root_impl(uuid, text) TO service_role;

-- ─── 3. API wrappers (service_role only) ─────────────────────────────────────

CREATE FUNCTION api.is_root_bootstrapped()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT private.is_root_bootstrapped_impl();
$$;

REVOKE ALL ON FUNCTION api.is_root_bootstrapped() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.is_root_bootstrapped() TO service_role;

CREATE FUNCTION api.bootstrap_root(p_user_id uuid, p_email text)
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT private.bootstrap_root_impl(p_user_id, p_email);
$$;

REVOKE ALL ON FUNCTION api.bootstrap_root(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION api.bootstrap_root(uuid, text) TO service_role;

-- ============================================================================
-- Section: audit log filter options
-- ============================================================================

-- Migration: audit-log filter option sources.
--
-- The /audit-logs filter panel needs two vocabularies only the trail itself
-- can answer:
--   1. the event categories present in the trail (with frequency counts), and
--   2. the actors present in the trail (for the Actor picker).
--
-- Neither is served from `api.list_users`: that directory is gated on
-- `users.view`, so an audit-only role could not call it, and handing the full
-- staff list to anyone holding `audit_logs.view` would be a directory leak.
-- These read `private.audit_logs` (+ `private.user_profiles` for names) and
-- are themselves gated on `audit_logs.view`.
--
-- Two-tier pattern (private SECURITY DEFINER impl + api SECURITY INVOKER
-- wrapper) keeps Supabase Security Advisor lint 0029 at zero: the impl lives
-- in `private`, which is not exposed to the Data API. RLS is bypassed inside
-- the DEFINER impl, hence the explicit `has_permission()` guard.
--
-- Note: Root is intentionally NOT excluded from the actor list. Root's
-- actions are the one deliberate, visible trace in the audit trail
--.

-- ─── api.list_audit_event_types() ────────────────────────────────────────────

CREATE FUNCTION private.list_audit_event_types_impl()
RETURNS TABLE (
  event_type  text,
  event_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT l.event_type, count(*) AS event_count
  FROM private.audit_logs l
  WHERE private.has_permission((SELECT auth.uid()), 'audit_logs.view')
  GROUP BY l.event_type
  ORDER BY event_count DESC, l.event_type ASC;
$$;

REVOKE ALL ON FUNCTION private.list_audit_event_types_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_audit_event_types_impl() TO authenticated;

CREATE FUNCTION api.list_audit_event_types()
RETURNS TABLE (
  event_type  text,
  event_count bigint
)
LANGUAGE sql
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT * FROM private.list_audit_event_types_impl();
$$;

REVOKE ALL ON FUNCTION api.list_audit_event_types() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_audit_event_types() TO authenticated;

-- ─── api.list_audit_actors() ─────────────────────────────────────────────────

CREATE FUNCTION private.list_audit_actors_impl()
RETURNS TABLE (
  actor_id  uuid,
  full_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT
         l.actor_id,
         trim(
           COALESCE(LEFT(up.first_name, 1) || '. ', '') ||
           COALESCE(LEFT(up.middle_name, 1) || '. ', '') ||
           COALESCE(up.last_name, '')
         ) AS full_name
  FROM private.audit_logs l
  JOIN private.user_profiles up ON up.user_id = l.actor_id
  WHERE l.actor_id IS NOT NULL
    AND private.has_permission((SELECT auth.uid()), 'audit_logs.view')
  ORDER BY full_name ASC;
$$;

REVOKE ALL ON FUNCTION private.list_audit_actors_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_audit_actors_impl() TO authenticated;

CREATE FUNCTION api.list_audit_actors()
RETURNS TABLE (
  actor_id  uuid,
  full_name text
)
LANGUAGE sql
SECURITY INVOKER
SET search_path = private, public
AS $$
  SELECT * FROM private.list_audit_actors_impl();
$$;

REVOKE ALL ON FUNCTION api.list_audit_actors() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_audit_actors() TO authenticated;

-- ============================================================================
-- Section: pin api function search path
-- ============================================================================

-- Migration: Pin search_path on the last three api.* functions (advisor lint 0011)
-- Applied 2026-09-18
--
-- Supabase Security Advisor (lint 0011 function_search_path_mutable) flagged
-- three functions in the REST-exposed `api` schema as having a role-mutable
-- search_path:
--   1. api.get_audit_log_stats
--   2. api.get_dashboard_application_stats
--   3. api.get_dashboard_revenue_stats
--
-- All three are SECURITY INVOKER, so an attacker-controlled caller search_path
-- could have changed which objects their unqualified names resolved to. Every
-- object referenced in their bodies is already fully qualified, so pinning
-- `SET search_path = ''` is behaviour-preserving. Same remedy as
-- 20260804000006_reports_wrapper_search_path.sql (lint 0011 on the reports
-- wrappers).
--
-- Why each one was mutable:
--   * the two dashboard wrappers were created in 20260801000002 without a
--     SET clause (only their private.*_impl halves were pinned);
--   * api.get_audit_log_stats was created directly against the database when
--     the /audit-logs module shipped and was never captured in a migration.
--     This file therefore also reconciles that drift — the full definition is
--     reproduced from the live catalog so a from-scratch rebuild no longer
--     loses the RPC the /audit-logs stat cards depend on.
--
-- api.get_audit_log_stats stays SECURITY INVOKER on purpose: its counts read
-- `api.audit_logs` (a SECURITY INVOKER view), so private.audit_logs RLS remains
-- the enforcement layer — holders of `audit_logs.view` see the whole trail,
-- everyone else only their own actor_id rows (policy `audit_logs_select_own`).
-- No explicit has_permission() guard is needed here, unlike the audit-log
-- filter RPCs in 20260917000004, whose impls are SECURITY DEFINER and thus
-- bypass RLS.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. api.get_audit_log_stats() — /audit-logs stat cards (24h window)
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION api.get_audit_log_stats()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT json_build_object(
    'total_events', (
      SELECT COUNT(*)
      FROM api.audit_logs
      WHERE timestamp >= NOW() - INTERVAL '24 hours'
    ),
    'security_alerts', (
      SELECT COUNT(*)
      FROM api.audit_logs
      WHERE severity_level = 'danger'
        AND timestamp >= NOW() - INTERVAL '24 hours'
    ),
    'system_warnings', (
      SELECT COUNT(*)
      FROM api.audit_logs
      WHERE severity_level = 'warning'
        AND timestamp >= NOW() - INTERVAL '24 hours'
    ),
    'verified_hashes', (
      SELECT COUNT(*)
      FROM api.audit_logs
      WHERE severity_level = 'notice'
        AND timestamp >= NOW() - INTERVAL '24 hours'
    )
  );
$$;

-- This one still carried PUBLIC EXECUTE from its out-of-band creation; revoke
-- it so the grant surface matches every other api.* RPC (rule #4).
REVOKE ALL ON FUNCTION api.get_audit_log_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_audit_log_stats() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. api.get_dashboard_application_stats() — dashboard application metrics
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION api.get_dashboard_application_stats()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_dashboard_application_stats_impl();
$$;

REVOKE ALL ON FUNCTION api.get_dashboard_application_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_dashboard_application_stats() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 3. api.get_dashboard_revenue_stats() — dashboard revenue metrics
-- ══════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION api.get_dashboard_revenue_stats()
RETURNS json
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.get_dashboard_revenue_stats_impl();
$$;

REVOKE ALL ON FUNCTION api.get_dashboard_revenue_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.get_dashboard_revenue_stats() TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- Post-flight: pg_proc.proconfig for each of the three must read
--   {search_path=}
-- and Security Advisor must report zero function_search_path_mutable findings.
-- ═════════════════════════════════════════════════════════════════════════════

-- ============================================================================
-- Section: user status rpc and audit actor names
-- ============================================================================

-- Migration: user status write path + audit actor display names.
-- Applied 2026-09-18
--
-- Two defects surfaced by the first live Root session. Both trace back to the
-- same architectural trap: `api.user_profiles` is a security-invoker view whose
-- definition filters `WHERE is_active = true`.
--
-- 1. Restoring an archived account silently did nothing. The `/users` and
--    `/users/[id]` `setUserStatus` actions wrote `is_active` through that view.
--    An automatically-updatable view only ever updates rows VISIBLE through it
--    (the view's WHERE clause filters the UPDATE, exactly as it filters a
--    SELECT). Archiving worked because the target was still active — and so
--    visible — at write time; restoring targeted a row the view does not
--    expose, so the UPDATE matched zero rows. PostgREST reports an empty result
--    as success (not an error), so the action wrote a `Restored Account` audit
--    entry and returned `{ success: true }` while the account stayed archived.
--    Fix: a dedicated DEFINER RPC that writes `private.user_profiles` directly
--    and returns the affected-row count, so the app can tell a real change from
--    a silent no-op.
--
-- 2. The `/audit-logs` Actor column rendered "Unknown"/"System" for real
--    actors. The table's `user_profiles(first_name, last_name, role)` embed
--    resolves through the same view, so archived actors lost their profile row
--    (the audit trail still references them) and the Root row carries NULL
--    names. `api.list_audit_actors` reads `private.user_profiles` directly (no
--    is_active filter), so it is extended here to return a real display name —
--    full name, else the auth email — for every actor in the trail.
--
-- Pattern: private.<fn>_impl() SECURITY DEFINER (explicit has_permission guard,
-- pinned search_path) + api.<fn>() SECURITY INVOKER wrapper. Advisor lint 0029
-- stays at zero because the impl lives in the unexposed `private` schema.

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. api.set_user_status() — archive/restore that can reach archived rows
-- ═════════════════════════════════════════════════════════════════════════════

-- Returns the number of rows actually changed (0 = target vanished, or the
-- value already matched). The BEFORE UPDATE trigger `guard_user_governance`
-- still fires and remains the real enforcement layer for System Admin immunity
-- (D9/I10) and Root immutability — this RPC only bypasses the *view* filter,
-- never a policy or trigger.
CREATE FUNCTION private.set_user_status_impl(p_user_id uuid, p_is_active boolean)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows integer;
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'users.archive') THEN
    RAISE EXCEPTION 'Access denied: missing users.archive permission';
  END IF;

  UPDATE private.user_profiles
     SET is_active = p_is_active
   WHERE user_id = p_user_id;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION private.set_user_status_impl(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.set_user_status_impl(uuid, boolean) TO authenticated;

CREATE FUNCTION api.set_user_status(p_user_id uuid, p_is_active boolean)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.set_user_status_impl(p_user_id, p_is_active);
$$;

REVOKE ALL ON FUNCTION api.set_user_status(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.set_user_status(uuid, boolean) TO authenticated;

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. api.list_audit_actors() — a real display name for every trail actor
-- ══════════════════════════════════════════════════════════════════════════════

-- `full_name` is now the full display name (was initials) and falls back to the
-- auth email when the profile has no name — which is exactly the Root row
-- bootstrapped by RC-4. `CREATE OR REPLACE` keeps the existing grants; the
-- `api.list_audit_actors()` INVOKER wrapper is unchanged because the return
-- type is identical.
CREATE OR REPLACE FUNCTION private.list_audit_actors_impl()
RETURNS TABLE (
  actor_id  uuid,
  full_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT
         l.actor_id,
         COALESCE(
           NULLIF(concat_ws(' ', up.first_name, up.middle_name, up.last_name), ''),
           au.email::text,
           'Unknown user'
         ) AS full_name
  FROM private.audit_logs l
  JOIN private.user_profiles up ON up.user_id = l.actor_id
  LEFT JOIN auth.users au ON au.id = l.actor_id
  WHERE l.actor_id IS NOT NULL
    AND private.has_permission((SELECT auth.uid()), 'audit_logs.view')
  ORDER BY full_name ASC;
$$;

REVOKE ALL ON FUNCTION private.list_audit_actors_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_audit_actors_impl() TO authenticated;

-- ============================================================================
-- Section: update user profile rpc
-- ============================================================================

-- Migration: admin profile-write RPC (same view-filter trap as set_user_status).
-- Applied 2026-09-18
--
-- The `saveUser` action on /users/[id] wrote every editable profile field through
-- `api.user_profiles`, whose definition ends `WHERE is_active = true`:
--
--   CREATE VIEW api.user_profiles WITH (security_invoker = on) AS
--     SELECT ... FROM private.user_profiles WHERE is_active = true;
--
-- An automatically-updatable view only ever updates rows VISIBLE through it, so
-- the view's WHERE clause filters an UPDATE exactly as it filters a SELECT. The
-- `setUserStatus` actions already hit this (restore silently matched zero rows and
-- PostgREST reported that as success — fixed by 20260918000002). The profile edit
-- path had the identical defect and was left in place at the time:
--
--   * a `users.edit` holder editing an ARCHIVED account loaded the profile fine
--     (`private.get_user_profile_detail_impl` reads `private.user_profiles`
--     directly, no is_active filter) but the UPDATE matched zero rows;
--   * PostgREST reports an empty result as success, not an error, so `saveUser`
--     wrote an `Edited Account` audit entry and returned `{ success: true }` while
--     the profile was unchanged — including flipping an archived account back to
--     Active through the form's Account Status select.
--
-- Fix: a purpose-built RPC that writes `private.user_profiles` directly and returns
-- the affected-row count, so the action can fail loudly on a no-op. `saveUser`
-- already requires `users.edit` (verifyPermission), so the impl re-asserts that
-- same permission as its own second line of defence.
--
-- `guard_user_governance` (RC-1) still fires on the UPDATE and remains the
-- enforcement layer for System-Admin immunity (D9/I10) and Root immutability, and
-- `set_updated_at` still stamps `updated_at` — the RPC bypasses only the *view*
-- filter, never a policy or trigger.
--
-- Pattern: private.<fn>_impl() SECURITY DEFINER (explicit has_permission guard,
-- pinned search_path) + api.<fn>() SECURITY INVOKER wrapper. Advisor lint 0029
-- stays at zero because the impl lives in the unexposed `private` schema.

-- ══════════════════════════════════════════════════════════════════════════════
-- api.update_user_profile() — profile edits that can reach archived rows
-- ══════════════════════════════════════════════════════════════════════════════

-- Returns the number of rows actually changed (0 = target vanished between the
-- action's read and write). Fields mirror the strict `UpdateUserSchema` payload
-- exactly; `email` is deliberately absent (it is owned by GoTrue).
CREATE FUNCTION private.update_user_profile_impl(
  p_user_id        uuid,
  p_first_name     text,
  p_middle_name    text,
  p_last_name      text,
  p_role           text,
  p_contact_number text,
  p_address        text,
  p_is_active      boolean
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows integer;
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'users.edit') THEN
    RAISE EXCEPTION 'Access denied: missing users.edit permission';
  END IF;

  UPDATE private.user_profiles
     SET first_name     = p_first_name,
         middle_name    = p_middle_name,
         last_name      = p_last_name,
         role           = p_role,
         contact_number = p_contact_number,
         address        = p_address,
         is_active      = p_is_active
   WHERE user_id = p_user_id;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION private.update_user_profile_impl(uuid, text, text, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.update_user_profile_impl(uuid, text, text, text, text, text, text, boolean) TO authenticated;

CREATE FUNCTION api.update_user_profile(
  p_user_id        uuid,
  p_first_name     text,
  p_middle_name    text,
  p_last_name      text,
  p_role           text,
  p_contact_number text,
  p_address        text,
  p_is_active      boolean
)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.update_user_profile_impl(
    p_user_id,
    p_first_name,
    p_middle_name,
    p_last_name,
    p_role,
    p_contact_number,
    p_address,
    p_is_active
  );
$$;

REVOKE ALL ON FUNCTION api.update_user_profile(uuid, text, text, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.update_user_profile(uuid, text, text, text, text, text, text, boolean) TO authenticated;

-- ============================================================================
-- Section: archived account access gate
-- ============================================================================

-- Migration: archived accounts lose access at the data layer.
--
-- `private.user_profiles.is_active = false` is the archive flag. Until now it
-- only filtered the `api.user_profiles` view; `private.has_permission()` - the
-- gate used by almost every RLS policy - ignored it. An archived user holding
-- a still-valid access token could therefore read/write through PostgREST and
-- Storage until that token expired, even though the app-side login/session
-- check rejects them. The GoTrue ban applied on archive blocks sign-in and
-- refresh, but it does not revoke an already-issued access token either.
--
-- This migration makes the flag authoritative for RBAC:
--   1. has_permission: inactive/missing profile => false. The System Admin
--      bypass now comes after the active check.
--   2. get_my_permissions_impl: inactive => '{}'.
--   3. current_user_role(): inactive => NULL, so the role-based clauses in
--      ip_applications and file_dek cannot match.
--   4. application_files_delete also requires an active profile, so an
--      archived uploader cannot delete their blobs with a stale token.
--
-- `api.get_my_profile()` intentionally keeps returning the caller's own row
-- (including is_active): hooks.server.ts needs it to detect and evict an
-- archived session.
--
-- All three functions keep SECURITY DEFINER where they already had it and pin
-- `search_path = ''` (fully qualified bodies), following the two-tier advisor
-- rule. Existing grants are re-asserted below.

-- ─── 1. RBAC gate ───────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.has_permission(p_user_id uuid, p_permission_key text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_is_active boolean;
BEGIN
  SELECT role, is_active
    INTO v_role, v_is_active
    FROM private.user_profiles
   WHERE user_id = p_user_id;

  -- No profile, or an archived profile: no permissions at all. This must
  -- precede the System Admin bypass, otherwise an archived System Admin keeps
  -- every permission.
  IF v_role IS NULL OR v_is_active IS NOT TRUE THEN
    RETURN false;
  END IF;

  IF v_role = 'System Admin' THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM private.user_permissions up
      JOIN private.permissions p ON p.permission_id = up.permission_id
     WHERE up.user_id = p_user_id
       AND p.key = p_permission_key
  ) THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM private.role_permissions rp
      JOIN private.permissions p ON p.permission_id = rp.permission_id
     WHERE rp.role = v_role
       AND p.key = p_permission_key
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION private.has_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.has_permission(uuid, text) TO authenticated;

-- ─── 2. Permission list for the admin layout ────────────────────────────────

CREATE OR REPLACE FUNCTION private.get_my_permissions_impl()
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_is_active boolean;
  v_keys text[];
BEGIN
  SELECT role, is_active
    INTO v_role, v_is_active
    FROM private.user_profiles
   WHERE user_id = (SELECT auth.uid());

  IF v_role IS NULL OR v_is_active IS NOT TRUE THEN
    RETURN '{}';
  END IF;

  -- System Admin bypasses all checks (matches private.has_permission)
  IF v_role = 'System Admin' THEN
    SELECT coalesce(array_agg(p.key ORDER BY p.key), '{}')
    INTO v_keys
    FROM private.permissions p;
    RETURN v_keys;
  END IF;

  SELECT coalesce(array_agg(DISTINCT p.key), '{}')
  INTO v_keys
  FROM private.permissions p
  WHERE EXISTS (
      SELECT 1
      FROM private.user_permissions up
      WHERE up.permission_id = p.permission_id
        AND up.user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM private.role_permissions rp
      WHERE rp.permission_id = p.permission_id
        AND rp.role = v_role
    );

  RETURN v_keys;
END;
$$;

REVOKE ALL ON FUNCTION private.get_my_permissions_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_my_permissions_impl() TO authenticated;

-- ─── 3. Role helper used by the policies ───────────────────────────────────

CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role
    FROM private.user_profiles
   WHERE user_id = (SELECT auth.uid())
     AND is_active;
$$;

REVOKE ALL ON FUNCTION private.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.current_user_role() TO authenticated;

-- ─── 4. Storage rollback deletes require an active account ─────────────────

DROP POLICY IF EXISTS "application_files_delete" ON storage.objects;

CREATE POLICY "application_files_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'application-files'
    AND owner_id = (SELECT auth.uid())::text
    AND EXISTS (
      SELECT 1
        FROM private.user_profiles up
       WHERE up.user_id = (SELECT auth.uid())
         AND up.is_active
    )
  );

-- ============================================================================
-- Section: archived file dek gate
-- ============================================================================

-- Migration: archived users cannot use file-DEK relationship clauses.
--
-- The 2026-10-22 access gate made `private.has_permission()` reject inactive
-- profiles, which closes every file/Storage policy that starts with a
-- permission check. Two SECURITY DEFINER helpers used by `private.file_dek`
-- have no permission conjunct of their own:
--
--   * is_file_uploader(file_id, user_id) - used by file_dek_select and
--     file_dek_insert. An archived uploader could still insert a wrapped DEK
--     for an accomplice (the accomplice then passes can_access_file and the
--     storage policies), so this must reject an inactive caller.
--   * has_file_dek(file_id, user_id) - used by can_access_file. An archived
--     recipient should not count as having an envelope grant.
--
-- Both stay SECURITY DEFINER (the file_metadata <-> file_dek policy recursion
-- still needs it) and are pinned to an empty search_path. The own-row
-- `user_id = auth.uid()` clause in file_dek_select is intentionally left
-- alone: an archived user may read their own wrapped key, which is useless
-- without the ciphertext (storage reads are permission-gated).

CREATE OR REPLACE FUNCTION private.is_file_uploader(p_file_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM private.file_metadata fm
      JOIN private.user_profiles up ON up.user_id = p_user_id
     WHERE fm.file_id = p_file_id
       AND fm.uploader_id = p_user_id
       AND up.is_active
  );
$$;

REVOKE ALL ON FUNCTION private.is_file_uploader(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_file_uploader(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.has_file_dek(p_file_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM private.file_dek d
      JOIN private.user_profiles up ON up.user_id = p_user_id
     WHERE d.file_id = p_file_id
       AND d.user_id = p_user_id
       AND up.is_active
  );
$$;

REVOKE ALL ON FUNCTION private.has_file_dek(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.has_file_dek(uuid, uuid) TO authenticated;

-- ============================================================================
-- Section: archived audit insert gate
-- ============================================================================

-- Migration: archived accounts cannot append audit entries.
--
-- `audit_logs_insert` is the one write policy in the audit trail and it only
-- checks `actor_id = auth.uid()`. An archived user holding an unexpired access
-- token could therefore forge entries attributed to themselves until the token
-- expired, even though the app-side guard and the permission gate reject every
-- other read/write. Require an active profile as well.
--
-- Service-role inserts (cron, GoTrue-driven login lockout, Root bootstrap and
-- the pre-auth injection audit) bypass RLS and are unaffected. The policy stays
-- append-only: there are still no UPDATE/DELETE policies.

DROP POLICY IF EXISTS "audit_logs_insert" ON private.audit_logs;

CREATE POLICY "audit_logs_insert" ON private.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    actor_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
        FROM private.user_profiles up
       WHERE up.user_id = (SELECT auth.uid())
         AND up.is_active
    )
  );

-- ============================================================================
-- Section: ip blocking
-- ============================================================================

-- Migration: IP blocking (app-layer soft gate)
--
-- `private.blocked_ips` is the denylist. `api.blocked_ips` is the read surface
-- used by the audit-log UI (blocked badge) and by the pre-auth cache in
-- `$lib/server/services/blocked-ip.ts`. `api.block_ip` is the write path:
-- a two-tier `private.block_ip_impl` (SECURITY DEFINER, explicit permission
-- guards, pinned search_path) + `api.block_ip` (SECURITY INVOKER wrapper).
--
-- SCOPE / THREAT MODEL: this is an app-layer UX gate only. The browser talks
-- to Supabase (GoTrue/PostgREST/Storage) directly with the anon key, so a
-- blocked IP can still reach those endpoints outside this SvelteKit app.
-- Account suspension (archive + GoTrue ban) remains the enforceable control
-- for authenticated actors.
--
-- PERMISSION: `security.ip_block` is seeded but granted to NO role. Only
-- System Admins see it through `private.has_permission()`'s System Admin
-- bypass. It can be granted per user on /users/[id]/permissions.
--
-- NO UNBAN PATH YET: this migration intentionally ships blocking only. The
-- unblock RPC/UI is the immediate follow-up. Until it ships, removal is a
-- documented SQL operation (delete the row in the Supabase SQL editor); the
-- pre-auth cache picks the change up within 30 seconds.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Denylist table
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE private.blocked_ips (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address    inet NOT NULL,
  reason        text NOT NULL DEFAULT '',
  blocked_by    uuid REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  source_log_id uuid REFERENCES private.audit_logs(log_id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz,
  CONSTRAINT blocked_ips_ip_unique UNIQUE (ip_address),
  CONSTRAINT blocked_ips_reason_length CHECK (char_length(reason) <= 500),
  CONSTRAINT blocked_ips_expiry_after_creation CHECK (expires_at IS NULL OR expires_at > created_at)
);

ALTER TABLE private.blocked_ips ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_blocked_ips_expires_at
  ON private.blocked_ips (expires_at)
  WHERE expires_at IS NOT NULL;

CREATE POLICY blocked_ips_select ON private.blocked_ips
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'security.ip_block'));

-- Writes go through the DEFINER RPC only. The security-invoker view below
-- needs SELECT for the caller, and the hook reads it with the service client.
GRANT SELECT ON private.blocked_ips TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Read surface (active blocks only)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE VIEW api.blocked_ips
  WITH (security_invoker = on) AS
SELECT
  id,
  host(ip_address) AS ip_address,
  reason,
  blocked_by,
  source_log_id,
  created_at,
  expires_at
FROM private.blocked_ips
WHERE expires_at IS NULL OR expires_at > now()
ORDER BY created_at DESC;

GRANT SELECT ON api.blocked_ips TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Write path
-- ─────────────────────────────────────────────────────────────────────────────

CREATE FUNCTION private.block_ip_impl(
  p_log_id uuid,
  p_actor_ip inet,
  p_reason text,
  p_expires_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_ip inet;
  v_event_type text;
  v_reason text;
  v_details text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Both keys: reading the source audit entry requires audit_logs.view, and
  -- the write itself requires security.ip_block.
  IF NOT private.has_permission(v_actor, 'audit_logs.view')
     OR NOT private.has_permission(v_actor, 'security.ip_block') THEN
    RAISE EXCEPTION 'Access denied: missing security.ip_block permission';
  END IF;

  IF p_actor_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'actor_ip_unavailable');
  END IF;

  IF p_expires_at IS NOT NULL AND p_expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'invalid_expiry');
  END IF;

  IF p_reason IS NOT NULL AND char_length(p_reason) > 500 THEN
    RETURN jsonb_build_object('status', 'invalid_reason');
  END IF;

  SELECT ip_address, event_type
    INTO v_ip, v_event_type
    FROM private.audit_logs
   WHERE log_id = p_log_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'no_ip');
  END IF;

  -- Compare host() on both sides so IPv4-mapped IPv6 and the ::1/127.0.0.1
  -- loopback pair cannot slip past the self-block guard.
  IF host(v_ip) = host(p_actor_ip) THEN
    RETURN jsonb_build_object('status', 'self_ip');
  END IF;

  IF host(v_ip) IN ('127.0.0.1', '::1') THEN
    RETURN jsonb_build_object('status', 'invalid_ip');
  END IF;

  -- Recycle expired rows so the unique constraint cannot turn a legitimate
  -- re-block into a false "already blocked".
  DELETE FROM private.blocked_ips
   WHERE expires_at IS NOT NULL AND expires_at <= now();

  IF EXISTS (SELECT 1 FROM private.blocked_ips WHERE ip_address = v_ip) THEN
    RETURN jsonb_build_object('status', 'already_blocked');
  END IF;

  v_reason := left(
    COALESCE(NULLIF(btrim(p_reason), ''), 'Blocked from audit log: ' || v_event_type),
    500
  );
  v_details := format(
    'Blocked IP %s (%s) until %s',
    host(v_ip),
    v_reason,
    COALESCE(p_expires_at::text, 'permanent')
  );

  BEGIN
    INSERT INTO private.blocked_ips (ip_address, reason, blocked_by, source_log_id, expires_at)
    VALUES (v_ip, v_reason, v_actor, p_log_id, p_expires_at);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('status', 'already_blocked');
  END;

  INSERT INTO private.audit_logs (
    actor_id,
    details,
    severity_level,
    ip_address,
    event_type,
    changes
  )
  VALUES (
    v_actor,
    v_details,
    'warning',
    p_actor_ip,
    'Banned IP Address',
    jsonb_build_object(
      'ip_address', jsonb_build_object('old', NULL, 'new', host(v_ip)),
      'reason', jsonb_build_object('old', NULL, 'new', v_reason),
      'expires_at', jsonb_build_object('old', NULL, 'new', p_expires_at)
    )
  );

  RETURN jsonb_build_object(
    'status', 'blocked',
    'ip_address', host(v_ip),
    'expires_at', p_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION private.block_ip_impl(uuid, inet, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.block_ip_impl(uuid, inet, text, timestamptz) TO authenticated;

CREATE FUNCTION api.block_ip(
  p_log_id uuid,
  p_actor_ip inet,
  p_reason text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.block_ip_impl(p_log_id, p_actor_ip, p_reason, p_expires_at);
$$;

REVOKE ALL ON FUNCTION api.block_ip(uuid, inet, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.block_ip(uuid, inet, text, timestamptz) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Permission catalog
-- ─────────────────────────────────────────────────────────────────────────────

-- Seeded but deliberately granted to no role: System Admin resolves every key
-- through the has_permission bypass. Per-user grants remain available.
INSERT INTO private.permissions (key, label, description, category, sort_order)
VALUES (
  'security.ip_block',
  'Block IP Addresses',
  'Block IP addresses from accessing the application.',
  'Security',
  1200
)
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- Section: blocked ip management
-- ============================================================================

-- Migration: Blocked-IP management page (unblock path + security permissions)
-- Applied 2026-10-31
--
-- Adds the management surface for the existing app-layer IP denylist
-- (`private.blocked_ips`, created by 20261031000001_ip_blocking.sql):
--
--   1. `security.view` + `security.ip_unban` permission seeds (Security
--      category; no role grants — System Admin resolves every key through the
--      has_permission bypass, and admins can grant them per role/user).
--   2. `api.list_blocked_ips()` — the page read surface. Unlike the
--      `api.blocked_ips` view (scoped to `security.ip_block` for the audit-log
--      badge), this DEFINER impl is gated on `security.view` and resolves the
--      blocker's display name so the page never needs `users.view`.
--   3. `api.unblock_ip()` — the write path. Deletes one block by id and writes
--      an `Unblocked IP Address` audit entry atomically. Gated on
--      `security.ip_unban`.
--   4. `private.block_ip_impl` is re-created only to rename its audit event
--      from `Banned IP Address` to `Blocked IP Address`. Historical audit rows
--      are append-only and remain untouched.
--
-- Pattern: private.<fn>_impl() SECURITY DEFINER (explicit has_permission
-- guard, pinned search_path) + api.<fn>() SECURITY INVOKER wrapper — keeps
-- Supabase Security Advisor lint 0029 at zero.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Permission catalog
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO private.permissions (key, label, description, category, sort_order)
VALUES
  (
    'security.view',
    'View Security',
    'Access the Security page and view blocked IP addresses.',
    'Security',
    1198
  ),
  (
    'security.ip_unban',
    'Unblock IP Addresses',
    'Remove IP addresses from the blocklist and restore their access.',
    'Security',
    1201
  )
ON CONFLICT (key) DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Read surface — active blocks, with blocker display names
-- ─────────────────────────────────────────────────────────────────────────────

CREATE FUNCTION private.list_blocked_ips_impl()
RETURNS TABLE (
  id              uuid,
  ip_address      text,
  reason          text,
  blocked_by      uuid,
  blocked_by_name text,
  source_log_id   uuid,
  created_at      timestamptz,
  expires_at      timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'security.view') THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    b.id,
    host(b.ip_address) AS ip_address,
    b.reason,
    b.blocked_by,
    COALESCE(
      NULLIF(concat_ws(' ', up.first_name, up.middle_name, up.last_name), ''),
      au.email::text,
      'System'
    ) AS blocked_by_name,
    b.source_log_id,
    b.created_at,
    b.expires_at
  FROM private.blocked_ips b
  LEFT JOIN private.user_profiles up ON up.user_id = b.blocked_by
  LEFT JOIN auth.users au ON au.id = b.blocked_by
  WHERE b.expires_at IS NULL OR b.expires_at > now()
  ORDER BY b.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION private.list_blocked_ips_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_blocked_ips_impl() TO authenticated;

CREATE FUNCTION api.list_blocked_ips()
RETURNS TABLE (
  id              uuid,
  ip_address      text,
  reason          text,
  blocked_by      uuid,
  blocked_by_name text,
  source_log_id   uuid,
  created_at      timestamptz,
  expires_at      timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM private.list_blocked_ips_impl();
$$;

REVOKE ALL ON FUNCTION api.list_blocked_ips() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_blocked_ips() TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Write path — unblock
-- ─────────────────────────────────────────────────────────────────────────────

CREATE FUNCTION private.unblock_ip_impl(
  p_block_id uuid,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor      uuid := (SELECT auth.uid());
  v_ip         inet;
  v_reason     text;
  v_expires_at timestamptz;
  v_rows       integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT private.has_permission(v_actor, 'security.ip_unban') THEN
    RAISE EXCEPTION 'Access denied: missing security.ip_unban permission';
  END IF;

  IF p_actor_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'actor_ip_unavailable');
  END IF;

  IF p_block_id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT ip_address, reason, expires_at
    INTO v_ip, v_reason, v_expires_at
    FROM private.blocked_ips
   WHERE id = p_block_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  DELETE FROM private.blocked_ips WHERE id = p_block_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  -- A concurrent unblock may have removed the row after the SELECT. Only the
  -- request that actually deleted it writes the audit entry.
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  INSERT INTO private.audit_logs (
    actor_id,
    details,
    severity_level,
    ip_address,
    event_type,
    changes
  )
  VALUES (
    v_actor,
    format(
      'Unblocked IP %s (%s)',
      host(v_ip),
      COALESCE(NULLIF(btrim(v_reason), ''), 'no reason recorded')
    ),
    'notice',
    p_actor_ip,
    'Unblocked IP Address',
    jsonb_build_object(
      'ip_address', jsonb_build_object('old', host(v_ip), 'new', NULL),
      'reason', jsonb_build_object('old', v_reason, 'new', NULL),
      'expires_at', jsonb_build_object('old', v_expires_at, 'new', NULL)
    )
  );

  RETURN jsonb_build_object('status', 'unblocked', 'ip_address', host(v_ip));
END;
$$;

REVOKE ALL ON FUNCTION private.unblock_ip_impl(uuid, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.unblock_ip_impl(uuid, inet) TO authenticated;

CREATE FUNCTION api.unblock_ip(
  p_block_id uuid,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.unblock_ip_impl(p_block_id, p_actor_ip);
$$;

REVOKE ALL ON FUNCTION api.unblock_ip(uuid, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.unblock_ip(uuid, inet) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Rename the block audit event (future entries only)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.block_ip_impl(
  p_log_id uuid,
  p_actor_ip inet,
  p_reason text,
  p_expires_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_ip inet;
  v_event_type text;
  v_reason text;
  v_details text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Both keys: reading the source audit entry requires audit_logs.view, and
  -- the write itself requires security.ip_block.
  IF NOT private.has_permission(v_actor, 'audit_logs.view')
     OR NOT private.has_permission(v_actor, 'security.ip_block') THEN
    RAISE EXCEPTION 'Access denied: missing security.ip_block permission';
  END IF;

  IF p_actor_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'actor_ip_unavailable');
  END IF;

  IF p_expires_at IS NOT NULL AND p_expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'invalid_expiry');
  END IF;

  IF p_reason IS NOT NULL AND char_length(p_reason) > 500 THEN
    RETURN jsonb_build_object('status', 'invalid_reason');
  END IF;

  SELECT ip_address, event_type
    INTO v_ip, v_event_type
    FROM private.audit_logs
   WHERE log_id = p_log_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'no_ip');
  END IF;

  -- Compare host() on both sides so IPv4-mapped IPv6 and the ::1/127.0.0.1
  -- loopback pair cannot slip past the self-block guard.
  IF host(v_ip) = host(p_actor_ip) THEN
    RETURN jsonb_build_object('status', 'self_ip');
  END IF;

  IF host(v_ip) IN ('127.0.0.1', '::1') THEN
    RETURN jsonb_build_object('status', 'invalid_ip');
  END IF;

  -- Recycle expired rows so the unique constraint cannot turn a legitimate
  -- re-block into a false "already blocked".
  DELETE FROM private.blocked_ips
   WHERE expires_at IS NOT NULL AND expires_at <= now();

  IF EXISTS (SELECT 1 FROM private.blocked_ips WHERE ip_address = v_ip) THEN
    RETURN jsonb_build_object('status', 'already_blocked');
  END IF;

  v_reason := left(
    COALESCE(NULLIF(btrim(p_reason), ''), 'Blocked from audit log: ' || v_event_type),
    500
  );
  v_details := format(
    'Blocked IP %s (%s) until %s',
    host(v_ip),
    v_reason,
    COALESCE(p_expires_at::text, 'permanent')
  );

  BEGIN
    INSERT INTO private.blocked_ips (ip_address, reason, blocked_by, source_log_id, expires_at)
    VALUES (v_ip, v_reason, v_actor, p_log_id, p_expires_at);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('status', 'already_blocked');
  END;

  INSERT INTO private.audit_logs (
    actor_id,
    details,
    severity_level,
    ip_address,
    event_type,
    changes
  )
  VALUES (
    v_actor,
    v_details,
    'warning',
    p_actor_ip,
    'Blocked IP Address',
    jsonb_build_object(
      'ip_address', jsonb_build_object('old', NULL, 'new', host(v_ip)),
      'reason', jsonb_build_object('old', NULL, 'new', v_reason),
      'expires_at', jsonb_build_object('old', NULL, 'new', p_expires_at)
    )
  );

  RETURN jsonb_build_object(
    'status', 'blocked',
    'ip_address', host(v_ip),
    'expires_at', p_expires_at
  );
END;
$$;

-- ============================================================================
-- Section: file integrity findings
-- ============================================================================

-- Migration: File integrity findings + investigation/resolution workflow
-- Applied 2026-11-01
--
-- The daily scanner (scripts/integrity-scan.mjs) already records immutable
-- per-run results. This migration adds the mutable queue that the Security
-- page resolves:
--
--   * private.file_integrity_findings — one active finding per file
--   * private.file_integrity_backup_checks — R2 snapshot blob checks
--   * security.view / security.file_quarantine / security.file_restore /
--     security.file_resolve permission seeds (no role grants; System Admin
--     resolves them through the has_permission bypass)
--   * Definitive read/write RPCs (two-tier DEFINER impl + INVOKER wrapper)
--   * Quarantine enforcement in storage + revision paths
--
-- Chain safety is explicit: nothing in this migration updates
-- file_ledger, file_metadata.original_hash, or current_version. A quarantine
-- is a findings-table status; resolving never rewrites history.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Permission catalog
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO private.permissions (key, label, description, category, sort_order)
VALUES
  (
    'security.file_quarantine',
    'Quarantine Files',
    'Quarantine or release a file after an integrity finding.',
    'Security',
    1202
  ),
  (
    'security.file_restore',
    'Restore Files From Backup',
    'Restore an integrity-flagged file from a verified backup snapshot.',
    'Security',
    1203
  ),
  (
    'security.file_resolve',
    'Resolve File Integrity Findings',
    'Dismiss or otherwise resolve a file integrity finding.',
    'Security',
    1204
  )
ON CONFLICT (key) DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Findings table
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE private.file_integrity_findings (
  finding_id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id                uuid,
  application_id         uuid,
  file_name              text        NOT NULL
                                     CHECK (char_length(file_name) BETWEEN 1 AND 255),
  storage_path           text        NOT NULL
                                     CHECK (char_length(storage_path) BETWEEN 1 AND 500),
  version                integer     NOT NULL CHECK (version >= 1),
  kind                   text        NOT NULL
                                     CHECK (kind IN ('mismatch', 'missing', 'error')),
  expected_hash          text        CHECK (expected_hash IS NULL OR expected_hash ~ '^[0-9a-f]{64}$'),
  actual_hash            text        CHECK (actual_hash IS NULL OR actual_hash ~ '^[0-9a-f]{64}$'),
  first_detected_at      timestamptz NOT NULL DEFAULT now(),
  last_detected_at       timestamptz NOT NULL DEFAULT now(),
  detection_count        integer     NOT NULL DEFAULT 1 CHECK (detection_count >= 1),
  latest_scan_id         uuid        REFERENCES private.file_integrity_scans(scan_id) ON DELETE SET NULL,
  status                 text        NOT NULL DEFAULT 'open'
                                     CHECK (status IN ('open', 'quarantined', 'restoring', 'resolved', 'dismissed')),
  resolution             text        CHECK (resolution IS NULL OR resolution IN ('released', 'restored_from_backup', 'verification_passed', 'dismissed')),
  resolution_note        text        CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 1000),
  restore_backup_folder  text        CHECK (restore_backup_folder IS NULL OR restore_backup_folder ~ '^\d{4}-\d{2}-\d{2}$'),
  resolved_by            uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  resolved_at            timestamptz,
  quarantined_at         timestamptz,
  quarantined_by         uuid        REFERENCES private.user_profiles(user_id) ON DELETE SET NULL,
  quarantine_reason      text        CHECK (quarantine_reason IS NULL OR char_length(quarantine_reason) <= 500),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.file_integrity_findings ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_file_integrity_findings_status
  ON private.file_integrity_findings(status, last_detected_at DESC);

-- One active finding per file. Purged files retain a null file_id, so their
-- history is keyed by storage_path instead.
CREATE UNIQUE INDEX uq_file_integrity_findings_active_file
  ON private.file_integrity_findings(file_id)
  WHERE status IN ('open', 'quarantined', 'restoring') AND file_id IS NOT NULL;

CREATE UNIQUE INDEX uq_file_integrity_findings_active_path
  ON private.file_integrity_findings(storage_path)
  WHERE status IN ('open', 'quarantined', 'restoring') AND file_id IS NULL;

CREATE TRIGGER file_integrity_findings_set_updated_at
  BEFORE UPDATE ON private.file_integrity_findings
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE POLICY "file_integrity_findings_select" ON private.file_integrity_findings
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'security.view'));

GRANT SELECT ON private.file_integrity_findings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.file_integrity_findings TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Backup blob checks (R2 snapshot comparison)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE private.file_integrity_backup_checks (
  check_id       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  finding_id     uuid        NOT NULL REFERENCES private.file_integrity_findings(finding_id) ON DELETE CASCADE,
  file_id        uuid,
  backup_folder  text        NOT NULL CHECK (backup_folder ~ '^\d{4}-\d{2}-\d{2}$'),
  storage_path   text        NOT NULL CHECK (char_length(storage_path) BETWEEN 1 AND 500),
  expected_hash  text        NOT NULL CHECK (expected_hash ~ '^[0-9a-f]{64}$'),
  actual_hash    text        CHECK (actual_hash IS NULL OR actual_hash ~ '^[0-9a-f]{64}$'),
  matches_expected boolean,
  error_message  text,
  checked_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.file_integrity_backup_checks ENABLE ROW LEVEL SECURITY;

CREATE INDEX idx_file_integrity_backup_checks_finding
  ON private.file_integrity_backup_checks(finding_id, checked_at DESC);

CREATE POLICY "file_integrity_backup_checks_select" ON private.file_integrity_backup_checks
  FOR SELECT TO authenticated
  USING (private.has_permission((SELECT auth.uid()), 'security.view'));

GRANT SELECT ON private.file_integrity_backup_checks TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON private.file_integrity_backup_checks TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. API views (security_invoker — RLS on private tables always applies)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE VIEW api.file_integrity_findings
  WITH (security_invoker = on) AS
  SELECT finding_id, file_id, application_id, file_name, storage_path, version,
         kind, expected_hash, actual_hash, first_detected_at, last_detected_at,
         detection_count, latest_scan_id, status, resolution, resolution_note,
         restore_backup_folder, resolved_by, resolved_at, quarantined_at,
         quarantined_by, quarantine_reason, created_at, updated_at
  FROM private.file_integrity_findings;

GRANT SELECT ON api.file_integrity_findings TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON api.file_integrity_findings TO service_role;

CREATE VIEW api.file_integrity_backup_checks
  WITH (security_invoker = on) AS
  SELECT check_id, finding_id, file_id, backup_folder, storage_path,
         expected_hash, actual_hash, matches_expected, error_message, checked_at
  FROM private.file_integrity_backup_checks;

GRANT SELECT ON api.file_integrity_backup_checks TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON api.file_integrity_backup_checks TO service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Quarantine helper — used by storage policies and the revision RPC
-- ─────────────────────────────────────────────────────────────────────────────

CREATE FUNCTION private.is_file_quarantined(p_file_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.file_integrity_findings
    WHERE file_id = p_file_id
      AND status IN ('quarantined', 'restoring')
  );
$$;

REVOKE ALL ON FUNCTION private.is_file_quarantined(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_file_quarantined(uuid) TO authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Read surface
-- ─────────────────────────────────────────────────────────────────────────────

CREATE FUNCTION private.list_file_integrity_findings_impl()
RETURNS TABLE (
  finding_id            uuid,
  file_id               uuid,
  application_id        uuid,
  file_name             text,
  storage_path          text,
  version               integer,
  kind                  text,
  expected_hash         text,
  actual_hash           text,
  first_detected_at     timestamptz,
  last_detected_at      timestamptz,
  detection_count       integer,
  status                text,
  resolution            text,
  resolution_note       text,
  restore_backup_folder text,
  resolved_by           uuid,
  resolved_by_name      text,
  resolved_at           timestamptz,
  quarantined_at        timestamptz,
  quarantined_by        uuid,
  quarantined_by_name   text,
  quarantine_reason     text,
  created_at            timestamptz,
  updated_at            timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'security.view') THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    f.finding_id,
    f.file_id,
    f.application_id,
    f.file_name,
    f.storage_path,
    f.version,
    f.kind,
    f.expected_hash,
    f.actual_hash,
    f.first_detected_at,
    f.last_detected_at,
    f.detection_count,
    f.status,
    f.resolution,
    f.resolution_note,
    f.restore_backup_folder,
    f.resolved_by,
    COALESCE(
      NULLIF(concat_ws(' ', ru.first_name, ru.middle_name, ru.last_name), ''),
      'Unknown'
    ) AS resolved_by_name,
    f.resolved_at,
    f.quarantined_at,
    f.quarantined_by,
    COALESCE(
      NULLIF(concat_ws(' ', qu.first_name, qu.middle_name, qu.last_name), ''),
      'Unknown'
    ) AS quarantined_by_name,
    f.quarantine_reason,
    f.created_at,
    f.updated_at
  FROM private.file_integrity_findings f
  LEFT JOIN private.user_profiles ru ON ru.user_id = f.resolved_by
  LEFT JOIN private.user_profiles qu ON qu.user_id = f.quarantined_by
  WHERE f.status IN ('open', 'quarantined', 'restoring')
  ORDER BY
    CASE f.status
      WHEN 'restoring' THEN 0
      WHEN 'quarantined' THEN 1
      ELSE 2
    END,
    f.last_detected_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION private.list_file_integrity_findings_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_file_integrity_findings_impl() TO authenticated;

CREATE FUNCTION api.list_file_integrity_findings()
RETURNS TABLE (
  finding_id            uuid,
  file_id               uuid,
  application_id        uuid,
  file_name             text,
  storage_path          text,
  version               integer,
  kind                  text,
  expected_hash         text,
  actual_hash           text,
  first_detected_at     timestamptz,
  last_detected_at      timestamptz,
  detection_count       integer,
  status                text,
  resolution            text,
  resolution_note       text,
  restore_backup_folder text,
  resolved_by           uuid,
  resolved_by_name      text,
  resolved_at           timestamptz,
  quarantined_at        timestamptz,
  quarantined_by        uuid,
  quarantined_by_name   text,
  quarantine_reason     text,
  created_at            timestamptz,
  updated_at            timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM private.list_file_integrity_findings_impl();
$$;

REVOKE ALL ON FUNCTION api.list_file_integrity_findings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_file_integrity_findings() TO authenticated;

-- The vault only needs file ids to render a "Quarantined" badge; this does
-- not expose finding hashes to users who cannot access the Security page.
CREATE FUNCTION private.list_quarantined_file_ids_impl()
RETURNS TABLE (file_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_permission((SELECT auth.uid()), 'files.view') THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT DISTINCT f.file_id
  FROM private.file_integrity_findings f
  WHERE f.status IN ('quarantined', 'restoring')
    AND f.file_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.list_quarantined_file_ids_impl() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_quarantined_file_ids_impl() TO authenticated;

CREATE FUNCTION api.list_quarantined_file_ids()
RETURNS TABLE (file_id uuid)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM private.list_quarantined_file_ids_impl();
$$;

REVOKE ALL ON FUNCTION api.list_quarantined_file_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_quarantined_file_ids() TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Write paths
-- ─────────────────────────────────────────────────────────────────────────────

CREATE FUNCTION private.quarantine_file_finding_impl(
  p_finding_id uuid,
  p_reason text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor       uuid := (SELECT auth.uid());
  v_reason      text := left(
    COALESCE(NULLIF(btrim(p_reason), ''), 'Quarantined from security investigation'),
    500
  );
  v_status      text;
  v_file_name   text;
  v_version     integer;
  v_expected    text;
  v_actual      text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT private.has_permission(v_actor, 'security.file_quarantine') THEN
    RAISE EXCEPTION 'Access denied: missing security.file_quarantine permission';
  END IF;

  IF p_actor_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'actor_ip_unavailable');
  END IF;

  IF p_finding_id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT status, file_name, version, expected_hash, actual_hash
    INTO v_status, v_file_name, v_version, v_expected, v_actual
    FROM private.file_integrity_findings
   WHERE finding_id = p_finding_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_status <> 'open' THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', v_status);
  END IF;

  UPDATE private.file_integrity_findings
  SET status = 'quarantined',
      quarantined_at = now(),
      quarantined_by = v_actor,
      quarantine_reason = v_reason,
      updated_at = now()
  WHERE finding_id = p_finding_id
    AND status = 'open';

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', 'open');
  END IF;

  INSERT INTO private.audit_logs (
    actor_id, details, severity_level, ip_address, event_type, changes
  )
  VALUES (
    v_actor,
    format('Quarantined file "%s" (v%s) after an integrity finding: %s', v_file_name, v_version, v_reason),
    'warning',
    p_actor_ip,
    'Quarantined File',
    jsonb_build_object(
      'status', jsonb_build_object('old', v_status, 'new', 'quarantined'),
      'expected_hash', jsonb_build_object('old', NULL, 'new', v_expected),
      'actual_hash', jsonb_build_object('old', NULL, 'new', v_actual),
      'reason', jsonb_build_object('old', NULL, 'new', v_reason)
    )
  );

  RETURN jsonb_build_object('status', 'ok', 'finding_status', 'quarantined');
END;
$$;

REVOKE ALL ON FUNCTION private.quarantine_file_finding_impl(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.quarantine_file_finding_impl(uuid, text, inet) TO authenticated;

CREATE FUNCTION api.quarantine_file_finding(
  p_finding_id uuid,
  p_reason text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.quarantine_file_finding_impl(p_finding_id, p_reason, p_actor_ip);
$$;

REVOKE ALL ON FUNCTION api.quarantine_file_finding(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.quarantine_file_finding(uuid, text, inet) TO authenticated;

CREATE FUNCTION private.release_file_quarantine_impl(
  p_finding_id uuid,
  p_note text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor     uuid := (SELECT auth.uid());
  v_note      text := left(COALESCE(NULLIF(btrim(p_note), ''), 'Released after security investigation'), 1000);
  v_status    text;
  v_file_name text;
  v_version   integer;
  v_reason    text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT private.has_permission(v_actor, 'security.file_quarantine') THEN
    RAISE EXCEPTION 'Access denied: missing security.file_quarantine permission';
  END IF;

  IF p_actor_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'actor_ip_unavailable');
  END IF;

  IF p_finding_id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT status, file_name, version, quarantine_reason
    INTO v_status, v_file_name, v_version, v_reason
    FROM private.file_integrity_findings
   WHERE finding_id = p_finding_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_status <> 'quarantined' THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', v_status);
  END IF;

  UPDATE private.file_integrity_findings
  SET status = 'open',
      resolution = NULL,
      resolution_note = v_note,
      restore_backup_folder = NULL,
      resolved_by = NULL,
      resolved_at = NULL,
      quarantined_at = NULL,
      quarantined_by = NULL,
      quarantine_reason = NULL,
      updated_at = now()
  WHERE finding_id = p_finding_id
    AND status = 'quarantined';

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', 'quarantined');
  END IF;

  INSERT INTO private.audit_logs (
    actor_id, details, severity_level, ip_address, event_type, changes
  )
  VALUES (
    v_actor,
    format('Released file "%s" (v%s) from quarantine: %s', v_file_name, v_version, v_note),
    'notice',
    p_actor_ip,
    'Released File From Quarantine',
    jsonb_build_object(
      'status', jsonb_build_object('old', 'quarantined', 'new', 'open'),
      'reason', jsonb_build_object('old', v_reason, 'new', NULL),
      'note', jsonb_build_object('old', NULL, 'new', v_note)
    )
  );

  RETURN jsonb_build_object('status', 'ok', 'finding_status', 'open');
END;
$$;

REVOKE ALL ON FUNCTION private.release_file_quarantine_impl(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.release_file_quarantine_impl(uuid, text, inet) TO authenticated;

CREATE FUNCTION api.release_file_quarantine(
  p_finding_id uuid,
  p_note text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.release_file_quarantine_impl(p_finding_id, p_note, p_actor_ip);
$$;

REVOKE ALL ON FUNCTION api.release_file_quarantine(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.release_file_quarantine(uuid, text, inet) TO authenticated;

CREATE FUNCTION private.dismiss_file_finding_impl(
  p_finding_id uuid,
  p_note text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor     uuid := (SELECT auth.uid());
  v_note      text := btrim(COALESCE(p_note, ''));
  v_status    text;
  v_file_name text;
  v_version   integer;
  v_expected  text;
  v_actual    text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT private.has_permission(v_actor, 'security.file_resolve') THEN
    RAISE EXCEPTION 'Access denied: missing security.file_resolve permission';
  END IF;

  IF p_actor_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'actor_ip_unavailable');
  END IF;

  IF p_finding_id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF char_length(v_note) < 10 THEN
    RETURN jsonb_build_object('status', 'invalid_note');
  END IF;

  SELECT status, file_name, version, expected_hash, actual_hash
    INTO v_status, v_file_name, v_version, v_expected, v_actual
    FROM private.file_integrity_findings
   WHERE finding_id = p_finding_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_status NOT IN ('open', 'quarantined') THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', v_status);
  END IF;

  UPDATE private.file_integrity_findings
  SET status = 'dismissed',
      resolution = 'dismissed',
      resolution_note = v_note,
      restore_backup_folder = NULL,
      resolved_by = v_actor,
      resolved_at = now(),
      quarantined_at = NULL,
      quarantined_by = NULL,
      quarantine_reason = NULL,
      updated_at = now()
  WHERE finding_id = p_finding_id
    AND status IN ('open', 'quarantined');

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', v_status);
  END IF;

  INSERT INTO private.audit_logs (
    actor_id, details, severity_level, ip_address, event_type, changes
  )
  VALUES (
    v_actor,
    format('Dismissed the integrity finding for "%s" (v%s): %s', v_file_name, v_version, v_note),
    'warning',
    p_actor_ip,
    'Dismissed File Integrity Finding',
    jsonb_build_object(
      'status', jsonb_build_object('old', v_status, 'new', 'dismissed'),
      'expected_hash', jsonb_build_object('old', v_expected, 'new', NULL),
      'actual_hash', jsonb_build_object('old', v_actual, 'new', NULL),
      'note', jsonb_build_object('old', NULL, 'new', v_note)
    )
  );

  RETURN jsonb_build_object('status', 'ok', 'finding_status', 'dismissed');
END;
$$;

REVOKE ALL ON FUNCTION private.dismiss_file_finding_impl(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.dismiss_file_finding_impl(uuid, text, inet) TO authenticated;

CREATE FUNCTION api.dismiss_file_finding(
  p_finding_id uuid,
  p_note text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.dismiss_file_finding_impl(p_finding_id, p_note, p_actor_ip);
$$;

REVOKE ALL ON FUNCTION api.dismiss_file_finding(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.dismiss_file_finding(uuid, text, inet) TO authenticated;

CREATE FUNCTION private.mark_finding_restoring_impl(
  p_finding_id uuid,
  p_backup_folder text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor       uuid := (SELECT auth.uid());
  v_folder      text := btrim(COALESCE(p_backup_folder, ''));
  v_status      text;
  v_file_id     uuid;
  v_file_name   text;
  v_version     integer;
  v_storage_path text;
  v_expected    text;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT private.has_permission(v_actor, 'security.file_restore') THEN
    RAISE EXCEPTION 'Access denied: missing security.file_restore permission';
  END IF;

  IF p_actor_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'actor_ip_unavailable');
  END IF;

  IF p_finding_id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_folder !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN jsonb_build_object('status', 'invalid_folder');
  END IF;

  SELECT status, file_id, file_name, version, storage_path, expected_hash
    INTO v_status, v_file_id, v_file_name, v_version, v_storage_path, v_expected
    FROM private.file_integrity_findings
   WHERE finding_id = p_finding_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_status NOT IN ('open', 'quarantined') THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', v_status);
  END IF;

  IF v_file_id IS NULL OR v_storage_path IS NULL OR v_expected IS NULL THEN
    RETURN jsonb_build_object('status', 'missing_baseline');
  END IF;

  UPDATE private.file_integrity_findings
  SET status = 'restoring',
      restore_backup_folder = v_folder,
      resolution = NULL,
      resolution_note = format('Restore requested from snapshot %s', v_folder),
      resolved_by = NULL,
      resolved_at = NULL,
      quarantined_at = COALESCE(quarantined_at, now()),
      quarantined_by = COALESCE(quarantined_by, v_actor),
      quarantine_reason = COALESCE(quarantine_reason, 'Restore in progress'),
      updated_at = now()
  WHERE finding_id = p_finding_id
    AND status IN ('open', 'quarantined');

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', v_status);
  END IF;

  INSERT INTO private.audit_logs (
    actor_id, details, severity_level, ip_address, event_type, changes
  )
  VALUES (
    v_actor,
    format('Requested a backup restore of "%s" (v%s) from snapshot %s', v_file_name, v_version, v_folder),
    'warning',
    p_actor_ip,
    'Requested File Restore From Backup',
    jsonb_build_object(
      'status', jsonb_build_object('old', v_status, 'new', 'restoring'),
      'backup_folder', jsonb_build_object('old', NULL, 'new', v_folder),
      'expected_hash', jsonb_build_object('old', NULL, 'new', v_expected)
    )
  );

  RETURN jsonb_build_object(
    'status', 'ok',
    'finding_status', 'restoring',
    'file_id', v_file_id,
    'file_name', v_file_name,
    'version', v_version,
    'storage_path', v_storage_path,
    'expected_hash', v_expected
  );
END;
$$;

REVOKE ALL ON FUNCTION private.mark_finding_restoring_impl(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.mark_finding_restoring_impl(uuid, text, inet) TO authenticated;

CREATE FUNCTION api.mark_finding_restoring(
  p_finding_id uuid,
  p_backup_folder text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.mark_finding_restoring_impl(p_finding_id, p_backup_folder, p_actor_ip);
$$;

REVOKE ALL ON FUNCTION api.mark_finding_restoring(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.mark_finding_restoring(uuid, text, inet) TO authenticated;

CREATE FUNCTION private.revert_finding_restore_impl(
  p_finding_id uuid,
  p_error text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor  uuid := (SELECT auth.uid());
  v_error  text := left(COALESCE(NULLIF(btrim(p_error), ''), 'Restore dispatch failed'), 1000);
  v_status text;
  v_name   text;
  v_version integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT private.has_permission(v_actor, 'security.file_restore') THEN
    RAISE EXCEPTION 'Access denied: missing security.file_restore permission';
  END IF;

  IF p_actor_ip IS NULL THEN
    RETURN jsonb_build_object('status', 'actor_ip_unavailable');
  END IF;

  SELECT status, file_name, version
    INTO v_status, v_name, v_version
    FROM private.file_integrity_findings
   WHERE finding_id = p_finding_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_status <> 'restoring' THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', v_status);
  END IF;

  UPDATE private.file_integrity_findings
  SET status = 'quarantined',
      resolution_note = v_error,
      updated_at = now()
  WHERE finding_id = p_finding_id
    AND status = 'restoring';

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid_state', 'current_status', 'restoring');
  END IF;

  INSERT INTO private.audit_logs (
    actor_id, details, severity_level, ip_address, event_type, changes
  )
  VALUES (
    v_actor,
    format('Restore dispatch failed for "%s" (v%s): %s', v_name, v_version, v_error),
    'warning',
    p_actor_ip,
    'File Restore Failed',
    jsonb_build_object('status', jsonb_build_object('old', 'restoring', 'new', 'quarantined'))
  );

  RETURN jsonb_build_object('status', 'ok', 'finding_status', 'quarantined');
END;
$$;

REVOKE ALL ON FUNCTION private.revert_finding_restore_impl(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.revert_finding_restore_impl(uuid, text, inet) TO authenticated;

CREATE FUNCTION api.revert_finding_restore(
  p_finding_id uuid,
  p_error text,
  p_actor_ip inet
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.revert_finding_restore_impl(p_finding_id, p_error, p_actor_ip);
$$;

REVOKE ALL ON FUNCTION api.revert_finding_restore(uuid, text, inet) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.revert_finding_restore(uuid, text, inet) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Enforcement: storage reads/writes + revision RPC + ledger appends
-- ─────────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "application_files_select" ON storage.objects;

CREATE POLICY "application_files_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'application-files'
    AND name ~ '^[0-9a-f-]{36}/[0-9]+$'
    AND private.has_permission((SELECT auth.uid()), 'files.download')
    AND private.can_access_file((string_to_array(name, '/'))[1]::uuid, (SELECT auth.uid()))
    AND NOT private.is_file_quarantined((string_to_array(name, '/'))[1]::uuid)
  );

DROP POLICY IF EXISTS "application_files_insert" ON storage.objects;

CREATE POLICY "application_files_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'application-files'
    AND name ~ '^[0-9a-f-]{36}/[0-9]+$'
    AND (
      private.has_permission((SELECT auth.uid()), 'files.upload')
      OR private.has_permission((SELECT auth.uid()), 'files.revision')
    )
    AND (
      NOT private.file_metadata_exists((string_to_array(name, '/'))[1]::uuid)
      OR private.can_write_file((string_to_array(name, '/'))[1]::uuid, (SELECT auth.uid()))
    )
    AND NOT private.is_file_quarantined((string_to_array(name, '/'))[1]::uuid)
  );

DROP POLICY IF EXISTS "file_ledger_insert" ON private.file_ledger;

CREATE POLICY "file_ledger_insert" ON private.file_ledger
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      private.has_permission((SELECT auth.uid()), 'files.upload')
      OR private.has_permission((SELECT auth.uid()), 'files.revision')
    )
    AND private.can_write_file(file_id, (SELECT auth.uid()))
    AND uploader_id = (SELECT auth.uid())
    AND NOT private.is_file_quarantined(file_id)
  );

-- Recreate the revision RPC with an explicit quarantine guard. The storage
-- policy already blocks the blob upload; this protects the metadata + ledger
-- path as well (and applies to any direct PostgREST call).
CREATE OR REPLACE FUNCTION api.register_file_revision(
  p_file_id uuid,
  p_size bigint,
  p_storage_path text,
  p_original_hash text,
  p_file_nonce text,
  p_ledger jsonb,
  p_encrypted_hash text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = private, public
AS $$
BEGIN
  IF private.is_file_quarantined(p_file_id) THEN
    RAISE EXCEPTION 'File is quarantined and cannot accept revisions';
  END IF;

  UPDATE private.file_metadata
  SET size = p_size,
      storage_path = p_storage_path,
      original_hash = p_original_hash,
      encrypted_hash = p_encrypted_hash,
      file_nonce = p_file_nonce,
      current_version = current_version + 1
  WHERE file_id = p_file_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'File not found or not accessible';
  END IF;

  INSERT INTO private.file_ledger (
    file_id, sequence, previous_block, hash, uploader_id, timestamp_ms, file_hash
  ) VALUES (
    p_file_id,
    (p_ledger->>'sequence')::integer,
    p_ledger->>'previous_block',
    p_ledger->>'hash',
    (SELECT auth.uid()),
    (p_ledger->>'timestamp_ms')::bigint,
    p_original_hash
  );
END;
$$;

REVOKE ALL ON FUNCTION api.register_file_revision(uuid, bigint, text, text, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.register_file_revision(uuid, bigint, text, text, text, jsonb, text) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. Backfill active findings from the latest completed scan per file
-- ─────────────────────────────────────────────────────────────────────────────

WITH latest AS (
  SELECT DISTINCT ON (COALESCE(r.file_id::text, r.storage_path))
    r.result_id,
    r.file_id,
    r.file_name,
    r.storage_path,
    r.version,
    r.status AS result_status,
    r.expected_hash,
    r.actual_hash,
    r.created_at,
    r.scan_id,
    fm.application_id
  FROM private.file_integrity_scan_results r
  JOIN private.file_integrity_scans s ON s.scan_id = r.scan_id
  LEFT JOIN private.file_metadata fm ON fm.file_id = r.file_id
  WHERE s.status = 'completed'
  ORDER BY COALESCE(r.file_id::text, r.storage_path), s.started_at DESC, r.created_at DESC
)
INSERT INTO private.file_integrity_findings (
  file_id, application_id, file_name, storage_path, version, kind,
  expected_hash, actual_hash, first_detected_at, last_detected_at,
  detection_count, latest_scan_id, status
)
SELECT
  latest.file_id,
  latest.application_id,
  latest.file_name,
  latest.storage_path,
  latest.version,
  latest.result_status,
  latest.expected_hash,
  latest.actual_hash,
  latest.created_at,
  latest.created_at,
  1,
  latest.scan_id,
  'open'
FROM latest
WHERE latest.result_status IN ('mismatch', 'missing', 'error')
  AND NOT EXISTS (
    SELECT 1
    FROM private.file_integrity_findings f
    WHERE f.storage_path = latest.storage_path
      AND f.status IN ('open', 'quarantined', 'restoring')
  );

-- ============================================================================
-- Section: quarantine investigator read
-- ============================================================================

-- Migration: Allow security investigators to read quarantined ciphertext
-- Applied 2026-11-01
--
-- The quarantine enforcement added by 20261101000001 blocks normal vault
-- downloads. The investigation modal still needs to download the ciphertext
-- (to hash it) and decrypt it locally when the reviewer holds `security.view`
-- and `files.download`. Without this carve-out, a file could not be examined
-- after it was quarantined.
--
-- Revisions/uploads remain blocked for everyone; only SELECT is widened.

DROP POLICY IF EXISTS "application_files_select" ON storage.objects;

CREATE POLICY "application_files_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'application-files'
    AND name ~ '^[0-9a-f-]{36}/[0-9]+$'
    AND private.has_permission((SELECT auth.uid()), 'files.download')
    AND private.can_access_file((string_to_array(name, '/'))[1]::uuid, (SELECT auth.uid()))
    AND (
      NOT private.is_file_quarantined((string_to_array(name, '/'))[1]::uuid)
      OR (
        private.has_permission((SELECT auth.uid()), 'security.view')
        AND private.has_permission((SELECT auth.uid()), 'files.download')
      )
    )
  );

-- ============================================================================
-- Section: file integrity findings indexes
-- ============================================================================

-- Migration: Cover the file_integrity_findings foreign keys
-- Applied 2026-11-01
--
-- The performance advisor flags the three actor/scan FKs added by
-- 20261101000001. The lookup paths are small today, but the covering indexes
-- keep the advisor clean and avoid a sequential scan as the resolved history
-- grows.

CREATE INDEX IF NOT EXISTS idx_file_integrity_findings_latest_scan
  ON private.file_integrity_findings(latest_scan_id);

CREATE INDEX IF NOT EXISTS idx_file_integrity_findings_quarantined_by
  ON private.file_integrity_findings(quarantined_by);

CREATE INDEX IF NOT EXISTS idx_file_integrity_findings_resolved_by
  ON private.file_integrity_findings(resolved_by);

-- ============================================================================
-- Section: file share access
-- ============================================================================

-- Migration: Share-recipient access directory
-- Applied 2026-11-01
--
-- The share dialogs annotate recipients who already hold a DEK grant for the
-- file(s) being shared. `file_dek_select` RLS only exposes every grant to the
-- uploader or a System Admin, so team members with `files.share` could not see
-- existing grants and only discovered duplicates after the insert failed.
--
-- This RPC grants exactly the authority the `file_dek_insert` policy requires
-- (`files.share` + `can_write_file`) and returns user ids only - no names,
-- emails, or ciphertext. Callers who are not allowed to share a file get no
-- rows for it.

CREATE OR REPLACE FUNCTION private.list_file_share_access_impl(p_file_ids uuid[])
RETURNS TABLE (
  file_id uuid,
  user_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT d.file_id, d.user_id
  FROM private.file_dek d
  WHERE d.file_id = ANY (p_file_ids)
    AND private.has_permission((SELECT auth.uid()), 'files.share')
    AND private.can_write_file(d.file_id, (SELECT auth.uid()));
$$;

REVOKE ALL ON FUNCTION private.list_file_share_access_impl(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.list_file_share_access_impl(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION api.list_file_share_access(p_file_ids uuid[])
RETURNS TABLE (
  file_id uuid,
  user_id uuid
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT * FROM private.list_file_share_access_impl(p_file_ids);
$$;

REVOKE ALL ON FUNCTION api.list_file_share_access(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION api.list_file_share_access(uuid[]) TO authenticated;

-- ============================================================================
-- Section: restrict upload file types
-- ============================================================================

-- Migration: Restrict uploaded file extensions and MIME types to prevent XSS
-- Applied 2026-11-15
--
-- Enforces the file-type allowlist at the database and Storage boundary so
-- direct PostgREST / Storage API callers cannot bypass client-side checks to
-- register or upload active/scriptable files (.svg, .html, .xml, .js, etc.).

-- ══════════════════════════════════════════════════════════════════════════════
-- 1. PAYMENT PROOFS BUCKET & RLS POLICIES (raster images only)
-- ══════════════════════════════════════════════════════════════════════════════

UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
WHERE id = 'payment-proofs';

DROP POLICY IF EXISTS "payment_proofs_select" ON storage.objects;
CREATE POLICY "payment_proofs_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpe?g|webp)$'
    AND private.has_permission((SELECT auth.uid()), 'invoices.view')
  );

DROP POLICY IF EXISTS "payment_proofs_insert" ON storage.objects;
CREATE POLICY "payment_proofs_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpe?g|webp)$'
    AND private.has_permission((SELECT auth.uid()), 'invoices.edit')
  );

-- ══════════════════════════════════════════════════════════════════════════════
-- 2. APPLICATION VAULT METADATA CONSTRAINTS
-- ══════════════════════════════════════════════════════════════════════════════

ALTER TABLE private.file_metadata
  DROP CONSTRAINT IF EXISTS file_metadata_allowed_extension_chk,
  ADD CONSTRAINT file_metadata_allowed_extension_chk CHECK (
    file_name ~* '^[^<>]+\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|rtf|csv|odt|ods|png|jpg|jpeg|gif|tif|tiff|bmp|webp|zip)$'
  );

ALTER TABLE private.file_metadata
  DROP CONSTRAINT IF EXISTS file_metadata_allowed_mime_chk,
  ADD CONSTRAINT file_metadata_allowed_mime_chk CHECK (
    lower(btrim(split_part(mime_type, ';', 1))) IN (
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain',
      'application/rtf',
      'text/rtf',
      'text/csv',
      'application/csv',
      'application/vnd.oasis.opendocument.text',
      'application/vnd.oasis.opendocument.spreadsheet',
      'image/png',
      'image/jpeg',
      'image/jpg',
      'image/gif',
      'image/tiff',
      'image/bmp',
      'image/x-ms-bmp',
      'image/webp',
      'application/zip',
      'application/x-zip-compressed',
      'application/octet-stream'
    )
  );

-- ============================================================================
-- Section: public-data storage bucket
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('public-data', 'public-data', true, 5242880)
ON CONFLICT (id) DO NOTHING;
