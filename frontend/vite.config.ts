import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:8000';
const wsTarget = apiTarget.replace(/^http/i, 'ws');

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
    react(),
  ],
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-icons': ['lucide-react']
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
