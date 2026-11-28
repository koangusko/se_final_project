/**
 * 把 cube map 轉成 2:1 等距長方投影的 JPEG（S8）。
 * 方向的對應和 three.js 讀 equirectangular 貼圖時一樣（u = atan(z, x) / 2π + 0.5），
 * 所以產生的全景圖放回 PanoramaViewer 看到的就是從那個位置看出去的樣子。
 */
import type * as THREE from "three";

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fragmentShader = /* glsl */ `
uniform samplerCube cube;
uniform float flipX;
varying vec2 vUv;
#define PI 3.141592653589793
void main() {
  float lon = (vUv.x - 0.5) * 2.0 * PI;
  float lat = (vUv.y - 0.5) * PI;
  vec3 dir = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  // three 的 CubeTexture 與 cube render target 左右相反（同 three 的 flipEnvMap）
  gl_FragColor = textureCube(cube, vec3(flipX * dir.x, dir.y, dir.z));
}`;

export async function cubeToEquirectJpeg({
  THREE: T,
  renderer,
  cube,
  width = 4096,
}: {
  THREE: typeof THREE;
  renderer: THREE.WebGLRenderer;
  cube: THREE.CubeTexture;
  width?: number;
}): Promise<Blob> {
  const w = Math.min(width, renderer.capabilities.maxTextureSize);
  const h = w / 2;
  // 寫入 sRGB 的 render target：硬體會把 shader 輸出的線性色編碼成 sRGB，讀出來就能直接存 JPEG
  const target = new T.WebGLRenderTarget(w, h, { colorSpace: T.SRGBColorSpace });
  const material = new T.ShaderMaterial({
    uniforms: {
      cube: { value: cube },
      flipX: { value: cube.isRenderTargetTexture ? 1 : -1 },
    },
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  const scene = new T.Scene();
  scene.add(quad);
  const camera = new T.Camera();

  const prevTarget = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const pixels = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);

    // WebGL 的第 0 列在最下面，canvas 的第 0 列在最上面
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器不支援 canvas");
    const image = ctx.createImageData(w, h);
    const row = w * 4;
    for (let y = 0; y < h; y++) {
      image.data.set(pixels.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    }
    ctx.putImageData(image, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("無法產生 JPEG"))),
        "image/jpeg",
        0.9,
      ),
    );
  } finally {
    renderer.setRenderTarget(prevTarget);
    target.dispose();
    material.dispose();
    quad.geometry.dispose();
  }
}
