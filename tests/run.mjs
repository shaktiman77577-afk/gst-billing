// npm test — runs the app's real database + GST code on Node's own SQLite.
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const stub = () => ({ path: path.join(here, 'stubs/native.ts') });
const outfile = path.join(os.tmpdir(), `gst-tests-${process.pid}.mjs`);
await build({
  entryPoints: [path.join(here, 'db.test.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: ['node:*'],
  logLevel: 'error',
  tsconfigRaw: {},
  plugins: [
    {
      name: 'phone-modules',
      setup(b) {
        b.onResolve({ filter: /lib\/backup$|businessProfile$/ }, stub);
        b.onResolve({ filter: /^(expo|react-native|@react-native|@supabase)/ }, stub);
      },
    },
  ],
});
await import(pathToFileURL(outfile).href);
