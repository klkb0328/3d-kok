// 압축된 GLB를 푸는 라이브러리. 필요할 때만 켠다.
import DracoDecoderModule from 'draco3dgltf/draco_decoder_gltf_nodejs.js';
import dracoWasm from 'draco3dgltf/draco_decoder_gltf.wasm';

export class UserError extends Error {}
function needWasm() {
  // 미리보기 창 가운데는 WebAssembly를 막아 둔 곳이 있다
  try {
    if (new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0))) return;
  } catch (e) {
    /* 막힘 */
  }
  throw new UserError(
    '압축된 GLB인데 이 창에서는 압축을 풀 수 없어요. 이 도구의 HTML 파일을 내려받아 두 번 눌러 열면 돼요. 압축하지 않은 GLB는 여기서도 열려요.',
  );
}
let draco = null;
export function getDraco() {
  needWasm();
  if (!draco)
    draco = new Promise((ok, no) => {
      try {
        DracoDecoderModule({ wasmBinary: dracoWasm }).then(m => ok(m), no);
      } catch (e) {
        no(e);
      }
    });
  return draco;
}
export async function getMeshopt() {
  needWasm();
  const { MeshoptDecoder } = await import('meshoptimizer/decoder');
  await MeshoptDecoder.ready;
  return MeshoptDecoder;
}
