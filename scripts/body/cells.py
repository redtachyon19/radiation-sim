"""The packed cells of the tissue grid. Each layer is a row of runs: a label, then a length with 7 bits in each byte."""
import numba
import numpy as np


def pack(layers):
    """Gives the bytes of each layer, and where each one starts."""
    runs, offsets = [], [0]
    for cells in layers:
        row = cells.ravel()
        starts = np.concatenate([[0], np.flatnonzero(np.diff(row)) + 1])
        out = bytearray()
        for label, length in zip(row[starts].tolist(), np.diff(np.append(starts, len(row))).tolist()):
            out.append(label)
            while length > 127:
                out.append(length & 127 | 128)
                length >>= 7
            out.append(length)
        runs.append(bytes(out))
        offsets.append(offsets[-1] + len(out))
    return runs, offsets


@numba.njit(cache=True)
def spread(data, offsets, out):
    for k in range(len(offsets) - 1):
        i, at = offsets[k], 0
        while i < offsets[k + 1]:
            label, length, shift = data[i], 0, 0
            i += 1
            while True:
                length |= (data[i] & 127) << shift
                shift += 7
                i += 1
                if data[i - 1] < 128:
                    break
            out[k, at:at + length] = label
            at += length


def unpack(data, meta):
    """Gives the labels by layer, row and column. The data starts at the first layer."""
    nx, ny, nz = meta['size']
    out = np.zeros((nz, ny * nx), np.uint8)
    spread(np.frombuffer(data, np.uint8), np.array(meta['offsets']), out)
    return out.reshape(nz, ny, nx)
