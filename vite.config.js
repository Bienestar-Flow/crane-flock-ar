import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// BASE_PATH is set by the GitHub Pages workflow (e.g. /crane-flock-ar/); locally it stays '/'.
// The phone camera only works over HTTPS (or localhost), so the dev server uses a self-signed certificate.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [basicSsl()],
  server: { host: true },
});
