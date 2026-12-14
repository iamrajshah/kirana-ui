import { cloneElement, useId, type ReactElement } from 'react';

type FieldAttributes = {
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling';
  'aria-describedby'?: string;
};

export function FieldFeedback({
  error,
  children,
}: Readonly<{
  error?: string;
  children: ReactElement<FieldAttributes>;
}>) {
  const id = useId();
  return (
    <>
      {error
        ? cloneElement(children, {
            'aria-invalid': true,
            'aria-describedby': [children.props['aria-describedby'], id].filter(Boolean).join(' '),
          })
        : children}
      {error && (
        <span className="field-validation-message" id={id}>
          {error}
        </span>
      )}
    </>
  );
}
