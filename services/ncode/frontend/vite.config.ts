import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// This frontend is built into MBS; it has no standalone dev or preview server.
export default defineConfig({
  plugins: [react()],
})
