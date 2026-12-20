import { defineConfig, loadEnv } from 'vite'
import { checkoutApi } from './api.mjs'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), [
    'STRIPE_SECRET_KEY',
    'APP_ORIGIN',
    'ORDERS_DB',
    'STRIPE_WEBHOOK_SECRET',
    'ABACATEPAY_',
    'ADMIN_TOKEN',
  ])
  function install(server) {
    server.middlewares.use(checkoutApi(env))
  }
  return {
    server: {
      fs: {
        deny: [
          '.env',
          '.env.*',
          '*.{crt,pem}',
          '**/.git/**',
          '**/generator/**',
          '**/.wrangler/**',
          '**/.dev.vars*',
        ],
      },
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
    },
    preview: { host: '127.0.0.1', port: 5173, strictPort: true },
    plugins: [
      {
        name: 'checkout',
        configureServer: install,
        configurePreviewServer: install,
      },
    ],
  }
})
