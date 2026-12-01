"""Insert vocation Пророк into canonical HTML and the public play page. Idempotent."""
from pathlib import Path
import html
import json

root = Path(__file__).resolve().parents[1]
prophet = json.loads((root / 'scripts' / 'prophet.json').read_text(encoding='utf-8'))
NAME = 'Пророк'


def patch_js_literal(text, marker, updater):
    token = f'const {marker} = '
    start = text.index(token) + len(token)
    data, length = json.JSONDecoder().raw_decode(text[start:])
    updater(data)
    dumped = json.dumps(data, ensure_ascii=False, indent=2)
    return text[:start] + dumped + text[start + length:]


def patch_json_script(text, script_id, updater):
    needle = f'id="{script_id}"'
    idx = text.index(needle)
    open_tag = text.index('>', idx) + 1
    close_tag = text.index('</script>', open_tag)
    data = json.loads(text[open_tag:close_tag])
    updater(data)
    dumped = json.dumps(data, ensure_ascii=False)
    return text[:open_tag] + dumped + text[close_tag:]


def replace_script_file(text, script_id, source):
    needle = f'id="{script_id}"'
    idx = text.index(needle)
    open_tag = text.index('>', idx) + 1
    close_tag = text.index('</script>', open_tag)
    return text[:open_tag] + source.read_text(encoding='utf-8') + text[close_tag:]


def guide_card(index, data):
    g = data['guide']
    role = data.get('role', '')
    e = html.escape
    role_html = f'<p class="vocation-role">{e(role)}</p>' if role else ''
    actions = ''.join(f'<li>{e(a)}</li>' for a in g['actions'])
    return (
        f'<details class="vocation-guide" id="vocation-guide-{index}" data-vocation="{e(NAME)}">'
        f'<summary><h3>{e(NAME)}</h3><span>{e(g["ritualName"])}</span></summary>'
        f'<div class="vocation-guide-body">{role_html}'
        f'<h4>Ритуал · {e(g["ritualName"])}</h4><p>{e(g["ritual"])}</p>'
        f'<p class="vocation-guide-caption">Во время короткого или длинного отдыха. Один обычный к6 снятия стресса за завершённый отдых, без дополнительного броска за ритуал.</p>'
        f'<h4>Пример хода</h4><p><b>Выбранные умения:</b> {e(" и ".join(g["chosen"]))}.</p>'
        f'<ol class="vocation-actions">{actions}</ol>'
        f'<p><b>Реакция:</b> {e(g["reaction"])}</p>'
        f'<p class="vocation-guide-caption">{e(g["note"])}</p>'
        f'</div></details>'
    )


def details_span(text, marker):
    idx = text.index(marker)
    start = text.rindex('<details', 0, idx)
    end = text.index('</details>', idx) + len('</details>')
    return start, end


def insert_guide(text, vocations):
    card = guide_card(list(vocations).index(NAME), vocations[NAME])
    marker = f'id="vocation-guide-{list(vocations).index(NAME)}"'
    if marker in text:
        start, end = details_span(text, marker)
        return text[:start] + card + text[end:]
    start, end = details_span(text, 'id="vocation-guide-29"')
    return text[:end] + card + text[end:]


def patch_counts(text):
    replacements = [
        ('справочник 232 способности', 'справочник 237 способности'),
        ('<strong>232</strong>', '<strong>237</strong>'),
        ('Все 232 способности', 'Все 237 способности'),
        ('25 глав · 30 призваний · 31 навык', '25 глав · 31 призвание · 31 навык'),
        ('30 призваний · найди своё', '31 призвание · найди своё'),
        ('<strong>30</strong><span>уникальных<br/>призваний', '<strong>31</strong><span>уникальных<br/>призваний'),
        (
            'у Вора, Шамана, Носителя Духа и Стрелка — по четыре',
            'у Вора, Шамана, Носителя Духа, Стрелка и Пророка — по четыре',
        ),
    ]
    for old, new in replacements:
        if old in text:
            text = text.replace(old, new)
        elif new not in text:
            raise SystemExit(f'missing phrase: {old}')
    return text


def patch_html(path):
    text = path.read_text(encoding='utf-8')

    def add_vocation(data):
        data[NAME] = {
            'skills': prophet['skills'],
            'key': prophet['key'],
            'role': prophet['role'],
            'guide': prophet['guide'],
            'printKey': prophet['printKey'],
        }

    text = patch_js_literal(text, 'VOCATION_DATA', add_vocation)
    start = text.index('const VOCATION_DATA = ') + len('const VOCATION_DATA = ')
    vocations, _ = json.JSONDecoder().raw_decode(text[start:])
    assert NAME in vocations
    text = insert_guide(text, vocations)

    def desk(meta):
        meta['vocations'][NAME] = (
            'Ключ: ' + vocations[NAME]['key'][0] + ' · '
            + ', '.join(skill[0] for skill in vocations[NAME]['skills'][:2])
        )

    text = patch_json_script(text, 'desk-choice-data', desk)
    text = replace_script_file(text, 'fullplay-script', root / 'scripts' / 'fullplay.js')
    text = replace_script_file(text, 'workbench-script', root / 'scripts' / 'workbench.js')
    text = patch_counts(text)
    path.write_text(text, encoding='utf-8')
    print('patched', path.relative_to(root), 'bytes', path.stat().st_size)


def patch_guides():
    path = root / 'scripts' / 'vocation-guides.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    data[NAME] = prophet['guide']
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('guides', len(data))


def patch_reworked():
    path = root / 'scripts' / 'reworked-vocations.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    data[NAME] = {
        'role': prophet['role'],
        'key': prophet['key'],
        'skills': prophet['skills'],
        'printKey': prophet['printKey'],
    }
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('reworked vocations', list(data))


if __name__ == '__main__':
    patch_guides()
    patch_reworked()
    for rel in ('КАТАРСИС.html', 'web/play/index.html'):
        patch_html(root / rel)
