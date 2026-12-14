import { isValidUnitCost } from './productPricing';
import { fieldError } from '@core/services/fieldErrors';
import { ProductPriceFields } from '@components/ProductPriceFields';
import { applyCategoryTaxDefaults, categoryTaxDefaults } from './categoryDefaults';
import { useDebouncedValue } from '@hooks/useDebouncedValue';
import { SearchableSelect } from '@components/SearchableSelect';
import React, { useEffect, useRef, useState } from 'react';
import type { Category } from '@core/api/categoryApi';
import { apiErrorMessage } from '@core/services/notificationService';
import { useLocation } from 'react-router';
import { useCounterScanner } from '../billing/useCounterScanner';
import { useHistory } from 'react-router';
import {
  IonContent,
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonBackButton,
  IonButton,
  IonIcon,
  IonToast,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  isPlatform,
} from '@ionic/react';
import { checkmarkCircle, search, add } from 'ionicons/icons';
import {
  useLazyLookupBarcodeQuery,
  useCreateProductFromBarcodeMutation,
} from '@core/api/productApi';
import { useGetCategoriesQuery } from '@core/api/categoryApi';
import {
  Input,
  Select,
  Loading,
  BarcodeScannerComponent,
  ProductPreviewCard,
  AddCategoryModal,
} from '@components';
import type { BarcodeLookupData, UqcCode } from '@core/types';
import { useTranslation } from 'react-i18next';
import { optionalGstRateIsValid, optionalHsnCodeIsSupported } from '@core/constants/gstMasterData';
import { parseOptionalUqcQuantityFactor } from './uqcQuantityFactor';
import './stock-workspace.css';

export const AddProductBarcodePage: React.FC = () => {
  const history = useHistory();
  const location = useLocation();
  const { t } = useTranslation();
  const isMobile = isPlatform('capacitor');

  // State
  const [barcode, setBarcode] = useState('');
  const [foundProduct, setFoundProduct] = useState<BarcodeLookupData | null>(null);
  const [productSource, setProductSource] = useState<'LOCAL' | 'EXTERNAL' | 'NONE'>('NONE');
  const [showForm, setShowForm] = useState(false);

  // Form state
  const [productMasterName, setProductMasterName] = useState('');
  const [brand, setBrand] = useState('');
  const [productName, setProductName] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [sku, setSku] = useState('');
  const [mrp, setMrp] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [extraCost, setExtraCost] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('');
  const [unit, setUnit] = useState('');
  const [unitValue, setUnitValue] = useState('');
  const [quantity, setQuantity] = useState('');
  const [previousCategoryDefaults, setPreviousCategoryDefaults] = useState({ hsn: '', gst: '' });
  const [hsnCode, setHsnCode] = useState('');
  const [gstPercent, setGstPercent] = useState('');
  const [uqcCode, setUqcCode] = useState('');
  const [unitLabel, setUnitLabel] = useState('');
  const [uqcQuantityFactor, setUqcQuantityFactor] = useState('');

  // Toasts
  const [showSuccess, setShowSuccess] = useState(false);
  const [showError, setShowError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Category modal
  const [showCategoryModal, setShowCategoryModal] = useState(false);

  // API
  const [lookupBarcode, { isLoading: scanning }] = useLazyLookupBarcodeQuery();
  const latestLookup = useRef(0);
  useEffect(() => () => {
    latestLookup.current += 1;
  }, [location.pathname]);
  const [createProduct, { isLoading: creating, error: createProductError }] =
    useCreateProductFromBarcodeMutation();
  const [categorySearch, setCategorySearch] = useState('');
  const categoryQuery = useDebouncedValue(categorySearch, 200);
  const { data: categoriesData } = useGetCategoriesQuery({ search: categoryQuery });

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

  // Handle barcode scan from camera (mobile) or manual input (web)
  const handleBarcodeScanned = (scannedBarcode: string) => {
    setBarcode(scannedBarcode);
    void checkBarcode(scannedBarcode);
  };

  useCounterScanner(
    location.pathname.includes('barcode') && !foundProduct && !showForm && !scanning && !creating && !showCategoryModal,
    handleBarcodeScanned
  );

  const applyExternalProduct = (productData: BarcodeLookupData) => {
    setProductMasterName(productData.name || '');
    setBrand(productData.brand || '');
    // Clean category hint - remove language prefix like "en:", "fr:", etc.
    const cleanCategory = productData.category_hint?.replace(/^[a-z]{2}:/i, '') || '';
    const suggested = categories.find(
      (category) => category.name.toLowerCase() === cleanCategory.toLowerCase()
    );
    if (suggested) {
      setCategoryId(Number(suggested.id));
      applyDefaults(suggested);
    }
    setProductName(productData.name || '');
    // Parse quantity if available
    const quantity = productData.quantity ?? '';
    const match = /^[\d.]+/.exec(quantity);
    if (match) {
      setUnitValue(match[0]);
      setUnit(quantity.slice(match[0].length).trimStart());
    }
  };

  const checkBarcode = async (barcodeValue: string) => {
    const requestId = ++latestLookup.current;
    if (!barcodeValue.trim()) {
      setErrorMessage(t('foundation.barcode.pleaseEnter'));
      setShowError(true);
      return;
    }

    try {
      setShowError(false);
      const result = await lookupBarcode(barcodeValue.trim()).unwrap();
      if (requestId !== latestLookup.current) return;

      if (result.data.found && result.data.data) {
        const productData = result.data.data;
        setFoundProduct(productData);
        setProductSource(result.data.source);

        // If external product, pre-fill the form
        if (result.data.source === 'EXTERNAL') {
          applyExternalProduct(productData);
          setShowForm(true);
        } else {
          // Local product found - show preview
          setShowForm(false);
        }
      } else {
        // Barcode not found - show empty form
        setFoundProduct(null);
        setProductSource('NONE');
        setShowForm(true);
      }
    } catch (error: unknown) {
      if (requestId !== latestLookup.current) return;
      setErrorMessage(apiErrorMessage(error, t('foundation.barcode.lookupFailed')));
      setShowError(true);
    }
  };

  const handleCheckBarcode = () => {
    void checkBarcode(barcode);
  };

  const handleUpdateInventory = () => {
    // Navigate to inventory page
    history.push(`/inventory`);
  };

  const handleEditProduct = () => {
    // Navigate to products page
    history.push(`/products`);
  };

  const handleCategoryCreated = (newCategory: Category) => {
    // Auto-select the newly created category
    setCategoryId(Number(newCategory.id));
    applyDefaults(newCategory);
  };

  const handleSubmit = async () => {
    // Validate
    if (!barcode || !productMasterName || !productName || !mrp || !sellingPrice || !quantity) {
      setErrorMessage(t('foundation.barcode.fillRequired'));
      setShowError(true);
      return;
    }
    if (!isValidUnitCost(purchasePrice) || !isValidUnitCost(extraCost)) {
      setErrorMessage(t('products.purchaseCostInvalid'));
      setShowError(true);
      return;
    }
    if (
      !Number.isSafeInteger(Number(quantity)) ||
      Number(quantity) < 0 ||
      ![mrp, sellingPrice, unitValue].every((raw) => Number.isFinite(Number(raw)) && Number(raw) >= 0) ||
      Number(mrp) < Number(sellingPrice)
    ) {
      setErrorMessage(t('foundation.barcode.fillRequired'));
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

    try {
      const payload = {
        barcode: barcode.trim(),
        productMaster: {
          name: productMasterName,
          brand: brand || null,
          categoryName:
            categories.find((category) => Number(category.id) === categoryId)?.name ?? null,
        },
        product: {
          name: productName,
          categoryId: categoryId,
          hsnCode: hsnCode.trim() || null,
        },
        variant: {
          sku: sku || null,
          mrp: Number.parseFloat(mrp),
          sellingPrice: Number.parseFloat(sellingPrice),
          purchasePrice: purchasePrice === '' ? undefined : Number(purchasePrice),
          additionalCostPerUnit: Number(extraCost || 0),
          unit: unit || null,
          unitValue: unitValue ? Number.parseFloat(unitValue) : null,
          imageUrl: foundProduct?.image_url || null,
          gstPercent: parsedGstPercent,
          uqcCode: (uqcCode as UqcCode) || null,
          unitLabel: unitLabel.trim() || null,
          uqcQuantityFactor: parsedUqcQuantityFactor.value,
        },
        inventory: {
          quantity: Number.parseInt(quantity),
        },
      };

      await createProduct(payload).unwrap();

      setShowSuccess(true);

      // Reset form and navigate back after a delay
      setTimeout(() => {
        history.goBack();
      }, 1500);
    } catch (error: unknown) {
      setErrorMessage(apiErrorMessage(error, t('foundation.barcode.createFailed')));
      setShowError(true);
    }
  };

  const resetForm = () => {
    latestLookup.current += 1;
    setBarcode('');
    setPurchasePrice('');
    setExtraCost('0');
    setFoundProduct(null);
    setShowForm(false);
    setProductMasterName('');
    setBrand('');
    setProductName('');
    setCategoryId(null);
    setSku('');
    setMrp('');
    setSellingPrice('');
    setUnit('');
    setUnitValue('');
    setQuantity('');
    setHsnCode('');
    setPreviousCategoryDefaults({ hsn: '', gst: '' });
    setGstPercent('');
    setUqcCode('');
    setUnitLabel('');
    setUqcQuantityFactor('');
  };

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/products" />
          </IonButtons>
          <IonTitle>{t('foundation.barcode.pageTitle')}</IonTitle>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <div className="p-4">
          {/* Barcode Input Section */}
          {!foundProduct && !showForm && (
            <IonCard>
              <IonCardHeader>
                <IonCardTitle>{t('foundation.barcode.scanOrEnter')}</IonCardTitle>
              </IonCardHeader>
              <IonCardContent>
                <div className="space-y-4">
                  {/* Mobile: Show camera scanner */}
                  <BarcodeScannerComponent
                    onScan={handleBarcodeScanned}
                    onError={(error) => {
                      setErrorMessage(error);
                      setShowError(true);
                    }}
                  />

                  {/* Show manual input help text on mobile */}
                  {isMobile && (
                    <div className="text-center text-sm text-gray-500 my-2">
                      {t('foundation.barcode.manualHint')}
                    </div>
                  )}

                  {/* Manual barcode input */}
                  <div>
                    <Input
                      error={fieldError(createProductError, 'barcode')}
                      label={t('foundation.barcode.barcode')}
                      onEnter={() => {
                        if (!scanning && barcode.trim()) void checkBarcode(barcode);
                      }}
                      value={barcode}
                      onChange={(value) => {
                        latestLookup.current += 1;
                        setBarcode(value);
                      }}
                      placeholder={t('foundation.barcode.enterBarcode')}
                      type="text"
                      disabled={scanning}
                    />
                  </div>

                  <IonButton
                    expand="block"
                    onClick={handleCheckBarcode}
                    disabled={!barcode || scanning}
                  >
                    <IonIcon slot="start" icon={search} />
                    {scanning ? t('foundation.barcode.checking') : t('foundation.barcode.check')}
                  </IonButton>
                </div>
              </IonCardContent>
            </IonCard>
          )}

          {/* Product Found Locally - Show Preview */}
          {foundProduct && productSource === 'LOCAL' && !showForm && (
            <div>
              <IonCard color="success">
                <IonCardContent>
                  <p className="text-sm font-medium">✓ {t('foundation.barcode.foundLocal')}</p>
                </IonCardContent>
              </IonCard>
              <ProductPreviewCard
                data={foundProduct}
                onUpdateInventory={handleUpdateInventory}
                onEditProduct={handleEditProduct}
              />
              <IonButton expand="block" fill="outline" onClick={resetForm} className="mt-4">
                {t('foundation.barcode.scanAnother')}
              </IonButton>
            </div>
          )}

          {/* External Product Found - Show Info + Form */}
          {foundProduct && productSource === 'EXTERNAL' && showForm && (
            <IonCard color="tertiary">
              <IonCardContent>
                <p className="text-sm font-medium">📦 {t('foundation.barcode.foundExternal')}</p>
                <p className="text-xs mt-1">{t('foundation.barcode.externalReview')}</p>
              </IonCardContent>
            </IonCard>
          )}

          {/* Product Not Found - Show Info */}
          {productSource === 'NONE' && showForm && (
            <IonCard color="warning">
              <IonCardContent>
                <p className="text-sm font-medium">ℹ️ {t('foundation.barcode.notFound')}</p>
                <p className="text-xs mt-1">{t('foundation.barcode.notFoundHint')}</p>
              </IonCardContent>
            </IonCard>
          )}

          {/* Product Creation Form */}
          {showForm && (
            <div className="space-y-4">
              <IonCard>
                <IonCardHeader>
                  <IonCardTitle>
                    {productSource === 'EXTERNAL'
                      ? t('foundation.barcode.completeDetails')
                      : t('foundation.barcode.createNew')}
                  </IonCardTitle>
                </IonCardHeader>
                <IonCardContent>
                  {productSource === 'NONE' && (
                    <p className="text-sm text-gray-600 mb-4">
                      {t('foundation.barcode.createWithBarcode')} <strong>{barcode}</strong>
                    </p>
                  )}

                  {/* Show product image if available from external source */}
                  {foundProduct?.image_url && productSource === 'EXTERNAL' && (
                    <div className="flex justify-center mb-4">
                      <img
                        src={foundProduct.image_url}
                        alt={foundProduct.name || t('foundation.barcode.imageAlt')}
                        className="h-40 w-40 object-contain rounded border"
                      />
                    </div>
                  )}

                  <div className="space-y-4">
                    {/* Product Master Section */}
                    <div className="border-b pb-4">
                      <h3 className="font-semibold mb-3">{t('foundation.barcode.masterInfo')}</h3>
                      <Input
                        error={fieldError(createProductError, 'product_master_name')}
                        label={`${t('foundation.barcode.masterName')} *`}
                        value={productMasterName}
                        onChange={(value) => setProductMasterName(value)}
                        placeholder={t('foundation.barcode.masterExample')}
                      />
                      <Input
                        error={fieldError(createProductError, 'brand')}
                        label={t('products.brand')}
                        value={brand}
                        onChange={(value) => setBrand(value)}
                        placeholder={t('foundation.barcode.brandExample')}
                      />
                    </div>

                    {/* Product Section */}
                    <div className="border-b pb-4">
                      <h3 className="font-semibold mb-3">{t('products.productInfo')}</h3>
                      <Input
                        error={fieldError(createProductError, 'product_name', 'name')}
                        label={`${t('products.productName')} *`}
                        value={productName}
                        onChange={(value) => setProductName(value)}
                        placeholder={t('foundation.barcode.productExample')}
                      />

                      <div className="space-y-2">
                        <SearchableSelect
                          error={fieldError(createProductError, 'category_id')}
                          onSearch={setCategorySearch}
                          label={`${t('products.category')} *`}
                          onCreate={() => setShowCategoryModal(true)}
                          createLabel={t('products.addNewCategory')}
                          value={categoryId?.toString() || ''}
                          onChange={(value) => {
                            if (value === 'ADD_NEW') {
                              setShowCategoryModal(true);
                              // Don't update categoryId state
                            } else {
                              setCategoryId(value ? Number.parseInt(value) : null);
                              const category = categories.find(
                                (entry) => String(entry.id) === value
                              );
                              applyDefaults(category);
                            }
                          }}
                          options={[
                            { value: '', label: t('foundation.barcode.selectCategory') },
                            ...categories
                              .filter((cat) => cat.is_active)
                              .map((cat) => ({
                                value: cat.id.toString(),
                                label: cat.name,
                              })),
                          ]}
                        />
                        <IonButton
                          expand="block"
                          fill="outline"
                          size="small"
                          onClick={() => {
                            setShowCategoryModal(true);
                          }}
                        >
                          <IonIcon slot="start" icon={add} />
                          {t('products.addNewCategory')}
                        </IonButton>
                      </div>
                    </div>

                    {/* Variant Section */}
                    <div className="border-b pb-4">
                      <h3 className="font-semibold mb-3">{t('products.variantDetailsHeading')}</h3>
                      <Input
                        error={fieldError(createProductError, 'sku')}
                        label={t('products.sku')}
                        value={sku}
                        onChange={(value) => setSku(value)}
                        placeholder={t('foundation.barcode.skuExample')}
                      />
                      <ProductPriceFields
                        errors={{
                          mrp: fieldError(createProductError, 'mrp_price'),
                          selling: fieldError(createProductError, 'selling_price', 'price'),
                          purchase: fieldError(createProductError, 'purchase_price'),
                          extra: fieldError(createProductError, 'additional_cost_per_unit'),
                        }}
                        mrp={mrp}
                        selling={sellingPrice}
                        purchase={purchasePrice}
                        extra={extraCost}
                        onMrp={setMrp}
                        onSelling={setSellingPrice}
                        onPurchase={setPurchasePrice}
                        onExtra={setExtraCost}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          error={fieldError(createProductError, 'unit')}
                          label={t('foundation.barcode.unit')}
                          value={unit}
                          onChange={(value) => setUnit(value)}
                          placeholder={t('foundation.barcode.unitExample')}
                        />
                        <Input
                          error={fieldError(createProductError, 'unit_value')}
                          label={t('foundation.barcode.unitValue')}
                          value={unitValue}
                          onChange={(value) => setUnitValue(value)}
                          placeholder="200"
                          type="number"
                        />
                      </div>
                      <details className="product-tax-details" open>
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
                          error={fieldError(createProductError, 'gst_percent')}
                          label={t('products.gstLabel')}
                          value={gstPercent}
                          onChange={setGstPercent}
                          type="number"
                          min={0}
                          max={100}
                          step="0.01"
                          inputMode="decimal"
                        />
                        <Select
                          error={fieldError(createProductError, 'uqc_code')}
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
                          error={fieldError(createProductError, 'unit_label')}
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
                              uqcQuantityFactor &&
                              !parseOptionalUqcQuantityFactor(uqcQuantityFactor).valid
                                ? t('taxFields.uqcQuantityFactorInvalid')
                                : undefined,
                              fieldError(createProductError, 'uqc_quantity_factor'),
                            ]
                              .filter(Boolean)
                              .join('\n') || undefined
                          }
                        />
                        <p className="product-tax-field-hint">
                          {t('taxFields.uqcQuantityFactorHint')}
                        </p>
                      </details>
                    </div>

                    {/* Inventory Section */}
                    <div>
                      <h3 className="font-semibold mb-3">{t('inventory.title')}</h3>
                      <Input
                        error={fieldError(createProductError, 'quantity', 'initial_quantity')}
                        label={`${t('foundation.barcode.initialQuantity')} *`}
                        value={quantity}
                        onChange={(value) => setQuantity(value)}
                        placeholder="0"
                        type="number"
                      />
                    </div>

                    {/* Actions */}
                    <div className="flex gap-2 pt-4">
                      <IonButton
                        expand="block"
                        onClick={resetForm}
                        fill="outline"
                        className="flex-1"
                      >
                        {t('common.cancel')}
                      </IonButton>
                      <IonButton
                        expand="block"
                        onClick={handleSubmit}
                        disabled={creating}
                        className="flex-1"
                      >
                        {creating ? t('common.creating') : t('products.createProductButton')}
                      </IonButton>
                    </div>
                  </div>
                </IonCardContent>
              </IonCard>
            </div>
          )}
        </div>

        {/* Loading Overlay */}
        <Loading overlay isOpen={scanning || creating} />

        {/* Success Toast */}
        <IonToast
          isOpen={showSuccess}
          onDidDismiss={() => setShowSuccess(false)}
          message={t('products.productCreatedSuccessfully')}
          duration={2000}
          color="success"
          icon={checkmarkCircle}
        />

        {/* Error Toast */}
        <IonToast
          isOpen={showError}
          onDidDismiss={() => setShowError(false)}
          message={errorMessage}
          duration={3000}
          color="danger"
        />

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
