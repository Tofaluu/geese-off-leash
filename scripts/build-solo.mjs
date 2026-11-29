import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = resolve(process.argv[2] || 'dist/geese-off-leash-solo.html');
const fromPublic = (name) => resolve(root, 'public', name);
const [template, stylesheet, goose, campus, bundle] = await Promise.all([
  readFile(fromPublic('index.html'), 'utf8'),
  readFile(fromPublic('game.css'), 'utf8'),
  readFile(fromPublic('goose.png')),
  readFile(fromPublic('campus-miniatures.png')),
  build({ entryPoints: [fromPublic('app.mjs')], bundle: true, format: 'iife', target: 'es2022', write: false }),
]);

const image = (bytes) => 'data:image/png;base64,' + bytes.toString('base64');
const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const styles = stylesheet.replaceAll('/campus-miniatures.png', image(campus));
const html = template
  .replace('name="playtest-mode" content="online"', 'name="playtest-mode" content="solo"')
  .replace(/^.*(?:fonts\.googleapis\.com|fonts\.gstatic\.com).*\r?\n/gm, '')
  .replaceAll('/goose.png', image(goose))
  .replace('<link rel="stylesheet" href="/game.css">', () => '<style>\n' + styles + '\n</style>')
  .replace('<script type="module" src="/app.mjs"></script>', () => '')
  .replace('</body>', () => '<script>\n' + script + '\n</script>\n</body>');

await mkdir(dirname(output), { recursive: true });
await writeFile(output, html);
console.log(output);
