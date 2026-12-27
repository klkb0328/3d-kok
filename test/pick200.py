"""양쪽 화면 자리에서 광선을 새로 쏘아, 원래 GLB의 모든 삼각형과 직접 견준다. 툴의 계산은 쓰지 않는다."""
import sys, json, glob, struct, numpy as np
from multiprocessing import Pool
glb, pre = sys.argv[1], sys.argv[2]
def read(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); B = b[20 + n + 8:]
    ty = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}; nc = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = np.dtype(ty[a['componentType']]); c = nc[a['type']]; st = v.get('byteStride', t.itemsize * c); o = v.get('byteOffset', 0) + a.get('byteOffset', 0); idx = np.arange(a['count'])[:, None] * st + np.arange(c * t.itemsize)[None]; r = np.frombuffer(B, 'u1')[o + idx].copy().view(t).reshape(-1, c)
        return r.astype(float) / np.iinfo(t).max if a.get('normalized') else r
    out = []; dbl = []
    def walk(ni, M):
        nd = j['nodes'][ni]; L = np.eye(4)
        if 'matrix' in nd: L = np.array(nd['matrix'], float).reshape(4, 4).T
        else:
            x, y, z, w = nd.get('rotation', [0, 0, 0, 1]); R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]); L[:3, :3] = R * np.array(nd.get('scale', [1, 1, 1])); L[:3, 3] = nd.get('translation', [0, 0, 0])
        W = M @ L
        if 'mesh' in nd:
            for p in j['meshes'][nd['mesh']]['primitives']: V = acc(p['attributes']['POSITION']).astype(float) @ W[:3, :3].T + W[:3, 3]; F = acc(p['indices']).reshape(-1, 3).astype(int) if 'indices' in p else np.arange(len(V)).reshape(-1, 3); out.append(V[F]); dbl.append(np.full(len(F), bool(j['materials'][p['material']].get('doubleSided')) if 'material' in p else False))
        for c in nd.get('children', [])[::-1]: walk(c, W)
    for r in j['scenes'][j.get('scene', 0)]['nodes'][::-1]: walk(r, np.eye(4))
    return np.concatenate(out), np.concatenate(dbl)
T, D2 = read(glb); src = np.fromfile(pre + '.src', '<u4'); part = np.fromfile(pre + '.part', 'u1'); fine = np.fromfile(pre + '.tri', '<f4').reshape(-1, 3, 3).astype(float); direct = len(src) == len(T) and (src == np.arange(len(T))).all()
srcpart = None
def cast(tri, o, d, two=None):  # 뮐러-트롬보레, 앞면만
    a = tri[:, 0]; e1 = tri[:, 1] - a; e2 = tri[:, 2] - a; h = np.cross(d, e2); det = (e1 * h).sum(1); s = o - a; ok = (det > 1e-16) if two is None else (det > 1e-16) | (two & (det < -1e-16)); f = np.where(ok, 1 / np.where(ok, det, 1), 0); u = f * (s * h).sum(1); q = np.cross(s, e1); v = f * (q @ d); t = f * (e2 * q).sum(1); m = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0); i = np.nonzero(m)[0]; return i[np.argmin(t[i])] if len(i) else -1
def lray(c, x, y):
    cy, sy, cp, sp = np.cos(c['yaw']), np.sin(c['yaw']), np.cos(c['pitch']), np.sin(c['pitch']); X = np.array([cy, 0, -sy]); Z = np.array([cp * sy, sp, cp * cy]); Y = np.cross(Z, X); k = c['tan'] * 2 / c['h']; d = X * (x - c['w'] / 2) * k + Y * (c['h'] / 2 - y) * k - Z; return np.array(c['target']) + Z * c['dist'], d / np.linalg.norm(d)
def rray(sh, t, x, y): R = np.array(t['R']); a = (x - sh['w'] / 2) / sh['z'] + sh['cx'] - t['ox']; b = (sh['h'] / 2 - y) / sh['z'] + sh['cy'] - t['oy']; return np.array(t['c']) + R[0] * a + R[1] * b + R[2] * 1e2 * 1, -R[2]
size = np.linalg.norm(T.reshape(-1, 3).max(0) - T.reshape(-1, 3).min(0))
def same(i, tri, r, idx=None):  # 같은 원래 삼각형인가
    return i >= 0 and (idx[i] if idx is not None else i) == r
def one(r):
    if r.get('none'): return dict(click=False, left=None, right=None, why='번호가 안 생김')
    x, y = r['hit']; o = {}
    # 오른쪽 칸에는 한 부위만 그려지므로 그 부위의 면만 견준다 (잘게 나눈 면 기준, 원래 삼각형 번호로 비교)
    def right(sh, t, x, y): m = np.nonzero(part == t['part'])[0]; ro, rd = rray(sh, t, x, y); i = cast(fine[m], np.array(t['c']) + (ro - np.array(t['c'])) - rd * 0, rd, D2[src[m]]); return src[m[i]] if i >= 0 else -1
    if r['k'] == 'L': i = cast(T, *lray(r['before']['cam'], x + .5, y + .5), D2); o['click'] = i == r['src']
    else: o['click'] = any(right(r['before']['sheet'], t, x + .5, y + .5) == r['src'] for t in r['before']['tiles'] if t['part'] == r['part'])
    o['left'] = (cast(T, *lray(r['cam'], *r['L']['s'][:2]), D2) == r['src']) if r['L']['vis'] else None
    v = [q for q in r['R'] if q['vis']]; o['right'] = (right(r['sheet'], v[0]['t'], *v[0]['s'][:2]) == r['src']) if v else None; o['page'] = r['page']; o['k'] = r['k']; return o
rec = [r for f in sorted(glob.glob(pre + '_*.json')) for r in json.load(open(f))['rec']]; logs = [l for f in glob.glob(pre + '_*.json') for l in json.load(open(f))['logs']]
if __name__ == '__main__':
    with Pool(4) as p: R = p.map(one, rec, chunksize=4)
    c = lambda k, v: sum(1 for r in R if r[k] is v or r[k] == v and v is not None); print('찍은 곳', len(R), '| 찍은 면 맞음', c('click', True), '| 왼쪽 맞음', c('left', True), '틀림', c('left', False), '안 보임', sum(r['left'] is None for r in R), '| 오른쪽 맞음', c('right', True), '틀림', c('right', False), '안 보임', sum(r['right'] is None for r in R), '| 부위 펼침에서 확인', sum(r.get('page') != 'all' for r in R), '| 화면 오류', len(logs)); [print(i, r) for i, r in enumerate(R) if not (r['click'] and r['left'] and r['right'])][:20]
