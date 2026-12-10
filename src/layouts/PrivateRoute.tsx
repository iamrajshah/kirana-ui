import { deviceCanWrite } from '@core/commercial/deviceAccess';
import React from 'react';
import { Redirect, useLocation } from 'react-router';
import { useAppSelector } from '@hooks/useAppSelector';
import {
  selectCurrentUser,
  selectIsAuthenticated,
  selectMustChangePassword,
  selectCommercialAccess,
} from '@core/auth/authSlice';
import { ROUTES } from '@core/constants';
import { hasAccessToTab, type TabPermission } from '@core/permissions/rolePermissions';
import { canUseCommercialFeature, type CommercialFeatureCode } from '@core/commercial';

interface PrivateRouteProps {
  children: React.ReactNode;
  permission?: TabPermission;
  commercialFeature?: CommercialFeatureCode;
}

const restrictedStates = new Set([
  'READ_ONLY',
  'SUSPENDED',
  'CANCELLED',
  'EXPIRED',
  'PROVISIONING',
]);
const ownerRecoveryRoutes = new Set<string>([
  ROUTES.ACCOUNT,
  ROUTES.ACCOUNT_RENEWAL,
  ROUTES.ACCOUNT_EXPORT,
]);

function isRestrictedRoute(state: string, pathname: string, owner: boolean) {
  if (!restrictedStates.has(state) || pathname === ROUTES.RESTRICTED) return false;
  return state === 'PROVISIONING' || !owner || !ownerRecoveryRoutes.has(pathname);
}

export const PrivateRoute: React.FC<PrivateRouteProps> = ({
  children,
  permission,
  commercialFeature,
}) => {
  const isAuthenticated = useAppSelector(selectIsAuthenticated);
  const user = useAppSelector(selectCurrentUser);
  const mustChangePassword = useAppSelector(selectMustChangePassword);
  const commercialAccess = useAppSelector(selectCommercialAccess);
  const location = useLocation();

  if (!isAuthenticated) {
    return <Redirect to={ROUTES.LOGIN} />;
  }

  if (mustChangePassword && location.pathname !== ROUTES.CHANGE_PASSWORD) {
    return <Redirect to={ROUTES.CHANGE_PASSWORD} />;
  }

  if (
    commercialAccess &&
    isRestrictedRoute(commercialAccess.state, location.pathname, user?.roles.includes('OWNER'))
  ) {
    return <Redirect to={ROUTES.RESTRICTED} />;
  }

  if (permission && !hasAccessToTab(user?.roles || [], permission)) {
    return <Redirect to={ROUTES.DASHBOARD} />;
  }

  if (
    commercialFeature &&
    !canUseCommercialFeature(user?.roles || [], commercialAccess, commercialFeature)
  ) {
    return (
      <Redirect to={location.pathname === ROUTES.DASHBOARD ? ROUTES.PROFILE : ROUTES.DASHBOARD} />
    );
  }

  if (
    commercialFeature &&
    !deviceCanWrite(commercialAccess, commercialFeature) &&
    ([ROUTES.PURCHASE_CREATE, ROUTES.PURCHASE_IMPORT] as string[]).includes(location.pathname)
  )
    return <Redirect to={ROUTES.PURCHASES} />;
  return <>{children}</>;
};
