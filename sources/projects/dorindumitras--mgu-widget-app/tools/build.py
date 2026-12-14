#!/usr/bin/env python3
"""Build the independent MGU widget app USB prototype and complete source snapshot."""
from pathlib import Path
import subprocess
import json
import hashlib
import tarfile
import gzip
import io
import zipfile
import shutil

ROOT = Path(__file__).resolve().parents[1]
APP = 'dorin_mguhome'
OUT = ROOT / 'release'
USB = OUT / 'mgu-repo/mgu-home-test'

def sha(data): return hashlib.sha256(data).hexdigest()

def pack(destination, members):
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w') as archive:
        for name, data, mode in sorted(members):
            info = tarfile.TarInfo(name); info.size = len(data); info.mode = mode; info.mtime = 0
            archive.addfile(info, io.BytesIO(data))
    with destination.open('wb') as stream:
        with gzip.GzipFile(fileobj=stream, filename='', mode='wb', mtime=0) as gz: gz.write(raw.getvalue())

def main():
    USB.mkdir(parents=True, exist_ok=True)
    subprocess.run(['python3', 'kit/tools/build.py', APP], cwd=ROOT, check=True)
    stage = ROOT / 'dist' / APP / 'source'
    en = {'SELECT':'Choose app','OPEN':'Open app','REFRESH':'Refresh apps','CLEAR':'Clear selection',
          'CHOOSE':'Choose app','READY':'Ready','LAUNCHING':'Opening…','UNAVAILABLE':'Service unavailable',
          'MISSING':'App unavailable','ERROR':'Could not open app','OPEN_FROM_APPS':'Open from All apps'}
    ro = {'SELECT':'Alege aplicația','OPEN':'Deschide aplicația','REFRESH':'Actualizează lista','CLEAR':'Șterge selecția',
          'CHOOSE':'Alege aplicația','READY':'Pregătit','LAUNCHING':'Se deschide…','UNAVAILABLE':'Serviciu indisponibil',
          'MISSING':'Aplicație indisponibilă','ERROR':'Aplicația nu s-a deschis','OPEN_FROM_APPS':'Deschide din Toate aplicațiile'}
    en.update(SERVICE_UNAVAILABLE='MGU widget app Service is unavailable.', RESOURCES_ERROR='Widget resources could not be prepared.',
              SDK_UNAVAILABLE='The installed SDK is not connected to Home widgets.', WIDGET_WAITING='Waiting for the BMW widget connection.',
              WIDGET_SEND_ERROR='Widget definitions could not be sent.', WIDGET_SENT='Definitions sent to BMW. Check the widget selector.',
              NO_PROXIES='There are no additional apps to prepare.', POOL_FULL='All 64 widget slots are allocated.')
    ro.update(SERVICE_UNAVAILABLE='Serviciul MGU widget app nu este disponibil.', RESOURCES_ERROR='Resursele widgeturilor nu au putut fi pregătite.',
              SDK_UNAVAILABLE='SDK-ul instalat nu este conectat la widgeturile Home.', WIDGET_WAITING='Se așteaptă legătura cu widgeturile BMW.',
              WIDGET_SEND_ERROR='Definițiile widgeturilor nu au putut fi trimise.', WIDGET_SENT='Definiții trimise către BMW. Verifică selectorul de widgeturi.',
              NO_PROXIES='Nu există aplicații suplimentare de pregătit.', POOL_FULL='Toate cele 64 de sloturi sunt alocate.')
    for folder in [stage/'rhmiData/variantGroups/Common/texts',stage/'rhmiDataStartWidget/variantGroups/Common/texts']:
        for file in folder.glob('*.json'):
            values=json.loads(file.read_text()); words=ro if file.stem=='ro_RO' else en
            for key,value in words.items(): values['SID_MH_'+key]=value
            if 'rhmiDataStartWidget' not in str(folder):
                for n in range(65): values['SID_MH_PREPARED_'+str(n)]=('Aplicații pregătite: ' if file.stem=='ro_RO' else 'Apps prepared: ')+str(n)
                for n in range(257): values['SID_MH_NATIVE_'+str(n)]=('Aplicații cu widget propriu: ' if file.stem=='ro_RO' else 'Apps with their own widget: ')+str(n)
            if file.stem=='ro_RO':
                for key,value in list(values.items()):
                    if value=='Choose app':values[key]=ro['CHOOSE']
            if folder.parent.name=='Common' and 'rhmiDataStartWidget' not in str(folder):
                for key in ['SELECT','OPEN','REFRESH','CLEAR']: values['SID_DORIN_MGUHOME_'+key]=words[key]
            file.write_text(json.dumps(values,ensure_ascii=False,indent=1)+'\n')
    package=json.loads((stage/'package.json').read_text());package.update(license='MIT',mguHmi=['ID7'])
    (stage/'package.json').write_text(json.dumps(package,indent=2)+'\n')
    for name in ['LICENSE','LICENSE.kit','NOTICE']:shutil.copyfile(ROOT/name,stage/name)
    assert not (stage/'node_modules/oap-sdk').exists()
    app_file=USB/(APP+'@0.2.9.tgz')
    pack(app_file,[('package/'+str(f.relative_to(stage)),f.read_bytes(),0o644) for f in stage.rglob('*') if f.is_file()])
    tool=ROOT/'native/mgu-home'; spec=json.loads((tool/'component.json').read_text())
    spec['author']='Dorin Dumitras';spec['uninstallable']=True;spec['files'].append({'path':'LICENSE','mode':'0644'})
    members=[]
    for entry in spec['files']:
        data=(tool/entry['path']).read_bytes();entry['sha256']=sha(data);members.append(('files/'+entry['path'],data,int(entry['mode'],8)))
    for unit in spec['units']:members.append(('units/'+unit['name'],(tool/unit['name']).read_bytes(),0o644))
    members.append(('component.json',(json.dumps(spec,ensure_ascii=False,indent=2)+'\n').encode(),0o644))
    tool_file=USB/'dorin-mgu-home@0.2.9.tgz';pack(tool_file,members)
    icon=stage/('rhmiData/variantGroups/Common/images/'+APP+'_icon.png');shutil.copyfile(icon,USB/'mgu-home.png')
    components=[]
    for artifact,identifier,kind,title,requires,description in [
        (tool_file,'dorin-mgu-home','tool','MGU widget app Service',{'mgu-deploy':'0.7.11'},spec['description']),
        (app_file,APP,'app','MGU widget app',{'mgu-deploy':'0.7.11','dorin-mgu-home':'0.2.9'},package['description'])]:
        data=artifact.read_bytes();components.append(dict(id=identifier,kind=kind,title=title,version='0.2.9',
            description=description,author='Dorin Dumitras',mguHmi=['ID7'],uninstallable=True,requires=requires,
            icon='mgu-home.png',iconSha256=sha(icon.read_bytes()),artifact=dict(name=artifact.name,url=artifact.name,size=len(data),sha256=sha(data))))
    (USB/'catalog.json').write_text(json.dumps(dict(schema=2,components=components),ensure_ascii=False,indent=2)+'\n')
    (USB/'mgu-copy.json').write_text(json.dumps({'copyOf':'github:dorindumitras/mgu-widget-app'})+'\n')
    files=[]
    for f in sorted(ROOT.rglob('*')):
        rel=f.relative_to(ROOT)
        if f.is_file() and not set(rel.parts)&{'dist','release','__pycache__','.git'} and f.suffix!='.pyc':files.append((str(rel),f.read_bytes()))
    with zipfile.ZipFile(OUT/'MGU-widget-app-0.2.9-source.zip','w',zipfile.ZIP_DEFLATED) as archive:
        for name,data in files:
            item=zipfile.ZipInfo('mgu-home/'+name,(2026,11,18,0,0,0));item.compress_type=zipfile.ZIP_DEFLATED;archive.writestr(item,data)
    (OUT/'source-manifest.json').write_text(json.dumps([{'path':n,'size':len(d),'sha256':sha(d)} for n,d in files],indent=2)+'\n')
    with zipfile.ZipFile(OUT/'MGU-widget-app-0.2.9-Test-Stick.zip','w',zipfile.ZIP_DEFLATED) as archive:
        for f in sorted((OUT/'mgu-repo').rglob('*')):
            if f.is_file():
                item=zipfile.ZipInfo(str(f.relative_to(OUT)),(2026,11,18,0,0,0));item.compress_type=zipfile.ZIP_DEFLATED;archive.writestr(item,f.read_bytes())
        for name,data in [('START-HERE.txt',(ROOT/'USB-TEST.md').read_bytes()),
                          ('MGU-widget-app-0.2.9-source.zip',(OUT/'MGU-widget-app-0.2.9-source.zip').read_bytes())]:
            item=zipfile.ZipInfo(name,(2026,11,18,0,0,0));item.compress_type=zipfile.ZIP_DEFLATED;archive.writestr(item,data)
    print(OUT/'MGU-widget-app-0.2.9-Test-Stick.zip')

if __name__=='__main__':main()
