"""Install repository-backed photographs after checking their reviewed bytes."""
import hashlib
import json
from pathlib import Path
import shutil
from PIL import Image

DIRECTORY = Path(__file__).with_name('reviewed_photos')


def merge(report, photos, blocked):
    groups = {g['id']: g for g in report['groups']}
    for row in json.loads((DIRECTORY / 'manifest.json').read_text()):
        ident = row['id']
        group = groups[row['personId']]
        if ident in blocked:
            continue
        if not (row.get('sourceMetadataPassed') and row.get('editorialCompositionVerified')
                and row.get('source') and row.get('license') and row.get('author')
                and row.get('synthetic') is False):
            raise ValueError(f'Incomplete review record for {ident}')
        existing = next((v for v in group['variants'] if v['id'] == ident), None)
        if not existing and len(group['variants']) >= 5:
            continue
        if any(v['id'] != ident and v.get('source') == row['source'] for v in group['variants']):
            continue
        for suffix, key in [('.jpg', 'sha256'), ('-thumb.jpg', 'thumbSha256')]:
            src = DIRECTORY / (ident + suffix)
            if hashlib.sha256(src.read_bytes()).hexdigest() != row[key]:
                raise ValueError(f'Reviewed bytes changed in {src.name}')
            with Image.open(src) as im:
                im.load()
                if suffix == '.jpg' and (im.size != (row['width'], row['height'])
                        or min(im.size) < 1080 or max(im.size) < 1920):
                    raise ValueError(f'Invalid reviewed dimensions for {ident}')
            shutil.copyfile(src, photos / src.name)
        group['legacy'] = [v for v in group['legacy'] if v['id'] != ident]
        if existing:
            existing.update(row)
        else:
            group['variants'].append(dict(row))
