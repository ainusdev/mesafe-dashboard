import { defineConfig } from 'vite'

export default defineConfig({ build: { chunkSizeWarningLimit: 2000, rollupOptions: { output: { manualChunks: { mapbox: ['mapbox-gl'] } } } } })
