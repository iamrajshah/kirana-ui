import { advanceOnEnter } from './keyboardNavigation';
import { FieldHelp } from './FieldHelp';
import React, { useId, useState } from 'react';
import { IonIcon, IonInput } from '@ionic/react';
import { eye, eyeOff } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';

interface InputProps {
  label: string;
  help?: string;
  value: string | number;
  onChange: (value: string) => void;
  type?: 'text' | 'email' | 'tel' | 'number' | 'password' | 'date';
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  onEnter?: () => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLIonInputElement>;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: string;
  inputMode?: 'text' | 'email' | 'tel' | 'numeric' | 'decimal';
}

export const Input: React.FC<InputProps> = ({
  label,
  help,
  value,
  onChange,
  type = 'text',
  placeholder,
  required = false,
  disabled = false,
  error: serverError,
  onEnter,
  onKeyDown,
  maxLength,
  min,
  max,
  step,
  inputMode,
}) => {
  const errorId = useId();
  const [nativeError, setNativeError] = useState('');
  const error = serverError || nativeError;
  const { t } = useTranslation();
  const [showPassword, setShowPassword] = useState(false);
  const isPasswordField = type === 'password';
  const inputType = isPasswordField && showPassword ? 'text' : type;
  const visibleLabel = required && !label.trim().endsWith('*') ? `${label} *` : label;

  return (
    <div className="mb-4 group">
      <div className="relative">
        {help && (
          <span style={{ position: 'absolute', right: 0, top: 0, zIndex: 3 }}>
            <FieldHelp label={label} text={help} />
          </span>
        )}
        <IonInput
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (event.defaultPrevented) return;
            if (onEnter && event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onEnter();
            } else advanceOnEnter(event);
          }}
          label={visibleLabel}
          labelPlacement="stacked"
          value={value}
          onInvalid={(event) => {
            const input = event.target;
            if (input instanceof HTMLInputElement) setNativeError(input.validationMessage);
          }}
          onIonInput={(e: CustomEvent) => {
            setNativeError('');
            onChange(e.detail.value ?? '');
          }}
          type={inputType}
          placeholder={placeholder}
          disabled={disabled}
          maxlength={maxLength}
          min={min}
          max={max}
          step={step}
          inputmode={inputMode}
          required={required}
          className={`text-base ${error ? 'ion-invalid' : ''} ${isPasswordField ? 'pr-12' : ''}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        {isPasswordField && (
          <button
            type="button"
            className="password-visibility-toggle"
            aria-label={showPassword ? t('common.hidePassword') : t('common.showPassword')}
            onClick={(e) => {
              e.stopPropagation();
              setShowPassword((isVisible) => !isVisible);
            }}
            style={{
              position: 'absolute',
              right: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              cursor: 'pointer',
              zIndex: 10,
              padding: '4px',
              border: 0,
              background: 'transparent',
            }}
          >
            <IonIcon
              key={showPassword ? 'visible' : 'hidden'}
              icon={showPassword ? eye : eyeOff}
              aria-hidden="true"
              style={{
                width: '22px',
                height: '22px',
                display: 'block',
                color: 'var(--ion-color-medium)',
                pointerEvents: 'none',
              }}
            />
          </button>
        )}
      </div>
      {error && (
        <p id={errorId} className="field-validation-message">
          {error}
        </p>
      )}
      <small
        className="hidden group-focus-within:block"
        style={{ color: 'var(--ion-color-medium)' }}
      >
        ↵ → {t('common.next')}
      </small>
    </div>
  );
};
