import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The production server (Express) also serves the built SPA from dist/.
// In development Vite proxies /api to the local API server on 127.0.0.1:8787.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo.png', 'logo.svg', 'favicon-16.png', 'favicon-32.png', 'theme-boot.js', 'sw-notifications.js', 'icons/*.png'],
      manifest: {
        name: 'Bhaktivedanta VedaBase Tamil',
        short_name: 'VedaBase Tamil',
        description:
          'பகவத் கீதை, ஸ்ரீமத் பாகவதம் மற்றும் சிறிய நூல்களைத் தமிழில் வாசிக்க ஒரு உள்ளூர், ஆஃப்லைன் நூலகம்.',
        lang: 'ta',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        background_color: '#F4D6A6',
        theme_color: '#F0C18C',
        categories: ['books', 'education', 'lifestyle'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,woff,json,webmanifest}'],
        globIgnores: ['**/static-api/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/static-api\//],
        importScripts: ['sw-notifications.js'],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
  },
});
