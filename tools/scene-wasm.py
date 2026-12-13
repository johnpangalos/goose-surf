"""Link the GooseW scene player as a standalone WebAssembly module.

Wasm32 Goose slices have exactly the ABI's packed (length, pointer)
representation. Bind span_bits to a single local.get and fail closed on
unavailable Goose console and termination hooks. Moving imports to the
front of the function and code vectors preserves all function indices.
"""
import io
import sys
from pathlib import Path


def leb(n):
    if n < 128:
        return bytes([n])
    return bytes([128 | (n & 127)]) + leb(n >> 7)


def number(f):
    n = 0
    for shift in range(0, 35, 7):
        byte = f.read(1)[0]
        n |= (byte & 127) << shift
        if byte < 128:
            return n
    raise ValueError('invalid wasm length')


def field(f):
    size = number(f)
    value = f.read(size)
    if len(value) != size:
        raise ValueError('truncated wasm section')
    return value


def packed(data):
    return leb(len(data)) + data


def prepare(wasm):
    inp = io.BytesIO(wasm)
    out = bytearray(inp.read(8))
    if out != b'\0asm\1\0\0\0':
        raise ValueError('expected a WebAssembly 1 module')
    types, code = [], []
    init = None
    while tag := inp.read(1):
        data = field(inp)
        f = io.BytesIO(data)
        if tag == b'\2':
            for _ in range(number(f)):
                namespace, name = field(f), field(f)
                if number(f) != 0:
                    raise ValueError('expected only function imports')
                types.append(leb(number(f)))
                if namespace == b'env' and name == b'span_bits':
                    code.append(packed(b'\0\x20\0\x0b'))  # local.get 0
                elif namespace == b'goose' and name in (
                    b'write', b'newline', b'abort', b'exit', b'print_i64',
                    b'print_u64', b'print_bool', b'print_f32', b'print_f64'
                ):
                    code.append(packed(b'\0\0\x0b'))  # unreachable
                else:
                    raise ValueError(f'unknown import {namespace}.{name}')
            continue
        if tag in (b'\3', b'\x0a'):
            prefix = types if tag == b'\3' else code
            data = leb(len(prefix) + number(f)) + b''.join(prefix) + f.read()
        if tag == b'\7':
            keep = []
            for _ in range(number(f)):
                name, kind, index = field(f), number(f), number(f)
                if name == b'_start' and not kind:
                    init = index
                else:
                    keep.append(packed(name) + leb(kind) + leb(index))
            data = leb(len(keep)) + b''.join(keep)
        if tag == b'\x08':
            raise ValueError('unexpected Wasm start function')
        out.extend(tag + packed(data))
        if tag == b'\7':
            if init is None:
                raise ValueError('missing GooseW initializer')
            out.extend(b'\x08' + packed(leb(init)))
    return out


if __name__ == '__main__':
    Path(sys.argv[2]).write_bytes(prepare(Path(sys.argv[1]).read_bytes()))
