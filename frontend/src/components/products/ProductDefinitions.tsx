import React, { useState, useEffect, useMemo } from 'react';
import { 
  Plus, Search, Copy, Trash2, Edit3, CheckCircle2, 
  AlertTriangle, Layers, ArrowLeft, Save, Scale, 
  DollarSign, Utensils, X, ChefHat, Sparkles, Eye, EyeOff, GripVertical,
  ArrowDownAZ, ArrowUpZA, ScanBarcode
} from 'lucide-react';
import { Category, Product, Ingredient, RecipeItem, ProductRecipe } from '../../types';
import { sound } from '../../services/sound';
import { api } from '../../services/api';
import {
  BarcodeType,
  extractWeightBarcodePrefix,
  findConflictingBarcodeProduct,
  getEffectiveBarcodeType,
  normalizeBarcodeDigits,
} from '../../utils/barcode';
import {
  ALLERGEN_OPTIONS,
  COMPETITOR_EVENT,
  DIETARY_OPTIONS,
  EMPTY_PRODUCT_META,
  ProductExtraMeta,
  getAllProductExtraMeta,
  getProductExtraMeta,
  saveProductExtraMeta,
} from '../../services/competitorFeatures';

interface ProductDefinitionsProps {
  categories: Category[];
  onRefreshData?: () => void;
}

export const ProductDefinitions: React.FC<ProductDefinitionsProps> = ({
  categories,
  onRefreshData
}) => {
  const [activeCatId, setActiveCatId] = useState<number>(categories[0]?.id || 1);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Available raw materials / ingredients for recipes
  const [allIngredients, setAllIngredients] = useState<Ingredient[]>([]);

  // Selection / Direct Site Page View state (NO MODAL!)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState<boolean>(false);

  // Product Form Fields
  const [prodName, setProdName] = useState<string>('');
  const [prodCategoryId, setProdCategoryId] = useState<number>(1);
  const [prodPrice, setProdPrice] = useState<number>(150);
  const [prodStock, setProdStock] = useState<number>(0);
  const [prodUnit, setProdUnit] = useState<string>('Adet');
  const [prodStation, setProdStation] = useState<'kitchen' | 'bar' | 'pastry' | 'grill'>('kitchen');
  const [prodPlu, setProdPlu] = useState<string>('');
  const [prodBarcode, setProdBarcode] = useState<string>('');
  const [prodBarcodeType, setProdBarcodeType] = useState<BarcodeType>('piece');
  const [weightBarcodeSamplePreview, setWeightBarcodeSamplePreview] = useState<{ grams: number; kg: number; checkDigit?: string } | null>(null);
  const [prodVatRate, setProdVatRate] = useState<number>(10);
  const [prodIsAvailable, setProdIsAvailable] = useState<boolean>(true);
  const [prodShowInPos, setProdShowInPos] = useState<boolean>(true);
  const [prodTrackStock, setProdTrackStock] = useState<boolean>(true);
  const [prodAllowNegStock, setProdAllowNegStock] = useState<boolean>(false);
  const [prodDescription, setProdDescription] = useState<string>('');
  const [extraMeta, setExtraMeta] = useState<ProductExtraMeta>({ ...EMPTY_PRODUCT_META });
  const [allExtraMetaMap, setAllExtraMetaMap] = useState<Record<number, ProductExtraMeta>>(() => getAllProductExtraMeta());

  useEffect(() => {
    const syncMeta = () => setAllExtraMetaMap(getAllProductExtraMeta());
    window.addEventListener(COMPETITOR_EVENT, syncMeta);
    return () => window.removeEventListener(COMPETITOR_EVENT, syncMeta);
  }, []);

  // Recipe (BOM) Editor Fields
  const [recipeItems, setRecipeItems] = useState<RecipeItem[]>([]);
  const [loadingRecipe, setLoadingRecipe] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  // Add Ingredient to Recipe Row state
  const [selectedIngId, setSelectedIngId] = useState<number | ''>('');
  const [newIngAmount, setNewIngAmount] = useState<number | ''>('');
  const [newIngWaste, setNewIngWaste] = useState<number>(0);

  // Category Add / Edit Modal (lightweight)
  const [isAddCategoryModalOpen, setIsAddCategoryModalOpen] = useState<boolean>(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [newCatName, setNewCatName] = useState<string>('');
  const [newCatShowInPos, setNewCatShowInPos] = useState<boolean>(true);

  // Drag & Drop Ordering State (Categories & Products)
  const [orderedCategories, setOrderedCategories] = useState<Category[]>(categories);
  const [draggedCatId, setDraggedCatId] = useState<number | null>(null);
  const [dragOverCatId, setDragOverCatId] = useState<number | null>(null);
  const [draggedProdId, setDraggedProdId] = useState<number | null>(null);
  const [dragOverProdId, setDragOverProdId] = useState<number | null>(null);
  const [activeSortMode, setActiveSortMode] = useState<'custom' | 'az' | 'za'>('custom');
  const [kitchenGroups, setKitchenGroups] = useState<Array<{ id: string; name: string }>>([
    { id: 'kitchen', name: 'Mutfak' },
    { id: 'grill', name: 'Izgara / Kebap' },
    { id: 'bar', name: 'Bar / İçecek' },
    { id: 'pastry', name: 'Tatlı / Fırın' },
  ]);

  useEffect(() => {
    setOrderedCategories(categories);
  }, [categories]);

  useEffect(() => {
    if (categories.length > 0 && !categories.some(c => c.id === activeCatId)) {
      setActiveCatId(categories[0].id);
    }
  }, [categories, activeCatId]);

  useEffect(() => {
    loadIngredients();
    api.getKitchenGroups()
      .then((groups) => {
        if (Array.isArray(groups) && groups.length > 0) {
          setKitchenGroups(groups.map((g: any) => ({ id: g.id, name: g.name })));
        }
      })
      .catch(() => {});
  }, []);

  const loadIngredients = async () => {
    try {
      const ings = await api.getIngredients();
      setAllIngredients(ings);
    } catch (e) {
      console.warn('Failed to load ingredients for recipes', e);
    }
  };

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const normalizeRecipeItems = (raw: any[]): RecipeItem[] => {
    if (!Array.isArray(raw)) return [];
    return raw.map((r: any, idx: number) => {
      const ingId = Number(r.ingredient_id ?? 0);
      const ingObj = allIngredients.find(i => i.id === ingId);
      const amt = Number(r.amount ?? 0);
      const unitCost = Number(ingObj?.cost_per_unit ?? r.cost_per_unit ?? 0);
      const computedCost = Number((amt * unitCost).toFixed(2));
      const rawCost = r.cost ?? r.line_cost;
      const cost =
        rawCost !== undefined && rawCost !== null && !Number.isNaN(Number(rawCost))
          ? Number(Number(rawCost).toFixed(2))
          : computedCost;
      return {
        id: Number(r.id ?? r.recipe_id ?? (ingId || idx + 1)),
        ingredient_id: ingId,
        ingredient_name: String(r.ingredient_name ?? ingObj?.name ?? 'Hammadde').trim(),
        amount: amt,
        unit: String(r.unit ?? ingObj?.unit ?? 'gr'),
        current_stock:
          r.current_stock !== undefined && r.current_stock !== null
            ? Number(r.current_stock)
            : ingObj
              ? Number(ingObj.current_stock)
              : undefined,
        waste_percentage: Number(r.waste_percentage ?? 0),
        cost,
      };
    });
  };

  // Open direct site view for a product
  const handleSelectProduct = async (p: Product) => {
    sound.beep();
    setSelectedProduct(p);
    setIsCreatingNew(false);

    // Populate Product Fields
    const tracked = p.track_stock ?? true;
    setProdName(p.name);
    setProdCategoryId(p.category_id);
    setProdPrice(p.base_price);
    setProdTrackStock(tracked);
    setProdStock(tracked ? (p.stock_quantity ?? 0) : 0);
    setProdUnit(p.unit || 'Adet');
    setProdStation(p.station || 'kitchen');
    setProdPlu(p.plu_code || '');
    setProdBarcode(p.barcode || '');
    setProdBarcodeType(getEffectiveBarcodeType(p));
    setWeightBarcodeSamplePreview(null);
    setProdVatRate(p.vat_rate ?? 10);
    setProdIsAvailable(p.is_available ?? true);
    setProdShowInPos(p.show_in_pos ?? true);
    setProdAllowNegStock(tracked ? (p.allow_negative_stock ?? false) : false);
    setProdDescription(p.description || '');
    setExtraMeta(getProductExtraMeta(p.id));

    // Reset Add Ingredient Form
    setSelectedIngId('');
    setNewIngAmount('');
    setNewIngWaste(0);

    // Pre-populate immediately from product card if available, then refresh from API
    if (Array.isArray(p.recipe_items) && p.recipe_items.length > 0) {
      setRecipeItems(normalizeRecipeItems(p.recipe_items));
    } else {
      setRecipeItems([]);
    }

    // Load Recipe for this product
    setLoadingRecipe(true);
    try {
      const recData: any = await api.getProductRecipe(p.id);
      const rawRecipes = Array.isArray(recData?.recipes)
        ? recData.recipes
        : Array.isArray(recData?.items)
          ? recData.items
          : Array.isArray(recData)
            ? recData
            : Array.isArray(p.recipe_items)
              ? p.recipe_items
              : [];
      setRecipeItems(normalizeRecipeItems(rawRecipes));
    } catch (err) {
      if (Array.isArray(p.recipe_items) && p.recipe_items.length > 0) {
        setRecipeItems(normalizeRecipeItems(p.recipe_items));
      } else {
        setRecipeItems([]);
      }
    } finally {
      setLoadingRecipe(false);
    }
  };

  // Open direct site view for creating a brand new product
  const handleStartCreateNew = () => {
    sound.beep();
    setSelectedProduct(null);
    setIsCreatingNew(true);

    const defaultCat = currentCategory?.id || categories[0]?.id || 1;
    setProdName('');
    setProdCategoryId(defaultCat);
    setProdPrice(100);
    setProdTrackStock(false);
    setProdStock(0);
    setProdUnit('Adet');
    setProdStation('kitchen');
    setProdPlu('');
    setProdBarcode('');
    setProdBarcodeType('piece');
    setWeightBarcodeSamplePreview(null);
    setProdVatRate(10);
    setProdIsAvailable(true);
    setProdShowInPos(true);
    setProdAllowNegStock(false);
    setProdDescription('');
    setExtraMeta({ ...EMPTY_PRODUCT_META });
    setRecipeItems([]);
    setSelectedIngId('');
    setNewIngAmount('');
    setNewIngWaste(0);
  };

  // Close direct site view and return to product list
  const handleBackToList = () => {
    sound.beep();
    setSelectedProduct(null);
    setIsCreatingNew(false);
  };

  // Add an ingredient item to the local recipe state
  const handleAddIngredientToRecipe = () => {
    if (!selectedIngId || !newIngAmount || Number(newIngAmount) <= 0) {
      sound.warning();
      showToast('Lütfen hammadde ve geçerli bir miktar giriniz.', 'error');
      return;
    }
    sound.beep();
    const ingObj = allIngredients.find(i => i.id === Number(selectedIngId));
    if (!ingObj) return;

    const amt = Number(newIngAmount);
    const lineCost = Number((amt * (ingObj.cost_per_unit || 0)).toFixed(2));

    // Check if ingredient already in list
    const wastePct = Math.max(0, Number(newIngWaste) || 0);
    const existingIdx = recipeItems.findIndex(r => r.ingredient_id === ingObj.id);
    if (existingIdx > -1) {
      setRecipeItems(prev => prev.map((item, idx) => {
        if (idx === existingIdx) {
          const updatedAmt = Number((item.amount + amt).toFixed(3));
          const updatedCost = Number((updatedAmt * (ingObj.cost_per_unit || 0)).toFixed(2));
          return { ...item, amount: updatedAmt, waste_percentage: wastePct, cost: updatedCost };
        }
        return item;
      }));
    } else {
      const newItem: RecipeItem = {
        id: Date.now(),
        ingredient_id: ingObj.id,
        ingredient_name: ingObj.name,
        amount: amt,
        unit: ingObj.unit || 'gr',
        waste_percentage: wastePct,
        cost: lineCost
      };
      setRecipeItems(prev => [...prev, newItem]);
    }

    setSelectedIngId('');
    setNewIngAmount('');
    setNewIngWaste(0);
    showToast(`"${ingObj.name}" reçeteye eklendi.`, 'success');
  };

  // Remove ingredient row from recipe
  const handleRemoveRecipeItem = (index: number) => {
    sound.beep();
    setRecipeItems(prev => prev.filter((_, idx) => idx !== index));
  };

  // Update ingredient amount in existing recipe row
  const handleUpdateRecipeRow = (index: number, field: 'amount' | 'waste_percentage', value: number) => {
    setRecipeItems(prev => prev.map((item, idx) => {
      if (idx === index) {
        const amt = field === 'amount' ? Math.max(0, value) : item.amount;
        const waste = field === 'waste_percentage' ? Math.max(0, value) : (item.waste_percentage || 0);
        const ingObj = allIngredients.find(i => i.id === item.ingredient_id);
        const costPerUnit = ingObj?.cost_per_unit || 0;
        const lineCost = Number((amt * costPerUnit).toFixed(2));
        return {
          ...item,
          amount: amt,
          waste_percentage: waste,
          cost: lineCost
        };
      }
      return item;
    }));
  };

  // Total recipe cost calculation
  const totalRecipeCost = useMemo(() => {
    return recipeItems.reduce((sum, item) => sum + (item.cost || 0), 0);
  }, [recipeItems]);

  // Calculate producible stock from BOM recipe: min(floor(Stok / Kullanılan Malzeme))
  const calculatedBomStock = useMemo(() => {
    if (!recipeItems || recipeItems.length === 0) return null;
    const producibleCounts = recipeItems.map(item => {
      const ingObj = allIngredients.find(i => i.id === item.ingredient_id);
      const currentStock = Math.max(0, Number(ingObj?.current_stock ?? item.current_stock ?? 0));
      const usedAmount = Number(item.amount || 0);
      if (usedAmount <= 0) return 0;
      return Math.floor((currentStock / usedAmount) + 1e-9);
    });
    return producibleCounts.length > 0 ? Math.max(0, Math.min(...producibleCounts)) : null;
  }, [recipeItems, allIngredients]);

  useEffect(() => {
    if (calculatedBomStock !== null) {
      setProdStock(calculatedBomStock);
    }
  }, [calculatedBomStock]);

  const profitMargin = useMemo(() => {
    if (!prodPrice || prodPrice <= 0) return 0;
    return Math.max(0, ((prodPrice - totalRecipeCost) / prodPrice) * 100);
  }, [prodPrice, totalRecipeCost]);

  const allCatalogProducts = useMemo(
    () => categories.flatMap((c) => c.products || []),
    [categories]
  );

  const barcodeConflict = useMemo(
    () => findConflictingBarcodeProduct(prodBarcode, prodBarcodeType, allCatalogProducts, selectedProduct?.id),
    [prodBarcode, prodBarcodeType, allCatalogProducts, selectedProduct?.id]
  );

  const handleBarcodeTypeSwitch = (nextType: BarcodeType) => {
    sound.beep();
    setProdBarcodeType(nextType);
    setWeightBarcodeSamplePreview(null);
    if (nextType === 'weight' && prodBarcode) {
      const preview = extractWeightBarcodePrefix(prodBarcode);
      setProdBarcode(preview.prefix8);
      if (preview.sampleGrams !== undefined && preview.sampleKg !== undefined) {
        setWeightBarcodeSamplePreview({
          grams: preview.sampleGrams,
          kg: preview.sampleKg,
          checkDigit: preview.sampleCheckDigit,
        });
      }
    } else if (nextType === 'piece' && prodBarcode) {
      setProdBarcode(normalizeBarcodeDigits(prodBarcode).slice(0, 13));
    }
  };

  const handleBarcodeInputChange = (rawVal: string) => {
    const digits = normalizeBarcodeDigits(rawVal);
    if (prodBarcodeType === 'weight') {
      if (digits.length >= 12) {
        const preview = extractWeightBarcodePrefix(digits);
        setProdBarcode(preview.prefix8);
        if (preview.sampleGrams !== undefined && preview.sampleKg !== undefined) {
          setWeightBarcodeSamplePreview({
            grams: preview.sampleGrams,
            kg: preview.sampleKg,
            checkDigit: preview.sampleCheckDigit,
          });
        } else {
          setWeightBarcodeSamplePreview(null);
        }
        sound.beep();
        showToast(`İlk 8 hane (${preview.prefix8}) ürün barkod ön eki olarak alındı.`, 'success');
      } else {
        setProdBarcode(digits.slice(0, 8));
        setWeightBarcodeSamplePreview(null);
      }
    } else {
      setProdBarcode(digits.slice(0, 13));
      setWeightBarcodeSamplePreview(null);
    }
  };

  // Save Product Details & Recipe to Backend
  const handleSaveProductAndRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingRecipe) {
      showToast('Reçete verisi yükleniyor, lütfen kısa süre bekleyiniz.', 'error');
      return;
    }
    if (!prodName.trim()) {
      showToast('Lütfen ürün adını giriniz.', 'error');
      return;
    }
    const cleanBarcodeDigits = normalizeBarcodeDigits(prodBarcode);
    if (cleanBarcodeDigits) {
      if (prodBarcodeType === 'weight' && cleanBarcodeDigits.length !== 8) {
        sound.warning();
        showToast('Gramajlı barkod için ilk 8 haneli ürün ön ekini giriniz (tam 8 rakam).', 'error');
        return;
      }
      if (prodBarcodeType === 'piece' && cleanBarcodeDigits.length !== 13) {
        sound.warning();
        showToast('Adetli ürün barkodu tam 13 hane olmalıdır.', 'error');
        return;
      }
      if (barcodeConflict) {
        sound.warning();
        showToast(`Bu barkod zaten "${barcodeConflict.name}" ürününde tanımlı.`, 'error');
        return;
      }
    }
    sound.beep();
    setSaving(true);
    try {
      let targetProductId = selectedProduct?.id;

      if (isCreatingNew || !targetProductId) {
        // Create Product
        const createRes = await api.createProduct({
          category_id: Number(prodCategoryId),
          name: prodName.trim(),
          base_price: Number(prodPrice),
          vat_rate: Number(prodVatRate),
          track_stock: prodTrackStock,
          ...(prodTrackStock ? { stock_quantity: Number(prodStock) } : {}),
          unit: prodUnit,
          station: prodStation,
          plu_code: prodPlu.trim() || undefined,
          barcode: cleanBarcodeDigits || undefined,
          barcode_type: prodBarcodeType,
          is_available: prodIsAvailable,
          show_in_pos: prodShowInPos,
          allow_negative_stock: prodTrackStock ? prodAllowNegStock : false,
          description: prodDescription.trim() || undefined
        });
        targetProductId = createRes.product_id;
      } else {
        // Update Product
        await api.updateProduct(targetProductId, {
          name: prodName.trim(),
          category_id: Number(prodCategoryId),
          base_price: Number(prodPrice),
          vat_rate: Number(prodVatRate),
          track_stock: prodTrackStock,
          ...(prodTrackStock ? { stock_quantity: Number(prodStock) } : {}),
          unit: prodUnit,
          station: prodStation,
          plu_code: prodPlu.trim() || '',
          barcode: cleanBarcodeDigits || '',
          barcode_type: prodBarcodeType,
          is_available: prodIsAvailable,
          show_in_pos: prodShowInPos,
          allow_negative_stock: prodTrackStock ? prodAllowNegStock : false,
          description: prodDescription.trim() || undefined
        });
      }

      // Save Recipe Items for this product
      if (targetProductId) {
        const itemsToSave = recipeItems.map(r => ({
          ingredient_id: r.ingredient_id,
          amount: Number(r.amount),
          waste_percentage: Number(r.waste_percentage || 0)
        }));
        await api.updateProductRecipe(targetProductId, itemsToSave);
      saveProductExtraMeta(targetProductId, extraMeta);
      setAllExtraMetaMap(getAllProductExtraMeta());
      }

      showToast(`"${prodName}" ürün bilgileri ve reçetesi başarıyla kaydedildi.`, 'success');
      if (onRefreshData) onRefreshData();
      handleBackToList();
    } catch (err: any) {
      showToast(err.message || 'Kaydetme işlemi başarısız oldu.', 'error');
      sound.warning();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (prodId: number) => {
    if (confirm('Bu ürünü ve bağlı reçetesini silmek istediğinize emin misiniz?')) {
      sound.beep();
      try {
        await api.deleteProduct(prodId);
        showToast('Ürün ve reçete başarıyla silindi.', 'success');
        if (onRefreshData) onRefreshData();
        handleBackToList();
      } catch (err: any) {
        showToast(err.message || 'Ürün silinemedi.', 'error');
        sound.warning();
      }
    }
  };

  const handleDuplicateProduct = async (p: Product) => {
    sound.beep();
    const tracked = p.track_stock ?? true;
    try {
      await api.createProduct({
        category_id: p.category_id,
        name: `${p.name} (Kopya)`,
        base_price: p.base_price,
        track_stock: tracked,
        ...(tracked ? { stock_quantity: p.stock_quantity ?? 0 } : {}),
        unit: p.unit || 'Adet',
        station: p.station || 'kitchen',
        is_available: true
      });
      showToast(`"${p.name}" kopyalandı.`, 'success');
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      showToast(err.message || 'Ürün kopyalanamadı.', 'error');
      sound.warning();
    }
  };

  const handleToggleAvailability = async (p: Product) => {
    sound.beep();
    try {
      const currentVal = p.is_available ?? true;
      const newStatus = !currentVal;
      await api.updateProduct(p.id, { is_available: newStatus });
      showToast(
        newStatus
          ? `"${p.name}" aktif edildi (Sipariş verilebilir).`
          : `"${p.name}" pasif yapıldı (Sipariş verilemez).`,
        'success'
      );
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      showToast(err.message || 'Ürün durumu güncellenemedi.', 'error');
      sound.warning();
    }
  };

  const handleToggleProductShowInPos = async (p: Product) => {
    sound.beep();
    try {
      const currentVal = p.show_in_pos ?? true;
      const newStatus = !currentVal;
      await api.updateProduct(p.id, { show_in_pos: newStatus });
      showToast(
        newStatus
          ? `"${p.name}" sipariş ekranında gösterilecek.`
          : `"${p.name}" sipariş ekranından gizlendi.`,
        'success'
      );
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      showToast(err.message || 'Ürün görünürlüğü güncellenemedi.', 'error');
      sound.warning();
    }
  };

  const handleToggleCategoryShowInPos = async (cat: Category) => {
    sound.beep();
    try {
      const currentVal = cat.show_in_pos ?? true;
      const nextVal = !currentVal;
      await api.updateCategory(cat.id, { show_in_pos: nextVal });
      showToast(
        nextVal
          ? `"${cat.name}" kategorisi sipariş ekranında gösterilecek.`
          : `"${cat.name}" kategorisi sipariş ekranından gizlendi.`,
        'success'
      );
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      showToast(err.message || 'Kategori güncellenemedi.', 'error');
      sound.warning();
    }
  };

  const handleOpenAddCategory = () => {
    sound.beep();
    setEditingCategory(null);
    setNewCatName('');
    setNewCatShowInPos(true);
    setIsAddCategoryModalOpen(true);
  };

  const handleOpenEditCategory = (cat: Category) => {
    sound.beep();
    setEditingCategory(cat);
    setNewCatName(cat.name);
    setNewCatShowInPos(cat.show_in_pos ?? true);
    setIsAddCategoryModalOpen(true);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    sound.beep();
    try {
      if (editingCategory) {
        await api.updateCategory(editingCategory.id, {
          name: newCatName.trim().toUpperCase(),
          show_in_pos: newCatShowInPos
        });
        showToast('Kategori başarıyla güncellendi.', 'success');
      } else {
        await api.createCategory({
          name: newCatName.trim().toUpperCase(),
          show_in_pos: newCatShowInPos
        });
        showToast('Kategori başarıyla eklendi.', 'success');
      }
      if (onRefreshData) onRefreshData();
      setNewCatName('');
      setEditingCategory(null);
      setIsAddCategoryModalOpen(false);
    } catch (err: any) {
      showToast(err.message || 'Kategori kaydedilemedi.', 'error');
      sound.warning();
    }
  };

  const handleDeleteCategory = async (catId: number, catName: string) => {
    if (confirm(`"${catName}" kategorisini ve bağlı tüm ürünleri silmek istediğinize emin misiniz?`)) {
      sound.beep();
      try {
        await api.deleteCategory(catId);
        showToast(`"${catName}" kategorisi silindi.`, 'success');
        if (onRefreshData) onRefreshData();
      } catch (err: any) {
        showToast(err.message || 'Kategori silinemedi.', 'error');
        sound.warning();
      }
    }
  };

  // Category Drag & Drop Handlers
  const handleCatDragStart = (e: React.DragEvent, catId: number) => {
    setDraggedCatId(catId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(catId));
  };

  const handleCatDragOver = (e: React.DragEvent, catId: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCatId !== catId) {
      setDragOverCatId(catId);
    }
  };

  const handleCatDrop = async (e: React.DragEvent, targetCatId: number) => {
    e.preventDefault();
    const sourceId = draggedCatId;
    setDraggedCatId(null);
    setDragOverCatId(null);
    if (sourceId === null || sourceId === targetCatId) return;

    const oldIndex = orderedCategories.findIndex(c => c.id === sourceId);
    const newIndex = orderedCategories.findIndex(c => c.id === targetCatId);
    if (oldIndex === -1 || newIndex === -1) return;

    const updated = [...orderedCategories];
    const [moved] = updated.splice(oldIndex, 1);
    updated.splice(newIndex, 0, moved);
    setOrderedCategories(updated);
    sound.beep();

    try {
      await api.reorderCategories(updated.map(c => c.id));
      showToast('Kategori sıralaması güncellendi.', 'success');
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      showToast('Kategori sıralaması kaydedilemedi.', 'error');
    }
  };

  const handleCatDragEnd = () => {
    setDraggedCatId(null);
    setDragOverCatId(null);
  };

  // Product Drag & Drop Handlers
  const handleProdDragStart = (e: React.DragEvent, prodId: number) => {
    if (searchQuery.trim()) return;
    setDraggedProdId(prodId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(prodId));
  };

  const handleProdDragOver = (e: React.DragEvent, prodId: number) => {
    if (searchQuery.trim() || draggedProdId === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverProdId !== prodId) {
      setDragOverProdId(prodId);
    }
  };

  const handleProdDrop = async (e: React.DragEvent, targetProdId: number) => {
    e.preventDefault();
    const sourceId = draggedProdId;
    setDraggedProdId(null);
    setDragOverProdId(null);
    if (searchQuery.trim() || sourceId === null || sourceId === targetProdId) return;

    const catObj = orderedCategories.find(c => c.id === activeCatId) || orderedCategories[0];
    if (!catObj || !catObj.products) return;

    const prods = [...catObj.products];
    const oldIndex = prods.findIndex(p => p.id === sourceId);
    const newIndex = prods.findIndex(p => p.id === targetProdId);
    if (oldIndex === -1 || newIndex === -1) return;

    const [moved] = prods.splice(oldIndex, 1);
    prods.splice(newIndex, 0, moved);

    setOrderedCategories(prev =>
      prev.map(c => (c.id === catObj.id ? { ...c, products: prods } : c))
    );
    sound.beep();

    try {
      await api.reorderProducts(prods.map(p => p.id));
      showToast('Ürün sıralaması güncellendi.', 'success');
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      showToast('Ürün sıralaması kaydedilemedi.', 'error');
    }
  };

  const handleProdDragEnd = () => {
    setDraggedProdId(null);
    setDragOverProdId(null);
  };

  // Alphabetical A-Z and Z-A sorting for products
  const handleSortProductsAlphabetically = async (direction: 'az' | 'za') => {
    sound.beep();
    setActiveSortMode(direction);

    const catObj = orderedCategories.find(c => c.id === activeCatId) || orderedCategories[0];
    if (!catObj || !catObj.products || catObj.products.length === 0) return;

    const sortedProds = [...catObj.products].sort((a, b) =>
      direction === 'az'
        ? a.name.localeCompare(b.name, 'tr', { sensitivity: 'base' })
        : b.name.localeCompare(a.name, 'tr', { sensitivity: 'base' })
    );

    setOrderedCategories(prev =>
      prev.map(c => (c.id === catObj.id ? { ...c, products: sortedProds } : c))
    );

    try {
      await api.reorderProducts(sortedProds.map(p => p.id));
      showToast(
        direction === 'az'
          ? `"${catObj.name}" ürünleri A-Z olarak sıralandı ve kaydedildi.`
          : `"${catObj.name}" ürünleri Z-A olarak sıralandı ve kaydedildi.`,
        'success'
      );
      if (onRefreshData) onRefreshData();
    } catch (err: any) {
      showToast('Ürün sıralaması kaydedilemedi.', 'error');
    }
  };

  const currentCategory = orderedCategories.find(c => c.id === activeCatId) || orderedCategories[0];
  const displayedProducts = useMemo(() => {
    if (searchQuery.trim()) {
      const filtered = orderedCategories
        .flatMap(c => (c && c.products) || [])
        .filter(p => p.name.toLowerCase().includes(searchQuery.toLowerCase()));
      if (activeSortMode === 'az') {
        return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'tr', { sensitivity: 'base' }));
      }
      if (activeSortMode === 'za') {
        return [...filtered].sort((a, b) => b.name.localeCompare(a.name, 'tr', { sensitivity: 'base' }));
      }
      return filtered;
    }
    return currentCategory?.products || [];
  }, [orderedCategories, currentCategory, searchQuery, activeSortMode]);

  const isEditingOrCreating = selectedProduct !== null || isCreatingNew;

  return (
    <div className="relative flex-1 flex flex-col h-full min-h-0 bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 select-none overflow-hidden font-sans transition-colors duration-200">
      {/* Toast Notification */}
      {toast && (
        <div className={`absolute top-4 right-4 z-50 p-4 rounded-2xl flex items-center gap-3 text-sm font-bold shadow-2xl transition-all animate-slideDown ${
          toast.type === 'success' 
            ? 'bg-emerald-600/95 text-white border border-emerald-500' 
            : 'bg-rose-600/95 text-white border border-rose-500'
        }`}>
          {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertTriangle className="w-5 h-5 shrink-0" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. DIRECT INLINE SITE VIEW: PRODUCT & RECIPE DETAIL & EDIT (NO MODAL WINDOW) */}
      {/* ========================================================================= */}
      {isEditingOrCreating ? (
        <div className="flex-1 flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 min-h-0 animate-fadeIn">
          {/* Top Sticky Header with Back Button & Actions */}
          <div className="min-h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 shadow-sm shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleBackToList}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Ürün Listesine Dön</span>
              </button>

              <div className="truncate">
                <div className="flex items-center gap-2">
                  <ChefHat className="w-5 h-5 text-brand-600 shrink-0" />
                  <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate">
                    {isCreatingNew ? 'Yeni Ürün & Reçete Oluştur' : prodName || 'Ürün & Reçete Düzenle'}
                  </h2>
                </div>
                <span className="text-[11px] text-slate-400 font-semibold truncate block">
                  Tanımlamalar • Ürün Kartı ve Otomatik Gramaj Düşümlü Reçete (BOM)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selectedProduct && (
                <button
                  type="button"
                  onClick={() => handleDeleteProduct(selectedProduct.id)}
                  className="p-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-brand-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 font-bold text-xs transition cursor-pointer"
                  title="Ürünü Sil"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={handleBackToList}
                className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs transition cursor-pointer"
              >
                Vazgeç
              </button>

              <button
                type="button"
                onClick={handleSaveProductAndRecipe}
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-[#338d35] hover:bg-[#28702a] text-white font-black text-xs shadow-md transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Kaydediliyor...' : 'Kaydet'}</span>
              </button>
            </div>
          </div>

          {/* Main Scrollable Body: 2 Balanced Sections */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-28 space-y-6">
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              
              {/* ================= SECTION 1: ÜRÜN BİLGİLERİ (5 cols) ================= */}
              <div className="xl:col-span-5 bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white uppercase tracking-tight flex items-center gap-2">
                    <Utensils className="w-4 h-4 text-amber-500" />
                    <span>1. Ürün & Satış Bilgileri</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      sound.beep();
                      setProdIsAvailable(prev => !prev);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition flex items-center gap-1.5 cursor-pointer ${
                      prodIsAvailable
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-400 dark:border-emerald-700 shadow-xs'
                        : 'bg-emerald-50 dark:bg-emerald-950/60 text-brand-600 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800'
                    }`}
                    title="Ürünün sipariş durumunu Aktif / Pasif olarak değiştir"
                  >
                    <input
                      type="checkbox"
                      checked={prodIsAvailable}
                      onChange={(e) => setProdIsAvailable(e.target.checked)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-4 h-4 rounded text-emerald-600 accent-emerald-600 cursor-pointer"
                    />
                    <span>{prodIsAvailable ? 'Aktif (Sipariş Verilebilir)' : 'Pasif (Sipariş Verilemez)'}</span>
                  </button>
                </div>

                {/* Sipariş Ekranında Gösterilsin mi? Bilgi ve Seçenek Kartı */}
                <div
                  onClick={() => {
                    sound.beep();
                    setProdShowInPos(prev => !prev);
                  }}
                  className={`p-3 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition ${
                    prodShowInPos
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800/70 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {prodShowInPos ? (
                      <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <div>
                      <div className={`text-xs font-black ${prodShowInPos ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-400'}`}>
                        Sipariş Ekranında Gösterilsin mi?
                      </div>
                      <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        {prodShowInPos
                          ? 'İşaretli: Bu ürün sipariş (POS) ekranında gösterilir.'
                          : 'İşaretli Değil: Bu ürün sipariş (POS) ekranında gizlenir.'}
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prodShowInPos}
                    onChange={(e) => setProdShowInPos(e.target.checked)}
                    onClick={(e) => e.stopPropagation()}
                    className="w-5 h-5 rounded text-emerald-600 accent-emerald-600 cursor-pointer shrink-0"
                  />
                </div>

                {/* Stok Takibi Yapılsın mı? */}
                <div
                  onClick={() => {
                    sound.beep();
                    setProdTrackStock(prev => {
                      const next = !prev;
                      if (!next) setProdAllowNegStock(false);
                      return next;
                    });
                  }}
                  className={`p-3 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition ${
                    prodTrackStock
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800/70 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Layers className={`w-4 h-4 shrink-0 ${prodTrackStock ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                    <div>
                      <div className={`text-xs font-black ${prodTrackStock ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-600 dark:text-slate-400'}`}>
                        Stok Takibi Yapılsın mı?
                      </div>
                      <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        {prodTrackStock
                          ? 'Açık: Stok miktarı girilir, kartta gösterilir ve satışlarda stoktan düşülür.'
                          : 'Kapalı: Stok girilmez, stok bilgisi gösterilmez ve stok kontrolü yapılmaz.'}
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prodTrackStock}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setProdTrackStock(next);
                      if (!next) setProdAllowNegStock(false);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    className="w-5 h-5 rounded text-emerald-600 accent-emerald-600 cursor-pointer shrink-0"
                  />
                </div>

                {/* Eksi (-) Stok Satışına İzin Verilsin mi? (Yalnızca Stok Takibi Açık ve Kg / Gramajlı Ürünlerde) */}
                {prodTrackStock && ['KG', 'GR', 'GRAM', 'KİLO', 'KILO'].includes(prodUnit.trim().toUpperCase()) && (
                  <div
                    onClick={() => {
                      sound.beep();
                      setProdAllowNegStock(prev => !prev);
                    }}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition ${
                      prodAllowNegStock
                        ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800'
                        : 'bg-slate-100 dark:bg-slate-800/70 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle className={`w-4 h-4 shrink-0 ${prodAllowNegStock ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`} />
                      <div>
                        <div className={`text-xs font-black ${prodAllowNegStock ? 'text-rose-800 dark:text-rose-300' : 'text-slate-600 dark:text-slate-400'}`}>
                          - Stok Girilebilsin (Eksi Stok İzni)
                        </div>
                        <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          {prodAllowNegStock
                            ? 'Açık: Stok bittiğinde kırmızı -Kg olarak satışa devam edilebilir.'
                            : 'Kapalı: Stok yetersizse POS ekranında uyarı verilir.'}
                        </div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={prodAllowNegStock}
                      onChange={(e) => setProdAllowNegStock(e.target.checked)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-5 h-5 rounded text-rose-600 accent-rose-600 cursor-pointer shrink-0"
                    />
                  </div>
                )}

                <div className="space-y-3.5 text-xs font-semibold">
                  <div>
                    <label className="text-slate-500 block mb-1">Ürün Adı:</label>
                    <input
                      type="text"
                      value={prodName}
                      onChange={(e) => setProdName(e.target.value)}
                      placeholder="Örn: ADANA KEBAP, AYRAN, KUZU PİRZOLA"
                      required
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-white font-bold text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-500 block mb-1">Kategori:</label>
                      <select
                        value={prodCategoryId}
                        onChange={(e) => setProdCategoryId(Number(e.target.value))}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-white font-bold"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-slate-500 block mb-1">Satış Fiyatı (₺):</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={prodPrice}
                        onChange={(e) => setProdPrice(Number(e.target.value))}
                        required
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 font-mono text-slate-900 dark:text-white font-bold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-500 block mb-1">Stok Birimi:</label>
                      <select
                        value={prodUnit}
                        onChange={(e) => setProdUnit(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-white font-bold"
                      >
                        <option value="Adet">Adet</option>
                        <option value="Kg">Kg</option>
                        <option value="LİTRE">LİTRE</option>
                        <option value="GR">GR</option>
                        <option value="PORSİYON">PORSİYON</option>
                        <option value="Paket">Paket</option>
                        <option value="Tam">Tam</option>
                        <option value="Yarım">Yarım</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-slate-500 block mb-1">Hazırlama İstasyonu (KDS):</label>
                      <select
                        value={prodStation}
                        onChange={(e) => setProdStation(e.target.value as any)}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-white font-bold"
                      >
                        {kitchenGroups.map((kg) => (
                          <option key={kg.id} value={kg.id}>{kg.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className={`grid gap-2.5 ${prodTrackStock ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {prodTrackStock && (
                      <div>
                        <label className="text-slate-500 block mb-1">
                          {recipeItems.length > 0 ? 'Stok (Reçeteden):' : 'Stok:'}
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          value={calculatedBomStock !== null ? calculatedBomStock : prodStock}
                          readOnly={recipeItems.length > 0}
                          title={recipeItems.length > 0 ? 'Reçetesi olan ürünlerde stok miktarı (Kalan Hammadde Stoğu / Kullanılan Malzeme) formülüyle otomatik hesaplanır.' : ''}
                          onChange={(e) => {
                            if (recipeItems.length === 0) {
                              setProdStock(Number(e.target.value));
                            }
                          }}
                          className={`w-full border rounded-xl p-2.5 font-mono ${
                            recipeItems.length > 0
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-black cursor-not-allowed'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white'
                          }`}
                        />
                      </div>
                    )}
                    <div>
                      <label className="text-slate-500 block mb-1">PLU Kodu:</label>
                      <input
                        type="text"
                        value={prodPlu}
                        onChange={(e) => setProdPlu(e.target.value)}
                        placeholder="Örn: 101"
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 block mb-1">KDV Oranı (%):</label>
                      <select
                        value={prodVatRate}
                        onChange={(e) => setProdVatRate(Number(e.target.value))}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 font-mono text-slate-900 dark:text-white font-bold"
                      >
                        <option value={10}>%10</option>
                        <option value={1}>%1</option>
                        <option value={20}>%20</option>
                      </select>
                    </div>
                  </div>

                  {/* Barkod Okuyucu & Satış Tipi Eşleştirme */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-slate-700 dark:text-slate-200 font-black text-xs flex items-center gap-1.5">
                        <ScanBarcode className="w-4 h-4 text-brand-600" />
                        <span>Barkod Okuyucu Ayarı</span>
                      </label>
                      <span className="text-[10px] font-mono font-bold text-slate-400">
                        {normalizeBarcodeDigits(prodBarcode).length}/{prodBarcodeType === 'weight' ? 8 : 13} hane
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleBarcodeTypeSwitch('piece')}
                        className={`px-3 py-2 rounded-xl text-xs font-black border transition cursor-pointer flex flex-col items-start ${
                          prodBarcodeType === 'piece'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-brand-600 text-brand-700 dark:text-emerald-300 shadow-2xs'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span>Adet (13 Hane)</span>
                        <span className="text-[10px] font-semibold opacity-75">Her okutmada +1 artar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleBarcodeTypeSwitch('weight')}
                        className={`px-3 py-2 rounded-xl text-xs font-black border transition cursor-pointer flex flex-col items-start ${
                          prodBarcodeType === 'weight'
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-600 text-blue-700 dark:text-blue-300 shadow-2xs'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span>Gramaj (İlk 8 Hane)</span>
                        <span className="text-[10px] font-semibold opacity-75">8 ürün + 4 gr + 1 kontrol</span>
                      </button>
                    </div>

                    <div>
                      <label className="text-slate-500 text-[11px] block mb-1">
                        {prodBarcodeType === 'weight'
                          ? 'Ürün Barkod Ön Eki (İlk 8 Hane — 13 haneli terazi etiketi okutursanız ilk 8 hane otomatik alınır):'
                          : 'Barkod Numarası (13 Hane — barkod okuyucuyla doğrudan okutabilirsiniz):'}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={prodBarcode}
                        onChange={(e) => handleBarcodeInputChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                          }
                        }}
                        placeholder={prodBarcodeType === 'weight' ? 'Örn: 27000105' : 'Örn: 8690504012345'}
                        className={`w-full bg-white dark:bg-slate-900 border rounded-xl p-2.5 font-mono text-slate-900 dark:text-white font-bold tracking-wider ${
                          barcodeConflict
                            ? 'border-rose-500 focus:border-rose-500'
                            : 'border-slate-300 dark:border-slate-700 focus:border-brand-500'
                        }`}
                      />
                    </div>

                    {weightBarcodeSamplePreview && prodBarcodeType === 'weight' && (
                      <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] font-mono text-blue-800 dark:text-blue-300">
                        Ön Ek: <strong>{prodBarcode}</strong> • Örnek Gramaj: <strong>{weightBarcodeSamplePreview.grams} gr ({weightBarcodeSamplePreview.kg} Kg)</strong>
                        {weightBarcodeSamplePreview.checkDigit ? ` • Kontrol: ${weightBarcodeSamplePreview.checkDigit}` : ''}
                      </div>
                    )}

                    {barcodeConflict && (
                      <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Bu barkod zaten <strong>{barcodeConflict.name}</strong> ürününde kayıtlı!
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-slate-500 block mb-1">Açıklama / Menü Notu:</label>
                    <textarea
                      rows={2}
                      value={prodDescription}
                      onChange={(e) => setProdDescription(e.target.value)}
                      placeholder="Müşteriye veya garsona gösterilecek açıklama..."
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-white resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* ================= SECTION 2: ÜRÜN REÇETESİ (BOM) (7 cols) ================= */}
              <div className="xl:col-span-7 bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white uppercase tracking-tight flex items-center gap-2">
                      <Scale className="w-4 h-4 text-blue-500" />
                      <span>2. Ürün Reçetesi (BOM)</span>
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5 font-medium">
                      Bu ürün satıldığında depodan otomatik düşülecek hammadde ve gramajlar
                    </p>
                  </div>
                  <span className="text-xs font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-xl">
                    {recipeItems.length} Kalem
                  </span>
                </div>

                {/* KPI Metrics: Maliyet, Satış Fiyatı & Eldeki Stok, Kar Marjı */}
                <div className={`grid gap-3 ${prodTrackStock ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
                  <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Toplam Maliyet</span>
                    <span className="text-sm sm:text-base font-black font-mono text-blue-600 dark:text-blue-400">
                      ₺{totalRecipeCost.toFixed(2)}
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Satış Fiyatı</span>
                    <span className="text-sm sm:text-base font-black font-mono text-slate-900 dark:text-white">
                      ₺{Number(prodPrice || 0).toFixed(2)}
                    </span>
                  </div>

                  {prodTrackStock && (
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl">
                      <span className="text-[10px] font-bold text-slate-500 uppercase block">
                        {recipeItems.length > 0 ? 'Stok (Stok / Malzeme)' : 'Stok'}
                      </span>
                      <span className={`text-sm sm:text-base font-black font-mono ${
                        Number((calculatedBomStock !== null ? calculatedBomStock : prodStock) || 0) > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : Number((calculatedBomStock !== null ? calculatedBomStock : prodStock) || 0) === 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}>
                        {Number((calculatedBomStock !== null ? calculatedBomStock : prodStock) || 0).toLocaleString('tr-TR')} {prodUnit || 'Adet'}
                      </span>
                    </div>
                  )}

                  <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Tahmini Brüt Kar</span>
                    <span className={`text-sm sm:text-base font-black font-mono ${
                      profitMargin > 50 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'
                    }`}>
                      %{profitMargin.toFixed(1)}
                    </span>
                  </div>
                </div>

                {/* Recipe Items Table */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 text-[10px] font-extrabold uppercase text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Hammadde Adı</th>
                        <th className="py-2.5 px-2 text-center">Birim Tüketim</th>
                        <th className="py-2.5 px-2 text-right">Birim Fiyat</th>
                        <th className="py-2.5 px-2 text-right">Stok</th>
                        <th className="py-2.5 px-2 text-right">Tutar</th>
                        <th className="py-2.5 px-2 text-center">Sil</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                      {recipeItems.map((item, idx) => {
                        const ingObj = allIngredients.find(i => i.id === item.ingredient_id);
                        const unitCost = ingObj?.cost_per_unit || 0;
                        const currentStock = ingObj?.current_stock ?? item.current_stock ?? 0;
                        const producibleFromRow = item.amount > 0 ? Math.floor((Math.max(0, currentStock) / item.amount) + 1e-9) : 0;
                        const isOutOfStock = currentStock <= 0 || producibleFromRow <= 0;
                        return (
                          <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                            <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                              <div>{item.ingredient_name}</div>
                              {isOutOfStock && (
                                <span className="inline-block mt-0.5 text-[10px] font-extrabold text-brand-600 dark:text-emerald-400">
                                  ⚠️ Stok Bitti! (Güncellenmeli veya Kaldırılmalı)
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  value={item.amount}
                                  onChange={(e) => handleUpdateRecipeRow(idx, 'amount', parseFloat(e.target.value) || 0)}
                                  className="w-16 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-1 text-center font-mono font-bold text-xs"
                                />
                                <span className="text-[10px] text-slate-400 font-mono">{item.unit}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono text-slate-500">
                              ₺{unitCost.toFixed(2)}
                            </td>
                            <td className={`py-2.5 px-2 text-right font-mono font-bold ${
                              isOutOfStock
                                ? 'text-brand-600 dark:text-emerald-400'
                                : ingObj?.is_critical
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}>
                              <div>{Number(currentStock).toLocaleString('tr-TR')} {ingObj?.unit || item.unit}</div>
                              <div className="text-[10px] text-slate-400 font-semibold">
                                ({producibleFromRow} {prodUnit || 'Adet'} çıkar)
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono font-bold text-blue-600 dark:text-blue-400">
                              ₺{Number(item.cost || 0).toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveRecipeItem(idx)}
                                className="p-1 text-slate-400 hover:text-brand-600 rounded transition cursor-pointer"
                                title="Hammaddeyi Reçeteden Çıkar"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}

                      {recipeItems.length === 0 && !loadingRecipe && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-400 text-xs font-semibold">
                            Bu ürün için henüz reçete kalemi eklenmedi. Aşağıdaki formdan hammadde seçip ekleyebilirsiniz.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Form to Add New Ingredient to this Recipe */}
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 block">
                      + Reçeteye Yeni Hammadde Ekle
                    </span>
                    {selectedIngId !== '' && (() => {
                      const selIng = allIngredients.find(i => i.id === Number(selectedIngId));
                      if (!selIng) return null;
                      return (
                        <div className="flex items-center gap-2 text-[11px] font-bold bg-white dark:bg-slate-900 px-3 py-1 rounded-xl border border-slate-200 dark:border-slate-700">
                          <span className="text-slate-600 dark:text-slate-300">
                            Birim Fiyat: <strong className="font-mono text-slate-900 dark:text-white">₺{(selIng.cost_per_unit || 0).toFixed(2)} / {selIng.unit}</strong>
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">•</span>
                          <span className={selIng.current_stock <= 0 ? 'text-brand-600' : 'text-emerald-600 dark:text-emerald-400'}>
                            Stok: <strong className="font-mono">{Number(selIng.current_stock ?? 0).toLocaleString('tr-TR')} {selIng.unit}</strong>
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-7">
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Hammadde Seçin (Fiyat & Stok):</label>
                      <select
                        value={selectedIngId}
                        onChange={(e) => setSelectedIngId(e.target.value ? Number(e.target.value) : '')}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-xs text-slate-900 dark:text-white font-bold"
                      >
                        <option value="">Hammadde seçiniz...</option>
                        {allIngredients.map((ing) => (
                          <option key={ing.id} value={ing.id}>
                            {ing.name} ({ing.unit}) - ₺{(ing.cost_per_unit || 0).toFixed(2)} | Stok: {Number(ing.current_stock ?? 0).toLocaleString('tr-TR')} {ing.unit}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Miktar:</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        value={newIngAmount}
                        onChange={(e) => setNewIngAmount(e.target.value ? parseFloat(e.target.value) : '')}
                        placeholder="Örn: 180"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-2 text-xs text-slate-900 dark:text-white font-mono font-bold"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleAddIngredientToRecipe}
                        className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs shadow transition cursor-pointer flex items-center justify-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Ekle</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bottom Save Bar */}
                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleBackToList}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs cursor-pointer"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveProductAndRecipe}
                    disabled={saving || loadingRecipe}
                    className="px-6 py-2.5 rounded-xl bg-[#338d35] hover:bg-[#28702a] text-white font-black text-xs shadow-md transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'Kaydediliyor...' : 'Tüm Değişiklikleri Kaydet'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ========================================================================= */
        /* 2. DEFAULT VIEW: CATEGORY SIDEBAR + PRODUCT CARDS GRID                    */
        /* ========================================================================= */
        <div className="flex-1 flex flex-col md:flex-row h-full min-h-0 overflow-hidden">
          {/* Left Sidebar: Categories List */}
          <div className="w-full md:w-80 bg-white dark:bg-slate-900 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-sm z-10 shrink-0">
            <div className="p-2.5 sm:p-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                onClick={handleOpenAddCategory}
                className="w-full py-2 sm:py-2.5 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-brand-600 dark:text-emerald-400 font-extrabold text-xs border border-emerald-200 dark:border-emerald-900/60 flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Kategori Ekle ({categories.length})</span>
              </button>
            </div>

            <div className="flex md:flex-col md:flex-1 overflow-x-auto md:overflow-y-auto p-2 gap-1.5 md:gap-0 md:space-y-1 no-scrollbar">
              {orderedCategories.map((cat) => {
                const isActive = cat.id === activeCatId;
                const catShowInPos = cat.show_in_pos ?? true;
                const isDragging = draggedCatId === cat.id;
                const isDragOver = dragOverCatId === cat.id && draggedCatId !== cat.id;
                return (
                  <div
                    key={cat.id}
                    draggable
                    onDragStart={(e) => handleCatDragStart(e, cat.id)}
                    onDragOver={(e) => handleCatDragOver(e, cat.id)}
                    onDrop={(e) => handleCatDrop(e, cat.id)}
                    onDragEnd={handleCatDragEnd}
                    onClick={() => { sound.beep(); setActiveCatId(cat.id); }}
                    className={`p-2 sm:p-2.5 rounded-xl cursor-grab active:cursor-grabbing transition flex items-center justify-between gap-1.5 text-xs font-bold shrink-0 ${
                      isDragging ? 'opacity-40 scale-95' : ''
                    } ${
                      isDragOver ? 'ring-2 ring-brand-500 bg-emerald-50 dark:bg-emerald-950/40' : ''
                    } ${
                      isActive
                        ? 'bg-slate-200 text-slate-950 dark:bg-slate-800 dark:text-white border-b-2 md:border-b-0 md:border-l-4 border-brand-600 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900'
                    }`}
                    title="Sıralamayı değiştirmek için sürükleyip bırakın"
                  >
                    <div className="flex items-center gap-1.5 truncate min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0 cursor-grab" />
                      <span className={`uppercase truncate ${!catShowInPos ? 'line-through opacity-60' : ''}`}>
                        {cat.name}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">({cat.products?.length || 0})</span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleCategoryShowInPos(cat);
                        }}
                        className={`px-1.5 py-0.5 rounded-lg text-[10px] font-extrabold border flex items-center gap-1 transition cursor-pointer ${
                          catShowInPos
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-300 dark:border-slate-700'
                        }`}
                        title="Sipariş Ekranında Gösterilsin mi?"
                      >
                        {catShowInPos ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span className="hidden sm:inline">{catShowInPos ? 'Göster' : 'Gizli'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenEditCategory(cat);
                        }}
                        className="p-1 text-slate-400 hover:text-blue-500 rounded transition shrink-0 cursor-pointer"
                        title="Kategoriyi Düzenle"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCategory(cat.id, cat.name);
                        }}
                        className="p-1 text-slate-400 hover:text-brand-500 rounded transition shrink-0 cursor-pointer"
                        title="Kategoriyi Sil"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Content: Products Grid & Search Toolbar */}
          <div className="flex-1 flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 min-h-0">
            <div className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 flex items-center justify-between gap-2.5 sm:gap-4 shadow-sm shrink-0">
              <div className="flex items-center gap-2 sm:gap-3 flex-1 max-w-2xl">
                <span className="hidden sm:inline text-xs font-black uppercase text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  {searchQuery.trim() ? 'Arama Sonuçları' : currentCategory?.name}
                </span>
                {!searchQuery.trim() && currentCategory && (
                  <button
                    type="button"
                    onClick={() => handleToggleCategoryShowInPos(currentCategory)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold border flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
                      (currentCategory.show_in_pos ?? true)
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-300 dark:border-slate-700'
                    }`}
                    title="Bu kategorinin sipariş ekranında gösterilip gösterilmeyeceğini değiştir"
                  >
                    <input
                      type="checkbox"
                      checked={currentCategory.show_in_pos ?? true}
                      onChange={() => {}}
                      className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer"
                    />
                    <span className="hidden md:inline">Kategori Sipariş Ekranında Gösterilsin</span>
                  </button>
                )}
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tüm ürünlerde ara..."
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-brand-500"
                  />
                </div>

                {/* A-Z ve Z-A Sıralama Butonları */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSortProductsAlphabetically('az')}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold border flex items-center gap-1 transition cursor-pointer ${
                      activeSortMode === 'az'
                        ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
                        : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                    title="Ürünleri A'dan Z'ye Sırala"
                  >
                    <ArrowDownAZ className="w-3.5 h-3.5" />
                    <span>A-Z</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSortProductsAlphabetically('za')}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold border flex items-center gap-1 transition cursor-pointer ${
                      activeSortMode === 'za'
                        ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
                        : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                    title="Ürünleri Z'den A'ya Sırala"
                  >
                    <ArrowUpZA className="w-3.5 h-3.5" />
                    <span>Z-A</span>
                  </button>
                </div>
              </div>

              <button
                onClick={handleStartCreateNew}
                className="px-3 sm:px-4 py-2 rounded-xl bg-[#338d35] hover:bg-[#28702a] text-white font-black text-xs shadow-md transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Yeni Ürün & Reçete Ekle</span>
              </button>
            </div>

            {/* Products Cards Grid */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-6 pb-28 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 content-start">
              {displayedProducts.map((p) => {
                const isActiveOrderable = p.is_available ?? true;
                const showInPos = p.show_in_pos ?? true;
                const isProdDragging = draggedProdId === p.id;
                const isProdDragOver = dragOverProdId === p.id && draggedProdId !== p.id;
                return (
                <div
                  key={p.id}
                  draggable={!searchQuery.trim()}
                  onDragStart={(e) => handleProdDragStart(e, p.id)}
                  onDragOver={(e) => handleProdDragOver(e, p.id)}
                  onDrop={(e) => handleProdDrop(e, p.id)}
                  onDragEnd={handleProdDragEnd}
                  onClick={() => handleSelectProduct(p)}
                  className={`h-36 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-brand-600 rounded-2xl p-4 flex flex-col justify-between shadow-sm hover:shadow-md transition relative group ${
                    !searchQuery.trim() ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                  } ${isProdDragging ? 'opacity-40 scale-95' : ''} ${
                    isProdDragOver ? 'ring-2 ring-brand-500 bg-emerald-50/40 dark:bg-emerald-950/30' : ''
                  }`}
                  title={!searchQuery.trim() ? 'Sıralamayı değiştirmek için sürükleyip bırakın veya düzenlemek için tıklayın' : ''}
                >
                  {/* Card Top: Availability Status & Action Icons */}
                  <div className="flex items-center justify-between text-xs gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      {!searchQuery.trim() && (
                        <GripVertical className="w-3.5 h-3.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0 cursor-grab" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleAvailability(p);
                        }}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black transition cursor-pointer flex items-center gap-1 shrink-0 ${
                          isActiveOrderable
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-brand-600 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100'
                        }`}
                        title="Aktif / Pasif Durumunu Değiştir"
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${isActiveOrderable ? 'bg-emerald-500' : 'bg-brand-500'}`} />
                        <span>{isActiveOrderable ? 'Aktif' : 'Pasif'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleProductShowInPos(p);
                        }}
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-black transition cursor-pointer flex items-center gap-1 truncate ${
                          showInPos
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 border border-blue-300 dark:border-blue-800 hover:bg-blue-100'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-300 dark:border-slate-700 hover:bg-slate-200'
                        }`}
                        title="Sipariş Ekranında Gösterilsin mi?"
                      >
                        {showInPos ? <Eye className="w-3 h-3 shrink-0" /> : <EyeOff className="w-3 h-3 shrink-0" />}
                        <span className="truncate">{showInPos ? 'Göster' : 'Gizli'}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-slate-400">
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectProduct(p);
                        }}
                        className="p-1 hover:text-blue-500 transition cursor-pointer" 
                        title="Reçete & Ürün Bilgilerini Düzenle"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicateProduct(p);
                        }}
                        className="p-1 hover:text-emerald-500 transition cursor-pointer" 
                        title="Kopyala"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteProduct(p.id);
                        }}
                        className="p-1 hover:text-brand-600 transition cursor-pointer" 
                        title="Sil"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Card Center: Product Name & Station */}
                  <div className="text-center my-auto">
                    <h4 className="font-black text-sm text-slate-900 dark:text-white uppercase tracking-tight line-clamp-1 group-hover:text-brand-600 transition">
                      {p.name}
                    </h4>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {p.station === 'bar' ? 'Bar / İçecek' : p.station === 'grill' ? 'Izgara / Kebap' : 'Mutfak'} • {p.unit || 'Adet'}
                    </span>
                    {p.barcode && (
                      <div className="mt-1 flex items-center justify-center">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold border ${
                            getEffectiveBarcodeType(p) === 'weight'
                              ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                              : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          }`}
                        >
                          <ScanBarcode className="w-3 h-3 shrink-0" />
                          <span>{p.barcode}</span>
                          <span className="opacity-75">
                            ({getEffectiveBarcodeType(p) === 'weight' ? 'Gr' : 'Adet'})
                          </span>
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Card Bottom: Price (Left) + Real Stock (Right) */}
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-black text-slate-900 dark:text-white">
                        ₺{p.base_price.toFixed(2)}
                      </span>
                      {p.has_recipe && p.recipe_items && p.recipe_items.length > 0 ? (
                        <span
                          className="px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] font-black"
                          title={p.recipe_items.map(ri => `${ri.ingredient_name}: ${ri.amount} ${ri.unit}`).join(', ')}
                        >
                          BOM: {p.recipe_items.length} Kalem
                        </span>
                      ) : null}
                    </div>
                    {p.track_stock !== false && (
                      <span
                        className={`text-[11px] font-bold font-mono ${
                          (p.stock_quantity ?? 0) < 0
                            ? 'text-rose-600 dark:text-rose-400 font-black'
                            : (p.stock_quantity ?? 0) === 0
                              ? 'text-amber-600 dark:text-amber-400 font-black'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {p.stock_quantity !== null && p.stock_quantity !== undefined
                          ? `Stok: ${Number(Number(p.stock_quantity).toFixed(3))} ${p.unit || 'Adet'}`
                          : 'Stok: 0'}
                      </span>
                    )}
                  </div>
                </div>
                );
              })}

              {displayedProducts.length === 0 && (
                <div className="col-span-full py-16 text-center text-slate-400 text-xs font-semibold">
                  Bu kategoride ürün bulunamadı veya arama kriterine uygun sonuç yok.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lightweight Category Add / Edit Modal */}
      {isAddCategoryModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 select-none animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-4 text-slate-900 dark:text-slate-100">
            <h3 className="text-base font-black">
              {editingCategory ? 'Kategori Düzenle' : 'Yeni Kategori Ekle'}
            </h3>
            <form onSubmit={handleAddCategory} className="space-y-3.5 text-xs font-semibold">
              <div>
                <label className="text-slate-500 block mb-1">Kategori Adı:</label>
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Örn: FIRIN ÜRÜNLERİ"
                  required
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-2.5 text-slate-900 dark:text-white uppercase font-bold"
                />
              </div>

              <div
                onClick={() => {
                  sound.beep();
                  setNewCatShowInPos(prev => !prev);
                }}
                className={`p-3 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition ${
                  newCatShowInPos
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2">
                  {newCatShowInPos ? (
                    <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">
                      Sipariş Ekranında Gösterilsin
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {newCatShowInPos ? 'Sipariş ekranında görünür' : 'Sipariş ekranında gizlenir'}
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={newCatShowInPos}
                  onChange={(e) => setNewCatShowInPos(e.target.checked)}
                  onClick={(e) => e.stopPropagation()}
                  className="w-4 h-4 rounded accent-emerald-600 cursor-pointer"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingCategory(null);
                    setIsAddCategoryModalOpen(false);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-black shadow cursor-pointer"
                >
                  {editingCategory ? 'Kaydet' : 'Ekle'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
