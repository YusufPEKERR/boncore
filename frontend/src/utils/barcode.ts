import { Product } from '../types';

export type BarcodeType = 'piece' | 'weight';

export interface WeightBarcodePreview {
  prefix8: string;
  sampleGrams?: number;
  sampleKg?: number;
  sampleCheckDigit?: string;
}

export type BarcodeMatchResult =
  | {
      ok: true;
      mode: 'piece';
      product: Product;
      quantity: 1;
      rawCode: string;
    }
  | {
      ok: true;
      mode: 'weight';
      product: Product;
      quantity: number; // Kilogram (3 ondalık, örn. 0.450)
      grams: number; // Gram (tam sayı, örn. 450)
      prefix8: string;
      checkDigit?: string;
      rawCode: string;
    }
  | {
      ok: false;
      reason: 'invalid_format' | 'invalid_weight' | 'not_found';
      rawCode: string;
      product?: Product;
      message: string;
    };

export function normalizeBarcodeDigits(raw?: string | null): string {
  return String(raw || '').replace(/\D/g, '');
}

export function getEffectiveBarcodeType(product?: Pick<Product, 'barcode_type' | 'unit'> | null): BarcodeType {
  if (!product) return 'piece';
  if (product.barcode_type === 'weight') return 'weight';
  if (product.barcode_type === 'piece') return 'piece';
  const u = (product.unit || '').trim().toUpperCase();
  if (u === 'KG' || u === 'GR' || u === 'GRAM' || u === 'KİLO' || u === 'KILO') {
    return 'weight';
  }
  return 'piece';
}

export function extractWeightBarcodePrefix(raw?: string | null): WeightBarcodePreview {
  const digits = normalizeBarcodeDigits(raw);
  const prefix8 = digits.slice(0, 8);
  if (digits.length === 13 || digits.length === 12) {
    const grams = parseInt(digits.slice(8, 12), 10);
    if (!isNaN(grams)) {
      return {
        prefix8,
        sampleGrams: grams,
        sampleKg: Number((grams / 1000).toFixed(3)),
        sampleCheckDigit: digits.length === 13 ? digits[12] : undefined,
      };
    }
  }
  return { prefix8 };
}

/**
 * Barkod okuyucudan gelen ham kodu ürün listesiyle eşleştirir.
 * - Adet ('piece'): 13 hane (veya tam eşleşen barkod) -> quantity = 1
 * - Gramaj ('weight'): İlk 8 hane ürün ön eki + sonraki 4 hane gram + son 1 hane EAN-13 kontrol hanesi (yoksayılır).
 *   (Kontrol hanesini kesen 12 haneli okuyucular da desteklenir: 8 + 4.)
 */
export function parseAndMatchBarcode(rawCode: string, products: Product[]): BarcodeMatchResult {
  const trimmed = String(rawCode || '').trim();
  const digits = normalizeBarcodeDigits(trimmed);

  if (!digits || digits.length < 8) {
    return {
      ok: false,
      reason: 'invalid_format',
      rawCode: digits || trimmed,
      message: `Geçersiz barkod: "${trimmed}"`,
    };
  }

  // 1. Öncelik: Adetli ('piece') ürünlerde tam eşleşme (13 hane birebir)
  const exactPieceMatch = products.find((p) => {
    if (!p || !p.barcode) return false;
    if (getEffectiveBarcodeType(p) !== 'piece') return false;
    const pDigits = normalizeBarcodeDigits(p.barcode);
    if (pDigits) {
      return pDigits === digits;
    }
    return p.barcode.trim().toLowerCase() === trimmed.toLowerCase();
  });

  if (exactPieceMatch) {
    return {
      ok: true,
      mode: 'piece',
      product: exactPieceMatch,
      quantity: 1,
      rawCode: digits,
    };
  }

  // 2. Öncelik: Gramajlı ('weight') ürünlerde ilk 8 hane ürün + 9-12. hane gram (+ 13. hane check digit)
  if (digits.length === 13 || digits.length === 12) {
    const prefix8 = digits.slice(0, 8);
    const weightMatch = products.find((p) => {
      if (!p || !p.barcode) return false;
      if (getEffectiveBarcodeType(p) !== 'weight') return false;
      const pDigits = normalizeBarcodeDigits(p.barcode);
      return pDigits.length >= 8 && pDigits.slice(0, 8) === prefix8;
    });

    if (weightMatch) {
      const gramSlice = digits.slice(8, 12);
      const grams = parseInt(gramSlice, 10);
      if (isNaN(grams) || grams <= 0) {
        return {
          ok: false,
          reason: 'invalid_weight',
          rawCode: digits,
          product: weightMatch,
          message: `"${weightMatch.name}" için barkod gramajı geçersiz (${gramSlice} gr).`,
        };
      }
      const quantityKg = Number((grams / 1000).toFixed(3));
      return {
        ok: true,
        mode: 'weight',
        product: weightMatch,
        quantity: quantityKg,
        grams,
        prefix8,
        checkDigit: digits.length === 13 ? digits[12] : undefined,
        rawCode: digits,
      };
    }
  }

  return {
    ok: false,
    reason: 'not_found',
    rawCode: digits,
    message: `Eşleşen ürün barkodu bulunamadı: ${digits}`,
  };
}

/**
 * Menü/Ürünler ekranında başka bir ürünle aynı barkod / 8 haneli ön ek çakışması olup olmadığını kontrol eder.
 */
export function findConflictingBarcodeProduct(
  rawBarcode: string,
  barcodeType: BarcodeType,
  products: Product[],
  excludeProductId?: number
): Product | null {
  const digits = normalizeBarcodeDigits(rawBarcode);
  if (!digits) return null;

  if (barcodeType === 'weight') {
    if (digits.length < 8) return null;
    const prefix8 = digits.slice(0, 8);
    return (
      products.find((p) => {
        if (!p || p.id === excludeProductId || !p.barcode) return false;
        if (getEffectiveBarcodeType(p) !== 'weight') return false;
        const pDigits = normalizeBarcodeDigits(p.barcode);
        return pDigits.length >= 8 && pDigits.slice(0, 8) === prefix8;
      }) || null
    );
  }

  return (
    products.find((p) => {
      if (!p || p.id === excludeProductId || !p.barcode) return false;
      if (getEffectiveBarcodeType(p) !== 'piece') return false;
      return normalizeBarcodeDigits(p.barcode) === digits;
    }) || null
  );
}
