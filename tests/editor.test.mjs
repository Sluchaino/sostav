import { catalog, texts, createExample, customProject, siteCatalog } from './fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { createBlankScene, readScene, validateScene, moveLayer, reduceHistory, compositionScale } from '../.build/editor/model.js';
import { customLibrary, customTexts } from '../.build/library/custom.js';
import { exportSvg, preparedSvg } from '../.build/editor/svg.js';
import { selectObject } from '../.build/library/index.js';
import { inspectSvg } from './svg.mjs';

globalThis.DOMParser = DOMParser;
globalThis.XMLSerializer = XMLSerializer;
const parse = text => new DOMParser().parseFromString(text, 'image/svg+xml');
const paths = root => Array.from(root.getElementsByTagName('path')).map(path => path.getAttribute('d'));
const objectGroups = doc => Array.from(doc.getElementsByTagName('g')).filter(group => group.hasAttribute('data-object-id'));

test('site exports uploaded artwork and opens legacy projects without bundled SVGs', async () => {
  const site = siteCatalog;
  assert.deepEqual(site.objects, []);
  assert.deepEqual(site.backgrounds, []);
  const project = customProject();
  const mixed = { ...project, objects: [...createExample('learning').objects, ...project.objects] };
  const scene = readScene(mixed, site);
  assert.deepEqual(scene.objects, project.objects);
  assert.deepEqual(scene.customObjects, project.customObjects);
  const doc = parse(exportSvg(customLibrary(site, scene.customObjects), customTexts(new Map(), scene.customObjects), scene));
  assert.equal(objectGroups(doc).length, scene.objects.length);
  const blank = parse(exportSvg(site, new Map(), createBlankScene()));
  assert.equal(blank.getElementsByTagName('rect').length, 1);
  assert.equal(objectGroups(blank).length, 0);
});

test('synthetic scenes export valid vector scenes with the original geometry intact', () => {
  for (const example of ['learning', 'finance', 'music']) {
    const scene = createExample(example);
    validateScene(scene, catalog);
    const svg = exportSvg(catalog, texts, scene);
    const summary = inspectSvg(svg);
    const format = catalog.formats.find(item => item.id === scene.formatId);
    assert.equal(summary.width, format.width);
    assert.equal(summary.height, format.height);
    assert.ok(!svg.includes('<image'));
    assert.ok(!svg.includes('selection-outline'));
    const doc = parse(svg);
    const groups = objectGroups(doc);
    assert.equal(groups.length, scene.objects.length);
    for (let i = 0; i < groups.length; i++) {
      const instance = scene.objects[i];
      const asset = selectObject(catalog, instance.objectId, scene.size, instance.role);
      assert.deepEqual(paths(groups[i]), paths(parse(texts.get(asset.url))));
      assert.equal(groups[i].getAttribute('data-object-id'), instance.objectId);
    }
  }
});

test('background accents obey roles, transparency removes the background and dimensions follow format', () => {
  const scene = createExample('learning');
  scene.paletteId = 'aqua'; scene.formatId = 'landscape';
  const doc = parse(exportSvg(catalog, texts, scene));
  const background = Array.from(doc.getElementsByTagName('g')).find(g => g.getAttribute('id') === 'background');
  const paints = inspectSvg(new XMLSerializer().serializeToString(background.getElementsByTagName('svg')[0])).colors;
  assert.ok(paints.includes('#E2F2EC'));
  assert.ok(!paints.includes('#B74D69'));
  assert.equal(doc.documentElement.getAttribute('width'), '1200');
  assert.equal(doc.documentElement.getAttribute('height'), '630');
  scene.backgroundVisible = false;
  assert.ok(!exportSvg(catalog, texts, scene).includes('id="background"'));
  const scales = objectGroups(doc).map(g => /scale\(([^)]+)\)/.exec(g.getAttribute('transform'))[1]);
  assert.equal(new Set(scales).size, 1);
  assert.equal(Number(scales[0]), compositionScale(catalog, scene));
});

test('duplicated SVG definitions and local references get unique prefixes per instance', () => {
  const asset = selectObject(catalog, 'phone', 'L', 'main');
  const text = '<svg xmlns="http://www.w3.org/2000/svg" width="797" height="462" viewBox="0 0 797 462"><defs><linearGradient id="paint"><stop stop-color="#EEEAF8"/></linearGradient><clipPath id="clip"><rect width="20" height="20"/></clipPath></defs><g clip-path="url(#clip)"><path d="M0 0Z" fill="url(#paint)"/></g></svg>';
  const palette = catalog.palettes.find(p => p.id === 'peach');
  for (const prefix of ['first', 'second']) {
    const result = new XMLSerializer().serializeToString(preparedSvg(catalog, asset, text, palette, 'object', prefix));
    const inspected = inspectSvg(result);
    assert.deepEqual(inspected.definitionIds, [prefix + '-paint', prefix + '-clip']);
    assert.ok(result.includes(`url(#${prefix}-paint)`));
    assert.ok(result.includes(`url(#${prefix}-clip)`));
    assert.ok(result.includes('#F8E9DB'));
  }
});

test('custom palette projects round-trip and recolor both objects and background', () => {
  const scene = createExample('learning');
  const palette = structuredClone(catalog.palettes[0]);
  palette.id = 'custom'; palette.name = 'Новая'; palette.colors['background.base'] = '#123456'; palette.colors['object.primary'] = '#FEDCBA';
  scene.customPalettes = [palette]; scene.paletteId = 'custom';
  const restored = JSON.parse(JSON.stringify(scene)); validateScene(restored, catalog);
  const svg = exportSvg(catalog, texts, restored);
  assert.ok(svg.includes('#123456')); assert.ok(svg.includes('#FEDCBA'));
  assert.ok(!svg.includes('#EEEAF8')); assert.ok(!svg.includes('#FFCC84'));
});

test('project validation rejects unknown objects, invalid coordinates, duplicate ids and bad palettes', () => {
  const scene = createExample('learning');
  for (const mutate of [
    value => { value.objects[0].objectId = 'missing'; },
    value => { value.objects[0].x = Number.NaN; },
    value => { value.objects[0].x = 11; },
    value => { value.objects.push(structuredClone(value.objects[0])); },
    value => { value.objects[0].instanceId = '"><script>'; },
    value => { value.size = 'XL'; },
    value => { value.compositionScale = 0; },
    value => { value.paletteId = 'missing'; },
    value => { value.customPalettes = [catalog.palettes[0]]; },
  ]) { const bad = structuredClone(scene); mutate(bad); assert.throws(() => validateScene(bad, catalog)); }
});

test('history restores the entire scene, caps undo, and clears redo after a new edit', () => {
  const initial = createExample('learning');
  const changed = { ...initial, paletteId: 'aqua' };
  let history = { past: [], present: initial, future: [] };
  history = reduceHistory(history, { type: 'commit', value: changed });
  history = reduceHistory(history, { type: 'undo' }); assert.deepEqual(history.present, initial);
  history = reduceHistory(history, { type: 'redo' }); assert.deepEqual(history.present, changed);
  history = reduceHistory(history, { type: 'undo' });
  history = reduceHistory(history, { type: 'commit', value: { ...initial, name: 'Другой проект' } }); assert.equal(history.future.length, 0);
  for (let i = 0; i < 80; i++) history = reduceHistory(history, { type: 'commit', value: { ...initial, name: String(i) } });
  assert.equal(history.past.length, 60);
});

test('layer changes affect export order and cannot move beyond the scene stack', () => {
  const scene = createExample('learning');
  const moved = moveLayer(scene, 'example-phone', -1);
  assert.deepEqual(objectGroups(parse(exportSvg(catalog, texts, moved))).map(g => g.getAttribute('data-object-id')), ['phone', 'book']);
  assert.equal(moveLayer(scene, 'example-book', -1), scene);
});
