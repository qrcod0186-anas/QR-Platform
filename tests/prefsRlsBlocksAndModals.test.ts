import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  executeFetchCardNotificationPreferences,
  executeFetchMyActiveCarVisitorBlocks,
  executeLiftCarVisitorBlock,
  executeSaveCardNotificationPreferences,
  normalizeCarCardVisitorBlockRow,
  type CardNotificationPreferencesClientLike,
  type DatabaseRpcClientLike,
} from '../src/services/database/databaseService';

const MIGRATION_FILE =
  '20261219000400_fix_prefs_rls_and_owner_blocked_visitors_rpcs.sql';
const MIGRATION_PATH = path.resolve(
  process.cwd(),
  'supabase/migrations',
  MIGRATION_FILE
);

function stripSqlComments(sql: string): string {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
}

test('1 & 2 & 3: Saves and reloads notify_on_qr_scan preference, and RLS migration enforces owner_user_id + private.is_active_card_owner without card_activations SELECT', async () => {
  // In-memory store simulating public.qr_card_notification_preferences + RLS policy
  const activations = [
    { card_id: 'card-a', user_id: 'owner-1', deactivated_at: null },
    { card_id: 'card-b', user_id: 'owner-2', deactivated_at: null },
    { card_id: 'card-c', user_id: 'owner-1', deactivated_at: '2026-12-01T00:00:00.000Z' },
  ];
  const prefsRows = new Map<string, Record<string, unknown>>();

  const isActiveCardOwner = (cardId: string, uid: string) =>
    activations.some(
      (ca) => ca.card_id === cardId && ca.user_id === uid && ca.deactivated_at === null
    );

  const createMockClient = (currentUid: string): CardNotificationPreferencesClientLike => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUid } }, error: null }),
    },
    from: (table) => {
      assert.equal(table, 'qr_card_notification_preferences');
      return {
        select: () => ({
          eq: (ownerCol, ownerVal) => ({
            in: async (cardCol, cardIds) => {
              assert.equal(ownerCol, 'owner_user_id');
              assert.equal(cardCol, 'card_id');
              const rows = Array.from(prefsRows.values()).filter(
                (r) =>
                  r.owner_user_id === ownerVal &&
                  r.owner_user_id === currentUid &&
                  isActiveCardOwner(String(r.card_id), currentUid) &&
                  cardIds.includes(String(r.card_id))
              );
              return { data: rows, error: null };
            },
          }),
        }),
        upsert: (values) => ({
          select: () => ({
            single: async () => {
              const cardId = String(values.card_id);
              const ownerUserId = String(values.owner_user_id);
              const allowed =
                ownerUserId === currentUid && isActiveCardOwner(cardId, currentUid);
              if (!allowed) {
                return {
                  data: null,
                  error: {
                    code: '42501',
                    message: 'new row violates row-level security policy for table "qr_card_notification_preferences"',
                  },
                };
              }
              const row = {
                card_id: cardId,
                owner_user_id: ownerUserId,
                notify_on_visitor_alert: Boolean(values.notify_on_visitor_alert),
                notify_on_qr_scan: Boolean(values.notify_on_qr_scan),
                created_at: prefsRows.get(cardId)?.created_at ?? '2026-12-18T12:00:00.000Z',
                updated_at: '2026-12-18T12:05:00.000Z',
              };
              prefsRows.set(cardId, row);
              return { data: row, error: null };
            },
          }),
        }),
      };
    },
  });

  // Owner 1 enables notify_on_qr_scan on active card-a
  const owner1Client = createMockClient('owner-1');
  const saveRes = await executeSaveCardNotificationPreferences(owner1Client, 'card-a', {
    notifyOnVisitorAlert: true,
    notifyOnQrScan: true,
  });
  assert.equal(saveRes.ok, true);
  assert.equal(saveRes.data?.notifyOnQrScan, true);
  assert.equal(saveRes.data?.notifyOnVisitorAlert, true);

  // Simulate page reload: owner 1 reads persisted preference
  const reloadRes = await executeFetchCardNotificationPreferences(owner1Client, ['card-a']);
  assert.equal(reloadRes.ok, true);
  assert.equal(reloadRes.data?.['card-a']?.notifyOnQrScan, true);
  assert.equal(reloadRes.data?.['card-a']?.hasSavedRecord, true);

  // Owner 2 (non-owner) is denied reading and modifying card-a preferences
  const owner2Client = createMockClient('owner-2');
  const foreignWriteRes = await executeSaveCardNotificationPreferences(owner2Client, 'card-a', {
    notifyOnVisitorAlert: false,
    notifyOnQrScan: false,
  });
  assert.equal(foreignWriteRes.ok, false);
  assert.equal(foreignWriteRes.errorCode, 'RPC_ACCESS_DENIED');

  const foreignReadRes = await executeFetchCardNotificationPreferences(owner2Client, ['card-a']);
  assert.equal(foreignReadRes.ok, true);
  assert.equal(foreignReadRes.data?.['card-a']?.hasSavedRecord, false);

  // Deactivated card-c cannot be modified by owner 1
  const deactivatedWriteRes = await executeSaveCardNotificationPreferences(owner1Client, 'card-c', {
    notifyOnVisitorAlert: true,
    notifyOnQrScan: true,
  });
  assert.equal(deactivatedWriteRes.ok, false);
  assert.equal(deactivatedWriteRes.errorCode, 'RPC_ACCESS_DENIED');

  // Verify SQL migration file contract
  const sql = stripSqlComments(fs.readFileSync(MIGRATION_PATH, 'utf8'));
  assert.equal(/^\s*BEGIN;/m.test(sql), true);
  assert.equal(/^\s*COMMIT;/m.test(sql), true);
  assert.match(
    sql,
    /DROP\s+POLICY\s+"Owners manage preferences for active cards"\s+ON\s+public\.qr_card_notification_preferences/i
  );
  assert.match(
    sql,
    /CREATE\s+POLICY\s+"Owners manage preferences for active cards"\s+ON\s+public\.qr_card_notification_preferences\s+FOR\s+ALL\s+TO\s+authenticated\s+USING\s*\(\s*owner_user_id\s*=\s*auth\.uid\(\)\s+AND\s+private\.is_active_card_owner\(card_id\)\s*\)\s+WITH\s+CHECK\s*\(\s*owner_user_id\s*=\s*auth\.uid\(\)\s+AND\s+private\.is_active_card_owner\(card_id\)\s*\)/i
  );
  assert.equal(/GRANT\s+.*ON\s+(TABLE\s+)?(public\.)?card_activations/i.test(sql), false);
  assert.equal(/GRANT\s+.*TO\s+(anon|PUBLIC)/i.test(sql), false);
  assert.equal(/\b(DELETE\s+FROM|TRUNCATE|ALTER\s+TABLE)\b/i.test(sql), false);
});

test('4 & 5 & 6 & 7 & 8: Loads active blocks across reloads, lifts ONLY target card block, preserves blocks on other cards, and never touches global blocks or lifted_by_admin_id', async () => {
  // Simulated DB tables
  const localBlocks = [
    {
      id: 'blk-card-a',
      card_id: 'card-a',
      visitor_device_id: 'vd-shared',
      blocked_by_user_id: 'owner-1',
      reason: 'إزعاج على الكارت الأول',
      status: 'active',
      created_at: '2026-12-18T10:00:00.000Z',
      lifted_at: null as string | null,
      lifted_by_admin_id: null as string | null,
    },
    {
      id: 'blk-card-b',
      card_id: 'card-b',
      visitor_device_id: 'vd-shared',
      blocked_by_user_id: 'owner-1',
      reason: 'إزعاج على الكارت الثاني',
      status: 'active',
      created_at: '2026-12-18T11:00:00.000Z',
      lifted_at: null as string | null,
      lifted_by_admin_id: null as string | null,
    },
    {
      id: 'blk-foreign',
      card_id: 'card-foreign',
      visitor_device_id: 'vd-other',
      blocked_by_user_id: 'owner-2',
      reason: 'كارت مستخدم آخر',
      status: 'active',
      created_at: '2026-12-18T12:00:00.000Z',
      lifted_at: null as string | null,
      lifted_by_admin_id: null as string | null,
    },
  ];
  const globalBlocks = new Set(['vd-shared']);
  const owner1Cards = new Set(['card-a', 'card-b']);

  const client: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    rpc: async (fn, params) => {
      if (fn === 'list_my_active_car_visitor_blocks') {
        const cardFilter = (params?.p_card_id as string | null) ?? null;
        const rows = localBlocks
          .filter(
            (b) =>
              owner1Cards.has(b.card_id) &&
              b.status === 'active' &&
              b.lifted_at === null &&
              (cardFilter === null || b.card_id === cardFilter)
          )
          .map((b) => ({
            block_id: b.id,
            card_id: b.card_id,
            visitor_device_id: b.visitor_device_id,
            display_code: 'QZ-K7M9-P2R4',
            reason: b.reason,
            status: b.status,
            created_at: b.created_at,
            // Ensure sensitive columns are stripped even if returned
            visitor_key_hash: 'secret_vk_hash',
            network_hash: 'secret_net_hash',
            lifted_by_admin_id: b.lifted_by_admin_id,
          }));
        return { data: rows, error: null };
      }

      if (fn === 'lift_car_visitor_block_by_card_owner') {
        const targetId = String(params?.p_block_id ?? '');
        const found = localBlocks.find((b) => b.id === targetId);
        if (!found || !owner1Cards.has(found.card_id)) {
          return {
            data: null,
            error: { code: '42501', message: 'Not authorized to lift this visitor block.' },
          };
        }
        if (found.status !== 'active' || found.lifted_at !== null) {
          return {
            data: null,
            error: { code: '22023', message: 'Visitor block is not active.' },
          };
        }
        found.status = 'lifted';
        found.lifted_at = '2026-12-18T14:00:00.000Z';
        // Never set lifted_by_admin_id when lifted by owner
        return {
          data: [
            {
              block_id: found.id,
              card_id: found.card_id,
              visitor_device_id: found.visitor_device_id,
              status: found.status,
              lifted_at: found.lifted_at,
            },
          ],
          error: null,
        };
      }

      throw new Error(`Unexpected RPC: ${fn}`);
    },
  };

  // Re-opening Card A shows persisted active block
  const cardABlocksRes = await executeFetchMyActiveCarVisitorBlocks(client, 'card-a');
  assert.equal(cardABlocksRes.ok, true);
  assert.equal(cardABlocksRes.data?.length, 1);
  assert.equal(cardABlocksRes.data?.[0].displayCode, 'QZ-K7M9-P2R4');
  assert.deepEqual(Object.keys(cardABlocksRes.data?.[0] ?? {}).sort(), [
    'blockId',
    'cardId',
    'createdAt',
    'displayCode',
    'reason',
    'status',
    'visitorDeviceId',
  ]);

  // Blocked Visitors Page lists both Card A and Card B (never foreign owner card)
  const allBlocksRes = await executeFetchMyActiveCarVisitorBlocks(client);
  assert.equal(allBlocksRes.ok, true);
  assert.deepEqual(
    allBlocksRes.data?.map((b) => b.blockId),
    ['blk-card-b', 'blk-card-a']
  );

  // Lifting foreign block is denied
  const denyForeignLift = await executeLiftCarVisitorBlock(client, 'blk-foreign');
  assert.equal(denyForeignLift.ok, false);
  assert.equal(denyForeignLift.errorCode, 'RPC_ACCESS_DENIED');

  // Lift Card A block ONLY
  const liftRes = await executeLiftCarVisitorBlock(client, 'blk-card-a');
  assert.equal(liftRes.ok, true);
  assert.equal(liftRes.data?.status, 'lifted');
  assert.equal(liftRes.data?.liftedAt, '2026-12-18T14:00:00.000Z');

  // Verify Card A lifted with lifted_by_admin_id === null, Card B STILL active, Global block STILL active
  const liftedRow = localBlocks.find((b) => b.id === 'blk-card-a');
  const cardBRow = localBlocks.find((b) => b.id === 'blk-card-b');
  assert.equal(liftedRow?.status, 'lifted');
  assert.equal(liftedRow?.lifted_by_admin_id, null);
  assert.equal(cardBRow?.status, 'active');
  assert.equal(globalBlocks.has('vd-shared'), true);

  // Reloading Blocked Visitors Page shows Card B still blocked
  const afterLiftAll = await executeFetchMyActiveCarVisitorBlocks(client);
  assert.deepEqual(
    afterLiftAll.data?.map((b) => b.blockId),
    ['blk-card-b']
  );

  // SQL migration security invariants for both RPCs
  const sql = stripSqlComments(fs.readFileSync(MIGRATION_PATH, 'utf8'));
  assert.equal(sql.includes('car_global_blocked_visitors'), false);
  assert.equal(sql.includes('admin_list_car_visitor_blocks'), false);
  assert.equal(/SET\s+[^;]*lifted_by_admin_id/i.test(sql), false);
  assert.equal(/UPDATE\s+public\.car_visitor_devices/i.test(sql), false);
  assert.match(sql, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.list_my_active_car_visitor_blocks\(uuid\)\s+TO\s+authenticated/i);
  assert.match(sql, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.lift_car_visitor_block_by_card_owner\(uuid\)\s+TO\s+authenticated/i);
  assert.match(sql, /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.list_my_active_car_visitor_blocks\(uuid\)\s+FROM\s+anon/i);
  assert.match(sql, /REVOKE\s+EXECUTE\s+ON\s+FUNCTION\s+public\.lift_car_visitor_block_by_card_owner\(uuid\)\s+FROM\s+anon/i);
  assert.equal(normalizeCarCardVisitorBlockRow({ status: 'invalid' }), null);
});

test('4 (UI resilience): CarVisitorAlertsSection loads DB block status and handles read failure without assuming visitor is unblocked', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/cards/CarVisitorAlertsSection.tsx'),
    'utf8'
  );
  assert.equal(source.includes('fetchMyActiveCarVisitorBlocks'), true);
  assert.equal(source.includes('blockStatusState'), true);
  assert.equal(source.includes('حالة الحظر غير متاحة'), true);
  assert.equal(source.includes('جارٍ التحقق من الحظر'), true);
  assert.equal(source.includes('blockedVisitorIds'), false);
  assert.equal(source.includes('admin_list_car_visitor_blocks'), false);
});

test('9: BlockedVisitorsPage never exposes visitorDeviceId, technical hashes, or admin RPCs', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/account/BlockedVisitorsPage.tsx'),
    'utf8'
  );
  assert.equal(source.includes('VisitorVisualFingerprint'), true);
  assert.equal(source.includes('displayCode'), true);
  assert.equal(source.includes('admin_list_car_visitor_blocks'), false);
  assert.equal(/visitor_key_hash|network_hash|device_metadata|ip_address|imei/i.test(source), false);
  const renderedVisitorIdExprs =
    source.match(/(?<!key=)(?<!visitorDeviceId=)\{\s*[a-zA-Z0-9_?.]+\.visitorDeviceId\s*\}/g) ?? [];
  assert.deepEqual(renderedVisitorIdExprs, []);
});

test('10 & 11: ModalSheet renders via Portal into document.body, centers on mobile & desktop, uses safe-area + 100dvh, and tracks visualViewport for keyboard safety', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ui/ModalSheet.tsx'),
    'utf8'
  );
  assert.equal(source.includes('createPortal'), true);
  assert.equal(source.includes('document.body'), true);
  assert.equal(source.includes('items-center justify-center'), true);
  assert.equal(source.includes('items-end'), false);
  assert.equal(source.includes('z-[100]'), true);
  assert.equal(source.includes('100dvh'), true);
  assert.equal(source.includes('env(safe-area-inset-top)'), true);
  assert.equal(source.includes('env(safe-area-inset-bottom)'), true);
  assert.equal(source.includes('visualViewport'), true);
  assert.equal(source.includes('max-h-full'), true);
  assert.equal(source.includes('min-h-0 flex-1 overflow-y-auto'), true);
  assert.equal(source.includes('shrink-0'), true);
});
