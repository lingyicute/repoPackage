#!/usr/bin/env python3
"""Generate assets/progression.json from the extracted client-run-12 data directory."""
import json
import re
import sys
from pathlib import Path


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def fnv(name):
    value = 2166136261
    for byte in name.encode():
        value = ((value ^ byte) * 16777619) & 0xffffffff
    return value


def build(root):
    server = root / 'server'
    shops = []
    for path in sorted((server / 'spirit_shops').glob('*.json'), key=lambda p: int(p.stem)):
        page = load(path)
        if int(path.stem) != len(shops) or page['spirit_shops_version'] != 433153 or page['spirit_shops_total_count'] != 2502:
            raise ValueError(f'unexpected page {path}')
        shops.extend(page['spirit_shops'])
    ids = {x['id'] for x in shops}
    if len(ids) != 2502 or len(shops) != len(ids) or any(fnv(x['nm']) != x['id'] or (x['dep'] and x['dep'] not in ids) for x in shops):
        raise ValueError('incomplete or inconsistent spirit tree')

    # Seasonal guides, their helpers and real spirits. Exclude event-only shopkeepers.
    def seasonal(name):
        return re.match(r'^(?:quest)?ap\d\d', name) is not None

    levels = {x['name']: max(1, x['max_level']) for x in load(root / 'clients/CollectibleDefs.json')
              if x['type'] in ('emote', 'attitude', 'voice', 'action') or seasonal(x['name'])
              or x['name'].startswith(('lightvoidspace', 'darkvoidspace'))}
    worlds = {x['id']: x['collectible_name'] for x in load(root / 'clients/WorldQuestDefs.json')
              if x['id'] != 'prefab_quest_test' and (seasonal(x['id']) or x['collectible_name'] in levels)}
    tiers = [x for x in load(server / 'trust_tier_defs.json')['get_trust_tier_defs']
             if x['tier_type'] in ('npc', 'npc_default')]
    names = {q for t in tiers for q in t['required_quests']}
    names.update(x['nm'][6:] for x in shops if x['typ'] == 'quest' and seasonal(x['spirit']))
    quests = [x for x in load(server / 'quest_defs.json')['get_quest_defs'] if x['id'] in names]
    if {x['id'] for x in quests} != names or len(names) != 56:
        raise ValueError('missing guide or trust quest definitions')
    return dict(levels=levels, worlds=worlds, quests=quests, tiers=tiers, shops=shops)


if __name__ == '__main__':
    result = build(Path(sys.argv[1]))
    # One record per line so future data updates have reviewable diffs.
    blocks = []
    for key, value in result.items():
        print(key, len(value))
        if isinstance(value, list):
            body = '[\n    ' + ',\n    '.join(json.dumps(x, separators=(',', ':')) for x in value) + '\n  ]'
        else:
            body = json.dumps(value, indent=2).replace('\n', '\n  ')
        blocks.append(f'  "{key}": {body}')
    out = Path(__file__).resolve().parents[1] / 'assets/progression.json'
    out.write_text('{\n' + ',\n'.join(blocks) + '\n}\n', encoding='utf-8')
