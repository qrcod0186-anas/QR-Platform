// Supabase Edge Function: delete-account
// Deploy via: supabase functions deploy delete-account --project-ref upelseojppxdafoahudi
// Secrets required on server: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { disablePushDevicesForDeletedUser } from '../_shared/fcm.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'server_env_missing' }, 500);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ ok: false, error: 'unauthenticated' }, 401);
  }

  const userJwt = authHeader.slice('Bearer '.length).trim();

  let body: { confirmation?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }

  if (body.confirmation !== 'حذف') {
    return jsonResponse({ ok: false, error: 'confirmation_required' }, 400);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Verify authenticated user identity via JWT
  const { data: userRes, error: userErr } = await supabaseAdmin.auth.getUser(userJwt);
  if (userErr || !userRes.user) {
    return jsonResponse({ ok: false, error: 'unauthenticated' }, 401);
  }

  const user = userRes.user;
  const hasPasswordIdentity = (user.identities ?? []).some((i) => i.provider === 'email');

  // 2. Password re-authentication for email/password accounts
  if (hasPasswordIdentity && user.email) {
    if (!body.password) {
      return jsonResponse({ ok: false, error: 'password_required' }, 400);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: reauthErr } = await userClient.auth.signInWithPassword({
      email: user.email,
      password: body.password,
    });

    if (reauthErr) {
      return jsonResponse({ ok: false, error: 'invalid_password' }, 403);
    }
  }

  // 3. Load profile and owned cards
  const { data: profileRow } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  const { data: ownedCards, error: cardsErr } = await supabaseAdmin
    .from('qr_cards')
    .select('*')
    .eq('owner_user_id', user.id);

  if (cardsErr) {
    return jsonResponse({ ok: false, error: 'archive_fetch_failed' }, 500);
  }

  // 4. Create archive record first
  const { data: archiveRow, error: archiveErr } = await supabaseAdmin
    .from('deleted_accounts_archive')
    .insert({
      original_user_id: user.id,
      email: user.email ?? null,
      display_name: profileRow?.display_name ?? profileRow?.full_name ?? null,
      phone_e164: profileRow?.phone_e164 ?? null,
      archive_status: 'archiving',
    })
    .select('id')
    .single();

  if (archiveErr || !archiveRow) {
    return jsonResponse({ ok: false, error: 'archive_insert_failed' }, 500);
  }

  const archiveId = archiveRow.id as string;
  const cardList = ownedCards ?? [];

  try {
    // 5. Archive owned cards
    if (cardList.length > 0) {
      const cardArchivePayload = cardList.map((card) => ({
        archive_id: archiveId,
        card_id: card.id,
        serial_number: card.serial_number,
        service_id: card.service_id ?? null,
        previous_status: card.status ?? null,
        card_snapshot: card,
      }));

      const { error: cardArchErr } = await supabaseAdmin
        .from('deleted_account_cards')
        .insert(cardArchivePayload);

      if (cardArchErr) {
        throw cardArchErr;
      }

      // 6. Archive card print history if present
      const cardIds = cardList.map((c) => c.id);
      const { data: printRows } = await supabaseAdmin
        .from('card_print_history')
        .select('*')
        .in('card_id', cardIds);

      if (printRows && printRows.length > 0) {
        const printArchivePayload = printRows.map((row) => ({
          archive_id: archiveId,
          card_id: row.card_id,
          print_record: row,
        }));
        await supabaseAdmin
          .from('deleted_account_card_print_history')
          .insert(printArchivePayload);
      }

      // 7. Stop cards, clear active service visibility, invalidate QR tokens permanently
      for (const card of cardList) {
        const revokedHash = await sha256Hex(`revoked_${archiveId}_${card.id}_${crypto.randomUUID()}`);
        await supabaseAdmin
          .from('car_vehicle_profiles')
          .update({
            vehicle_label: null,
            vehicle_color: null,
            plate_hint: null,
            show_owner_name: false,
            show_vehicle_label: false,
            show_vehicle_color: false,
            show_plate_hint: false,
            show_phone: false,
            updated_at: new Date().toISOString(),
          })
          .eq('card_id', card.id);

        await supabaseAdmin
          .from('qr_cards')
          .update({
            status: 'revoked',
            owner_user_id: null,
            qr_token_hash: revokedHash,
            pause_reason: null,
            reserved_by: null,
            reserved_until: null,
            reservation_id: null,
          })
          .eq('id', card.id);
      }
    }

    // 8. Mark profile deleted/archived, best-effort disable push tokens, then delete auth user
    await supabaseAdmin
      .from('profiles')
      .update({ account_status: 'deleted' })
      .eq('id', user.id);

    // Do NOT assume ON DELETE CASCADE exists on public.user_push_devices; disable
    // all enabled tokens server-side while keeping account deletion resilient.
    await disablePushDevicesForDeletedUser(
      {
        async disableAllEnabledForUser(targetUserId: string, nowIso: string) {
          const { error } = await supabaseAdmin
            .from('user_push_devices')
            .update({
              is_enabled: false,
              updated_at: nowIso,
            })
            .eq('owner_user_id', targetUserId)
            .eq('is_enabled', true);
          return { ok: !error };
        },
      },
      user.id
    );

    const { error: deleteUserErr } = await supabaseAdmin.auth.admin.deleteUser(user.id);
    if (deleteUserErr) {
      await supabaseAdmin
        .from('deleted_accounts_archive')
        .update({ archive_status: 'auth_delete_failed' })
        .eq('id', archiveId);
      return jsonResponse({ ok: false, error: 'auth_delete_failed' }, 500);
    }

    // 9. Mark archive complete
    await supabaseAdmin
      .from('deleted_accounts_archive')
      .update({
        archive_status: 'auth_deleted',
        auth_deleted_at: new Date().toISOString(),
      })
      .eq('id', archiveId);

    return jsonResponse({ ok: true, archive_id: archiveId });
  } catch (err) {
    console.error('[delete-account] failed:', err);
    await supabaseAdmin
      .from('deleted_accounts_archive')
      .update({ archive_status: 'failed' })
      .eq('id', archiveId);
    return jsonResponse({ ok: false, error: 'deletion_failed' }, 500);
  }
});
