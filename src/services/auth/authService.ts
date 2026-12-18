import { Browser } from '@capacitor/browser';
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
import { isValidEmail, normalizePhoneToE164 } from '../../utils/validators';
import { deviceService } from '../platform/deviceService';
import { supabase, supabaseConfigStatus } from '../supabase/supabaseClient';

interface RawProfileRow {
  id?: string;
  display_name?: string | null;
  full_name?: string | null;
  phone_e164?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  city?: string | null;
  account_status?: string | null;
  created_at?: string | null;
}

const CAPACITOR_OAUTH_REDIRECT = 'com.manas.qreza://auth-callback';

function isNetworkErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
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
  if (
    lower.includes('provider is not enabled') ||
    lower.includes('unsupported provider')
  ) {
    return {
      code: 'OAUTH_ERROR',
      message: 'تسجيل الدخول عبر Google غير مفعّل حاليًا في إعدادات Supabase Auth.',
    };
  }
  if (
    lower.includes('phone_provider_disabled') ||
    lower.includes('sms') ||
    lower.includes('phone provider')
  ) {
    return {
      code: 'OTP_REQUIRED',
      message:
        'خدمة التحقق عبر رسائل الهاتف (SMS OTP) غير مهيأة حاليًا في إعدادات Supabase Auth، ولا يمكن اعتماد رقم جديد دون تحقق.',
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
  const appMeta = (authUser.app_metadata ?? {}) as Record<string, unknown>;
  const displayName =
    profileRow.display_name ??
    profileRow.full_name ??
    (typeof meta.full_name === 'string' ? meta.full_name : undefined) ??
    (typeof meta.display_name === 'string' ? meta.display_name : undefined) ??
    (typeof meta.name === 'string' ? meta.name : undefined) ??
    authUser.email ??
    'مستخدم';

  const profilePhone =
    typeof profileRow.phone_e164 === 'string' ? profileRow.phone_e164.trim() : '';
  const authPhone = typeof authUser.phone === 'string' ? authUser.phone.trim() : '';
  const metadataPhone =
    typeof meta.phone_e164 === 'string' ? meta.phone_e164.trim() : '';

  let phone = '';
  let phoneSource: UserProfile['phoneSource'] = 'none';

  if (profilePhone) {
    phone = profilePhone;
    phoneSource = 'profile';
  } else if (authPhone) {
    phone = authPhone;
    phoneSource = 'profile';
  } else if (metadataPhone) {
    phone = metadataPhone;
    phoneSource = 'metadata_temp';
  }

  const avatarUrl =
    (typeof profileRow.avatar_url === 'string' && profileRow.avatar_url.trim()) ||
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;

  return {
    id: authUser.id,
    fullName: displayName,
    email: authUser.email ?? '',
    pendingEmail: authUser.new_email ?? null,
    phone,
    pendingPhone: authUser.new_phone ?? null,
    phoneSource,
    avatarUrl,
    city: profileRow.city ?? undefined,
    accountStatus: profileRow.account_status ?? 'inactive',
    authProvider: typeof appMeta.provider === 'string' ? appMeta.provider : 'email',
    createdAt: profileRow.created_at ?? authUser.created_at,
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

async function resolveActiveProfile(
  authUser: User,
  retryForTrigger = false
): Promise<AuthSessionSnapshot> {
  if (!supabase) {
    return {
      status: 'unauthenticated',
      user: null,
      errorCode: 'ENV_NOT_CONFIGURED',
      message: supabaseConfigStatus.message ?? undefined,
    };
  }

  try {
    let { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (!error && !data && retryForTrigger) {
      await new Promise((r) => window.setTimeout(r, 600));
      const retryRes = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .maybeSingle();
      data = retryRes.data;
      error = retryRes.error;
    }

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
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session?.user) {
        callback({ status: 'unauthenticated', user: null });
        return;
      }

      const shouldRetry = event === 'SIGNED_IN';
      window.setTimeout(() => {
        void resolveActiveProfile(session.user, shouldRetry).then(callback);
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

  async signInWithGoogle(): Promise<ServiceResult<{ redirected: boolean }>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message:
          supabaseConfigStatus.message ??
          'إعدادات Supabase غير مهيأة في متغيرات البيئة.',
      };
    }

    const isAndroidNative = deviceService.runtime === 'capacitor_android';
    const redirectTo = isAndroidNative
      ? CAPACITOR_OAUTH_REDIRECT
      : typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : undefined;

    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: isAndroidNative,
          queryParams: {
            prompt: 'select_account',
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

      if (isAndroidNative) {
        if (!data?.url) {
          return {
            ok: false,
            errorCode: 'OAUTH_ERROR',
            message: 'لم يرجع خادم المصادقة رابط تسجيل الدخول عبر Google.',
          };
        }
        await Browser.open({ url: data.url });
      }

      return {
        ok: true,
        data: { redirected: true },
        message: 'جارٍ التوجيه إلى صفحة تسجيل الدخول بحساب Google...',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر بدء تسجيل الدخول عبر Google. تحقق من اتصال الإنترنت وإعدادات المزود.',
      };
    }
  }

  async handleOAuthCallbackUrl(url: string): Promise<ServiceResult<UserProfile>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: 'إعدادات Supabase غير مهيأة.',
      };
    }

    try {
      const parsed = new URL(url);
      const searchParams = parsed.searchParams;
      const hashRaw = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
      const hashParams = new URLSearchParams(hashRaw);

      const errorParam = searchParams.get('error') ?? hashParams.get('error');
      const errorDesc =
        searchParams.get('error_description') ?? hashParams.get('error_description') ?? '';

      if (errorParam) {
        const lowerErr = `${errorParam} ${errorDesc}`.toLowerCase();
        if (lowerErr.includes('access_denied') || lowerErr.includes('cancel')) {
          return {
            ok: false,
            errorCode: 'OAUTH_CANCELLED',
            message: 'تم إلغاء تسجيل الدخول بحساب Google.',
          };
        }
        return {
          ok: false,
          errorCode: 'OAUTH_ERROR',
          message: 'تعذر إتمام تسجيل الدخول عبر Google. يرجى المحاولة مرة أخرى.',
        };
      }

      const code = searchParams.get('code');
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');

      let sessionUser: User | null = null;

      if (code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error || !data.user) {
          return {
            ok: false,
            errorCode: 'OAUTH_ERROR',
            message: 'تعذر تأكيد جلسة Google OAuth. أعد المحاولة من جديد.',
          };
        }
        sessionUser = data.user;
      } else if (accessToken && refreshToken) {
        const { data, error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (error || !data.user) {
          return {
            ok: false,
            errorCode: 'OAUTH_ERROR',
            message: 'تعذر استعادة جلسة Google OAuth.',
          };
        }
        sessionUser = data.user;
      } else {
        return {
          ok: false,
          errorCode: 'OAUTH_ERROR',
          message: 'رابط العودة من Google لا يحتوي على رمز مصادقة صالح.',
        };
      }

      const profileSnapshot = await resolveActiveProfile(sessionUser, true);
      if (profileSnapshot.status !== 'authenticated' || !profileSnapshot.user) {
        return {
          ok: false,
          errorCode: profileSnapshot.errorCode ?? 'PROFILE_NOT_FOUND',
          message:
            profileSnapshot.message ??
            'تم التحقق من حساب Google، لكن سجل الملف الشخصي غير نشط أو لم يكتمل بعد.',
        };
      }

      return {
        ok: true,
        data: profileSnapshot.user,
        message: 'تم تسجيل الدخول بحساب Google بنجاح.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'OAUTH_ERROR',
        message: 'حدث خطأ أثناء معالجة استجابة تسجيل الدخول بحساب Google.',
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
        const profileSnapshot = await resolveActiveProfile(data.user, true);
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

  async updateDisplayName(displayName: string): Promise<ServiceResult<UserProfile>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: 'إعدادات Supabase غير مهيأة.',
      };
    }

    const trimmed = displayName.trim();
    if (trimmed.length < 3 || trimmed.length > 80) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: 'يجب أن يتراوح الاسم بين 3 و80 حرفًا.',
      };
    }

    try {
      const { data: userRes, error: userErr } = await supabase.auth.getUser();
      if (userErr || !userRes.user) {
        return {
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          message: 'انتهت جلسة المستخدم. يرجى تسجيل الدخول مجددًا.',
        };
      }

      const { error: profileError } = await supabase
        .from('profiles')
        .update({ display_name: trimmed })
        .eq('id', userRes.user.id);

      if (profileError) {
        return {
          ok: false,
          errorCode:
            profileError.code === '42501' ? 'PROFILE_ACCESS_DENIED' : 'PROFILE_QUERY_ERROR',
          message: 'تعذر حفظ الاسم في سجل الملف الشخصي.',
        };
      }

      const { data: updatedAuth, error: authErr } = await supabase.auth.updateUser({
        data: {
          full_name: trimmed,
          display_name: trimmed,
        },
      });

      const targetUser = updatedAuth.user ?? userRes.user;
      if (authErr) {
        // Profile was updated; keep user refreshed from DB
        const snap = await resolveActiveProfile(userRes.user);
        if (snap.status === 'authenticated' && snap.user) {
          return {
            ok: true,
            data: snap.user,
            message: 'تم تحديث الاسم في ملفك الشخصي.',
          };
        }
      }

      const snapshot = await resolveActiveProfile(targetUser);
      if (snapshot.status !== 'authenticated' || !snapshot.user) {
        return {
          ok: false,
          errorCode: 'PROFILE_QUERY_ERROR',
          message: 'تم حفظ الاسم، لكن تعذر إعادة قراءة الملف الشخصي.',
        };
      }

      return {
        ok: true,
        data: snapshot.user,
        message: 'تم تحديث الاسم بنجاح.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بالخادم لتحديث الاسم.',
      };
    }
  }

  async requestPhoneUpdate(phoneE164: string): Promise<ServiceResult<{ pendingPhone: string }>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: 'إعدادات Supabase غير مهيأة.',
      };
    }

    const normalized = normalizePhoneToE164(phoneE164);
    if (!normalized) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: 'يرجى إدخال رقم الجوال بالصيغة الدولية الصحيحة (مثال: +966500000000).',
      };
    }

    try {
      const { error } = await supabase.auth.updateUser({
        phone: normalized,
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
        requiresVerification: true,
        data: { pendingPhone: normalized },
        message:
          'تم إرسال رمز التحقق (OTP) إلى رقم الجوال الجديد. لن يُعتمد الرقم حتى يتم تأكيد الرمز.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بالخادم لإرسال رمز التحقق للهاتف.',
      };
    }
  }

  async verifyPhoneUpdateOtp(
    phoneE164: string,
    otpToken: string
  ): Promise<ServiceResult<UserProfile>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: 'إعدادات Supabase غير مهيأة.',
      };
    }

    const normalized = normalizePhoneToE164(phoneE164);
    const cleanedOtp = otpToken.trim();
    if (!normalized || cleanedOtp.length < 4) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: 'يرجى إدخال رمز التحقق OTP بشكل صحيح.',
      };
    }

    try {
      const { data, error } = await supabase.auth.verifyOtp({
        phone: normalized,
        token: cleanedOtp,
        type: 'phone_change',
      });

      if (error || !data.user) {
        return {
          ok: false,
          errorCode: 'INVALID_CREDENTIALS',
          message: 'رمز التحقق غير صحيح أو منتهي الصلاحية. لم يتم تعديل رقم الهاتف.',
        };
      }

      // Sync verified phone to public.profiles only after OTP succeeds
      const { error: profileError } = await supabase
        .from('profiles')
        .update({ phone_e164: normalized })
        .eq('id', data.user.id);

      if (profileError) {
        return {
          ok: false,
          errorCode: 'PROFILE_QUERY_ERROR',
          message:
            'تم التحقق من الرقم في نظام المصادقة، لكن تعذر مزامنته مع سجل الملف الشخصي (RLS/صلاحيات).',
        };
      }

      const snapshot = await resolveActiveProfile(data.user);
      if (snapshot.status !== 'authenticated' || !snapshot.user) {
        return {
          ok: false,
          errorCode: 'PROFILE_QUERY_ERROR',
          message: 'تم تأكيد الرقم، لكن تعذر تحديث عرض الملف الشخصي.',
        };
      }

      return {
        ok: true,
        data: snapshot.user,
        message: 'تم التحقق من رقم الجوال الجديد واعتماده في حسابك بنجاح.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بالخادم للتحقق من رمز OTP.',
      };
    }
  }

  async requestEmailUpdate(newEmail: string): Promise<ServiceResult<{ pendingEmail: string }>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: 'إعدادات Supabase غير مهيأة.',
      };
    }

    const trimmed = newEmail.trim().toLowerCase();
    if (!isValidEmail(trimmed)) {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: 'يرجى إدخال بريد إلكتروني صحيح.',
      };
    }

    try {
      const emailRedirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
      const { data, error } = await supabase.auth.updateUser(
        { email: trimmed },
        emailRedirectTo ? { emailRedirectTo } : undefined
      );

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
        requiresVerification: true,
        data: { pendingEmail: data.user?.new_email ?? trimmed },
        message:
          'تم إرسال رابط تأكيد البريد الإلكتروني الجديد. لن يتغير البريد المعتمد قبل فتح الرابط وإتمام التأكيد.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بالخادم لطلب تغيير البريد الإلكتروني.',
      };
    }
  }

  async deleteAccountPermanently(payload: {
    confirmation: string;
    password?: string;
  }): Promise<ServiceResult<void>> {
    if (!supabase) {
      return {
        ok: false,
        errorCode: 'ENV_NOT_CONFIGURED',
        message: 'إعدادات Supabase غير مهيأة.',
      };
    }

    try {
      const { data: userRes, error: userErr } = await supabase.auth.getUser();
      if (userErr || !userRes.user) {
        return {
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          message: 'يجب أن تكون مسجلًا للدخول لإتمام حذف الحساب.',
        };
      }

      // Re-authenticate password if provided for email/password accounts
      if (payload.password && userRes.user.email) {
        const { error: reauthError } = await supabase.auth.signInWithPassword({
          email: userRes.user.email,
          password: payload.password,
        });
        if (reauthError) {
          return {
            ok: false,
            errorCode: 'INVALID_CREDENTIALS',
            message: 'كلمة المرور غير صحيحة. فشل إعادة التحقق من الهوية.',
          };
        }
      }

      const { data, error } = await supabase.functions.invoke('delete-account', {
        body: {
          confirmation: payload.confirmation,
          password: payload.password,
        },
      });

      if (error) {
        const msg = (error.message ?? '').toLowerCase();
        if (
          msg.includes('404') ||
          msg.includes('not found') ||
          msg.includes('failed to send a request to the edge function') ||
          msg.includes('relay')
        ) {
          return {
            ok: false,
            errorCode: 'EDGE_FUNCTION_NOT_DEPLOYED',
            message:
              'وظيفة حذف الحساب الخلفية (Edge Function: delete-account) غير منشورة بعد على مشروع Supabase DEV. لا يمكن حذف الحساب من الواجهة دونها.',
          };
        }
        return {
          ok: false,
          errorCode: 'RPC_ERROR',
          message: 'تعذر تنفيذ حذف الحساب على الخادم. يرجى المحاولة لاحقًا.',
        };
      }

      const resp = data as { ok?: boolean; status?: string; message?: string } | null;
      if (!resp || resp.ok !== true) {
        return {
          ok: false,
          errorCode: 'RPC_INVALID_RESPONSE',
          message:
            resp?.message ??
            'لم يؤكد الخادم اكتمال أرشفة وحذف الحساب. لم يتم حذف الجلسة.',
        };
      }

      return {
        ok: true,
        message: 'تم أرشفة بياناتك وإيقاف جميع الكروت وحذف الحساب نهائيًا.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: 'تعذر الاتصال بخادم حذف الحساب. تحقق من اتصال الإنترنت.',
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
