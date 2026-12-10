import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';

const pages = [
  { name: 'marketing', path: '', title: 'AirZk — zkvm.host' },
  { name: 'terminal', path: 'terminal', title: 'AirZk — zkvm.host Terminal Demo' },
];

await Promise.all(pages.map(async ({ name, path, title }) => {
  const input = resolve('apps', name);
  const output = resolve('dist', path);
  const url = path ? '/' + path : '';
  await mkdir(output, { recursive: true });

  const styles = await readFile(resolve(input, 'index.css'), 'utf8');
  const css = await postcss([tailwind({ base: input })]).process(styles, {
    from: resolve(input, 'index.css'),
  });
  await writeFile(resolve(output, 'app.css'), css.css);

  await build({
    entryPoints: [resolve(input, 'main.tsx')],
    outfile: resolve(output, 'app.js'),
    bundle: true,
    minify: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  await writeFile(resolve(output, 'index.html'), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <link rel="stylesheet" href="${url}/app.css">
</head>
<body>
  <div id="root"></div>
  <script type="module" src="${url}/app.js"></script>
</body>
</html>
`);
}));
