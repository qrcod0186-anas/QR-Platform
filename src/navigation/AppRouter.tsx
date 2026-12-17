import React from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import { AlertBanner } from '../components/ui/AlertBanner';
import { Button } from '../components/ui/Button';
import { ErrorState, LoadingState } from '../components/ui/StateViews';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { AppShellLayout } from '../layouts/AppShellLayout';
import { AuthLayout } from '../layouts/AuthLayout';
import { ForgotPasswordPage } from '../pages/auth/ForgotPasswordPage';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import { WelcomePage } from '../pages/auth/WelcomePage';
import { AddCardPage } from '../pages/cards/AddCardPage';
import { CardDetailsPage } from '../pages/cards/CardDetailsPage';
import { MyCardsPage } from '../pages/cards/MyCardsPage';
import { HomePage } from '../pages/dashboard/HomePage';
import { ProfilePage } from '../pages/account/ProfilePage';
import { SettingsPage } from '../pages/account/SettingsPage';
import { useAppSettings } from '../hooks/useAppSettings';
import { useAuth } from '../hooks/useAuth';
import { useCards } from '../hooks/useCards';
import { useNavigation } from '../hooks/useNavigation';
import type { AppRoute, AuthRoute } from '../types/navigation.types';

export const AppRouter: React.FC = () => {
  const { settings, updateSetting, resetSettings } = useAppSettings();
  const {
    authMode,
    isSupabaseConfigured,
    configErrorMessage,
    user,
    sessionErrorMessage,
    isSubmitting,
    authFeedback,
    clearFeedback,
    restoreSession,
    attemptSignIn,
    attemptSignUp,
    attemptPasswordReset,
    enterDemoPreview,
    signOutOrExitDemo,
  } = useAuth();

  const {
    cards,
    summary,
    viewState,
    cardsErrorMessage,
    setViewState,
    getCardById,
    toggleCardSettingLocal,
    toggleCardPauseLocal,
    reloadCards,
  } = useCards(authMode);

  const { currentRoute, selectedCardId, navigate, openCardDetails, goBack } =
    useNavigation('welcome');

  const handleEnterDemo = () => {
    enterDemoPreview();
    navigate('home');
  };

  const handleSignOutOrExitDemo = async () => {
    await signOutOrExitDemo();
    navigate('welcome');
  };

  const handleNavigateAuth = (route: AuthRoute) => {
    navigate(route);
  };

  const handleNavigateApp = (route: AppRoute) => {
    navigate(route);
  };

  // Never render internal application screens until session state is resolved
  if (authMode === 'loading') {
    return (
      <AuthLayout>
        <div className="mx-auto w-full max-w-md">
          <LoadingState message="جارٍ التحقق من حالة الجلسة..." />
        </div>
      </AuthLayout>
    );
  }

  // Non-bypassable gate for inactive/suspended accounts or profile verification errors
  if (authMode === 'inactive_account') {
    const gateTitle =
      user && user.accountStatus !== 'active'
        ? 'حالة الحساب غير نشطة'
        : 'تعذر التحقق من ملف الحساب';

    return (
      <AuthLayout title={gateTitle}>
        <div className="mx-auto w-full max-w-md">
          <SurfaceCard padding="lg" className="space-y-5">
            <AlertBanner
              variant="error"
              title="تعذر تفعيل الدخول"
              message={
                sessionErrorMessage ??
                'حسابك غير نشط حاليًا أو لم يكتمل ملف الحساب في قاعدة البيانات.'
              }
            />
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <Button
                fullWidth
                variant="outline"
                onClick={() => void restoreSession()}
                leadingIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              >
                إعادة التحقق
              </Button>
              <Button
                fullWidth
                variant="secondary"
                onClick={() => void handleSignOutOrExitDemo()}
                leadingIcon={<LogOut className="h-4 w-4" aria-hidden="true" />}
              >
                تسجيل الخروج
              </Button>
            </div>
          </SurfaceCard>
        </div>
      </AuthLayout>
    );
  }

  // Connection error gate when session verification cannot reach Supabase
  if (authMode === 'connection_error') {
    return (
      <AuthLayout title="تعذر الاتصال بالخادم">
        <div className="mx-auto w-full max-w-md space-y-4">
          <ErrorState
            title="فشل التحقق من الجلسة"
            description={
              sessionErrorMessage ??
              'تعذر الاتصال بخادم المصادقة. تحقق من اتصال الإنترنت وأعد المحاولة.'
            }
            actionLabel="إعادة المحاولة"
            onAction={() => void restoreSession()}
          />
          <div className="text-center">
            <Button variant="ghost" onClick={handleEnterDemo}>
              فتح وضع المعاينة المحلية (DEMO)
            </Button>
          </div>
        </div>
      </AuthLayout>
    );
  }

  if (authMode === 'unauthenticated' || !user) {
    switch (currentRoute) {
      case 'login':
        return (
          <LoginPage
            isSubmitting={isSubmitting}
            isSupabaseConfigured={isSupabaseConfigured}
            configErrorMessage={configErrorMessage}
            authFeedback={authFeedback}
            onSubmitLogin={attemptSignIn}
            onNavigateAuth={handleNavigateAuth}
            onClearFeedback={clearFeedback}
          />
        );
      case 'register':
        return (
          <RegisterPage
            isSubmitting={isSubmitting}
            isSupabaseConfigured={isSupabaseConfigured}
            configErrorMessage={configErrorMessage}
            authFeedback={authFeedback}
            onSubmitRegister={attemptSignUp}
            onNavigateAuth={handleNavigateAuth}
            onClearFeedback={clearFeedback}
          />
        );
      case 'forgot_password':
        return (
          <ForgotPasswordPage
            isSubmitting={isSubmitting}
            isSupabaseConfigured={isSupabaseConfigured}
            configErrorMessage={configErrorMessage}
            authFeedback={authFeedback}
            onSubmitRecovery={attemptPasswordReset}
            onNavigateAuth={handleNavigateAuth}
            onClearFeedback={clearFeedback}
          />
        );
      case 'welcome':
      default:
        return (
          <WelcomePage
            isSupabaseConfigured={isSupabaseConfigured}
            configErrorMessage={configErrorMessage}
            onNavigateAuth={handleNavigateAuth}
            onEnterDemoPreview={handleEnterDemo}
          />
        );
    }
  }

  const isDemoMode = authMode === 'demo_preview';

  const activeAppRoute: AppRoute =
    currentRoute === 'welcome' ||
    currentRoute === 'login' ||
    currentRoute === 'register' ||
    currentRoute === 'forgot_password'
      ? 'home'
      : currentRoute;

  const selectedCard = getCardById(selectedCardId);

  return (
    <AppShellLayout
      currentRoute={activeAppRoute}
      userName={user.fullName}
      isDemoMode={isDemoMode}
      showBackButton={activeAppRoute === 'card_details'}
      onBack={goBack}
      onNavigate={handleNavigateApp}
      onSignOut={() => void handleSignOutOrExitDemo()}
    >
      {activeAppRoute === 'home' && (
        <HomePage
          userName={user.fullName}
          isDemoMode={isDemoMode}
          summary={summary}
          cards={cards}
          viewState={viewState}
          cardsErrorMessage={cardsErrorMessage}
          hideSensitiveSerial={settings.hideSensitivePreviewInList}
          onNavigate={handleNavigateApp}
          onSelectCard={openCardDetails}
          onReloadCards={reloadCards}
        />
      )}

      {activeAppRoute === 'my_cards' && (
        <MyCardsPage
          isDemoMode={isDemoMode}
          cards={cards}
          viewState={viewState}
          cardsErrorMessage={cardsErrorMessage}
          hideSensitiveSerial={settings.hideSensitivePreviewInList}
          onChangeViewState={setViewState}
          onReload={reloadCards}
          onSelectCard={openCardDetails}
          onNavigate={handleNavigateApp}
        />
      )}

      {activeAppRoute === 'card_details' && (
        <CardDetailsPage
          card={selectedCard}
          onToggleSetting={toggleCardSettingLocal}
          onTogglePause={toggleCardPauseLocal}
          onNavigate={handleNavigateApp}
        />
      )}

      {activeAppRoute === 'add_card' && <AddCardPage />}

      {activeAppRoute === 'profile' && (
        <ProfilePage
          user={user}
          isDemoMode={isDemoMode}
          summary={summary}
          onNavigate={handleNavigateApp}
          onSignOut={() => void handleSignOutOrExitDemo()}
        />
      )}

      {activeAppRoute === 'settings' && (
        <SettingsPage
          settings={settings}
          onUpdateSetting={updateSetting}
          onResetSettings={resetSettings}
        />
      )}
    </AppShellLayout>
  );
};
