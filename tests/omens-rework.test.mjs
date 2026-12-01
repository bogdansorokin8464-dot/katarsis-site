import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const extract = (html, marker) => {
  const token = `const ${marker} = `;
  const start = html.indexOf(token) + token.length;
  return JSON.parse(html.slice(start, start + jsonLength(html.slice(start))));
};
function jsonLength(text) {
  JSON.parse; // keep import-free decoder via recursive scan
  let depth = 0, inString = false, escape = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  throw new Error('unterminated JSON');
}

const expected = JSON.parse(read('scripts/reworked-omens.json'));
const forbidden = [
  'требует уточнения',
  'Новая пассивная выгода вместо неё не назначена',
  'точный радиус',
  'длительность проклятия уточняет',
  'не различает своих и чужих',
  'Длань рун',
];

for (const path of ['web/play/index.html', 'КАТАРСИС.html']) {
  test(`rewritten omens are canonical in ${path}`, () => {
    const html = read(path);
    const omens = extract(html, 'OMEN_DATA');
    const vocations = extract(html, 'VOCATION_DATA');
    assert.equal(omens['Мудрость'].bonus, '+2 к проверкам против Стресса (Срыв).');
    assert.equal(omens['Проклятие'].bonus, 'Можно тратить ФЗ вместо Вдохновения (1 ФЗ = 1 вдохновение).');
    assert.deepEqual(omens['Мудрость'].skills, expected['Мудрость'].skills);
    assert.deepEqual(omens['Проклятие'].skills, expected['Проклятие'].skills);
    const blob = JSON.stringify(omens['Мудрость']) + JSON.stringify(omens['Проклятие']);
    for (const phrase of forbidden) assert.equal(blob.includes(phrase), false, phrase);
    assert.match(omens['Проклятие'].skills[2][2], /6 м/);
    assert.match(omens['Проклятие'].skills[2][2], /Сл 10 \+ ваш модификатор Проклятия/);
    assert.equal(omens['Мудрость'].skills.some((skill) => skill[0] === 'Руны'), false);
    assert.equal(omens['Проклятие'].skills.some((skill) => skill[0] === 'Устойчивость'), false);
    assert.match(vocations['Выродок'].key[2], /Лика изгоя/);
    assert.doesNotMatch(vocations['Выродок'].key[2], /Лика изгоя и Слова страха/);
    assert.equal(vocations['Пророк'].key[0], 'Гадание');
    assert.deepEqual(vocations['Пророк'].skills.map((skill) => skill[0]), ['Виденный удар', 'Нить рока', 'Приговор', 'Как сказано']);
    assert.match(vocations['Пророк'].key[1], /1–3 стресса/);
    assert.equal(Object.keys(vocations).length, 31);
  });
}

test('landing preview shows the rewritten first three skills', () => {
  const html = read('web/index.html');
  const start = html.indexOf('id="omen-preview-data"');
  const jsonStart = html.indexOf('>', start) + 1;
  const jsonEnd = html.indexOf('</script>', jsonStart);
  const data = JSON.parse(html.slice(jsonStart, jsonEnd));
  assert.deepEqual(data['Мудрость'].skills, ['Знамения', 'Мыслить как мудрец', 'Цена решения']);
  assert.deepEqual(data['Проклятие'].skills, ['Глаза иных', 'Тело Стравоса', 'Слово страха']);
  assert.equal(data['Мудрость'].bonus, expected['Мудрость'].bonus);
  assert.equal(data['Проклятие'].bonus, expected['Проклятие'].bonus);
});
