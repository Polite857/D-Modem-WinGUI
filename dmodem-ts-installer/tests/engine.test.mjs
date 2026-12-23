import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

let engine;
before(async () => {
  await build({ entryPoints: ['src/engine.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node24', outfile: 'out/test-engine.cjs', logLevel: 'silent' });
  engine = createRequire(import.meta.url)('../out/test-engine.cjs');
});

test('内置引擎信息来自当前进程，标签包含名称/版本/架构', () => {
  assert.equal(engine.NODE_LEGACY_VERSION, '24.24.0');
  const info = engine.bundledEngineInfo();
  assert.equal(info.version, process.versions.node);
  assert.equal(info.arch, process.arch);
  assert.equal(info.legacy, process.versions.node === '24.24.0');
  assert.equal(info.label, info.name + ' v' + info.version + ' (' + info.arch + ')');
});

test('外部引擎缓存可重置，检测结果结构稳定', () => {
  engine.resetExternalEngineCache();
  const list = engine.detectExternalEngines(false);
  assert.ok(Array.isArray(list));
  assert.ok(list.length <= 6);
  for (const item of list) {
    assert.ok(item.name === 'Node.js' || item.name === 'Bun');
    assert.match(item.version, /^v/);
    assert.equal(typeof item.exePath, 'string');
    assert.ok(item.exePath.length > 0);
  }
  engine.resetExternalEngineCache();
});
