#!/usr/bin/env python3
"""Bundle the host's internal modules for the Goose script driver."""
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'host'
print('(function() { "use strict";')
print((root / 'idna.mjs').read_text().replace('export ', ''))
print((root / 'native-platform.js').read_text())
print((root / 'locale.mjs').read_text().replace('export ', ''))
intl = (root / 'native-intl.mjs').read_text()
print(re.sub(r'^import .*$', '', intl, flags=re.M).replace('export ', ''))
print((root / 'native-crypto.js').read_text())
url = (root.parent / 'src/web/4-a-url.js').read_text()
print(url[:url.index('// A URL as the document reads it:')])
print((root / 'encoding-names.mjs').read_text().replace('export ', ''))
encoding = (root / 'encoding.mjs').read_text()
print(encoding[encoding.index('const NAMES'):encoding.index('// ------')].replace('export ', ''))
for name in ['duration', 'cookies', 'indexeddb', 'cache-store', 'storage-state', 'url-filter', 'network', 'socket', 'engine', 'worker', 'service-worker', 'frame', 'history', 'style-updates', 'scene', 'dom-inspector', 'page', 'browser']:
    text = (root / f'{name}.mjs').read_text()
    exports = re.findall(r'^export (?:class |const |\{ )(\w+)', text, re.M)
    text = re.sub(r'^(?:import .*|export \{ .*?\};)$', '', text, flags=re.M)
    text = re.sub(r'^export ', '', text, flags=re.M)
    names = ', '.join(exports)
    print(f'const {{ {names} }} = (() => {{\n{text}\nreturn {{ {names} }};\n}})();')
print((root / 'native-driver.js').read_text())
print('})();')
