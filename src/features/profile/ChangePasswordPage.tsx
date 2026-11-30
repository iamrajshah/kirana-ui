import { fieldError } from '@core/services/fieldErrors';
import React, { useState } from 'react';
import { apiErrorMessage } from '@core/services/notificationService';
import {
  IonPage,
  IonContent,
  IonCard,
  IonCardHeader,
  IonCardTitle,
  IonCardContent,
  IonButton,
  IonIcon,
  IonToast,
  IonBackButton,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonList,
  IonItem,
  IonLabel,
} from '@ionic/react';
import { save, lockClosed, checkmarkCircle } from 'ionicons/icons';
import { Input } from '@components/Input';
import { useChangePasswordMutation } from '@core/api/userApi';
import { useHistory } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '@core/constants';
import { useAppDispatch } from '@hooks/useAppDispatch';
import { logout } from '@core/auth/authSlice';
import './ChangePasswordPage.css';

export const ChangePasswordPage: React.FC = () => {
  const history = useHistory();
  const dispatch = useAppDispatch();
  const { t } = useTranslation();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showSuccess, setShowSuccess] = useState(false);
  const [showError, setShowError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [changePassword, { error: changePasswordError, isLoading: changingPassword }] =
    useChangePasswordMutation();

  const validatePassword = (password: string) => {
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumber = /\d/.test(password);
    const isLongEnough = password.length >= 8;

    return {
      hasUpperCase,
      hasLowerCase,
      hasNumber,
      isLongEnough,
      isValid: hasUpperCase && hasLowerCase && hasNumber && isLongEnough,
    };
  };

  const passwordValidation = validatePassword(newPassword);

  const resetForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  const handleChangePassword = async () => {
    const errors: Record<string, string> = {};
    if (!currentPassword.trim()) errors.currentPassword = t('foundation.password.currentRequired');
    if (!newPassword.trim()) errors.newPassword = t('foundation.password.newRequired');
    else if (!passwordValidation.isValid)
      errors.newPassword = t('foundation.password.requirementsFailed');
    else if (currentPassword === newPassword)
      errors.newPassword = t('foundation.password.different');
    if (!confirmPassword) errors.confirmPassword = t('validation.confirmRequired');
    else if (newPassword !== confirmPassword)
      errors.confirmPassword = t('foundation.password.mismatch');
    setLocalErrors(errors);
    if (changingPassword || Object.keys(errors).length) return;

    try {
      await changePassword({
        currentPassword,
        newPassword,
      }).unwrap();

      setShowSuccess(true);
      resetForm();

      // The server revokes every existing session after a password change.
      // Clear the now-invalid local session and require a fresh sign-in.
      setTimeout(() => {
        dispatch(logout());
        history.replace(ROUTES.LOGIN);
      }, 1500);
    } catch (error: unknown) {
      console.error('❌ Error changing password:', error);
      setErrorMessage(apiErrorMessage(error, t('foundation.password.changeFailed')));
      setShowError(true);
    }
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/dashboard" />
          </IonButtons>
          <IonTitle>{t('profile.changePassword')}</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding">
        <IonCard>
          <IonCardHeader>
            <IonCardTitle>
              <IonIcon icon={lockClosed} style={{ marginRight: '8px' }} />
              {t('foundation.password.updateTitle')}
            </IonCardTitle>
          </IonCardHeader>
          <IonCardContent>
            <Input
              error={
                localErrors.currentPassword ??
                fieldError(changePasswordError, 'currentPassword', 'current_password')
              }
              label={t('profile.currentPasswordLabel')}
              value={currentPassword}
              onChange={setCurrentPassword}
              type="password"
              placeholder={t('profile.currentPasswordPlaceholder')}
              required
            />
            <Input
              error={
                localErrors.newPassword ??
                fieldError(changePasswordError, 'newPassword', 'new_password')
              }
              label={t('profile.newPasswordLabel')}
              value={newPassword}
              onChange={setNewPassword}
              type="password"
              placeholder={t('profile.newPasswordPlaceholder')}
              required
            />
            <Input
              error={
                localErrors.confirmPassword ??
                fieldError(changePasswordError, 'confirmPassword', 'confirm_password')
              }
              label={t('profile.confirmPasswordLabel')}
              value={confirmPassword}
              onChange={setConfirmPassword}
              type="password"
              placeholder={t('profile.confirmPasswordPlaceholder')}
              required
            />

            <IonButton
              onClick={handleChangePassword}
              expand="block"
              style={{ marginTop: '20px' }}
              disabled={changingPassword}
            >
              <IonIcon icon={save} slot="start" />
              {t('profile.changePassword')}
            </IonButton>
          </IonCardContent>
        </IonCard>

        <IonCard>
          <IonCardHeader>
            <IonCardTitle>{t('profile.passwordRequirements')}</IonCardTitle>
          </IonCardHeader>
          <IonCardContent>
            <IonList lines="none">
              <IonItem className={passwordValidation.isLongEnough ? 'valid' : 'invalid'}>
                <IonIcon
                  icon={checkmarkCircle}
                  slot="start"
                  color={passwordValidation.isLongEnough ? 'success' : 'medium'}
                />
                <IonLabel>{t('foundation.password.minimumLength')}</IonLabel>
              </IonItem>
              <IonItem className={passwordValidation.hasUpperCase ? 'valid' : 'invalid'}>
                <IonIcon
                  icon={checkmarkCircle}
                  slot="start"
                  color={passwordValidation.hasUpperCase ? 'success' : 'medium'}
                />
                <IonLabel>{t('foundation.password.uppercase')}</IonLabel>
              </IonItem>
              <IonItem className={passwordValidation.hasLowerCase ? 'valid' : 'invalid'}>
                <IonIcon
                  icon={checkmarkCircle}
                  slot="start"
                  color={passwordValidation.hasLowerCase ? 'success' : 'medium'}
                />
                <IonLabel>{t('foundation.password.lowercase')}</IonLabel>
              </IonItem>
              <IonItem className={passwordValidation.hasNumber ? 'valid' : 'invalid'}>
                <IonIcon
                  icon={checkmarkCircle}
                  slot="start"
                  color={passwordValidation.hasNumber ? 'success' : 'medium'}
                />
                <IonLabel>{t('foundation.password.number')}</IonLabel>
              </IonItem>
            </IonList>
          </IonCardContent>
        </IonCard>

        <IonToast
          isOpen={showSuccess}
          onDidDismiss={() => setShowSuccess(false)}
          message={t('foundation.password.success')}
          duration={2000}
          color="success"
        />

        <IonToast
          isOpen={showError}
          onDidDismiss={() => setShowError(false)}
          message={errorMessage}
          duration={3000}
          color="danger"
        />
      </IonContent>
    </IonPage>
  );
};
