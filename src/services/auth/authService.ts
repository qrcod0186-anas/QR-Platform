import type { User } from '@supabase/supabase-js';
import type {
  AuthServicePort,
  AuthSessionSnapshot,
  ServiceErrorCode,
  ServiceResult,
} from '../../types/service.types';
import type {
  ForgotPasswordPayload,
  LoginPayload,
  RegisterPayload,
  UserProfile,
} from '../../types/user.types';
import { normalizePhoneToE164 } from '../../utils/validators';
import { supabase, supabaseConfigStatus } from '../supabase/supabaseClient';

interface RawProfileRow {
  id?: string;
  display_name?: string | null;
  full_name?: string | null;
  phone_e164?: string | null;
  phone?: string | null;
  city?: string | null;
  account_status?: string | null;
  created_at?: string | null;
}

function isNetworkErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('fetch')
  );
}

function mapSupabaseAuthError(errorMessage: string): {
  code: ServiceErrorCode;
  message: string;
} {
  const lower = errorMessage.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return {
      code: 'INVALID_CREDENTIALS',
      message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    };
  }
  if (lower.includes('email not confirmed')) {
    return {
      code: 'EMAIL_NOT_CONFIRMED',
      message: 'يرجى تأكيد بريدك الإلكتروني أولًا عبر الرابط المرسل إليك قبل تسجيل الدخول.',
    };
  }
  if (
    lower.includes('user already registered') ||
    lower.includes('already been registered') ||
    lower.includes('email_exists')
  ) {
    return {
      code: 'EMAIL_ALREADY_EXISTS',
      message: 'هذا البريد الإلكتروني مسجل مسبقًا. جرّب تسجيل الدخول أو استعادة كلمة المرور.',
    };
  }
  if (isNetworkErrorMessage(errorMessage)) {
    return {
      code: 'NETWORK_ERROR',
      message: 'تعذر الاتصال بخادم المصادقة. تحقق من اتصال الإنترنت وحاول مرة أخرى.',
    };
  }

  return {
    code: 'UNKNOWN',
    message: 'تعذر إتمام العملية حاليًا. يرجى المحاولة مرة أخرى.',
  };
}

function mapUserProfile(authUser: User, profileRow: RawProfileRow): UserProfile {
  const meta = (authUser.user_metadata ?? {}) as Record<string, unknown>;
  const displayName =
    profileRow.display_name ??
    profileRow.full_name ??
    (typeof meta.full_name === 'string' ? meta.full_name : undefined) ??
    (typeof meta.display_name === 'string' ? meta.display_name : undefined) ??
    authUser.email ??
    'مستخدم';

  const profilePhone = typeof profileRow.phone_e164 === 'string' ? profileRow.phone_e164.trim() : '';
  const metadataPhone = typeof meta.phone_e164 === 'string' ? meta.phone_e164.trim() : '';

  let phone = '';
  let phoneSource: UserProfile['phoneSource'] = 'none';

  if (profilePhone) {
    phone = profilePhone;
    phoneSource = 'profile';
  } else if (metadataPhone) {
    phone = metadataPhone;
    phoneSource = 'metadata_temp';
  }

  return {
    id: authUser.id,
    fullName: displayName,
    email: authUser.email ?? '',
    phone,
    phoneSource,
    city: profileRow.city ?? undefined,
    accountStatus: profileRow.account_status ?? 'inactive',
    createdAt: profileRow.created_at ?? authUser.created_at,
    isDemoData: false,
  };
}

function classifyPostgrestProfileError(error: {
  code?: string;
  message?: string;
  details?: string | null;
}): AuthSessionSnapshot {
  const code = error.code ?? '';
  const message = error.message ?? '';
  const lowerMessage = message.toLowerCase();

  if (isNetworkErrorMessage(message)) {
    return {
      status: 'connection_error',
      user: null,
      errorCode: 'NETWORK_ERROR',
      message: 'تعذر الاتصال بقاعدة البيانات للتحقق من حالة الحساب.',
    };
  }

  if (
    code === '42501' ||
    lowerMessage.includes('permission denied') ||
    lowerMessage.includes('insufficient_privilege') ||
    lowerMessage.includes('row-level security')
  ) {
    return {
      status: 'inactive_account',
      user: null,
      errorCode: 'PROFILE_ACCESS_DENIED',
      message:
        'رفضت قاعدة البيانات قراءة سجل الملف الشخصي بسبب صلاحيات الوصول (RLS). لا يمكن متابعة الدخول دون التحقق من الحساب.',
    };
  }

  return {
    status: 'inactive_account',
    user: null,
    errorCode: 'PROFILE_QUERY_ERROR',
    message: code
      ? `تعذر قراءة ملف المستخدم من قاعدة البيانات (رمز الخطأ: ${code}). لا يمكن متابعة الدخول دون التحقق من الحساب.`
      : 'تعذر قراءة ملف المستخدم من قاعدة البيانات بسبب خطأ في الاستعلام. لا يمكن متابعة الدخول دون التحقق من الحساب.',
  };
}

async function resolveActiveProfile(authUser: User): Promise<AuthSessionSnapshot> {
  if (!supabase) {
    return {
      status: 'unauthenticated',
      user: null,
      errorCode: 'ENV_NOT_CONFIGURED',
      message: supabaseConfigStatus.message ?? undefined,
    };
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (error) {
      return classifyPostgrestProfileError(error);
    }

    const profileRow = data as RawProfileRow | null;
    if (!profileRow) {
      return {
        status: 'inactive_account',
        user: null,
        errorCode: 'PROFILE_NOT_FOUND',
        message: 'لم يتم العثور على سجل الملف الشخصي للمستخدم في قاعدة البيانات.',
      };
    }

    const mappedProfile = mapUserProfile(authUser, profileRow);
    if (profileRow.account_status !== 'active') {
      return {
        status: 'inactive_account',
        user: mappedProfile,
        errorCode: 'ACCOUNT_INACTIVE',
        message: 'حسابك غير نشط حاليًا أو موقوف. لا يمكن استخدام التطبيق حتى يصبح الحساب نشطًا.',
      };
    }

    return {
      status: 'authenticated',
      user: mappedProfile,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      status: isNetworkErrorMessage(msg) ? 'connection_error' : 'inactive_account',
      user: null,
      errorCode: isNetworkErrorMessage(msg) ? 'NETWORK_ERROR' : 'PROFILE_QUERY_ERROR',
      message: 'حدث خطأ غير متوقع أثناء التحقق من ملف الحساب.',
    };
  }
}

class SupabaseAuthService implements AuthServicePort {
  get isConfigured(): boolean {
    return supabaseConfigStatus.isConfigured && supabase !== null;
  }

  get configErrorMessage(): string | null {
    return supabaseConfigStatus.message;
  }

  async getCurrentSessionState(): Promise<AuthSessionSnapshot> {
    if (!supabase) {
      return {
        status: 'unauthenticated',
        user: null,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: supabaseConfigStatus.message ?? undefined,
      };
    }

    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        if (isNetworkErrorMessage(error.message)) {
          return {
            status: 'connection_error',
            user: null,
            errorCode: 'NETWORK_ERROR',
            message: 'تعذر التحقق من الجلسة الحالية بسبب انقطاع الاتصال.',
          };
        }
        return {
          status: 'unauthenticated',
          user: null,
        };
      }

      const sessionUser = data.session?.user;
      if (!sessionUser) {
        return {
          status: 'unauthenticated',
          user: null,
        };
      }

      return await resolveActiveProfile(sessionUser);
    } catch {
      return {
        status: 'connection_error',
        user: null,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بخدمة المصادقة لاستعادة الجلسة.',
      };
    }
  }

  subscribeToAuthChanges(callback: (snapshot: AuthSessionSnapshot) => void): () => void {
    if (!supabase) {
      return () => {};
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        callback({ status: 'unauthenticated', user: null });
        return;
      }

      // Defer Supabase PostgREST call outside the auth state callback to avoid client lock contention.
      window.setTimeout(() => {
        void resolveActiveProfile(session.user).then(callback);
      }, 0);
    });

    return () => {
      subscription.unsubscribe();
    };
  }

  async signIn(payload: LoginPayload): Promise<ServiceResult<UserProfile>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message:
          supabaseConfigStatus.message ??
          'إعدادات Supabase غير مهيأة في متغيرات البيئة.',
      };
    }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: payload.email.trim(),
        password: payload.password,
      });

      if (error || !data.user) {
        const mapped = mapSupabaseAuthError(error?.message ?? 'Unknown error');
        return {
          ok: false,
          errorCode: mapped.code,
          message: mapped.message,
        };
      }

      const profileSnapshot = await resolveActiveProfile(data.user);
      if (profileSnapshot.status !== 'authenticated' || !profileSnapshot.user) {
        return {
          ok: false,
          errorCode: profileSnapshot.errorCode ?? 'ACCOUNT_INACTIVE',
          message:
            profileSnapshot.message ??
            'تعذر تفعيل الجلسة لأن ملف الحساب غير مكتمل أو غير نشط.',
        };
      }

      return {
        ok: true,
        data: profileSnapshot.user,
        message: 'تم تسجيل الدخول بنجاح.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بخادم المصادقة. تحقق من اتصال الإنترنت.',
      };
    }
  }

  async signUp(payload: RegisterPayload): Promise<ServiceResult<UserProfile>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message:
          supabaseConfigStatus.message ??
          'إعدادات Supabase غير مهيأة في متغيرات البيئة.',
      };
    }

    const phoneE164 = normalizePhoneToE164(payload.phone);
    if (!phoneE164) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: 'يرجى إدخال رقم الجوال بصيغة دولية صحيحة (مثال: +966500000000).',
      };
    }

    try {
      const normalizedName = payload.fullName.trim();
      const { data, error } = await supabase.auth.signUp({
        email: payload.email.trim(),
        password: payload.password,
        options: {
          data: {
            full_name: normalizedName,
            display_name: normalizedName,
            phone_e164: phoneE164,
          },
        },
      });

      if (error) {
        const mapped = mapSupabaseAuthError(error.message);
        return {
          ok: false,
          errorCode: mapped.code,
          message: mapped.message,
        };
      }

      // Supabase returns an empty identities array when the email already exists with confirmation enabled.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return {
          ok: false,
          errorCode: 'EMAIL_ALREADY_EXISTS',
          message: 'هذا البريد الإلكتروني مسجل مسبقًا.',
        };
      }

      if (data.user && !data.session) {
        return {
          ok: true,
          requiresEmailConfirmation: true,
          message:
            'تم إنشاء الحساب بنجاح. يرجى فتح بريدك الإلكتروني لتأكيد الحساب ثم تسجيل الدخول.',
        };
      }

      if (data.user && data.session) {
        const profileSnapshot = await resolveActiveProfile(data.user);
        if (profileSnapshot.status === 'authenticated' && profileSnapshot.user) {
          return {
            ok: true,
            data: profileSnapshot.user,
            message: 'تم إنشاء الحساب وتفعيله بنجاح.',
          };
        }

        return {
          ok: false,
          errorCode: profileSnapshot.errorCode ?? 'PROFILE_NOT_FOUND',
          message:
            profileSnapshot.message ??
            'تم إنشاء حساب المصادقة، لكن ملف المستخدم غير نشط أو لم يكتمل بعد.',
        };
      }

      return {
        ok: false,
        errorCode: 'UNKNOWN',
        message: 'لم يتم إرجاع بيانات الحساب من الخادم.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بخادم التسجيل. تحقق من اتصال الإنترنت.',
      };
    }
  }

  async requestPasswordReset(payload: ForgotPasswordPayload): Promise<ServiceResult<void>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message:
          supabaseConfigStatus.message ??
          'إعدادات Supabase غير مهيأة في متغيرات البيئة.',
      };
    }

    try {
      const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(payload.email.trim(), {
        redirectTo,
      });

      if (error) {
        const mapped = mapSupabaseAuthError(error.message);
        return {
          ok: false,
          errorCode: mapped.code,
          message: mapped.message,
        };
      }

      return {
        ok: true,
        message:
          'تم إرسال طلب استعادة كلمة المرور. إذا كان البريد مسجلًا ستصلك رسالة بتعليمات إعادة التعيين.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بالخادم لإرسال طلب الاستعادة.',
      };
    }
  }

  async signOut(): Promise<ServiceResult<void>> {
    if (!supabase) {
      return {
        ok: true,
        message: 'تم الخروج من الجلسة المحلية.',
      };
    }

    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        return {
          ok: false,
          errorCode: 'UNKNOWN',
          message: 'تعذر تسجيل الخروج من الخادم.',
        };
      }
      return {
        ok: true,
        message: 'تم تسجيل الخروج بنجاح.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'حدث خطأ في الشبكة أثناء تسجيل الخروج.',
      };
    }
  }
}

export const authService: AuthServicePort = new SupabaseAuthService();
