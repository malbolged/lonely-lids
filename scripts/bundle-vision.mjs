// Convex actions can't read files from the repo, so the Python script travels as a string.
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../vision/measure.py', import.meta.url), 'utf8').replace(/\r/g, '');
fs.writeFileSync(new URL('../convex/measurePy.ts', import.meta.url), `// Generated from vision/measure.py by scripts/bundle-vision.mjs. Edit that file, not this one.\nexport default ${JSON.stringify(src)};\n`);
