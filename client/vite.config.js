import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Middleware-mode tests skip dependency discovery. Keep their cache separate
  // so running tests cannot evict modules from the live development server.
  cacheDir: process.env.NODE_TEST_CONTEXT ? 'node_modules/.vite-tests' : 'node_modules/.vite',
  optimizeDeps: process.env.NODE_TEST_CONTEXT ? {} : { include: ['react-dom/client', 'lucide-react'] },
  server: { proxy: { '/api': { target: 'http://127.0.0.1:5000', xfwd: true } } },
})
