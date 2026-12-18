import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const MIGRATION_FILENAME =
  '20261219000200_fix_car_visitor_alerts_rls_owner_check.sql';
const MIGRATION_PATH = path.resolve(
  process.cwd(),
  'supabase/migrations',
  MIGRATION_FILENAME
);

function stripSqlComments(sql: string): string {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
}

test('RLS Fix Migration: file exists and is ordered after existing migrations', () => {
  const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const idx100 = files.indexOf('20261219000100_grant_submit_car_visitor_report_execute.sql');
  const idx200 = files.indexOf(MIGRATION_FILENAME);
  assert.equal(idx100 >= 0, true);
  assert.equal(idx200 > idx100, true);
});

test('RLS Fix Migration: defines private.is_active_card_owner(uuid) securely inside BEGIN/COMMIT', () => {
  const rawSql = fs.readFileSync(MIGRATION_PATH, 'utf8');
  const sql = stripSqlComments(rawSql);

  assert.equal(/^\s*BEGIN;/m.test(sql), true);
  assert.equal(/^\s*COMMIT;/m.test(sql), true);

  assert.match(
    sql,
    /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+private\.is_active_card_owner\s*\(\s*p_card_id\s+uuid\s*\)/i
  );
  assert.match(sql, /RETURNS\s+boolean/i);
  assert.match(sql, /SECURITY\s+DEFINER/i);
  assert.match(sql, /SET\s+search_path\s*=\s*''/i);
  assert.match(sql, /auth\.uid\(\)/i);
  assert.match(sql, /FROM\s+public\.card_activations/i);
  assert.match(sql, /ca\.card_id\s*=\s*p_card_id/i);
  assert.match(sql, /ca\.user_id\s*=\s*auth\.uid\(\)/i);
  assert.match(sql, /ca\.deactivated_at\s+IS\s+NULL/i);

  // Must NOT create any extra function in public schema
  assert.equal(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+public\./i.test(sql), false);
});

test('RLS Fix Migration: restricts EXECUTE to authenticated only and denies PUBLIC/anon', () => {
  const sql = stripSqlComments(fs.readFileSync(MIGRATION_PATH, 'utf8'));

  assert.match(
    sql,
    /REVOKE\s+ALL\s+ON\s+FUNCTION\s+private\.is_active_card_owner\(uuid\)\s+FROM\s+PUBLIC/i
  );
  assert.match(
    sql,
    /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+private\.is_active_card_owner\(uuid\)\s+FROM\s+anon/i
  );
  assert.match(
    sql,
    /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+private\.is_active_card_owner\(uuid\)\s+TO\s+authenticated/i
  );
  assert.equal(
    /GRANT\s+EXECUTE\s+.*\s+TO\s+(anon|PUBLIC)/i.test(sql),
    false
  );
});

test('RLS Fix Migration: replaces ONLY the target SELECT policy and uses private.is_active_card_owner(card_id)', () => {
  const sql = stripSqlComments(fs.readFileSync(MIGRATION_PATH, 'utf8'));

  const dropPolicyMatches = sql.match(/DROP\s+POLICY/gi) ?? [];
  const createPolicyMatches = sql.match(/CREATE\s+POLICY/gi) ?? [];
  assert.equal(dropPolicyMatches.length, 1);
  assert.equal(createPolicyMatches.length, 1);

  assert.match(
    sql,
    /DROP\s+POLICY\s+"Owners can read alerts for their active cards"\s+ON\s+public\.qr_card_visitor_alerts/i
  );
  assert.match(
    sql,
    /CREATE\s+POLICY\s+"Owners can read alerts for their active cards"\s+ON\s+public\.qr_card_visitor_alerts\s+FOR\s+SELECT\s+TO\s+authenticated\s+USING\s*\(\s*private\.is_active_card_owner\(card_id\)\s*\)/i
  );
});

test('RLS Fix Migration: never grants SELECT on card_activations, never mutates data, and leaves other RPCs untouched', () => {
  const sql = stripSqlComments(fs.readFileSync(MIGRATION_PATH, 'utf8'));

  assert.equal(/GRANT\s+.*ON\s+(TABLE\s+)?(public\.)?card_activations/i.test(sql), false);
  assert.equal(/GRANT\s+.*TO\s+anon/i.test(sql), false);
  assert.equal(/\b(DELETE\s+FROM|TRUNCATE|INSERT\s+INTO|UPDATE\s+public\.)/i.test(sql), false);
  assert.equal(
    /get_car_alert_visitor_summary|submit_car_visitor_report|block_car_visitor_by_card_owner/i.test(
      sql
    ),
    false
  );
});

test('RLS Fix Migration: includes post-change security assertions for function, grants, policy, and card_activations', () => {
  const sql = stripSqlComments(fs.readFileSync(MIGRATION_PATH, 'utf8'));

  assert.match(sql, /v_prosecdef/i);
  assert.match(sql, /search_path=""/i);
  assert.match(sql, /has_function_privilege\('authenticated'/i);
  assert.match(sql, /has_function_privilege\('anon'/i);
  assert.match(sql, /aclexplode/i);
  assert.match(sql, /has_schema_privilege\('authenticated',\s*'private',\s*'USAGE'\)/i);
  assert.match(sql, /has_table_privilege\('authenticated',\s*'public\.card_activations',\s*'SELECT'\)/i);
  assert.match(sql, /has_table_privilege\('anon',\s*'public\.card_activations',\s*'SELECT'\)/i);
});

test('RLS policy simulation: active owner reads own card alerts; other user and deactivated owner are denied', () => {
  // Pure logic mirror of private.is_active_card_owner(p_card_id) + SELECT policy
  // Note: real PostgreSQL RLS execution cannot run inside this offline Node test runner.
  const activations = [
    { card_id: 'card-a', user_id: 'owner-a', deactivated_at: null },
    { card_id: 'card-b', user_id: 'owner-a', deactivated_at: '2026-12-10T00:00:00Z' },
    { card_id: 'card-c', user_id: 'owner-b', deactivated_at: null },
  ];
  const alerts = [
    { id: 'al-1', card_id: 'card-a' },
    { id: 'al-2', card_id: 'card-b' },
    { id: 'al-3', card_id: 'card-c' },
  ];

  const isActiveCardOwner = (cardId: string | null, authUid: string | null) =>
    authUid !== null &&
    cardId !== null &&
    activations.some(
      (ca) =>
        ca.card_id === cardId &&
        ca.user_id === authUid &&
        ca.deactivated_at === null
    );

  const visibleToOwnerA = alerts.filter((al) => isActiveCardOwner(al.card_id, 'owner-a'));
  assert.deepEqual(visibleToOwnerA.map((a) => a.id), ['al-1']);

  const visibleToOwnerB = alerts.filter((al) => isActiveCardOwner(al.card_id, 'owner-b'));
  assert.deepEqual(visibleToOwnerB.map((a) => a.id), ['al-3']);

  const visibleToOther = alerts.filter((al) => isActiveCardOwner(al.card_id, 'owner-c'));
  assert.deepEqual(visibleToOther, []);

  const visibleToAnon = alerts.filter((al) => isActiveCardOwner(al.card_id, null));
  assert.deepEqual(visibleToAnon, []);
});
