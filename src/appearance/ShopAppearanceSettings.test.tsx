import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ShopAppearanceSettings } from './ShopAppearanceSettings';
const state = vi.hoisted(() => ({
  appearance: undefined as { data: { style: string } } | undefined,
  saving: false,
  update: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@core/api/tenantSettingsApi', () => ({
  useGetShopAppearanceQuery: () => ({ data: state.appearance }),
  useUpdateShopAppearanceMutation: () => [state.update, { isLoading: state.saving }],
}));
vi.mock('@core/services/notificationService', async (original) => ({
  ...(await original<typeof import('@core/services/notificationService')>()),
  default: { success: state.success, error: state.error },
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  state.appearance = undefined;
  state.saving = false;
});
it('waits for shop preferences, saves the shop style and leaves the personal style alone', async () => {
  localStorage.setItem('kirana-visual-style', 'classic');
  try {
    const view = render(<ShopAppearanceSettings />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(select.value).toBe('bazaar');
    state.appearance = { data: { style: 'classic' } };
    view.rerender(<ShopAppearanceSettings />);
    expect(select.disabled).toBe(false);
    expect(select.value).toBe('classic');
    state.update.mockReturnValue({ unwrap: () => Promise.resolve() });
    fireEvent.change(select, { target: { value: 'sand' } });
    await waitFor(() => expect(state.success).toHaveBeenCalledWith('appearance.saved'));
    expect(state.update).toHaveBeenCalledWith({ style: 'sand' });
    expect(localStorage.getItem('kirana-visual-style')).toBe('classic');
    state.saving = true;
    view.rerender(<ShopAppearanceSettings />);
    expect(select.disabled).toBe(true);
  } finally {
    localStorage.removeItem('kirana-visual-style');
  }
});
it('keeps the saved shop preference and displays the server message after a rejected update', async () => {
  state.appearance = { data: { style: 'sand' } };
  state.update.mockReturnValue({
    unwrap: () => Promise.reject({ data: { message: 'Owner permission required' } }),
  });
  render(<ShopAppearanceSettings />);
  const select = screen.getByRole('combobox') as HTMLSelectElement;
  fireEvent.change(select, { target: { value: 'classic' } });
  await waitFor(() => expect(state.error).toHaveBeenCalledWith('Owner permission required'));
  expect(state.success).not.toHaveBeenCalled();
  expect(select.value).toBe('sand');
});
