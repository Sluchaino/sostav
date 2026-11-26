import { readFile } from 'node:fs/promises';
import { createBlankScene } from '../.build/editor/model.js';
import { inspectSvg } from './svg.mjs';

export const siteCatalog = JSON.parse(await readFile(new URL('../public/library/catalog.json', import.meta.url), 'utf8'));
export const texts = new Map();

function asset(url, width, height, shapes, paintRoles) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes}</svg>`;
  texts.set(url, svg);
  return { url, ...inspectSvg(svg), paintRoles };
}

const definitions = [
  ['flower-vase', 'Ваза с цветами', ['цветы', 'благодарность'], 90, 170],
  ['book', 'Книга', ['учёба', 'исследование'], 300, 150],
  ['wallet', 'Кошелёк', ['деньги'], 210, 130],
  ['lamp', 'Лампа', ['свет'], 105, 180],
  ['coin', 'Монета', ['деньги', 'вознаграждение'], 55, 55],
  ['headphones', 'Наушники', ['музыка', 'умение слушать'], 215, 170],
  ['puzzle', 'Пазлы', ['решение'], 120, 110],
  ['folder', 'Папка', ['работа'], 245, 135],
  ['pen', 'Ручка', ['записи', 'авторство'], 35, 150],
  ['phone', 'Телефон', ['смартфон'], 115, 220],
];
const baseColors = siteCatalog.palettes[0].colors;
const base = baseColors['background.base'];
const primary = baseColors['object.primary'];
const ink = baseColors['neutral.ink'];

function objectVariant(id, size, role, width, height) {
  const fill = role === 'main' ? primary : base;
  return asset(
    `${id}/${size}/${role}`, width, height,
    `<path d="M0 0H${width}L0 ${height}Z" fill="${fill}" stroke="${ink}"/>`,
    { [base]: 'background.base', [ink]: 'neutral.ink', ...(role === 'main' ? { [primary]: 'object.primary' } : {}) },
  );
}

export const catalog = {
  ...siteCatalog,
  retiredObjectIds: [],
  objects: definitions.map(([id, name, tags, width, height]) => ({
    id, name, tags,
    variants: Object.fromEntries(['S', 'L'].map(size => {
      const factor = size === 'S' ? 0.5 : 1;
      return [size, Object.fromEntries(['main', 'secondary'].map(role => [
        role, objectVariant(id, size, role, width * factor, height * factor),
      ]))];
    })),
  })),
  backgrounds: siteCatalog.palettes.map(({ id, name }) => ({
    id, name, paletteId: id,
    variants: Object.fromEntries([['S', 500], ['L', 1000]].map(([size, side]) => [
      size, asset(`background/${id}/${size}`, side, side, `<rect width="${side}" height="${side}" fill="${base}"/>`, { [base]: 'background.base' }),
    ])),
  })),
};

export function createExample(id) {
  const [formatId, objectIds] = {
    learning: ['square', ['book', 'phone']],
    finance: ['landscape', ['wallet', 'coin']],
    music: ['portrait', ['flower-vase', 'headphones']],
  }[id];
  return {
    ...createBlankScene(), name: id, formatId,
    objects: objectIds.map((objectId, index) => ({
      instanceId: `example-${objectId}`, objectId, role: 'main',
      x: 0.4 + index * 0.2, y: 0.45 + index * 0.1, rotation: index * 8,
    })),
  };
}

export function customProject() {
  const id = 'custom-triangle';
  return {
    ...createBlankScene(),
    customObjects: [{
      id, name: 'Треугольник', tags: [], meanings: [],
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path fill="#FF0000" d="M0 0H40L0 40Z"/></svg>',
      paintRolesByRole: { main: { '#FF0000': 'object.primary' }, secondary: { '#FF0000': 'background.base' } },
    }],
    objects: ['main', 'secondary'].map((role, index) => ({
      instanceId: role, objectId: id, role, x: 0.3 + index * 0.4, y: 0.5, rotation: 0,
    })),
  };
}
