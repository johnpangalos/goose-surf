"""Keep storage-growing lookups separate from indexing their own tables."""
from pathlib import Path
import re


# Each helper may append to the corresponding table, even on a lookup.
# Plain index calculations and lookups into other tables are independent.
lookups = {
    'b_edges': 'bx_edges_at',
    'b_lay': 'bx_lay_at',
    'b_ext': 'bx_ext_at',
    'node_ext': 'nd_ext_at',
    'style_ext': 'st_ext_at',
    'props': 'own_prop',
    'emojis': 'emoji_pic',
}
direct = re.compile('|'.join(
    rf'\b{table}\s*\[\s*{lookup}\s*\(' for table, lookup in lookups.items()
))
root = Path(__file__).resolve().parents[1]
failures = []
for path in sorted((root / 'src').rglob('*.goose')):
    text = path.read_text()
    for match in direct.finditer(text):
        line = text.count('\n', 0, match.start()) + 1
        failures.append(f'{path.relative_to(root)}:{line}: resolve the table index in a local first')
if failures:
    raise SystemExit('\n'.join(failures))
