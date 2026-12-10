import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

// In dev, the Rust server (cargo run) still owns /ws and /api. Its port comes from XMAS_PORT in ../.env, like the server's.
export default defineConfig(({ mode }) => {
  const port = loadEnv(mode, '..', 'XMAS_').XMAS_PORT || '8080'
  return {
    plugins: [vue()],
    build: { outDir: 'dist', emptyOutDir: true },
    server: { proxy: { '/ws': { target: `ws://127.0.0.1:${port}`, ws: true }, '/api': `http://127.0.0.1:${port}` } },
  }
})
