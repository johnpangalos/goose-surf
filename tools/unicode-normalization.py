"""Generate the tables imported by es_normalize.goose.

Run with Python using Unicode 17.0, or install unicodedata2==17.0.0.
No Python package or local ICU data is needed to build or run the engine.
"""
from pathlib import Path
import struct
import unicodedata as ucd

if ucd.unidata_version != "17.0.0":
    import unicodedata2 as ucd

assert ucd.unidata_version == "17.0.0"
root = Path(__file__).resolve().parents[1]
keys, units, compat, combining, pairs = [], [], [], [], []
for cp in range(0x110000):
    if 0xAC00 <= cp <= 0xD7A3:
        continue  # Hangul is algorithmic
    c = chr(cp)
    cc = ucd.combining(c)
    if cc:
        combining.append(cp << 8 | cc)
    parts = ucd.decomposition(c).split()
    if not parts:
        continue
    idx = len(keys)
    keys.append(cp << 14 | len(units))
    if idx % 8 == 0:
        compat.append(0)
    if parts[0][0] == '<':
        parts.pop(0)
        compat[-1] |= 1 << (idx % 8)
    elif len(parts) == 2:
        # Derive the reverse lookup only for pairs not excluded from NFC.
        pair = tuple(int(p, 16) for p in parts)
        if ucd.normalize('NFC', ''.join(map(chr, pair))) == c:
            pairs.append((pair, idx))
    raw = ''.join(chr(int(p, 16)) for p in parts).encode('utf-16le')
    units.extend(x for x, in struct.iter_unpack('<H', raw))

assert len(units) < 1 << 14 and len(keys) < 1 << 16
keys.append(0xFFFFFFFF - 16383 + len(units))  # final offset
tables = [
    ('UCD_DECOMP', 'u32', keys),
    ('UCD_UNITS', 'u16', units),
    ('UCD_COMPAT', 'u8', compat),
    ('UCD_CCC', 'u32', combining),
    ('UCD_COMPOSE', 'u16', [i for pair, i in sorted(pairs)]),
]
with (root/'src/es_normalize_tables.goose').open('w', encoding='utf-8') as out:
    print('// Generated from Unicode 17.0 by tools/unicode-normalization.py.', file=out)
    print('// Copyright © 2016-2025 Unicode, Inc. See host/UNICODE-LICENSE.', file=out)
    for name, kind, values in tables:
        print(f'const {name}: {kind}[{len(values)}] = [', file=out)
        for i in range(0, len(values), 14):
            print('    ' + ', '.join(map(str, values[i:i+14])) + ',', file=out)
        print('];', file=out)
