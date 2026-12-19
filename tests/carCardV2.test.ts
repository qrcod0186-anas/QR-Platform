import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { CarVehicleProfileForm } from '../src/components/cards/CarVehicleProfileForm';
import {
  executeCompleteCarCardActivationV2,
  executeFetchCarAlertTypes,
  executeSaveCarAlertPreferences,
  executeSaveCarEditV2,
  executeUpdateCarVehicleProfileV2,
  mapRpcRowToQrCard,
  parseVehicleProfile,
  validateCarVehicleProfileV2Input,
  type CarAlertTypesClientLike,
  type DatabaseRpcClientLike,
} from '../src/services/database/databaseService';
import type { CarAlertTypeCatalogItem, QrCard } from '../src/types/card.types';
import { normalizeOptionalContactPhoneToE164 } from '../src/utils/validators';

const CARD_ID = '11111111-1111-4111-8111-111111111111';
const RES_ID = '22222222-2222-4222-8222-222222222222';

const SAMPLE_CATALOG: CarAlertTypeCatalogItem[] = [
  {
    alertTypeKey: 'blocking_way',
    titleAr: 'السيارة تغلق الممر',
    helperAr: 'استخدم هذا التنبيه إذا كانت المركبة تمنع خروجك.',
    isActive: true,
    sortOrder: 1,
  },
  {
    alertTypeKey: 'lights_on',
    titleAr: 'المصابيح ما زالت مضاءة',
    helperAr: 'تنبيه لتجنب نفاد البطارية.',
    isActive: true,
    sortOrder: 2,
  },
];

test('1 & 2. mapRpcRowToQrCard parses full V2 vehicle_profile JSON and handles legacy/null/malformed JSON safely', () => {
  const fullCard = mapRpcRowToQrCard({
    card_id: CARD_ID,
    serial_number: 'CAR-2001',
    status: 'active',
    service_id: 'svc-car',
    service_code: 'car',
    service_name_ar: 'كارت سيارة',
    vehicle_profile: {
      owner_display_name: 'أحمد علي',
      vehicle_label: 'تويوتا كامري 2024',
      vehicle_color: 'أبيض لؤلؤي',
      plate_hint: 'أ ب ج 123',
      contact_phone_e164: '+201012345678',
      whatsapp_phone_e164: '+201112345678',
      show_owner_name: true,
      show_vehicle_label: true,
      show_vehicle_color: false,
      show_plate_hint: true,
      show_phone: true,
      show_whatsapp: true,
      enabled_alert_type_keys: ['blocking_way', 'lights_on', 'blocking_way', '', 42],
    },
  });

  assert.ok(fullCard?.vehicleProfile);
  assert.equal(fullCard.vehicleProfile.ownerDisplayName, 'أحمد علي');
  assert.equal(fullCard.vehicleProfile.vehicleLabel, 'تويوتا كامري 2024');
  assert.equal(fullCard.vehicleProfile.vehicleColor, 'أبيض لؤلؤي');
  assert.equal(fullCard.vehicleProfile.plateHint, 'أ ب ج 123');
  assert.equal(fullCard.vehicleProfile.contactPhoneE164, '+201012345678');
  assert.equal(fullCard.vehicleProfile.whatsappPhoneE164, '+201112345678');
  assert.equal(fullCard.vehicleProfile.showOwnerName, true);
  assert.equal(fullCard.vehicleProfile.showVehicleColor, false);
  assert.equal(fullCard.vehicleProfile.showPhone, true);
  assert.equal(fullCard.vehicleProfile.showWhatsapp, true);
  assert.deepEqual(fullCard.vehicleProfile.enabledAlertTypeKeys, [
    'blocking_way',
    'lights_on',
  ]);

  // Stringified JSON is parsed safely
  const fromJsonString = parseVehicleProfile(
    JSON.stringify({
      owner_display_name: 'سارة',
      vehicle_label: 'كيا سيراتو',
      contact_phone_e164: 'invalid-phone',
      show_phone: true,
    })
  );
  assert.ok(fromJsonString);
  assert.equal(fromJsonString.ownerDisplayName, 'سارة');
  assert.equal(fromJsonString.contactPhoneE164, null, 'invalid E.164 phone must be nulled');
  assert.equal(fromJsonString.showWhatsapp, false);
  assert.deepEqual(fromJsonString.enabledAlertTypeKeys, []);

  // Malformed JSON / null / legacy partial row
  assert.equal(parseVehicleProfile('{not valid json'), null);
  assert.equal(parseVehicleProfile(null), null);
  assert.equal(parseVehicleProfile([]), null);

  const legacyCard = mapRpcRowToQrCard({
    card_id: 'legacy-1',
    serial_number: 'CAR-0001',
    status: 'active',
    service_id: 'svc-car',
    service_code: 'car',
    vehicle_profile: {
      vehicle_label: 'هيونداي إلنترا',
      show_owner_name: true,
      show_vehicle_label: true,
      show_vehicle_color: true,
      show_plate_hint: false,
      show_phone: false,
    },
  });
  assert.ok(legacyCard?.vehicleProfile);
  assert.equal(legacyCard.vehicleProfile.ownerDisplayName, null);
  assert.equal(legacyCard.vehicleProfile.contactPhoneE164, null);
  assert.equal(legacyCard.vehicleProfile.whatsappPhoneE164, null);
  assert.equal(legacyCard.vehicleProfile.showWhatsapp, false);
  assert.deepEqual(legacyCard.vehicleProfile.enabledAlertTypeKeys, []);
});

test('3. Loads active car_alert_types ordered by sort_order, filters inactive, handles empty & error states', async () => {
  const okClient: CarAlertTypesClientLike = {
    from: (table) => {
      assert.equal(table, 'car_alert_types');
      return {
        select: (cols) => {
          assert.equal(
            cols,
            'alert_type_key, title_ar, helper_ar, is_active, sort_order'
          );
          return {
            eq: (col, val) => {
              assert.equal(col, 'is_active');
              assert.equal(val, true);
              return {
                order: async (orderCol, opts) => {
                  assert.equal(orderCol, 'sort_order');
                  assert.equal(opts?.ascending, true);
                  return {
                    data: [
                      {
                        alert_type_key: 'second',
                        title_ar: 'تنبيه ثاني',
                        helper_ar: null,
                        is_active: true,
                        sort_order: 20,
                      },
                      {
                        alert_type_key: 'inactive_one',
                        title_ar: 'معطل',
                        helper_ar: null,
                        is_active: false,
                        sort_order: 5,
                      },
                      {
                        alert_type_key: 'first',
                        title_ar: 'تنبيه أول',
                        helper_ar: 'وصف مساعد',
                        is_active: true,
                        sort_order: 10,
                      },
                      {
                        alert_type_key: 'first',
                        title_ar: 'مكرر',
                        helper_ar: null,
                        is_active: true,
                        sort_order: 15,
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

  const res = await executeFetchCarAlertTypes(okClient);
  assert.equal(res.ok, true);
  assert.deepEqual(
    res.data?.map((item) => item.alertTypeKey),
    ['first', 'second']
  );
  assert.equal(res.data?.[0].helperAr, 'وصف مساعد');

  const emptyClient: CarAlertTypesClientLike = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  };
  const emptyRes = await executeFetchCarAlertTypes(emptyClient);
  assert.equal(emptyRes.ok, true);
  assert.deepEqual(emptyRes.data, []);

  const errClient: CarAlertTypesClientLike = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: null, error: { message: 'Failed to fetch' } }),
        }),
      }),
    }),
  };
  const errRes = await executeFetchCarAlertTypes(errClient);
  assert.equal(errRes.ok, false);
  assert.equal(errRes.errorCode, 'NETWORK_ERROR');
});

test('4. Egyptian and international phone normalization to E.164 is strict and safe', () => {
  assert.deepEqual(normalizeOptionalContactPhoneToE164(''), { ok: true, value: null });
  assert.deepEqual(normalizeOptionalContactPhoneToE164('01012345678'), {
    ok: true,
    value: '+201012345678',
  });
  assert.deepEqual(normalizeOptionalContactPhoneToE164('٠١١ ٩٨٧٦ ٥٤٣٢'), {
    ok: true,
    value: '+201198765432',
  });
  assert.deepEqual(normalizeOptionalContactPhoneToE164('201234567890'), {
    ok: true,
    value: '+201234567890',
  });
  assert.deepEqual(normalizeOptionalContactPhoneToE164('00966501234567'), {
    ok: true,
    value: '+966501234567',
  });
  assert.deepEqual(normalizeOptionalContactPhoneToE164('+44 7911 123456'), {
    ok: true,
    value: '+447911123456',
  });

  // Extra zero after +20 is rejected clearly
  assert.equal(normalizeOptionalContactPhoneToE164('+2001012345678').ok, false);
  // Bare foreign digits without country code are rejected (never blindly prefixed with +20)
  assert.equal(normalizeOptionalContactPhoneToE164('0501234567').ok, false);
});

test('5. Validates ownerDisplayName (2-100), vehicleLabel (2-120), phone/WhatsApp visibility rules, and active alert keys', () => {
  const validLongLabel = 'ش'.repeat(120);
  const ok = validateCarVehicleProfileV2Input(
    {
      ownerDisplayName: 'محمد حسن',
      vehicleLabel: validLongLabel,
      vehicleColor: 'أسود',
      plateHint: '1234',
      contactPhone: '01012345678',
      whatsappPhone: '+966501234567',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: true,
      showPlateHint: true,
      showPhone: true,
      showWhatsapp: true,
      enabledAlertTypeKeys: ['blocking_way'],
    },
    ['blocking_way', 'lights_on']
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.data?.contactPhoneE164, '+201012345678');
  assert.equal(ok.data?.whatsappPhoneE164, '+966501234567');

  // Cannot show phone without phone number
  assert.equal(
    validateCarVehicleProfileV2Input({
      ownerDisplayName: 'محمد',
      vehicleLabel: 'تويوتا',
      vehicleColor: '',
      plateHint: '',
      contactPhone: '',
      whatsappPhone: '',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: false,
      showPlateHint: false,
      showPhone: true,
      showWhatsapp: false,
    }).ok,
    false
  );

  // Cannot show WhatsApp without WhatsApp number
  assert.equal(
    validateCarVehicleProfileV2Input({
      ownerDisplayName: 'محمد',
      vehicleLabel: 'تويوتا',
      vehicleColor: '',
      plateHint: '',
      contactPhone: '01012345678',
      whatsappPhone: '',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: false,
      showPlateHint: false,
      showPhone: true,
      showWhatsapp: true,
    }).ok,
    false
  );

  // Rejects inactive/unknown alert type keys when catalog keys are supplied
  assert.equal(
    validateCarVehicleProfileV2Input(
      {
        ownerDisplayName: 'محمد',
        vehicleLabel: 'تويوتا',
        vehicleColor: '',
        plateHint: '',
        showOwnerName: true,
        showVehicleLabel: true,
        showVehicleColor: false,
        showPlateHint: false,
        showPhone: false,
        showWhatsapp: false,
        enabledAlertTypeKeys: ['blocking_way', 'inactive_key'],
      },
      ['blocking_way', 'lights_on']
    ).ok,
    false
  );

  // Rejects >120 char vehicle label and <2 char owner display name
  assert.equal(
    validateCarVehicleProfileV2Input({
      ownerDisplayName: 'أ',
      vehicleLabel: 'تويوتا',
      vehicleColor: '',
      plateHint: '',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: false,
      showPlateHint: false,
      showPhone: false,
      showWhatsapp: false,
    }).ok,
    false
  );
  assert.equal(
    validateCarVehicleProfileV2Input({
      ownerDisplayName: 'محمد',
      vehicleLabel: 'س'.repeat(121),
      vehicleColor: '',
      plateHint: '',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: false,
      showPlateHint: false,
      showPhone: false,
      showWhatsapp: false,
    }).ok,
    false
  );
});

test('6. Passes exact RPC parameter names for complete_card_activation_car_v2, update_my_car_profile_v2, and save_my_car_alert_preferences', async () => {
  const calls: Array<{ fn: string; params?: Record<string, unknown> }> = [];
  const activeCard: QrCard = {
    id: CARD_ID,
    serialNumber: 'CAR-2001',
    type: 'vehicle',
    title: 'تويوتا كامري',
    status: 'active',
    createdAt: '2026-12-19T12:00:00.000Z',
    serviceId: 'svc-car',
    serviceCode: 'car',
    serviceSchemaStatus: 'configured',
    settings: {
      publicPageEnabled: true,
      requireScannerConfirmation: false,
      notifyOnScan: false,
    },
  };

  const client: DatabaseRpcClientLike = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'owner-1' } }, error: null }),
    },
    rpc: async (fn, params) => {
      calls.push({ fn, params });
      return { data: { ok: true, card_id: CARD_ID, status: 'active' }, error: null };
    },
  };

  const fetchCards = async () => ({ ok: true, data: [activeCard], message: 'ok' });

  const actRes = await executeCompleteCarCardActivationV2(
    client,
    CARD_ID,
    RES_ID,
    {
      ownerDisplayName: 'أحمد علي',
      vehicleLabel: 'تويوتا كامري',
      vehicleColor: 'أبيض',
      plateHint: '4455',
      contactPhone: '01012345678',
      whatsappPhone: '01112345678',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: true,
      showPlateHint: true,
      showPhone: true,
      showWhatsapp: true,
      enabledAlertTypeKeys: ['blocking_way', 'lights_on'],
    },
    fetchCards,
    ['blocking_way', 'lights_on']
  );
  assert.equal(actRes.ok, true);
  assert.equal(calls[0].fn, 'complete_card_activation_car_v2');
  assert.deepEqual(calls[0].params, {
    p_card_id: CARD_ID,
    p_reservation_id: RES_ID,
    p_owner_display_name: 'أحمد علي',
    p_vehicle_label: 'تويوتا كامري',
    p_vehicle_color: 'أبيض',
    p_plate_hint: '4455',
    p_contact_phone_e164: '+201012345678',
    p_whatsapp_phone_e164: '+201112345678',
    p_show_owner_name: true,
    p_show_vehicle_label: true,
    p_show_vehicle_color: true,
    p_show_plate_hint: true,
    p_show_phone: true,
    p_show_whatsapp: true,
    p_enabled_alert_type_keys: ['blocking_way', 'lights_on'],
  });

  const updRes = await executeUpdateCarVehicleProfileV2(
    client,
    CARD_ID,
    {
      ownerDisplayName: 'أحمد علي',
      vehicleLabel: 'تويوتا كامري 2025',
      vehicleColor: '',
      plateHint: '',
      contactPhone: '01012345678',
      whatsappPhone: '',
      showOwnerName: true,
      showVehicleLabel: true,
      showVehicleColor: false,
      showPlateHint: false,
      showPhone: true,
      showWhatsapp: false,
      enabledAlertTypeKeys: ['blocking_way'],
    },
    fetchCards
  );
  assert.equal(updRes.ok, true);
  assert.equal(calls[1].fn, 'update_my_car_profile_v2');
  assert.deepEqual(calls[1].params, {
    p_card_id: CARD_ID,
    p_owner_display_name: 'أحمد علي',
    p_vehicle_label: 'تويوتا كامري 2025',
    p_vehicle_color: null,
    p_plate_hint: null,
    p_contact_phone_e164: '+201012345678',
    p_whatsapp_phone_e164: null,
    p_show_owner_name: true,
    p_show_vehicle_label: true,
    p_show_vehicle_color: false,
    p_show_plate_hint: false,
    p_show_phone: true,
    p_show_whatsapp: false,
  });

  const prefRes = await executeSaveCarAlertPreferences(
    client,
    CARD_ID,
    ['lights_on'],
    ['blocking_way', 'lights_on']
  );
  assert.equal(prefRes.ok, true);
  assert.equal(calls[2].fn, 'save_my_car_alert_preferences');
  assert.deepEqual(calls[2].params, {
    p_card_id: CARD_ID,
    p_enabled_alert_type_keys: ['lights_on'],
  });
});

test('7. Edit save orchestration reports partial failure clearly and never fakes success if either call fails', async () => {
  const sampleCard = { id: CARD_ID } as QrCard;
  let reloadCount = 0;

  // Profile fails -> alert prefs must NOT run
  let alertCalled = false;
  const failProfile = await executeSaveCarEditV2(
    async () => ({ ok: false, errorCode: 'RPC_ACCESS_DENIED', message: 'رفض الملكية' }),
    async () => {
      alertCalled = true;
      return { ok: true, data: [], message: 'ok' };
    },
    async () => {
      reloadCount += 1;
      return true;
    }
  );
  assert.equal(failProfile.ok, false);
  assert.equal(failProfile.profileSaved, false);
  assert.equal(failProfile.partialFailure, false);
  assert.equal(alertCalled, false);
  assert.equal(reloadCount, 0);

  // Profile succeeds, alert prefs fails -> partialFailure = true, ok = false
  const partialFail = await executeSaveCarEditV2(
    async () => ({ ok: true, data: sampleCard, message: 'ok' }),
    async () => ({
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'نوع تنبيه غير نشط.',
    }),
    async () => {
      reloadCount += 1;
      return true;
    }
  );
  assert.equal(partialFail.ok, false);
  assert.equal(partialFail.profileSaved, true);
  assert.equal(partialFail.alertPrefsSaved, false);
  assert.equal(partialFail.partialFailure, true);
  assert.equal(partialFail.message.includes('تم حفظ بيانات ملف السيارة'), true);
  assert.equal(partialFail.message.includes('تعذر حفظ تفضيلات أنواع التنبيهات'), true);
  assert.equal(reloadCount, 1);

  // Both succeed -> ok = true
  const bothOk = await executeSaveCarEditV2(
    async () => ({ ok: true, data: sampleCard, message: 'ok' }),
    async () => ({ ok: true, data: ['blocking_way'], message: 'ok' }),
    async () => {
      reloadCount += 1;
      return true;
    }
  );
  assert.equal(bothOk.ok, true);
  assert.equal(bothOk.profileSaved, true);
  assert.equal(bothOk.alertPrefsSaved, true);
  assert.equal(bothOk.partialFailure, false);
  assert.equal(reloadCount, 2);
});

test('8. AddCardPage uses V2 for car only, keeps non-car and post-activation prefs untouched, and CarVehicleProfileForm renders all catalog states', () => {
  const root = process.cwd();
  const addCardSrc = readFileSync(path.join(root, 'src/pages/cards/AddCardPage.tsx'), 'utf8');
  const detailsSrc = readFileSync(
    path.join(root, 'src/pages/cards/CardDetailsPage.tsx'),
    'utf8'
  );

  // AddCardPage uses V2 activation and keeps non-car branch + post-activation preferences step
  assert.equal(addCardSrc.includes('completeCarCardActivationV2('), true);
  assert.equal(addCardSrc.includes('completeCarCardActivation('), false);
  assert.equal(addCardSrc.includes("reservation.serviceCode === 'car'"), true);
  assert.equal(addCardSrc.includes('saveCardNotificationPreferences'), true);

  // CardDetailsPage uses V2 update + save alert prefs and preserves notification prefs accordion
  assert.equal(detailsSrc.includes('updateCarVehicleProfileV2('), true);
  assert.equal(detailsSrc.includes('saveCarAlertPreferences('), true);
  assert.equal(detailsSrc.includes('updateCarVehicleProfile('), false);
  assert.equal(detailsSrc.includes('handleToggleNotificationPref'), true);

  // SSR render of CarVehicleProfileForm across catalog states
  const readyHtml = renderToStaticMarkup(
    React.createElement(CarVehicleProfileForm, {
      mode: 'activate',
      alertTypes: SAMPLE_CATALOG,
      alertTypesStatus: 'ready',
      isSubmitting: false,
      onSubmit: () => {},
    })
  );
  assert.equal(readyHtml.includes('اسم المالك للعرض'), true);
  assert.equal(readyHtml.includes('رقم WhatsApp'), true);
  assert.equal(readyHtml.includes('السيارة تغلق الممر'), true);
  assert.equal(readyHtml.includes('إظهار زر WhatsApp'), true);

  const errorHtml = renderToStaticMarkup(
    React.createElement(CarVehicleProfileForm, {
      mode: 'edit',
      alertTypes: [],
      alertTypesStatus: 'error',
      alertTypesError: 'فشل الاتصال بالشبكة',
      onRetryAlertTypes: () => {},
      isSubmitting: false,
      onSubmit: () => {},
    })
  );
  assert.equal(errorHtml.includes('تعذر تحميل أنواع التنبيهات'), true);
  assert.equal(errorHtml.includes('إعادة المحاولة'), true);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(CarVehicleProfileForm, {
      mode: 'edit',
      alertTypes: [],
      alertTypesStatus: 'empty',
      isSubmitting: false,
      onSubmit: () => {},
    })
  );
  assert.equal(emptyHtml.includes('لا توجد أنواع تنبيهات نشطة حاليًا'), true);
});
