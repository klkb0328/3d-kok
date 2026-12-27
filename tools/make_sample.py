"""예시 모델: 꼬마 우편배달부. 거리 함수로 빚어 한 덩어리 메시로 만들고, AI 모델처럼 텍스처를 수천 조각으로 자른다.
일부러 넣은 흠: 비뚤어진 왼쪽 눈, 오른소매에 번진 빨강"""
import sys, io
import numpy as np
from skimage.measure import marching_cubes
import fast_simplification
from PIL import Image
from meshkit import shatter, raster, write_glb

def L(p): return np.sqrt((p * p).sum(-1))
def sph(p, c, r): return L(p - np.array(c)) - r
def ell(p, c, r): q = (p - np.array(c)) / np.array(r); k = L(q); return (k - 1) * min(r) * .5 + (k - 1) * np.min(r) * .5
def cap(p, a, b, ra, rb=None):
    a, b = np.array(a), np.array(b); d = b - a; t = ((p - a) @ d / (d @ d)).clip(0, 1); return L(p - a - t[..., None] * d) - (ra + ((rb if rb is not None else ra) - ra) * t)
def cone(p, y0, y1, r0, r1, z=1.):
    r = np.sqrt(p[..., 0] ** 2 + (p[..., 2] * z) ** 2); t = ((p[..., 1] - y0) / (y1 - y0)).clip(0, 1); d = np.stack([r - (r0 + (r1 - r0) * t), np.maximum(y0 - p[..., 1], p[..., 1] - y1)], -1); return np.minimum(d.max(-1), 0) + L(d.clip(0)) - .012
def tor(p, c, R, r, tilt=0.):
    q = p - np.array(c); s, k = np.sin(tilt), np.cos(tilt); y = q[..., 1] * k - q[..., 2] * s; z = q[..., 1] * s + q[..., 2] * k; return np.sqrt((np.sqrt(q[..., 0] ** 2 + z ** 2) - R) ** 2 + y ** 2) - r
def box(p, c, b, r): q = np.abs(p - np.array(c)) - (np.array(b) - r); return L(q.clip(0)) + np.minimum(q.max(-1), 0) - r
def sleeve(p, a, b, ra, rb, deep):  # 끝이 뚫린 소매
    a, b = np.array(a), np.array(b); d = b - a; l = np.linalg.norm(d); n = d / l; t = (p - a) @ n; r = L(p - a - t[..., None] * n); w = ra + (rb - ra) * (t / l).clip(0, 1.2)
    out = np.maximum(r - w, np.maximum(-t - ra * .6, t - l)); hole = np.maximum(r - (w - .03), l - deep - t); return np.maximum(out, -hole) - .008

HAT, HAIR, SKIN, COAT, SCARF, BAG, BEAD, PANT, BOOT, SLV, SLVR = range(11)
beads = [(.178 * np.sin(a), .80 - .16 * np.cos(a), .215 + .15 * np.cos(a)) for a in np.linspace(-1.25, 1.25, 8)]  # 몸에서 살짝 띄운다. 붙으면 숨길 때 옷까지 뚫린다
def parts(p):
    o = []
    o.append((SKIN, ell(p, (0, 1.23, 0), (.335, .31, .30)))); o += [(SKIN, sph(p, (s * .335, 1.20, -.01), .062)) for s in (1, -1)]; o.append((SKIN, sph(p, (0, 1.175, .305), .032)))
    h = np.maximum(ell(p, (0, 1.26, -.035), (.365, .335, .325)), -np.maximum(p[..., 1] * -1 + 1.0, p[..., 2] - .12 + (p[..., 1] - 1.2) * -.35) * -1); h = np.maximum(h, p[..., 2] - .15 - (p[..., 1] - 1.2) * .5); h = np.maximum(h, 1.06 - p[..., 1]); o.append((HAIR, h))
    c = np.maximum(ell(p, (0, 1.42, -.02), (.375, .245, .355)), 1.40 - p[..., 1]); o.append((HAT, c)); o.append((HAT, np.maximum(ell(p, (0, 1.405, .30), (.27, .035, .20)), .12 - p[..., 2]))); o.append((HAT, sph(p, (0, 1.665, -.02), .035)))
    o.append((COAT, cone(p, .42, .93, .335, .19, 1.12)))
    o.append((SCARF, tor(p, (0, .885, .0), .185, .062, .12))); o.append((SCARF, cap(p, (.12, .87, -.20), (.17, .60, -.315), .05, .06)))
    o += [(BEAD, sph(p, b, .040)) for b in beads]
    o.append((SLV, sleeve(p, (.19, .82, 0), (.50, .56, .10), .095, .135, .13))); o.append((SLVR, sleeve(p, (-.19, .82, 0), (-.52, .66, .20), .095, .135, .13)))
    o.append((SKIN, cap(p, (.40, .64, .07), (.535, .53, .115), .05, .062))); o.append((SKIN, cap(p, (-.42, .71, .14), (-.565, .64, .225), .05, .062)))
    o.append((BAG, box(p, (-.355, .385, .02), (.07, .105, .135), .03))); o.append((BAG, np.maximum(np.abs(((p - np.array([0, .67, 0])) @ (np.array([-.62, .78, 0])))) - .022, cone(p, .42, .93, .357, .197, 1.12))))
    for s in (1, -1): o.append((PANT, cap(p, (s * .14, .45, 0), (s * .145, .17, 0), .098, .088))); o.append((BOOT, ell(p, (s * .15, .085, .045), (.105, .10, .165)))); o.append((BOOT, cap(p, (s * .147, .12, -.01), (s * .147, .20, -.01), .10, .108)))
    return o
def field(p):
    o = parts(p); ids = np.array([i for i, _ in o]); D = np.stack([d for _, d in o], -1); k = .012; m = D.min(-1); return m - k * np.log(np.exp(-(D - m[..., None]) / k).sum(-1)) * .6, ids[D.argmin(-1)]

def color(p):
    _, i = field(p); x, y, z = p[:, 0], p[:, 1], p[:, 2]; C = np.array([[46, 92, 150], [92, 58, 42], [244, 205, 176], [58, 118, 178], [226, 66, 52], [150, 98, 58], [244, 186, 62], [92, 86, 104], [66, 50, 52], [58, 118, 178], [58, 118, 178]], float); c = C[i]
    def mix(m, col): m = np.clip(m, 0, 1)[:, None]; c[:] = c * (1 - m) + np.array(col) * m
    def S(d, w=.006): return np.clip(.5 - d / w, 0, 1)
    f = (i == SKIN) & (z > .05) & (y > .95)
    for s, cx, cy, r in ((-1, -.125, 1.20, .046), (1, .150, 1.145, .058)):  # 왼쪽 눈(+x)은 처지고 크다
        e = np.sqrt((x - cx) ** 2 + ((y - cy) / 1.25) ** 2); mix(f * S(e - r), [44, 34, 40]); mix(f * S(np.hypot(x - cx + .014, y - cy - .02) - r * .3), [255, 255, 255]); mix(f * S(np.abs(y - cy - .105 + (x - cx) ** 2 * 4) - .010) * (np.abs(x - cx) < .05), [92, 58, 42])
        mix(f * np.clip(1 - np.hypot(x - s * .20, (y - 1.10) * 1.3) / .055, 0, 1) * .8, [240, 130, 120])
    mix(f * S(np.abs(y - 1.075 - x * x * 2.2) - .007) * (np.abs(x) < .06), [150, 60, 60])
    h = i == HAT; mix(h * S(np.abs(y - 1.435) - .024) * (z > -9), [30, 58, 100]); mix(h * (z > .1) * S(np.hypot(x, (y - 1.50) * 1.0) - .047), [246, 200, 80]); mix(h * (z > .1) * S(np.maximum(np.abs(x) - .026, np.abs(y - 1.50) - .017)), [255, 250, 236])
    k = i == COAT; mix(k * (z > 0) * S(np.abs(x) - .006), [36, 78, 124]); mix(k * S(np.abs(y - .455) - .018), [246, 200, 80])
    for yy in (.53, .62, .71): mix(k * (z > 0) * S(np.hypot(x - .035, y - yy) - .016), [246, 200, 80])
    mix((i == SCARF) * S(np.abs(((y * 1.0 + x * .4) * 9) % 1 - .5) - .16, .05), [250, 236, 214])
    for sid, a, b in ((SLV, (.19, .82, 0), (.50, .56, .10)), (SLVR, (-.19, .82, 0), (-.52, .66, .20))):
        a, b = np.array(a), np.array(b); d = b - a; t = (p - a) @ d / (d @ d); mix((i == sid) * S(np.abs(t - .9) - .05, .02), [246, 200, 80])
    q = p - np.array([-.36, .78, .12]); n = np.sin(x * 41) * np.cos(z * 37 + y * 29) * .02; mix((i == SLVR) * S(L(q * np.array([1, 1.2, .8])) - .072 - n, .03) * .9, [214, 60, 50])  # 번진 자국
    mix((i == BAG) * (x < -.40) * S(np.maximum(np.abs(y - .425) - .055, np.abs(z - .02) - .105)), [176, 120, 74]); mix((i == BAG) * (x < -.40) * S(np.hypot(y - .375, z - .02) - .018), [246, 200, 80])
    b = i == BOOT; mix(b * S(y - .035), [36, 28, 30]); return c.clip(0, 255)

out, G, target, size = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
h = 1.78 / G; lo = np.array([-.72, -.04, -.46]); n = np.ceil(np.array([1.42, 1.80, .98]) / h).astype(int); g = np.stack(np.meshgrid(*[lo[d] + h * np.arange(n[d]) for d in range(3)], indexing='ij'), -1).astype(np.float32)
D = np.concatenate([field(s)[0] for s in np.array_split(g, 12)]); V, F, _, _ = marching_cubes(D, 0); V = V * h + lo; F = F[:, ::-1] if False else F
nn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); c = V[F].mean(1); eps = 1e-3; up = field(c + nn / (np.linalg.norm(nn, axis=1)[:, None] + 1e-12) * .004)[0]; F = F[:, ::-1] if (up > 0).mean() < .5 else F
if target < len(F): V, F = fast_simplification.simplify(V.astype('f4'), F.astype('i4'), 1 - target / len(F))
V = V.astype(float); N = np.stack([field(V + np.eye(3)[d] * .003)[0] - field(V - np.eye(3)[d] * .003)[0] for d in range(3)], -1); N /= np.linalg.norm(N, axis=1)[:, None] + 1e-12
V2, F2, uv, src, k = shatter(V, F, 24, size)
def bake(face, bar):
    im = np.full((size, size, 3), 118, np.uint8); y, x = np.nonzero(face >= 0); p = (V2[F2[face[y, x]]] * bar[y, x][..., None]).sum(1); im[y, x] = np.concatenate([color(q) for q in np.array_split(p, 16)]); 
    from scipy.ndimage import distance_transform_edt
    _, (iy, ix) = distance_transform_edt(face < 0, return_indices=True); return im[iy, ix]
im = raster(F2, uv, size, bake); b = io.BytesIO(); Image.fromarray(im).save(b, 'JPEG', quality=88)
write_glb(out, V2, F2, uv, N[src], b.getvalue(), 'image/jpeg', 'little_courier', quant=True); import os; print('면', len(F2), '점', len(V2), '조각', k, '크기', os.path.getsize(out))
