import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages serves the site from /<repo-name>/. Local dev stays at "/".
  base: process.env.GITHUB_ACTIONS ? '/Star-Trek-Andromeda-/' : '/',
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true
  }
});