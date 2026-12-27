// 눌러 볼 예시 모델 (이 도구를 위해 코드로 만든 것)
import glb from '../build/sample.glb';
export async function makeSample() {
  return glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
}
