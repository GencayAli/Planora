import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const root = resolve('src');
const sources = [];

function collect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) collect(path);
    else if (/\.[cm]?[jt]sx?$/.test(entry.name)) sources.push(path);
  }
}

collect(root);

const violations = [];
const importPattern = /\b(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g;

for (const file of sources) {
  const relativeFile = relative(root, file).split(sep).join('/');
  const parts = relativeFile.split('/');
  const feature = parts[0] === 'features' ? parts[1] : null;
  const layer = feature ? parts[2] : null;
  const content = readFileSync(file, 'utf8');
  for (const match of content.matchAll(importPattern)) {
    const specifier = match[1];
    if (!specifier) continue;

    if (layer === 'domain' || layer === 'application') {
      if (/^(react(?:-native)?|expo(?:-|\/)|@expo\/|@react-navigation\/)/.test(specifier)) {
        violations.push(`${relativeFile}: ${layer} imports platform package ${specifier}`);
      }
    }

    if (!specifier.startsWith('.') && !specifier.startsWith('@/')) continue;
    const destination = specifier.startsWith('@/')
      ? resolve(root, specifier.slice(2))
      : resolve(dirname(file), specifier);
    const targetParts = relative(root, destination).split(sep);
    if (feature && targetParts[0] === 'prototype') {
      violations.push(`${relativeFile}: production feature imports prototype code`);
    }
    if (targetParts[0] !== 'features') continue;
    const targetFeature = targetParts[1];
    const targetLayer = targetParts[2];
    if (parts[0] === 'prototype' && targetLayer === 'infrastructure') {
      violations.push(`${relativeFile}: prototype imports persistence infrastructure`);
    }
    if (feature && targetFeature !== feature) {
      violations.push(`${relativeFile}: imports another feature (${targetFeature})`);
    }
    const allowed = {
      domain: ['domain'],
      application: ['domain', 'application'],
      infrastructure: ['domain', 'application', 'infrastructure'],
      presentation: ['domain', 'application', 'presentation'],
    };
    if (layer && targetFeature === feature && !allowed[layer]?.includes(targetLayer)) {
      violations.push(`${relativeFile}: ${layer} imports ${targetLayer}`);
    }
  }
}

if (violations.length) {
  console.error(violations.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Architecture boundaries valid (${sources.length} source files).`);
}
