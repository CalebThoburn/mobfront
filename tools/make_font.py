#!/usr/bin/env python3
"""Builds fonts/mobfront-pixel.ttf: a blocky pixel font in the spirit of Minecraft's
(5-pixel-wide letters, 7 pixels tall, 1 pixel apart), with every glyph drawn here from
scratch. No dependencies: writes the TrueType tables directly.

    python3 tools/make_font.py
"""
import os, struct, time

# Each glyph: rows top to bottom. Rows 0-6 sit on the baseline (row 6 is the bottom row);
# rows 7-8 hang below it (descenders). '#' = pixel. Width = longest row.
G = {}
def g(ch, *rows): G[ch] = list(rows)

# ---- digits: made to be told apart at a glance
g('0', '.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.')
g('1', '..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '#####')
g('2', '.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####')
g('3', '.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.')
g('4', '...##', '..#.#', '.#..#', '#...#', '#####', '....#', '....#')
g('5', '#####', '#....', '####.', '....#', '....#', '#...#', '.###.')
g('6', '..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.')
g('7', '#####', '#...#', '....#', '...#.', '..#..', '..#..', '..#..')
g('8', '.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.')
g('9', '.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..')
# ---- capitals
g('A', '.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#')
g('B', '####.', '#...#', '####.', '#...#', '#...#', '#...#', '####.')
g('C', '.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.')
g('D', '####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.')
g('E', '#####', '#....', '###..', '#....', '#....', '#....', '#####')
g('F', '#####', '#....', '###..', '#....', '#....', '#....', '#....')
g('G', '.####', '#....', '#..##', '#...#', '#...#', '#...#', '.###.')
g('H', '#...#', '#...#', '#####', '#...#', '#...#', '#...#', '#...#')
g('I', '###', '.#.', '.#.', '.#.', '.#.', '.#.', '###')
g('J', '....#', '....#', '....#', '....#', '....#', '#...#', '.###.')
g('K', '#...#', '#..#.', '###..', '#..#.', '#...#', '#...#', '#...#')
g('L', '#....', '#....', '#....', '#....', '#....', '#....', '#####')
g('M', '#...#', '##.##', '#.#.#', '#...#', '#...#', '#...#', '#...#')
g('N', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#')
g('O', '.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.')
g('P', '####.', '#...#', '####.', '#....', '#....', '#....', '#....')
g('Q', '.###.', '#...#', '#...#', '#...#', '#...#', '#..#.', '.##.#')
g('R', '####.', '#...#', '####.', '#...#', '#...#', '#...#', '#...#')
g('S', '.####', '#....', '.###.', '....#', '....#', '#...#', '.###.')
g('T', '#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..')
g('U', '#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.')
g('V', '#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..')
g('W', '#...#', '#...#', '#...#', '#...#', '#.#.#', '##.##', '#...#')
g('X', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#', '#...#')
g('Y', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..', '..#..')
g('Z', '#####', '....#', '...#.', '..#..', '.#...', '#....', '#####')
# ---- lower case (x-height 5)
E2 = ['', '']   # two empty rows above x-height letters
g('a', *E2, '.###.', '....#', '.####', '#...#', '.####')
g('b', '#....', '#....', '#.##.', '##..#', '#...#', '#...#', '####.')
g('c', *E2, '.###.', '#...#', '#....', '#...#', '.###.')
g('d', '....#', '....#', '.##.#', '#..##', '#...#', '#...#', '.####')
g('e', *E2, '.###.', '#...#', '#####', '#....', '.####')
g('f', '..##', '.#..', '####', '.#..', '.#..', '.#..', '.#..')
g('g', *E2, '.####', '#...#', '#...#', '#...#', '.####', '....#', '####.')
g('h', '#....', '#....', '#.##.', '##..#', '#...#', '#...#', '#...#')
g('i', '#', '', '#', '#', '#', '#', '#')
g('j', '...#', '', '...#', '...#', '...#', '...#', '...#', '#..#', '.##.')
g('k', '#...', '#...', '#..#', '#.#.', '##..', '#.#.', '#..#')
g('l', '#.', '#.', '#.', '#.', '#.', '#.', '.#')
g('m', *E2, '##.#.', '#.#.#', '#.#.#', '#...#', '#...#')
g('n', *E2, '#.##.', '##..#', '#...#', '#...#', '#...#')
g('o', *E2, '.###.', '#...#', '#...#', '#...#', '.###.')
g('p', *E2, '#.##.', '##..#', '#...#', '#...#', '####.', '#....', '#....')
g('q', *E2, '.##.#', '#..##', '#...#', '#...#', '.####', '....#', '....#')
g('r', *E2, '#.##.', '##..#', '#....', '#....', '#....')
g('s', *E2, '.####', '#....', '.###.', '....#', '####.')
g('t', '.#.', '.#.', '###', '.#.', '.#.', '.#.', '..#')
g('u', *E2, '#...#', '#...#', '#...#', '#...#', '.####')
g('v', *E2, '#...#', '#...#', '#...#', '.#.#.', '..#..')
g('w', *E2, '#...#', '#...#', '#.#.#', '#.#.#', '.####')
g('x', *E2, '#...#', '.#.#.', '..#..', '.#.#.', '#...#')
g('y', *E2, '#...#', '#...#', '#...#', '#...#', '.####', '....#', '####.')
g('z', *E2, '#####', '...#.', '..#..', '.#...', '#####')
# ---- punctuation and symbols
g('!', '#', '#', '#', '#', '#', '', '#')
g('"', '#.#', '#.#')
g('#', '.#.#.', '#####', '.#.#.', '.#.#.', '#####', '.#.#.')
g('$', '..#..', '.####', '#....', '.###.', '....#', '####.', '..#..')
g('%', '##..#', '##.#.', '...#.', '..#..', '.#...', '.#.##', '#..##')
g('&', '.##..', '#..#.', '.##..', '.##.#', '#..#.', '#..#.', '.##.#')
g("'", '#', '#')
g('(', '..#', '.#.', '#..', '#..', '#..', '.#.', '..#')
g(')', '#..', '.#.', '..#', '..#', '..#', '.#.', '#..')
g('*', '', '..#..', '#.#.#', '.###.', '#.#.#', '..#..')
g('+', '', '..#..', '..#..', '#####', '..#..', '..#..')
g(',', '', '', '', '', '', '#', '#', '#')
g('-', '', '', '', '#####')
g('.', '', '', '', '', '', '', '#')
g('/', '....#', '...#.', '...#.', '..#..', '.#...', '.#...', '#....')
g(':', '', '#', '', '', '', '', '#')
g(';', '', '#', '', '', '', '#', '#', '#')
g('<', '...#', '..#.', '.#..', '#...', '.#..', '..#.', '...#')
g('=', '', '', '#####', '', '#####')
g('>', '#...', '.#..', '..#.', '...#', '..#.', '.#..', '#...')
g('?', '.###.', '#...#', '....#', '...#.', '..#..', '', '..#..')
g('@', '.###.', '#...#', '#.###', '#.#.#', '#.###', '#....', '.####')
g('[', '###', '#..', '#..', '#..', '#..', '#..', '###')
g('\\', '#....', '.#...', '.#...', '..#..', '...#.', '...#.', '....#')
g(']', '###', '..#', '..#', '..#', '..#', '..#', '###')
g('^', '..#..', '.#.#.', '#...#')
g('_', '', '', '', '', '', '', '', '#####')
g('`', '#.', '.#')
g('{', '..#', '.#.', '.#.', '#..', '.#.', '.#.', '..#')
g('|', '#', '#', '#', '#', '#', '#', '#')
g('}', '#..', '.#.', '.#.', '..#', '.#.', '.#.', '#..')
g('~', '', '', '.##.#', '#.##.')
# a few the game's text uses
g('×', *E2, '#...#', '.#.#.', '..#..', '.#.#.', '#...#')
g('·', '', '', '', '#')
g('•', '', '', '##', '##')
g('→', '', '..#..', '...#.', '#####', '...#.', '..#..')
g('–', '', '', '', '#####')
g('—', '', '', '', '#######')
g('…', '', '', '', '', '', '', '#.#.#')
g('’', '#', '#'); g('‘', '#', '#'); g('“', '#.#', '#.#'); g('”', '#.#', '#.#')
g('°', '.#.', '#.#', '.#.')

PX = 100                 # font units per pixel; 10 pixels to the em
EM = 1000
ASC, DESC = 800, -200    # 8 pixels above the baseline (7 + a gap), 2 below

def outline(rows):
    """Merge pixels into rectangles (horizontal runs stacked vertically) -> contours."""
    runs = []
    for r, row in enumerate(rows):
        c = 0
        while c < len(row):
            if row[c] == '#':
                s = c
                while c < len(row) and row[c] == '#': c += 1
                runs.append([r, r, s, c])
            else:
                c += 1
    # stack identical runs on consecutive rows
    merged = []
    for run in runs:
        for m in merged:
            if m[1] == run[0] - 1 and m[2] == run[2] and m[3] == run[3]:
                m[1] = run[0]; break
        else:
            merged.append(run)
    contours = []
    for r0, r1, c0, c1 in merged:
        x0, x1 = c0 * PX, c1 * PX
        y1 = (6 - r0 + 1) * PX   # row 6 sits on the baseline
        y0 = (6 - r1) * PX
        contours.append([(x0, y0), (x0, y1), (x1, y1), (x1, y0)])   # clockwise
    return contours

def glyph_data(contours):
    if not contours: return b''
    pts = [p for c in contours for p in c]
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    out = struct.pack('>hhhhh', len(contours), min(xs), min(ys), max(xs), max(ys))
    end = -1
    for c in contours:
        end += len(c); out += struct.pack('>H', end)
    out += struct.pack('>H', 0)
    out += bytes([1] * len(pts))   # on-curve, x/y as shorts
    px = py = 0
    xd = b''; yd = b''
    for x, y in pts:
        xd += struct.pack('>h', x - px); yd += struct.pack('>h', y - py); px, py = x, y
    out += xd + yd
    if len(out) % 2: out += b'\0'
    return out

def checksum(data):
    data += b'\0' * ((4 - len(data) % 4) % 4)
    return sum(struct.unpack('>%dI' % (len(data) // 4), data)) & 0xFFFFFFFF

def build():
    chars = sorted(G, key=ord)
    glyphs = [('.notdef', [], 5 * PX), ('space', [], 4 * PX)]
    cmap = {32: 1}
    for ch in chars:
        rows = G[ch]
        w = max((len(r) for r in rows), default=0)
        glyphs.append((ch, outline(rows), (w + 1) * PX))
        cmap[ord(ch)] = len(glyphs) - 1
    # .notdef: a hollow box
    glyphs[0] = ('.notdef', outline(['####', '#..#', '#..#', '#..#', '#..#', '#..#', '####']), 5 * PX)
    glyf = b''; loca = []
    for _, cont, _ in glyphs:
        loca.append(len(glyf)); glyf += glyph_data(cont)
    loca.append(len(glyf))
    n = len(glyphs)
    maxpts = max((sum(len(c) for c in cont) for _, cont, _ in glyphs), default=0)
    maxcont = max((len(cont) for _, cont, _ in glyphs), default=0)
    allx = [p[0] for _, cont, _ in glyphs for c in cont for p in c] or [0]
    ally = [p[1] for _, cont, _ in glyphs for c in cont for p in c] or [0]
    now = int(time.time()) + 2082844800
    T = {}
    T['head'] = struct.pack('>IIIIHHqqhhhhHHhhh', 0x00010000, 0x00010000, 0, 0x5F0F3CF5, 0b1011, EM, now, now,
                            min(allx), min(ally), max(allx), max(ally), 0, 8, 2, 1, 0)
    adv = max(a for _, _, a in glyphs)
    T['hhea'] = struct.pack('>IhhhHhhhhhhhhhhhH', 0x00010000, ASC, DESC, 0, adv, 0, 0, max(allx), 1, 0, 0, 0, 0, 0, 0, 0, n)
    T['maxp'] = struct.pack('>IHHHHHHHHHHHHHH', 0x00010000, n, maxpts, maxcont, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)
    T['hmtx'] = b''.join(struct.pack('>Hh', a, 0) for _, _, a in glyphs)
    T['loca'] = b''.join(struct.pack('>I', o) for o in loca)
    T['glyf'] = glyf
    # cmap format 4
    codes = sorted(cmap)
    segs = []
    for c in codes:
        if segs and segs[-1][1] == c - 1 and cmap[c] == cmap[segs[-1][1]] + 1: segs[-1][1] = c
        else: segs.append([c, c])
    segs.append([0xFFFF, 0xFFFF])
    sc = len(segs)
    ends = b''.join(struct.pack('>H', e) for _, e in segs)
    starts = b''.join(struct.pack('>H', s) for s, _ in segs)
    deltas = b''.join(struct.pack('>H', ((cmap[s] - s) % 0x10000) if s != 0xFFFF else 1) for s, _ in segs)
    ranges = b'\0\0' * sc
    sr = 2 ** (sc.bit_length() - 1) * 2
    sub = struct.pack('>HHHHHHH', 4, 0, 0, sc * 2, sr, (sr // 2).bit_length() - 1, sc * 2 - sr) + ends + b'\0\0' + starts + deltas + ranges
    sub = sub[:2] + struct.pack('>H', len(sub)) + sub[4:]
    T['cmap'] = struct.pack('>HHHHI', 0, 1, 3, 1, 12) + sub
    names = {1: 'Mobfront Pixel', 2: 'Regular', 3: 'Mobfront Pixel Regular', 4: 'Mobfront Pixel', 5: 'Version 1.0', 6: 'MobfrontPixel-Regular'}
    recs = b''; strs = b''
    for nid, txt in names.items():
        e = txt.encode('utf-16-be')
        recs += struct.pack('>HHHHHH', 3, 1, 0x409, nid, len(e), len(strs)); strs += e
    T['name'] = struct.pack('>HHH', 0, len(names), 6 + 12 * len(names)) + recs + strs
    T['post'] = struct.pack('>IIhhIIIII', 0x00030000, 0, -100, 50, 0, 0, 0, 0, 0)
    T['OS/2'] = struct.pack('>HhHHHhhhhhhhhhhh10sIIII4sHHHhhhHHII', 1, 550, 400, 5, 0, 300, 300, 0, 0, 300, 300, 0, 0, 50, 400, 0,
                            b'\0' * 10, 0, 0, 0, 0, b'MOBF', 0x40, min(codes), min(max(codes), 0xFFFF), ASC, DESC, 0, ASC, -DESC, 1, 0)
    tags = sorted(T)
    nt = len(tags)
    es = 2 ** (nt.bit_length() - 1)
    head = struct.pack('>IHHHH', 0x00010000, nt, es * 16, es.bit_length() - 1, nt * 16 - es * 16)
    off = 12 + 16 * nt
    dirs = b''; body = b''
    for t in tags:
        d = T[t]
        dirs += struct.pack('>4sIII', t.encode(), checksum(d), off + len(body), len(d))
        body += d + b'\0' * ((4 - len(d) % 4) % 4)
    font = bytearray(head + dirs + body)
    # head.checkSumAdjustment
    hoff = off + sum(len(T[t]) + (4 - len(T[t]) % 4) % 4 for t in tags[:tags.index('head')])
    adj = (0xB1B0AFBA - checksum(bytes(font))) & 0xFFFFFFFF
    font[hoff + 8:hoff + 12] = struct.pack('>I', adj)
    return bytes(font), n

if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, '..', 'fonts', 'mobfront-pixel.ttf')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    data, n = build()
    open(out, 'wb').write(data)
    print('wrote', os.path.normpath(out), len(data), 'bytes,', n, 'glyphs')
