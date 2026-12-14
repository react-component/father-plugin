const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

function compile(t, config = {}, dependencies = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-jsx-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const write = (name, text) => fs.writeFileSync(path.join(cwd, name), text);
  write('package.json', JSON.stringify({ name: 'rc-fixture', dependencies }));
  write('tsconfig.json', '{"compilerOptions":{"jsx":"react"}}');
  write('legacy.ts', 'export default { targets: { ie: 11 } };');
  write(
    '.fatherrc.ts',
    `export default ${JSON.stringify({
      plugins: [require.resolve('../dist')],
      ...config,
    })};`,
  );
  fs.mkdirSync(path.join(cwd, 'src'));
  write(
    'src/index.tsx',
    `const React = { createElement: (_, props) => props };
    export const render = props => <div a={1} {...props} b={2} />;`,
  );
  write(
    'src/shadow.tsx',
    `const React = { createElement: (_, props) => props };
    export const render = (Object, props) => <div {...props} b={2} />;`,
  );
  write(
    'src/enum.tsx',
    `const React = { createElement: (_, props) => props };
    export function render(props) {
      const element = () => <div {...props} b={2} />;
      enum Object { First }
      return element();
    }`,
  );
  fs.mkdirSync(path.join(cwd, 'src/automatic'));
  write(
    'src/automatic/tsconfig.json',
    '{"compilerOptions":{"jsx":"react-jsx"}}',
  );
  write(
    'src/automatic/index.tsx',
    'export const render = props => <div {...props} b={2} />;',
  );
  execFileSync(
    process.execPath,
    [require.resolve('father/bin/father.js'), 'build'],
    { cwd, stdio: 'pipe' },
  );
  return {
    read: (name) => fs.readFileSync(path.join(cwd, name), 'utf8'),
    load: (name) => require(path.join(cwd, name)),
  };
}

test('avoids per-file JSX helpers in ESM and CommonJS without changing props', (t) => {
  const { read, load } = compile(t);
  for (const name of ['es/index.js', 'lib/index.js']) {
    assert.doesNotMatch(read(name), /_extends|@babel\/runtime/);
  }
  const props = Object.freeze({ a: 3, b: 4 });
  assert.deepEqual(load('lib/index.js').render(props), { a: 3, b: 2 });
  assert.deepEqual(load('lib/shadow.js').render(null, props), { a: 3, b: 2 });
  assert.deepEqual(load('lib/enum.js').render(props), { a: 3, b: 2 });
  assert.match(read('es/automatic/index.js'), /react\/jsx-runtime/);
});

test('keeps the helper fallback for inherited legacy targets', (t) => {
  const { read } = compile(t, { extends: './legacy.ts' });
  assert.match(read('es/index.js'), /function _extends/);
  assert.match(read('lib/index.js'), /function _extends/);
});

test('preserves format-specific overrides of the global Babel plugins', (t) => {
  const { read } = compile(t, {
    extraBabelPlugins: ['unused-global-plugin'],
    cjs: { extraBabelPlugins: [] },
  });
  assert.doesNotMatch(read('lib/index.js'), /function _extends/);
});

test('respects the existing Babel runtime helper generator', (t) => {
  const { read } = compile(t, {}, { '@babel/runtime': '^7.29.0' });
  assert.match(read('es/index.js'), /@babel\/runtime\/helpers\/esm\/extends/);
});

test('handles Babel 8 runtime fallback separately for each format', (t) => {
  const { read } = compile(
    t,
    { cjs: { targets: { ie: 11 } } },
    { '@babel/runtime': '^8.0.0' },
  );
  assert.doesNotMatch(read('es/index.js'), /function _extends/);
  assert.match(read('lib/index.js'), /function _extends/);
});
