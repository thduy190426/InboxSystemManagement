import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

const PUBLIC_SITEMAP_PATHS = ["/", "/login", "/register", "/terms", "/privacy", "/help"];

function optionalSeoSitemapPlugin(): Plugin {
  const rawSiteUrl = (process.env.VITE_SITE_URL || "").trim().replace(/\/+$/, "");
  return {
    name: "tduyy-optional-seo-sitemap",
    generateBundle() {
      if (!rawSiteUrl) return;
      const urls = PUBLIC_SITEMAP_PATHS.map(
        (routePath) =>
          `  <url>\n    <loc>${rawSiteUrl}${routePath}</loc>\n    <changefreq>${routePath === "/" ? "weekly" : "monthly"}</changefreq>\n  </url>`,
      ).join("\n");
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      });
    },
  };
}

export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
        ws: true,
      },
      '/uploads': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
    },
  },
  plugins: [
    react(),
    optionalSeoSitemapPlugin(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'push-service-worker.js',
      injectRegister: 'script-defer',
      devOptions: {
        enabled: true,
        type: 'module',
      },
      injectManifest: {
        globIgnores: [
          '**/mediapipe-vendor*.js',
          '**/vision_bundle*.js',
          '**/AdminCharts*.js',
          '**/AdminPage*.js',
          '**/AdminSubscriptionsTab*.js',
          '**/AdminOverviewTab*.js',
          '**/AdminUsersTab*.js',
          '**/SettingsPage*.js',
          '**/UserQrModal*.js',
          '**/vi-*.js',
          '**/en-*.js',
          '**/emoji-picker*.js',
          '**/crypto-vendor*.js',
          '**/LoginBG*.jpg',
          '**/RegisterBG*.jpg',
        ],
      },
      manifest: {
        name: 'TDuyyMessage',
        short_name: 'TDuyyMessage',
        description: 'TDuyyMessage — Nhắn tin thời gian thực, gọi video HD và trò chuyện bảo mật đầu cuối (E2EE)',
        lang: 'vi',
        start_url: '/',
        scope: '/',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        icons: [
          {
            src: '/Favicon.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/Favicon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/Favicon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ]
      }
    })
  ],
  build: {
    rollupOptions: {
      output: {
          manualChunks: (id) => {
            const norm = id.replace(/\\/g, '/')
            if (norm.includes('/node_modules/')) {
              if (
                norm.includes('/node_modules/react/') ||
                norm.includes('/node_modules/react-dom/') ||
                norm.includes('/node_modules/scheduler/') ||
                norm.includes('/node_modules/react-is/') ||
                norm.includes('/node_modules/use-sync-external-store/')
              ) return 'react-core'
              if (norm.includes('/node_modules/@privacyresearch/')) return 'crypto-vendor'
              if (norm.includes('/node_modules/lucide-react/')) return 'icons-vendor'
              if (norm.includes('/node_modules/@tanstack/')) return 'tanstack-vendor'
              if (norm.includes('/node_modules/react-virtuoso/')) return 'virtuoso-vendor'
              if (norm.includes('/node_modules/i18next')) return 'i18n-vendor'
              return undefined
            }
          }
      }
    }
  }
});