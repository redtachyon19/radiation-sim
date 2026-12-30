"""Reads the data in a .blend file (Blender 5, not compressed) without Blender. Nothing in the file is run."""
import bisect
import mmap
import re
import struct

import numpy as np

PLAIN = {'char': 'i1', 'uchar': 'u1', 'short': '<i2', 'ushort': '<u2', 'int': '<i4', 'float': '<f4', 'double': '<f8', 'int64_t': '<i8', 'uint64_t': '<u8', 'int8_t': 'i1', 'uint8_t': 'u1', 'int16_t': '<i2', 'uint32_t': '<u4', 'uint': '<u4', 'int32_t': '<i4', 'bool': '?'}


class Thing:
    """One struct in the file. Its fields are read by name, and pointers are followed."""

    def __init__(self, blend, kind, at):
        self.blend, self.kind, self.at = blend, kind, at

    def __bool__(self):
        return True

    def has(self, name):
        return name in self.blend.fields[self.kind]

    def raw(self, name):
        kind, stars, shape, offset = self.blend.fields[self.kind][name]
        count = int(np.prod(shape)) if shape else 1
        at = self.at + offset
        if stars:
            v = np.frombuffer(self.blend.data, '<u8', count, at)
            return int(v[0]) if not shape else v
        if kind in PLAIN:
            v = np.frombuffer(self.blend.data, PLAIN[kind], count, at)
            if kind == 'char' and shape:
                return v.tobytes().split(b'\0')[0].decode('utf8', 'replace')
            return v.reshape(shape) if shape else v[0].item()
        return Thing(self.blend, kind, at)

    def __getitem__(self, name):
        kind, stars, shape, _ = self.blend.fields[self.kind][name]
        v = self.raw(name)
        return self.blend.follow(v, kind, self.at) if stars == 1 and not shape else v

    @property
    def name(self):
        return self['id']['name'][2:]


class Blend:
    def __init__(self, path):
        self.file = open(path, 'rb')
        self.data = mmap.mmap(self.file.fileno(), 0, access=mmap.ACCESS_READ)
        assert self.data[:12] == b'BLENDER17-01', 'not an uncompressed Blender 5 file'
        self.blocks, self.where, at = [], {}, 17
        while True:
            code, kind, old, size, count = struct.unpack_from('<4siQqq', self.data, at)
            code = code.rstrip(b'\0').decode()
            at += 32
            if code == 'ENDB':
                break
            self.blocks.append((code, kind, old, size, count, at))
            self.where.setdefault(old, []).append(len(self.blocks) - 1)
            if code == 'DNA1':
                self.layout(self.data[at:at + size])
            at += size
        self.starts = [b[5] for b in self.blocks]
        self.owners = [i for i, b in enumerate(self.blocks) if b[0] != 'DATA']

    def layout(self, d):
        at = 8

        def words():
            nonlocal at
            n = struct.unpack_from('<i', d, at)[0]
            out, at = [], at + 4
            for _ in range(n):
                end = d.index(b'\0', at)
                out.append(d[at:end].decode())
                at = end + 1
            at = (at + 3) // 4 * 4 + 4
            return out
        names, types = words(), words()
        sizes = struct.unpack_from(f'<{len(types)}h', d, at)
        at = (at + 2 * len(types) + 3) // 4 * 4 + 4
        n = struct.unpack_from('<i', d, at)[0]
        at += 4
        self.sizes, self.fields, self.kinds = dict(zip(types, sizes)), {}, []
        for _ in range(n):
            kind, many = struct.unpack_from('<hh', d, at)
            at += 4
            offset, fields = 0, {}
            for _ in range(many):
                t, w = struct.unpack_from('<hh', d, at)
                at += 4
                word = names[w]
                shape = tuple(int(x) for x in re.findall(r'\[(\d+)\]', word))
                stars = word.count('*')
                fields[re.sub(r'\[.*|[*()]', '', word)] = types[t], stars, shape, offset
                offset += (8 if stars else sizes[t]) * int(np.prod(shape) if shape else 1)
            self.fields[types[kind]] = fields
            self.kinds.append(types[kind])

    def block(self, old, at):
        """The block that a pointer stands for, seen from a place in the file. Addresses repeat, and only mean the same thing within one object's own data."""
        found = self.where.get(old, ())
        here = bisect.bisect_right(self.starts, at) - 1
        k = bisect.bisect_right(self.owners, here)
        first, last = self.owners[k - 1] if k else 0, self.owners[k] if k < len(self.owners) else len(self.blocks)
        for i in found:
            if first <= i < last:
                return self.blocks[i]
        return next((self.blocks[i] for i in found if self.blocks[i][0] != 'DATA'), None)

    def follow(self, old, kind, at):
        b = self.block(old, at)
        if not b:
            return None
        real = self.kinds[b[1]]
        return Thing(self, real if kind in ('void', 'ID') or kind not in self.fields else kind, b[5])

    def array(self, thing, field, dtype, count=None):
        _, _, _, size, _, at = self.block(thing.raw(field), thing.at)
        n = size // np.dtype(dtype).itemsize
        return np.frombuffer(self.data, dtype, n if count is None else count, at)

    def many(self, thing, field, kind):
        """All structs of an array."""
        _, _, _, size, _, at = self.block(thing.raw(field), thing.at)
        step = self.sizes[kind]
        return [Thing(self, kind, at + i * step) for i in range(size // step)]

    def chain(self, listbase, kind):
        out, next_ = [], listbase.raw('first')
        while next_:
            t = self.follow(next_, kind, listbase.at if not out else out[-1].at)
            out.append(t)
            next_ = t.raw('next')
        return out

    def all(self, code):
        return [Thing(self, self.kinds[k], at) for c, k, _, _, _, at in self.blocks if c == code]
