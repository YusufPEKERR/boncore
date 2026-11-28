import { localHardware } from '../services/localHardware';

/**
 * Termal Fiş & Rapor Yazdırma Yardımcısı (80mm / 58mm)
 * Sayfadaki gereksiz tüm menü, buton ve navigasyonları engelleyip
 * YALNIZCA ilgili rapor veya adisyon fişini yazdırır.
 * Hedef yazıcının yapılandırılmış genişliğine göre (80mm / 58mm) otomatik boyutlanır.
 */
export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const printThermalSlipById = (
  elementId: string,
  title: string = 'Rapor',
  targetPrinterOrWidth?: string | number | '80mm' | '58mm'
) => {
  const sourceEl = document.getElementById(elementId);
  if (!sourceEl) {
    console.error(`Yazdırılacak element bulunamadı: #${elementId}`);
    return;
  }

  // Genişliği hedef yazıcıdan veya varsayılan adisyon yazıcısından belirle
  let resolvedWidth: '80mm' | '58mm' = '80mm';
  if (typeof targetPrinterOrWidth === 'string' && (targetPrinterOrWidth === '80mm' || targetPrinterOrWidth === '58mm')) {
    resolvedWidth = targetPrinterOrWidth;
  } else if (typeof targetPrinterOrWidth === 'number') {
    resolvedWidth = targetPrinterOrWidth <= 34 ? '58mm' : '80mm';
  } else if (typeof targetPrinterOrWidth === 'string' && targetPrinterOrWidth) {
    resolvedWidth = localHardware.getPrinterPaperWidth(targetPrinterOrWidth);
  } else {
    resolvedWidth = localHardware.getPrinterPaperWidth();
  }

  const pageSize = resolvedWidth === '58mm' ? '58mm auto' : '80mm auto';
  const bodyWidth = resolvedWidth === '58mm' ? '48mm' : '72mm';
  const maxWidth = resolvedWidth === '58mm' ? '58mm' : '80mm';
  const fontSize = resolvedWidth === '58mm' ? '10px' : '11px';
  const padding = resolvedWidth === '58mm' ? '4px 6px' : '8px 10px';

  // Offscreen iframe oluştur (0x0 + visibility:hidden bazı tarayıcılarda boş sayfa üretebilir)
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = maxWidth;
  iframe.style.height = '800px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  // HTML içeriğini al ve renkleri siyah-beyaz termal formata çevir
  const content = sourceEl.innerHTML;

  doc.open();
  doc.write(`
    <!DOCTYPE html>
    <html lang="tr">
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(title)}</title>
        <style>
          @page {
            size: ${pageSize};
            margin: 0mm;
          }
          * {
            box-sizing: border-box;
            background: transparent !important;
            color: #000000 !important;
            text-shadow: none !important;
            filter: none !important;
          }
          body {
            margin: 0;
            padding: ${padding};
            width: ${bodyWidth};
            max-width: ${maxWidth};
            font-family: 'Courier New', Courier, Consolas, Monaco, monospace;
            font-size: ${fontSize};
            line-height: 1.35;
            color: #000000;
            background: #ffffff;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .no-print, button, svg {
            display: none !important;
          }
          .space-y-1 > * + * { margin-top: 4px; }
          .text-center { text-align: center; }
          .text-right { text-align: right; }
          .font-bold { font-weight: bold; }
          .font-semibold { font-weight: 600; }
          .font-black { font-weight: 900; }
          .font-mono, .font-thermal { font-family: 'Courier New', Courier, Consolas, Monaco, monospace; }
          .text-xs { font-size: ${fontSize}; }
          .text-sm { font-size: ${resolvedWidth === '58mm' ? '11px' : '12px'}; }
          .text-\\[11px\\] { font-size: ${resolvedWidth === '58mm' ? '10px' : '11px'}; }
          .text-\\[10px\\] { font-size: ${resolvedWidth === '58mm' ? '9px' : '10px'}; }
          .text-\\[9px\\] { font-size: 9px; }
          .tracking-widest { letter-spacing: 0.06em; }
          .tracking-wider { letter-spacing: 0.04em; }
          .py-1 { padding-top: 3px; padding-bottom: 3px; }
          .py-0\\.5 { padding-top: 2px; padding-bottom: 2px; }
          .pt-0\\.5 { padding-top: 2px; }
          .pt-1 { padding-top: 4px; }
          .pt-2 { padding-top: 6px; }
          .pb-2 { padding-bottom: 6px; }
          .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .max-w-\\[180px\\] { max-width: ${resolvedWidth === '58mm' ? '110px' : '165px'}; }
          .flex {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 6px;
          }
          .justify-between { justify-content: space-between; }
          .border-t { border-top: 1px dashed #000000; }
          .border-b { border-bottom: 1px dashed #000000; }
          .border-y { border-top: 1px dashed #000000; border-bottom: 1px dashed #000000; }
          .border-b, .border-t, .border-y, .border-dashed {
            border-color: #000000 !important;
          }
          hr {
            border: none;
            border-top: 1px dashed #000000;
            margin: 6px 0;
          }
        </style>
      </head>
      <body>
        ${content}
      </body>
    </html>
  `);
  doc.close();

  // Yazdırmayı tetikle
  iframe.contentWindow?.focus();
  setTimeout(() => {
    try {
      iframe.contentWindow?.print();
    } catch (e) {
      console.warn('Iframe print failed, falling back to window.print', e);
      document.body.classList.add('thermal-print-mode');
      let overrideStyle = document.getElementById('boncore-thermal-print-page-override') as HTMLStyleElement | null;
      if (!overrideStyle) {
        overrideStyle = document.createElement('style');
        overrideStyle.id = 'boncore-thermal-print-page-override';
        document.head.appendChild(overrideStyle);
      }
      overrideStyle.textContent = `@page { size: ${pageSize}; margin: 0; }`;
      const cleanup = () => {
        document.body.classList.remove('thermal-print-mode');
        document.getElementById('boncore-thermal-print-page-override')?.remove();
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      setTimeout(cleanup, 60000);
      window.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }
  }, 300);
};

/**
 * Standart A4 Rapor Yazdırma Yardımcısı
 * Sayfanın @page boyutunu (Dikey veya Yatay A4) ayarlar ve yalnızca rapor içeriğini yazdırır.
 */
export const printA4Report = (options?: { landscape?: boolean; title?: string }) => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const landscape = Boolean(options?.landscape);
  const originalTitle = document.title;
  if (options?.title) {
    document.title = options.title;
  }

  document.body.classList.remove('qr-print-mode', 'thermal-print-mode');

  let overrideStyle = document.getElementById('boncore-report-print-page-override') as HTMLStyleElement | null;
  if (!overrideStyle) {
    overrideStyle = document.createElement('style');
    overrideStyle.id = 'boncore-report-print-page-override';
    document.head.appendChild(overrideStyle);
  }
  overrideStyle.textContent = `@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: ${landscape ? '8mm' : '10mm'}; }`;

  const cleanup = () => {
    document.getElementById('boncore-report-print-page-override')?.remove();
    if (options?.title) {
      document.title = originalTitle;
    }
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(cleanup, 60000);

  requestAnimationFrame(() => {
    window.print();
  });
};
