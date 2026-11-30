#!/usr/bin/env python3
"""2.0 교차검증 1차: 사람들이 받는 파일(사이트 다운로드 버튼 주소, appcast 업데이트 주소)을 실제로 받아
앱 안 Info.plist 버전·빌드, 크기, appcast에 적힌 길이와 일치하는지 본다. 읽기만 한다."""
import io, re, sys, zipfile, plistlib, hashlib, urllib.request, xml.etree.ElementTree as ET

out = []
def get(u):
    req = urllib.request.Request(u + ('&' if '?' in u else '?') + 'v=verify', headers={'User-Agent': 'dropfit-verify'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read(), r.geturl()

def app_version(data):
    z = zipfile.ZipFile(io.BytesIO(data))
    names = [n for n in z.namelist() if re.search(r'\.app/Contents/Info\.plist$', n) and n.count('.app/') == 1]
    if not names: return 'Info.plist 없음', []
    p = plistlib.loads(z.read(names[0]))
    return f"{p.get('CFBundleShortVersionString')} ({p.get('CFBundleVersion')}) min macOS {p.get('LSMinimumSystemVersion')}", names

for name, u in [('사이트 다운로드 버튼', 'https://realleejeonghoon.github.io/dropfit-download/Dropfit-macOS.zip'),
                ('GitHub README 다운로드', 'https://github.com/realleejeonghoon/dropfit-download/raw/main/Dropfit-macOS.zip')]:
    try:
        d, fin = get(u)
        v, n = app_version(d)
        out.append(f"■ {name}: {u}\n  최종 주소 {fin}\n  크기 {len(d)} bytes · sha256 앞 12자 {hashlib.sha256(d).hexdigest()[:12]} · 앱 {v} · {n[:1]}")
    except Exception as e:
        out.append(f"■ {name}: ✗ {e}")

for ac in ['appcast.xml', 'appcast-now.xml']:
    u = 'https://realleejeonghoon.github.io/dropfit-download/' + ac
    try:
        x, _ = get(u)
        root = ET.fromstring(x)
        ns = {'sparkle': 'http://www.andymatuschak.org/xml-namespaces/sparkle'}
        items = root.findall('.//item')
        out.append(f"■ {ac}: item {len(items)}개")
        for it in items[:3]:
            enc = it.find('enclosure')
            attrs = {k.split('}')[-1]: v for k, v in enc.attrib.items()} if enc is not None else {}
            sv = it.findtext('sparkle:shortVersionString', namespaces=ns) or attrs.get('shortVersionString')
            bv = it.findtext('sparkle:version', namespaces=ns) or attrs.get('version')
            mv = it.findtext('sparkle:minimumSystemVersion', namespaces=ns)
            out.append(f"  제목 '{it.findtext('title')}' · 버전 {sv} · 빌드 {bv} · 최소 {mv} · 날짜 {it.findtext('pubDate')}")
            out.append(f"  주소 {attrs.get('url')} · 길이 {attrs.get('length')} · 서명 {'있음' if attrs.get('edSignature') else '없음'}")
            desc = (it.findtext('description') or '')
            out.append('  설명: ' + re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', desc))[:600])
            if attrs.get('url'):
                try:
                    d, fin = get(attrs['url'])
                    v, _ = app_version(d)
                    ok = '일치' if str(len(d)) == attrs.get('length') else f"불일치(실제 {len(d)})"
                    out.append(f"  받은 파일: 앱 {v} · 길이 {ok}")
                except Exception as e:
                    out.append(f"  받은 파일: ✗ {e}")
    except Exception as e:
        out.append(f"■ {ac}: ✗ {e}")

txt = '\n'.join(out) + '\n'
print(txt)
open(sys.argv[1] if len(sys.argv) > 1 else 'download.txt', 'w').write(txt)
