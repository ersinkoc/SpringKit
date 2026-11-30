const fs = require('fs');
const path = require('path');

const p = 'public/springkit';

// Republish the ESM builds with dist's layout (entry files plus the shared
// code-split chunks they import relatively), so vite.config.ts can alias the
// package specifiers to them. The React bundle imports the core via the bare
// '@oxog/springkit' specifier, which the same alias resolves to the shared
// core (one instance).
fs.rmSync(p, { recursive: true, force: true });
fs.mkdirSync(p, { recursive: true });

function copyJs(dir, relative = '') {
  for (const entry of fs.readdirSync(path.join(dir, relative), { withFileTypes: true })) {
    const rel = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'testing') continue;
      copyJs(dir, rel);
    } else if (entry.name.endsWith('.js')) {
      fs.mkdirSync(path.join(p, relative), { recursive: true });
      fs.copyFileSync(path.join(dir, rel), path.join(p, rel));
    }
  }
}

copyJs('../dist');

// Serve the AI-assistant reference at /llms.txt
fs.copyFileSync('../llms.txt', 'public/llms.txt');

console.log('SpringKit dist copied!');
