import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  executeBlockCarVisitorByCardOwner,
  executeFetchCarAlertVisitorSummary,
  executeFetchCarVisitorAlerts,
  executeSubmitCarVisitorReport,
  MAX_VISITOR_REPORT_DETAILS_LENGTH,
  normalizeCarAlertVisitorSummary,
  normalizeCarVisitorAlertRow,
  validateCarVisitorReportInput,
  type CarVisitorAlertsClientLike,
  type DatabaseRpcClientLike,
} from '../src/services/database/databaseService';

test('Phase 2.1: Fetches alerts strictly for the requested card_id and sorts newest-first', async () => {
  let selectedColumns = '';
  let eqArgs: [string, string] | null = null;
  let orderArgs: [string, { ascending?: boolean } | undefined] | null = null;

  const client: CarVisitorAlertsClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    from: (table) => {
      assert.equal(table, 'qr_card_visitor_alerts');
      return {
        select: (cols) => {
          selectedColumns = cols;
          return {
            eq: (col, val) => {
              eqArgs = [col, val];
              return {
                order: async (orderCol, opts) => {
                  orderArgs = [orderCol, opts];
                  return {
                    data: [
                      {
                        id: 'alert-old',
                        card_id: 'card-target',
                        visitor_device_id: 'vd-1',
                        alert_type: 'lights_on',
                        custom_details: 'المصابيح مضاءة',
                        status: 'open',
                        created_at: '2026-12-18T08:00:00.000Z',
                      },
                      {
                        id: 'alert-other-card',
                        card_id: 'card-other',
                        visitor_device_id: 'vd-9',
                        alert_type: 'blocking_vehicle',
                        custom_details: 'يجب استبعاده',
                        status: 'open',
                        created_at: '2026-12-18T11:00:00.000Z',
                      },
                      {
                        id: 'alert-new',
                        card_id: 'card-target',
                        visitor_device_id: 'vd-2',
                        alert_type: 'blocking_vehicle',
                        custom_details: null,
                        status: 'open',
                        created_at: '2026-12-18T10:00:00.000Z',
                      },
                    ],
                    error: null,
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  const res = await executeFetchCarVisitorAlerts(client, 'card-target');
  assert.equal(res.ok, true);
  assert.equal(
    selectedColumns,
    'id, card_id, visitor_device_id, alert_type, custom_details, status, created_at'
  );
  assert.deepEqual(eqArgs, ['card_id', 'card-target']);
  assert.deepEqual(orderArgs, ['created_at', { ascending: false }]);
  assert.deepEqual(
    res.data?.map((a) => a.id),
    ['alert-new', 'alert-old']
  );
});

test('Phase 2.2: Fetches visitor_code and previous_report_count via get_car_alert_visitor_summary RPC', async () => {
  let calledFn = '';
  let calledParams: Record<string, unknown> | undefined;

  const client: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    rpc: async (fn, params) => {
      calledFn = fn;
      calledParams = params;
      return {
        data: [
          {
            visitor_device_id: 'vd-42',
            visitor_code: 'QZ-8K4P-91',
            previous_report_count: 3,
          },
        ],
        error: null,
      };
    },
  };

  const res = await executeFetchCarAlertVisitorSummary(client, 'alert-123');
  assert.equal(res.ok, true);
  assert.equal(calledFn, 'get_car_alert_visitor_summary');
  assert.deepEqual(calledParams, { p_alert_id: 'alert-123' });
  assert.deepEqual(res.data, {
    visitorDeviceId: 'vd-42',
    visitorCode: 'QZ-8K4P-91',
    previousReportCount: 3,
  });
});

test('Phase 2.3: Strips all technical/sensitive visitor fields from alert and summary normalizers', () => {
  const alert = normalizeCarVisitorAlertRow(
    {
      id: 'alert-sec',
      card_id: 'card-1',
      visitor_device_id: 'vd-sec',
      alert_type: 'custom',
      custom_details: 'سيارة تغلق المخرج',
      status: 'open',
      created_at: '2026-12-18T12:00:00.000Z',
      ip_address: '203.0.113.42',
      network_hash: 'net_secret_hash',
      visitor_key_hash: 'vk_secret_hash',
      device_fingerprint: 'fp_secret',
      serial: 'SN-SECRET',
      imei: '356938035643809',
      phone: '+201000000000',
      user_agent: 'Mozilla/5.0',
    },
    'card-1'
  );

  assert.ok(alert);
  assert.deepEqual(Object.keys(alert).sort(), [
    'alertType',
    'cardId',
    'createdAt',
    'customDetails',
    'id',
    'status',
    'visitorDeviceId',
  ]);

  const summary = normalizeCarAlertVisitorSummary({
    visitor_device_id: 'vd-sec',
    visitor_code: 'QZ-ABCD-12',
    previous_report_count: '2',
    ip_address: '203.0.113.42',
    network_hash: 'net_secret_hash',
    visitor_key_hash: 'vk_secret_hash',
    device_details: { os: 'Android' },
  });

  assert.ok(summary);
  assert.deepEqual(Object.keys(summary).sort(), [
    'previousReportCount',
    'visitorCode',
    'visitorDeviceId',
  ]);
  assert.equal(summary.previousReportCount, 2);
});

test('Phase 2.4: Blocks reading alerts belonging to another owner via RLS error handling', async () => {
  const rlsDeniedClient: CarVisitorAlertsClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-2' } }, error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({
            data: null,
            error: { code: '42501', message: 'permission denied for table qr_card_visitor_alerts' },
          }),
        }),
      }),
    }),
  };

  const res = await executeFetchCarVisitorAlerts(rlsDeniedClient, 'foreign-card-id');
  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 'RPC_ACCESS_DENIED');
});

test('Phase 2.5 & 2.6: Local block calls block_car_visitor_by_card_owner ONLY with target card_id and handles errors', async () => {
  const calls: Array<{ fn: string; params?: Record<string, unknown> }> = [];

  const okClient: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    rpc: async (fn, params) => {
      calls.push({ fn, params });
      return { data: { ok: true }, error: null };
    },
  };

  const blockRes = await executeBlockCarVisitorByCardOwner(okClient, {
    cardId: 'card-only-this-one',
    visitorDeviceId: 'vd-7',
    reason: '  إرسال تنبيهات متكررة  ',
  });

  assert.equal(blockRes.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, 'block_car_visitor_by_card_owner');
  assert.deepEqual(calls[0].params, {
    p_card_id: 'card-only-this-one',
    p_visitor_device_id: 'vd-7',
    p_reason: 'إرسال تنبيهات متكررة',
  });

  // Never calls any global block function
  assert.equal(
    calls.some((c) => c.fn.toLowerCase().includes('global')),
    false
  );

  // Error handling returns ok=false without faking success
  const failClient: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-2' } }, error: null }),
    },
    rpc: async () => ({
      data: null,
      error: { code: '42501', message: 'not owner' },
    }),
  };

  const failRes = await executeBlockCarVisitorByCardOwner(failClient, {
    cardId: 'card-only-this-one',
    visitorDeviceId: 'vd-7',
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.errorCode, 'RPC_ACCESS_DENIED');
});

test('Phase 2.7: Report validation, missing EXECUTE grant rejection (never claims success), and SQL migration grants ONLY authenticated', async () => {
  // Validation: rejects unsupported category and >2000 char details
  assert.equal(
    validateCarVisitorReportInput({
      cardId: 'c1',
      visitorDeviceId: 'vd-1',
      category: 'unknown' as 'spam',
      details: 'test',
    }).ok,
    false
  );

  assert.equal(
    validateCarVisitorReportInput({
      cardId: 'c1',
      visitorDeviceId: 'vd-1',
      category: 'false_alert',
      details: 'أ'.repeat(MAX_VISITOR_REPORT_DETAILS_LENGTH + 1),
    }).ok,
    false
  );

  for (const cat of ['spam', 'harassment', 'false_alert', 'automation', 'other'] as const) {
    assert.equal(
      validateCarVisitorReportInput({
        cardId: 'c1',
        visitorDeviceId: 'vd-1',
        category: cat,
        details: '',
      }).ok,
      true
    );
  }

  // Simulate DEV current state: authenticated does NOT have EXECUTE on submit_car_visitor_report
  for (const errCode of ['42501', 'PGRST202']) {
    const noPermClient: DatabaseRpcClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
      },
      rpc: async () => ({
        data: null,
        error: {
          code: errCode,
          message:
            errCode === '42501'
              ? 'permission denied for function submit_car_visitor_report'
              : 'Could not find the function public.submit_car_visitor_report',
        },
      }),
    };

    const reportRes = await executeSubmitCarVisitorReport(noPermClient, {
      cardId: 'c1',
      visitorDeviceId: 'vd-1',
      category: 'spam',
      details: 'رسائل مزعجة',
    });

    assert.equal(reportRes.ok, false);
    assert.equal(reportRes.errorCode, 'RPC_ACCESS_DENIED');
    assert.equal(reportRes.message.includes('لم يتم تسجيل البلاغ'), true);
  }

  // Verify SQL migration file grants EXECUTE strictly to authenticated (and revokes PUBLIC/anon)
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261219000100_grant_submit_car_visitor_report_execute.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');
  assert.equal(sql.includes('submit_car_visitor_report'), true);
  assert.equal(sql.includes('GRANT EXECUTE ON FUNCTION %s TO authenticated'), true);
  assert.equal(sql.includes('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC'), true);
  assert.equal(sql.includes('REVOKE EXECUTE ON FUNCTION %s FROM anon'), true);
  assert.equal(/GRANT\s+EXECUTE\s+.*TO\s+(anon|PUBLIC)/i.test(sql), false);
  assert.equal(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i.test(sql), false);
});

test('Phase 2.8: Handles empty alerts list and missing visitor summary gracefully', async () => {
  const emptyClient: CarVisitorAlertsClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  };

  const emptyAlertsRes = await executeFetchCarVisitorAlerts(emptyClient, 'card-empty');
  assert.equal(emptyAlertsRes.ok, true);
  assert.deepEqual(emptyAlertsRes.data, []);

  const emptySummaryClient: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    rpc: async () => ({ data: null, error: null }),
  };

  const emptySummaryRes = await executeFetchCarAlertVisitorSummary(
    emptySummaryClient,
    'alert-missing-visitor'
  );
  assert.equal(emptySummaryRes.ok, false);
  assert.equal(emptySummaryRes.errorCode, 'RPC_INVALID_RESPONSE');
});

test('Phase 2.9: Ensures CarVisitorAlertsSection contains no global block calls, no service_role, and no technical field rendering', () => {
  const componentPath = path.resolve(
    process.cwd(),
    'src/components/cards/CarVisitorAlertsSection.tsx'
  );
  const source = fs.readFileSync(componentPath, 'utf8');

  assert.equal(source.includes('service_role'), false);
  assert.equal(/global_block|block_global/i.test(source), false);
  assert.equal(/network_hash|visitor_key_hash|device_fingerprint|imei/i.test(source), false);
  assert.equal(source.includes('group.visitorDeviceId'), true); // Passed to RPC, grouping, key, and fingerprint prop only
  const renderedVisitorIdExprs =
    source.match(/(?<!key=)(?<!visitorDeviceId=)\{\s*[a-zA-Z0-9_?.]+\.visitorDeviceId\s*\}/g) ?? [];
  assert.deepEqual(renderedVisitorIdExprs, []);
  assert.equal(source.includes('{alert.visitorDeviceId}'), false); // Never rendered in UI
  assert.equal(source.includes('{summary.visitorDeviceId}'), false); // Never rendered in UI
});
