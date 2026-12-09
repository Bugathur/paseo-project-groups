const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const ts = require('typescript');
const ROOT = path.resolve(__dirname, '../..');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const theme = { colors: {
  surface0: '#ffffff', surface1: '#f3f5f8', surface2: '#e6eaf0', border: '#d0d7de',
  foreground: '#1c2128', foregroundMuted: '#57606a', accent: '#2563eb',
  accentForeground: '#ffffff', statusSuccess: '#1a7f37', statusWarning: '#bf8700', statusDanger: '#cf222e',
} };
const plain = value => JSON.parse(JSON.stringify(value));
const ready = (revision, values, actions = {}) => ({
  status: 'ready', revision, values, saving: false, saveError: null,
  save: async () => true, reload: async () => {}, reset: async () => false, ...actions,
});

/** Load real internal modules. Only external UI/SDK boundaries are substituted. */
function createLoader(overrides = {}, globals = {}) {
  const cache = new Map();
  const Modal = ({ children }) => React.createElement('Modal', null, children);
  Modal.Content = ({ children }) => React.createElement('ModalContent', null, children);
  const externals = {
    'react-native': {
      Platform: { OS: 'ios' }, View: 'View', Text: 'Text', Pressable: 'Pressable', Image: 'Image',
      TextInput: 'TextInput', ScrollView: 'ScrollView', Modal: 'NativeModal',
      useWindowDimensions: () => ({ width: 1400, height: 900 }),
      Easing: { linear: x => x },
      Animated: {
        View: 'AnimatedView', Value: class { interpolate() { return '0deg'; } setValue() {} },
        timing: () => ({ start() {}, stop() {} }), loop: () => ({ start() {}, stop() {} }),
      },
      PanResponder: { create: () => ({ panHandlers: {} }) },
      ...overrides['react-native'],
    },
    '@getpaseo/plugin/client': {
      defineTranslations: config => ({ ...config, message: key => ({ key }) }),
      useTranslation: () => ({ locale: 'en' }), useSettings: doc => ready('r1', doc.schema.parse({})),
      useHosts: () => [], useProjects: () => [], useWorkspaces: () => [], useAgents: () => [],
      useProject: () => null, useWorkspace: () => null, useAgent: () => null,
      useRpc: () => async () => ({}), usePaseo: () => ({}),
      ...overrides['@getpaseo/plugin/client'],
    },
    '@getpaseo/plugin/client/ui': {
      Icon: 'Icon', ScrollView: 'ScrollView', TextInput: 'TextInput', Modal,
      useToast: () => ({ show() {}, error() {} }), ...overrides['@getpaseo/plugin/client/ui'],
    },
    '@tanstack/react-query': {
      useQuery: () => ({ data: undefined, refetch: async () => {} }),
      useQueryClient: () => ({ invalidateQueries: async () => {} }), ...overrides['@tanstack/react-query'],
    },
  };
  function load(file) {
    const absolute = path.resolve(ROOT, file);
    const relative = path.relative(ROOT, absolute);
    if (relative in overrides) return overrides[relative];
    if (cache.has(absolute)) return cache.get(absolute);
    const module = { exports: {} };
    cache.set(absolute, module.exports);
    const code = ts.transpileModule(readFileSync(absolute, 'utf8'), {
      fileName: absolute,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    vm.runInNewContext(code, {
      exports: module.exports, module, console, Buffer, process, Intl,
      setTimeout, clearTimeout, setInterval, clearInterval, ...globals,
      require(name) {
        if (name in externals) return externals[name];
        if (name in overrides) return overrides[name];
        if (!name.startsWith('.')) return require(name);
        const base = path.resolve(path.dirname(absolute), name);
        const target = [base, base + '.ts', base + '.tsx'].find(p => existsSync(p) && /\.tsx?$/.test(p));
        if (!target) throw new Error(`Cannot resolve ${name} from ${file}`);
        return load(target);
      },
    }, { filename: absolute });
    return module.exports;
  }
  return load;
}
/** Resolve legacy component-level mocks by module identity, even after moving imports. */
function createClientLoader(modules = {}, globals = {}) {
  const overrides = {};
  for (const [name, value] of Object.entries(modules)) {
    if (!name.startsWith('.')) { overrides[name] = value; continue; }
    const base = path.resolve(ROOT, 'client', name);
    const target = [base + '.ts', base + '.tsx', base].find(file => existsSync(file) && /\.tsx?$/.test(file));
    if (target) overrides[path.relative(ROOT, target)] = value;
  }
  const load = createLoader(overrides, globals);
  return file => load(path.join('client', file));
}
module.exports = { createLoader, createClientLoader, theme, plain, ready };
