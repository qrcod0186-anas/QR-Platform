import assert from 'node:assert/strict';
import test from 'node:test';
import QRCode from 'qrcode';
import {
  executeCardLifecycleAction,
  executeCompleteCarCardActivation,
  executeReleaseCardReservation,
  executeReserveCardByQrToken,
  executeUpdateCarVehicleProfile,
  mapRpcRowToQrCard,
  validateCarVehicleProfileInput,
  type DatabaseRpcClientLike,
} from '../src/services/database/databaseService';
import {
  executeFetchOwnerNotifications,
  normalizeOwnerNotificationRow,
  type NotificationsClientLike,
} from '../src/services/notifications/notificationsService';
import { deviceService } from '../src/services/platform/deviceService';
import type { QrCard } from '../src/types/card.types';
import { getCardStatusMeta, resolveEffectiveCardStatus } from '../src/utils/formatters';
import { decodeImageDataWithJsQr } from '../src/utils/qrDecoder';
import { extractQrToken } from '../src/utils/validators';

function renderQrToRgba(payload: string, inverted = false): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const moduleCount = qr.modules.size;
  const quietZone = 4;
  const scale = 8;
  const size = (moduleCount + quietZone * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4);

  const fg = inverted ? 255 : 0;
  const bg = inverted ? 0 : 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const mx = Math.floor(x / scale) - quietZone;
      const my = Math.floor(y / scale) - quietZone;
      const isDark =
        mx >= 0 &&
        my >= 0 &&
        mx < moduleCount &&
        my < moduleCount &&
        Boolean(qr.modules.get(my, mx));
      const color = isDark ? fg : bg;
      const idx = (y * size + x) * 4;
      data[idx] = color;
      data[idx + 1] = color;
      data[idx + 2] = color;
      data[idx + 3] = 255;
    }
  }

  return { data, width: size, height: size };
}

test('1. Decodes a real QR code image buffer using jsQR and extracts raw token', () => {
  const rawToken = 'qrt_live_9f8e7d6c5b4a3210';
  const qrUrl = `https://qreza.pages.dev/c/${rawToken}`;

  const normalBuffer = renderQrToRgba(qrUrl, false);
  const decodedNormal = decodeImageDataWithJsQr(
    normalBuffer.data,
    normalBuffer.width,
    normalBuffer.height
  );
  assert.equal(decodedNormal, qrUrl);

  const invertedBuffer = renderQrToRgba(rawToken, true);
  const decodedInverted = decodeImageDataWithJsQr(
    invertedBuffer.data,
    invertedBuffer.width,
    invertedBuffer.height
  );
  assert.equal(decodedInverted, rawToken);

  const parsedFromUrl = extractQrToken(decodedNormal!);
  assert.equal(parsedFromUrl.ok, true);
  if (parsedFromUrl.ok) {
    assert.equal(parsedFromUrl.token, rawToken);
  }

  const blankBuffer = new Uint8ClampedArray(64 * 64 * 4).fill(255);
  assert.equal(decodeImageDataWithJsQr(blankBuffer, 64, 64), null);
});

test('2. Rejects serial numbers alone and malformed inputs before RPC call', () => {
  for (const serialInput of ['123456', 'SN-1042', 'QRC-8492', 'CAR-00123']) {
    const res = extractQrToken(serialInput);
    assert.equal(res.ok, false, `Expected serial "${serialInput}" to be rejected`);
    if (!res.ok) {
      assert.equal(res.reason, 'serial_not_allowed');
    }
  }

  assert.equal(extractQrToken('   ').ok, false);

  const queryUrlRes = extractQrToken('https://qreza.pages.dev/scan?token=qr_tok_abcdef123456');
  assert.equal(queryUrlRes.ok, true);
  if (queryUrlRes.ok) {
    assert.equal(queryUrlRes.token, 'qr_tok_abcdef123456');
  }
});

test('3. Handles camera availability and permission denial states cleanly', async () => {
  const originalNavigator = globalThis.navigator;

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: undefined,
    });
    assert.equal(await deviceService.checkCameraSupport(), 'unsupported');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => ({} as MediaStream),
          enumerateDevices: async () => [{ kind: 'videoinput' }],
        },
        permissions: {
          query: async () => ({ state: 'denied' }),
        },
      },
    });
    assert.equal(await deviceService.checkCameraSupport(), 'permission_denied');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => ({} as MediaStream),
          enumerateDevices: async () => [{ kind: 'audioinput' }],
        },
      },
    });
    assert.equal(await deviceService.checkCameraSupport(), 'no_device');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => ({} as MediaStream),
          enumerateDevices: async () => [{ kind: 'videoinput' }],
        },
      },
    });
    assert.equal(await deviceService.checkCameraSupport(), 'available');
  } finally {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: originalNavigator,
    });
  }
});

test('4. Two-step QR activation: reserves card without premature activation, completes car profile, and handles failures', async () => {
  const rawSecretToken = 'qrt_secret_token_987654321';
  const calls: Array<{ fn: string; params?: Record<string, unknown> }> = [];
  const consoleMessages: string[] = [];
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    consoleMessages.push(args.map((a) => JSON.stringify(a)).join(' '));
  };

  try {
    const sampleActivatedCard: QrCard = {
      id: 'card-uuid-101',
      serialNumber: 'CAR-000101',
      type: 'vehicle',
      title: 'كامري 2024',
      status: 'active',
      createdAt: '2026-12-17T00:00:00.000Z',
      producedAt: '2026-12-01T00:00:00.000Z',
      activatedAt: '2026-12-17T00:00:00.000Z',
      serviceId: 'svc-car',
      serviceCode: 'car',
      serviceNameAr: 'كارت سيارة',
      serviceNameEn: 'Car Card',
      vehicleProfile: {
        vehicleLabel: 'كامري 2024',
        vehicleColor: 'أبيض',
        plateHint: '1234',
        showOwnerName: true,
        showVehicleLabel: true,
        showVehicleColor: true,
        showPlateHint: true,
        showPhone: true,
      },
      serviceSchemaStatus: 'configured',
      settings: {
        publicPageEnabled: true,
        requireScannerConfirmation: false,
        notifyOnScan: false,
      },
    };

    const twoStepClient: DatabaseRpcClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async (fn, params) => {
        calls.push({ fn, params });
        if (fn === 'reserve_card_for_activation') {
          return {
            data: {
              ok: true,
              reservation_id: 'res-uuid-1',
              card_id: 'card-uuid-101',
              serial_number: 'CAR-000101',
              service_code: 'car',
              service_name_ar: 'كارت سيارة',
              reserved_until: '2026-12-17T01:00:00.000Z',
            },
            error: null,
          };
        }
        if (fn === 'complete_card_activation_car') {
          return {
            data: { ok: true, card_id: 'card-uuid-101', status: 'active' },
            error: null,
          };
        }
        if (fn === 'release_card_reservation') {
          return { data: { ok: true }, error: null };
        }
        return { data: null, error: null };
      },
    };

    const reserveRes = await executeReserveCardByQrToken(
      twoStepClient,
      `https://qreza.pages.dev/c/${rawSecretToken}`
    );
    assert.equal(reserveRes.ok, true);
    assert.equal(reserveRes.data?.cardId, 'card-uuid-101');
    assert.equal(reserveRes.data?.reservationId, 'res-uuid-1');
    assert.equal(reserveRes.data?.serviceCode, 'car');
    assert.equal(calls[0].fn, 'reserve_card_for_activation');
    assert.deepEqual(calls[0].params, { p_qr_token: rawSecretToken });

    // Card activation must fail validation if vehicleLabel is empty (never activates without service data)
    const emptyLabelRes = await executeCompleteCarCardActivation(
      twoStepClient,
      'card-uuid-101',
      'res-uuid-1',
      {
        vehicleLabel: ' ',
        vehicleColor: '',
        plateHint: '',
        showOwnerName: true,
        showVehicleLabel: true,
        showVehicleColor: true,
        showPlateHint: true,
        showPhone: true,
      },
      async () => ({ ok: true, data: [], message: 'ok' })
    );
    assert.equal(emptyLabelRes.ok, false);
    assert.equal(emptyLabelRes.errorCode, 'INVALID_INPUT');

    // Valid completion saves profile & fetches verified active card
    const completeRes = await executeCompleteCarCardActivation(
      twoStepClient,
      'card-uuid-101',
      'res-uuid-1',
      {
        vehicleLabel: 'كامري 2024',
        vehicleColor: 'أبيض',
        plateHint: '1234',
        showOwnerName: true,
        showVehicleLabel: true,
        showVehicleColor: true,
        showPlateHint: true,
        showPhone: true,
      },
      async () => ({ ok: true, data: [sampleActivatedCard], message: 'ok' })
    );
    assert.equal(completeRes.ok, true);
    assert.equal(completeRes.data?.status, 'active');
    assert.equal(calls[1].fn, 'complete_card_activation_car');

    // Cancellation releases reservation cleanly
    const releaseRes = await executeReleaseCardReservation(
      twoStepClient,
      'card-uuid-101',
      'res-uuid-1'
    );
    assert.equal(releaseRes.ok, true);
    assert.equal(calls[2].fn, 'release_card_reservation');

    // Reservation conflict (held by another user)
    const conflictClient: DatabaseRpcClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-2' } }, error: null }),
      },
      rpc: async () => ({
        data: null,
        error: { code: 'P0001', message: 'reservation_conflict' },
      }),
    };
    const conflictRes = await executeReserveCardByQrToken(conflictClient, rawSecretToken);
    assert.equal(conflictRes.ok, false);
    assert.equal(conflictRes.errorCode, 'RESERVATION_CONFLICT');
    assert.equal(conflictRes.message.includes(rawSecretToken), false);

    // Reservation expired during completion keeps card unactivated
    const expiredClient: DatabaseRpcClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async () => ({
        data: null,
        error: { code: 'P0001', message: 'reservation_expired' },
      }),
    };
    const expiredRes = await executeCompleteCarCardActivation(
      expiredClient,
      'card-uuid-101',
      'res-uuid-1',
      {
        vehicleLabel: 'سيارة اختبار',
        vehicleColor: '',
        plateHint: '',
        showOwnerName: true,
        showVehicleLabel: true,
        showVehicleColor: true,
        showPlateHint: true,
        showPhone: true,
      },
      async () => ({ ok: true, data: [], message: 'ok' })
    );
    assert.equal(expiredRes.ok, false);
    assert.equal(expiredRes.errorCode, 'RESERVATION_EXPIRED');

    // Missing migration detection
    const missingRpcClient: DatabaseRpcClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async () => ({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function' },
      }),
    };
    const migRes = await executeReserveCardByQrToken(missingRpcClient, rawSecretToken);
    assert.equal(migRes.ok, false);
    assert.equal(migRes.errorCode, 'MIGRATION_REQUIRED');

    for (const logged of consoleMessages) {
      assert.equal(logged.includes(rawSecretToken), false, 'Raw QR token leaked to console');
    }
  } finally {
    console.error = origConsoleError;
  }
});

test('5. Prevents duplicate concurrent activation requests with synchronous guard', async () => {
  let rpcCount = 0;
  let isActivating = false;
  let lastToken: { token: string; at: number } | null = null;

  async function guardedActivate(rawInput: string) {
    if (isActivating) return 'blocked_concurrent';
    const parsed = extractQrToken(rawInput);
    if (!parsed.ok) return 'invalid';
    const now = Date.now();
    if (lastToken && lastToken.token === parsed.token && now - lastToken.at < 2500) {
      return 'blocked_duplicate';
    }
    isActivating = true;
    lastToken = { token: parsed.token, at: now };
    try {
      rpcCount += 1;
      await new Promise((r) => setTimeout(r, 25));
      return 'activated';
    } finally {
      isActivating = false;
    }
  }

  const [first, second] = await Promise.all([
    guardedActivate('qrt_duplicate_guard_test_1'),
    guardedActivate('qrt_duplicate_guard_test_1'),
  ]);
  const thirdImmediate = await guardedActivate('qrt_duplicate_guard_test_1');

  assert.equal(first, 'activated');
  assert.equal(second, 'blocked_concurrent');
  assert.equal(thirdImmediate, 'blocked_duplicate');
  assert.equal(rpcCount, 1);
});

test('6. Enforces card status distinction between user pause and admin suspension', () => {
  const userPausedCard = mapRpcRowToQrCard({
    card_id: 'c1',
    serial_number: 'CAR-01',
    status: 'user_paused',
    pause_reason: 'user',
    service_id: 's1',
    service_code: 'car',
  });
  assert.ok(userPausedCard);
  assert.equal(resolveEffectiveCardStatus(userPausedCard), 'user_paused');
  const userPausedMeta = getCardStatusMeta(
    resolveEffectiveCardStatus(userPausedCard),
    userPausedCard.pauseReason
  );
  assert.equal(userPausedMeta.canUserResume, true);
  assert.equal(userPausedMeta.isAdminLocked, false);

  const adminSuspendedCard = mapRpcRowToQrCard({
    card_id: 'c2',
    serial_number: 'CAR-02',
    status: 'admin_suspended',
    pause_reason: 'admin',
    service_id: 's1',
    service_code: 'car',
  });
  assert.ok(adminSuspendedCard);
  assert.equal(resolveEffectiveCardStatus(adminSuspendedCard), 'admin_suspended');
  const adminMeta = getCardStatusMeta(
    resolveEffectiveCardStatus(adminSuspendedCard),
    adminSuspendedCard.pauseReason
  );
  assert.equal(adminMeta.canUserResume, false);
  assert.equal(adminMeta.canUserPause, false);
  assert.equal(adminMeta.canUserEdit, false);
  assert.equal(adminMeta.isAdminLocked, true);
});

test('7. Card lifecycle actions: edit car profile, pause, block resume on admin suspension, deactivate, relinquish', async () => {
  const baseCard: QrCard = {
    id: 'c-life-1',
    serialNumber: 'CAR-777',
    type: 'vehicle',
    title: 'سيارة محدثة',
    status: 'active',
    createdAt: '2026-12-17T00:00:00.000Z',
    serviceId: 'svc-car',
    serviceCode: 'car',
    serviceSchemaStatus: 'configured',
    settings: {
      publicPageEnabled: true,
      requireScannerConfirmation: false,
      notifyOnScan: false,
    },
  };

  let currentCard: QrCard = { ...baseCard };

  const client: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    rpc: async (fn) => {
      if (fn === 'update_my_car_profile') {
        currentCard = { ...currentCard, title: 'هونداي أزيرا' };
        return { data: { ok: true }, error: null };
      }
      if (fn === 'pause_my_card') {
        currentCard = { ...currentCard, status: 'user_paused', pauseReason: 'user' };
        return { data: { ok: true }, error: null };
      }
      if (fn === 'resume_my_card') {
        return {
          data: null,
          error: { code: '42501', message: 'cannot resume admin_suspended card' },
        };
      }
      if (fn === 'deactivate_my_card') {
        currentCard = { ...currentCard, status: 'deactivated', vehicleProfile: null };
        return { data: { ok: true }, error: null };
      }
      if (fn === 'relinquish_my_card') {
        return { data: { ok: true }, error: null };
      }
      return { data: null, error: null };
    },
  };

  const fetchCards = async () => ({ ok: true, data: [currentCard], message: 'ok' });

  const editRes = await executeUpdateCarVehicleProfile(
    client,
    baseCard.id,
    {
      vehicleLabel: 'هونداي أزيرا',
      vehicleColor: 'أسود',
      plateHint: '9981',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: false,
      showPlateHint: true,
      showPhone: false,
    },
    fetchCards
  );
  assert.equal(editRes.ok, true);
  assert.equal(editRes.data?.title, 'هونداي أزيرا');

  const pauseRes = await executeCardLifecycleAction(client, baseCard.id, 'pause', fetchCards);
  assert.equal(pauseRes.ok, true);
  assert.equal(pauseRes.data?.status, 'user_paused');

  const blockedResume = await executeCardLifecycleAction(client, baseCard.id, 'resume', fetchCards);
  assert.equal(blockedResume.ok, false);
  assert.equal(blockedResume.errorCode, 'RPC_ACCESS_DENIED');

  const deactivateRes = await executeCardLifecycleAction(
    client,
    baseCard.id,
    'deactivate',
    fetchCards
  );
  assert.equal(deactivateRes.ok, true);
  assert.equal(deactivateRes.data?.status, 'deactivated');

  const relinquishRes = await executeCardLifecycleAction(
    client,
    baseCard.id,
    'relinquish',
    fetchCards
  );
  assert.equal(relinquishRes.ok, true);
});

test('8. Car vehicle profile input validation rejects short or oversized fields cleanly', () => {
  assert.equal(
    validateCarVehicleProfileInput({
      vehicleLabel: 'س',
      vehicleColor: '',
      plateHint: '',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: true,
      showPlateHint: true,
      showPhone: true,
    }).ok,
    false
  );

  const valid = validateCarVehicleProfileInput({
    vehicleLabel: '  تويوتا كورولا  ',
    vehicleColor: ' فضي ',
    plateHint: ' ح س ب 44 ',
    showOwnerName: true,
    showVehicleLabel: true,
    showVehicleColor: true,
    showPlateHint: false,
    showPhone: true,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data?.vehicleLabel, 'تويوتا كورولا');
  assert.equal(valid.data?.vehicleColor, 'فضي');
  assert.equal(valid.data?.plateHint, 'ح س ب 44');
});

test('9. Owner notifications normalization and missing-table resilience', async () => {
  const normalized = normalizeOwnerNotificationRow({
    id: 'notif-1',
    notification_type: 'car_alert',
    title: 'تنبيه بخصوص سيارتك',
    body: 'يرجى مراجعة موقع الوقوف',
    is_read: false,
    card_id: 'card-1',
    created_at: '2026-12-17T10:00:00.000Z',
  });
  assert.ok(normalized);
  assert.equal(normalized.type, 'car_alert');
  assert.equal(normalized.isRead, false);
  assert.equal(normalized.cardId, 'card-1');

  let queriedOwnerFilter: [string, string] | null = null;
  const okClient: NotificationsClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }),
    },
    from: () => ({
      select: () => ({
        eq: (column: string, value: string) => {
          queriedOwnerFilter = [column, value];
          return {
            order: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'notif-1',
                    owner_user_id: 'u1',
                    type: 'visitor_alert',
                    subject: 'مسح جديد',
                    message: 'تم مسح الكارت',
                    read_at: '2026-12-17T12:00:00.000Z',
                    created_at: '2026-12-17T11:00:00.000Z',
                  },
                ],
                error: null,
              }),
            }),
          };
        },
      }),
    }),
  };

  const fetchRes = await executeFetchOwnerNotifications(okClient);
  assert.equal(fetchRes.ok, true);
  assert.deepEqual(queriedOwnerFilter, ['owner_user_id', 'u1']);
  assert.equal(fetchRes.data?.length, 1);
  assert.equal(fetchRes.data?.[0].isRead, true);

  const missingTableClient: NotificationsClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: null,
              error: { code: 'PGRST205', message: 'Could not find the table owner_notifications' },
            }),
          }),
        }),
      }),
    }),
  };
  const missingRes = await executeFetchOwnerNotifications(missingTableClient);
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.errorCode, 'MIGRATION_REQUIRED');
});
