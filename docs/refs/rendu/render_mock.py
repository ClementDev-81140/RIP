"""Maquette de rendu RIP (références visuelles, pas du code du jeu).

Usage : python3 render_mock.py X0 Y0 LARGEUR HAUTEUR PIXELS_PAR_CELLULE SORTIE.png
  vue complète : 0 0 140 140 10 maquette-complete.png
  zoom Vaour   : 42 42 56 56 25 maquette-zoom.png
Dépend de numpy et Pillow. Les territoires, bataillons et l'interface sont fictifs.
"""
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FP = '/usr/share/fonts/opentype/inter/Inter-Regular.otf'
def FNT(n):
    return ImageFont.truetype(FP, int(n))
import os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')
m = json.load(open(os.path.join(ROOT, 'packages/mapgen/maps/vaour.json')))
bld = json.load(open(os.path.join(ROOT, 'packages/mapgen/data/raw/overpass-buildings.json')))['elements']
W = H = 140
X0, Y0, WW, HH, CELL = [int(v) for v in sys.argv[1:6]]
OUT = sys.argv[6]
SS = 2
K = CELL * SS
NW, NH = WW * K, HH * K
F = 0.5 + CELL / 20.0          # échelle des traits selon le zoom
rng = np.random.default_rng(7)
BG = (35, 33, 32)

terrain, roads, water = m['terrain'], m['roads'], m['water']
alt = np.array(m['altitude'], dtype=float).reshape(H, W)


def gblur(a, s):
    r = int(s * 3) + 1
    k = np.exp(-(np.arange(-r, r + 1) ** 2) / (2 * s * s))
    k /= k.sum()
    a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, r, mode='edge'), k, 'valid'), 0, a)
    a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, r, mode='edge'), k, 'valid'), 1, a)
    return a


def C(x, y):
    return ((x - X0 + 0.5) * K, (y - Y0 + 0.5) * K)


def inwin(x, y, pad=0):
    return X0 - pad <= x < X0 + WW + pad and Y0 - pad <= y < Y0 + HH + pad


# ---------- 1. fond + relief en terrasses ----------
alt_s = gblur(alt, 1.2)
win = alt_s[Y0:Y0 + HH, X0:X0 + WW].astype(np.float32)
big = np.array(Image.fromarray(win, mode='F').resize((NW, NH), Image.BICUBIC))
band = np.floor((big - 270) / 28).astype(np.int16)
img = np.zeros((NH, NW, 3), dtype=np.uint8)
lift = np.clip(band, 0, 9) * 3
for c in range(3):
    img[:, :, c] = np.clip(BG[c] + lift, 0, 255)
edge = np.zeros((NH, NW), dtype=bool)
edge[:, :-1] |= band[:, :-1] != band[:, 1:]
edge[:-1, :] |= band[:-1, :] != band[1:, :]
img[edge] = (23, 22, 21)
sh = np.zeros_like(edge)
sh[2:, 2:] = edge[:-2, :-2]
lt = sh & ~edge
img[lt] = np.clip(img[lt].astype(int) + 8, 0, 255).astype(np.uint8)
canvas = Image.fromarray(img, 'RGB').convert('RGBA')

# ---------- 2. territoires (démo) ----------
HQS = [((28, 56), 34, (58, 102, 240)), ((112, 88), 36, (232, 58, 58)), ((96, 20), 26, (240, 200, 40))]
noise = gblur(rng.normal(size=(H, W)), 3.0) * 9
yy, xx = np.mgrid[0:H, 0:W]
owner = -np.ones((H, W), dtype=int)
best = np.full((H, W), 1e9)
for i, ((hx, hy), r, _) in enumerate(HQS):
    d = np.hypot(xx - hx, yy - hy) + noise
    ok = (d < r) & (d < best)
    owner[ok] = i
    best[ok] = d[ok]
for y in range(H):
    for x in range(W):
        if terrain[y][x] == '~':
            owner[y, x] = -1
ow = np.kron(owner[Y0:Y0 + HH, X0:X0 + WW], np.ones((K, K), dtype=np.int8))
tarr = np.zeros((NH, NW, 4), dtype=np.uint8)
for i, (_, _, col) in enumerate(HQS):
    mask = ow == i
    tarr[mask] = (*col, 34)
    e = np.zeros_like(mask)
    e[:, :-1] |= mask[:, :-1] != mask[:, 1:]
    e[:-1, :] |= mask[:-1, :] != mask[1:, :]
    e[:, 1:] |= mask[:, 1:] != mask[:, :-1]
    e[1:, :] |= mask[1:, :] != mask[:-1, :]
    for dx in range(int(1 + F * 1.5)):
        e2 = np.zeros_like(e)
        e2[dx:, :] |= e[: NH - dx, :]
        e2[:, dx:] |= e[:, : NW - dx]
        e = e | e2
    tarr[e & mask] = (*col, 235)
canvas = Image.alpha_composite(canvas, Image.fromarray(tarr, 'RGBA'))
draw = ImageDraw.Draw(canvas, 'RGBA')

# ---------- 3. forêts : nuages de points légers ----------
nper = max(2, int(CELL * CELL / 34))
for y in range(Y0, Y0 + HH):
    for x in range(X0, X0 + WW):
        if terrain[y][x] == 'f':
            for _ in range(nper):
                px = (x - X0 + rng.random()) * K
                py = (y - Y0 + rng.random()) * K
                r = (0.8 + rng.random() * 1.1) * SS
                g = int(rng.integers(0, 3))
                col = [(70, 84, 73), (58, 71, 62), (82, 97, 84)][g]
                draw.ellipse((px - r, py - r, px + r, py + r), fill=(*col, 205))

# ---------- 4. ruisseaux ----------
def is_water(x, y):
    return 0 <= x < W and 0 <= y < H and water[y][x] in 'sRd'

WC = (100, 134, 154, 255)
for y in range(max(0, Y0 - 1), min(H, Y0 + HH + 1)):
    for x in range(max(0, X0 - 1), min(W, X0 + WW + 1)):
        if water[y][x] in 'sRd':
            for dx, dy in ((1, 0), (0, 1)):
                if is_water(x + dx, y + dy):
                    draw.line([C(x, y), C(x + dx, y + dy)], fill=WC, width=int(2.4 * F * SS))

# ---------- 5. routes lissées : le héros visuel ----------
RANK = {'p': 0, 'S': 1, 'M': 2}
STYLE = {'M': ((238, 233, 220), 3.4), 'S': ((170, 166, 155), 2.0), 'p': ((80, 77, 72), 1.0)}


def road_at(x, y):
    if 0 <= x < W and 0 <= y < H:
        c = roads[y][x]
        if c in RANK:
            return c
        if terrain[y][x] == 'b':
            return 'M'
    return None

def has_diag(x, y):
    return any(road_at(x + a, y + b) for a in (-1, 1) for b in (-1, 1))


for cls in ('p', 'S', 'M'):
    col, wpx = STYLE[cls]
    mask = Image.new('L', (NW, NH), 0)
    md = ImageDraw.Draw(mask)
    wd = int(wpx * F * SS)
    for y in range(max(0, Y0 - 1), min(H, Y0 + HH + 1)):
        for x in range(max(0, X0 - 1), min(W, X0 + WW + 1)):
            c = road_at(x, y)
            if c is None or RANK[c] < RANK[cls]:
                continue
            for dx, dy in ((1, 0), (0, 1)):
                c2 = road_at(x + dx, y + dy)
                if c2 is not None and min(RANK[c], RANK[c2]) == RANK[cls]:
                    md.line([C(x, y), C(x + dx, y + dy)], fill=255, width=wd)
            if RANK[c] == RANK[cls]:
                cx, cy = C(x, y)
                md.ellipse((cx - wd / 2, cy - wd / 2, cx + wd / 2, cy + wd / 2), fill=255)
    sg = K * 0.30
    thr = 255 * {'M': 0.62, 'S': 0.78, 'p': 0.9}[cls] * min(1.0, wd / (2.507 * sg))
    # lissage : flou puis seuil, pour effacer l'escalier de la grille
    mask = mask.filter(ImageFilter.GaussianBlur(sg)).point(lambda v, t=thr: 255 if v > t else 0)
    mask = mask.filter(ImageFilter.GaussianBlur(0.8 * SS))
    layer = Image.new('RGBA', (NW, NH), (*col, 255))
    canvas.paste(layer, (0, 0), mask)
draw = ImageDraw.Draw(canvas, 'RGBA')

for b in m['bridges']:
    if inwin(b['x'], b['y'], 1):
        cx, cy = C(b['x'], b['y'])
        r = 6.5 * F * SS
        draw.rectangle((cx - r, cy - r, cx + r, cy + r), outline=(238, 233, 220, 255), width=int(1.6 * SS))

# ---------- 6. bâtiments : blocs gris extrudés ----------
lat0, lon0 = m['meta']['center']['lat'], m['meta']['center']['lon']
kx = math.cos(math.radians(lat0)) * 111320 / 25
ky = 111320 / 25
blocks = []
for e in bld:
    c = e.get('center')
    if c:
        x = 70 + (c['lon'] - lon0) * kx
        y = 70 - (c['lat'] - lat0) * ky
        if inwin(x, y, 1):
            blocks.append((x, y))
blocks.sort(key=lambda p: p[1])
bs = CELL / 10.0
for (x, y) in blocks:
    px, py = (x - X0) * K, (y - Y0) * K
    w = (3.4 + rng.random() * 2.4) * bs * SS * (1.0 if CELL < 15 else 0.9)
    d = (4.0 + rng.random() * 2.4) * bs * SS * (1.0 if CELL < 15 else 0.9)
    h = (2.6 + rng.random() * 1.6) * bs * SS
    draw.polygon([(px - w / 2 + h, py - d / 2 + h), (px + w / 2 + h, py - d / 2 + h),
                  (px + w / 2 + h * 1.5, py + d / 2 + h * 1.5), (px - w / 2 + h * 1.5, py + d / 2 + h * 1.5)],
                 fill=(12, 11, 11, 140))
    draw.rectangle((px - w / 2, py - d / 2, px + w / 2, py + d / 2), fill=(84, 81, 77, 255))
    draw.rectangle((px - w / 2, py - d / 2 - h, px + w / 2, py + d / 2 - h), fill=(158, 155, 148, 255))

# ---------- 7. lieux ----------
font = FNT(int(11 * SS * (1 + (CELL - 10) / 60)))
font_b = FNT(int(15 * SS * (1 + (CELL - 10) / 60)))


def tw_(text, f, sp):
    return sum(draw.textlength(ch, font=f) + sp * SS for ch in text.upper())


def spaced(text, xy, f, fill, sp=1.5, halo=True):
    x, y = xy
    for ch in text.upper():
        draw.text((x, y), ch, font=f, fill=fill, stroke_width=int(2.2 * SS) if halo else 0, stroke_fill=(30, 28, 27, 255))
        x += draw.textlength(ch, font=f) + sp * SS


for p in m['places']:
    px_, py_ = p['cell']['x'], p['cell']['y']
    if not inwin(px_, py_, 0):
        continue
    cx, cy = C(px_, py_)
    name = p['name']
    if p['type'] == 'vaour':
        t = tw_(name, font_b, 2.5)
        lift = 17 * bs * SS + 22 * SS
        draw.rounded_rectangle((cx - t / 2 - 9 * SS, cy - lift - 4 * SS, cx + t / 2 + 9 * SS, cy - lift + 25 * SS * (1 + (CELL - 10) / 60)),
                               radius=6 * SS, fill=(60, 58, 56, 240))
        spaced(name, (cx - t / 2, cy - lift), font_b, (238, 233, 220, 255), 2.5, halo=False)
    elif p['type'] == 'hamlet':
        t = tw_(name, font, 1.5)
        spaced(name, (cx - t / 2, cy - 16 * bs * SS - 14 * SS), font, (214, 209, 198, 255))
    else:
        r = 3.2 * F * SS
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(214, 209, 198, 255), width=int(1.4 * SS))

# ---------- 8. bataillons ----------
def battalion(cx, cy, cols, rows, col, spacing=3.4):
    sp = spacing * (CELL / 10.0) ** 0.8 * SS
    r = 1.25 * (CELL / 10.0) ** 0.6 * SS
    x0 = cx - (cols - 1) * sp / 2
    y0 = cy - (rows - 1) * sp / 2
    for i in range(cols):
        for j in range(rows):
            px, py = x0 + i * sp, y0 + j * sp
            draw.ellipse((px - r, py - r, px + r, py + r), fill=(*col, 255))
    return (cols - 1) * sp / 2


def dotted_curve(p0, p1, p2, col=(242, 238, 228)):
    pts = []
    for i in range(201):
        t = i / 200
        pts.append(((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
                    (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]))
    for i in range(0, 200, 4):
        draw.line([pts[i], pts[i + 1]], fill=(*col, 245), width=int(1.7 * F * SS))
    mx, my = pts[100]
    r = 5 * F * SS
    draw.ellipse((mx - r, my - r, mx + r, my + r), outline=(*col, 255), width=int(1.6 * SS))
    draw.ellipse((mx - 1.4 * SS, my - 1.4 * SS, mx + 1.4 * SS, my + 1.4 * SS), fill=(*col, 255))
    a, b = pts[199], pts[195]
    ang = math.atan2(a[1] - b[1], a[0] - b[0])
    L = 9 * F * SS
    draw.polygon([a, (a[0] - L * math.cos(ang - 0.45), a[1] - L * math.sin(ang - 0.45)),
                  (a[0] - L * math.cos(ang + 0.45), a[1] - L * math.sin(ang + 0.45))], fill=(*col, 255))

if inwin(52, 66):
    bx, by = C(52, 66)
    half = battalion(bx, by, 20, 5, (58, 102, 240))
    dotted_curve((bx + half + 4 * SS, by - 8 * SS), C(60, 52), C(66, 63))
if inwin(88, 80):
    rx, ry = C(88, 80)
    half = battalion(rx, ry, 20, 5, (232, 58, 58))
    dotted_curve((rx - half - 4 * SS, ry + 6 * SS), C(82, 93), C(76, 77))
if inwin(98, 38):
    jx, jy = C(98, 38)
    battalion(jx, jy, 8, 3, (240, 200, 40))

# ---------- 9. HUD (maquette) ----------
OW, OH = 1400, 1400
final = canvas.convert('RGB').resize((OW, OH), Image.LANCZOS).convert('RGBA')
d2 = ImageDraw.Draw(final, 'RGBA')
f_s = FNT(13)
f_m = FNT(15)
f_l = FNT(22)


def sp2(text, xy, f, fill, sp=1.4):
    x, y = xy
    for ch in text.upper():
        d2.text((x, y), ch, font=f, fill=fill)
        x += d2.textlength(ch, font=f) + sp
    return x


d2.rounded_rectangle((20, 18, 250, 96), radius=10, fill=(35, 33, 32, 200))
sp2('TOUR 12 / 36', (36, 30), f_m, (238, 233, 220, 255))
d2.rectangle((36, 54, 126, 56), fill=(255, 0, 255, 255))
sp2('SEUIL 75 %  ·  TOI 31 %', (36, 66), f_s, (170, 166, 158, 255))
d2.rounded_rectangle((1290, 30, 1372, 66), radius=8, fill=(62, 60, 58, 255))
sp2('MENU', (1309, 40), f_m, (225, 221, 210, 255))

bar = (330, 1250, 1070, 1370)
d2.rounded_rectangle((bar[0] + 3, bar[1] + 5, bar[2] + 3, bar[3] + 5), radius=14, fill=(15, 14, 14, 120))
d2.rounded_rectangle(bar, radius=14, fill=(45, 43, 41, 245))
for i, (lab, shp) in enumerate([('INF', 'o'), ('CAV', 't'), ('ECL', 'd'), ('GEN', 'h'), ('ART', 's')]):
    x0 = bar[0] + 22 + i * 84
    d2.rounded_rectangle((x0, bar[1] + 18, x0 + 70, bar[1] + 100), radius=9, fill=(66, 64, 62, 255))
    cx, cy = x0 + 35, bar[1] + 46
    c = (130, 160, 255, 255)
    if shp == 'o':
        d2.ellipse((cx - 11, cy - 11, cx + 11, cy + 11), fill=c)
    elif shp == 't':
        d2.polygon([(cx, cy - 12), (cx - 12, cy + 10), (cx + 12, cy + 10)], fill=c)
    elif shp == 'd':
        d2.polygon([(cx, cy - 13), (cx - 11, cy), (cx, cy + 13), (cx + 11, cy)], fill=c)
    elif shp == 'h':
        d2.polygon([(cx - 6, cy - 11), (cx + 6, cy - 11), (cx + 12, cy), (cx + 6, cy + 11), (cx - 6, cy + 11), (cx - 12, cy)], fill=c)
    else:
        d2.rectangle((cx - 10, cy - 10, cx + 10, cy + 10), fill=c)
    sp2(lab, (x0 + 14, bar[1] + 72), f_s, (200, 196, 186, 255))
btn = (bar[0] + 460, bar[1] + 14, bar[2] - 18, bar[3] - 14)
d2.rounded_rectangle((btn[0], btn[1] + 4, btn[2], btn[3] + 4), radius=10, fill=(150, 146, 136, 255))
d2.rounded_rectangle(btn, radius=10, fill=(234, 230, 218, 255))
tw = sum(d2.textlength(ch, font=f_l) + 2 for ch in 'VALIDER')
sp2('VALIDER', ((btn[0] + btn[2]) / 2 - tw / 2, (btn[1] + btn[3]) / 2 - 13), f_l, (38, 36, 35, 255), 2)
d2.rounded_rectangle((1075, 1262, 1345, 1318), radius=8, fill=(35, 33, 32, 200))
sp2('TROUPES 118 / 420', (1090, 1270), f_s, (205, 201, 191, 255))
d2.rectangle((1090, 1296, 1330, 1300), fill=(70, 68, 66, 255))
d2.rectangle((1090, 1296, 1090 + 240 * 118 // 420, 1300), fill=(238, 233, 220, 255))

final.convert('RGB').save(OUT, optimize=True)
print('ok', OUT)
