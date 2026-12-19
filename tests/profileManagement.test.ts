import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { User } from '@supabase/supabase-js';
import { ProfilePage } from '../src/pages/account/ProfilePage';
import {
  executeUpdateProfileDisplayName,
  executeUpdateProfilePhone,
  type ProfileClientLike,
  type ProfileDbErrorLike,
} from '../src/services/auth/authService';
import type { UserProfile } from '../src/types/user.types';

const USER_A_ID = '11111111-1111-4111-8111-111111111111';
const USER_B_ID = '22222222-2222-4222-8222-222222222222';

interface ProfileRow {
  id: string;
  display_name: string | null;
  phone_e164: string | null;
  avatar_url: string | null;
  city: string | null;
  account_status: string;
  created_at: string;
}

function makeAuthUser(id: string, email: string): User {
  return {
    id,
    email,
    app_metadata: { provider: 'email' },
    user_metadata: { full_name: 'Old Metadata Name' },
    aud: 'authenticated',
    created_at: '2026-01-10T10:00:00.000Z',
  } as User;
}

function makeInMemoryProfileClient(
  rows: ProfileRow[],
  currentUser: User | null,
  options?: {
    authError?: { message: string } | null;
    updateError?: ProfileDbErrorLike | null;
    selectError?: ProfileDbErrorLike | null;
    forceZeroRowsUpdated?: boolean;
    throwOnUpdate?: Error;
  }
) {
  const calls: Array<{
    op: 'select' | 'update';
    table: string;
    payload?: Record<string, unknown>;
    column: string;
    value: string;
    selectColumns: string;
  }> = [];

  const client: ProfileClientLike = {
    auth: {
      getUser: async () => ({
        data: { user: currentUser },
        error: options?.authError ?? null,
      }),
    },
    from: (table: string) => ({
      select: (selectColumns: string) => ({
        eq: (column: string, value: string) => ({
          maybeSingle: async () => {
            calls.push({ op: 'select', table, column, value, selectColumns });
            if (options?.selectError) {
              return { data: null, error: options.selectError };
            }
            const found =
              rows.find((row) => column === 'id' && row.id === value) ?? null;
            return { data: found ? { ...found } : null, error: null };
          },
        }),
      }),
      update: (payload: Record<string, unknown>) => ({
        eq: (column: string, value: string) => ({
          select: (selectColumns: string) => ({
            maybeSingle: async () => {
              calls.push({
                op: 'update',
                table,
                payload: { ...payload },
                column,
                value,
                selectColumns,
              });
              if (options?.throwOnUpdate) {
                throw options.throwOnUpdate;
              }
              if (options?.updateError) {
                return { data: null, error: options.updateError };
              }
              if (options?.forceZeroRowsUpdated) {
                return { data: null, error: null };
              }
              const target = rows.find((row) => column === 'id' && row.id === value);
              if (!target) {
                return { data: null, error: null };
              }
              if (Object.prototype.hasOwnProperty.call(payload, 'display_name')) {
                target.display_name = payload.display_name as string | null;
              }
              if (Object.prototype.hasOwnProperty.call(payload, 'phone_e164')) {
                target.phone_e164 = payload.phone_e164 as string | null;
              }
              return { data: { ...target }, error: null };
            },
          }),
        }),
      }),
    }),
  };

  return { client, calls };
}

test('1. Editing display_name updates ONLY public.profiles.display_name for current user and returns reloaded profile', async () => {
  const rows: ProfileRow[] = [
    {
      id: USER_A_ID,
      display_name: 'أنس القديم',
      phone_e164: '+201001234567',
      avatar_url: null,
      city: 'القاهرة',
      account_status: 'active',
      created_at: '2026-01-10T10:00:00.000Z',
    },
    {
      id: USER_B_ID,
      display_name: 'مستخدم آخر',
      phone_e164: '+966501112222',
      avatar_url: null,
      city: 'الرياض',
      account_status: 'active',
      created_at: '2026-01-12T10:00:00.000Z',
    },
  ];

  const userA = makeAuthUser(USER_A_ID, 'usera@example.com');
  const { client, calls } = makeInMemoryProfileClient(rows, userA);

  const res = await executeUpdateProfileDisplayName(client, '  أنس محمد الجديد  ');
  assert.equal(res.ok, true);
  assert.equal(res.data?.fullName, 'أنس محمد الجديد');
  assert.equal(res.data?.email, 'usera@example.com');

  const updateCalls = calls.filter((c) => c.op === 'update');
  assert.equal(updateCalls.length, 1);
  assert.equal(updateCalls[0].table, 'profiles');
  assert.equal(updateCalls[0].column, 'id');
  assert.equal(updateCalls[0].value, USER_A_ID);
  assert.deepEqual(updateCalls[0].payload, { display_name: 'أنس محمد الجديد' });

  // Verify no disallowed columns were sent
  assert.equal('id' in (updateCalls[0].payload ?? {}), false);
  assert.equal('account_status' in (updateCalls[0].payload ?? {}), false);
  assert.equal('phone_e164' in (updateCalls[0].payload ?? {}), false);

  // Verify reload select happened after confirmed update
  const selectCalls = calls.filter((c) => c.op === 'select');
  assert.equal(selectCalls.length, 1);
  assert.equal(selectCalls[0].table, 'profiles');
  assert.equal(selectCalls[0].value, USER_A_ID);

  // Verify other user is untouched
  assert.equal(rows[1].display_name, 'مستخدم آخر');
});

test('2 & 3. Editing phone_e164 validates with normalizePhoneToE164 and saves directly without OTP/SMS, persisting on reload', async () => {
  const rows: ProfileRow[] = [
    {
      id: USER_A_ID,
      display_name: 'أنس',
      phone_e164: '+201001234567',
      avatar_url: null,
      city: null,
      account_status: 'active',
      created_at: '2026-01-10T10:00:00.000Z',
    },
    {
      id: USER_B_ID,
      display_name: 'مستخدم آخر',
      phone_e164: '+966509998888',
      avatar_url: null,
      city: null,
      account_status: 'active',
      created_at: '2026-01-12T10:00:00.000Z',
    },
  ];

  const userA = makeAuthUser(USER_A_ID, 'usera@example.com');
  const { client, calls } = makeInMemoryProfileClient(rows, userA);

  // Invalid phone rejected before any DB call
  const invalidRes = await executeUpdateProfilePhone(client, '01001234567');
  assert.equal(invalidRes.ok, false);
  assert.equal(invalidRes.errorCode, 'INVALID_INPUT');
  assert.equal(calls.length, 0);

  // Valid 00-prefixed phone normalized to strict E.164 and saved directly
  const okRes = await executeUpdateProfilePhone(client, '00966 55-123-4567');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.data?.phone, '+966551234567');
  assert.equal(okRes.data?.phoneSource, 'profile');

  const updateCalls = calls.filter((c) => c.op === 'update');
  assert.equal(updateCalls.length, 1);
  assert.equal(updateCalls[0].table, 'profiles');
  assert.equal(updateCalls[0].column, 'id');
  assert.equal(updateCalls[0].value, USER_A_ID);
  assert.deepEqual(updateCalls[0].payload, { phone_e164: '+966551234567' });

  // Confirm no disallowed columns were sent
  assert.equal('id' in (updateCalls[0].payload ?? {}), false);
  assert.equal('account_status' in (updateCalls[0].payload ?? {}), false);
  assert.equal('display_name' in (updateCalls[0].payload ?? {}), false);

  // Simulate reopening / reloading profile after save
  const persistedRow = rows.find((r) => r.id === USER_A_ID);
  assert.equal(persistedRow?.phone_e164, '+966551234567');
  // Other user untouched
  assert.equal(rows[1].phone_e164, '+966509998888');
});

test('4. ProfilePage renders email as static read-only text with NO change-email button, NO email modal, and NO OTP phone flow', () => {
  const user: UserProfile = {
    id: USER_A_ID,
    fullName: 'أنس محمد',
    email: 'anas@example.com',
    pendingEmail: 'pending@example.com',
    phone: '+201001234567',
    pendingPhone: '+201099999999',
    phoneSource: 'metadata_temp',
    avatarUrl: null,
    accountStatus: 'active',
    authProvider: 'google',
    createdAt: '2026-01-10T10:00:00.000Z',
  };

  const html = renderToStaticMarkup(
    React.createElement(ProfilePage, {
      user,
      summary: {
        total: 2,
        active: 2,
        unactivated: 0,
        pendingActivation: 0,
        userPaused: 0,
        adminSuspended: 0,
        deactivated: 0,
        paused: 0,
        gifted: 0,
      },
      unreadNotificationsCount: 0,
      onNavigate: () => {},
      onProfileUpdated: async () => {},
      onSignOut: () => {},
    })
  );

  // Static email is rendered
  assert.equal(html.includes('anas@example.com'), true);
  // No email change trigger or pending email notice
  assert.equal(html.includes('تغيير'), false);
  assert.equal(html.includes('pending@example.com'), false);
  assert.equal(html.includes('بانتظار تأكيد'), false);
  // No OTP waiting notice or OTP instructions
  assert.equal(html.includes('OTP'), false);
  assert.equal(html.includes('رمز التحقق'), false);
  assert.equal(html.includes('+201099999999'), false);
  // Name and phone edit buttons still exist
  assert.equal(html.includes('تعديل الاسم'), true);
  assert.equal(html.includes('تحديث'), true);

  // Static source checks
  const root = process.cwd();
  const pageSrc = readFileSync(path.join(root, 'src/pages/account/ProfilePage.tsx'), 'utf8');
  assert.equal(pageSrc.includes('requestEmailUpdate'), false);
  assert.equal(pageSrc.includes('requestPhoneUpdate'), false);
  assert.equal(pageSrc.includes('verifyPhoneUpdateOtp'), false);
  assert.equal(pageSrc.includes('profile-edit-email'), false);
  assert.equal(pageSrc.includes('profile-phone-otp'), false);
  assert.equal(pageSrc.includes('updateUser'), false);
  assert.equal(pageSrc.includes('verifyOtp'), false);
  assert.equal(pageSrc.includes('car_vehicle_profiles'), false);
});

test('5. Rejects unauthenticated requests, RLS denials, 0-row updates, invalid names, and network errors without claiming success', async () => {
  const rows: ProfileRow[] = [
    {
      id: USER_A_ID,
      display_name: 'أنس',
      phone_e164: '+201001234567',
      avatar_url: null,
      city: null,
      account_status: 'active',
      created_at: '2026-01-10T10:00:00.000Z',
    },
  ];
  const userA = makeAuthUser(USER_A_ID, 'usera@example.com');

  // Null client
  assert.equal((await executeUpdateProfileDisplayName(null, 'أنس')).errorCode, 'ENV_NOT_CONFIGURED');
  assert.equal((await executeUpdateProfilePhone(null, '+201001234567')).errorCode, 'ENV_NOT_CONFIGURED');

  // Unauthenticated
  const unauthClient = makeInMemoryProfileClient(rows, null);
  const unauthName = await executeUpdateProfileDisplayName(unauthClient.client, 'اسم جديد');
  assert.equal(unauthName.ok, false);
  assert.equal(unauthName.errorCode, 'UNAUTHENTICATED');
  const unauthPhone = await executeUpdateProfilePhone(unauthClient.client, '+201111111111');
  assert.equal(unauthPhone.ok, false);
  assert.equal(unauthPhone.errorCode, 'UNAUTHENTICATED');
  assert.equal(unauthClient.calls.length, 0);

  // Invalid short name
  const shortClient = makeInMemoryProfileClient(rows, userA);
  const shortName = await executeUpdateProfileDisplayName(shortClient.client, 'أب');
  assert.equal(shortName.ok, false);
  assert.equal(shortName.errorCode, 'INVALID_INPUT');
  assert.equal(shortClient.calls.length, 0);

  // RLS 42501 error on update
  const rlsClient = makeInMemoryProfileClient(rows, userA, {
    updateError: { code: '42501', message: 'permission denied for table profiles' },
  });
  const rlsName = await executeUpdateProfileDisplayName(rlsClient.client, 'أنس الجديد');
  assert.equal(rlsName.ok, false);
  assert.equal(rlsName.errorCode, 'PROFILE_ACCESS_DENIED');
  const rlsPhone = await executeUpdateProfilePhone(rlsClient.client, '+201222222222');
  assert.equal(rlsPhone.ok, false);
  assert.equal(rlsPhone.errorCode, 'PROFILE_ACCESS_DENIED');
  assert.equal(rows[0].display_name, 'أنس');
  assert.equal(rows[0].phone_e164, '+201001234567');

  // 0 rows affected must NOT report success
  const zeroRowClient = makeInMemoryProfileClient(rows, userA, {
    forceZeroRowsUpdated: true,
  });
  const zeroName = await executeUpdateProfileDisplayName(zeroRowClient.client, 'أنس الجديد');
  assert.equal(zeroName.ok, false);
  assert.equal(zeroName.errorCode, 'PROFILE_ACCESS_DENIED');
  const zeroPhone = await executeUpdateProfilePhone(zeroRowClient.client, '+201222222222');
  assert.equal(zeroPhone.ok, false);
  assert.equal(zeroPhone.errorCode, 'PROFILE_ACCESS_DENIED');

  // Network throw
  const netClient = makeInMemoryProfileClient(rows, userA, {
    throwOnUpdate: new Error('Failed to fetch'),
  });
  const netName = await executeUpdateProfileDisplayName(netClient.client, 'أنس الجديد');
  assert.equal(netName.ok, false);
  assert.equal(netName.errorCode, 'NETWORK_ERROR');
  const netPhone = await executeUpdateProfilePhone(netClient.client, '+201222222222');
  assert.equal(netPhone.ok, false);
  assert.equal(netPhone.errorCode, 'NETWORK_ERROR');
});

test('6. authService preserves signIn, Google OAuth, password recovery, session handling, removes auth.updateUser/verifyOtp, and isolates from car tables', () => {
  const root = process.cwd();
  const authSrc = readFileSync(path.join(root, 'src/services/auth/authService.ts'), 'utf8');

  // No auth.updateUser or verifyOtp anywhere in authService.ts
  assert.equal(authSrc.includes('auth.updateUser'), false);
  assert.equal(authSrc.includes('verifyOtp'), false);
  assert.equal(authSrc.includes('requestPhoneUpdate'), false);
  assert.equal(authSrc.includes('verifyPhoneUpdateOtp'), false);
  assert.equal(authSrc.includes('requestEmailUpdate'), false);

  // Core auth & session flows remain intact
  assert.equal(authSrc.includes('getCurrentSessionState()'), true);
  assert.equal(authSrc.includes('subscribeToAuthChanges('), true);
  assert.equal(authSrc.includes('signIn(payload: LoginPayload)'), true);
  assert.equal(authSrc.includes('signInWithGoogle()'), true);
  assert.equal(authSrc.includes('handleOAuthCallbackUrl(url: string)'), true);
  assert.equal(authSrc.includes('signUp(payload: RegisterPayload)'), true);
  assert.equal(authSrc.includes('requestPasswordReset(payload: ForgotPasswordPayload)'), true);
  assert.equal(authSrc.includes('deleteAccountPermanently('), true);
  assert.equal(authSrc.includes('signOut()'), true);

  // No car tables touched by authService
  assert.equal(authSrc.includes('car_vehicle_profiles'), false);
  assert.equal(authSrc.includes('car_alert_preferences'), false);
  assert.equal(authSrc.includes('car_alert_types'), false);
});
