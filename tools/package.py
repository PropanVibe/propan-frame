#!/usr/bin/env python3
"""Build a deterministic browser archive from local resources and notices."""
import argparse
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'extension'


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


class HTMLResources(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'link' and attrs.get('rel') == 'stylesheet':
            self.paths.append(attrs.get('href', ''))
        if tag in ('script', 'img'):
            self.paths.append(attrs.get('src', ''))


def icon_paths(owner, key):
    if key not in owner:
        return ()
    value = owner[key]
    if key == 'default_icon' and isinstance(value, str):
        return (value,)
    if not isinstance(value, dict) or not value:
        raise ValueError(f'Invalid {key}: expected a non-empty icon map' +
                         (' or path' if key == 'default_icon' else ''))
    return value.values()


def checked_resource(name):
    if (not isinstance(name, str) or not name.strip() or re.search(r'[\\:\x00-\x1f]', name)
            or any(part in ('', '.', '..') for part in name.split('/'))):
        raise ValueError(f'Invalid icon or extension resource path: {name!r}')
    path = SOURCE
    for part in name.split('/'):
        path /= part
        if path.is_symlink():
            raise ValueError(f'Unsafe extension resource (symlink): {name}')
    if not path.is_file():
        raise ValueError(f'Missing or unsafe extension resource: {name}')
    return path


def resources(manifest):
    pending = [manifest['action']['default_popup']]
    pending.extend(icon_paths(manifest, 'icons'))
    pending.extend(icon_paths(manifest['action'], 'default_icon'))
    for group in manifest['content_scripts']:
        pending.extend(group.get('js', []))
        pending.extend(group.get('css', []))
    pending.extend(str(p.relative_to(SOURCE)) for p in (SOURCE / '_locales').glob('*/messages.json'))
    found = set()
    while pending:
        name = pending.pop()
        path = checked_resource(name)
        if name in found:
            continue
        found.add(name)
        refs = []
        if path.suffix == '.html':
            parser = HTMLResources()
            parser.feed(path.read_text(encoding='utf-8'))
            refs = parser.paths
        elif path.suffix == '.css':
            refs = re.findall(r'url\(\s*[\'\"]?([^\s\'\"\)]+)', path.read_text(encoding='utf-8'))
        for ref in refs:
            if ref.startswith(('data:', '#')):
                continue
            if '://' in ref or ref.startswith(('/', '\\')):
                raise ValueError(f'Non-local extension resource: {ref}')
            pending.append(str((path.parent / ref).relative_to(SOURCE)))
    return found


def prepare(browser, output):
    if SOURCE.is_symlink():
        raise ValueError('Unsafe extension resource directory')
    manifest = read_json(checked_resource('manifest.json'))
    if 'browser_specific_settings' in manifest:
        raise ValueError('Base manifest must remain browser-neutral; use browsers/firefox.json')
    if browser == 'firefox':
        fragment = read_json(ROOT / 'browsers/firefox.json')
        if set(fragment) != {'browser_specific_settings'}:
            raise ValueError('Firefox fragment may only supply browser_specific_settings')
        manifest.update(fragment)
    files = {name: (SOURCE / name).read_bytes() for name in resources(manifest)}
    for name in ('LICENSE', 'BRANDING.md'):
        notice = ROOT / name
        if name in files or notice.is_symlink() or not notice.is_file():
            raise ValueError(f'Missing, unsafe or conflicting distribution notice: {name}')
        content = notice.read_bytes()
        if not content.decode('utf-8').strip():
            raise ValueError(f'Empty distribution notice: {name}')
        files[name] = content
    files['manifest.json'] = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
    output.parent.mkdir(parents=True, exist_ok=True)
    # Exclusive creation protects existing user artifacts. Fixed metadata and ordering
    # make repeat builds byte-identical on the same Python/zlib toolchain.
    with output.open('xb') as stream, zipfile.ZipFile(stream, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compresslevel=9)
    print(f'{browser}: {output.resolve()} ({len(files)} files)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('browser', choices=('chrome', 'firefox'))
    parser.add_argument('output', type=Path, help='New ZIP path; existing files are never overwritten')
    args = parser.parse_args()
    prepare(args.browser, args.output)
