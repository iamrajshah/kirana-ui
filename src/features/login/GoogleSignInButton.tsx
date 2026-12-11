import React, { useEffect, useRef } from 'react';
import {
  NativeGoogleCredentialProvider,
  WebGoogleIdentityProvider,
} from './googleIdentityProvider';
import { useTranslation } from 'react-i18next';
import { isNativeAndroid, isNativeIOS } from '@core/auth/deviceIdentity';
import { KiranaNativeAuth } from '@core/auth/nativeAuthPlugin';
import { isIOSStoreBuild } from '@core/constants/storeBuild';

export const GoogleSignInButton: React.FC<{
  onCredential: (credential: string, source: 'web' | 'android' | 'ios') => void;
  onCancel: () => void;
  onError: (message: string) => void;
}> = ({ onCredential, onCancel, onError }) => {
  const { t } = useTranslation();
  const target = useRef<HTMLDivElement>(null);
  const clientId = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID;
  const entryEnabled = !isIOSStoreBuild && import.meta.env.VITE_GOOGLE_ENTRY_ENABLED === 'true';

  useEffect(() => {
    if (!entryEnabled || !target.current || !clientId) return;
    const nativeSource = isNativeIOS() ? 'ios' : 'android';
    const provider =
      isNativeAndroid() || isNativeIOS()
        ? new NativeGoogleCredentialProvider(async () => {
            const result = await KiranaNativeAuth.signInWithGoogle({ serverClientId: clientId });
            return result.credential;
          }, nativeSource)
        : new WebGoogleIdentityProvider(clientId);
    return provider.render(target.current, {
      onCredential: (identity) => onCredential(identity.credential, identity.source),
      onCancel,
      onError,
    });
  }, [clientId, entryEnabled, onCancel, onCredential, onError]);

  if (!entryEnabled || !clientId) return null;
  return <div ref={target} aria-label={t('auth.googleSignIn')} className="flex justify-center" />;
};
