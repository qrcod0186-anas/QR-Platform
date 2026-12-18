export type AuthMode =
  | 'loading'
  | 'unauthenticated'
  | 'authenticated'
  | 'inactive_account'
  | 'connection_error';

export type AccountStatus = 'active' | 'inactive' | 'suspended' | string;

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  pendingEmail?: string | null;
  phone: string;
  pendingPhone?: string | null;
  phoneSource?: 'profile' | 'metadata_temp' | 'none';
  avatarUrl?: string | null;
  city?: string;
  accountStatus: AccountStatus;
  authProvider?: 'email' | 'google' | string;
  createdAt: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}

export interface ForgotPasswordPayload {
  email: string;
}
