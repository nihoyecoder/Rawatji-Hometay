import { defineConfig } from 'vite';
import path from 'node:path';
import { optimizeImages, SRC_DIR, SCENES_FILE } from './scripts/optimize-images.mjs';

// GitHub Pages serves the site from /<repo-name>/. In GitHub Actions the repo
// name comes from GITHUB_REPOSITORY; set BASE_PATH=/ for a custom domain.
const repo = process.env.GITHUB_REPOSITORY?.split('/')[1] || 'Rawatji-Hometay';

/** Converts /images → public/photos (WebP) before every build and dev start. */
function tourPhotos() {
  let running = null;
  const run = () => (running ??= optimizeImages().finally(() => { running = null; }));
  return {
    name: 'tour-photos',
    async buildStart() {
      const res = await run();
      if (!res.ok && this.meta.watchMode === false) {
        this.error(`scenes.json has errors:\n  ${res.errors.join('\n  ')}`);
      }
    },
    configureServer(server) {
      server.watcher.add([SRC_DIR, SCENES_FILE]);
      const onChange = (file) => {
        const f = path.resolve(file);
        if (f.startsWith(SRC_DIR + path.sep) || f === SCENES_FILE) {
          run().then(() => server.ws.send({ type: 'full-reload' }));
        }
      };
      server.watcher.on('add', onChange);
      server.watcher.on('change', onChange);
      server.watcher.on('unlink', onChange);
    },
  };
}

// `vite preview` serves the build, so it needs the build's base path too.
export default defineConfig(({ command, isPreview }) => ({
  // Vercel serves from the domain root (it sets VERCEL=1 while building).
  base: process.env.BASE_PATH || (process.env.VERCEL ? "/" : null) || (command === 'build' || isPreview ? `/${repo}/` : '/'),
  plugins: [tourPhotos()],
  server: { host: true },
  preview: { host: true },
  build: {
    target: 'es2020',
    reportCompressedSize: true,
  },
}));
