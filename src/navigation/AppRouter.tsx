import React, { useCallback, useRef } from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import { InstantNotificationModal } from '../components/notifications/InstantNotificationModal';
import { AlertBanner } from '../components/ui/AlertBanner';
import { Button } from '../components/ui/Button';
import { SplashScreen } from '../components/ui/SplashScreen';
import { ErrorState } from '../components/ui/StateViews';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useAppSettings } from '../hooks/useAppSettings';
import { useAuth } from '../hooks/useAuth';
import { useCards } from '../hooks/useCards';
import { useInstantNotification } from '../hooks/useInstantNotification';
import { useNavigation } from '../hooks/useNavigation';
import {
  useNotifications,
  type OwnerNotificationRealtimePayload,
} from '../hooks/useNotifications';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { AppShellLayout } from '../layouts/AppShellLayout';
import { AuthLayout } from '../layouts/AuthLayout';
import { BlockedVisitorsPage } from '../pages/account/BlockedVisitorsPage';
import { NotificationsPage } from '../pages/account/NotificationsPage';
import { ProfilePage } from '../pages/account/ProfilePage';
import { SettingsPage } from '../pages/account/SettingsPage';
import { ForgotPasswordPage } from '../pages/auth/ForgotPasswordPage';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import { WelcomePage } from '../pages/auth/WelcomePage';
import { AddCardPage } from '../pages/cards/AddCardPage';
import { CardDetailsPage } from '../pages/cards/CardDetailsPage';
import { MyCardsPage } from '../pages/cards/MyCardsPage';
import { HomePage } from '../pages/dashboard/HomePage';
import type { AppRoute, AuthRoute } from '../types/navigation.types';
import type { OwnerNotification } from '../types/service.types';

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
    refreshProfile,
    attemptSignIn,
    attemptGoogleSignIn,
    attemptSignUp,
    attemptPasswordReset,
    signOut,
    clearLocalSessionAfterAccountDeletion,
  } = useAuth();

  const {
    cards,
    summary,
    viewState,
    cardsErrorMessage,
    getCardById,
    reloadCards,
  } = useCards(authMode);

  const instantHandlersRef = useRef<{
    onLoaded: (list: OwnerNotification[]) => void;
    onRealtime: (payload: OwnerNotificationRealtimePayload) => void;
    onAllDeleted: (deletedSnapshot: OwnerNotification[]) => void;
  }>({
    onLoaded: () => {},
    onRealtime: () => {},
    onAllDeleted: () => {},
  });

  const handleNotificationsLoadedBridge = useCallback((list: OwnerNotification[]) => {
    instantHandlersRef.current.onLoaded(list);
  }, []);

  const handleRealtimePayloadBridge = useCallback(
    (payload: OwnerNotificationRealtimePayload) => {
      instantHandlersRef.current.onRealtime(payload);
    },
    []
  );

  const handleAllNotificationsDeletedBridge = useCallback(
    (deletedSnapshot: OwnerNotification[]) => {
      instantHandlersRef.current.onAllDeleted(deletedSnapshot);
    },
    []
  );

  const {
    notifications,
    unreadCount: unreadNotificationsCount,
    viewState: notificationsViewState,
    errorMessage: notificationsErrorMessage,
    migrationRequired: notificationsMigrationRequired,
    isDeletingAll: isDeletingAllNotifications,
    reloadNotifications,
    silentReloadNotifications,
    markAsRead,
    markAllAsRead,
    deleteAllNotifications,
  } = useNotifications(authMode, user?.id, {
    onNotificationsLoaded: handleNotificationsLoadedBridge,
    onRealtimePayload: handleRealtimePayloadBridge,
    onAllNotificationsDeleted: handleAllNotificationsDeletedBridge,
  });

  const { currentRoute, selectedCardId, navigate, openCardDetails, goBack } =
    useNavigation('welcome');

  const instantNotification = useInstantNotification({
    authMode,
    userId: user?.id,
    notifications,
    cards,
    cardsViewState: viewState,
    onMarkAsRead: markAsRead,
    onNavigateApp: navigate,
    onOpenCardDetails: openCardDetails,
  });

  instantHandlersRef.current = {
    onLoaded: instantNotification.handleNotificationsLoaded,
    onRealtime: instantNotification.handleRealtimePayload,
    onAllDeleted: instantNotification.clearAllNotifications,
  };

  usePushNotifications({
    authMode,
    userId: user?.id,
    cards,
    cardsViewState: viewState,
    onRefreshNotifications: silentReloadNotifications,
    onForegroundNotification: instantNotification.handleForegroundPush,
    onNavigateApp: navigate,
    onOpenCardDetails: openCardDetails,
  });

  const handleSignOut = async () => {
    await signOut();
    navigate('welcome');
  };

  const handleAccountDeleted = async () => {
    await clearLocalSessionAfterAccountDeletion();
    navigate('welcome');
  };

  const handleNavigateAuth = (route: AuthRoute) => {
    navigate(route);
  };

  const handleNavigateApp = (route: AppRoute) => {
    navigate(route);
  };

  // Branded QREZA Splash Screen remains strictly until initial session verification resolves
  if (authMode === 'loading') {
    return <SplashScreen />;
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
                onClick={() => void handleSignOut()}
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
        <div className="mx-auto w-full max-w-md">
          <ErrorState
            title="فشل التحقق من الجلسة"
            description={
              sessionErrorMessage ??
              'تعذر الاتصال بخادم المصادقة. تحقق من اتصال الإنترنت وأعد المحاولة.'
            }
            actionLabel="إعادة المحاولة"
            onAction={() => void restoreSession()}
          />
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
            onGoogleSignIn={attemptGoogleSignIn}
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
            onGoogleSignIn={attemptGoogleSignIn}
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
          />
        );
    }
  }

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
      unreadNotificationsCount={unreadNotificationsCount}
      showBackButton={
        activeAppRoute === 'card_details' || activeAppRoute === 'blocked_visitors'
      }
      onBack={goBack}
      onNavigate={handleNavigateApp}
      onSignOut={() => void handleSignOut()}
    >
      {activeAppRoute === 'home' && (
        <HomePage
          userName={user.fullName}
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
          cards={cards}
          viewState={viewState}
          cardsErrorMessage={cardsErrorMessage}
          hideSensitiveSerial={settings.hideSensitivePreviewInList}
          onReload={reloadCards}
          onSelectCard={openCardDetails}
          onNavigate={handleNavigateApp}
        />
      )}

      {activeAppRoute === 'card_details' && (
        <CardDetailsPage
          card={selectedCard}
          onNavigate={handleNavigateApp}
          onCardsChanged={reloadCards}
        />
      )}

      {activeAppRoute === 'add_card' && (
        <AddCardPage
          onCardActivated={reloadCards}
          onNavigate={handleNavigateApp}
          onOpenCardDetails={openCardDetails}
        />
      )}

      {activeAppRoute === 'notifications' && (
        <NotificationsPage
          notifications={notifications}
          unreadCount={unreadNotificationsCount}
          viewState={notificationsViewState}
          errorMessage={notificationsErrorMessage}
          migrationRequired={notificationsMigrationRequired}
          isDeletingAll={isDeletingAllNotifications}
          onReload={reloadNotifications}
          onMarkAsRead={markAsRead}
          onMarkAllAsRead={markAllAsRead}
          onDeleteAll={deleteAllNotifications}
          onOpenCardDetails={openCardDetails}
        />
      )}

      {activeAppRoute === 'blocked_visitors' && (
        <BlockedVisitorsPage
          cards={cards}
          onNavigate={handleNavigateApp}
          onOpenCardDetails={openCardDetails}
        />
      )}

      {activeAppRoute === 'profile' && (
        <ProfilePage
          user={user}
          summary={summary}
          unreadNotificationsCount={unreadNotificationsCount}
          onNavigate={handleNavigateApp}
          onProfileUpdated={refreshProfile}
          onSignOut={() => void handleSignOut()}
        />
      )}

      {activeAppRoute === 'settings' && (
        <SettingsPage
          user={user}
          cards={cards}
          settings={settings}
          unreadNotificationsCount={unreadNotificationsCount}
          onNavigate={handleNavigateApp}
          onReloadCards={reloadCards}
          onUpdateSetting={updateSetting}
          onResetSettings={resetSettings}
          onAccountDeleted={handleAccountDeleted}
        />
      )}
      <InstantNotificationModal
        notification={instantNotification.activeNotification}
        queuedCount={instantNotification.queuedCount}
        isSubmitting={instantNotification.isSubmitting}
        actionError={instantNotification.actionError}
        onAcknowledge={() => void instantNotification.acknowledgeNotification()}
        onOpenCard={() => void instantNotification.openNotificationCard()}
        onDismiss={instantNotification.dismissNotification}
      />
    </AppShellLayout>
  );
};
