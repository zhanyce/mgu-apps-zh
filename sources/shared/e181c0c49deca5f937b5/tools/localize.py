"""Fixed-language packages. Add a locales/<tag>.json catalog to build another language."""
# Translation by: 抖音 小白科技杂物社 / BiliBili 小白151 / GitHub JackieZ123430
import copy
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
LOCALES = ROOT / 'kit/runtime/locales'
APP_LOCALES = LOCALES / 'apps'


def normalize_language(language):
    """Accept regional Korean CLI tags while keeping one catalog/package identity."""
    return 'ko' if language.lower().replace('_', '-') in ('ko', 'ko-kr') else language


def credit(language):
    """A translation's credit (corner, settings rows, entry comment), shipped only in that language's
    builds: kit/localization/credit.<language>.json. None when the language has no credit file."""
    path = ROOT / 'kit/localization' / ('credit.%s.json' % language)
    return json.loads(path.read_text(encoding='utf-8')) if language != 'en' and path.exists() else None


def credit_name(language):
    """Settings-row name of a translation credit; Chinese keeps its original CN_CREDITS."""
    return 'CN_CREDITS' if language == 'zh-CN' else language.split('-')[0].upper() + '_CREDITS'


def zh_credit():
    return credit('zh-CN')


def languages():
    tags = {p.stem for p in LOCALES.glob('*.json')}
    tags.update(p.stem for p in APP_LOCALES.glob('*/*.json'))
    return ['en'] + sorted(tags - {'en'})


def read_app_catalog(path):
    if not re.fullmatch(r'[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|[0-9]{3}))?', path.stem) or path.stem == 'en' or normalize_language(path.stem) != path.stem:
        raise ValueError(f'{path}: use a language tag such as it, pt-BR or zh-Hant')

    def unique(pairs):
        entries = {}
        for key, value in pairs:
            if key in entries:
                raise ValueError(f'{path}: duplicate English key {key!r}')
            entries[key] = value
        return entries

    entries = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique)
    if not isinstance(entries, dict) or any(not k.strip() or not isinstance(v, str) for k, v in entries.items()):
        raise ValueError(f'{path}: expected English labels mapped to translation strings')
    translated = {k: v for k, v in entries.items() if v.strip()}
    if not translated:
        raise ValueError(f'{path}: enter at least one translation')
    return translated


def load_locale(language, app_id=None):
    if language not in languages():
        raise ValueError('Unknown language: ' + language)
    base = LOCALES / (language + '.json')
    words = json.loads(base.read_text(encoding='utf-8')) if language != 'en' and base.is_file() else {}
    if language != 'en' and app_id:
        overlay = APP_LOCALES / app_id / (language + '.json')
        if overlay.is_file():
            words.update(read_app_catalog(overlay))
    return words


def text(value, words):
    s = str(value)
    return words.get(s, s).replace(' (default)', ' ' + words.get('(default)', '(default)'))


def package_version(version, language):
    revisions = json.loads((Path(__file__).parent / 'locale-revisions.json').read_text(encoding='utf-8'))
    return version if language == 'en' else version + '-' + language.lower().replace('-', '.') + '.' + str(revisions.get(language, 1))


def localize_spec(spec, language):
    language = normalize_language(language)
    words = load_locale(language, spec['id'])
    s = copy.deepcopy(spec)
    s['version'] = package_version(s['version'], language)
    s['title'] = text(s['title'], words)
    for screen in s.get('screens', []):
        if 'title' in screen:
            screen['title'] = text(screen['title'], words)
        for button in screen.get('buttons', []):
            button[1] = text(button[1], words)
        for item in screen.get('items', []):
            if len(item) > 2 and isinstance(item[2], str):
                item[2] = text(item[2], words)
    for setting in s.get('settings', []):
        setting['label'] = text(setting['label'], words)
        # 额外设置按原始组名匹配。中文组名在绘制时翻译，保留匹配所需的键。
        if 'group' in setting and language != 'zh-CN':
            setting['group'] = text(setting['group'], words)
        if 'labels' in setting:
            setting['labels'] = {k: text(v, words) for k, v in setting['labels'].items()}
        for option in setting.get('options', []):
            option[1] = text(option[1], words)
    return s


def unicode_resources(ui, strings, language='en', prefix='SID_CN_STATIC_', app_id=None):
    """Localize static resources; give initial Text cells stable Unicode StringIds (prefix + a number)."""
    words = load_locale(language, app_id)
    counter = [0]

    def visit(obj):
        if isinstance(obj, dict):
            value = obj.get('value')
            if obj.get('type') == 'Text' and isinstance(value, str) and value:
                sid = prefix + '%04d' % counter[0]
                counter[0] += 1
                strings[sid] = value
                obj.update(value=sid, type='StringId')
            else:
                for item in obj.values():
                    visit(item)
        elif isinstance(obj, list):
            for item in obj:
                visit(item)

    visit(ui)
    for key in strings:
        strings[key] = text(strings[key], words)
        if credit(language) and key.endswith('_' + credit_name(language) + '_TITLE'):
            strings[key] = credit(language)['settingsTitle']
    for n in range(256):
        strings['SID_CN_DYNAMIC_%04d' % n] = ''
    if len(strings) > 1024:
        raise ValueError('HMI string bundle exceeds the verified 1024-resource budget')
