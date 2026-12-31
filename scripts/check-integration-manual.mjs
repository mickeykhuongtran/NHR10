import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { JSDOM, VirtualConsole } from 'jsdom';

// Documentation checks, not firmware qualification. --update refreshes the
// inspectable catalogue; prose changes still require a human/source review.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const manualPath = 'public/integration-manual/index.html';
const cataloguePath = 'public/integration-manual/api-reference.json';
const html = read(manualPath);
const dom = new JSDOM(html);
const document = dom.window.document;
const rows = [...document.querySelectorAll('#command-table tbody tr')];
const plain = element => element.textContent.replace(/\s+/g, ' ').trim();
const commands = rows.map(row => {
  const cells = row.querySelectorAll('td');
  const label = cells[0].querySelector('code').textContent;
  const names = label === 'SF custom' ? ['SF'] : label.split(/\s*\/\s*/);
  const examples = [];
  for (const element of cells[1].querySelectorAll('code.payload')) {
    for (const raw of element.textContent.split('\n')) {
      const direction = raw.startsWith('RX:') ? 'receive' : 'send';
      const value = raw.replace(/^(RX|TX):\s*/, '').trim();
      examples.push({ direction, payload: value.startsWith('{') ? JSON.parse(value) : value });
    }
  }
  if (names.includes('live_tags')) examples.forEach(example => { example.direction = 'receive'; });
  return { names, label, category: row.dataset.group, support: plain(cells[0].querySelector('.tag')), examples, contract: plain(cells[2]) };
});
const documentedCommands = new Set(commands.flatMap(command => command.names));
const ids = [...document.querySelectorAll('[id]')].map(element => element.id);
assert.equal(new Set(ids).size, ids.length, 'Duplicate HTML IDs');
for (const a of document.querySelectorAll('a[href^="#"]')) assert(document.getElementById(a.hash.slice(1)), `Broken anchor ${a.hash}`);
assert(!document.querySelector('script[src], link[rel="stylesheet"], img[src]'), 'Manual must be self-contained');

const sourceNames = ['App.tsx', 'types.ts', 'package.json', 'vite.config.ts',
  'docs/settings-firmware-contract.md', 'docs/firmware-upgrade.md'];
for (const directory of ['services', 'hooks', 'utils', 'components/dashboard']) {
  for (const file of fs.readdirSync(path.join(root, directory)).sort()) {
    if (/\.tsx?$/.test(file)) sourceNames.push(`${directory}/${file}`);
  }
}
const commandLiterals = new Set();
const sourceApi = [];
const types = [];
const publicBleMethods = [];
const hasModifier = (node, kind) => node.modifiers?.some(modifier => modifier.kind === kind);
const signature = (node, source) => `(${node.parameters.map(parameter => parameter.getText(source)).join(', ')})${node.type ? ': ' + node.type.getText(source) : ' [return type inferred in source]'}`;
for (const name of sourceNames.filter(name => /\.tsx?$/.test(name))) {
  const text = read(name).replace(/\r\n/g, '\n');
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  const apiSource = /^(services|hooks|utils)\//.test(name);
  function visit(node) {
    if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'cmd' && ts.isStringLiteral(node.initializer)) commandLiterals.add(node.initializer.text);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'requestCommand' && ts.isStringLiteral(node.arguments[0])) commandLiterals.add(node.arguments[0].text);
    if (ts.isBinaryExpression(node) && ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'cmd' && ts.isStringLiteral(node.right)) commandLiterals.add(node.right.text);
    if (apiSource && ts.isClassDeclaration(node)) {
      const members = [];
      for (const member of node.members) {
        if (hasModifier(member, ts.SyntaxKind.PrivateKeyword) || hasModifier(member, ts.SyntaxKind.ProtectedKeyword)) continue;
        if (ts.isMethodDeclaration(member)) {
          members.push({ name: member.name.getText(source), signature: signature(member, source) });
          if (node.name?.text === 'BLEService') publicBleMethods.push(member.name.getText(source));
        } else if (ts.isPropertyDeclaration(member) && member.initializer && (ts.isArrowFunction(member.initializer) || ts.isFunctionExpression(member.initializer))) {
          members.push({ name: member.name.getText(source), signature: signature(member.initializer, source) });
        }
      }
      sourceApi.push({ source: name, kind: 'class', name: node.name?.text, members });
    }
    if ((apiSource || name === 'types.ts') && hasModifier(node, ts.SyntaxKind.ExportKeyword)) {
      if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) types.push({ source: name, name: node.name.text, definition: node.getText(source) });
      if (ts.isFunctionDeclaration(node)) sourceApi.push({ source: name, kind: 'function', name: node.name?.text, signature: signature(node, source) });
      if (ts.isVariableStatement(node)) for (const variable of node.declarationList.declarations) {
        if (variable.initializer && (ts.isArrowFunction(variable.initializer) || ts.isFunctionExpression(variable.initializer))) sourceApi.push({ source: name, kind: 'function', name: variable.name.getText(source), signature: signature(variable.initializer, source) });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
// START/EOF are batch framing records, described in the format section, not
// outbound FF01 commands. Commented-out SMASK is excluded by the TS parser.
const framing = new Set(['START', 'EOF']);
const missing = [...commandLiterals].filter(command => !framing.has(command) && !documentedCommands.has(command));
assert.deepEqual(missing, [], `Undocumented source commands: ${missing.join(', ')}`);
const methodIndex = document.getElementById('ble-methods').textContent;
for (const method of publicBleMethods) assert(methodIndex.includes(method + '('), `Undocumented BLE method: ${method}`);
assert.equal(publicBleMethods.length, 45, 'Update the BLE public-method count in the manual');

const sourceHashes = sourceNames.sort().map(name => ({ path: name, sha256: createHash('sha256').update(read(name).replace(/\r\n/g, '\n')).digest('hex') }));
const features = [...document.querySelectorAll('#feature-table tr[data-feature]')].map(row => {
  const cells = row.querySelectorAll('td');
  return { id: row.dataset.feature, name: plain(cells[0]), contract: plain(cells[1]), source: plain(cells[2]) };
});
const uuids = [...new Set(html.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi))];
assert.equal(uuids.length, 9, 'Expected RFID service/3 characteristics and OTA service/4 characteristics');
const catalogue = {
  schema: 1, product: 'NHR10-C', hardware: 'REV-C', protocolVersion: 1,
  scope: 'Client source API catalogue. Not an HTTP/OpenAPI server or proof of firmware/hardware support.',
  manual: '/integration-manual', sourceSnapshot: '2026-10-02',
  repository: 'https://github.com/mickeykhuongtran/NHR10',
  commands, features, uuids, sourceApi, types, sources: sourceHashes,
};
const serialized = JSON.stringify(catalogue, null, 2) + '\n';
if (process.argv.includes('--update')) fs.writeFileSync(path.join(root, cataloguePath), serialized);
else assert.equal(read(cataloguePath).replace(/\r\n/g, '\n'), serialized, 'Catalogue/source hashes changed. Review prose and run this script with --update.');
dom.window.close();

// Exercise the manual's enhancements without Bluetooth, a browser permission,
// a network request, or altering the system clipboard.
const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(error.message));
const live = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/integration-manual', virtualConsole });
const doc = live.window.document;
const search = doc.getElementById('command-search');
const group = doc.getElementById('command-group');
const visible = () => [...doc.querySelectorAll('#command-table tbody tr')].filter(row => !row.hidden).length;
const total = visible();
const manualSearch = doc.getElementById('manual-search');
manualSearch.value = 'rollback'; manualSearch.dispatchEvent(new live.window.Event('input'));
assert([...doc.querySelectorAll('#manual-results a')].some(link => link.hash === '#firmware'), 'Full manual search failed');
manualSearch.value = ''; manualSearch.dispatchEvent(new live.window.Event('input'));
assert(doc.getElementById('manual-results').hidden);
search.value = 'unsupported_command'; search.dispatchEvent(new live.window.Event('input'));
assert.equal(visible(), 1);
search.value = ''; group.value = 'write'; group.dispatchEvent(new live.window.Event('change'));
assert.equal(visible(), 2);
search.value = 'definitely-no-matching-command'; search.dispatchEvent(new live.window.Event('input'));
assert.equal(visible(), 0); assert(!doc.getElementById('no-results').hidden);
doc.getElementById('clear-search').click(); assert.equal(visible(), total);
let copied;
Object.defineProperty(live.window.navigator, 'clipboard', { value: { writeText: async text => { copied = text; } } });
doc.querySelector('.copy').click(); await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(copied, doc.querySelector('.code-block code').textContent);
const closed = [...doc.querySelectorAll('details:not([open])')];
live.window.dispatchEvent(new live.window.Event('beforeprint'));
assert(!doc.querySelector('details:not([open])'));
live.window.dispatchEvent(new live.window.Event('afterprint'));
assert(closed.every(detail => !detail.open));
assert.deepEqual(errors, []);
live.window.close();
const config = JSON.parse(read('vercel.json'));
for (const route of ['/integration-manual', '/integration-manual/']) assert(config.rewrites.some(rule => rule.source === route && rule.destination === '/integration-manual/index.html'));
console.log(JSON.stringify({ commandEntries: commands.length, sourceCommandNames: commandLiterals.size, blePublicMethods: publicBleMethods.length, features: features.length, sourceFiles: sourceHashes.length, uuids: uuids.length, anchors: 'passed', searchAndCopy: 'passed', print: 'passed', catalogue: 'current' }, null, 2));
