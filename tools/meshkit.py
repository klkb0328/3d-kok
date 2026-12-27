"""조각난 텍스처 자리 만들기와 GLB 쓰기 (예시 모델과 시험용 모델에 같이 쓴다)"""
import json, struct, io
import numpy as np
from PIL import Image

def shatter(V, F, cells=26, size=1024, pad=2, seed=1, group=None):
    """면을 칸과 방향으로 묶어 수천 조각으로 자르고 겹치지 않게 늘어놓는다 -> 새 점, 새 면, uv"""
    P = V[F]; c = P.mean(1); n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); ax = np.abs(n).argmax(1); sg = (np.take_along_axis(n, ax[:, None], 1)[:, 0] > 0).astype(int)
    lo, hi = V.min(0), V.max(0); g = np.floor((c - lo) / (hi - lo).max() * cells).astype(int); key = ((g[:, 0] * 997 + g[:, 1]) * 997 + g[:, 2]) * 6 + ax * 2 + sg
    if group is not None: key = group
    _, ch = np.unique(key, return_inverse=True); ch = ch.ravel(); k = ch.max() + 1
    corner = np.stack([np.repeat(ch, 3), F.ravel()], 1); u, inv = np.unique(corner, axis=0, return_inverse=True); inv = inv.ravel(); nv = V[u[:, 1]]; cid = u[:, 0]
    axc = np.zeros(k, int); axc[ch] = ax; uvax = np.array([[1, 2], [0, 2], [0, 1]]); a = uvax[axc[cid]]; q = np.stack([nv[np.arange(len(nv)), a[:, 0]], nv[np.arange(len(nv)), a[:, 1]]], 1)
    mn = np.full((k, 2), 1e9); mx = np.full((k, 2), -1e9); np.minimum.at(mn, cid, q); np.maximum.at(mx, cid, q); ext = mx - mn
    rng = np.random.default_rng(seed); rot = rng.random(k) < .5
    ex = np.where(rot[:, None], ext[:, ::-1], ext)
    def pack(s):
        wh = np.ceil(ex * s).astype(int) + 1 + pad * 2; o = np.argsort(-wh[:, 1], kind='stable'); x = y = h = 0; pos = np.zeros((k, 2), int)
        for i in o:
            w, hh = wh[i]
            if x + w > size: x = 0; y += h; h = 0
            if h == 0: h = hh
            pos[i] = (x, y); x += w
            if y + h > size or w > size: return None
        return pos
    a_, b_ = 1.0, size * 4 / (hi - lo).max()
    for _ in range(26):
        m = (a_ + b_) / 2
        if pack(m) is None: b_ = m
        else: a_ = m
    pos = pack(a_); r = (q - mn[cid]) * a_; r = np.where(rot[cid][:, None], r[:, ::-1], r); uv = (pos[cid] + pad + .5 + r) / size
    return nv, inv.reshape(-1, 3), uv, u[:, 1], k

def raster(F, uv, size, fn, chunk=20000):
    """uv 자리마다 (면 번호, 무게중심 자리)를 구해 fn으로 색을 얻는다"""
    T = uv[F] * size; face = np.full((size, size), -1); bar = np.zeros((size, size, 3), np.float32); lo = np.floor(T.min(1) - 1).astype(int).clip(0); hi = np.ceil(T.max(1) + 1).astype(int).clip(max=size - 1)
    d = (T[:, 1, 0] - T[:, 0, 0]) * (T[:, 2, 1] - T[:, 0, 1]) - (T[:, 1, 1] - T[:, 0, 1]) * (T[:, 2, 0] - T[:, 0, 0]); w = (hi - lo + 1)
    for bw in np.unique(w.max(1)):
        ids = np.nonzero(w.max(1) == bw)[0]; gx, gy = np.meshgrid(np.arange(bw), np.arange(bw)); g = np.stack([gx.ravel(), gy.ravel()], 1)
        for s in range(0, len(ids), chunk):
            i = ids[s:s + chunk]; p = lo[i][:, None] + g[None]; x = p + .5; A, B, C = T[i, 0][:, None], T[i, 1][:, None], T[i, 2][:, None]; D = d[i][:, None]; D = np.where(np.abs(D) < 1e-12, 1e-12, D)
            wb = ((x[..., 0] - A[..., 0]) * (C[..., 1] - A[..., 1]) - (x[..., 1] - A[..., 1]) * (C[..., 0] - A[..., 0])) / D; wc = ((B[..., 0] - A[..., 0]) * (x[..., 1] - A[..., 1]) - (B[..., 1] - A[..., 1]) * (x[..., 0] - A[..., 0])) / D; wa = 1 - wb - wc
            sl = 1.2 / np.sqrt(np.abs(D) + 1e-9); ok = (np.minimum(np.minimum(wa, wb), wc) > -np.minimum(sl, 1.5)) & (p[..., 0] < size) & (p[..., 1] < size); inside = np.minimum(np.minimum(wa, wb), wc) >= 0
            for test in (ok & ~inside, inside):
                a, b = np.nonzero(test)
                if test is not inside: keep = face[p[a, b, 1], p[a, b, 0]] < 0; a, b = a[keep], b[keep]
                face[p[a, b, 1], p[a, b, 0]] = i[a]; bar[p[a, b, 1], p[a, b, 0]] = np.stack([wa[a, b], wb[a, b], wc[a, b]], 1)
    return fn(face, bar)

def write_glb(path, V, F, uv=None, N=None, image=None, mime='image/png', name='model', quant=False, double=False):
    blobs, views, acc = [], [], []
    def add(b, target=None):
        off = sum(len(x) for x in blobs); blobs.append(b + b'\0' * (-len(b) % 4)); v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(b)}
        if target: v['target'] = target
        views.append(v); return len(views) - 1
    attr, node, ext = {}, {'mesh': 0, 'name': name}, []
    if quant:
        lo, hi = V.min(0), V.max(0); sc = float((hi - lo).max()); q = np.round((V - lo) / sc * 65535).astype('<u2'); q4 = np.zeros((len(q), 4), '<u2'); q4[:, :3] = q; vi = add(q4.tobytes(), 34962); views[vi]['byteStride'] = 8
        acc.append({'bufferView': vi, 'componentType': 5123, 'normalized': True, 'count': len(V), 'type': 'VEC3', 'min': (q.min(0) / 1).astype(int).tolist(), 'max': q.max(0).astype(int).tolist()}); node.update(translation=lo.tolist(), scale=[sc] * 3); ext.append('KHR_mesh_quantization')
    else: acc.append({'bufferView': add(V.astype('<f4').tobytes(), 34962), 'componentType': 5126, 'count': len(V), 'type': 'VEC3', 'min': V.astype('f4').min(0).tolist(), 'max': V.astype('f4').max(0).tolist()})
    attr['POSITION'] = 0
    if N is not None:
        attr['NORMAL'] = len(acc)
        if quant: n4 = np.zeros((len(N), 4), 'i1'); n4[:, :3] = np.round(N * 127); vi = add(n4.tobytes(), 34962); views[vi]['byteStride'] = 4; acc.append({'bufferView': vi, 'componentType': 5120, 'normalized': True, 'count': len(N), 'type': 'VEC3'})
        else: acc.append({'bufferView': add(N.astype('<f4').tobytes(), 34962), 'componentType': 5126, 'count': len(N), 'type': 'VEC3'})
    if uv is not None:
        attr['TEXCOORD_0'] = len(acc)
        if quant: vi = add(np.round(uv.clip(0, 1) * 65535).astype('<u2').tobytes(), 34962); acc.append({'bufferView': vi, 'componentType': 5123, 'normalized': True, 'count': len(uv), 'type': 'VEC2'})
        else: acc.append({'bufferView': add(uv.astype('<f4').tobytes(), 34962), 'componentType': 5126, 'count': len(uv), 'type': 'VEC2'})
    small = len(V) < 65536; ii = len(acc); acc.append({'bufferView': add(F.astype('<u2' if small else '<u4').tobytes(), 34963), 'componentType': 5123 if small else 5125, 'count': int(F.size), 'type': 'SCALAR'})
    mat = {'name': name, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': .9}, 'doubleSided': double}; j = {'asset': {'version': '2.0', 'generator': '3d-kok sample'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [node], 'meshes': [{'name': name, 'primitives': [{'attributes': attr, 'indices': ii, 'material': 0}]}], 'materials': [mat], 'accessors': acc}
    if image is not None: iv = add(image); j.update(images=[{'bufferView': iv, 'mimeType': mime, 'name': name + '_texture'}], samplers=[{'magFilter': 9729, 'minFilter': 9987}], textures=[{'source': 0, 'sampler': 0}]); mat['pbrMetallicRoughness']['baseColorTexture'] = {'index': 0}
    if ext: j['extensionsUsed'] = j['extensionsRequired'] = ext
    body = b''.join(blobs); j['bufferViews'] = views; j['buffers'] = [{'byteLength': len(body)}]; js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    open(path, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(body)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(body), b'BIN\0') + body)
