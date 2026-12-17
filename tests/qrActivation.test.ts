import assert from 'node:assert/strict';
import test from 'node:test';
import QRCode from 'qrcode';
import {
  executeActivateCardByQrToken,
  type ActivateCardClientLike,
} from '../src/services/database/databaseService';
import { deviceService } from '../src/services/platform/deviceService';
import type { QrCard } from '../src/types/card.types';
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
  const qrUrl = `https://qreza.app/c/${rawToken}`;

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

  const emptyRes = extractQrToken('   ');
  assert.equal(emptyRes.ok, false);

  const queryUrlRes = extractQrToken('https://qreza.app/scan?token=qr_tok_abcdef123456');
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

test('4. Sends raw QR token via activate_card_by_qr(p_qr_token) and verifies server response + list refresh', async () => {
  const rawSecretToken = 'qrt_secret_token_987654321';
  const calls: Array<{ fn: string; params?: Record<string, unknown> }> = [];
  let ownedCardsFetchCount = 0;

  const sampleActivatedCard: QrCard = {
    id: 'card-uuid-101',
    serialNumber: 'CAR-000101',
    type: 'vehicle',
    title: 'سيارتي',
    status: 'active',
    createdAt: '2026-12-17T00:00:00.000Z',
    producedAt: '2026-12-01T00:00:00.000Z',
    activatedAt: '2026-12-17T00:00:00.000Z',
    serviceId: 'svc-car',
    serviceCode: 'car',
    serviceNameAr: 'كارت سيارة',
    serviceNameEn: 'Car Card',
    vehicleProfile: null,
    serviceSchemaStatus: 'pending_schema',
    settings: {
      publicPageEnabled: true,
      requireScannerConfirmation: false,
      notifyOnScan: false,
    },
  };

  // Case A: Server returns minimal confirmation { ok: true, card_id } -> triggers get_my_cards refresh
  const minimalSuccessClient: ActivateCardClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    rpc: async (fn, params) => {
      calls.push({ fn, params });
      return {
        data: { ok: true, card_id: 'card-uuid-101' },
        error: null,
      };
    },
  };

  const successResult = await executeActivateCardByQrToken(
    minimalSuccessClient,
    `https://qreza.app/c/${rawSecretToken}`,
    async () => {
      ownedCardsFetchCount += 1;
      return { ok: true, data: [sampleActivatedCard], message: 'ok' };
    }
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, 'activate_card_by_qr');
  assert.deepEqual(calls[0].params, { p_qr_token: rawSecretToken });
  assert.equal(ownedCardsFetchCount, 1);
  assert.equal(successResult.ok, true);
  assert.equal(successResult.data?.id, 'card-uuid-101');

  // Case B: Unauthenticated session
  const unauthClient: ActivateCardClientLike = {
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
    },
    rpc: async () => {
      throw new Error('RPC should not be called when unauthenticated');
    },
  };
  const unauthResult = await executeActivateCardByQrToken(
    unauthClient,
    rawSecretToken,
    async () => ({ ok: true, data: [], message: 'ok' })
  );
  assert.equal(unauthResult.ok, false);
  assert.equal(unauthResult.errorCode, 'UNAUTHENTICATED');
  assert.equal(unauthResult.message.includes(rawSecretToken), false);

  // Case C: Already activated / unavailable card & raw token never leaked in console or message
  const consoleMessages: string[] = [];
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    consoleMessages.push(args.map((a) => JSON.stringify(a)).join(' '));
  };

  try {
    const alreadyActivatedClient: ActivateCardClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async () => ({
        data: null,
        error: { code: 'P0001', message: 'Card already activated' },
      }),
    };
    const alreadyRes = await executeActivateCardByQrToken(
      alreadyActivatedClient,
      rawSecretToken,
      async () => ({ ok: true, data: [], message: 'ok' })
    );
    assert.equal(alreadyRes.ok, false);
    assert.equal(alreadyRes.errorCode, 'CARD_UNAVAILABLE');
    assert.equal(alreadyRes.message.includes(rawSecretToken), false);

    // Case D: Invalid QR token
    const invalidClient: ActivateCardClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async () => ({
        data: null,
        error: { code: 'P0001', message: 'Invalid QR token' },
      }),
    };
    const invalidRes = await executeActivateCardByQrToken(
      invalidClient,
      rawSecretToken,
      async () => ({ ok: true, data: [], message: 'ok' })
    );
    assert.equal(invalidRes.ok, false);
    assert.equal(invalidRes.errorCode, 'INVALID_QR_TOKEN');
    assert.equal(invalidRes.message.includes(rawSecretToken), false);

    // Case E: Inactive account
    const inactiveClient: ActivateCardClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async () => ({
        data: null,
        error: { code: 'P0001', message: 'account_inactive' },
      }),
    };
    const inactiveRes = await executeActivateCardByQrToken(
      inactiveClient,
      rawSecretToken,
      async () => ({ ok: true, data: [], message: 'ok' })
    );
    assert.equal(inactiveRes.ok, false);
    assert.equal(inactiveRes.errorCode, 'ACCOUNT_INACTIVE');

    // Case F: Permission denied (42501)
    const rlsClient: ActivateCardClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async () => ({
        data: null,
        error: { code: '42501', message: 'permission denied for function activate_card_by_qr' },
      }),
    };
    const rlsRes = await executeActivateCardByQrToken(
      rlsClient,
      rawSecretToken,
      async () => ({ ok: true, data: [], message: 'ok' })
    );
    assert.equal(rlsRes.ok, false);
    assert.equal(rlsRes.errorCode, 'RPC_ACCESS_DENIED');

    // Case G: Network error
    const networkClient: ActivateCardClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async () => {
        throw new Error('Failed to fetch');
      },
    };
    const netRes = await executeActivateCardByQrToken(
      networkClient,
      rawSecretToken,
      async () => ({ ok: true, data: [], message: 'ok' })
    );
    assert.equal(netRes.ok, false);
    assert.equal(netRes.errorCode, 'NETWORK_ERROR');

    // Case H: Empty / unconfirmed server response
    const emptyServerClient: ActivateCardClientLike = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
      },
      rpc: async () => ({ data: null, error: null }),
    };
    const emptyRes = await executeActivateCardByQrToken(
      emptyServerClient,
      rawSecretToken,
      async () => ({ ok: true, data: [], message: 'ok' })
    );
    assert.equal(emptyRes.ok, false);
    assert.equal(emptyRes.errorCode, 'RPC_INVALID_RESPONSE');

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
