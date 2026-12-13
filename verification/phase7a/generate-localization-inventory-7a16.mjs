// Verification only: extract the active prototype's complete EN/DE/TR catalog.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import ts from 'typescript';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const sourcePath = path.join(root, 'src/prototype/i18n.ts');
const outputPath = path.join(root, 'docs/PHASE7A_1_6_LOCALIZATION_INVENTORY.md');
const source = ts.createSourceFile(
  sourcePath,
  fs.readFileSync(sourcePath, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
);

function catalog(name) {
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((item) => item.name.getText(source) === name);
  if (!declaration) throw new Error(`Missing ${name} catalog`);
  const expression = ts.isAsExpression(declaration.initializer)
    ? declaration.initializer.expression
    : declaration.initializer;
  if (!ts.isObjectLiteralExpression(expression))
    throw new Error(`${name} is not a literal catalog`);
  return expression.properties.map((property) => {
    if (!ts.isPropertyAssignment(property) || !ts.isStringLiteralLike(property.initializer))
      throw new Error(`Unexpected ${name} catalog entry`);
    const key =
      ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)
        ? property.name.text
        : null;
    if (!key) throw new Error(`Unexpected ${name} catalog key`);
    return [key, property.initializer.text];
  });
}

const german = catalog('de');
const turkish = catalog('tr');
const de = new Map(german);
const tr = new Map(turkish);
if (de.size !== german.length || tr.size !== turkish.length)
  throw new Error('Duplicate translation key');
if (german.length !== turkish.length || german.some(([key]) => !tr.has(key)))
  throw new Error('German and Turkish catalogs differ in keys');

const area = (index) =>
  index <= 15
    ? 'Shared navigation and actions'
    : index <= 51
      ? 'Settings, design, language, startup notices'
      : index <= 76
        ? 'Today and overview'
        : index <= 112
          ? 'Calendar and appointment editor'
          : index <= 153
            ? 'Notes, paper, drawing tools'
            : index <= 177
              ? 'Tasks'
              : index <= 212
                ? 'Validation, errors, feedback'
                : index <= 237
                  ? 'Theme headings and actions'
                  : 'Notes, Tasks, Calendar detail and conflicts';
const escape = (value) => value.replaceAll('|', '\\|').replaceAll('\n', '<br>');
const lines = [
  '# Phase 7A-1 — current EN/DE/TR localization inventory',
  '',
  'Regenerated from `src/prototype/i18n.ts` on 2026-12-06 after the authorized localization polish. The Phase 7A-1.6 review counted 256 keys before these changes; this current inventory includes the added complete Today phrases and six safety notices. English source keys and every German and Turkish catalog entry are included in source order. The area column groups strings for review; a key can appear in more than one active design or screen. Date and time formatting is inventoried separately in the current acceptance report. This catalog inventory does not claim native-language quality or screen-reader behavior.',
  '',
  `**Catalog parity:** ${german.length} unique English keys, ${de.size} German entries, ${tr.size} Turkish entries; no missing or duplicate keys.`,
  '',
  '| # | Area | English source key | German | Turkish |',
  '| ---: | --- | --- | --- | --- |',
  ...german.map(
    ([key, value], index) =>
      `| ${index + 1} | ${area(index + 1)} | ${escape(key)} | ${escape(value)} | ${escape(tr.get(key))} |`,
  ),
  '',
];
fs.writeFileSync(
  outputPath,
  await prettier.format(lines.join('\n'), { filepath: outputPath }),
  'utf8',
);
process.stdout.write(`Wrote ${german.length} localization rows to ${outputPath}\n`);
