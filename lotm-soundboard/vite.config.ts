import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Percorsi relativi: la build funziona sia alla radice di un server sia
  // montata sotto /suoni/ dal server di NEBBIA.
  base: './',
  plugins: [react()],
})
