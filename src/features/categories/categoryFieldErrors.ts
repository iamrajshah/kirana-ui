import type { TFunction } from 'i18next';
import { isValidGstRate, optionalHsnCodeIsSupported } from '@core/constants/gstMasterData';

export function categoryFieldErrors(t: TFunction, name: string, hsn: string, gst: string) {
  return {
    name: !name.trim()
      ? t('categories.nameRequired')
      : name.trim().length > 100
        ? t('validation.textLength', { min: 1, max: 100 })
        : undefined,
    hsn: !optionalHsnCodeIsSupported(hsn) ? t('taxFields.hsnCodeInvalid') : undefined,
    gst: gst.trim() && !isValidGstRate(Number(gst)) ? t('taxWorkspace.invalid') : undefined,
  };
}
