import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const KOKORO_WEB_ENTRY = path.resolve(ROOT_DIR, 'node_modules/kokoro-js/dist/kokoro.web.js');
const KOKORO_WORKER_ENTRY = path.resolve(ROOT_DIR, 'src/audio/kokoroWorker.js');
const ORT_WASM_DIR = path.resolve(ROOT_DIR, 'node_modules/@huggingface/transformers/dist');
const MODELS_DIR = path.resolve(ROOT_DIR, 'public/models');
const ORT_WASM_FILES = [
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm'
];

const MODEL_MIME = {
  '.onnx': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary'
};

/**
 * Serves files under <base>models/ straight from public/models on disk
 * (with Range support), so Vite's public-file lookup can never replace a
 * large model file with the index.html fallback.
 */
function serveModelFile(req, res, next, normalizedBase) {
  const cleanUrl = (req.url || '').split('?')[0];
  const prefix = `${normalizedBase}models/`;
  if (!cleanUrl.startsWith(prefix)) return false;

  let rel;
  try {
    rel = decodeURIComponent(cleanUrl.slice(prefix.length));
  } catch {
    return false;
  }
  const filePath = path.resolve(MODELS_DIR, rel);
  if (!filePath.startsWith(MODELS_DIR + path.sep)) return false;

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;

  const ext = path.extname(filePath).toLowerCase();
  res.setHeader('Content-Type', MODEL_MIME[ext] || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0;
  let end = stat.size - 1;
  if (range && (range[1] !== '' || range[2] !== '')) {
    if (range[1] === '') {
      start = Math.max(0, stat.size - Number(range[2]));
    } else {
      start = Number(range[1]);
      if (range[2] !== '') end = Math.min(end, Number(range[2]));
    }
    if (start > end || start >= stat.size) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${stat.size}`);
      res.end();
      return true;
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
  }
  res.setHeader('Content-Length', String(end - start + 1));

  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(filePath, { start, end })
    .on('error', () => res.destroy())
    .pipe(res);
  return true;
}

/**
 * Serves and emits Kokoro worker (`<base>kokoro/kokoroWorker.js`), Kokoro
 * browser bundle (`<base>kokoro/kokoro.web.js`), and ONNX Runtime WebAssembly
 * files (`<base>ort/*`) cleanly without Vite AST rewriting or `/@vite/client`
 * injection inside Web Workers, remaining 100% static for GitHub Pages builds.
 */
function kokoroStaticAssetsPlugin() {
  let baseUrl = '/';
  return {
    name: 'andromeda-kokoro-static-assets',
    configResolved(config) {
      baseUrl = config.base || '/';
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        const normalizedBase = baseUrl.replace(/\/?$/, '/');

        if (serveModelFile(req, res, next, normalizedBase)) return;

        if (cleanUrl === `${normalizedBase}kokoro/kokoroWorker.js`) {
          if (!fs.existsSync(KOKORO_WORKER_ENTRY)) {
            next();
            return;
          }
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          fs.createReadStream(KOKORO_WORKER_ENTRY).pipe(res);
          return;
        }

        if (cleanUrl === `${normalizedBase}kokoro/kokoro.web.js`) {
          if (!fs.existsSync(KOKORO_WEB_ENTRY)) {
            next();
            return;
          }
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=3600');
          fs.createReadStream(KOKORO_WEB_ENTRY).pipe(res);
          return;
        }

        const ortPrefix = `${normalizedBase}ort/`;
        if (!cleanUrl.startsWith(ortPrefix)) {
          next();
          return;
        }
        const fileName = cleanUrl.slice(ortPrefix.length);
        if (!ORT_WASM_FILES.includes(fileName)) {
          next();
          return;
        }
        const filePath = path.join(ORT_WASM_DIR, fileName);
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        res.setHeader(
          'Content-Type',
          fileName.endsWith('.wasm') ? 'application/wasm' : 'application/javascript; charset=utf-8'
        );
        res.setHeader('Cache-Control', 'public, max-age=3600');
        fs.createReadStream(filePath).pipe(res);
      });
    },
    generateBundle() {
      if (fs.existsSync(KOKORO_WORKER_ENTRY)) {
        this.emitFile({
          type: 'asset',
          fileName: 'kokoro/kokoroWorker.js',
          source: fs.readFileSync(KOKORO_WORKER_ENTRY)
        });
      }
      if (fs.existsSync(KOKORO_WEB_ENTRY)) {
        this.emitFile({
          type: 'asset',
          fileName: 'kokoro/kokoro.web.js',
          source: fs.readFileSync(KOKORO_WEB_ENTRY)
        });
      }
      for (const fileName of ORT_WASM_FILES) {
        const filePath = path.join(ORT_WASM_DIR, fileName);
        if (!fs.existsSync(filePath)) continue;
        this.emitFile({
          type: 'asset',
          fileName: `ort/${fileName}`,
          source: fs.readFileSync(filePath)
        });
      }
    }
  };
}

export default defineConfig({
  // GitHub Pages serves the site from /<repo-name>/. Local dev stays at "/".
  base: process.env.GITHUB_ACTIONS ? '/Star-Trek-Andromeda-/' : '/',
  plugins: [kokoroStaticAssetsPlugin()],
  resolve: {
    alias: {
      'kokoro-js': KOKORO_WEB_ENTRY
    }
  },
  worker: {
    format: 'es'
  },
  build: {
    target: 'es2020'
  },
  optimizeDeps: {
    exclude: ['kokoro-js', '@huggingface/transformers', 'onnxruntime-web']
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    watch: {
      ignored: ['**/public/models/**']
    }
  }
});
