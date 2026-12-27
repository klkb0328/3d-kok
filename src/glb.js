// GLB 읽기. 어떤 GLB든 "월드 좌표로 편 삼각형 덩어리 하나"로 바꾼다.
import { getDraco, getMeshopt, UserError } from './codecs.js';

const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

export { UserError };
export function dataBytes(uri) {
  // 파일 안에 글자로 적힌 자료. 바깥 주소는 읽지 않는다
  const m = /^data:([^,]*),/.exec(uri || '');
  if (!m) throw new Error('outside');
  const s = uri.slice(m[0].length);
  if (!/;base64/i.test(m[1])) return new TextEncoder().encode(decodeURIComponent(s));
  const t = atob(s.replace(/\s+/g, '')),
    o = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i);
  return o;
}

export function mat4Mul(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}
export function mat4TRS(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q,
    o = new Float64Array(16);
  o[0] = (1 - 2 * (y * y + z * z)) * s[0];
  o[1] = 2 * (x * y + z * w) * s[0];
  o[2] = 2 * (x * z - y * w) * s[0];
  o[4] = 2 * (x * y - z * w) * s[1];
  o[5] = (1 - 2 * (x * x + z * z)) * s[1];
  o[6] = 2 * (y * z + x * w) * s[1];
  o[8] = 2 * (x * z + y * w) * s[2];
  o[9] = 2 * (y * z - x * w) * s[2];
  o[10] = (1 - 2 * (x * x + y * y)) * s[2];
  o[12] = t[0];
  o[13] = t[1];
  o[14] = t[2];
  o[15] = 1;
  return o;
}
const IDENT = mat4TRS();
const det3 = m => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
// 법선용: 3x3 여인수 행렬 (역전치 * det)
function cof3(m) {
  return [
    m[5] * m[10] - m[6] * m[9],
    m[6] * m[8] - m[4] * m[10],
    m[4] * m[9] - m[5] * m[8],
    m[2] * m[9] - m[1] * m[10],
    m[0] * m[10] - m[2] * m[8],
    m[1] * m[8] - m[0] * m[9],
    m[1] * m[6] - m[2] * m[5],
    m[2] * m[4] - m[0] * m[6],
    m[0] * m[5] - m[1] * m[4],
  ];
}

export function splitGLB(buf) {
  if (buf.byteLength < 20) throw new UserError('빈 파일이거나 너무 작아요. 다른 GLB 파일을 넣어 주세요.');
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67)
    throw new UserError('GLB 파일이 아니에요. 이름만 .glb로 바뀐 파일일 수 있어요. 3D 프로그램에서 glTF 2.0(.glb)로 다시 내보내 주세요.');
  if (dv.getUint32(4, true) !== 2) throw new UserError('옛날 형식(glTF 1.0)이라 열 수 없어요. glTF 2.0(.glb)로 다시 내보내 주세요.');
  let off = 12,
    json = null,
    bin = null;
  const total = Math.min(buf.byteLength, dv.getUint32(8, true));
  if (dv.getUint32(8, true) > buf.byteLength) throw new UserError('파일이 중간에 잘렸어요. 다시 내려받거나 다시 내보낸 뒤 넣어 주세요.');
  while (off + 8 <= total) {
    const len = dv.getUint32(off, true),
      type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a && !json) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942 && !bin) bin = { off: off + 8, len };
    off += 8 + len;
  }
  if (!json) throw new UserError('파일 안에 모델 정보가 없어요. 다시 내보낸 뒤 넣어 주세요.');
  return { json, bin };
}

export async function parseGLB(buf, progress = () => {}) {
  const { json: g, bin } = splitGLB(buf);
  const known = new Set([
    'KHR_draco_mesh_compression',
    'EXT_meshopt_compression',
    'KHR_meshopt_compression',
    'KHR_mesh_quantization',
    'KHR_texture_transform',
    'KHR_materials_unlit',
    'KHR_materials_pbrSpecularGlossiness',
    'EXT_texture_webp',
    'EXT_texture_avif',
    'EXT_mesh_gpu_instancing',
  ]);
  const warn = [];
  for (const e of g.extensionsRequired || [])
    if (!known.has(e) && !e.startsWith('KHR_materials') && !e.startsWith('KHR_lights')) {
      if (e === 'KHR_texture_basisu') warn.push('ktx2');
      else warn.push('ext:' + e);
    }
  const bufs = await Promise.all(
    (g.buffers || []).map(async (b, i) => {
      if (b.uri) {
        if (!b.uri.startsWith('data:'))
          throw new UserError('이 파일은 내용 일부가 다른 파일(' + b.uri + ')에 있어요. 한 파일짜리 GLB로 다시 내보내 주세요.');
        return dataBytes(b.uri);
      }
      return bin ? new Uint8Array(buf, bin.off, Math.min(bin.len, b.byteLength || bin.len)) : new Uint8Array(0);
    }),
  );
  // bufferView (meshopt 압축이면 풀어서)
  const views = new Array((g.bufferViews || []).length);
  for (let i = 0; i < views.length; i++) {
    const v = g.bufferViews[i],
      x = v.extensions && (v.extensions.EXT_meshopt_compression || v.extensions.KHR_meshopt_compression);
    if (x) {
      const M = await getMeshopt();
      const src = bufs[x.buffer].subarray(x.byteOffset || 0, (x.byteOffset || 0) + x.byteLength);
      const dst = new Uint8Array(x.count * x.byteStride);
      M.decodeGltfBuffer(dst, x.count, x.byteStride, src, x.mode, x.filter);
      views[i] = { data: dst, stride: x.byteStride };
    } else if (bufs[v.buffer]) {
      const o = v.byteOffset || 0;
      views[i] = { data: bufs[v.buffer].subarray(o, o + v.byteLength), stride: v.byteStride || 0 };
    }
  }
  const rawView = i => views[i].data;

  function accessor(i) {
    // -> {data, n, count, norm}
    const a = g.accessors[i],
      n = NCOMP[a.type],
      C = COMP[a.componentType];
    let out;
    if (a.bufferView === undefined) out = new C(a.count * n);
    else {
      const v = views[a.bufferView],
        es = n * C.BYTES_PER_ELEMENT,
        st = v.stride || es,
        o = a.byteOffset || 0;
      const base = v.data.byteOffset + o;
      if (o + st * (a.count - 1) + es > v.data.byteLength)
        throw new UserError('파일 안의 모델 자료가 깨져 있어요. 다시 내보낸 뒤 넣어 주세요.');
      if (st === es) {
        if (base % C.BYTES_PER_ELEMENT === 0) out = new C(v.data.buffer, base, a.count * n);
        else out = new C(v.data.buffer.slice(base, base + a.count * es));
      } else {
        out = new C(a.count * n);
        const dst = new Uint8Array(out.buffer),
          src = v.data;
        for (let k = 0, s = o, d = 0; k < a.count; k++, s += st) for (let b = 0; b < es; b++) dst[d++] = src[s + b];
      }
    }
    if (a.sparse) {
      out = out.slice();
      const sp = a.sparse,
        IC = COMP[sp.indices.componentType];
      const iv = views[sp.indices.bufferView].data,
        vv = views[sp.values.bufferView].data;
      const idx = new IC(iv.slice(sp.indices.byteOffset || 0, (sp.indices.byteOffset || 0) + sp.count * IC.BYTES_PER_ELEMENT).buffer);
      const vals = new C(vv.slice(sp.values.byteOffset || 0, (sp.values.byteOffset || 0) + sp.count * n * C.BYTES_PER_ELEMENT).buffer);
      for (let k = 0; k < sp.count; k++) for (let c = 0; c < n; c++) out[idx[k] * n + c] = vals[k * n + c];
    }
    return { data: out, n, count: a.count, scale: a.normalized && NORM[a.componentType] ? 1 / NORM[a.componentType] : 1 };
  }

  // 노드 월드 행렬
  const nodes = g.nodes || [],
    world = new Array(nodes.length),
    order = [],
    parent = new Int32Array(nodes.length).fill(-1);
  const sc = (g.scenes && g.scenes[g.scene || 0]) || {
    nodes: nodes.map((_, i) => i).filter(i => !nodes.some(n => (n.children || []).includes(i))),
  };
  const stack = (sc.nodes || []).map(i => [i, IDENT, -1]);
  while (stack.length) {
    const [i, m, p] = stack.pop(),
      n = nodes[i];
    if (!n || world[i]) continue;
    const l = n.matrix ? Float64Array.from(n.matrix) : mat4TRS(n.translation, n.rotation, n.scale);
    world[i] = mat4Mul(m, l);
    parent[i] = p;
    order.push(i);
    for (const c of n.children || []) stack.push([c, world[i], i]);
  }

  const chunks = [],
    prims = [];
  let nV = 0,
    nF = 0,
    hasUV = false,
    hasCol = false,
    hasSkin = false;
  const jointNames = [],
    jointKey = new Map();
  const jointId = node => {
    if (!jointKey.has(node)) {
      jointKey.set(node, jointNames.length);
      jointNames.push({ name: nodes[node].name || '', node });
    }
    return jointKey.get(node);
  };
  const materials = g.materials || [];

  const list = [];
  for (const i of order) if (nodes[i].mesh !== undefined && g.meshes[nodes[i].mesh]) list.push(i);
  let done = 0;
  for (const ni of list) {
    const node = nodes[ni],
      mesh = g.meshes[node.mesh],
      skin = node.skin !== undefined ? g.skins[node.skin] : null;
    let mats = [world[ni]];
    const inst = node.extensions && node.extensions.EXT_mesh_gpu_instancing;
    if (inst) {
      const T = inst.attributes.TRANSLATION !== undefined && accessor(inst.attributes.TRANSLATION),
        R = inst.attributes.ROTATION !== undefined && accessor(inst.attributes.ROTATION),
        S = inst.attributes.SCALE !== undefined && accessor(inst.attributes.SCALE);
      const cnt = (T || R || S).count;
      mats = [];
      for (let k = 0; k < cnt; k++)
        mats.push(
          mat4Mul(
            world[ni],
            mat4TRS(
              T ? [0, 1, 2].map(c => T.data[k * 3 + c]) : undefined,
              R ? [0, 1, 2, 3].map(c => R.data[k * 4 + c] * R.scale) : undefined,
              S ? [0, 1, 2].map(c => S.data[k * 3 + c]) : undefined,
            ),
          ),
        );
    }
    let jm = null;
    if (skin) {
      const ibm = skin.inverseBindMatrices !== undefined ? accessor(skin.inverseBindMatrices).data : null;
      jm = skin.joints.map((j, k) => (ibm ? mat4Mul(world[j] || IDENT, ibm.subarray(k * 16, k * 16 + 16)) : world[j] || IDENT));
    }
    for (let pi = 0; pi < mesh.primitives.length; pi++) {
      const p = mesh.primitives[pi];
      const mode = p.mode === undefined ? 4 : p.mode;
      if (mode < 4 || (p.attributes.POSITION === undefined && !(p.extensions && p.extensions.KHR_draco_mesh_compression))) continue;
      let A = {},
        idx = null;
      const dx = p.extensions && p.extensions.KHR_draco_mesh_compression;
      if (dx) {
        const D = await getDraco();
        const r = decodeDraco(D, rawView(dx.bufferView), dx.attributes, p.attributes, g.accessors);
        A = r.attrs;
        idx = r.index;
      }
      for (const k in p.attributes)
        if (
          !A[k] &&
          (k === 'POSITION' ||
            k === 'NORMAL' ||
            k === 'TEXCOORD_0' ||
            k === 'TEXCOORD_1' ||
            k === 'COLOR_0' ||
            k === 'JOINTS_0' ||
            k === 'WEIGHTS_0') &&
          !dx
        )
          A[k] = accessor(p.attributes[k]);
      if (!A.POSITION) continue;
      const nv = A.POSITION.count;
      if (!idx) idx = p.indices !== undefined ? accessor(p.indices).data : Uint32Array.from({ length: nv }, (_, i) => i);
      if (mode === 5 || mode === 6) {
        // strip / fan
        const o = [];
        for (let k = 2; k < idx.length; k++) {
          const a = mode === 6 ? idx[0] : idx[k - 2],
            b = idx[k - 1],
            c = idx[k];
          if (mode === 5 && k & 1) o.push(b, a, c);
          else o.push(a, b, c);
        }
        idx = Uint32Array.from(o);
      }
      const nf = Math.floor(idx.length / 3);
      if (!nf) continue;
      // morph target 기본값
      let P = A.POSITION,
        posScale = P.scale,
        Pd = P.data;
      const w = node.weights || mesh.weights;
      if (p.targets && w && w.some(x => x) && !dx) {
        Pd = Float32Array.from(P.data, x => x * posScale);
        posScale = 1;
        p.targets.forEach((t, k) => {
          if (w[k] && t.POSITION !== undefined) {
            const d = accessor(t.POSITION);
            for (let i = 0; i < Pd.length; i++) Pd[i] += w[k] * d.data[i] * d.scale;
          }
        });
      }
      const mat = p.material !== undefined ? p.material : -1;
      const M = materials[mat] || {},
        pbr = M.pbrMetallicRoughness || {},
        sg = M.extensions && M.extensions.KHR_materials_pbrSpecularGlossiness;
      const bt = pbr.baseColorTexture || (sg && sg.diffuseTexture);
      const xf = bt && bt.extensions && bt.extensions.KHR_texture_transform;
      const tc = bt ? (xf && xf.texCoord !== undefined ? xf.texCoord : bt.texCoord || 0) : 0;
      const UV = A['TEXCOORD_' + tc] || A.TEXCOORD_0;
      for (const m of jm ? [null] : mats) {
        const pos = new Float32Array(nv * 3),
          nrm = A.NORMAL ? new Float32Array(nv * 3) : null;
        let flip = false,
          jnt = null;
        if (jm && A.JOINTS_0 && A.WEIGHTS_0) {
          hasSkin = true;
          jnt = new Uint16Array(nv);
          const J = A.JOINTS_0.data,
            W = A.WEIGHTS_0.data,
            ws = A.WEIGHTS_0.scale;
          const cf = jm.map(cof3);
          for (let i = 0; i < nv; i++) {
            const x = Pd[i * 3] * posScale,
              y = Pd[i * 3 + 1] * posScale,
              z = Pd[i * 3 + 2] * posScale;
            let sx = 0,
              sy = 0,
              sz = 0,
              sw = 0,
              nx = 0,
              ny = 0,
              nz = 0,
              bw = -1,
              bj = 0;
            for (let k = 0; k < 4; k++) {
              const wt = W[i * 4 + k] * ws;
              if (!(wt > 0)) continue;
              const j = J[i * 4 + k],
                q = jm[j];
              if (!q) continue;
              sx += wt * (q[0] * x + q[4] * y + q[8] * z + q[12]);
              sy += wt * (q[1] * x + q[5] * y + q[9] * z + q[13]);
              sz += wt * (q[2] * x + q[6] * y + q[10] * z + q[14]);
              sw += wt;
              if (wt > bw) {
                bw = wt;
                bj = j;
              }
              if (nrm) {
                const c = cf[j],
                  a = A.NORMAL.data[i * 3],
                  b = A.NORMAL.data[i * 3 + 1],
                  d = A.NORMAL.data[i * 3 + 2];
                nx += wt * (c[0] * a + c[3] * b + c[6] * d);
                ny += wt * (c[1] * a + c[4] * b + c[7] * d);
                nz += wt * (c[2] * a + c[5] * b + c[8] * d);
              }
            }
            if (sw > 0) {
              sx /= sw;
              sy /= sw;
              sz /= sw;
            } else {
              sx = x;
              sy = y;
              sz = z;
            }
            pos[i * 3] = sx;
            pos[i * 3 + 1] = sy;
            pos[i * 3 + 2] = sz;
            if (nrm) {
              const l = Math.hypot(nx, ny, nz) || 1;
              nrm[i * 3] = nx / l;
              nrm[i * 3 + 1] = ny / l;
              nrm[i * 3 + 2] = nz / l;
            }
            jnt[i] = jointId(skin.joints[bj]) + 1;
          }
          flip = det3(jm[0]) < 0;
        } else {
          const q = m || world[ni],
            c = cof3(q),
            sgn = det3(q) < 0 ? -1 : 1;
          flip = sgn < 0;
          for (let i = 0; i < nv; i++) {
            const x = Pd[i * 3] * posScale,
              y = Pd[i * 3 + 1] * posScale,
              z = Pd[i * 3 + 2] * posScale;
            pos[i * 3] = q[0] * x + q[4] * y + q[8] * z + q[12];
            pos[i * 3 + 1] = q[1] * x + q[5] * y + q[9] * z + q[13];
            pos[i * 3 + 2] = q[2] * x + q[6] * y + q[10] * z + q[14];
          }
          if (nrm) {
            const d = A.NORMAL.data;
            for (let i = 0; i < nv; i++) {
              const x = d[i * 3],
                y = d[i * 3 + 1],
                z = d[i * 3 + 2];
              const nx = sgn * (c[0] * x + c[3] * y + c[6] * z),
                ny = sgn * (c[1] * x + c[4] * y + c[7] * z),
                nz = sgn * (c[2] * x + c[5] * y + c[8] * z),
                l = Math.hypot(nx, ny, nz) || 1;
              nrm[i * 3] = nx / l;
              nrm[i * 3 + 1] = ny / l;
              nrm[i * 3 + 2] = nz / l;
            }
          }
        }
        let uv = null,
          col = null;
        if (UV) {
          hasUV = true;
          uv = new Float32Array(nv * 2);
          for (let i = 0; i < nv * 2; i++) uv[i] = UV.data[i] * UV.scale;
          if (xf) {
            const o = xf.offset || [0, 0],
              s = xf.scale || [1, 1],
              r = xf.rotation || 0,
              cs = Math.cos(r),
              sn = Math.sin(r);
            for (let i = 0; i < nv; i++) {
              const a = uv[i * 2] * s[0],
                b = uv[i * 2 + 1] * s[1];
              uv[i * 2] = cs * a + sn * b + o[0];
              uv[i * 2 + 1] = -sn * a + cs * b + o[1];
            }
          }
        }
        if (A.COLOR_0) {
          hasCol = true;
          col = new Uint8Array(nv * 4);
          const C = A.COLOR_0,
            n = C.n;
          for (let i = 0; i < nv; i++)
            for (let k = 0; k < 4; k++) {
              const v = k < n ? C.data[i * n + k] * C.scale : 1;
              col[i * 4 + k] = Math.max(0, Math.min(255, Math.round((k < 3 ? Math.pow(Math.max(0, v), 1 / 2.2) : v) * 255)));
            }
        }
        chunks.push({ nv, nf, idx, pos, nrm, uv, col, jnt, flip, prim: prims.length });
        prims.push({
          skin: !!skin,
          node: ni,
          nodeName: node.name || '',
          mesh: node.mesh,
          meshName: mesh.name || '',
          primitive: pi,
          material: mat,
          hasUV: !!UV,
          hasNormal: !!nrm,
          texCoord: tc,
          faceStart: nF,
          faceCount: nf,
        });
        nV += nv;
        nF += nf;
      }
    }
    progress(++done / list.length);
  }
  if (!nF) throw new UserError('이 파일에는 보여 줄 모양(삼각형)이 없어요. 뼈대나 애니메이션만 든 파일일 수 있어요.');

  // 뼈대 없이 이름 붙은 조각으로 된 모델(Head, Arm_L ...)도 있다. 조각이 달린 노드를 뼈처럼 적어 둔다
  const skinned = hasSkin;
  if (hasSkin || new Set(chunks.map(c => prims[c.prim].node)).size >= 4) {
    hasSkin = true;
    for (const c of chunks) if (!c.jnt) c.jnt = new Uint16Array(c.nv).fill(Math.min(65535, jointId(prims[c.prim].node) + 1));
  }
  const pos = new Float32Array(nV * 3),
    nrm = new Float32Array(nV * 3),
    uv = hasUV ? new Float32Array(nV * 2) : null,
    col = hasCol ? new Uint8Array(nV * 4).fill(255) : null,
    jnt = hasSkin ? new Uint16Array(nV) : null;
  const tri = new Uint32Array(nF * 3),
    facePrim = new Uint16Array(nF);
  let vo = 0,
    fo = 0;
  for (const c of chunks) {
    pos.set(c.pos, vo * 3);
    if (c.nrm) nrm.set(c.nrm, vo * 3);
    if (c.uv) uv.set(c.uv, vo * 2);
    if (c.col) col.set(c.col, vo * 4);
    if (c.jnt) jnt.set(c.jnt, vo);
    const id = c.idx,
      n = c.nf * 3;
    if (c.flip)
      for (let k = 0; k < n; k += 3) {
        tri[fo * 3 + k] = id[k] + vo;
        tri[fo * 3 + k + 1] = id[k + 2] + vo;
        tri[fo * 3 + k + 2] = id[k + 1] + vo;
      }
    else for (let k = 0; k < n; k++) tri[fo * 3 + k] = id[k] + vo;
    facePrim.fill(c.prim, fo, fo + c.nf);
    vo += c.nv;
    fo += c.nf;
  }
  let badPos = 0;
  for (let i = 0; i < pos.length; i++)
    if (!(Math.abs(pos[i]) < 1e30)) {
      pos[i] = 0;
      badPos++;
    }
  for (let i = 0; i < tri.length; i++)
    if (tri[i] >= nV) throw new UserError('파일 안의 모델 자료가 깨져 있어요. 다시 내보낸 뒤 넣어 주세요.');

  // 재질과 그림
  const texInfo = (g.textures || []).map(t => {
    const x = t.extensions || {};
    const s =
      (x.EXT_texture_webp && x.EXT_texture_webp.source) ??
      (x.EXT_texture_avif && x.EXT_texture_avif.source) ??
      t.source ??
      (x.KHR_texture_basisu && x.KHR_texture_basisu.source);
    const sm = (g.samplers || [])[t.sampler] || {};
    return { image: s, wrapS: sm.wrapS || 10497, wrapT: sm.wrapT || 10497 };
  });
  const images = (g.images || []).map((im, i) => {
    let bytes = null;
    if (im.bufferView !== undefined) bytes = rawView(im.bufferView);
    const tn = (g.textures || []).find(t => t.source === i && t.name);
    return {
      name: im.name || (tn && tn.name) || (im.uri && !im.uri.startsWith('data:') ? decodeURI(im.uri).split('/').pop() : '') || '',
      mime: im.mimeType || '',
      bytes,
      uri: im.uri || null,
    };
  });
  // 색 텍스처가 없어도 다른 텍스처가 같은 자리를 쓰면 그 그림을 자리 기준으로 삼는다
  const mapOf = (m, bt, tx) => {
    if (tx && tx.image !== undefined) return { map: tx.image, mapKind: '기본색' };
    for (const [t, k] of [
      [m.emissiveTexture, '빛나는 색'],
      [(m.pbrMetallicRoughness || {}).metallicRoughnessTexture, '거칠기'],
      [m.occlusionTexture, '음영'],
      [m.normalTexture, '노멀'],
    ]) {
      const x = t && texInfo[t.index];
      if (!x || x.image === undefined || (t.texCoord || 0) !== 0 || (t.extensions && t.extensions.KHR_texture_transform)) continue;
      return { map: x.image, mapKind: k };
    }
    return { map: -1, mapKind: '' };
  };
  const mats = materials.map((m, i) => {
    const pbr = m.pbrMetallicRoughness || {},
      sg = m.extensions && m.extensions.KHR_materials_pbrSpecularGlossiness;
    const bt = pbr.baseColorTexture || (sg && sg.diffuseTexture),
      tx = bt ? texInfo[bt.index] : null;
    const nt = m.normalTexture,
      ntx = nt ? texInfo[nt.index] : null,
      et = m.emissiveTexture,
      etx = et ? texInfo[et.index] : null;
    const same = t => !t || (t.texCoord || 0) === ((bt || t).texCoord || 0);
    return {
      name: m.name || '',
      color: pbr.baseColorFactor || (sg && sg.diffuseFactor) || [1, 1, 1, 1],
      ...mapOf(m, bt, tx),
      image: tx && tx.image !== undefined ? tx.image : -1,
      wrapS: tx ? tx.wrapS : 10497,
      wrapT: tx ? tx.wrapT : 10497,
      normal: ntx && same(nt) && ntx.image !== undefined ? ntx.image : -1,
      normalScale: nt && nt.scale !== undefined ? nt.scale : 1,
      emissive: m.emissiveFactor || [0, 0, 0],
      emissiveImage: etx && same(et) && etx.image !== undefined ? etx.image : -1,
      alpha: m.alphaMode || 'OPAQUE',
      cutoff: m.alphaCutoff ?? 0.5,
      double: !!m.doubleSided,
    };
  });
  return {
    nV,
    nF,
    badPos,
    pos,
    nrm,
    uv,
    col,
    jnt,
    tri,
    facePrim,
    prims,
    mats,
    images,
    joints: jointNames,
    skinned,
    nodes: nodes.map((n, i) => ({ name: n.name || (n.mesh >= 0 && g.meshes[n.mesh] && g.meshes[n.mesh].name) || '', parent: parent[i] })),
    warn,
    generator: (g.asset && g.asset.generator) || '',
  };
}

function decodeDraco(D, bytes, map, attrs, accessors) {
  const dec = new D.Decoder(),
    db = new D.DecoderBuffer();
  db.Init(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), bytes.byteLength);
  const m = new D.Mesh(),
    st = dec.DecodeBufferToMesh(db, m);
  if (!st.ok() || m.ptr === 0) throw new UserError('압축된 모델을 풀지 못했어요. 압축(Draco) 없이 다시 내보내 주세요.');
  const nf = m.num_faces(),
    nv = m.num_points(),
    nb = nf * 12,
    ptr = D._malloc(nb);
  dec.GetTrianglesUInt32Array(m, nb, ptr);
  const index = new Uint32Array(D.HEAPU32.buffer, ptr, nf * 3).slice();
  D._free(ptr);
  const out = {};
  for (const k in map) {
    const at = dec.GetAttributeByUniqueId(m, map[k]),
      n = at.num_components(),
      int = k === 'JOINTS_0';
    const by = nv * n * (int ? 2 : 4),
      p = D._malloc(by);
    dec.GetAttributeDataArrayForAllPoints(m, at, int ? D.DT_UINT16 : D.DT_FLOAT32, by, p);
    out[k] = {
      data: int ? new Uint16Array(D.HEAPU16.buffer, p, nv * n).slice() : new Float32Array(D.HEAPF32.buffer, p, nv * n).slice(),
      n,
      count: nv,
      scale: 1,
    };
    // float로 뽑으면 정규화 정수는 값 그대로 나온다
    const a = attrs[k] !== undefined && accessors[attrs[k]];
    if (!int && a && a.normalized && NORM[a.componentType]) {
      let mx = 0;
      const d = out[k].data;
      for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > mx) mx = Math.abs(d[i]);
      if (mx > 1.01) out[k].scale = 1 / NORM[a.componentType];
    }
    D._free(p);
  }
  D.destroy(m);
  D.destroy(db);
  D.destroy(dec);
  return { attrs: out, index };
}
