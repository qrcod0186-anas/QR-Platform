import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PersonalCardDetailsView,
  PersonalCardVisibilityList,
} from '../src/components/cards/PersonalCardDetailsView';
import { PersonalCardProfileForm } from '../src/components/cards/PersonalCardProfileForm';
import { cardServiceRegistry } from '../src/services/cards/cardServiceRegistry';
import {
  executeCompletePersonalCardActivationV1,
  executeFetchPersonalCardProfile,
  executeReserveCardByQrToken,
  executeUpdatePersonalCardProfile,
  mapRpcRowToQrCard,
  type DatabaseRpcClientLike,
  type PersonalCardProfilesClientLike,
} from '../src/services/database/databaseService';
import type {
  PersonalCardProfile,
  PersonalCardProfileInput,
  QrCard,
} from '../src/types/card.types';
import {
  createDefaultWorkingHours,
  getVisiblePersonalCardFields,
  parsePersonalCardProfileRow,
  validatePersonalCardProfileInput,
} from '../src/utils/personalCard';

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const OWNER_B = '22222222-2222-4222-8222-222222222222';
const CARD_PERSONAL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CARD_CAR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PROFILE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const RES_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function makeValidPersonalInput(
  overrides: Partial<PersonalCardProfileInput> = {}
): PersonalCardProfileInput {
  const hours = createDefaultWorkingHours();
  hours.sunday = { open: '09:00', close: '17:00', closed: false };
  hours.monday = { open: '18:00', close: '02:00', closed: false };

  return {
    honorific: 'د.',
    fullName: 'أحمد محمد علي',
    jobTitle: 'استشاري جراحة',
    bio: 'خبرة 12 عامًا في الجراحة العامة.',
    profilePhotoUrl: 'https://example.com/avatar.jpg',
    officeName: 'عيادة النور',
    workAddress: 'القاهرة، مصر الجديدة',
    googleMapsUrl: 'https://maps.google.com/?q=30.089,31.329',
    whatsappUrl: 'https://wa.me/201012345678',
    linkedinUrl: 'https://linkedin.com/in/ahmed-ali',
    instagramUrl: 'https://instagram.com/ahmed.ali',
    xUrl: 'https://x.com/ahmed_ali',
    email: 'ahmed@example.com',
    websiteUrl: 'https://ahmed-clinic.example.com',
    phoneNumbers: [
      { number: '01012345678', label: 'العيادة' },
      { number: '+966 55 123 4567', label: 'دولي' },
    ],
    additionalLinks: [
      { title: 'احجز موعدًا', url: 'https://booking.example.com' },
      { title: 'مقالاتي', url: 'https://blog.example.com' },
    ],
    workingHours: hours,
    publicVisibility: {
      full_name: true,
      job_title: true,
      phone_numbers: true,
      email: false,
    },
    ...overrides,
  };
}

function makeSamplePersonalProfile(
  overrides: Partial<PersonalCardProfile> = {}
): PersonalCardProfile {
  return {
    id: PROFILE_ID,
    cardId: CARD_PERSONAL,
    ownerUserId: OWNER_A,
    honorific: 'د.',
    fullName: 'أحمد محمد علي',
    jobTitle: 'استشاري جراحة',
    bio: 'نبذة مختصرة.',
    profilePhotoUrl: 'https://example.com/avatar.jpg',
    officeName: 'عيادة النور',
    workAddress: 'القاهرة',
    googleMapsUrl: 'https://maps.google.com/?q=30.0,31.3',
    whatsappUrl: 'https://wa.me/201012345678',
    linkedinUrl: 'https://linkedin.com/in/ahmed',
    instagramUrl: null,
    xUrl: null,
    email: 'ahmed@example.com',
    websiteUrl: 'https://example.com',
    additionalLinks: [{ title: 'الحجز', url: 'https://booking.example.com' }],
    phoneNumbers: [{ number: '+201012345678', label: 'العيادة' }],
    workingHours: {
      sunday: { open: '09:00', close: '17:00', closed: false },
      friday: { open: '', close: '', closed: true },
    },
    publicVisibility: {},
    ...overrides,
  };
}

test('1 & 2. Reservation routes car and personal strictly from server service_code and maps personal card cleanly', async () => {
  const carClient: DatabaseRpcClientLike = {
    auth: { getUser: async () => ({ data: { user: { id: OWNER_A } }, error: null }) },
    rpc: async (fn) => {
      assert.equal(fn, 'reserve_card_for_activation');
      return {
        data: {
          reservation_id: RES_ID,
          card_id: CARD_CAR,
          serial_number: 'CAR-1001',
          service_id: 'svc-car',
          service_code: 'car',
          service_name_ar: 'كارت سيارة',
        },
        error: null,
      };
    },
  };
  const carRes = await executeReserveCardByQrToken(carClient, 'qrt_secret_car_token_123');
  assert.equal(carRes.ok, true);
  assert.equal(carRes.data?.serviceCode, 'car');

  const personalClient: DatabaseRpcClientLike = {
    auth: { getUser: async () => ({ data: { user: { id: OWNER_A } }, error: null }) },
    rpc: async (fn) => {
      assert.equal(fn, 'reserve_card_for_activation');
      return {
        data: {
          reservation_id: RES_ID,
          card_id: CARD_PERSONAL,
          serial_number: 'PER-1001',
          service_id: 'svc-personal',
          service_code: 'personal',
          service_name_ar: 'الكارت الشخصي',
          service_name_en: 'Personal Card',
          reserved_until: '2026-12-20T12:15:00.000Z',
        },
        error: null,
      };
    },
  };
  const personalRes = await executeReserveCardByQrToken(
    personalClient,
    'qrt_secret_personal_token_999'
  );
  assert.equal(personalRes.ok, true);
  assert.equal(personalRes.data?.serviceCode, 'personal');
  assert.equal(personalRes.data?.serviceNameAr, 'الكارت الشخصي');

  const mappedPersonalCard = mapRpcRowToQrCard({
    card_id: CARD_PERSONAL,
    serial_number: 'PER-1001',
    status: 'active',
    service_id: 'svc-personal',
    service_code: 'personal',
    service_name_ar: 'الكارت الشخصي',
  });
  assert.ok(mappedPersonalCard);
  assert.equal(mappedPersonalCard.type, 'personal_card');
  assert.equal(mappedPersonalCard.serviceCode, 'personal');
  assert.equal(mappedPersonalCard.serviceNameAr, 'الكارت الشخصي');
  assert.equal(cardServiceRegistry.getByType('personal').typeId, 'personal_card');
  assert.equal(cardServiceRegistry.getByType('car').typeId, 'vehicle');
});

test('3 & 4 & 14. Rejects inactive cards and expired reservations without leaking QR or reservation tokens', async () => {
  const secretToken = 'qrt_super_secret_token_do_not_leak';
  const expiredClient: DatabaseRpcClientLike = {
    auth: { getUser: async () => ({ data: { user: { id: OWNER_A } }, error: null }) },
    rpc: async () => ({
      data: null,
      error: { message: 'reservation_expired for token ' + secretToken },
    }),
  };

  const expiredRes = await executeCompletePersonalCardActivationV1(
    expiredClient,
    CARD_PERSONAL,
    RES_ID,
    makeValidPersonalInput(),
    async () => ({ ok: true, data: [], message: '' })
  );
  assert.equal(expiredRes.ok, false);
  assert.equal(expiredRes.errorCode, 'RESERVATION_EXPIRED');
  assert.equal(expiredRes.message.includes(secretToken), false);
  assert.equal(expiredRes.message.includes(RES_ID), false);

  const unavailableClient: DatabaseRpcClientLike = {
    auth: { getUser: async () => ({ data: { user: { id: OWNER_A } }, error: null }) },
    rpc: async () => ({
      data: null,
      error: { message: 'card already activated or not available ' + secretToken },
    }),
  };
  const unavailableRes = await executeReserveCardByQrToken(unavailableClient, secretToken);
  assert.equal(unavailableRes.ok, false);
  assert.equal(unavailableRes.errorCode, 'CARD_UNAVAILABLE');
  assert.equal(unavailableRes.message.includes(secretToken), false);
});

test('5 & 6. completePersonalCardActivationV1 calls exact RPC signature, never calls car/private RPCs, and refreshes card list', async () => {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> | undefined }> = [];
  let fetchedCardsCount = 0;

  const client: DatabaseRpcClientLike = {
    auth: { getUser: async () => ({ data: { user: { id: OWNER_A } }, error: null }) },
    rpc: async (fn, params) => {
      rpcCalls.push({ fn, params });
      return {
        data: { ok: true, card_id: CARD_PERSONAL, status: 'active' },
        error: null,
      };
    },
  };

  const activeCard: QrCard = {
    id: CARD_PERSONAL,
    serialNumber: 'PER-2001',
    type: 'personal_card',
    title: 'أحمد محمد علي',
    status: 'active',
    createdAt: '2026-12-20T12:00:00.000Z',
    serviceId: 'svc-personal',
    serviceCode: 'personal',
    serviceNameAr: 'الكارت الشخصي',
    serviceSchemaStatus: 'configured',
    settings: {
      publicPageEnabled: true,
      requireScannerConfirmation: false,
      notifyOnScan: false,
      notifyOnVisitorAlert: true,
    },
  };

  const res = await executeCompletePersonalCardActivationV1(
    client,
    CARD_PERSONAL,
    RES_ID,
    makeValidPersonalInput(),
    async () => {
      fetchedCardsCount += 1;
      return { ok: true, data: [activeCard], message: '' };
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.data?.id, CARD_PERSONAL);
  assert.equal(fetchedCardsCount, 1);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, 'complete_card_activation_personal_v1');
  assert.equal(rpcCalls[0].params?.p_card_id, CARD_PERSONAL);
  assert.equal(rpcCalls[0].params?.p_reservation_id, RES_ID);

  const pProfile = rpcCalls[0].params?.p_profile as Record<string, unknown>;
  assert.equal(pProfile.full_name, 'أحمد محمد علي');
  assert.equal('id' in pProfile, false);
  assert.equal('card_id' in pProfile, false);
  assert.equal('owner_user_id' in pProfile, false);
  assert.deepEqual(pProfile.phone_numbers, [
    { number: '+201012345678', label: 'العيادة' },
    { number: '+966551234567', label: 'دولي' },
  ]);
  assert.deepEqual(pProfile.public_visibility, {
    full_name: true,
    job_title: true,
    phone_numbers: true,
  });

  // Missing RPC maps clearly to MIGRATION_REQUIRED
  const missingRpcClient: DatabaseRpcClientLike = {
    auth: { getUser: async () => ({ data: { user: { id: OWNER_A } }, error: null }) },
    rpc: async () => ({
      data: null,
      error: {
        code: 'PGRST202',
        message: 'Could not find the function public.complete_card_activation_personal_v1',
      },
    }),
  };
  const missingRes = await executeCompletePersonalCardActivationV1(
    missingRpcClient,
    CARD_PERSONAL,
    RES_ID,
    makeValidPersonalInput(),
    async () => ({ ok: true, data: [], message: '' })
  );
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.errorCode, 'MIGRATION_REQUIRED');
});

test('7 & 13. Fetch and update personal_card_profiles enforce owner scoping, forbid immutable fields, reject 0-row/RLS errors, and never upsert/insert', async () => {
  const rows: Array<Record<string, unknown>> = [
    {
      id: PROFILE_ID,
      card_id: CARD_PERSONAL,
      owner_user_id: OWNER_A,
      full_name: 'أحمد القديم',
      job_title: 'طبيب',
      phone_numbers: [],
      additional_links: [],
      working_hours: {},
      public_visibility: {},
    },
  ];
  const ops: Array<{
    op: 'select' | 'update';
    table: string;
    payload?: Record<string, unknown>;
    filters: Array<[string, string]>;
  }> = [];

  function makeClient(
    userId: string,
    opts?: { updateError?: { code?: string; message?: string }; forceZeroRows?: boolean }
  ): PersonalCardProfilesClientLike {
    return {
      auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
      from: (table) => ({
        select: () => ({
          eq: (c1, v1) => ({
            eq: (c2, v2) => ({
              maybeSingle: async () => {
                ops.push({ op: 'select', table, filters: [[c1, v1], [c2, v2]] });
                const hit = rows.find((r) => r[c1] === v1 && r[c2] === v2) ?? null;
                return { data: hit ? { ...hit } : null, error: null };
              },
            }),
          }),
        }),
        update: (payload) => ({
          eq: (c1, v1) => ({
            eq: (c2, v2) => ({
              eq: (c3, v3) => ({
                select: () => ({
                  maybeSingle: async () => {
                    ops.push({
                      op: 'update',
                      table,
                      payload: { ...payload },
                      filters: [
                        [c1, v1],
                        [c2, v2],
                        [c3, v3],
                      ],
                    });
                    if (opts?.updateError) {
                      return { data: null, error: opts.updateError };
                    }
                    if (opts?.forceZeroRows) {
                      return { data: null, error: null };
                    }
                    const target = rows.find(
                      (r) => r[c1] === v1 && r[c2] === v2 && r[c3] === v3
                    );
                    if (!target) {
                      return { data: null, error: null };
                    }
                    Object.assign(target, payload);
                    return { data: { ...target }, error: null };
                  },
                }),
              }),
            }),
          }),
        }),
      }),
    };
  }

  // OWNER_B cannot read or edit OWNER_A's profile
  const foreignRead = await executeFetchPersonalCardProfile(
    makeClient(OWNER_B),
    CARD_PERSONAL
  );
  assert.equal(foreignRead.ok, true);
  assert.equal(foreignRead.data, null);

  const foreignUpdate = await executeUpdatePersonalCardProfile(
    makeClient(OWNER_B),
    CARD_PERSONAL,
    PROFILE_ID,
    makeValidPersonalInput({ fullName: 'مهاجم' })
  );
  assert.equal(foreignUpdate.ok, false);
  assert.equal(foreignUpdate.errorCode, 'PROFILE_ACCESS_DENIED');
  assert.equal(rows[0].full_name, 'أحمد القديم');

  // OWNER_A updates successfully without sending immutable columns
  const ownUpdate = await executeUpdatePersonalCardProfile(
    makeClient(OWNER_A),
    CARD_PERSONAL,
    PROFILE_ID,
    makeValidPersonalInput({ fullName: 'أحمد المحدّث' })
  );
  assert.equal(ownUpdate.ok, true);
  assert.equal(ownUpdate.data?.fullName, 'أحمد المحدّث');
  const lastUpdate = ops.filter((o) => o.op === 'update').at(-1);
  assert.equal(lastUpdate?.table, 'personal_card_profiles');
  assert.deepEqual(lastUpdate?.filters, [
    ['id', PROFILE_ID],
    ['card_id', CARD_PERSONAL],
    ['owner_user_id', OWNER_A],
  ]);
  assert.equal('id' in (lastUpdate?.payload ?? {}), false);
  assert.equal('card_id' in (lastUpdate?.payload ?? {}), false);
  assert.equal('owner_user_id' in (lastUpdate?.payload ?? {}), false);
  assert.equal('created_at' in (lastUpdate?.payload ?? {}), false);
  assert.equal('updated_at' in (lastUpdate?.payload ?? {}), false);

  // RLS error rejected cleanly
  const rlsFail = await executeUpdatePersonalCardProfile(
    makeClient(OWNER_A, {
      updateError: { code: '42501', message: 'permission denied' },
    }),
    CARD_PERSONAL,
    PROFILE_ID,
    makeValidPersonalInput()
  );
  assert.equal(rlsFail.ok, false);
  assert.equal(rlsFail.errorCode, 'PROFILE_ACCESS_DENIED');
});

test('8 & 9 & 10 & 11 & 12. Validation enforces URLs, phones, additional links, working hours, and {} default hides all fields', () => {
  // `{}` visibility means ZERO fields visible even when populated
  const hiddenProfile = makeSamplePersonalProfile({ publicVisibility: {} });
  assert.deepEqual(getVisiblePersonalCardFields(hiddenProfile), []);

  // Even if visibility flags an empty field as true, it must NOT be exposed
  const emptyFlaggedProfile = makeSamplePersonalProfile({
    instagramUrl: null,
    publicVisibility: { full_name: true, instagram_url: true },
  });
  assert.deepEqual(getVisiblePersonalCardFields(emptyFlaggedProfile), ['full_name']);

  // Validator forces empty field visibility flag to false and rejects unknown/internal keys
  const sanitized = validatePersonalCardProfileInput(
    makeValidPersonalInput({
      instagramUrl: '',
      publicVisibility: { full_name: true, instagram_url: true },
    })
  );
  assert.equal(sanitized.ok, true);
  assert.equal(sanitized.data?.public_visibility.full_name, true);
  assert.equal(sanitized.data?.public_visibility.instagram_url, false);

  const internalKeyAttempt = validatePersonalCardProfileInput(
    makeValidPersonalInput({
      publicVisibility: { owner_user_id: true } as unknown as PersonalCardProfileInput['publicVisibility'],
    })
  );
  assert.equal(internalKeyAttempt.ok, false);

  // Reject unsafe URL protocols
  const jsUrl = validatePersonalCardProfileInput(
    makeValidPersonalInput({ websiteUrl: 'javascript:alert(1)' })
  );
  assert.equal(jsUrl.ok, false);

  // Reject invalid phone number
  const badPhone = validatePersonalCardProfileInput(
    makeValidPersonalInput({ phoneNumbers: [{ number: 'abc', label: 'عمل' }] })
  );
  assert.equal(badPhone.ok, false);

  // Reject additional link missing title or invalid URL
  const badLink = validatePersonalCardProfileInput(
    makeValidPersonalInput({
      additionalLinks: [{ title: '', url: 'https://example.com' }],
    })
  );
  assert.equal(badLink.ok, false);

  // Reject identical open/close working hours on an open day
  const badHours = createDefaultWorkingHours();
  badHours.saturday = { open: '10:00', close: '10:00', closed: false };
  const badHoursRes = validatePersonalCardProfileInput(
    makeValidPersonalInput({ workingHours: badHours })
  );
  assert.equal(badHoursRes.ok, false);

  // Valid parser drops malformed link URLs safely
  const parsed = parsePersonalCardProfileRow({
    id: PROFILE_ID,
    card_id: CARD_PERSONAL,
    full_name: 'سارة علي',
    additional_links: [
      { title: 'آمن', url: 'https://safe.example.com' },
      { title: 'غير آمن', url: 'javascript:void(0)' },
    ],
    public_visibility: { full_name: true, owner_user_id: true },
  });
  assert.ok(parsed);
  assert.equal(parsed.additionalLinks.length, 1);
  assert.equal('owner_user_id' in parsed.publicVisibility, false);
});

test('15. UI renders Personal Card form/details cleanly and preserves strict isolation from car card paths', () => {
  const formHtml = renderToStaticMarkup(
    React.createElement(PersonalCardProfileForm, {
      mode: 'activate',
      isSubmitting: false,
      onSubmit: () => {},
    })
  );
  assert.equal(formHtml.includes('الاسم الكامل'), true);
  assert.equal(formHtml.includes('الحقول التي تظهر للزائر'), true);
  assert.equal(formHtml.includes('أرقام الهاتف'), true);
  assert.equal(formHtml.includes('الروابط الإضافية'), true);
  assert.equal(formHtml.includes('ساعات العمل'), true);
  assert.equal(formHtml.includes('Storage'), true);
  assert.equal(formHtml.includes('owner_user_id'), false);
  assert.equal(formHtml.includes('reservation_id'), false);

  const detailsHtml = renderToStaticMarkup(
    React.createElement(PersonalCardDetailsView, {
      profile: makeSamplePersonalProfile(),
    })
  );
  assert.equal(detailsHtml.includes('أحمد محمد علي'), true);
  assert.equal(detailsHtml.includes('عيادة النور'), true);
  assert.equal(detailsHtml.includes('+201012345678'), true);

  const visibilityHtml = renderToStaticMarkup(
    React.createElement(PersonalCardVisibilityList, {
      profile: makeSamplePersonalProfile({ publicVisibility: {} }),
    })
  );
  assert.equal(visibilityHtml.includes('جميع الحقول مخفية عن الزائر حاليًا'), true);

  // Verify strict code boundaries: no forbidden calls or upserts
  const root = process.cwd();
  const dbSrc = readFileSync(
    path.join(root, 'src/services/database/databaseService.ts'),
    'utf8'
  );
  const addCardSrc = readFileSync(
    path.join(root, 'src/pages/cards/AddCardPage.tsx'),
    'utf8'
  );
  const myCardsSrc = readFileSync(
    path.join(root, 'src/pages/cards/MyCardsPage.tsx'),
    'utf8'
  );

  // Never call private.activate_card_by_qr or car RPC in personal activation function
  const personalFnStart = dbSrc.indexOf(
    'export async function executeCompletePersonalCardActivationV1'
  );
  const personalFnEnd = dbSrc.indexOf(
    'export async function executeFetchPersonalCardProfile'
  );
  const personalFnSrc = dbSrc.slice(personalFnStart, personalFnEnd);
  assert.equal(personalFnSrc.includes('complete_card_activation_personal_v1'), true);
  assert.equal(personalFnSrc.includes('complete_card_activation_car'), false);
  assert.equal(personalFnSrc.includes('private.activate_card_by_qr'), false);

  // Update personal profile never uses upsert or insert
  const updatePersonalStart = dbSrc.indexOf(
    'export async function executeUpdatePersonalCardProfile'
  );
  const updatePersonalEnd = dbSrc.indexOf('export type CardLifecycleAction');
  const updatePersonalSrc = dbSrc.slice(updatePersonalStart, updatePersonalEnd);
  assert.equal(updatePersonalSrc.includes('.upsert('), false);
  assert.equal(updatePersonalSrc.includes('.insert('), false);
  assert.equal(updatePersonalSrc.includes('.update('), true);

  // AddCardPage preserves car flow and adds personal branch
  assert.equal(addCardSrc.includes("reservation.serviceCode === 'car'"), true);
  assert.equal(addCardSrc.includes("reservation.serviceCode === 'personal'"), true);
  assert.equal(addCardSrc.includes('completeCarCardActivationV2('), true);
  assert.equal(addCardSrc.includes('completePersonalCardActivationV1('), true);

  // MyCardsPage normalizes both car and personal
  assert.equal(myCardsSrc.includes("card.type === 'car'"), true);
  assert.equal(myCardsSrc.includes("card.type === 'personal'"), true);
});
