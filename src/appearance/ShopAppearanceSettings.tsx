import { useTranslation } from 'react-i18next';
import {
  useGetShopAppearanceQuery,
  useUpdateShopAppearanceMutation,
} from '@core/api/tenantSettingsApi';
import notificationService, { apiErrorMessage } from '@core/services/notificationService';
import { isStyle, VISUAL_STYLES } from './styles';

export function ShopAppearanceSettings() {
  const { t } = useTranslation();
  const appearance = useGetShopAppearanceQuery();
  const [update, { isLoading }] = useUpdateShopAppearanceMutation();
  return (
    <label className="storefront-settings-row storefront-settings-appearance appearance-picker appearance-picker--visual">
      <strong>{t('appearance.shopStyle')}</strong>
      <span className="appearance-picker__control">
        <select
          value={appearance.data?.data.style ?? 'bazaar'}
          disabled={isLoading || !appearance.data}
          onChange={(event) => {
            const style = event.target.value;
            if (!isStyle(style)) return;
            void update({ style })
              .unwrap()
              .then(() => notificationService.success(t('appearance.saved')))
              .catch((error: unknown) =>
                notificationService.error(apiErrorMessage(error, t('appearance.failed')))
              );
          }}
        >
          {VISUAL_STYLES.map((style) => (
            <option key={style} value={style}>
              {t('appearance.' + style)}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}
