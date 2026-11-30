export const apiFieldErrors = (error: unknown): Record<string, string[]> => {
  if (!error || typeof error !== 'object' || !('data' in error)) return {};
  const data = error.data;
  if (
    !data ||
    typeof data !== 'object' ||
    !('errors' in data) ||
    !data.errors ||
    typeof data.errors !== 'object' ||
    Array.isArray(data.errors)
  )
    return {};
  return Object.fromEntries(
    Object.entries(data.errors).flatMap(([field, issues]) => {
      const messages = Array.isArray(issues)
        ? issues.filter((issue): issue is string => typeof issue === 'string' && !!issue.trim())
        : [];
      return messages.length ? [[field, messages]] : [];
    })
  );
};

export const formatFieldErrors = (errors: Record<string, string[]>) =>
  Object.entries(errors)
    .flatMap(([field, messages]) =>
      messages.map((message) => (field ? `${field.replace(/_/g, ' ')}: ${message}` : message))
    )
    .join('\n');

/** Read exact form paths so errors in one row cannot mark another row. */
export const fieldError = (error: unknown, ...paths: string[]): string | undefined => {
  const errors = apiFieldErrors(error);
  const messages = [...new Set(paths.flatMap((path) => errors[path] ?? []))];
  return messages.length ? messages.join('\n') : undefined;
};
