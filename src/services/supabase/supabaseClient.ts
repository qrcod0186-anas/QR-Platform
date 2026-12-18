import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const rawUrl = metaEnv.VITE_SUPABASE_URL?.trim() ?? '';
const rawAnonKey =
  (metaEnv.VITE_SUPABASE_ANON_KEY?.trim() ||
    metaEnv.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()) ??
  '';

function isPlaceholderValue(value: string): boolean {
  return (
    !value ||
    value.startsWith('YOUR_') ||
    value.startsWith('MY_') ||
    value.includes('YOUR_SUPABASE')
  );
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface SupabaseConfigStatus {
  isConfigured: boolean;
  missingVars: string[];
  message: string | null;
}

const missingVars: string[] = [];
if (isPlaceholderValue(rawUrl) || !isValidHttpUrl(rawUrl)) {
  missingVars.push('VITE_SUPABASE_URL');
}
if (isPlaceholderValue(rawAnonKey)) {
  missingVars.push('VITE_SUPABASE_ANON_KEY');
}

export const supabaseConfigStatus: SupabaseConfigStatus =
  missingVars.length === 0
    ? {
        isConfigured: true,
        missingVars: [],
        message: null,
      }
    : {
        isConfigured: false,
        missingVars,
        message: `إعدادات الاتصال بـ Supabase غير مكتملة في متغيرات البيئة (${missingVars.join('، ')}). يرجى ضبطها دون وضع مفاتيح سرية في الكود.`,
      };

/**
 * Single shared Supabase client instance with session persistence and auto-refresh enabled.
 * Remains null when required public environment variables are not configured.
 */
export const supabase: SupabaseClient | null = supabaseConfigStatus.isConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
