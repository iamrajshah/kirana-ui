import type { PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ProductPreviewCard } from './ProductPreviewCard';
import { Card } from './Card';
import { EmptyState } from './EmptyState';
import { ErrorAlert } from './ErrorAlert';
import { SearchBar } from './SearchBar';
import type { BarcodeLookupData } from '@core/types';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonCard: ({
      children,
      button,
      onClick,
    }: PropsWithChildren<{ button?: boolean; onClick?: () => void }>) =>
      button ? <button onClick={onClick}>{children}</button> : <section>{children}</section>,
    IonButton: ({ children, onClick }: PropsWithChildren<{ onClick: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
    IonCardHeader: Container,
    IonCardTitle: Container,
    IonCardContent: Container,
    IonBadge: Container,
    IonIcon: () => null,
    IonAlert: ({
      isOpen,
      header,
      message,
      onDidDismiss,
    }: {
      isOpen: boolean;
      header: string;
      message: string;
      onDidDismiss: () => void;
    }) =>
      isOpen ? (
        <div role="alert">
          <strong>{header}</strong>
          {message}
          <button onClick={onDidDismiss}>OK</button>
        </div>
      ) : null,
    IonSearchbar: ({
      onIonInput,
      value,
      placeholder,
      ...rest
    }: {
      onIonInput: (event: { detail: { value?: string } }) => void;
      value: string;
      placeholder: string;
      'aria-expanded'?: boolean;
      'aria-controls'?: string;
      'aria-activedescendant'?: string;
    }) => (
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-controls={rest['aria-controls']}
        aria-expanded={rest['aria-expanded']}
        aria-activedescendant={rest['aria-activedescendant']}
        onChange={(event) => onIonInput({ detail: { value: event.target.value || undefined } })}
      />
    ),
  };
});
afterEach(cleanup);
const base: BarcodeLookupData = {
  name: null,
  brand: null,
  quantity: null,
  image_url: null,
  category_hint: null,
  barcode: '8900000000001',
};
it('distinguishes zero prices from missing prices when reviewing a scanned product', () => {
  const edit = vi.fn(),
    stock = vi.fn();
  const view = render(
    <ProductPreviewCard data={base} onEditProduct={edit} onUpdateInventory={stock} />
  );
  expect(screen.queryByText('foundation.barcode.mrp')).toBeNull();
  expect(screen.queryByText('products.sellingPrice')).toBeNull();
  expect(screen.getByText('foundation.barcode.notAvailable')).toBeTruthy();
  view.rerender(
    <ProductPreviewCard
      data={{ ...base, mrp: 0, selling_price: 0, image_url: '/rice.jpeg' }}
      onEditProduct={edit}
      onUpdateInventory={stock}
    />
  );
  expect(screen.getAllByText('₹0')).toHaveLength(2);
  expect(screen.getByRole('img', { name: 'foundation.barcode.imageAlt' })).toBeTruthy();
  view.rerender(
    <ProductPreviewCard
      data={{
        ...base,
        name: 'Rice',
        brand: 'Coastal',
        quantity: '5 kg',
        category_hint: 'en:cereals',
        selling_price: 115,
        image_url: '/rice.jpeg',
      }}
      onEditProduct={edit}
      onUpdateInventory={stock}
    />
  );
  expect(screen.getByText('₹115')).toBeTruthy();
  expect(screen.queryByText('foundation.barcode.mrp')).toBeNull();
  expect(screen.getByRole('img', { name: 'Rice' }).getAttribute('src')).toBe('/rice.jpeg');
  expect(screen.getByText('cereals')).toBeTruthy();
  expect(screen.getByText('5 kg')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.updateInventory' }));
  fireEvent.click(screen.getByRole('button', { name: 'products.editProduct' }));
  expect(stock).toHaveBeenCalledOnce();
  expect(edit).toHaveBeenCalledOnce();
});
it('forwards keyboard navigation on search and clears a missing Ionic input value', () => {
  const change = vi.fn(),
    key = vi.fn();
  const view = render(<SearchBar value="" onChange={change} />);
  const field = screen.getByRole('searchbox');
  expect(field.getAttribute('placeholder')).toBe('Search...');
  fireEvent.change(field, { target: { value: 'rice' } });
  expect(change).toHaveBeenLastCalledWith('rice');
  view.rerender(
    <SearchBar
      value="rice"
      onChange={change}
      onKeyDown={key}
      controls="matches"
      activeDescendant="rice-1"
      expanded
    />
  );
  expect(field.getAttribute('aria-activedescendant')).toBe('rice-1');
  expect(field.getAttribute('aria-controls')).toBe('matches');
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(key).toHaveBeenCalledOnce();
  fireEvent.change(field, { target: { value: '' } });
  expect(change).toHaveBeenLastCalledWith('');
});
it('preserves empty search actions, selectable summary cards and error dismissal', () => {
  const open = vi.fn(),
    retry = vi.fn(),
    close = vi.fn();
  const view = render(
    <>
      <Card>
        <EmptyState message="No stock" />
      </Card>
      <ErrorAlert isOpen={false} onClose={close} message="Unavailable" />
    </>
  );
  expect(screen.queryByRole('button')).toBeNull();
  view.rerender(
    <>
      <Card title="Stockroom" onClick={open}>
        Opening inventory
      </Card>
      <EmptyState
        icon={<span>!</span>}
        message="No stock"
        action={<button onClick={retry}>Retry lookup</button>}
      />
      <ErrorAlert isOpen onClose={close} title="Inventory error" message="Unavailable" />
    </>
  );
  fireEvent.click(screen.getByRole('button', { name: /Stockroom/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Retry lookup' }));
  expect(screen.getByRole('alert').textContent).toContain('Inventory error');
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  expect(open).toHaveBeenCalledOnce();
  expect(retry).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});
