const assert = require('node:assert/strict');
const { test } = require('node:test');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { createLoader, ready } = require('./helpers/plugin.cjs');

test('all supported locales resolve every English message and interpolation parameter', () => {
  const load = createLoader();
  const { RESOURCES } = load('client/messages.ts');
  const { translator } = load('client/i18n.ts');
  const leaves = (tree, prefix = '') => Object.entries(tree).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? [[path, value]] : leaves(value, path);
  });
  const keys = resource => [...new Set(leaves(resource).map(([key]) => key.replace(/_(one|other)$/, '')))].sort();
  for (const language of ['ko', 'zh-CN']) {
    assert.deepEqual(keys(RESOURCES[language]), keys(RESOURCES.en), `${language}: missing or extra translation keys`);
  }
  for (const language of ['en', 'ko', 'zh-CN']) {
    const t = translator(language);
    for (const [path, original] of leaves(RESOURCES.en)) {
      const suffix = path.match(/_(one|other)$/)?.[1];
      const key = path.replace(/_(one|other)$/, '');
      const options = { name: 'Example', reason: 'Reason', status: 'Working', size: 12, number: 7, count: suffix === 'one' ? 1 : 3 };
      const result = t(key, options);
      assert.notEqual(result, key, `${language}: ${key}`);
      assert.ok(result.length > 0);
      assert.doesNotMatch(result, /\{\{\s*\w+\s*\}\}/, `${language}: ${key}`);
      for (const [, parameter] of original.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) {
        assert.ok(parameter in options, `Supply interpolation fixture for ${parameter}`);
      }
    }
  }
  assert.match(translator('en')('relation.children', { count: 1 }), /^1 child agent$/);
  assert.match(translator('en')('relation.children', { count: 3 }), /^3 child agents$/);
  assert.notEqual(translator('ko')('common.save'), translator('en')('common.save'));
  assert.notEqual(translator('zh-CN')('common.save'), translator('en')('common.save'));
});

test('language follows the app locale unless explicitly overridden and updates on rerender', () => {
  let locale = 'zh-TW', choice = 'auto', language;
  const load = createLoader({ '@getpaseo/plugin/client': {
    useTranslation: () => ({ locale }),
    useSettings: () => ready('1', { language: choice }),
  } });
  const { useLanguage } = load('client/i18n.ts');
  function Read() { language = useLanguage(); return null; }
  let tree;
  act(() => { tree = create(React.createElement(Read)); });
  assert.equal(language, 'zh-CN');
  for (const [nextLocale, nextChoice, expected] of [
    ['ko-KR', 'auto', 'ko'], ['ru-RU', 'auto', 'en'], ['zh-CN', 'ko', 'ko'], ['ko', 'en', 'en'],
  ]) {
    locale = nextLocale; choice = nextChoice;
    act(() => tree.update(React.createElement(Read)));
    assert.equal(language, expected);
  }
  act(() => tree.unmount());
});

test('automatic Russian locale describes waiting in the sidebar', () => {
  const load = createLoader({ '@getpaseo/plugin/client': { useTranslation: () => ({ locale: 'ru-RU' }) } });
  const { useT } = load('client/i18n.ts');
  function Read() { return useT()('status.waiting'); }
  let tree;
  act(() => { tree = create(React.createElement(Read)); });
  assert.equal(tree.toJSON(), 'Ожидает завершения работы');
  act(() => tree.unmount());
});
