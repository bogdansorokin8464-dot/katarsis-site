/* Быстрые броски прямо с листа используют существующий движок правил, а не отдельную формулу. */
(() => {
  'use strict';
  const view = document.getElementById('view-sheet');
  const modifier = document.getElementById('check-modifier');
  const edge = document.getElementById('check-edge');
  const roll = document.getElementById('check-roll');
  const originalResult = document.getElementById('check-result');
  if (!view || !modifier || !edge || !roll || !originalResult) return;
  const tools = document.createElement('section');
  tools.className = 'sheet-quick-roll portal-no-print';
  tools.setAttribute('aria-label', 'Быстрые броски с листа');
  tools.innerHTML = '<div><b>Броски прямо с листа</b><small>Нажмите к20 рядом с характеристикой или навыком. Результат не меняет здоровье и действия.</small></div><label>Условия броска <select aria-label="Преимущество или помеха"></select></label><p role="status" aria-live="polite">Выберите характеристику или навык на листе.</p>';
  const conditions = tools.querySelector('select');
  for (const option of edge.options) conditions.append(option.cloneNode(true));
  const result = tools.querySelector('[role=status]');
  const anchor = view.querySelector('.portal-sheet-tools');
  if (anchor) anchor.after(tools);
  const preview = document.createElement('iframe');
  preview.className = 'sheet-paper-preview portal-no-print';
  preview.title = 'Печатный вид текущего персонажа';
  preview.setAttribute('sandbox', '');
  preview.hidden = true;
  tools.after(preview);
  const previewButton = document.createElement('button');
  previewButton.type = 'button';
  previewButton.className = 'portal-button';
  previewButton.textContent = 'Печатный вид листа';
  previewButton.setAttribute('aria-pressed', 'false');
  tools.append(previewButton);
  previewButton.addEventListener('click', () => {
    const show = preview.hidden;
    if (show) {
      const sheets = [...document.querySelectorAll('.sheet')].map(sheet => sheet.cloneNode(true));
      const sourceBoxes = [...document.querySelectorAll('.sheet input[type=checkbox]')];
      const copyBoxes = sheets.flatMap(sheet => [...sheet.querySelectorAll('input[type=checkbox]')]);
      copyBoxes.forEach((box, i) => { box.disabled = true; box.toggleAttribute('checked', !!sourceBoxes[i]?.checked); });
      for (const sheet of sheets) {
        sheet.querySelectorAll('[contenteditable]').forEach(el => { el.textContent = el.textContent; el.removeAttribute('contenteditable'); });
        sheet.querySelectorAll('script, button, select, textarea, input:not([type=checkbox])').forEach(el => el.remove());
      }
      const styles = [...document.querySelectorAll('head style')].slice(0, 25).map(el => el.outerHTML).join('');
      preview.srcdoc = '<!doctype html><html lang="ru"><head><meta charset="utf-8">' + styles + '<style>html,body{margin:0;background:#e9e2e7;overflow:auto}.sheet{margin:12px auto!important;box-shadow:0 4px 16px #38234422}.photo-ph small{display:none}.photo:has(img[src]) .photo-ph{display:none}</style></head><body>' + sheets.map(sheet => sheet.outerHTML).join('') + '</body></html>';
    }
    preview.hidden = !show;
    view.classList.toggle('sheet-paper-previewing', show);
    previewButton.textContent = show ? 'Вернуться к редактированию' : 'Печатный вид листа';
    previewButton.setAttribute('aria-pressed', String(show));
  });
  function quick(kind, name) {
    const value = kind + ':' + name;
    if (![...modifier.options].some(option => option.value === value)) { result.textContent = 'Не удалось найти проверку «' + name + '».'; return; }
    modifier.value = value;
    modifier.dispatchEvent(new Event('change', { bubbles: true }));
    edge.value = conditions.value;
    edge.dispatchEvent(new Event('change', { bubbles: true }));
    const target = document.getElementById('check-ac');
    if (target) { target.value = ''; target.dispatchEvent(new Event('input', { bubbles: true })); }
    if (roll.disabled) { result.textContent = 'Для «' + name + '» сначала заполните значение в листе.'; return; }
    roll.click();
    result.textContent = name + ': ' + (originalResult.textContent.trim() || 'Бросок выполнен.');
  }
  function addButton(container, kind, name) {
    if (!name || container.querySelector('.sheet-roll-button')) return;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'sheet-roll-button portal-no-print';
    button.textContent = 'к20'; button.title = 'Бросить: ' + name; button.setAttribute('aria-label', 'Бросить: ' + name);
    button.addEventListener('click', () => quick(kind, name));
    container.append(button);
  }
  document.querySelectorAll('.sheet .stat').forEach(el => addButton(el, 'save', el.querySelector('.nm')?.textContent.trim()));
  document.querySelectorAll('.sheet .skill-item').forEach(el => addButton(el, 'skill', el.querySelector('label')?.textContent.trim()));
})();
