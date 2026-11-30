import { categoryFieldErrors } from '../features/categories/categoryFieldErrors';
import { fieldError } from '@core/services/fieldErrors';
import React, { useState, useEffect, useRef } from 'react';
import { apiErrorMessage } from '@core/services/notificationService';
import type { Category } from '@core/api/categoryApi';
import {
  IonModal,
  IonHeader,
  IonFooter,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonContent,
  IonIcon,
  IonToast,
} from '@ionic/react';
import { close } from 'ionicons/icons';
import { Input } from '@components/Input';
import { useCreateCategoryMutation } from '@core/api/categoryApi';
import { useTranslation } from 'react-i18next';

interface AddCategoryModalProps {
  isOpen: boolean;
  onDidDismiss: () => void;
  onCategoryCreated?: (category: Category) => void;
}

export const AddCategoryModal: React.FC<AddCategoryModalProps> = ({
  isOpen,
  onDidDismiss,
  onCategoryCreated,
}) => {
  const { t } = useTranslation();
  const modal = useRef<HTMLIonModalElement>(null);
  const [hsn, setHsn] = useState('');
  const [gst, setGst] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [categoryDescription, setCategoryDescription] = useState('');
  const [showError, setShowError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const [createCategory, { isLoading: creating, error: createCategoryError }] =
    useCreateCategoryMutation();

  useEffect(() => {
    if (!isOpen) {
      // Reset form when modal closes
      setShowError(false);
      setErrorMessage('');
      setAttempted(false);
      setCategoryName('');
      setHsn('');
      setGst('');
      setCategoryDescription('');
    }
  }, [isOpen]);

  const errors = categoryFieldErrors(t, categoryName, hsn, gst);
  const handleCreateCategory = async () => {
    setAttempted(true);
    if (Object.values(errors).some(Boolean)) return;

    try {
      const result = await createCategory({
        name: categoryName.trim(),
        default_hsn_code: hsn.trim() || null,
        default_gst_percent: gst === '' ? null : Number(gst),
        description: categoryDescription.trim() || undefined,
      }).unwrap();

      await modal.current?.dismiss();

      // Notify parent component
      if (onCategoryCreated && result.data) {
        onCategoryCreated(result.data);
      }
    } catch (error: unknown) {
      console.error('Error creating category:', error);
      setErrorMessage(apiErrorMessage(error, t('categories.createFailed')));
      setShowError(true);
    }
  };

  return (
    <>
      {isOpen && (
        <IonModal ref={modal} isOpen={true} onDidDismiss={onDidDismiss}>
          <div className="ion-page">
            <IonHeader>
              <IonToolbar>
                <IonTitle>{t('categories.add')}</IonTitle>
                <IonButtons slot="end">
                  <IonButton onClick={() => void modal.current?.dismiss()}>
                    <IonIcon icon={close} />
                  </IonButton>
                </IonButtons>
              </IonToolbar>
            </IonHeader>
            <IonContent className="ion-padding">
              <Input
                error={
                  (attempted ? errors.name : undefined) ?? fieldError(createCategoryError, 'name')
                }
                label={t('categories.name')}
                value={categoryName}
                onChange={setCategoryName}
                placeholder={t('categories.namePlaceholder')}
                required
              />
              <Input
                error={fieldError(createCategoryError, 'description')}
                label={t('categories.optionalDescription')}
                value={categoryDescription}
                onChange={setCategoryDescription}
                placeholder={t('categories.descriptionPlaceholder')}
              />
              <Input
                error={
                  (attempted ? errors.hsn : undefined) ??
                  fieldError(createCategoryError, 'default_hsn_code')
                }
                label={t('taxFields.hsnCode')}
                value={hsn}
                onChange={setHsn}
                maxLength={8}
                inputMode="numeric"
              />
              <Input
                error={
                  (attempted ? errors.gst : undefined) ??
                  fieldError(createCategoryError, 'default_gst_percent')
                }
                label={t('products.gstLabel')}
                value={gst}
                onChange={setGst}
                type="number"
                min={0}
                max={100}
              />
            </IonContent>
            <IonFooter>
              <IonToolbar className="ion-padding-horizontal">
                <IonButton expand="block" onClick={handleCreateCategory} disabled={creating}>
                  {creating ? t('common.creating') : t('categories.create')}
                </IonButton>
              </IonToolbar>
            </IonFooter>
          </div>
        </IonModal>
      )}

      {/* Error Toast */}
      <IonToast
        isOpen={showError}
        onDidDismiss={() => setShowError(false)}
        message={errorMessage}
        duration={3000}
        color="danger"
      />
    </>
  );
};
