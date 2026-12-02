/* Независимый пустой печатный бланк: не запускает код листа и не трогает сохранённого героя. */
(async () => {
  const area = document.getElementById('blank-sheets');
  const button = document.getElementById('blank-print');
  try {
    const response = await fetch('/play/index.html');
    if (!response.ok) throw new Error('Не удалось загрузить шаблон.');
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    const styles = [...doc.querySelectorAll('head style')].slice(0, 25);
    for (const style of styles) document.head.insertBefore(style.cloneNode(true), document.getElementById('blank-layout'));
    const sheets = [...doc.querySelectorAll('.sheet')];
    if (sheets.length !== 2) throw new Error('Шаблон листа изменился.');
    for (const sheet of sheets) {
      sheet.querySelectorAll('[contenteditable]').forEach(el => { el.textContent = ''; el.removeAttribute('contenteditable'); });
      sheet.querySelectorAll('input[type=checkbox]').forEach(el => { el.checked = false; el.removeAttribute('checked'); el.disabled = true; });
      sheet.querySelectorAll('.pip').forEach(el => el.classList.remove('on'));
      sheet.querySelectorAll('script, button, select, textarea, input:not([type=checkbox]), .photo img').forEach(el => el.remove());
      sheet.querySelectorAll('#armor-pips, #armor-absorb, #armor-slots').forEach(el => { el.textContent = ''; });
    }
    area.replaceChildren(...sheets);
    button.disabled = false;
    button.addEventListener('click', () => window.print());
  } catch (error) {
    area.textContent = error instanceof Error ? error.message : 'Не удалось загрузить бланк.';
  }
})();
