"""Check the fixed Surf adapter ABI and the ELF link before generating startup data."""
import hashlib
import io
import os
from pathlib import Path
import re
import subprocess
import sys


def require(ok, detail):
    if not ok:
        raise SystemExit(f"Incompatible Surf AOT build: {detail}")


def number(stream):
    value = 0
    for shift in range(0, 70, 7):
        byte = stream.read(1)[0]
        value |= (byte & 127) << shift
        if byte < 128:
            return value
    raise ValueError("Invalid Wasm length")


def field(stream):
    size = number(stream)
    data = stream.read(size)
    require(len(data) == size, "truncated Wasm field")
    return data


def signature(types):
    codes = {0x7f: b'i', 0x7e: b'I', 0x7d: b'f', 0x7c: b'F'}
    params, results = types
    return b''.join(codes[t] for t in params) + b'>' + b''.join(codes[t] for t in results)


# Goosew v2026.6-25 allocates global regions first, then main's line buffer,
# then one region per growing array or dictionary in Es, in declaration order.
GLOBAL_REGIONS = 14


def profile():
    source = Path('src/es_core.goose').read_text()
    fields = source.split('root struct Es {', 1)[1].split('\n}', 1)[0]
    fields = re.sub(r'//.*', '', fields)
    owners = re.findall(r'(\w+):\s*(?:dictionary<|\w+\[>\.\.)', fields)
    # Extra shares within 64 GiB. Keep collector scratch space proportional
    # to the tables it compacts, including gc_index for every entry in els.
    weights = {
        'objs': 10, 'props': 4, 'pmap_slots': 3, 'els': 4, 'gc_index': 4,
        'envs': 3, 'env_vals': 6, 'gc_env': 3,
        'units': 8, 'jout': 4, 'out': 2,
        # Every string made in one task has an entry of 32 bytes.
        'strs': 16, 'gc_candidates': 4, 'gc_text_free': 4,
        'nodes': 2, 'boxes': 6, 'b_ext': 8, 'bytes': 5, 'fdata': 3,
        # A row of all the properties for every distinct style.
        'cvals': 16, 'styles': 2,
        # The same rows once more, to see changes by.
        'css_prev': 16, 'css_base': 8, 'css_base_was': 8,
        # All decoded pictures and layers, four bytes a pixel. A share holds
        # some twenty million pixels, which is less than two photos.
        'ipix': 64, 'fb': 8, 'la': 2, 'itmp': 8, 'idat': 8, 'vpix': 4, 'jcoef': 8,
        # Every step of an SVG filter keeps four doubles a pixel.
        'fpx': 12,
    }
    for name, weight in weights.items():
        print(GLOBAL_REGIONS + 1 + owners.index(name), weight)


def wasm(fixed):
    # Only inspect the interface of the pinned Goose output. The compiler
    # validates the module. Never synthesize the host policy from this input.
    sections = {}
    with open('out/engine.wasm', 'rb') as stream:
        require(stream.read(8) == b'\0asm\x01\0\0\0', 'Wasm header')
        while tag := stream.read(1):
            payload = field(stream)
            if tag != b'\0':
                require(tag[0] not in sections, 'duplicate section')
                sections[tag[0]] = io.BytesIO(payload)
    require(8 not in sections, 'unexpected start section')
    # Global 3 initializes the pinned compiler's first local region index.
    globals_section = sections[6]
    require(number(globals_section) >= 4, 'missing region globals')
    for _ in range(4):
        globals_section.read(3)  # type, mutability, constant opcode
        initial = number(globals_section)
        require(globals_section.read(1) == b'\x0b', 'global initializer')
    require(initial == GLOBAL_REGIONS, 'global region count changed, check the Es profile')
    types, functions = [], []
    t, imports, definitions, memory, exports = (sections[i] for i in (1, 2, 3, 5, 7))
    for _ in range(number(t)):
        require(t.read(1) == b'\x60', 'function type')
        types.append((field(t), field(t)))
    manifest = bytearray()
    require(number(imports) == 40, 'import count')
    for _ in range(40):
        for part in (field(imports), field(imports)):
            manifest.extend(str(len(part)).encode() + b':' + part)
        require(imports.read(1) == b'\0', 'non-function import')
        functions.append(number(imports))
        manifest.extend(signature(types[functions[-1]]) + b';')
    require(manifest == fixed, 'callback name, order or type')
    functions.extend(number(definitions) for _ in range(number(definitions)))
    count, flags, initial, maximum = (number(memory) for _ in range(4))
    # Static tables decide the initial pages. The maximum is the build's flag.
    require((count, flags, maximum) == (1, 5, 1048576) and initial <= 64, 'memory64 limits')
    remaining = {b'memory': (2, 0), b'_start': (0, b'>'), b'goose.reserve': (0, b'II>I')}
    for _ in range(number(exports)):
        name, kind, index = field(exports), exports.read(1)[0], number(exports)
        value = signature(types[functions[index]]) if kind == 0 else index
        require(remaining.pop(name, None) == (kind, value), f'export {name!r}')
    require(not remaining and not any(s.read(1) for s in (t, imports, definitions, memory, exports)),
            'incomplete interface')
    print('Verified memory64, 40 typed imports and three exports')


def elf(path, option):
    return subprocess.check_output(['readelf', '-W', option, path], text=True,
                                   env={**os.environ, 'LC_ALL': 'C'})


def library(fixed):
    lib = Path('out/engine.so')
    require(lib.read_bytes().count(fixed) == 1, 'embedded callback manifest')
    require(not re.search(r'\((NEEDED|INIT|INIT_ARRAY|PREINIT_ARRAY|TEXTREL)\)', elf(lib, '-d')),
            'unexpected library dependencies or initializers')
    symbols = elf(lib, '--dyn-syms')
    for name in ('wtime_aot_import_manifest_v1', 'wtime_aot_new_typed_v1', 'wtime_aot_active_mem_data',
                 'wtime_aot_active_reserve_v1', 'wtime_aot_call_export', 'wtime_aot_drop'):
        require(re.search(r'\s' + name + r'\s*$', symbols, re.M), name)
    require(not re.search(r'\swtime_aot_new\s*$', symbols, re.M), 'untyped constructor')
    print('Verified typed library', hashlib.sha256(lib.read_bytes()).hexdigest())


def linked():
    exe = 'out/ks-engine.new'
    link = Path('out/engine.map').read_text()
    require(re.search(r'\.init_array\s+0x[\da-f]+\s+0x8\s+out/ks-sandbox\.o\b', link)
            and ' begin' in elf('out/ks-sandbox.o', '-s'), 'sandbox constructor')
    dyn, program = elf(exe, '-d'), elf(exe, '-l')
    for token in ('(INIT_ARRAY)', '(NEEDED)', '[engine.so]', '[$ORIGIN]', 'BIND_NOW'):
        require(token in dyn, token)
    require('DYN' in elf(exe, '-h') and 'GNU_RELRO' in program, 'PIE and RELRO')
    require('GNU_STACK' in program and not re.search(r'GNU_STACK.*RWE', program), 'stack permissions')
    require('__stack_chk_fail' in elf(exe, '--dyn-syms'), 'stack protector')
    print('Verified sandbox constructor, engine.so linkage, PIE, RELRO, NOW and stack flags')


if __name__ == '__main__':
    if sys.argv[1:] == ['profile']:
        profile()
    elif sys.argv[1:] == ['linked']:
        linked()
    else:
        phase, adapter = sys.argv[1:]
        # The build verifies the exact adapter digest before reading its constant.
        source = Path(adapter).read_text()
        strings = re.search(r'static const char imports\[\] =\s*((?:"[^"]*"\s*)+);', source)[1]
        fixed = ''.join(re.findall(r'"([^"]*)"', strings)).encode()
        {'wasm': wasm, 'library': library}[phase](fixed)
