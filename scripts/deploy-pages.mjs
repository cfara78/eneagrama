// Publica la carpeta dist/ en la rama gh-pages del repositorio.
// Es el método clásico de GitHub Pages: no depende de GitHub Actions,
// solo hace falta git y un push. GitHub Pages tarda ~1 min en actualizar.
//
// Uso: npm run deploy
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const git = (args, cwd = root) => execFileSync('git', args, { cwd, stdio: 'inherit' });

// 1) compilar (shell:true para que funcione npm.cmd en Windows)
const build = spawnSync('npm run build', {
  cwd: root,
  stdio: 'inherit',
  shell: true
});
if (build.status !== 0) process.exit(build.status ?? 1);

const dist = join(root, 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('No se generó dist/index.html');
  process.exit(1);
}

// 2) clon temporal: rama gh-pages orfeña con solo el contenido de dist/
const remote = execFileSync('git', ['remote', 'get-url', 'origin'], {
  cwd: root,
  encoding: 'utf8'
}).trim();
const tmp = mkdtempSync(join(tmpdir(), 'ghpages-'));

try {
  git(['clone', '--depth', '1', '--branch', 'main', remote, tmp]);
  git(['checkout', '--orphan', 'gh-pages'], tmp);
  git(['rm', '-rf', '--quiet', '.'], tmp);

  for (const entry of readdirSync(dist)) {
    cpSync(join(dist, entry), join(tmp, entry), { recursive: true });
  }

  git(['add', '-A'], tmp);
  git(
    ['-c', 'user.name=cfara78', '-c', 'user.email=cfara78@gmail.com',
     'commit', '-q', '-m', `deploy: ${new Date().toISOString()}`],
    tmp
  );
  // Se fuerza: la rama es un artefacto desechable, siempre se reconstruye entera.
  git(['push', '--force', 'origin', 'gh-pages'], tmp);

  console.log('\nOK: dist/ publicado en la rama gh-pages.');
  console.log('GitHub Pages tarda ~1 minuto en reflejar el cambio.');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
