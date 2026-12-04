import fs from 'fs';
import path from 'path';

// Vercel compila en Linux, donde las rutas distinguen mayúsculas. Windows no, así que
// una imagen mal escrita puede verse en local y fallar en producción. Esta prueba
// compara cada ruta referenciada con los nombres reales de public/, letra a letra.
const projectRoot = path.resolve(__dirname, '..');
const publicDir = path.join(projectRoot, 'public');
// Rutas locales que empiezan por "/" justo después de comillas, "(" o PUBLIC_URL.
// Excluye URLs absolutas (https://…) y relativas al protocolo (//…).
const ASSET_PATTERN =
  /(?:['"`(]|%PUBLIC_URL%|\$\{process\.env\.PUBLIC_URL\})(\/[^/'"`()\s?#][^'"`()\s?#]*\.(?:webp|png|jpe?g|svg|ico|gif|otf|ttf|woff2?|pdf|json))/gi;

const listSourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return listSourceFiles(fullPath);
    }
    return /\.(tsx?|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [fullPath] : [];
  });

const existsWithExactCase = (publicPath: string): boolean => {
  let currentDir = publicDir;
  for (const segment of publicPath.split('/').filter(Boolean)) {
    if (!fs.existsSync(currentDir) || !fs.statSync(currentDir).isDirectory()) {
      return false;
    }
    if (!fs.readdirSync(currentDir).includes(segment)) {
      return false;
    }
    currentDir = path.join(currentDir, segment);
  }
  return true;
};

const collectReferences = () => {
  const files = [...listSourceFiles(path.join(projectRoot, 'src')), path.join(publicDir, 'index.html')];
  return files.flatMap((file) => {
    const content = fs.readFileSync(file, 'utf8');
    return Array.from(content.matchAll(ASSET_PATTERN), (match) => ({
      file: path.relative(projectRoot, file),
      asset: match[1]
    }));
  });
};

test('los recursos públicos referenciados existen con la misma capitalización', () => {
  const references = collectReferences();
  expect(references.length).toBeGreaterThan(10);

  const missing = references.filter(({ asset }) => !existsWithExactCase(asset));
  expect(missing).toEqual([]);
});

test.each(['uci-opportunity.json', 'uci-opportunity-history.json'])(
  '%s existe y tiene la estructura que consume Gestión UCI',
  (fileName) => {
    const data = JSON.parse(fs.readFileSync(path.join(publicDir, fileName), 'utf8'));
    expect(typeof data.updatedAt).toBe('string');
    expect(Array.isArray(data.opportunities)).toBe(true);
  }
);
