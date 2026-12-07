import { Box3, Mesh, Vector3, type Group } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MAX_CMF_GLB_BYTES, isUpperRegion, readCmfManifest, type CmfAsset, type CmfLayer } from "./cmfProject.ts";

export function encodeGlb(bytes: ArrayBuffer): string {
  const buffer = new Uint8Array(bytes);
  const chunks = [];
  for (let offset = 0; offset < buffer.length; offset += 32768) {
    chunks.push(String.fromCharCode(...buffer.subarray(offset, offset + 32768)));
  }
  return btoa(chunks.join(""));
}

function decodeGlb(base64: string): ArrayBuffer {
  let decoded: string;
  try {
    decoded = atob(base64);
  } catch {
    throw new Error("存档中的 GLB 编码无效。");
  }
  if (decoded.length > MAX_CMF_GLB_BYTES) throw new Error("GLB 超过 16 MB，请先简化预览网格。");
  return Uint8Array.from(decoded, char => char.charCodeAt(0)).buffer;
}

function readGlbHeader(bytes: ArrayBuffer) {
  if (bytes.byteLength < 28) throw new Error("GLB 文件不完整。");
  const data = new DataView(bytes);
  const jsonLength = data.getUint32(12, true);
  const validHeader = data.getUint32(0, true) === 0x46546c67 &&
    data.getUint32(4, true) === 2 && data.getUint32(8, true) === bytes.byteLength &&
    data.getUint32(16, true) === 0x4e4f534a && jsonLength <= bytes.byteLength - 20;
  if (!validHeader) throw new Error("请选择完整的 glTF 2.0 GLB 文件。");
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLength)));
  for (const entry of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    if (entry.uri && (typeof entry.uri !== "string" || !entry.uri.startsWith("data:"))) {
      throw new Error("请把贴图和缓冲数据嵌入 GLB，以便离线打开。");
    }
  }
  return json;
}

export async function readCmfAsset(files: File[]): Promise<CmfAsset> {
  const glb = files.find(file => /\.glb$/i.test(file.name));
  const mapping = files.find(file => /\.json$/i.test(file.name));
  if (files.length !== 2 || !glb || !mapping) throw new Error("请同时选择一个 GLB 和对应的分区表 JSON。");
  if (glb.size > MAX_CMF_GLB_BYTES || mapping.size > 512 * 1024) throw new Error("CMF 资产文件过大。");
  const [bytes, json] = await Promise.all([glb.arrayBuffer(), mapping.text()]);
  const asset = { manifest: readCmfManifest(JSON.parse(json)), glbBase64: encodeGlb(bytes) };
  await verifyCmfAsset(asset);
  return asset;
}

export function disposeAssetScene(scene: Group) {
  const geometries = new Set<Mesh["geometry"]>();
  const materials = new Set<Exclude<Mesh["material"], unknown[]>>();
  scene.traverse(object => {
    if (!(object instanceof Mesh)) return;
    geometries.add(object.geometry);
    (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => materials.add(material));
  });
  const textures = new Set<import("three").Texture>();
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value?.isTexture === true) textures.add(value);
    }
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
}

export async function loadCmfScene(asset: CmfAsset): Promise<Group> {
  const bytes = decodeGlb(asset.glbBase64);
  const header = readGlbHeader(bytes);
  const manifest = asset.manifest;
  const declaredRevision = header.asset?.extras?.geometryRevision;
  if (declaredRevision !== undefined && declaredRevision !== manifest.revision) {
    throw new Error("GLB 与分区表的几何版号不一致。");
  }
  if (manifest.assembly && (header.asset?.extras?.upperGeometryRevision !== manifest.assembly.upperRevision ||
      header.asset?.extras?.soleGeometryRevision !== manifest.assembly.soleRevision)) {
    throw new Error("整鞋 GLB 与分区表的鞋面或鞋底版号不一致。");
  }
  if (!globalThis.crypto?.subtle) throw new Error("请通过离线 HTML、localhost 或 HTTPS 打开工作台以校验 GLB。");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (sha256 !== manifest.sha256) throw new Error("GLB 与分区表的校验值不一致。");
  const { scene } = await new GLTFLoader().parseAsync(bytes, "");
  try {
    const nodeRegions = new Map<string, { id: string; upper: boolean; layer: CmfLayer }>();
    for (const region of manifest.regions) {
      const layers: [CmfLayer, string[] | undefined][] = [
        ["base", region.nodes], ["film", region.filmNodes], ["print", region.printNodes],
      ];
      for (const [layer, names] of layers) {
        for (const name of names ?? []) nodeRegions.set(name, { id: region.id, upper: isUpperRegion(region), layer });
      }
    }
    const matched = new Set<string>();
    const counts = new Map<string, number>();
    scene.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const region = nodeRegions.get(node.name);
      if (!region || matched.has(node.name)) throw new Error("分区表无法唯一对应网格 " + node.name);
      const position = node.geometry.getAttribute("position");
      const uv = node.geometry.getAttribute("uv");
      const faces = (node.geometry.index?.count ?? position?.count ?? 0) / 3;
      if (!position || !uv || uv.count !== position.count || !Number.isInteger(faces) || faces <= 0) {
        throw new Error("网格缺少有效的三角面或 UV 坐标 " + node.name);
      }
      matched.add(node.name);
      if (region.upper && region.layer === "base" && node.geometry.getAttribute("uv1")?.count !== position.count) {
        throw new Error("鞋面缺少工艺定位 UV " + node.name);
      }
      if (region.layer !== "base" && (Array.isArray(node.material) || !("map" in node.material) || !node.material.map)) {
        throw new Error("工艺节点缺少内嵌遮罩 " + node.name);
      }
      counts.set(region.id, (counts.get(region.id) ?? 0) + faces);
      node.userData.cmfRegion = region.id;
      node.userData.cmfLayer = region.layer;
    });
    if (matched.size !== nodeRegions.size) throw new Error("GLB 缺少分区表指定的网格。");
    for (const region of manifest.regions) {
      if (region.faceCount !== undefined && counts.get(region.id) !== region.faceCount) {
        throw new Error(region.label + "的三角面数量与分区表不一致。");
      }
    }
    const dimensions = new Box3().setFromObject(scene).getSize(new Vector3()).multiplyScalar(1000);
    const expected = manifest.dimensionsMm;
    if ([dimensions.x - expected.length, dimensions.z - expected.width, dimensions.y - expected.height]
        .some(difference => !Number.isFinite(difference) || Math.abs(difference) > 0.1)) {
      throw new Error("GLB 的长、宽或高与分区表相差超过 0.1 mm。");
    }
    return scene;
  } catch (error) {
    disposeAssetScene(scene);
    throw error;
  }
}

export async function verifyCmfAsset(asset: CmfAsset) {
  disposeAssetScene(await loadCmfScene(asset));
}

