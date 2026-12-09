import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const barberRoot = path.join(ROOT, 'apps', 'barber-platform');
const landingPath = path.join(barberRoot, 'public', 'index.html');

function walkTsFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      files.push(...walkTsFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.js')) {
      files.push(full);
    }
  }
  return files;
}

const barberFiles = walkTsFiles(barberRoot);
for (const file of barberFiles) {
  const content = fs.readFileSync(file, 'utf8');
  if (content.includes('master-admin') || content.includes('/api/admin')) {
    console.error(`Bundle isolation violation in ${path.relative(ROOT, file)}`);
    process.exit(1);
  }
}

if (fs.existsSync(landingPath)) {
  const stat = fs.statSync(landingPath);
  if (stat.size >= 35 * 1024) {
    console.error(`Landing page exceeds 35 KB: ${stat.size} bytes`);
    process.exit(1);
  }
  const html = fs.readFileSync(landingPath, 'utf8');
  if (html.includes('Simulator') || html.includes('openBriefSimulatorModal')) {
    console.error('Landing page contains forbidden legacy Simulator references.');
    process.exit(1);
  }
}

console.log('verify:bundle-isolation passed.');
