#!/usr/bin/env python3
"""MGU App Kit build: apps/<id>/app.json + main.js  ->  installable app.

    python3 kit/tools/build.py            # build every app in apps/
    python3 kit/tools/build.py car_vitals # just one

Produces in dist/:
    <id>@<ver>.mgu   install bundle for deploy/mgu-app-install.sh (VM and car)
    <id>@<ver>.tgz   npm-format package (the platform's preinstalled_apps format)
    <id>/            the staged tree (handy for inspection)

The RHMI layout (application.xml + uiDescription.json) is GENERATED from the
"screens" + "settings" in app.json, using only widget templates that BMW's own
apps use on this firmware (see reference/rhmi-widget-cells.md).
"""
import gzip, json, os, re, shutil, sys, tarfile, tempfile, uuid
from xml.sax.saxutils import escape
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pack_data  # noqa: E402
from localize import unicode_resources, localize_spec, load_locale, languages, credit, credit_name, normalize_language

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
KIT = os.path.join(ROOT, 'kit')
APPS = os.path.join(ROOT, 'apps')
DIST = os.path.join(ROOT, 'dist')
SDK = os.path.join(ROOT, 'oap-sdk')
NS = uuid.UUID('6b1d3a52-8f0e-4c4b-9a77-0d0c4d4e5f10')

LANGS = ['ar_AE', 'cs_CZ', 'da_DK', 'de_DE', 'el_GR', 'en_GB', 'en_US', 'es_ES', 'fi_FI', 'fr_FR', 'he_IL',
         'hu_HU', 'id_ID', 'it_IT', 'ja_JP', 'ko_KR', 'nb_NO', 'nl_NL', 'no_NO', 'pl_PL', 'pt_BR', 'pt_PT',
         'ro_RO', 'ru_RU', 'sk_SK', 'sl_SI', 'sv_SE', 'th_TH', 'tr_TR', 'uk_UA', 'vi_VN', 'zh_CN', 'zh_TW']

NATIVE = ['certmgr', 'codings', 'ecu', 'nare_logging', 'necemapaths', 'personalization',
          'smrf-native-cpp', 'someip', 'wscpp-client']

# The cluster's shown time, for the car's time zone (kit/runtime/carclock.js).
CLOCK_IFACE, CLOCK_FIELD = 'de.bmw.infotainment.KombiIF', 'statusShowTimeDate'
# the controller for every app, for a head unit whose HMI has no controller gate (kit/runtime/display.js frontCcu)
CCU_IFACE, CCU_FIELD = 'de.bmw.infotainment.controlelements.FrontCCU', 'statusRotaryEncoderState'
# Platform proxies every OAP app needs (same set BMW's apps declare).
PLATFORM_PROXIES = {
    "de.bmw.infotainment.hmi.entrypoint.EntryPoint": "*",
    "de.bmw.infotainment.hmi.entrypoint.EntryPointManager": "*",
    "de.bmw.infotainment.hmi.remote.RemoteHmi": "*",
    "de.bmw.infotainment.hmi.remote.RemoteHmiApplication": "*",
    "de.bmw.infotainment.hmi.resourcemanagement.ResourceBundle": "*",
    "de.bmw.infotainment.hmi.resourcemanagement.ResourceManager": "*",
    "de.bmw.infotainment.hmi.resourcemanagement.StringBundle": "*",
    "de.bmw.infotainment.hmi.usecasemanagement.UseCaseInstance": "*",
    "de.bmw.infotainment.hmi.usecasemanagement.UseCaseProvider": "*",
    "de.bmw.infotainment.hmi.usecasemanagement.UseCaseRegistry": {
        "attributes": {"useCaseIds": "r"}, "broadcasts": ["registryUpdate"], "instances": "*", "methods": ["getProvider"]},
    "de.bmw.infotainment.lifecycle.lifecycle.Lifecycle": {"attributes": {"powerStateDetailed": "rs"}, "instances": "Front"},
    "de.bmw.infotainment.personalization.SessionManager": "*",
    "de.bmw.infotainment.personalization.UserAccount": {
        "attributes": {"firstName": "rs", "gcid": "rs", "id": "r", "name": "rs", "type": "r"},
        "broadcasts": ["requestUpdateConnectedDriveCredentials"], "instances": "*"},
    "de.bmw.infotainment.dataprivacy.privacysettings.PrivacySettings": {
        "attributes": {"allSettings": "rs"}, "instances": "1",
        "methods": ["addOrUpdateSetting", "setDynamicAvailable", "setDynamicEnable"]},
    "de.bmw.infotainment.telematic.oap.AppBookmarks": {"instances": ["${userId}"], "methods": ["registerBookmark"]},
    "de.bmw.infotainment.telematic.oap.PrivateEntryPoint": {
        "instances": ["${userId}"], "methods": ["registerEntryPoint", "unregisterEntryPoint", "setSelected", "setAvailability"]},
    "de.bmw.infotainment.telematic.oap.WakeUpOnDemand": {"instances": ["${userId}"], "methods": ["registerParticipant", "unregisterParticipant"]},
    "de.bmw.infotainment.telematic.oap.WodControl": {"instances": "${userId}", "methods": ["offerService", "stopOfferingService"]},
    "de.bmw.infotainment.telematic.oapcontroller.OAPController": "*",
    # iDrive 8's platform interfaces: an oap-sdk from an iDrive 8 unit (MainApp-21) builds its RHMI, resources and
    # entry point on these and stops when their files are missing from the app's someipInterfaces (issue #152).
    # Both units' catalogs have them (as the MGU Store's own app lists them).
    "de.bmw.infotainment.hmi.entrypoint2.EntryPoint2": "*",
    "de.bmw.infotainment.hmi.entrypoint2.EntryPointManager2": "*",
    "de.bmw.infotainment.hmi.remote2.RemoteHmi2": "*",
    "de.bmw.infotainment.hmi.remote2.RemoteHmiApplication2": "*",
    "de.bmw.infotainment.hmi.resourcemanagement2.ResourceManager2": "*",
    "de.bmw.infotainment.hmi.resourcemanagement2.ResourceBundle2": "*",
    "de.bmw.infotainment.hmi.resourcemanagement2.StringBundle2": "*",
    "de.bmw.infotainment.hmi.usecasemanagement.UseCaseContext": "*",
    "de.bmw.infotainment.telematic.oap.PrivateEntryPoint2": {"instances": ["${userId}"], "methods": ["genericMethod"]},
    "de.bmw.infotainment.telematic.provisioning.Provisioning": {
        "broadcasts": ["provisioningDataJSON"], "instances": "1", "methods": ["getValueJSON", "setFilterForProvisioningData"]},
    "de.bmw.infotainment.vehicle.Vehicle": {"attributes": {"statusNewCurrentUnitsStatusExt": "rs"}, "instances": "1"},
    "de.bmw.infrastructure.EnvironmentalInformation": {"attributes": {"UnitBN2020": "rs"}, "instances": "1"},
    "org.genivi.nodestatemanager.Consumer": {
        "broadcasts": ["ShutdownEvents", "SessionStateChanged"], "instances": "NSMConsumer",
        "methods": ["LifecycleRequestComplete", "RegisterShutdownClient", "UnRegisterShutdownClient"]},
}
PLATFORM_SERVICES = {
    "de.bmw.infotainment.telematic.oap.AppStatus": {"instances": ["${userId}"]},
    "de.bmw.infotainment.telematic.oap.TriggersControl": {"instances": ["${userId}"]},
}

# property ids (RhmiConstants): Enabled=1 Visible=2 Focusable=3 ParentState=9
WIDGETS = {
    'graphic':   ('label', 'LT_Label_1Graphic_Scalable', {2: 1, 3: 0}),
    # Focusable=3: the HMI then reports focus changes (the kit's slim bar shows the focused button)
    'barbutton': ('button', 'LT_Button_1Row_Laptimer', {3: 3}),
    'header':    ('label', 'LT_Label_Header_1Row', {2: 1, 3: 0}),
    'text':      ('label', 'LT_Label_1Row', {2: 1, 3: 0}),
    'text3':     ('label', 'LT_Label_3Row_1TextDyn', {2: 1, 3: 0}),
    # menu rows: Visible=1, Focusable=2 - as in BMW's smartinterior menus
    'button':    ('button', 'LT_Button_1Row', {2: 1, 3: 2}),
    'iconbutton': ('button', 'LT_Button_1Row_1IconLeft', {2: 1, 3: 2}),
    'twocol':    ('button', 'LT_Button_1Row_2Col7030_2Text', {2: 1, 3: 2}),
    # settings: label on the 1st row, value on the 2nd, each the full width (BMW's parking app
    # settings use it in an LT_State_Wide); the 70/30 one-row columns cut both off
    'tworow':    ('button', 'LT_Button_2Row_2Text', {2: 1, 3: 2}),
    'checkbox':  ('checkBox', 'LT_CheckBox_1Row', {2: 1, 3: 2}),
    'scroll':    ('label', 'LT_ScrollLabel_UnlimitedRow_TextDyn', {2: 1, 3: 1}),
    'laptimer':  ('label', 'LT_Label_Laptimer', {3: 0}),
}

# iDrive 8 (Hmi8): only the widgets the MGU Store's own app runs with there - LT_State_Wide_List states,
# LT_Button_MediaEntry_1Row buttons (cells PrimaryText / FrequencyText ...), LT_ScrollLabel labels and a
# label without a widget for a picture. Every button is a list row: a state has no button bar.
STATE8 = 'LT_State_Wide_List'
BUTTON8 = ('button', 'LT_Button_MediaEntry_1Row', {2: 1, 3: 3})
LABEL8 = ('label', 'LT_ScrollLabel', {2: 1, 3: 0})
WIDGETS8 = dict({k: LABEL8 for k in ('header', 'text', 'text3', 'scroll', 'laptimer')},
                **{k: BUTTON8 for k in ('barbutton', 'button', 'iconbutton', 'twocol', 'tworow', 'checkbox')},
                graphic=('label', None, {2: 1, 3: 0}))
# a hidden label in the first state of the iDrive 8 description: the app knows by it which cells to write
HMI8_MARK = 'KIT_HMI_ID8'
HMI8_MARK_ID = 990      # outside the ids build_ui counts up (one space for states, groups and components)
# iDrive 7 cells -> iDrive 8's (kit/runtime/mgu.js maps the app's writes the same way)
CELLS8 = {'Text': 'PrimaryText', 'Text1stRow': 'PrimaryText', 'Text1stCol': 'PrimaryText',
          'Text2ndRow': 'FrequencyText', 'Text2ndCol': 'FrequencyText'}


def row8(row, button):
    """An iDrive 7 row's cells as iDrive 8's: a button's as LT_Button_MediaEntry_1Row's, a label keeps Text."""
    if not button:
        return {k: v for k, v in row.items() if k != 'Graphic'}
    out = {CELLS8.get(k, k): v for k, v in row.items()}
    out.setdefault('PrimaryText', {'value': '', 'type': 'Text'})
    second = 'FrequencyText' in out
    out.setdefault('FrequencyText', {'value': '', 'type': 'Text'})
    out.update({'FrequencyVisible': {'value': second, 'type': 'Bool'}, 'IconVisible': {'value': False, 'type': 'Bool'},
                'ProgressVisible': {'value': False, 'type': 'Bool'}, 'IsPlaying': {'value': False, 'type': 'Bool'}})
    return out


def u(app, what):
    return str(uuid.uuid5(NS, app + ':' + what))


class Ids:
    def __init__(self):
        self.n = 0

    def __call__(self):
        self.n += 1
        return self.n


def sid(app, key):
    return 'SID_' + re.sub(r'[^A-Z0-9]+', '_', (app + '_' + key).upper()).strip('_')


ENTRIES_MAX = 3


def entries_of(spec):
    """app.json "entries" (T219, I159): tiles of the app's own past its main one, e.g. a one-press action, as
    [{"name": "SAVE", "title": "Save the log", "iconGlyph": "SL", "map": false}, ...]. name: A to Z, 0 to 9 and _, one
    per app; title: the tile's text; iconGlyph: its icon's letters (or apps/<id>/icon_<name in lower case>.png);
    map: false for a tile that does its job without opening the app's screen (the kit's side, in app-spec.json).
    A wrong one stops the build: the unit would show a tile that does nothing."""
    raw = spec.get('entries') or []
    if not isinstance(raw, list) or len(raw) > ENTRIES_MAX:
        raise SystemExit('"entries" is a list of at most %d tiles, not %r' % (ENTRIES_MAX, raw))
    out, seen = [], set()
    for e in raw:
        name = e.get('name') if isinstance(e, dict) else None
        if not isinstance(name, str) or not re.match(r'^[A-Z][A-Z0-9_]{0,23}$', name) or name == 'ENTRY' or name in seen:
            raise SystemExit('an entry needs its own "name" (A to Z, 0 to 9, _; not ENTRY), not %r' % (e,))
        if not isinstance(e.get('title'), str) or not e['title'].strip():
            raise SystemExit('entry %s needs a "title"' % name)
        if 'map' in e and not isinstance(e['map'], bool):
            raise SystemExit('entry %s: "map" is true or false, not %r' % (name, e['map']))
        if 'iconGlyph' in e and (not isinstance(e['iconGlyph'], str) or not e['iconGlyph'].strip()):
            raise SystemExit('entry %s: "iconGlyph" is a few letters, not %r' % (name, e['iconGlyph']))
        seen.add(name)
        out.append({'name': name, 'title': e['title'], 'iconGlyph': e.get('iconGlyph', e['title'][:2]), 'map': e.get('map', True)})
    return out


def entry_points(spec, app_id, icon):
    """The package's entry points: the app's own tile first, then one per app.json entry, each with its own uuid, text
    and icon (named as entry_icons() makes them), in that order under it."""
    base = {'insertionStateId': 20974, 'insertionFocusId': 2, 'insertionMode': 'INSERT_BELOW', 'insertionPriority': 0,
            'previewType': 'NONE', 'bookmarkable': True, 'private': False, 'appearance': 'DEFAULT', 'isGroupHeader': False,
            'insertionGroup': 0}
    eps = [dict({'name': app_id.upper() + '_ENTRY', 'uuid': u(app_id, 'entry'), 'textId': sid(app_id, 'TITLE'),
                 'icon': icon, 'insertionOrder': 0}, **base)]
    for k, e in enumerate(entries_of(spec)):
        eps.append(dict({'name': app_id.upper() + '_' + e['name'], 'uuid': u(app_id, 'entry:' + e['name']),
                         'textId': sid(app_id, 'ENTRY_' + e['name']), 'icon': entry_icon(app_id, e), 'insertionOrder': k + 1}, **base))
    return eps


def entry_icon(app_id, e):
    return '%s_%s_icon.png' % (app_id, e['name'].lower())


def entry_spec(spec):
    """What the kit gets in app-spec.json of each entry: its name, uuid and whether it opens the app (map)."""
    return [{'name': e['name'], 'uuid': u(spec['id'], 'entry:' + e['name']), 'map': e['map']} for e in entries_of(spec)]


def hmi_text(s):
    """Keep Unicode: unicode_resources converts these cells to StringId before packaging."""
    return str(s)


def setting_options(s):
    """(values, labels) of a choice / number setting, in order - the drop-down's rows.
    "markDefault": true adds " (default)" to the default's row; "labels": {"0": "Auto"} names
    single number values (shown as is, no unit)."""
    if s['type'] == 'choice':
        values, labels = [o[0] for o in s['options']], [o[1] for o in s['options']]
    else:
        steps = s.get('steps') or []
        unit = (' ' + s['unit']) if s.get('unit') else ''
        named = s.get('labels') or {}
        # "unitBy" + "units" (kit/runtime/sheet.js numberText): the HMI's rows are fixed here, so they name
        # the value in every unit ("215 kW / 288 hp / 292 PS")
        alts = [u for u in (s.get('units') or {}).values()] if s.get('unitBy') else []
        def text(v):
            if alts and isinstance(v, (int, float)):
                return ' / '.join([('%g' % v) + unit] + ['%d %s' % (int(v * u.get('mul', 1) + u.get('add', 0) + 0.5), u['unit']) for u in alts])
            return ('%g' % v) + unit
        values, labels = list(steps), [named.get('%g' % v, text(v)) for v in steps]
    if s.get('markDefault'):
        labels = [lb + ' (default)' if v == s.get('default') else lb for v, lb in zip(values, labels)]
    return values, labels



def fetch_assets(adir, assets):
    """Large files an app needs but git doesn't keep (app.json "assets"): downloaded once, checked by SHA-256."""
    import hashlib, io, urllib.request, zipfile
    sha = lambda b: hashlib.sha256(b).hexdigest()
    for a in assets:
        dst = os.path.join(adir, a['file'])
        if os.path.exists(dst) and sha(open(dst, 'rb').read()) == a['sha256']:
            continue
        print('  fetching %s from %s' % (a['file'], a['url']))
        data = urllib.request.urlopen(a['url'], timeout=300).read()
        if a.get('zipSha256') and sha(data) != a['zipSha256']:
            sys.exit('%s: download does not match its SHA-256' % a['url'])
        if a.get('zipMember'):
            data = zipfile.ZipFile(io.BytesIO(data)).read(a['zipMember'])
        if sha(data) != a['sha256']:
            sys.exit('%s: file does not match its SHA-256' % a['file'])
        open(dst, 'wb').write(data)


def build_ui(spec, language='en', hmi='ID7'):
    """screens/settings -> (application.xml, uiDescription.json, strings, screen meta) for hmi 'ID7' or 'ID8'
    (the same ids and names on both)"""
    id8 = hmi == 'ID8'
    app = spec['id']
    nid = Ids()
    strings = {sid(app, 'TITLE'): spec['title']}
    # the other tiles' texts (T219), beside the title, as the title is
    for e in entries_of(spec):
        strings[sid(app, 'ENTRY_' + e['name'])] = e['title']
    xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<application>']
    ui = {'schemaVersion': '1.3.0', 'containers': {}}
    screens = list(spec.get('screens', []))
    # a "menu" screen with "settings": true shows the settings itself: no separate settings screen
    if spec.get('settings') and not any(sc.get('settings') is True for sc in screens):
        screens.append({'name': 'SETTINGS', 'kind': 'settings', 'title': 'Settings'})
    state_ids = {}
    for scr in screens:
        state_ids[scr['name']] = None
    main_id = None

    def comp(kind, name, rows=None, extra_props=None, cells=None):
        ctype, widget, props = (WIDGETS8 if id8 else WIDGETS)[kind]
        cid = nid()
        p = dict(props)
        p.update(extra_props or {})
        if id8 and rows is not None:
            rows = [row8(r, ctype == 'button') for r in rows]
        x = [f'            <component id="{cid}" type="{ctype}"' + (f' widget="{widget}">' if widget else '>')]
        x += [f'                <property id="{k}" value="{v}"/>' for k, v in p.items()]
        x.append('            </component>')
        c = {'type': ctype, 'name': name}
        pj = {}
        if 2 in p: pj['Visible'] = {'value': p[2], 'type': 'UInt'}
        if 3 in p: pj['Focusable'] = {'value': p[3], 'type': 'UInt'}
        if pj: c['properties'] = pj
        if rows is not None: c['rows'] = rows
        if cells is not None: c['cells'] = cells
        return cid, x, c

    def text_row(key, text, cell='Text'):
        s = sid(app, key)
        strings[s] = text
        return {cell: {'value': s, 'type': 'StringId'}}

    def settings_items(items):
        for s in spec['settings']:
            if s.get('hidden'):
                continue
            name = 'SET_' + s['key'].upper()
            if s['type'] == 'bool':
                row = text_row('SET_' + s['key'], s['label'])
                if id8:     # a row with the label and On / Off (the app writes it)
                    row = {'Text1stRow': row['Text'], 'Text2ndRow': {'value': '', 'type': 'Text'}}
                items.append(comp('checkbox', name, rows=[row]))
            elif s['type'] in ('choice', 'number'):
                # a drop-down with every value, as BMW's parking app settings: rows = options
                # (ItemText), HeaderText = the setting, SelectedItem = the chosen row (mgu.js sets it)
                values, labels = setting_options(s)
                if id8:
                    items.append(comp('tworow', name, rows=[{'Text1stRow': {'value': hmi_text(s['label']), 'type': 'Text'},
                                                            'Text2ndRow': {'value': '', 'type': 'Text'}}]))
                    continue
                did = nid()
                items.append((did, [f'            <component id="{did}" type="dropDownMenu"/>'], {
                    'type': 'dropDownMenu', 'name': name,
                    'rows': [{'ItemText': {'value': hmi_text(lb), 'type': 'Text'}} for lb in labels],
                    'cells': {'HeaderText': {'value': hmi_text(s['label']), 'type': 'Text'},
                              'SelectedItem': {'value': values.index(s['default']) if s['default'] in values else 0, 'type': 'UInt'}},
                }))
            else:
                strings[sid(app, 'SET_' + s['key'])] = s['label']
                items.append(comp('tworow', name, rows=[{'Text1stRow': {'value': s['label'], 'type': 'Text'},
                                                        'Text2ndRow': {'value': '', 'type': 'Text'}}]))
        # Translated builds with a credit file only: credit for the translation (localize.py keeps its title)
        if credit(language):
            name = credit_name(language)
            credit_title, credit_link = sid(app, name + '_TITLE'), sid(app, name + '_LINK')
            strings[credit_title], strings[credit_link] = credit(language)['settingsTitle'], credit(language)['settingsLink']
            items.append(comp('tworow', name, rows=[{
                'Text1stRow': {'value': credit_title, 'type': 'StringId'},
                'Text2ndRow': {'value': credit_link, 'type': 'StringId'},
            }]))
        # the project's own credit, last row
        repo_title, repo_link = sid(app, 'REPO_CREDITS_TITLE'), sid(app, 'REPO_CREDITS_LINK')
        strings[repo_title] = 'iDrive 7 custom apps'
        strings[repo_link] = 'GitHub cauliflowermossgrape · github.com/cauliflowermossgrape/idrive7-apps'
        items.append(comp('tworow', 'REPO_CREDITS', rows=[{
            'Text1stRow': {'value': repo_title, 'type': 'StringId'},
            'Text2ndRow': {'value': repo_link, 'type': 'StringId'},
        }]))

    for scr in screens:
        cid = nid()
        state_ids[scr['name']] = cid
        kind = scr.get('kind', 'list')
        # canvas = M Laptimer's state; menus = the state BMW uses for its
        # clickable lists (LT_State_Wide only renders a single text block)
        # settings: the wide state (full screen width), as BMW's own settings lists
        # menu: an app's own main menu (buttons, then its settings), in the same wide state
        widget = 'LT_State_Laptimer' if kind == 'canvas' else 'LT_State_Wide' if kind in ('settings', 'menu') else 'LT_State_Regular_ContentHidden'
        # embed (iDrive 7): the A4A page state, which mgu-render-hmi turns into an app box the HMI keeps still
        # (no status-bar overlay flipping between full and normal), as the MGU Store does
        if kind == 'canvas' and scr.get('embed'):
            # 'full': mgu-render's whole-screen page (its PR 382), the HMI's strip and < over the app
            widget = 'LT_State_A4A_StockExchange' if scr.get('embed') == 'full' else 'LT_State_A4A_WelcomeApp'
        if id8:
            widget = STATE8
        cont = {'type': 'state', 'name': scr['name'], 'components': {}}
        x = [f'    <container id="{cid}" type="state" widget="{widget}">']
        # iDrive 8: no state has a parent (Hmi8 refuses a description with a parent that has one of its own,
        # and its BACK closes a parent with the state)
        if main_id is not None and scr.get('parent', True) and not id8:
            x.append(f'        <property id="9" value="{main_id}"/>')
            cont['properties'] = {'ParentState': {'value': main_id, 'type': 'UInt'}}
        groups = []
        if kind == 'canvas':
            items = []
            gid, gx, gc = comp('graphic', scr.get('graphic', scr['name'] + '_GFX'), rows=[{'Graphic': {'value': '', 'type': 'Text'}}])
            items.append((gid, gx, gc))
            groups.append(('List', items))
            bar = []
            for b in scr.get('buttons', []):
                bid, bx, bc = comp('barbutton', b[0], rows=[text_row(b[0], b[1])])
                bar.append((bid, bx, bc))
            if bar and id8:
                items += bar
                nid()           # the Bar group's id on iDrive 7: every later id the same on both
            elif bar:
                groups.append(('Bar', bar))
        elif kind == 'settings':
            items = []
            settings_items(items)
            groups.append(('List', items))
        else:   # list / menu: components from "items" (a menu adds the settings after them)
            items = []
            for it in scr.get('items', []):
                kindi, name = it[0], it[1]
                label = it[2] if len(it) > 2 else ''
                if kindi == 'twocol':
                    rows = [{'Text1stCol': {'value': label, 'type': 'Text'}, 'Text2ndCol': {'value': '', 'type': 'Text'}}]
                elif kindi in ('graphic',):
                    rows = [{'Graphic': {'value': '', 'type': 'Text'}}]
                elif kindi == 'laptimer':
                    rows = [{}]
                else:
                    rows = [text_row(name, label)] if label else [{'Text': {'value': '', 'type': 'Text'}}]
                items.append(comp(kindi, name, rows=rows))
            if kind == 'menu' and scr.get('settings'):
                settings_items(items)
            groups.append(('List', items))
        if id8 and main_id is None:
            mid = HMI8_MARK_ID
            groups[0][1].append((mid, [f'            <component id="{mid}" type="label" widget="LT_ScrollLabel">',
                                       '                <property id="2" value="0"/>', '                <property id="3" value="0"/>',
                                       '            </component>'],
                                 {'type': 'label', 'name': HMI8_MARK, 'properties': {'Visible': {'value': 0, 'type': 'UInt'},
                                  'Focusable': {'value': 0, 'type': 'UInt'}}, 'rows': [{'Text': {'value': '', 'type': 'Text'}}]}))
        tid = nid()
        groups.append(('Titlebar', [(tid, [f'            <component id="{tid}" type="title"/>'],
                                     {'type': 'title', 'name': scr['name'] + '_TITLE', 'rows': [text_row(scr['name'] + '_TITLE', scr.get('title', spec['title']))]})]))
        for gname, items in groups:
            gid = nid()
            x.append(f'        <layoutGroup id="{gid}" name="{gname}">')
            if gname != 'Titlebar':
                x.append('            <property id="3" value="1"/>')
            for (ccid, cx, cc) in items:
                x += cx
                cont['components'][str(ccid)] = cc
            x.append('        </layoutGroup>')
        x.append('    </container>')
        xml += x
        ui['containers'][str(cid)] = cont
        if main_id is None:
            main_id = cid
    xml.append('</application>')
    return '\n'.join(xml) + '\n', ui, strings, state_ids


FIND_MAX = 6


def find_rule(iface, rule):
    """An interface's "_find" in app.json, checked on every build (also the PC's), so a wrong one stops the build here
    and never on the head unit: {"names": [patterns, best first], "mode": "rs", "max": 6}. A field whose name differs
    per firmware (T461): at install the build adds the fields of this unit's catalog whose whole name matches a pattern
    (any case), best pattern first, at most "max" (6 at most), each only with the access "mode" asks and the unit has.
    Returns (compiled patterns, mode, max), or None when there is no rule."""
    if rule is None:
        return None
    names = rule.get('names') if isinstance(rule, dict) else None
    mode = rule.get('mode', 'rs') if isinstance(rule, dict) else None
    most = rule.get('max', FIND_MAX) if isinstance(rule, dict) else None
    if not (isinstance(names, list) and names and all(isinstance(n, str) and n for n in names)):
        raise SystemExit('_find of %s needs "names": a list of name patterns, not %r' % (iface, rule))
    if not (isinstance(mode, str) and mode and set(mode) <= set('rs')):
        raise SystemExit('_find of %s: "mode" is r, s or rs (a found field is never written), not %r' % (iface, mode))
    if not (isinstance(most, int) and not isinstance(most, bool) and 1 <= most <= FIND_MAX):
        raise SystemExit('_find of %s: "max" is 1 to %d, not %r' % (iface, FIND_MAX, most))
    try:
        # the whole name, written for any python 3 the unit may have (no re.fullmatch before 3.4)
        return [re.compile('(?:%s)\\Z' % n, re.IGNORECASE) for n in names], mode, most
    except re.error as e:
        raise SystemExit('_find of %s: %r is not a pattern (%s)' % (iface, names, e))


def manifest_for(spec):
    proxies = dict(PLATFORM_PROXIES)
    for iface, fields in spec.get('signals', {}).items():
        inst = fields.pop('_instances', '1') if isinstance(fields, dict) else '1'
        entry = {'instances': inst}
        if isinstance(fields, dict):
            attrs = {k: v for k, v in fields.items() if not k.startswith('_')}
            meths = fields.get('_methods')
            evts = fields.get('_broadcasts')
            # a method or broadcast written as one text instead of a list drops the whole interface on the unit, with
            # no word (F206): the build stops instead
            for key, value in (('_methods', meths), ('_broadcasts', evts)):
                if value is not None and not (isinstance(value, list) and all(isinstance(v, str) for v in value)):
                    raise SystemExit('%s of %s must be a list of names, not %r' % (key, iface, value))
            find_rule(iface, fields.get('_find'))
            if attrs: entry['attributes'] = attrs
            if meths: entry['methods'] = meths
            if evts: entry['broadcasts'] = evts
        else:
            entry = '*'
        proxies[iface] = entry
    # the car's time zone for every app (kit/runtime/carclock.js), beside the app's own KombiIF fields
    k = proxies.get(CLOCK_IFACE)
    if k is None:
        proxies[CLOCK_IFACE] = {'instances': '1', 'attributes': {CLOCK_FIELD: 'rs'}}
    elif isinstance(k, dict):
        k.setdefault('attributes', {}).setdefault(CLOCK_FIELD, 'rs')
    c = proxies.get(CCU_IFACE)
    if c is None:
        proxies[CCU_IFACE] = {'instances': '1', 'attributes': {CCU_FIELD: 'rs'}}
    elif isinstance(c, dict):
        c.setdefault('attributes', {}).setdefault(CCU_FIELD, 'rs')
    return {'proxies': proxies, 'services': PLATFORM_SERVICES}


# The interface catalog BMW's installer checks an app's SOME/IP manifest against (on iDrive 7). The Store builds our
# apps on the head unit itself, where it is; elsewhere (a PC build) there is none and nothing is taken out.
UNIT_CATALOG = os.environ.get('MGU_SOMEIP_CATALOG', '/etc/oap/someip/someip-interfaces.json')


def fit_to_unit(manifest, spec, catalog=None, found=None):
    """Takes out of manifest (in place) what this unit's interface catalog lacks, so BMW's installer accepts the app:
    BMW's generator refuses the whole app for one field, method, broadcast or instance its firmware's version of an
    interface doesn't have, or a field asked for with an access it lacks (issue #145: "Requested field
    'statusBattery2' not found in interface CDS", "Requested read for statusBattery2 but no getter available").
    Of any interface: missing fields, methods, broadcasts and instances go, and a field's r / s / w goes without
    its getter / notifier / setter (the field with none left). An interface the unit lacks altogether goes when
    app.json marks it "_optional" (any other is left for the Store, which drops it, or the installer, which says
    so). An interface left with nothing to use, or with no instance, goes too. Returns {what is missing: what the app loses}, for kit/missing-interfaces.json;
    {} without a catalog.
    Judged as the Store's check judges them (mgu-store deploy/unit/mgu-deploy.js someipProblems, which refuses the whole
    app for one problem): an interface's members include those of the interface it "extends" (and its base, up to 20
    deep), an interface whose base the unit lacks goes whole, a getter, notifier or setter counts only when it is set
    (not null, 0 or empty), a member only when its entry is, and an interface the unit has no instance map for goes
    whole even when the app asks for any instance. An interface's "_find" (find_rule) adds the unit's own fields that
    match; found, a dict, gets {interface: [the names added]}, for kit/found-signals.json."""
    path = catalog or UNIT_CATALOG
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, encoding='utf-8') as f:
            db = json.load(f)
        have, instance_ids = db.get('interfaces'), db.get('instanceIDs')
    except (OSError, ValueError, AttributeError):
        return {}
    if not isinstance(have, dict) or not have:
        return {}
    if not isinstance(instance_ids, dict):
        instance_ids = None
    signals = spec.get('signals', {})
    reason = {i: f.get('_optional') for i, f in signals.items() if isinstance(f, dict) and f.get('_optional')}
    proxies = manifest['proxies']
    missing = {}

    def is_set(v):
        """Set as the Store's JavaScript sees it: an empty map or list counts, null, false, 0 and '' do not."""
        return isinstance(v, (dict, list)) or bool(v)

    def table(x):
        """A catalog member list as {name: entry} (the catalog keeps a map; a list of {name} is taken too)."""
        if isinstance(x, dict):
            return x
        return {e.get('name'): e for e in (x or []) if isinstance(e, dict) and e.get('name')}

    def members(unit, part, depth=0):
        """An interface's members of one kind with those it inherits; LookupError(base) when a base is not on the unit."""
        base_name = unit.get('extends')
        base = have.get(base_name) if base_name and depth < 20 else None
        if base_name and not isinstance(base, dict):
            raise LookupError(base_name)
        out = dict(members(base, part, depth + 1)) if base is not None else {}
        out.update(table(unit.get(part)))
        return out

    for iface in list(signals):
        entry = proxies.get(iface)
        if entry is None:
            continue
        unit = have.get(iface)
        if not isinstance(unit, dict):
            if iface in reason:
                del proxies[iface]
                missing[iface] = reason[iface]
            continue
        if not isinstance(entry, dict):
            continue
        try:
            known_of = {part: {n for n, e in members(unit, part).items() if is_set(e)} for part in ('fields', 'methods', 'events')}
            fields = members(unit, 'fields')
        except LookupError as e:
            del proxies[iface]
            missing[iface + ': base interface ' + str(e.args[0])] = reason.get(iface) or 'these signals'
            continue
        if instance_ids is not None and not isinstance(instance_ids.get(iface), dict):
            del proxies[iface]
            missing[iface + ': instances'] = reason.get(iface) or 'these signals'
            continue
        gone = []
        # instances by name ('*' and the app's own '${userId}' are not looked up)
        inst = entry.get('instances')
        if instance_ids is not None and inst not in (None, '*'):
            known_inst = instance_ids.get(iface)
            asked = inst if isinstance(inst, list) else [inst]
            lost = [n for n in asked if '${' not in str(n) and not (isinstance(known_inst, dict) and known_inst.get(str(n)))]
            if lost:
                gone += ['instance ' + str(n) for n in lost]
                keep = [n for n in asked if n not in lost]
                if not keep:
                    del proxies[iface]
                    missing[iface + ': ' + ', '.join(gone)] = reason.get(iface) or 'these signals'
                    continue
                entry['instances'] = keep if isinstance(inst, list) else keep[0]
        # a field's access: r needs its getter, s its notifier, w its setter
        attrs = entry.get('attributes')
        if isinstance(attrs, dict):
            for n, mode in list(attrs.items()):
                f = fields.get(n)
                if not isinstance(f, dict) or not isinstance(mode, str):
                    continue
                left = ''.join(c for c in mode if c not in 'rsw' or is_set(f.get({'r': 'getter', 's': 'notifier', 'w': 'setter'}[c])))
                if left != mode:
                    gone.append('%s (%s)' % (n, ''.join(c for c in mode if c not in left)))
                    if left:
                        attrs[n] = left
                    else:
                        del attrs[n]
            if not attrs:
                del entry['attributes']
        for key, part in (('attributes', 'fields'), ('methods', 'methods'), ('broadcasts', 'events')):
            asked = entry.get(key)
            if not asked:
                continue
            known = known_of[part]
            lost = [n for n in asked if n not in known]
            if not lost:
                continue
            gone += lost
            if isinstance(asked, dict):
                entry[key] = {n: v for n, v in asked.items() if n in known}
            else:
                entry[key] = [n for n in asked if n in known]
            if not entry[key]:
                del entry[key]
        # "_find": the fields whose name differs per firmware, as this unit names them (T461)
        try:
            rule = find_rule(iface, signals[iface].get('_find') if isinstance(signals[iface], dict) else None)
        except SystemExit:
            rule = None                      # manifest_for checked it; never stop a build on the unit for it
        if rule:
            patterns, mode, most = rule
            attrs = entry.setdefault('attributes', {})
            took = []
            for p in patterns:
                for n in sorted(fields):
                    if len(took) >= most:
                        break
                    f = fields.get(n)
                    if n in attrs or n in took or not isinstance(f, dict) or not p.match(n):
                        continue
                    if all(is_set(f.get({'r': 'getter', 's': 'notifier'}[c])) for c in mode):
                        took.append(n)
            for n in took:
                attrs[n] = mode
            if not attrs:
                del entry['attributes']
            if found is not None and took:
                found[iface] = took
            if not took:
                gone.append('a field named like ' + ' or '.join(signals[iface]['_find']['names']))
        if gone:
            missing[iface + ': ' + ', '.join(gone)] = reason.get(iface) or 'these signals'
            if not any(entry.get(k) for k in ('attributes', 'methods', 'broadcasts')):
                del proxies[iface]
    return missing


def make_icon(spec, out, entry=None):
    """The tile's icon: apps/<id>/icon.png, else drawn from iconGlyph; an entry's (T219): icon_<name>.png, else its glyph."""
    src = os.path.join(APPS, spec['id'], 'icon_%s.png' % entry['name'].lower() if entry else 'icon.png')
    if os.path.exists(src):
        shutil.copy(src, out)
        return
    glyph = entry['iconGlyph'] if entry else spec.get('iconGlyph', spec['title'][:2])
    # rendered by the kit's own canvas (node) so no extra tooling is needed
    os.system(f'node "{os.path.join(HERE, "make_icon.js")}" "{glyph}" "{out}"')


WIDGET_COMPONENT_ID = 501


def build_start_widget(spec, app_id, icon_src, out, pkg_out=None, language='en'):
    """app.json "startWidget" -> rhmiDataStartWidget/ (installed format), the home-screen widget.

    With pkg_out, also the package format inside source/ (application.json with uiDescriptions
    and variantGroups, like the package's rhmiData). MainApp's AppManagement installs it the way
    it installs rhmiData (its config "rhmiDataStartWidget": source -> installed, then
    mergeVariants), so an app installed through MainApp from the .tgz alone, as the MGU Store
    does, gets its widget too. VERIFIED on a G05 (2026-11-03): after a Store install the widget
    is in the home screen's widget list. deploy/mgu-app-install.sh still copies the installed
    format beside source/ from the .mgu, as before.

    Same shape as BMW's own widgets on this firmware (Drive Recorder, Weather, News): a logical
    container with one startWidget component whose "Widget" cell names an HMI layout template.
    MainApp finds the folder by itself and offers the widget in the home screen's widget list;
    the app fills each placed widget (one "spawn" per widget) at runtime (kit/runtime/mgu.js)."""
    sw = spec['startWidget']
    name = sw.get('name', spec['title'])
    comp = app_id.upper() + '_WIDGET'
    sid_name = sid(app_id, 'WIDGET_NAME')
    icon = app_id + '_widget_icon.png'
    wuuid = u(app_id, 'start-widget')
    shutil.rmtree(out, ignore_errors=True)
    for d in ('uiDescription', 'strings', 'resources'):
        os.makedirs(os.path.join(out, d))
    app_json = {'schemaVersion': '1.3.0', 'application': {
        'uuid': wuuid, 'type': 'StartWidget', 'name': app_id + '_widget', 'vendor': spec.get('vendor', 'custom'),
        'version': '1.0', 'defaultLanguage': 'en_GB',
        'stringBundleUuid': u(app_id, 'sw-strings'), 'resourceBundleUuid': u(app_id, 'sw-resources'), 'entryPoints': [],
        'entryPointsStringBundleUuid': u(app_id, 'sw-ep-strings'), 'entryPointsResourceBundleUuid': u(app_id, 'sw-ep-resources'),
        'externalDialogStringBundleUuid': u(app_id, 'sw-ed-strings'),
        'bookmarkUuidPool': [u(app_id, 'sw-bookmarks'), 1, 2, 3, 4, 5, 6, 7]}}
    json.dump(app_json, open(os.path.join(out, 'application.json'), 'w', encoding='utf-8', newline='\n'), separators=(',', ':'))
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<application>\n'
           '    <container id="500" type="logical">\n        <layoutGroup id="502">\n'
           f'            <component id="{WIDGET_COMPONENT_ID}" type="startWidget">\n'
           f'                <property id="7" value="{wuuid}"/>\n'
           '            </component>\n        </layoutGroup>\n    </container>\n</application>\n')
    open(os.path.join(out, 'uiDescription', 'application.xml'), 'w', encoding='utf-8', newline='\n').write(xml)
    ui = {'schemaVersion': '1.3.0', 'containers': {'500': {'type': 'logical', 'name': 'startWidgetLogical', 'components': {
        str(WIDGET_COMPONENT_ID): {'type': 'startWidget', 'name': comp,
                                   'properties': {'UUID': {'value': wuuid, 'type': 'Text'}},
                                   'cells': {'Widget': {'value': sw.get('layout', 'LT_Table_OnlineApps_DriveRecorderWidget'), 'type': 'Text'},
                                             'SelectionName': {'value': sid_name, 'type': 'StringId'},
                                             'SelectionIcon': {'value': icon, 'type': 'ResourceId'}}}}}}}
    json.dump(ui, open(os.path.join(out, 'uiDescription', 'uiDescription.json'), 'w', encoding='utf-8', newline='\n'), indent=1)
    widget_strings = {sid_name: name}
    if language == 'zh-CN':
        widget_strings.update({'SID_CN_DYNAMIC_%04d' % n: '' for n in range(256)})
    for lang in LANGS:
        json.dump(widget_strings, open(os.path.join(out, 'strings', lang + '.json'), 'w', encoding='utf-8', newline='\n'), ensure_ascii=False)
    shutil.copy(icon_src, os.path.join(out, 'resources', icon))
    if pkg_out:
        shutil.rmtree(pkg_out, ignore_errors=True)
        os.makedirs(os.path.join(pkg_out, 'variantGroups', 'Common', 'texts'))
        os.makedirs(os.path.join(pkg_out, 'variantGroups', 'Common', 'images'))
        a = app_json['application']
        pj = {'schemaVersion': app_json['schemaVersion'], 'application': {k: a[k] for k in (
            'uuid', 'type', 'name', 'vendor', 'version', 'defaultLanguage', 'stringBundleUuid', 'resourceBundleUuid', 'entryPoints')}}
        # both HMIs, as rhmiData has (Paget96 Garage): an iDrive 8's MainApp found no description for its HMI in here
        pj['application']['uiDescriptions'] = [{'applicationFilePath': f'./uiDescriptions/{h}/application.xml',
                                                'uiDescriptionFilePath': f'./uiDescriptions/{h}/uiDescription.json', 'hmi': [h]}
                                               for h in ('ID7', 'ID8')]
        pj['application']['variantGroups'] = [{'stringsPath': './variantGroups/Common/texts',
                                               'resourcesPath': './variantGroups/Common/images', 'hmi': ['ID7', 'ID8'], 'brands': ['BMW']}]
        json.dump(pj, open(os.path.join(pkg_out, 'application.json'), 'w', encoding='utf-8', newline='\n'), indent=2)
        for h in ('ID7', 'ID8'):
            os.makedirs(os.path.join(pkg_out, 'uiDescriptions', h))
            open(os.path.join(pkg_out, 'uiDescriptions', h, 'application.xml'), 'w', encoding='utf-8', newline='\n').write(xml)
            json.dump(ui, open(os.path.join(pkg_out, 'uiDescriptions', h, 'uiDescription.json'), 'w', encoding='utf-8', newline='\n'), indent=1)
        for lang in LANGS:
            json.dump(widget_strings, open(os.path.join(pkg_out, 'variantGroups', 'Common', 'texts', lang + '.json'), 'w', encoding='utf-8', newline='\n'), ensure_ascii=False)
        shutil.copy(icon_src, os.path.join(pkg_out, 'variantGroups', 'Common', 'images', icon))
    return {'component': comp, 'layout': ui['containers']['500']['components'][str(WIDGET_COMPONENT_ID)]['cells']['Widget']['value']}


DISK_DEFAULT = 20971520   # maxDiskUsage of an app.json that sets none (the kit's default)
DISK_SPARE = 1048576      # what the unit adds beside the package: the SDK's two files and the app's first data


def drop_unread_locales(folder):
    """Every catalog in a package's kit/locales but garage/ goes (F298): the runtime reads only locale.json, which this
    build writes from them, and locales/garage/<lang>.json when the driver picks a language in Settings (i18n.js).
    The kit's tables (ko, zh-CN, ru, es, zh-TW, about 800 KB unpacked) and locales/apps were carried in every package."""
    if not os.path.isdir(folder):
        return
    for name in os.listdir(folder):
        if name == 'garage':
            continue
        p = os.path.join(folder, name)
        if os.path.isdir(p):
            shutil.rmtree(p)
        else:
            os.remove(p)


def check_disk(unpacked, limit):
    """The head unit refuses to install an app that unpacks past its maxDiskUsage (E_APP_MANAGER_MAX_DISK_USAGE_EXCEEDED,
    F206): a package whose size with the spare the unit adds reaches the limit is not built. Returns a warning line, or
    None, for a limit not over twice the package (the unit refuses its update: the new copy counts beside the old one)."""
    if unpacked + DISK_SPARE > limit:
        raise SystemExit('maxDiskUsage %d is too small: the package unpacks to %d bytes and the unit adds about %d; '
                         'the head unit would refuse to install it (E_APP_MANAGER_MAX_DISK_USAGE_EXCEEDED)'
                         % (limit, unpacked, DISK_SPARE))
    if limit <= 2 * unpacked:
        return ('  WARNING: maxDiskUsage %d is not over twice the package (%d bytes): the head unit would refuse its update'
                % (limit, 2 * unpacked))
    return None


def dir_bytes(path):
    """The size of every file under path, in bytes."""
    total = 0
    for folder, _, names in os.walk(path):
        for name in names:
            total += os.path.getsize(os.path.join(folder, name))
    return total


def stamp_font_keys(fonts):
    """Give every glyph atlas without a cacheKey one made from its own bytes (I368, T422).

    The renderer keeps all apps' atlases in one shared texture by id, and the id is family + size (+ cacheKey,
    kit/runtime/record.js atlasId). Two installed apps built from different atlas files of one name then shared one
    id, and one app drew with the other's glyph places. With the key from the content, the same file keeps one id in
    every app and a changed file gets its own. Files that carry a key (the Spanish, Cyrillic and CJK sets) keep it.
    The key goes in as text right after the opening brace, so the rest of the file stays byte for byte.
    """
    import hashlib
    if not os.path.isdir(fonts):
        return
    for name in sorted(os.listdir(fonts)):
        if not name.endswith('.json'):
            continue
        path = os.path.join(fonts, name)
        with open(path, 'rb') as file:
            body = file.read()
        try:
            atlas = json.loads(body.decode('utf-8'))
        except ValueError:
            continue
        if not isinstance(atlas, dict) or 'sizes' not in atlas or 'cacheKey' in atlas:
            continue
        start = body.index(b'{') + 1
        key = hashlib.sha256(body).hexdigest()[:16]
        rest = body[start:].lstrip()
        sep = b',' if not rest.startswith(b'}') else b''
        with open(path, 'wb') as file:
            file.write(body[:start] + b'"cacheKey":"' + key.encode('ascii') + b'"' + sep + body[start:])


def build(app_id, language='en', preview_only=False):
    language = normalize_language(language)
    if not preview_only and not all(os.path.isfile(os.path.join(SDK, name)) for name in ('index.js', 'package.json')):
        raise SystemExit('BMW oap-sdk is missing. Extract it from your own head unit with kit/tools/extract_sdk.js, '
                         'or use --preview-only for an offline preview (no installable package).')
    adir = os.path.join(APPS, app_id)
    spec = json.load(open(os.path.join(adir, 'app.json'), encoding='utf-8'))
    spec = localize_spec(spec, language)
    spec.setdefault('id', app_id)
    ver = spec['version']
    stage = os.path.join(DIST, app_id)
    # The source folder may use display casing; keep the installed identity stable.
    app_id = spec['id']
    shutil.rmtree(stage, ignore_errors=True)
    src = os.path.join(stage, 'source')
    os.makedirs(os.path.join(src, 'javascript', 'kit'))
    os.makedirs(os.path.join(src, 'config'))
    os.makedirs(os.path.join(src, 'node_modules', 'oap-sdk'))

    manifest = manifest_for(json.loads(json.dumps(spec)))
    found = {}
    missing = fit_to_unit(manifest, spec, found=found)
    for iface, names in found.items():
        print('  found on this unit for %s: %s' % (iface, ', '.join(names)))
    for what, loses in missing.items():
        print('  this unit has no %s - built without it: %s' % (what, loses))
    xml, uidesc, strings, state_ids = build_ui(spec, language)
    unicode_resources(uidesc, strings, language, app_id=app_id)
    xml8, uidesc8, strings8, state_ids8 = build_ui(spec, language, 'ID8')
    # its own slot names: the iDrive 7 description numbers more cells (the drop-downs' rows)
    unicode_resources(uidesc8, strings8, language, 'SID_CN_STATIC8_', app_id=app_id)
    assert state_ids8 == state_ids, 'iDrive 8 description must keep the iDrive 7 state ids'
    strings.update(strings8)
    if len(strings) > 1024:
        raise ValueError('HMI string bundle exceeds the verified 1024-resource budget (iDrive 7 + 8)')
    for lang, tbl in spec.get('strings', {}).items():
        strings.update(tbl)

    # --- source/ (the npm package) ---
    pkg = {
        'name': app_id, 'version': ver, 'description': spec.get('description', spec['title']),
        'main': 'javascript/app.js', 'private': False, 'author': spec.get('vendor', 'custom'), 'license': 'UNLICENSED',
        'engines': {'node': '>=8.7.0'},
        'oapAppSettings': {
            'maxDiskUsage': spec.get('maxDiskUsage', DISK_DEFAULT), 'cpuLimit': spec.get('cpuLimit', 60),
            'memoryThresholdKB': spec.get('memoryKB', 196608), 'priority': 'PRIO_LOW',
            'visibility': 'FOREGROUND', 'latencyClass': 'FOREGROUND', 'loggingId': spec['loggingId'],
            'userLoginRequired': False, 'backgroundPriority': 200, 'someipManifest': 'manifest.json',
        },
    }
    # app.json "autostart": the platform starts the app by itself (the Store's deploy tool lists it so); its
    # impl.background runs then, without screens
    if spec.get('autostart'):
        pkg['mguAppStartType'] = 'autostart'
    # app.json "internet": true: the Store's uplink gives this app the internet
    if spec.get('internet') is True:
        pkg['mguInternet'] = True
    json.dump(pkg, open(os.path.join(src, 'package.json'), 'w', encoding='utf-8', newline='\n'), indent=2)
    json.dump(manifest, open(os.path.join(src, 'manifest.json'), 'w', encoding='utf-8', newline='\n'), indent=2)
    shutil.copy(os.path.join(KIT, 'platform', 'permissions.json'), os.path.join(src, 'permissions.json'))
    json.dump({'name': app_id, 'version': ver, 'lockfileVersion': 1}, open(os.path.join(src, 'npm-shrinkwrap.json'), 'w', encoding='utf-8', newline='\n'))
    # the SDK merges this over its own config. Newer SDKs (27.x, extracted from a newer donor app) build the app's
    # screens and entry point only with these on, and some donors ship them off: the app then has no screens and
    # crashed (issue #39). Older SDKs (24.x) ignore them.
    json.dump({'rhmiLoadingEnabled': True, 'entryPointLoadingEnabled': True, 'settings': {app_id: spec.get('config', {})}},
              open(os.path.join(src, 'config', 'base.json'), 'w', encoding='utf-8', newline='\n'), indent=2)
    # app code
    fetch_assets(adir, spec.get('assets', []))
    for f in os.listdir(adir):
        if f.endswith('.js'):
            shutil.copy(os.path.join(adir, f), os.path.join(src, 'javascript', 'app.js' if f == 'main.js' else f))
        elif f.endswith(('.wasm', '.wad', '.bin')) or f in ('LICENSE', 'NOTICE'):
            # files the app reads as they are (doom: the game as WebAssembly, its data, its licences)
            shutil.copy(os.path.join(adir, f), os.path.join(src, 'javascript', f))
        elif os.path.isdir(os.path.join(adir, f)):
            # data folders go along as one compressed file, read with kit/runtime/pack.js
            # (e.g. dtc_scanner/dtc_db, the fault text database -> dtc_db.pack)
            raw, size, _ = pack_data.pack(os.path.join(adir, f), os.path.join(src, 'javascript', f + '.pack'))
            print('  %s/: %.1f MB packed to %.2f MB' % (f, raw / 1e6, size / 1e6))
        elif f.endswith('.pack') and not os.path.isdir(os.path.join(adir, f[:-5])):
            # a committed pack (e.g. dtc_scanner/dtc_db.pack); a local folder of the same name replaces it
            shutil.copy(os.path.join(adir, f), os.path.join(src, 'javascript', f))
            print('  %s (committed)' % f)
    # kit runtime
    if app_id == 'dtc_scanner' and language in ('zh-CN', 'ru'):
        module = 'build_diagnostic_zh' if language == 'zh-CN' else 'build_diagnostic_ru'
        catalog = __import__(module).catalog
        with tempfile.TemporaryDirectory(prefix='mgu-diagnostic-') as temporary:
            data = os.path.join(temporary, language + '.json')
            with open(data, 'w', encoding='utf-8', newline='\n') as file:
                json.dump(catalog(), file, ensure_ascii=False, separators=(',', ':'))
            pack_data.pack(temporary, os.path.join(src, 'javascript', 'diagnostic_i18n.pack'))
    kr = os.path.join(KIT, 'runtime')
    for f in os.listdir(kr):
        p = os.path.join(kr, f)
        if os.path.isdir(p):
            shutil.copytree(p, os.path.join(src, 'javascript', 'kit', f))
        else:
            shutil.copy(p, os.path.join(src, 'javascript', 'kit', f))
    if missing:
        # what fit_to_unit took out: the app logs it at each start (kit/runtime/mgu.js)
        json.dump(missing, open(os.path.join(src, 'javascript', 'kit', 'missing-interfaces.json'), 'w', encoding='utf-8', newline='\n'), indent=1)
    if found:
        # the fields "_find" took on this unit, best first, for the app to watch by the unit's own names (T461)
        with open(os.path.join(src, 'javascript', 'kit', 'found-signals.json'), 'w', encoding='utf-8', newline='\n') as f:
            json.dump(found, f, indent=1)
    if app_id != 'redline':
        # Barlow is only the gear on Redline's HUD layouts: other apps don't carry its atlas
        for name in ('gear_barlow.json', 'OFL-Barlow.txt'):
            p = os.path.join(src, 'javascript', 'kit', 'fonts', name)
            if os.path.exists(p):
                os.remove(p)
    drop_unread_locales(os.path.join(src, 'javascript', 'kit', 'locales'))
    if language == 'ru':
        shutil.copy(os.path.join(KIT, 'localization', 'fonts', 'cyrillic-ru.json'),
                    os.path.join(src, 'javascript', 'kit', 'fonts', 'cyrillic.json'))
    if language == 'es':
        # The Latin atlases with the Spanish letters added (kit/tools/bake_spanish.py); their own cacheKey
        # keeps them apart from an English app's atlases in the shared renderer.
        for name in ('label.json', 'bold.json', 'light.json', 'num.json'):
            shutil.copy(os.path.join(KIT, 'localization', 'fonts', 'es', name),
                        os.path.join(src, 'javascript', 'kit', 'fonts', name))
    if language == 'ko':
        # Korean and Chinese are separate fixed-language packages. Loading both large
        # atlases could fragment the renderer's two 1024x4096 glyph shelves.
        os.remove(os.path.join(src, 'javascript', 'kit', 'fonts', 'cjk.json'))
        for name in ('korean.json', 'OFL-NotoSansKR.txt'):
            shutil.copy(os.path.join(KIT, 'localization', 'fonts', name),
                        os.path.join(src, 'javascript', 'kit', 'fonts', name))
    if language == 'zh-TW':
        fonts = os.path.join(src, 'javascript', 'kit', 'fonts')
        # Keep the cjk family so the runtime splits this tall atlas into GPU pieces.
        for name, target in (('cjk-zh-TW.json', 'cjk.json'), ('OFL-NotoSansTC.txt', 'OFL-NotoSansTC.txt')):
            shutil.copy(os.path.join(KIT, 'localization', 'fonts', name), os.path.join(fonts, target))
    if language == 'zh-CN':
        # Diagnostic glyphs are Chinese-only; keep the English runtime atlas intact.
        if app_id == 'dtc_scanner':
            shutil.copy(os.path.join(KIT, 'localization', 'fonts', 'diagnostic-zh-CN.json'),
                        os.path.join(src, 'javascript', 'kit', 'fonts', 'cjk.json'))
    stamp_font_keys(os.path.join(src, 'javascript', 'kit', 'fonts'))
    if credit(language):
        # The translation credit in the installed entry code, as plain comments.
        entry = os.path.join(src, 'javascript', 'app.js')
        comment = ''.join('// %s\n' % line for line in credit(language)['comment'])
        with open(entry, 'rb') as file:
            body = file.read()
        with open(entry, 'wb') as file:
            file.write(comment.encode('utf-8') + body)
    rt_spec = {k: spec.get(k) for k in ('id', 'title', 'version', 'screens', 'settings', 'config', 'startWidget')}
    rt_spec['stateIds'] = state_ids
    if entries_of(spec):
        rt_spec['entries'] = entry_spec(spec)
    json.dump(rt_spec, open(os.path.join(src, 'javascript', 'kit', 'app-spec.json'), 'w', encoding='utf-8', newline='\n'), indent=1)
    locale = {'language': language, 'strings': load_locale(language, app_id)}
    if credit(language):
        locale['credit'] = credit(language)['corner']
    json.dump(locale, open(os.path.join(src, 'javascript', 'kit', 'locale.json'), 'w', encoding='utf-8', newline='\n'), ensure_ascii=False)
    # the head unit refuses an update when maxDiskUsage is not over twice the package (the new copy counts beside the
    # old one; idrive7-apps #10, #12), and every app's limit is taken from one budget for all apps (mgu-store #417): a
    # warning only, since the unit adds the SDK's two small files after this and data may count too
    unpacked = dir_bytes(src)
    limit = spec.get('maxDiskUsage', DISK_DEFAULT)
    print('  disk: %d bytes unpacked, maxDiskUsage %d' % (unpacked, limit))
    warning = check_disk(unpacked, limit)
    if warning:
        print(warning)
    if preview_only:
        print('%s %s: offline preview in %s (NO SDK, NOT INSTALLABLE)' % (app_id, ver, stage))
        return
    shutil.copy(os.path.join(SDK, 'index.js'), os.path.join(src, 'node_modules', 'oap-sdk', 'index.js'))
    shutil.copy(os.path.join(SDK, 'package.json'), os.path.join(src, 'node_modules', 'oap-sdk', 'package.json'))

    # --- rhmiData: package format (inside source/) and installed format ---
    icon = spec['id'] + '_icon.png'
    app_json = {
        'schemaVersion': '1.3.0',
        'application': {
            'uuid': u(app_id, 'app'), 'type': 'OnlineApp', 'name': app_id, 'vendor': spec.get('vendor', 'custom'),
            'version': ver, 'defaultLanguage': 'en_GB',
            'stringBundleUuid': u(app_id, 'strings'), 'resourceBundleUuid': u(app_id, 'resources'),
            'entryPoints': entry_points(spec, app_id, icon),
        },
    }
    pr = os.path.join(src, 'rhmiData')
    os.makedirs(os.path.join(pr, 'variantGroups', 'Common', 'texts'))
    os.makedirs(os.path.join(pr, 'variantGroups', 'Common', 'images'))
    pj = json.loads(json.dumps(app_json))
    # MainApp installs the uiDescription and variantGroups for the HMI the car reports (ID7 / ID8)
    pj['application']['uiDescriptions'] = [{'applicationFilePath': './uiDescriptions/%s/application.xml' % h,
                                            'uiDescriptionFilePath': './uiDescriptions/%s/uiDescription.json' % h, 'hmi': [h]}
                                           for h in ('ID7', 'ID8')]
    pj['application']['variantGroups'] = [{'stringsPath': './variantGroups/Common/texts',
                                           'resourcesPath': './variantGroups/Common/images', 'hmi': ['ID7', 'ID8'], 'brands': ['BMW']}]
    json.dump(pj, open(os.path.join(pr, 'application.json'), 'w', encoding='utf-8', newline='\n'), indent=2)
    for h, x, d in (('ID7', xml, uidesc), ('ID8', xml8, uidesc8)):
        os.makedirs(os.path.join(pr, 'uiDescriptions', h))
        open(os.path.join(pr, 'uiDescriptions', h, 'application.xml'), 'w', encoding='utf-8', newline='\n').write(x)
        json.dump(d, open(os.path.join(pr, 'uiDescriptions', h, 'uiDescription.json'), 'w', encoding='utf-8', newline='\n'), indent=1)
    for lang in LANGS:
        json.dump(strings, open(os.path.join(pr, 'variantGroups', 'Common', 'texts', lang + '.json'), 'w', encoding='utf-8', newline='\n'), ensure_ascii=False)
    make_icon(spec, os.path.join(pr, 'variantGroups', 'Common', 'images', icon))
    for e in entries_of(spec):
        make_icon(spec, os.path.join(pr, 'variantGroups', 'Common', 'images', entry_icon(app_id, e)), e)

    ir = os.path.join(stage, 'rhmiData')
    os.makedirs(os.path.join(ir, 'uiDescription'))
    os.makedirs(os.path.join(ir, 'strings'))
    os.makedirs(os.path.join(ir, 'resources'))
    ij = json.loads(json.dumps(app_json))
    ij['application'].update({
        'entryPointsStringBundleUuid': u(app_id, 'ep-strings'), 'entryPointsResourceBundleUuid': u(app_id, 'ep-resources'),
        'externalDialogStringBundleUuid': u(app_id, 'ed-strings'),
        'bookmarkUuidPool': [u(app_id, 'bookmarks'), 1, 2, 3, 4, 5, 6, 7],
    })
    json.dump(ij, open(os.path.join(ir, 'application.json'), 'w', encoding='utf-8', newline='\n'), separators=(',', ':'))
    open(os.path.join(ir, 'uiDescription', 'application.xml'), 'w', encoding='utf-8', newline='\n').write(xml)
    json.dump(uidesc, open(os.path.join(ir, 'uiDescription', 'uiDescription.json'), 'w', encoding='utf-8', newline='\n'), indent=1)
    for lang in LANGS:
        json.dump(strings, open(os.path.join(ir, 'strings', lang + '.json'), 'w', encoding='utf-8', newline='\n'), ensure_ascii=False)
    shutil.copy(os.path.join(pr, 'variantGroups', 'Common', 'images', icon), os.path.join(ir, 'resources', icon))
    for e in entries_of(spec):
        shutil.copy(os.path.join(pr, 'variantGroups', 'Common', 'images', entry_icon(app_id, e)), os.path.join(ir, 'resources', entry_icon(app_id, e)))
    if spec.get('startWidget'):
        info = build_start_widget(spec, app_id, os.path.join(ir, 'resources', icon), os.path.join(stage, 'rhmiDataStartWidget'),
                                  os.path.join(src, 'rhmiDataStartWidget'), language=language)
        print('  home-screen widget: %s (%s)' % (info['component'], info['layout']))

    # --- installer helpers + metadata ---
    shutil.copytree(os.path.join(KIT, 'tools', 'oapgen'), os.path.join(stage, 'oapgen'))
    meta = {'id': app_id, 'version': ver, 'title': spec['title'], 'native': NATIVE, 'kit': 1}
    # app.json signals with "_optional": "<what the app loses>": a unit without that interface
    # still installs the app, without it (deploy/mgu-app-install.sh says what is missing)
    optional = {i: f['_optional'] for i, f in spec.get('signals', {}).items() if isinstance(f, dict) and f.get('_optional')}
    if optional:
        meta['optional'] = optional
    json.dump(meta, open(os.path.join(stage, 'meta.json'), 'w', encoding='utf-8', newline='\n'), indent=1)

    # --- archives ---
    os.makedirs(DIST, exist_ok=True)
    # no OS junk in a package (Paget96 Garage, after mgu-store PR 123): Thumbs.db and desktop.ini from Windows,
    # .DS_Store and ._ AppleDouble files from macOS, which reach kit/runtime and app data folders on a PC's drive
    def no_os_junk(ti):
        n = os.path.basename(ti.name)
        return None if n.lower() in ('thumbs.db', 'ehthumbs.db', 'desktop.ini', '.ds_store') or n.startswith('._') else ti
    bundle = os.path.join(DIST, f'{app_id}@{ver}.mgu')
    with gz_header_free(bundle) as gz, tarfile.open(fileobj=gz, mode='w') as tf:
        for n in ('meta.json', 'source', 'rhmiData', 'rhmiDataStartWidget', 'oapgen'):
            if os.path.exists(os.path.join(stage, n)):
                tf.add(os.path.join(stage, n), arcname=n, filter=no_os_junk)
    npm = os.path.join(DIST, f'{app_id}@{ver}.tgz')
    with gz_header_free(npm) as gz, tarfile.open(fileobj=gz, mode='w') as tf:
        tf.add(src, arcname='package', filter=no_os_junk)
    print(f'{app_id} {ver}: {os.path.relpath(bundle, ROOT)} ({os.path.getsize(bundle) // 1024} KiB), '
          f'{len(uidesc["containers"])} screens, states {state_ids}')


def gz_header_free(path):
    """A gzip stream whose header carries no clock time (mtime 0). The header holds 32 bits, so on a
    head unit whose clock is past 2106 (a car once showed 2179) every build failed.
    Use: with gz_header_free(p) as gz, tarfile.open(fileobj=gz, mode='w') as tf"""
    return gzip.GzipFile(path, 'wb', mtime=0)


def main():
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--language', type=normalize_language, choices=languages(), default='en',
                        help='UI language; Korean also accepts ko-KR, ko-kr and ko_KR, Spanish es-ES and es_ES')
    parser.add_argument('--preview-only', action='store_true', help='stage an offline preview without BMW SDK or installable archives')
    parser.add_argument('apps', nargs='*')
    args = parser.parse_args()
    ids = args.apps or sorted(d for d in os.listdir(APPS) if os.path.exists(os.path.join(APPS, d, 'app.json')))
    for i in ids:
        build(i, args.language, preview_only=args.preview_only)


if __name__ == '__main__':
    main()
