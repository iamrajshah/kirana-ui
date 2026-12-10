import { fieldError } from '@core/services/fieldErrors';
import { ProductPriceFields } from '@components/ProductPriceFields';
import { useProductBarcodeCapture } from './useProductBarcodeCapture';
import { focusFirstEditable } from '@components/keyboardNavigation';
import { applyCategoryTaxDefaults, categoryTaxDefaults } from './categoryDefaults';
import { SearchableSelect } from '@components/SearchableSelect';
import { useDeviceWriteAccess } from '@core/commercial/useDeviceWriteAccess';
import React, { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react';
import type { Category } from '@core/api/categoryApi';
import type { Product, UqcCode } from '@core/types';
import type { Packaging } from '@core/api/productApi';
import { apiErrorMessage } from '@core/services/notificationService';
import { Navbar } from '@components/Navbar';
import { useHistory } from 'react-router';
import {
  IonContent,
  IonPage,
  IonBadge,
  IonFab,
  IonFabButton,
  IonIcon,
  IonModal,
  IonButtons,
  IonButton,
  IonToast,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
  useIonActionSheet,
} from '@ionic/react';
import { add, close, barcodeOutline } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';
import { useGetProductsQuery, useCreateProductMutation } from '@core/api/productApi';
import { useGetCategoriesQuery } from '@core/api/categoryApi';
import {
  SearchBar,
  Loading,
  EmptyState,
  Input,
  Select,
  Button,
  AddCategoryModal,
} from '@components';
import { formatCurrency } from '@utils/helpers';
import { ROUTES } from '@core/constants';
import { optionalGstRateIsValid, optionalHsnCodeIsSupported } from '@core/constants/gstMasterData';
import { filterProducts } from '@utils/localSearch';
import { useDebouncedValue } from '@hooks/useDebouncedValue';
import { useRequestSettledInfiniteScroll } from '@hooks/useRequestSettledInfiniteScroll';
import { parseOptionalUqcQuantityFactor } from './uqcQuantityFactor';
import './stock-workspace.css';

const PAGE_SIZE = 50;
const ProductTaxWorkspace = lazy(() => import('./ProductTaxWorkspace'));

export const ProductsPage: React.FC = () => {
  const { t } = useTranslation();
  const deviceWrite = useDeviceWriteAccess('PRODUCTS');
  const canDesignBarcodes = useDeviceWriteAccess('CUSTOM_BARCODE');
  const history = useHistory();
  const [present] = useIonActionSheet();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const [querySearch, setQuerySearch] = useState('');
  const [skip, setSkip] = useState(0);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const {
    currentData: pageData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetProductsQuery({
    skip,
    take: PAGE_SIZE,
    ...(querySearch ? { search: querySearch } : {}),
  });
  const [categorySearch, setCategorySearch] = useState('');
  const categoryQuery = useDebouncedValue(categorySearch, 200);
  const { data: categoriesData } = useGetCategoriesQuery({ search: categoryQuery });
  const [createProduct, { isLoading: creating, error: createProductError }] =
    useCreateProductMutation();

  const beginLoadMore = useRequestSettledInfiniteScroll({
    currentData: pageData,
    isError,
    isFetching,
    requestKey: `${querySearch}:${skip}`,
  });

  const PACKAGING_OPTIONS = [
    { value: 'POUCH', label: t('products.packagingPouch') },
    { value: 'BOTTLE', label: t('products.packagingBottle') },
    { value: 'CAN', label: t('products.packagingCan') },
    { value: 'BOX', label: t('products.packagingBox') },
    { value: 'PACKET', label: t('products.packagingPacket') },
    { value: 'JAR', label: t('products.packagingJar') },
    { value: 'LOOSE', label: t('products.packagingLoose') },
  ];

  useEffect(() => {
    if (debouncedSearch === querySearch) return;
    setSkip(0);
    setAllProducts([]);
    setTotalProducts(0);
    setQuerySearch(debouncedSearch);
  }, [debouncedSearch, querySearch]);

  // Keep an accumulated page window so scrolling remains instant after each fetch.
  useEffect(() => {
    if (pageData?.data) {
      setTotalProducts(pageData.meta.total);
      if (skip === 0) {
        setAllProducts(pageData.data);
      } else {
        setAllProducts((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const newProducts = pageData.data.filter((p) => !existingIds.has(p.id));
          return [...prev, ...newProducts];
        });
      }
    }
  }, [pageData, skip]);

  const [showModal, setShowModal] = useState(false);
  const taxDetails = useRef<HTMLDetailsElement>(null);
  const [showTaxWorkspace, setShowTaxWorkspace] = useState(false);
  const taxModal = useRef<HTMLIonModalElement>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [showError, setShowError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [showCategoryModal, setShowCategoryModal] = useState(false);

  const [productName, setProductName] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [brand, setBrand] = useState('');
  const [size, setSize] = useState('');
  const [packaging, setPackaging] = useState<string | null>(null);
  const [purchasePrice, setPurchasePrice] = useState('');
  const [extraCost, setExtraCost] = useState('0');
  const [barcode, setBarcode] = useState('');
  const barcodeForm = useRef<HTMLDivElement>(null);
  useProductBarcodeCapture(showModal && !showCategoryModal, setBarcode, barcodeForm);
  const [price, setPrice] = useState('');
  const [mrpPrice, setMrpPrice] = useState('');
  const [gstPercent, setGstPercent] = useState('');
  const [sku, setSku] = useState('');
  const [previousCategoryDefaults, setPreviousCategoryDefaults] = useState({ hsn: '', gst: '' });
  const [hsnCode, setHsnCode] = useState('');
  const [uqcCode, setUqcCode] = useState('');
  const [unitLabel, setUnitLabel] = useState('');
  const [uqcQuantityFactor, setUqcQuantityFactor] = useState('');

  const hasMore = allProducts.length < totalProducts;

  const visibleProducts = useMemo(() => filterProducts(allProducts, search), [allProducts, search]);

  const groupedProducts = useMemo(() => {
    const groups: Record<string, Product[]> = {};

    visibleProducts.forEach((product) => {
      const categoryName = product.category?.name || t('products.uncategorized');
      if (!groups[categoryName]) {
        groups[categoryName] = [];
      }
      groups[categoryName].push(product);
    });

    return groups;
  }, [visibleProducts, t]);

  const categoryNames = useMemo(() => {
    return Object.keys(groupedProducts).sort((a, b) => a.localeCompare(b));
  }, [groupedProducts]);

  const loadMore = (event: CustomEvent) => {
    if (!beginLoadMore(event, hasMore && !isFetching)) return;
    setSkip((previous) => previous + PAGE_SIZE);
  };
  const categories = categoriesData?.data || [];
  const applyDefaults = (category?: Category | null) => {
    const next = categoryTaxDefaults(category);
    const values = applyCategoryTaxDefaults(
      { hsn: hsnCode, gst: gstPercent },
      previousCategoryDefaults,
      next
    );
    setHsnCode(values.hsn);
    setGstPercent(values.gst);
    setPreviousCategoryDefaults(next);
  };

  const resetForm = () => {
    setShowError(false);
    setErrorMessage('');
    setCategorySearch('');
    setShowCategoryModal(false);
    setProductName('');
    setImageUrl('');
    setCategoryId(null);
    setBrand('');
    setSize('');
    setPackaging(null);
    setPrice('');
    setPurchasePrice('');
    setExtraCost('0');
    setBarcode('');
    setMrpPrice('');
    setGstPercent('');
    setSku('');
    setHsnCode('');
    setPreviousCategoryDefaults({ hsn: '', gst: '' });
    setUqcCode('');
    setUnitLabel('');
    setUqcQuantityFactor('');
  };

  const handleCreateProduct = async () => {
    try {
      if (!productName.trim()) {
        setErrorMessage(t('products.productNameRequired'));
        setShowError(true);
        return;
      }

      if (!price || Number.parseFloat(price) <= 0) {
        setErrorMessage(t('products.validPriceRequired'));
        setShowError(true);
        return;
      }
      if (mrpPrice && Number.parseFloat(mrpPrice) < Number.parseFloat(price)) {
        setErrorMessage(t('products.mrpBelowSellingPrice'));
        setShowError(true);
        return;
      }
      const parsedUqcQuantityFactor = parseOptionalUqcQuantityFactor(uqcQuantityFactor);
      if (!parsedUqcQuantityFactor.valid) {
        setErrorMessage(t('taxFields.uqcQuantityFactorInvalid'));
        setShowError(true);
        return;
      }
      const parsedGstPercent = gstPercent ? Number(gstPercent) : null;
      if (!optionalGstRateIsValid(parsedGstPercent)) {
        setErrorMessage(t('taxFields.unsupportedGstRate'));
        setShowError(true);
        return;
      }
      if (!optionalHsnCodeIsSupported(hsnCode)) {
        setErrorMessage(t('taxFields.hsnCodeInvalid'));
        setShowError(true);
        return;
      }

      if (
        purchasePrice !== '' &&
        (!Number.isFinite(Number(purchasePrice)) || Number(purchasePrice) < 0)
      ) {
        setErrorMessage(t('products.purchaseCostInvalid'));
        setShowError(true);
        return;
      }
      if (!Number.isFinite(Number(extraCost || 0)) || Number(extraCost || 0) < 0)
        throw new Error(t('products.purchaseCostInvalid'));
      await createProduct({
        name: productName,
        image_url: imageUrl.trim() || null,
        category_id: categoryId,
        hsn_code: hsnCode.trim() || null,
        initial_variant: {
          purchase_price: purchasePrice === '' ? undefined : Number(purchasePrice),
          additional_cost_per_unit: Number(extraCost || 0),
          barcode: barcode.trim() || undefined,
          brand: brand || null,
          size: size || null,
          packaging: (packaging as Packaging | null) || null,
          price: Number.parseFloat(price),
          selling_price: Number.parseFloat(price),
          mrp_price: mrpPrice ? Number.parseFloat(mrpPrice) : null,
          gst_percent: parsedGstPercent,
          uqc_code: (uqcCode as UqcCode) || null,
          unit_label: unitLabel.trim() || null,
          uqc_quantity_factor: parsedUqcQuantityFactor.value,
          sku: sku || null,
        },
      }).unwrap();

      setShowSuccess(true);
      setShowModal(false);
      resetForm();
      setSearch('');
      setQuerySearch('');
      setSkip(0);
      setAllProducts([]);
      setTotalProducts(0);
    } catch (error: unknown) {
      if (
        fieldError(
          error,
          'hsn_code',
          'initial_variant.gst_percent',
          'initial_variant.uqc_code',
          'initial_variant.unit_label',
          'initial_variant.uqc_quantity_factor'
        )
      ) {
        if (taxDetails.current) taxDetails.current.open = true;
      }
      setErrorMessage(apiErrorMessage(error, t('products.failedToCreateProduct')));
      setShowError(true);
    }
  };

  const handleProductClick = (productId: string) => {
    history.push(`/products/${productId}`);
  };

  const handleCategoryCreated = (newCategory: Category) => {
    setCategoryId(Number(newCategory.id));
    applyDefaults(newCategory);
  };

  return (
    <IonPage>
      <Navbar title={t('products.title')} />
      <IonContent>
        <div className="workspace-page stock-page">
          <div className="workspace-header">
            <h1>{t('products.title')}</h1>
            <div className="workspace-actions stock-primary-actions">
              <IonButton
                disabled={!deviceWrite}
                fill="outline"
                onClick={() => setShowTaxWorkspace(true)}
              >
                {t('taxWorkspace.title')}
              </IonButton>
              <IonButton
                disabled={!canDesignBarcodes}
                fill="outline"
                onClick={() => history.push(ROUTES.PRODUCT_BARCODE)}
              >
                <IonIcon slot="start" icon={barcodeOutline} />
                {t('products.scanBarcode')}
              </IonButton>
              <IonButton
                disabled={!deviceWrite}
                onClick={() => {
                  resetForm();
                  setShowModal(true);
                }}
              >
                <IonIcon slot="start" icon={add} />
                {t('products.addManually')}
              </IonButton>
            </div>
          </div>
          <div className="stock-toolbar">
            <SearchBar
              value={search}
              onChange={setSearch}
              placeholder={t('common.search')}
              debounce={0}
            />
          </div>

          {(isLoading || isFetching) && allProducts.length === 0 ? (
            <Loading isOpen={true} />
          ) : isError && allProducts.length === 0 ? (
            <div className="workspace-state" role="alert">
              <p>{t('products.loadError')}</p>
              <Button onClick={() => refetch()}>{t('common.retry')}</Button>
            </div>
          ) : visibleProducts.length === 0 ? (
            <EmptyState message={t('products.noProductsFound')} />
          ) : (
            <>
              {categoryNames.map((categoryName) => (
                <section key={categoryName} className="stock-category">
                  <h2 className="stock-category-heading">
                    {categoryName}
                    <IonBadge color="primary">{groupedProducts[categoryName].length}</IonBadge>
                  </h2>
                  <div className="stock-card-grid">
                    {groupedProducts[categoryName].map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        className="workspace-record stock-card stock-card-button"
                        onClick={() => handleProductClick(product.id)}
                      >
                        <div className="stock-card-top">
                          <h2>{product.name}</h2>
                          <IonBadge color={product.is_active ? 'success' : 'medium'}>
                            {product.is_active ? t('common.active') : t('common.inactive')}
                          </IonBadge>
                        </div>
                        {product.variants && product.variants.length > 0 && (
                          <div className="stock-variant-list">
                            {product.variants.map((variant) => (
                              <div key={variant.id} className="stock-variant">
                                <span>
                                  {t('products.sku')}: {variant.sku}
                                </span>
                                <strong>{formatCurrency(variant.price)}</strong>
                              </div>
                            ))}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              ))}

              {isError && allProducts.length > 0 && (
                <div className="workspace-state" role="alert">
                  <p>{t('common.loadMoreError')}</p>
                  <Button onClick={() => refetch()} variant="outline">
                    {t('common.retry')}
                  </Button>
                </div>
              )}
              <IonInfiniteScroll
                threshold="50%"
                onIonInfinite={loadMore}
                disabled={!hasMore || isError}
              >
                <IonInfiniteScrollContent loadingText={t('products.loadingMore')} />
              </IonInfiniteScroll>
            </>
          )}
        </div>

        <IonFab vertical="bottom" horizontal="end" slot="fixed" className="stock-fab">
          <IonFabButton
            disabled={!deviceWrite}
            aria-label={t('products.addProduct')}
            onClick={() => {
              present({
                header: t('products.addProduct'),
                buttons: [
                  {
                    text: t('products.scanBarcode'),
                    icon: barcodeOutline,
                    handler: () => {
                      history.push(ROUTES.PRODUCT_BARCODE);
                    },
                  },
                  {
                    text: t('products.addManually'),
                    icon: add,
                    handler: () => {
                      resetForm();
                      setShowModal(true);
                    },
                  },
                  {
                    text: t('taxWorkspace.title'),
                    handler: () => setShowTaxWorkspace(true),
                  },
                  {
                    text: t('common.cancel'),
                    role: 'cancel',
                  },
                ],
              });
            }}
          >
            <IonIcon icon={add} />
          </IonFabButton>
        </IonFab>

        <IonToast
          isOpen={showSuccess}
          message={t('products.productCreatedSuccessfully')}
          duration={2000}
          color="success"
          onDidDismiss={() => setShowSuccess(false)}
        />

        <IonToast
          isOpen={showError}
          message={errorMessage}
          duration={3000}
          color="danger"
          onDidDismiss={() => setShowError(false)}
        />

        <IonModal
          onDidPresent={(event) => focusFirstEditable(event.target as HTMLElement)}
          isOpen={showModal}
          onDidDismiss={() => {
            setShowModal(false);
            resetForm();
          }}
        >
          <IonHeader>
            <IonToolbar>
              <IonTitle>{t('products.createProductTitle')}</IonTitle>
              <IonButtons slot="end">
                <IonButton aria-label={t('common.close')} onClick={() => setShowModal(false)}>
                  <IonIcon icon={close} />
                </IonButton>
              </IonButtons>
            </IonToolbar>
          </IonHeader>
          <IonContent>
            <div ref={barcodeForm} style={{ padding: '16px' }}>
              <Input
                error={fieldError(createProductError, 'name')}
                label={t('products.productNameLabel')}
                value={productName}
                onChange={setProductName}
                placeholder={t('products.enterProductNamePlaceholder')}
              />

              <Input
                error={fieldError(createProductError, 'image_url')}
                label={t('products.imageUrlLabel')}
                value={imageUrl}
                onChange={setImageUrl}
                placeholder={t('products.imageUrlPlaceholder')}
                inputMode="text"
              />
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt={productName || t('products.imagePreview')}
                  style={{ width: 120, height: 120, objectFit: 'contain', borderRadius: 12 }}
                />
              )}

              <SearchableSelect
                error={fieldError(createProductError, 'category_id')}
                onSearch={setCategorySearch}
                label={t('products.categoryLabel')}
                onCreate={() => setShowCategoryModal(true)}
                createLabel={t('products.addNewCategory')}
                value={categoryId?.toString() || ''}
                onChange={(value) => {
                  setCategoryId(value ? Number.parseInt(value) : null);
                  const category = categories.find((entry) => String(entry.id) === value);
                  applyDefaults(category);
                }}
                options={[
                  { value: '', label: t('products.selectCategoryPlaceholder2') },
                  ...categories
                    .filter((cat) => cat.is_active)
                    .map((cat) => ({ value: cat.id.toString(), label: cat.name })),
                ]}
                placeholder={t('products.selectCategoryPlaceholder2')}
              />

              <IonButton
                expand="block"
                fill="outline"
                size="small"
                onClick={() => setShowCategoryModal(true)}
                style={{ marginTop: '8px' }}
              >
                <IonIcon slot="start" icon={add} />
                {t('products.addNewCategory')}
              </IonButton>

              <h3
                style={{
                  fontSize: '16px',
                  fontWeight: '600',
                  marginTop: '24px',
                  marginBottom: '8px',
                }}
              >
                {t('products.variantDetailsHeading')}
              </h3>

              <Input
                error={fieldError(createProductError, 'initial_variant.brand')}
                label={t('products.brandLabel')}
                value={brand}
                onChange={setBrand}
                placeholder={t('products.enterBrandPlaceholder')}
              />
              <Input
                error={fieldError(createProductError, 'initial_variant.size')}
                label={t('products.sizeLabel')}
                value={size}
                onChange={setSize}
                placeholder={t('products.sizePlaceholder')}
              />

              <Select
                error={fieldError(createProductError, 'initial_variant.packaging')}
                label={t('products.packagingLabel')}
                value={packaging || ''}
                onChange={(value) => setPackaging(value || null)}
                placeholder={t('products.selectPackagingPlaceholder')}
                options={PACKAGING_OPTIONS}
              />

              <ProductPriceFields
                errors={{
                  mrp: fieldError(createProductError, 'initial_variant.mrp_price'),
                  selling: fieldError(
                    createProductError,
                    'initial_variant.selling_price',
                    'initial_variant.price'
                  ),
                  purchase: fieldError(createProductError, 'initial_variant.purchase_price'),
                  extra: fieldError(createProductError, 'initial_variant.additional_cost_per_unit'),
                }}
                mrp={mrpPrice}
                selling={price}
                purchase={purchasePrice}
                extra={extraCost}
                onMrp={setMrpPrice}
                onSelling={setPrice}
                onPurchase={setPurchasePrice}
                onExtra={setExtraCost}
              />
              <Input
                error={fieldError(createProductError, 'initial_variant.barcode')}
                label={t('foundation.barcode.barcode')}
                help={t('products.priceHelp.barcode')}
                value={barcode}
                onChange={setBarcode}
                maxLength={50}
              />
              <Input
                error={fieldError(createProductError, 'initial_variant.sku')}
                label={t('products.skuLabel')}
                value={sku}
                onChange={setSku}
                placeholder={t('products.enterSKUCode')}
              />

              <details ref={taxDetails} className="product-tax-details" open>
                <summary>{t('taxFields.productDetails')}</summary>
                <p>{t('taxFields.productDetailsHint')}</p>
                <Input
                  error={fieldError(createProductError, 'hsn_code')}
                  label={t('taxFields.hsnCode')}
                  value={hsnCode}
                  onChange={setHsnCode}
                  maxLength={8}
                  inputMode="numeric"
                />
                <Input
                  error={fieldError(createProductError, 'initial_variant.gst_percent')}
                  label={t('products.gstLabel')}
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  inputMode="decimal"
                  value={gstPercent}
                  onChange={setGstPercent}
                  placeholder={t('products.enterGSTPercentage')}
                />
                <Select
                  error={fieldError(createProductError, 'initial_variant.uqc_code')}
                  label={t('taxFields.uqcCode')}
                  value={uqcCode}
                  onChange={setUqcCode}
                  options={[
                    { value: '', label: t('common.notAvailable') },
                    ...[
                      'BAG',
                      'BAL',
                      'BDL',
                      'BOX',
                      'BTL',
                      'CTN',
                      'DOZ',
                      'GMS',
                      'KGS',
                      'LTR',
                      'MLT',
                      'MTR',
                      'NOS',
                      'PAC',
                      'PCS',
                      'SET',
                    ].map((value) => ({ value, label: value })),
                  ]}
                />
                <Input
                  error={fieldError(createProductError, 'initial_variant.unit_label')}
                  label={t('taxFields.unitLabel')}
                  value={unitLabel}
                  onChange={setUnitLabel}
                  maxLength={30}
                />
                <Input
                  label={t('taxFields.uqcQuantityFactor')}
                  value={uqcQuantityFactor}
                  onChange={setUqcQuantityFactor}
                  type="number"
                  inputMode="decimal"
                  min={0.001}
                  max={1_000_000}
                  step="0.001"
                  error={
                    [
                      uqcQuantityFactor && !parseOptionalUqcQuantityFactor(uqcQuantityFactor).valid
                        ? t('taxFields.uqcQuantityFactorInvalid')
                        : undefined,
                      fieldError(createProductError, 'initial_variant.uqc_quantity_factor'),
                    ]
                      .filter(Boolean)
                      .join('\n') || undefined
                  }
                />
                <p className="product-tax-field-hint">{t('taxFields.uqcQuantityFactorHint')}</p>
              </details>

              <div style={{ marginTop: '24px' }}>
                <Button
                  onClick={handleCreateProduct}
                  disabled={creating || !productName || !price}
                  loading={creating}
                >
                  {t('products.createProductButton')}
                </Button>
              </div>
            </div>
          </IonContent>
        </IonModal>

        <IonModal
          onDidPresent={(event) => focusFirstEditable(event.target as HTMLElement)}
          ref={taxModal}
          className="product-tax-modal"
          isOpen={showTaxWorkspace}
          backdropDismiss={false}
          canDismiss={(_data, role) => Promise.resolve(role === 'confirmed')}
          onDidDismiss={() => setShowTaxWorkspace(false)}
        >
          <IonContent>
            <Suspense fallback={<p>{t('common.loading')}</p>}>
              <ProductTaxWorkspace
                onClose={() => {
                  void taxModal.current?.dismiss(undefined, 'confirmed');
                }}
              />
            </Suspense>
          </IonContent>
        </IonModal>
        {/* Add Category Modal */}
        <AddCategoryModal
          isOpen={showCategoryModal}
          onDidDismiss={() => setShowCategoryModal(false)}
          onCategoryCreated={handleCategoryCreated}
        />
      </IonContent>
    </IonPage>
  );
};
