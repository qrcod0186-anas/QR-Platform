import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CAR_VISITOR_DISPLAY_CODE_REGEX,
  executeBlockCarVisitorByCardOwner,
  executeFetchCarAlertVisitorDisplayCode,
  executeSubmitCarVisitorReport,
  normalizeCarAlertVisitorDisplayCode,
  normalizeCarAlertVisitorSummary,
  type DatabaseRpcClientLike,
} from '../src/services/database/databaseService';
import { groupCarVisitorAlerts } from '../src/utils/carVisitorGrouping';
import { generateVisitorFingerprint } from '../src/utils/visitorFingerprint';

const SHORT_CODE_MIGRATION =
  '20261219000300_add_car_visitor_short_display_code.sql';
const SHORT_CODE_MIGRATION_PATH = path.resolve(
  process.cwd(),
  'supabase/migrations',
  SHORT_CODE_MIGRATION
);

function stripSqlComments(sql: string): string {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
}

test('1 & 2 & 3: Short display code SQL enforces format, uniqueness, collision retry, backfill safety, and immutability', () => {
  const rawSql = fs.readFileSync(SHORT_CODE_MIGRATION_PATH, 'utf8');
  const sql = stripSqlComments(rawSql);

  // Ordered after existing migrations
  const files = fs
    .readdirSync(path.resolve(process.cwd(), 'supabase/migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const idx200 = files.indexOf('20261219000200_fix_car_visitor_alerts_rls_owner_check.sql');
  const idx300 = files.indexOf(SHORT_CODE_MIGRATION);
  assert.equal(idx200 >= 0, true);
  assert.equal(idx300 > idx200, true);

  // Transaction wrapped
  assert.equal(/^\s*BEGIN;/m.test(sql), true);
  assert.equal(/^\s*COMMIT;/m.test(sql), true);

  // Alphabet excludes ambiguous characters (0, 1, I, O) and has exact length 32
  const alphabetMatch = sql.match(/v_alphabet\s+constant\s+text\s*:=\s*'([^']+)'/i);
  assert.ok(alphabetMatch);
  const alphabet = alphabetMatch[1];
  assert.equal(alphabet.length, 32);
  assert.equal(new Set(alphabet.split('')).size, 32);
  assert.equal(/[01IO]/i.test(alphabet), false);

  // CSPRNG bytes + zero modulo bias bitmask (& 31)
  assert.match(sql, /extensions\.gen_random_bytes\(8\)/i);
  assert.match(sql, /&\s*31/);

  // UNIQUE constraint + format CHECK constraint
  assert.match(sql, /UNIQUE\s*\(\s*display_code\s*\)/i);
  assert.match(
    sql,
    /CHECK\s*\(\s*display_code\s*~\s*'\^QZ-\[A-HJ-NP-Z2-9\]\{4\}-\[A-HJ-NP-Z2-9\]\{4\}\$'\s*\)/i
  );

  // Collision retry on both backfill and trigger
  assert.match(sql, /WHEN\s+unique_violation\s+THEN/i);
  assert.match(sql, /v_max_attempts\s+constant\s+integer\s*:=\s*16/i);
  assert.match(sql, /FOR\s+v_attempt\s+IN\s+1\.\.v_max_attempts\s+LOOP/i);

  // Backfill strictly populates NULL values only (never overwrites existing display_code)
  assert.match(sql, /WHERE\s+id\s*=\s*v_row\.id\s+AND\s+display_code\s+IS\s+NULL/i);

  // Immutability trigger blocks modifying an existing display_code
  assert.match(
    sql,
    /IF\s+OLD\.display_code\s+IS\s+NOT\s+NULL\s+AND\s+NEW\.display_code\s+IS\s+DISTINCT\s+FROM\s+OLD\.display_code\s+THEN/i
  );

  // Legacy visitor_code is NEVER dropped or updated
  assert.equal(/DROP\s+COLUMN\s+(IF\s+EXISTS\s+)?visitor_code/i.test(sql), false);
  assert.equal(/SET\s+visitor_code\s*=/i.test(sql), false);
  assert.equal(/DELETE\s+FROM|TRUNCATE/i.test(sql), false);

  // Regex validator accepts valid codes and rejects ambiguous characters
  assert.equal(CAR_VISITOR_DISPLAY_CODE_REGEX.test('QZ-K7M9-P2R4'), true);
  assert.equal(CAR_VISITOR_DISPLAY_CODE_REGEX.test('QZ-07M9-P2R4'), false);
  assert.equal(CAR_VISITOR_DISPLAY_CODE_REGEX.test('QZ-O7M9-P2R4'), false);
  assert.equal(CAR_VISITOR_DISPLAY_CODE_REGEX.test('QZ-I7M9-P2R4'), false);
  assert.equal(CAR_VISITOR_DISPLAY_CODE_REGEX.test('QZ-17M9-P2R4'), false);
  assert.equal(CAR_VISITOR_DISPLAY_CODE_REGEX.test('QZ-K7M9-P2'), false);
});

test('1 & 2 & 3 (Simulation): Short code remains stable, unique across visitors, and preserves legacy codes', () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const existingRows = new Map<string, { legacyCode: string; displayCode: string | null }>([
    ['vd-legacy-with-code', { legacyCode: 'QZ-LEGACY-0001', displayCode: 'QZ-AAAA-2222' }],
    ['vd-legacy-null', { legacyCode: 'QZ-LEGACY-0002', displayCode: null }],
    ['vd-new-visitor', { legacyCode: 'QZ-LEGACY-0003', displayCode: null }],
  ]);

  let seq = 0;
  // First candidate intentionally collides with existing QZ-AAAA-2222
  const candidateQueue = ['QZ-AAAA-2222', 'QZ-K7M9-P2R4', 'QZ-H8N3-V5W6'];
  const generateNext = () => {
    const picked = candidateQueue[seq];
    seq += 1;
    return (
      picked ??
      `QZ-${alphabet[seq % 32]}${alphabet[(seq + 3) % 32]}${alphabet[(seq + 7) % 32]}${alphabet[(seq + 11) % 32]}-${alphabet[(seq + 13) % 32]}${alphabet[(seq + 17) % 32]}${alphabet[(seq + 19) % 32]}${alphabet[(seq + 23) % 32]}`
    );
  };

  const used = new Set<string>();
  for (const row of existingRows.values()) {
    if (row.displayCode) used.add(row.displayCode);
  }

  for (const row of existingRows.values()) {
    if (row.displayCode !== null) continue; // Never overwrite existing displayCode
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const candidate = generateNext();
      if (!used.has(candidate)) {
        row.displayCode = candidate;
        used.add(candidate);
        break;
      }
    }
  }

  // Legacy pre-assigned code unchanged + legacy visitor_code untouched
  assert.equal(existingRows.get('vd-legacy-with-code')?.displayCode, 'QZ-AAAA-2222');
  assert.equal(existingRows.get('vd-legacy-with-code')?.legacyCode, 'QZ-LEGACY-0001');
  // Collision avoided cleanly on retry
  assert.equal(existingRows.get('vd-legacy-null')?.displayCode, 'QZ-K7M9-P2R4');
  assert.equal(existingRows.get('vd-new-visitor')?.displayCode, 'QZ-H8N3-V5W6');
  // All unique across platform
  assert.equal(used.size, existingRows.size);
  // Stable on repeat read
  assert.equal(existingRows.get('vd-legacy-null')?.displayCode, 'QZ-K7M9-P2R4');
});

test('4 & 5: Visual fingerprint is deterministic for same visitor_device_id and distinct across different IDs', () => {
  const fpA1 = generateVisitorFingerprint('11111111-1111-4111-8111-111111111111');
  const fpA2 = generateVisitorFingerprint('  11111111-1111-4111-8111-111111111111  ');
  const fpB = generateVisitorFingerprint('22222222-2222-4222-8222-222222222222');
  const fpC = generateVisitorFingerprint('33333333-3333-4333-8333-333333333333');

  // Identical for same visitor_device_id
  assert.deepEqual(fpA1, fpA2);

  // Distinct across different visitors
  assert.notEqual(fpA1.signature, fpB.signature);
  assert.notEqual(fpB.signature, fpC.signature);
  assert.notEqual(fpA1.signature, fpC.signature);

  // 5x5 horizontal mirror symmetry preserved
  for (const fp of [fpA1, fpB, fpC]) {
    assert.equal(fp.grid.length, 5);
    for (const row of fp.grid) {
      assert.equal(row.length, 5);
      assert.equal(row[0], row[4]);
      assert.equal(row[1], row[3]);
    }
  }

  // Zero Canvas/Audio/device/network usage inside fingerprint module
  const fpSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/utils/visitorFingerprint.ts'),
    'utf8'
  );
  assert.equal(/getContext|AudioContext|navigator\.|window\.|fetch\(/i.test(fpSource), false);
});

test('6 & 9: Grouping separates distinct visitors strictly, sorts newest-first, and keeps alert count distinct from report count', () => {
  const alerts = [
    {
      id: 'a-1',
      cardId: 'card-1',
      visitorDeviceId: 'vd-alpha',
      alertType: 'lights_on',
      customDetails: 'المصابيح مضاءة',
      status: 'open',
      createdAt: '2026-12-18T08:00:00.000Z',
    },
    {
      id: 'a-2',
      cardId: 'card-1',
      visitorDeviceId: 'vd-beta',
      alertType: 'blocking_vehicle',
      customDetails: null,
      status: 'open',
      createdAt: '2026-12-18T09:00:00.000Z',
    },
    {
      id: 'a-3',
      cardId: 'card-1',
      visitorDeviceId: 'vd-alpha',
      alertType: 'window_open',
      customDetails: 'النافذة الأمامية مفتوحة',
      status: 'seen',
      createdAt: '2026-12-18T11:30:00.000Z',
    },
    {
      id: 'a-4',
      cardId: 'card-1',
      visitorDeviceId: 'vd-beta',
      alertType: 'parking_issue',
      customDetails: null,
      status: 'blocked',
      createdAt: '2026-12-18T10:15:00.000Z',
    },
  ];

  const groups = groupCarVisitorAlerts(alerts);
  assert.equal(groups.length, 2);

  // Sorted by latest alert timestamp descending: vd-alpha (11:30) before vd-beta (10:15)
  assert.equal(groups[0].visitorDeviceId, 'vd-alpha');
  assert.equal(groups[0].alertCountOnCard, 2);
  assert.equal(groups[0].lastAlertAt, '2026-12-18T11:30:00.000Z');
  assert.equal(groups[0].firstAlertAt, '2026-12-18T08:00:00.000Z');
  assert.deepEqual(
    groups[0].alerts.map((x) => x.id),
    ['a-3', 'a-1']
  );
  assert.equal(groups[0].hasBlockedStatus, false);

  assert.equal(groups[1].visitorDeviceId, 'vd-beta');
  assert.equal(groups[1].alertCountOnCard, 2);
  assert.equal(groups[1].lastAlertAt, '2026-12-18T10:15:00.000Z');
  assert.deepEqual(
    groups[1].alerts.map((x) => x.id),
    ['a-4', 'a-2']
  );
  assert.equal(groups[1].hasBlockedStatus, true);

  // Summary previousReportCount is independent from alertCountOnCard
  const summaryWithShortCode = normalizeCarAlertVisitorSummary({
    visitor_device_id: 'vd-alpha',
    visitor_code: 'QZ-LEGACY-0001',
    display_code: 'QZ-K7M9-P2R4',
    previous_report_count: 0,
  });
  assert.equal(summaryWithShortCode?.previousReportCount, 0);
  assert.equal(summaryWithShortCode?.displayCode, 'QZ-K7M9-P2R4');
  assert.notEqual(groups[0].alertCountOnCard, summaryWithShortCode?.previousReportCount);
});

test('7 & 8: Reporting and local blocking continue using the original visitor_device_id (never short display_code)', async () => {
  const calls: Array<{ fn: string; params?: Record<string, unknown> }> = [];
  const client: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    rpc: async (fn, params) => {
      calls.push({ fn, params });
      return { data: { ok: true }, error: null };
    },
  };

  const originalVisitorDeviceId = '99999999-8888-4777-8666-555555555555';

  const reportRes = await executeSubmitCarVisitorReport(client, {
    cardId: 'card-42',
    visitorDeviceId: originalVisitorDeviceId,
    category: 'spam',
    details: 'تنبيهات متكررة',
  });
  assert.equal(reportRes.ok, true);

  const blockRes = await executeBlockCarVisitorByCardOwner(client, {
    cardId: 'card-42',
    visitorDeviceId: originalVisitorDeviceId,
    reason: 'إزعاج متكرر',
  });
  assert.equal(blockRes.ok, true);

  assert.equal(calls[0].fn, 'submit_car_visitor_report');
  assert.equal(calls[0].params?.p_visitor_device_id, originalVisitorDeviceId);
  assert.equal(calls[1].fn, 'block_car_visitor_by_card_owner');
  assert.equal(calls[1].params?.p_visitor_device_id, originalVisitorDeviceId);
});

test('10: No sensitive technical fields are leaked by normalizers or rendered in UI', () => {
  const parsed = normalizeCarAlertVisitorDisplayCode({
    visitor_device_id: 'vd-1',
    display_code: 'qz-k7m9-p2r4',
    visitor_key_hash: 'secret_vk_hash',
    network_hash: 'secret_net_hash',
    device_metadata: { ua: 'SecretBrowser/1.0', ip: '198.51.100.7' },
  });
  assert.deepEqual(parsed, {
    visitorDeviceId: 'vd-1',
    displayCode: 'QZ-K7M9-P2R4',
  });

  // Invalid format rejected cleanly
  assert.equal(
    normalizeCarAlertVisitorDisplayCode({
      visitor_device_id: 'vd-1',
      display_code: 'QZ-0000-IIII',
    }),
    null
  );

  // UI contains clear distinction (not calling alerts "visits") and no technical fields
  const uiSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/cards/CarVisitorAlertsSection.tsx'),
    'utf8'
  );
  assert.equal(uiSource.includes('ليست عدد زيارات'), true);
  assert.equal(uiSource.includes('آخر تنبيه على الكارت'), true);
  assert.equal(uiSource.includes('VisitorVisualFingerprint'), true);
  assert.equal(/visitor_key_hash|network_hash|device_metadata|ip_address|imei/i.test(uiSource), false);
});

test('11 & 12: Companion display-code RPC restricts access strictly to active card owner and grants zero internal table privileges', async () => {
  const sql = stripSqlComments(fs.readFileSync(SHORT_CODE_MIGRATION_PATH, 'utf8'));

  // SECURITY DEFINER + empty search_path + ownership check
  assert.match(sql, /FUNCTION\s+public\.get_car_alert_visitor_display_code\s*\(\s*p_alert_id\s+uuid\s*\)/i);
  assert.match(sql, /SECURITY\s+DEFINER/i);
  assert.match(sql, /SET\s+search_path\s*=\s*''/i);
  assert.match(sql, /ca\.user_id\s*=\s*auth\.uid\(\)/i);
  assert.match(sql, /ca\.deactivated_at\s+IS\s+NULL/i);
  assert.match(sql, /auth\.uid\(\)\s+IS\s+NOT\s+NULL/i);

  // Grants ONLY authenticated on public RPC; revokes PUBLIC/anon on public RPC and ALL roles on private helpers
  assert.match(
    sql,
    /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.get_car_alert_visitor_display_code\(uuid\)\s+FROM\s+PUBLIC/i
  );
  assert.match(
    sql,
    /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.get_car_alert_visitor_display_code\(uuid\)\s+FROM\s+anon/i
  );
  assert.match(
    sql,
    /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.get_car_alert_visitor_display_code\(uuid\)\s+TO\s+authenticated/i
  );
  assert.match(
    sql,
    /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+private\.generate_car_visitor_display_code\(\)\s+FROM\s+authenticated/i
  );
  assert.match(
    sql,
    /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+private\.enforce_car_visitor_display_code\(\)\s+FROM\s+authenticated/i
  );

  // Zero grants on internal identity tables
  assert.equal(/GRANT\s+.*ON\s+(TABLE\s+)?(public\.)?(car_visitor_devices|car_visitor_reports|card_activations)/i.test(sql), false);
  assert.equal(/GRANT\s+.*TO\s+(anon|PUBLIC)/i.test(sql), false);

  // Missing RPC before migration returns MIGRATION_REQUIRED honestly (no fake fallback)
  const missingRpcClient: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    rpc: async () => ({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.get_car_alert_visitor_display_code' },
    }),
  };
  const resMissing = await executeFetchCarAlertVisitorDisplayCode(missingRpcClient, 'alert-1');
  assert.equal(resMissing.ok, false);
  assert.equal(resMissing.errorCode, 'MIGRATION_REQUIRED');

  // Foreign owner denied cleanly
  const deniedClient: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-2' } }, error: null }),
    },
    rpc: async () => ({
      data: [],
      error: null,
    }),
  };
  const resDenied = await executeFetchCarAlertVisitorDisplayCode(deniedClient, 'foreign-alert');
  assert.equal(resDenied.ok, false);
  assert.equal(resDenied.errorCode, 'RPC_INVALID_RESPONSE');
});

test('13: Concurrency-safe display_code SQL uses non-blocking advisory lock, scopes unique_violation strictly to display_code constraint, and locks down helper privileges', () => {
  const sql = stripSqlComments(fs.readFileSync(SHORT_CODE_MIGRATION_PATH, 'utf8'));

  // Non-blocking candidate-scoped transaction lock (fully schema-qualified under empty search_path)
  assert.match(
    sql,
    /pg_catalog\.pg_try_advisory_xact_lock\(\s*pg_catalog\.hashtextextended\('qreza:car_visitor_display_code:'\s*\|\|\s*v_candidate,\s*0\)\s*\)/i
  );

  // Backfill inspects GET STACKED DIAGNOSTICS and retries ONLY on public.car_visitor_devices.car_visitor_devices_display_code_key
  assert.match(sql, /GET\s+STACKED\s+DIAGNOSTICS/i);
  assert.match(sql, /v_constraint_name\s*=\s*CONSTRAINT_NAME/i);
  assert.match(sql, /v_table_name\s*=\s*TABLE_NAME/i);
  assert.match(sql, /v_schema_name\s*=\s*SCHEMA_NAME/i);
  assert.match(sql, /v_schema_name\s*=\s*'public'/i);
  assert.match(sql, /v_table_name\s*=\s*'car_visitor_devices'/i);
  assert.match(sql, /v_constraint_name\s*=\s*'car_visitor_devices_display_code_key'/i);

  // Unrelated unique_violation exceptions are explicitly re-raised (never swallowed)
  assert.match(sql, /RAISE;/);

  // Exhaustion raises clear error tagged with SQLSTATE 23505 and display_code constraint
  assert.match(
    sql,
    /USING\s+ERRCODE\s*=\s*'23505',\s*CONSTRAINT\s*=\s*'car_visitor_devices_display_code_key'/i
  );

  // Trigger delegates to private.pick_unique_car_visitor_display_code()
  assert.match(
    sql,
    /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+private\.pick_unique_car_visitor_display_code\(\)/i
  );
  assert.match(
    sql,
    /NEW\.display_code\s*:=\s*private\.pick_unique_car_visitor_display_code\(\)/i
  );

  // New helper is strictly revoked from PUBLIC, anon, and authenticated
  assert.match(
    sql,
    /REVOKE\s+ALL\s+ON\s+FUNCTION\s+private\.pick_unique_car_visitor_display_code\(\)\s+FROM\s+PUBLIC/i
  );
  assert.match(
    sql,
    /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+private\.pick_unique_car_visitor_display_code\(\)\s+FROM\s+anon/i
  );
  assert.match(
    sql,
    /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+private\.pick_unique_car_visitor_display_code\(\)\s+FROM\s+authenticated/i
  );

  // Post-checks cover all 3 private helpers
  assert.match(
    sql,
    /has_function_privilege\('authenticated',\s*'private\.pick_unique_car_visitor_display_code\(\)',\s*'EXECUTE'\)/i
  );
  assert.match(
    sql,
    /has_function_privilege\('authenticated',\s*'private\.enforce_car_visitor_display_code\(\)',\s*'EXECUTE'\)/i
  );
});

test('14 (Pure-logic simulation): Retries on display_code collision/lock, exhausts clearly at 16 attempts, re-raises unrelated constraint errors, and never alters existing codes', () => {
  // Note: Simulates PL/pgSQL control flow only; real multi-session PostgreSQL
  // concurrency cannot execute in this offline Node test runner.
  const MAX_ATTEMPTS = 16;

  interface PgLikeError {
    code: string;
    schema?: string;
    table?: string;
    constraint?: string;
    message: string;
  }

  function runBackfillUpdateForRow(params: {
    row: { id: string; displayCode: string | null; visitorCode: string };
    candidates: string[];
    lockedCandidates: Set<string>;
    existingCodes: Set<string>;
    injectedErrorOnAttempt?: (attempt: number, candidate: string) => PgLikeError | null;
  }): { attemptsUsed: number; assigned: string | null } {
    if (params.row.displayCode !== null) {
      return { attemptsUsed: 0, assigned: params.row.displayCode };
    }

    let attemptsUsed = 0;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      attemptsUsed = attempt;
      const candidate = params.candidates[attempt - 1];
      if (!candidate) {
        throw new Error('Test candidate queue exhausted');
      }

      if (params.lockedCandidates.has(candidate)) {
        continue;
      }

      try {
        const injected = params.injectedErrorOnAttempt?.(attempt, candidate) ?? null;
        if (injected) {
          throw injected;
        }
        if (params.existingCodes.has(candidate)) {
          throw {
            code: '23505',
            schema: 'public',
            table: 'car_visitor_devices',
            constraint: 'car_visitor_devices_display_code_key',
            message: 'duplicate key value violates unique constraint "car_visitor_devices_display_code_key"',
          } satisfies PgLikeError;
        }

        params.row.displayCode = candidate;
        params.existingCodes.add(candidate);
        return { attemptsUsed, assigned: candidate };
      } catch (err) {
        const pgErr = err as PgLikeError;
        const isDisplayCodeCollision =
          pgErr.code === '23505' &&
          pgErr.schema === 'public' &&
          pgErr.table === 'car_visitor_devices' &&
          pgErr.constraint === 'car_visitor_devices_display_code_key';

        if (isDisplayCodeCollision) {
          continue;
        }
        throw err;
      }
    }

    throw {
      code: '23505',
      schema: 'public',
      table: 'car_visitor_devices',
      constraint: 'car_visitor_devices_display_code_key',
      message: `Backfill failed: could not assign a unique display_code for visitor_device id ${params.row.id} after ${MAX_ATTEMPTS} attempts.`,
    } satisfies PgLikeError;
  }

  // Case A: Retries past locked candidate + colliding code, succeeds on attempt 3
  const rowA = { id: 'r-1', displayCode: null as string | null, visitorCode: 'QZ-OLD-0001' };
  const resultA = runBackfillUpdateForRow({
    row: rowA,
    candidates: ['QZ-LOCK-2222', 'QZ-COLL-3333', 'QZ-FREE-4444'],
    lockedCandidates: new Set(['QZ-LOCK-2222']),
    existingCodes: new Set(['QZ-COLL-3333']),
  });
  assert.equal(resultA.attemptsUsed, 3);
  assert.equal(resultA.assigned, 'QZ-FREE-4444');
  assert.equal(rowA.visitorCode, 'QZ-OLD-0001');

  // Case B: Exhausts 16 attempts and throws explicit 23505 error without partial mutation
  const rowB = { id: 'r-2', displayCode: null as string | null, visitorCode: 'QZ-OLD-0002' };
  assert.throws(
    () =>
      runBackfillUpdateForRow({
        row: rowB,
        candidates: Array.from({ length: 16 }, () => 'QZ-SAME-9999'),
        lockedCandidates: new Set(),
        existingCodes: new Set(['QZ-SAME-9999']),
      }),
    (err: unknown) => {
      const e = err as PgLikeError;
      return (
        e.code === '23505' &&
        e.constraint === 'car_visitor_devices_display_code_key' &&
        e.message.includes('after 16 attempts')
      );
    }
  );
  assert.equal(rowB.displayCode, null);

  // Case C: Unrelated unique constraint violation is NOT swallowed (aborts on attempt 1)
  const rowC = { id: 'r-3', displayCode: null as string | null, visitorCode: 'QZ-OLD-0003' };
  let callsC = 0;
  assert.throws(
    () =>
      runBackfillUpdateForRow({
        row: rowC,
        candidates: ['QZ-GOOD-5555', 'QZ-GOOD-6666'],
        lockedCandidates: new Set(),
        existingCodes: new Set(),
        injectedErrorOnAttempt: () => {
          callsC += 1;
          return {
            code: '23505',
            schema: 'public',
            table: 'car_visitor_devices',
            constraint: 'car_visitor_devices_visitor_key_hash_key',
            message: 'duplicate visitor_key_hash',
          };
        },
      }),
    (err: unknown) =>
      (err as PgLikeError).constraint === 'car_visitor_devices_visitor_key_hash_key'
  );
  assert.equal(callsC, 1);
  assert.equal(rowC.displayCode, null);

  // Case D: Unrelated non-23505 DB error is NOT swallowed
  const rowD = { id: 'r-4', displayCode: null as string | null, visitorCode: 'QZ-OLD-0004' };
  assert.throws(
    () =>
      runBackfillUpdateForRow({
        row: rowD,
        candidates: ['QZ-GOOD-7777'],
        lockedCandidates: new Set(),
        existingCodes: new Set(),
        injectedErrorOnAttempt: () => ({
          code: '23514',
          schema: 'public',
          table: 'car_visitor_devices',
          constraint: 'some_other_check',
          message: 'check constraint failed',
        }),
      }),
    (err: unknown) => (err as PgLikeError).code === '23514'
  );
  assert.equal(rowD.displayCode, null);

  // Case E: Existing display_code is never altered
  const rowE = { id: 'r-5', displayCode: 'QZ-KEEP-8888', visitorCode: 'QZ-OLD-0005' };
  const resultE = runBackfillUpdateForRow({
    row: rowE,
    candidates: ['QZ-DIFF-9999'],
    lockedCandidates: new Set(),
    existingCodes: new Set(['QZ-KEEP-8888']),
  });
  assert.equal(resultE.attemptsUsed, 0);
  assert.equal(resultE.assigned, 'QZ-KEEP-8888');
  assert.equal(rowE.visitorCode, 'QZ-OLD-0005');
});
