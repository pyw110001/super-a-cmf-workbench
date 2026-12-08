import { Box3, BufferGeometry, Float32BufferAttribute, Mesh, type Group } from "three";

export interface CmfFaceRange {
  node: string;
  region: string;
  part: string;
  start: number;
  count: number;
}

export function traceFocus(scene: Group, ranges: readonly CmfFaceRange[]) {
  scene.updateMatrixWorld(true);
  const bounds = new Box3();
  const triangles = new Map<string, number[]>();
  for (const { node, region, start, count } of ranges) {
    const mesh = scene.getObjectByName(node);
    if (!(mesh instanceof Mesh) || mesh.userData.cmfRegion !== region) {
      throw new Error("追踪部位与 GLB 分区不符 " + node);
    }
    const { index } = mesh.geometry;
    const position = mesh.geometry.getAttribute("position");
    if (!Number.isInteger(start) || !Number.isInteger(count) || start < 0 || count < 1 ||
        (start + count) * 3 > (index?.count ?? position.count)) {
      throw new Error("追踪部位的三角面范围无效 " + node);
    }
    const vertices = triangles.get(node) ?? [];
    for (let offset = start * 3; offset < (start + count) * 3; offset++) {
      const vertex = index ? index.getX(offset) : offset;
      vertices.push(position.getX(vertex), position.getY(vertex), position.getZ(vertex));
    }
    triangles.set(node, vertices);
  }
  if (triangles.size === 0) throw new Error("该构型缺少可追踪的三角面。");
  const overlays = Array.from(triangles, ([node, vertices]) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!.clone().applyMatrix4(scene.getObjectByName(node)!.matrixWorld));
    return { node, geometry };
  });
  return { bounds, overlays };
}
