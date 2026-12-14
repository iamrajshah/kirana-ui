import type { TFunction } from 'i18next';
import { isValidGstRate, optionalHsnCodeIsSupported } from '@core/constants/gstMasterData';

export function categoryFieldErrors(t: TFunction, name: string, hsn: string, gst: string) {
  const length = name.trim().length;
  let nameError;
  if (length === 0) nameError = t('categories.nameRequired');
  else if (length > 100) nameError = t('validation.textLength', { min: 1, max: 100 });
  return {
    name: nameError,
    hsn: !optionalHsnCodeIsSupported(hsn) ? t('taxFields.hsnCodeInvalid') : undefined,
    gst: gst.trim() && !isValidGstRate(Number(gst)) ? t('taxWorkspace.invalid') : undefined,
  };
}
