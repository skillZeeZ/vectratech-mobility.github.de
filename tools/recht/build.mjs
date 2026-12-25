// Erzeugt aus agb.html und widerrufsbelehrung.html die PDF-Anhänge der Bestätigungsmail (_worker/src/legal-pdf.js).
// Nach jeder Änderung an diesen beiden Seiten ausführen (und TERMS_VERSION im Worker anpassen): node tools/recht/build.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), tmp = mkdtempSync(join(tmpdir(), 'vt-recht-'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const version = readFileSync(join(root, '_worker/src/index.js'), 'utf8').match(/TERMS_VERSION = '([^']+)'/)[1];
const make = (file, name) => {
  const html = readFileSync(join(root, file), 'utf8')
    .replace(/<link rel="(?:icon|apple-touch-icon)"[^>]*>/g, '')
    .replace(/href="(?!https?:|mailto:|tel:|#)(?:\.\/)?([^"]*)"/g, 'href="https://vectratech.de/$1"')
    .replace(/@media \(prefers-color-scheme: dark\) \{ :root \{[^}]*\} \}/, '')
    .replace('</style>', '@page { size:A4; margin:16mm 15mm; } main { max-width:none; padding:0; } body { font-size:11.5pt; }\n</style>');
  const src = join(tmp, file), out = join(tmp, name);
  writeFileSync(src, html);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', `--user-data-dir=${join(tmp, 'p')}`, '--no-pdf-header-footer', `--print-to-pdf=${out}`, pathToFileURL(src).href], { stdio: 'ignore' });
  const buf = readFileSync(out);
  console.log(name, Math.round(buf.length / 1024), 'KB');
  return { filename: name, content: buf.toString('base64') };
};
const pdfs = [make('agb.html', `AGB-VectraTech-${version}.pdf`), make('widerrufsbelehrung.html', `Widerrufsbelehrung-VectraTech-${version}.pdf`)];
writeFileSync(join(root, '_worker/src/legal-pdf.js'), `// Automatisch erzeugt mit tools/recht/build.mjs – nicht von Hand ändern.\nexport const LEGAL_PDFS = ${JSON.stringify(pdfs, null, 2)};\n`);
