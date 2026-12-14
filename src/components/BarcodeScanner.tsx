import React, { useCallback, useEffect, useRef, useState } from 'react';
import { IonButton, IonIcon, isPlatform } from '@ionic/react';
import { camera } from 'ionicons/icons';
import { BarcodeScanner } from '@capacitor-community/barcode-scanner';
import { useTranslation } from 'react-i18next';

interface BarcodeScannerComponentProps {
  onScan: (barcode: string) => void;
  onError?: (error: string) => void;
}

// The Capacitor plugin owns one camera and a single webview background.
interface CameraSession {
  cancelled: boolean;
  nativeStarted: boolean;
  setup?: Promise<void>;
  cleanup?: Promise<void>;
}
let activeCamera: CameraSession | undefined;

function releaseCamera(session: CameraSession) {
  if (session.cleanup !== undefined) return session.cleanup;
  session.cancelled = true;
  document.body.classList.remove('scanner-active');
  session.cleanup = Promise.resolve().then(async () => {
    if (session.nativeStarted) {
      // A late hideBackground must finish before restoring the webview.
      await session.setup?.catch(() => undefined);
      await BarcodeScanner.showBackground().catch((error) =>
        console.error('Error restoring scanner background:', error)
      );
      await BarcodeScanner.stopScan().catch((error) =>
        console.error('Error stopping scan:', error)
      );
    }
    if (activeCamera === session) activeCamera = undefined;
  });
  return session.cleanup;
}

export const BarcodeScannerComponent: React.FC<BarcodeScannerComponentProps> = ({
  onScan,
  onError,
}) => {
  const { t } = useTranslation();
  const [isScanning, setIsScanning] = useState(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const isMountedRef = useRef(true);
  const ownSession = useRef<CameraSession | undefined>(undefined);
  const permissionRevision = useRef(0);
  const isMobile = isPlatform('capacitor');

  const checkPermission = useCallback(async () => {
    const revision = ++permissionRevision.current;
    try {
      const status = await BarcodeScanner.checkPermission({ force: false });
      if (isMountedRef.current && revision === permissionRevision.current) {
        setPermissionBlocked(Boolean(status.denied || status.restricted || status.unknown));
      }
    } catch (error) {
      console.error('Error checking camera permission:', error);
      if (isMountedRef.current && revision === permissionRevision.current)
        setPermissionBlocked(true);
    }
  }, []);

  const finishScan = useCallback(async (session: CameraSession) => {
    await releaseCamera(session);
    if (ownSession.current !== session) return;
    ownSession.current = undefined;
    if (isMountedRef.current) setIsScanning(false);
  }, []);
  const stopScan = useCallback(() => {
    if (ownSession.current) void finishScan(ownSession.current);
  }, [finishScan]);

  useEffect(() => {
    isMountedRef.current = true;
    if (isMobile) void checkPermission();
    return () => {
      isMountedRef.current = false;
      stopScan();
    };
  }, [checkPermission, isMobile, stopScan]);

  async function requestCameraPermission(session: CameraSession) {
    const permission = await BarcodeScanner.checkPermission({ force: true });
    if (session.cancelled) return false;
    if (!permission.granted) {
      onError?.(
        t(
          permission.denied
            ? 'foundation.barcode.permissionDenied'
            : 'foundation.barcode.permissionRequired'
        )
      );
      setPermissionBlocked(
        Boolean(permission.denied || permission.restricted || permission.unknown)
      );
      return false;
    }
    setPermissionBlocked(false);
    return true;
  }

  const startScan = async () => {
    if (!isMobile || ownSession.current) return;
    const pendingCleanup = activeCamera?.cleanup;
    if (pendingCleanup !== undefined) await pendingCleanup;
    if (!isMountedRef.current || activeCamera) return;
    const session: CameraSession = { cancelled: false, nativeStarted: false };
    ownSession.current = session;
    activeCamera = session;
    permissionRevision.current++;
    setIsScanning(true);
    try {
      if (!(await requestCameraPermission(session))) return;
      session.nativeStarted = true;
      session.setup = BarcodeScanner.prepare();
      await session.setup;
      if (session.cancelled) return;
      session.setup = BarcodeScanner.hideBackground();
      await session.setup;
      if (session.cancelled) return;
      document.body.classList.add('scanner-active');
      const result = await BarcodeScanner.startScan();
      if (!session.cancelled && result.hasContent) onScan(result.content || '');
    } catch (error) {
      if (!session.cancelled) {
        console.error('Error scanning barcode:', error);
        onError?.(error instanceof Error ? error.message : t('foundation.barcode.scanFailed'));
      }
    } finally {
      await finishScan(session);
    }
  };

  if (!isMobile) {
    return (
      <IonButton expand="block" color="medium" disabled>
        <IonIcon slot="start" icon={camera} />
        {t('foundation.barcode.mobileOnly')}
      </IonButton>
    );
  }

  if (isScanning) {
    return (
      <div className="scanner-ui fixed inset-0 z-50 flex flex-col items-center justify-between p-6">
        <div className="w-full max-w-md mt-20">
          <div className="bg-black bg-opacity-70 rounded-lg p-4 shadow-lg">
            <p className="text-center text-white font-medium mb-2">
              {t('foundation.barcode.pointCamera')}
            </p>
            <p className="text-center text-gray-300 text-xs">
              {t('foundation.barcode.emulatorNote')}
            </p>
          </div>
        </div>

        {/* Scanning frame with bright border */}
        <div
          className="w-64 h-64 border-4 border-green-400 rounded-lg shadow-lg"
          style={{ borderStyle: 'dashed' }}
        />

        <IonButton expand="block" color="danger" onClick={stopScan} className="w-full max-w-md">
          {t('foundation.barcode.cancelScan')}
        </IonButton>
      </div>
    );
  }

  return (
    <IonButton
      expand="block"
      onClick={startScan}
      disabled={permissionBlocked}
      aria-label={t('foundation.barcode.startCamera')}
    >
      <IonIcon slot="start" icon={camera} />
      {permissionBlocked
        ? t('foundation.barcode.cameraPermissionRequired')
        : t('products.scanBarcode')}
    </IonButton>
  );
};
