import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  define: {
    // "production", "preview" or "development" on Vercel; empty elsewhere. Preview deploys send no
    // usage events unless VITE_TRACK_PREVIEW=1 (see src/lib/track.js).
    'import.meta.env.VITE_VERCEL_ENV': JSON.stringify(process.env.VERCEL_ENV ?? ''),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{js,jsx}'],
    testTimeout: 60000,
  },
})
