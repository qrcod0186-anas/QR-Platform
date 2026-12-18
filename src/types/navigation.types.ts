export type AuthRoute = 'welcome' | 'login' | 'register' | 'forgot_password';

export type AppRoute =
  | 'home'
  | 'my_cards'
  | 'card_details'
  | 'add_card'
  | 'notifications'
  | 'profile'
  | 'settings';

export type RouteName = AuthRoute | AppRoute;

export interface NavigationState {
  currentRoute: RouteName;
  selectedCardId: string | null;
  history: RouteName[];
}
