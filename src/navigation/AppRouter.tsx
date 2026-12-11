import React from 'react';
import { AppShellLayout } from '../layouts/AppShellLayout';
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
    user,
    isSubmitting,
    authFeedback,
    clearFeedback,
    attemptSignIn,
    attemptSignUp,
    attemptPasswordReset,
    enterDemoPreview,
    exitDemoPreview,
  } = useAuth();
  const {
    cards,
    summary,
    viewState,
    setViewState,
    getCardById,
    toggleCardSettingLocal,
    toggleCardPauseLocal,
    simulateReload,
  } = useCards();

  const { currentRoute, selectedCardId, navigate, openCardDetails, goBack } =
    useNavigation('welcome');

  const handleEnterDemo = () => {
    enterDemoPreview();
    navigate('home');
  };

  const handleExitDemo = async () => {
    await exitDemoPreview();
    navigate('welcome');
  };

  const handleNavigateAuth = (route: AuthRoute) => {
    navigate(route);
  };

  const handleNavigateApp = (route: AppRoute) => {
    navigate(route);
  };

  if (authMode === 'unauthenticated' || !user) {
    switch (currentRoute) {
      case 'login':
        return (
          <LoginPage
            isSubmitting={isSubmitting}
            authFeedback={authFeedback}
            onSubmitLogin={attemptSignIn}
            onNavigateAuth={handleNavigateAuth}
            onEnterDemoPreview={handleEnterDemo}
            onClearFeedback={clearFeedback}
          />
        );
      case 'register':
        return (
          <RegisterPage
            isSubmitting={isSubmitting}
            authFeedback={authFeedback}
            onSubmitRegister={attemptSignUp}
            onNavigateAuth={handleNavigateAuth}
            onEnterDemoPreview={handleEnterDemo}
            onClearFeedback={clearFeedback}
          />
        );
      case 'forgot_password':
        return (
          <ForgotPasswordPage
            isSubmitting={isSubmitting}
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
            onNavigateAuth={handleNavigateAuth}
            onEnterDemoPreview={handleEnterDemo}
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
      showBackButton={activeAppRoute === 'card_details'}
      onBack={goBack}
      onNavigate={handleNavigateApp}
      onExitDemo={handleExitDemo}
    >
      {activeAppRoute === 'home' && (
        <HomePage
          userName={user.fullName}
          summary={summary}
          cards={cards}
          hideSensitiveSerial={settings.hideSensitivePreviewInList}
          onNavigate={handleNavigateApp}
          onSelectCard={openCardDetails}
        />
      )}

      {activeAppRoute === 'my_cards' && (
        <MyCardsPage
          cards={cards}
          viewState={viewState}
          hideSensitiveSerial={settings.hideSensitivePreviewInList}
          onChangeViewState={setViewState}
          onSimulateReload={simulateReload}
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
          summary={summary}
          onNavigate={handleNavigateApp}
          onExitDemo={handleExitDemo}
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
