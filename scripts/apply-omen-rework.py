"""Patch Wisdom and Curse omen kits in canonical HTML and the public play page.
Idempotent. Does not rebuild assets from the 26 MiB source.
"""
from pathlib import Path
import json

root = Path(__file__).resolve().parents[1]
omens = json.loads((root / 'scripts' / 'reworked-omens.json').read_text(encoding='utf-8'))
forbidden = (
    'требует уточнения',
    'требует авторского уточнения',
    'Новая пассивная выгода вместо неё не назначена',
    'точный радиус',
    'длительность проклятия уточняет',
    'не различает своих и чужих',
    'Длань рун',
    'Устойчивость',
)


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
    dumped = json.dumps(data, ensure_ascii=False, indent=2)
    return text[:open_tag] + dumped + text[close_tag:]


def patch_omen_data(data):
    for name, payload in omens.items():
        assert name in data, name
        assert payload['bonus'] == data[name]['bonus'], name
        assert payload['god'] == data[name]['god'], name
        assert len(payload['skills']) == 7, name
        data[name]['skills'] = payload['skills']


def patch_vocation_data(data):
    key = data['Выродок']['key']
    key[2] = key[2].replace(
        'До оплаты Лика изгоя и Слова страха запишите цели, дальность, длительность и условия сопротивления с Мастером.',
        'До оплаты «Лика изгоя» запишите цели, дальность, длительность и условия сопротивления. «Слово страха» знамения Проклятия использует свои указанные параметры.',
    )


def patch_proposals(items):
    by = {item['id']: item for item in items}
    by['stress']['text'] = (
        'максимум стресса трактуется как личный порог Срыва, исходно 10, минимум 1. '
        'Уже записанное снижение порога хранится вручную в отдельном поле и само не восстанавливается. '
        'Во имя веры ограничивает получаемый стресс значением 10, но не отменяет проверку при достижении личного порога. '
        'Уменьшение порога и ограничение 10 — разные эффекты. '
        'Безумие больше не уменьшает порог: реакция + 1 вдохновение, затем текущий стресс на дополнительный или впитываемый урон, 1:1.'
    )
    by['definitions']['text'] = by['definitions']['text'].replace(
        'У Лика изгоя и Слова страха параметры и сопротивление должны быть согласованы до оплаты.',
        'У Лика изгоя параметры и сопротивление должны быть согласованы до оплаты.',
    )


def patch_html(path):
    text = path.read_text(encoding='utf-8')
    text = patch_js_literal(text, 'OMEN_DATA', patch_omen_data)
    text = patch_js_literal(text, 'VOCATION_DATA', patch_vocation_data)
    text = patch_json_script(text, 'fullplay-proposal-data', patch_proposals)
    blob_start = text.index('const OMEN_DATA = ')
    blob = text[blob_start:text.index('const VOCATION_DATA = ', blob_start)]
    for name in omens:
        for skill in omens[name]['skills']:
            assert skill[0] in blob, skill[0]
    for phrase in forbidden:
        assert phrase not in blob, phrase
    path.write_text(text, encoding='utf-8')
    print('patched', path.relative_to(root), 'bytes', path.stat().st_size)


def patch_landing():
    path = root / 'web' / 'index.html'
    text = path.read_text(encoding='utf-8')

    def update(data):
        for name, payload in omens.items():
            data[name]['bonus'] = payload['bonus']
            data[name]['skills'] = [skill[0] for skill in payload['skills'][:3]]

    text = patch_json_script(text, 'omen-preview-data', update)
    path.write_text(text, encoding='utf-8')
    print('patched landing preview')


def patch_proposals_file():
    path = root / 'scripts' / 'fullplay-proposals.json'
    items = json.loads(path.read_text(encoding='utf-8'))
    patch_proposals(items)
    path.write_text(json.dumps(items, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('patched proposals json')


if __name__ == '__main__':
    patch_proposals_file()
    for rel in ('КАТАРСИС.html', 'web/play/index.html'):
        patch_html(root / rel)
    patch_landing()
