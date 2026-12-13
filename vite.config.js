import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import deepseekProxy from './server/deepseek-proxy.mjs'

export default defineConfig({
  plugins: [react(), deepseekProxy()],
  base: './',
})
