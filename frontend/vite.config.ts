import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:8000';
const wsTarget = apiTarget.replace(/^http/i, 'ws');

/**
 * Rewrites `import { X, Y as Z } from 'lucide-react'` in app source files
 * directly to individual icon ESM files so Rollup does not parse all 1,560+
 * lucide-react icon modules on every production build.
 */
function lucideDirectImportPlugin(): Plugin {
  const iconExportMap = new Map<string, string>();
  let loaded = false;

  const loadMap = () => {
    if (loaded) return;
    loaded = true;
    const entryPath = path.resolve(__dirname, 'node_modules/lucide-react/dist/esm/lucide-react.js');
    if (!fs.existsSync(entryPath)) return;
    const src = fs.readFileSync(entryPath, 'utf8');
    const lineRe = /^export\s*\{([^}]+)\}\s*from\s*'(\.[^']+)'\s*;/gm;
    let m: RegExpExecArray | null;
    while ((m = lineRe.exec(src)) !== null) {
      const exportsList = m[1];
      const relTarget = m[2].replace(/^\.\//, '');
      const fullSpec = path.resolve(__dirname, 'node_modules/lucide-react/dist/esm', relTarget).replace(/\\/g, '/');
      for (const part of exportsList.split(',')) {
        const asMatch = part.trim().match(/^default\s+as\s+([A-Za-z0-9_$]+)$/);
        if (asMatch) {
          iconExportMap.set(asMatch[1], fullSpec);
        }
      }
    }
  };

  return {
    name: 'boncore-lucide-direct-import',
    enforce: 'pre',
    buildStart() {
      loadMap();
    },
    transform(code, id) {
      if (!code.includes('lucide-react') || id.includes('node_modules')) return null;
      if (!/\.(tsx?|jsx?)$/.test(id)) return null;
      loadMap();
      if (iconExportMap.size === 0) return null;

      let changed = false;
      const out = code.replace(
        /import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"]\s*;?/g,
        (fullMatch, specifiers: string) => {
          const directLines: string[] = [];
          const fallbackSpecs: string[] = [];
          for (const rawSpec of specifiers.split(',')) {
            const spec = rawSpec.trim();
            if (!spec) continue;
            if (spec.startsWith('type ')) {
              fallbackSpecs.push(spec);
              continue;
            }
            const parts = spec.split(/\s+as\s+/);
            const imported = parts[0].trim();
            const local = (parts[1] || parts[0]).trim();
            const target = iconExportMap.get(imported);
            if (target) {
              directLines.push(`import ${local} from '${target}';`);
            } else {
              fallbackSpecs.push(spec);
            }
          }
          if (directLines.length === 0) return fullMatch;
          changed = true;
          if (fallbackSpecs.length > 0) {
            directLines.push(`import { ${fallbackSpecs.join(', ')} } from 'lucide-react';`);
          }
          return directLines.join('\n');
        }
      );

      return changed ? { code: out, map: null } : null;
    }
  };
}

const sharedProxy = {
  '/api': {
    target: apiTarget,
    changeOrigin: true,
    xfwd: true,
    configure: (proxy: any) => {
      proxy.on('error', (err: any, _req: any, _res: any) => {
        console.warn('[vite proxy /api]', err?.message || err);
      });
    }
  },
  '/ws': {
    target: wsTarget,
    ws: true,
    xfwd: true,
    configure: (proxy: any) => {
      proxy.on('error', (err: any, _req: any, _res: any) => {
        console.warn('[vite proxy /ws]', err?.message || err);
      });
    }
  }
}

export default defineConfig({
  plugins: [
    lucideDirectImportPlugin(),
    react(),
  ],
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('/react/') || id.includes('\\react\\') || id.includes('/react-dom/') || id.includes('\\react-dom\\') || id.includes('/scheduler/') || id.includes('\\scheduler\\')) {
              return 'vendor-react';
            }
          }
        }
      }
    }
  },
  server: {
    port: 80,
    host: true,
    allowedHosts: true,
    proxy: sharedProxy,
  },
  preview: {
    port: 80,
    host: true,
    allowedHosts: true,
    proxy: sharedProxy,
  }
})
