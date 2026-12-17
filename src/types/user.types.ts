export type AuthMode =
  | 'loading'
  | 'unauthenticated'
  | 'authenticated'
  | 'inactive_account'
  | 'connection_error'
  | 'demo_preview';

export type AccountStatus = 'active' | 'inactive' | 'suspended' | string;

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  phoneSource?: 'profile' | 'metadata_temp' | 'none';
  city?: string;
  accountStatus: AccountStatus;
  createdAt: string;
  isDemoData: boolean;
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
