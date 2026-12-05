import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

let tmpDir;
let barcodeMod;

describe('BonCore Barcode Parser & Matcher', () => {
  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boncore-barcode-test-'));
    const outfile = path.join(tmpDir, 'barcode.mjs');
    await esbuild.build({
      entryPoints: [path.resolve(process.cwd(), 'src/utils/barcode.ts')],
      bundle: true,
      format: 'esm',
      platform: 'neutral',
      outfile,
      logLevel: 'silent',
    });
    barcodeMod = await import(pathToFileURL(outfile).href);
  });

  after(() => {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const sampleProducts = [
    {
      id: 1,
      category_id: 1,
      name: 'Coca Cola 330ml',
      base_price: 55,
      barcode: '8690504012345',
      barcode_type: 'piece',
      station: 'bar',
      is_available: true,
      unit: 'Adet',
    },
    {
      id: 2,
      category_id: 2,
      name: 'Kuzu Pirzola',
      base_price: 980,
      barcode: '27000105',
      barcode_type: 'weight',
      station: 'grill',
      is_available: true,
      unit: 'Kg',
    },
    {
      id: 3,
      category_id: 2,
      name: 'Dana Antrikot',
      base_price: 1100,
      barcode: '27000209',
      barcode_type: 'weight',
      station: 'grill',
      is_available: true,
      unit: 'Kg',
    },
  ];

  test('matches 13-digit piece barcode exactly with quantity 1', () => {
    const res = barcodeMod.parseAndMatchBarcode('8690504012345', sampleProducts);
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'piece');
    assert.equal(res.product.id, 1);
    assert.equal(res.quantity, 1);
  });

  test('matches 13-digit weight barcode (8 prefix + 4 grams + 1 check digit)', () => {
    const res = barcodeMod.parseAndMatchBarcode('2700010504507', sampleProducts);
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'weight');
    assert.equal(res.product.id, 2);
    assert.equal(res.prefix8, '27000105');
    assert.equal(res.grams, 450);
    assert.equal(res.quantity, 0.45);
    assert.equal(res.checkDigit, '7');
  });

  test('matches multi-kilogram 13-digit weight barcode accurately', () => {
    const res = barcodeMod.parseAndMatchBarcode('2700020912504', sampleProducts);
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'weight');
    assert.equal(res.product.id, 3);
    assert.equal(res.grams, 1250);
    assert.equal(res.quantity, 1.25);
    assert.equal(res.checkDigit, '4');
  });

  test('supports 12-digit check-digit-stripped weight barcode (8 prefix + 4 grams)', () => {
    const res = barcodeMod.parseAndMatchBarcode('270001050520', sampleProducts);
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'weight');
    assert.equal(res.grams, 520);
    assert.equal(res.quantity, 0.52);
    assert.equal(res.checkDigit, undefined);
  });

  test('rejects 0000 gram weight barcode', () => {
    const res = barcodeMod.parseAndMatchBarcode('2700010500009', sampleProducts);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'invalid_weight');
    assert.equal(res.product.id, 2);
  });

  test('returns not_found for unknown barcode', () => {
    const res = barcodeMod.parseAndMatchBarcode('8699999999999', sampleProducts);
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'not_found');
  });

  test('extractWeightBarcodePrefix auto-extracts first 8 digits and sample preview from 13-digit label', () => {
    const preview = barcodeMod.extractWeightBarcodePrefix('2700010504507');
    assert.equal(preview.prefix8, '27000105');
    assert.equal(preview.sampleGrams, 450);
    assert.equal(preview.sampleKg, 0.45);
    assert.equal(preview.sampleCheckDigit, '7');
  });

  test('detects conflicting barcodes on other products', () => {
    const pieceConflict = barcodeMod.findConflictingBarcodeProduct('8690504012345', 'piece', sampleProducts, 99);
    assert.equal(pieceConflict?.id, 1);

    const sameProdNoConflict = barcodeMod.findConflictingBarcodeProduct('8690504012345', 'piece', sampleProducts, 1);
    assert.equal(sameProdNoConflict, null);

    const weightConflict = barcodeMod.findConflictingBarcodeProduct('2700010504507', 'weight', sampleProducts, 99);
    assert.equal(weightConflict?.id, 2);
  });
});
