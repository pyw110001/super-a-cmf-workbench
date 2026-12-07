import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Point2, Point3 } from "./design.ts";
import type { CellPose } from "./simulation.ts";
import type { Edge, Triangle } from "./lattice.ts";
import { BASE_DEPTH, BOUNDARY, FACES, MOUNTAINS, VALLEYS } from "./waterbomb.ts";
import type { BlockSide } from "./solidDesign.ts";
import { sectionMesh, type PartRole, type SolidPart } from "./solidMesh.ts";

export type CameraView = "oblique" | "top" | "side";

export interface RenderSheet {
  points: Point3[];
  faces: Triangle[];
  faceCells: string[];
  selectedFaces: number[];
  focus: Point3[];
  boundary: Edge[];
  mountain: Edge[];
  valley: Edge[];
  shared: Edge[];
  outside: Edge[];
  plate: { center: Point2; length: number; width: number };
  version: object;
}

export type SolidPresentation = "assembly" | "section" | "exploded";
export interface RenderSolid {
  parts: SolidPart[];
  presentation: SolidPresentation;
  cut?: { y:number; side:BlockSide };
  trace: Point3[];
  point: Point3 | null;
  direction?: {from:Point3;to:Point3};
  fixture?: { center:Point2; length:number; width:number; bottom:number; top:number };
}

const EXPLODED_HEIGHT: Record<PartRole,number> = { rubber:0, lower:12, block:32, end:32, spine:32, upper:58 };

export interface SceneFrame {
  solid?: RenderSolid;
  sheet?: RenderSheet;
  outline: Point2[];
  poses: CellPose[];
  inspect: boolean;
  platen: number | null;
  selected: string | null;
  highlighted: string[];
  highlightKind: "contact" | "fold";
}

export interface Ruler {
  pixels: number;
  millimetres: number;
  axes: { x: number; y: number; name: string }[];
}

const EDGES = [...BOUNDARY, ...MOUNTAINS, ...VALLEYS];
const PRESETS: Record<CameraView, [number, number, number]> = {
  oblique: [-.58, -.82, .84],
  top: [0, -.0001, 1],
  side: [0, -1, 0],
};
const positionAttribute = (vertices: number) =>
  new THREE.BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(THREE.DynamicDrawUsage);
const vector = (p: Point3) => new THREE.Vector3(...p);

function setSegments(lines: THREE.LineSegments, edges: ReadonlyArray<readonly [number, number]>, points: Point3[]) {
  const attribute = lines.geometry.getAttribute("position") as THREE.BufferAttribute;
  edges.forEach(([a, b], index) => {
    attribute.setXYZ(index * 2, ...points[a]);
    attribute.setXYZ(index * 2 + 1, ...points[b]);
  });
  attribute.needsUpdate = true;
  lines.geometry.computeBoundingSphere();
}

function shadowTexture(outline: Point2[], length: number, width: number) {
  const canvas = document.createElement("canvas");
  const resolution = 3;
  const margin = 19;
  canvas.width = Math.ceil((length + 2 * margin) * resolution);
  canvas.height = Math.ceil((width + 2 * margin) * resolution);
  const context = canvas.getContext("2d")!;
  context.beginPath();
  outline.forEach(([x, y], index) => {
    const u = (x + margin) * resolution;
    const v = canvas.height / 2 - y * resolution;
    if (index === 0) context.moveTo(u, v);
    else context.lineTo(u, v);
  });
  context.closePath();
  context.filter = "blur(26px)";
  context.fillStyle = "rgba(47, 37, 23, .32)";
  context.fill();
  context.filter = "blur(9px)";
  context.fillStyle = "rgba(47, 37, 23, .27)";
  context.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, width: canvas.width / resolution, height: canvas.height / resolution };
}

export function createViewer(host: HTMLDivElement, onPick: (id: string, open: boolean) => void, onMeasure: (ruler: Ruler) => void) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute("aria-label", "可旋转的三维鞋底模型");
  renderer.domElement.dataset.testid = "model-canvas";
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e2ddd4");
  const camera = new THREE.OrthographicCamera(-160, 160, 120, -120, .1, 2800);
  camera.up.set(0, 0, 1);
  camera.position.set(-150, -400, 360);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minZoom = .45;
  controls.maxZoom = 5;
  controls.zoomSpeed = .85;
  controls.panSpeed = .95;
  controls.rotateSpeed = .72;

  const ambient = new THREE.HemisphereLight("#fff9ef", "#a49785", 2.05);
  scene.add(ambient);
  const key = new THREE.DirectionalLight("#fff1df", 2.7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -.00018;
  key.shadow.normalBias = .32;
  key.shadow.camera.near = 15;
  key.shadow.camera.far = 570;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight("#e4edff", .95);
  fill.position.set(110, 145, 60);
  scene.add(fill);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(2600, 2600),
    new THREE.MeshStandardMaterial({ color: "#d5cfc4", roughness: .94 }),
  );
  floor.receiveShadow = true;
  floor.position.z = -BASE_DEPTH - .045;
  scene.add(floor);

  const grid = new THREE.GridHelper(1000, 80, "#ada799", "#a8a093");
  const gridMaterial = grid.material as THREE.LineBasicMaterial;
  gridMaterial.transparent = true;
  gridMaterial.opacity = .23;
  gridMaterial.depthWrite = false;
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -BASE_DEPTH + .015;
  scene.add(grid);
  const smallGrid = new THREE.GridHelper(260, 52, "#ada799", "#a8a093");
  (smallGrid.material as THREE.LineBasicMaterial).copy(gridMaterial);
  smallGrid.rotation.copy(grid.rotation);
  smallGrid.position.copy(grid.position);
  scene.add(smallGrid);

  const plateMaterials = [
    new THREE.MeshStandardMaterial({ color: "#3d3a32", roughness: .58 }),
    new THREE.MeshStandardMaterial({ color: "#292a26", roughness: .73 }),
  ];
  const edgeMaterial = new THREE.LineBasicMaterial({ color: "#999084", transparent: true, opacity: .32 });
  const board = new THREE.Mesh(new THREE.BufferGeometry(), plateMaterials);
  board.castShadow = true;
  board.receiveShadow = true;
  const boardEdge = new THREE.LineLoop(new THREE.BufferGeometry(), edgeMaterial);
  const boardShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  boardShadow.position.z = -BASE_DEPTH - .020;
  scene.add(board, boardEdge, boardShadow);

  const material = {
    normal: new THREE.MeshStandardMaterial({ color: "#e3d2b7", roughness: .73, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }),
    selected: new THREE.MeshStandardMaterial({ color: "#ca552e", roughness: .65, side: THREE.DoubleSide }),
    foldLimit: new THREE.MeshStandardMaterial({ color: "#b38a56", roughness: .68, side: THREE.DoubleSide }),
    contact: new THREE.MeshStandardMaterial({ color: "#bc2719", roughness: .63, side: THREE.DoubleSide }),
    boundary: new THREE.LineBasicMaterial({ color: "#fff8e9", transparent: true, opacity: .67 }),
    mountain: new THREE.LineBasicMaterial({ color: "#a9301e", transparent: true, opacity: .96 }),
    valley: new THREE.LineBasicMaterial({ color: "#245384", transparent: true, opacity: .95 }),
  };

  const platen = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({
    color: "#bbb8aa", roughness: .42, transparent: true, opacity: .24, depthWrite: false, side: THREE.FrontSide,
  }));
  const platenEdge = new THREE.LineSegments(new THREE.EdgesGeometry(platen.geometry),
    new THREE.LineBasicMaterial({ color: "#975945", transparent: true, opacity: .74, depthWrite: false }));
  platen.add(platenEdge);
  platen.renderOrder = 5;
  platenEdge.renderOrder = 6;
  scene.add(platen);

  const sheetMaterial = new THREE.MeshStandardMaterial({
    color: "#ead8b8", roughness: .72, side: THREE.DoubleSide, flatShading: true,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
  });
  const surface = new THREE.Mesh(new THREE.BufferGeometry(), sheetMaterial);
  surface.castShadow = surface.receiveShadow = true;
  const selection = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({
    color: "#ce562e", roughness: .68, side: THREE.DoubleSide, flatShading: true,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3,
  }));
  const sheetLine = (color: string, opacity: number) => {
    const line = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
      color, transparent: true, opacity, depthWrite: false,
    }));
    line.renderOrder = 4;
    return line;
  };
  const boundary = sheetLine("#fbecce", .75);
  const ridges = sheetLine("#947452", .36);
  const mountain = sheetLine("#a93620", .95);
  const valley = sheetLine("#285a82", .9);
  const seam = sheetLine("#f6f1df", .95);
  const overhang = sheetLine("#9f2c21", 1);
  overhang.renderOrder = 7;
  scene.add(surface, selection, boundary, ridges, mountain, valley, seam, overhang);
  const solidColors = {
    rubber:"#2e322f", lower:"#d5c4ad", block:"#ded3be", spine:"#b7aa96", end:"#d7c9b2", upper:"#eee2cd",
    selected:"#b65336", hit:"#bc362c",
  };
  const solidMaterials = Object.fromEntries(Object.entries(solidColors).map(([role,color]) => [
    role,new THREE.MeshStandardMaterial({ color, roughness: role === "rubber" ? .88 : .77, clipShadows:true,
      flatShading: role === "block" || role === "selected" || role === "hit" }),
  ])) as Record<keyof typeof solidColors,THREE.MeshStandardMaterial>;
  const topCarrier=solidMaterials.upper.clone();
  topCarrier.transparent=true;
  topCarrier.opacity=.26;
  topCarrier.depthWrite=false;
  const solidObjects = new Map<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>();
  const cutObjects = new Map<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>();
  const cutPlane = new THREE.Plane(new THREE.Vector3(0,1,0),0);
  const capMaterial = new THREE.MeshStandardMaterial({
    color:"#aa7155", roughness:.92, side:THREE.DoubleSide, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-2,
  });
  const rubberCap = capMaterial.clone();
  rubberCap.color.set("#595754");
  const trace = new THREE.LineLoop(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({
    color:"#aa5439", transparent:true, opacity:.96, depthTest:true,
  }));
  trace.renderOrder=6;
  const marker = new THREE.Mesh(new THREE.SphereGeometry(1.55,16,12),new THREE.MeshBasicMaterial({color:"#e63c2f"}));
  const directionArrow=new THREE.ArrowHelper(new THREE.Vector3(1,0,0),new THREE.Vector3(),15,"#98351d",4,3);
  [directionArrow.line.material,directionArrow.cone.material].flat().forEach(material=>{material.depthTest=false;});
  directionArrow.line.renderOrder=7;
  directionArrow.cone.renderOrder=7;
  scene.add(trace,marker,directionArrow);
  const lowerFixture = new THREE.Mesh(platen.geometry,platen.material);
  lowerFixture.add(new THREE.LineSegments(platenEdge.geometry,platenEdge.material));
  scene.add(lowerFixture);
  let lastSheet: RenderSheet["version"] | null = null;
  let lastSelection: number[] | null = null;

  function positions(geometry: THREE.BufferGeometry, values: Point3[]) {
    let attr = geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!attr || attr.count !== values.length) {
      attr = positionAttribute(values.length);
      geometry.setAttribute("position",attr);
    }
    values.forEach((point,i)=>attr.setXYZ(i,...point));
    attr.needsUpdate = true;
    geometry.computeBoundingSphere();
  }

  function renderSolids(frame: SceneFrame) {
    const solid = frame.solid;
    const section = solid?.cut;
    if (section) {
      const direction = section.side === "medial" ? -1 : 1;
      cutPlane.normal.set(0,direction,0);
      cutPlane.constant = -direction * section.y;
    }
    Object.values(solidMaterials).forEach(material => {
      const active = Boolean(material.clippingPlanes?.length);
      if (active !== Boolean(section)) {
        material.clippingPlanes = section ? [cutPlane] : [];
        material.needsUpdate = true;
      }
    });
    const keep = new Set(solid?.parts.map(part=>part.id) ?? []);
    const discard = (map: typeof solidObjects, predicate: (id:string)=>boolean) => {
      for (const [id,mesh] of map) {
        if (!predicate(id)) continue;
        mesh.removeFromParent();
        mesh.geometry.dispose();
        map.delete(id);
      }
    };
    discard(solidObjects,id=>!keep.has(id));
    discard(cutObjects,id=>!section || !keep.has(id));
    if (solid) for (const part of solid.parts) {
      let object = solidObjects.get(part.id);
      if (!object) {
        object = new THREE.Mesh(new THREE.BufferGeometry(),solidMaterials[part.role]);
        object.name=part.id;
        object.userData.pickable=part.role==="block";
        object.castShadow=object.receiveShadow=true;
        solidObjects.set(part.id,object);
        scene.add(object);
      }
      const color = frame.highlighted.includes(part.id) ? "hit"
        : frame.selected===part.id && !frame.inspect ? "selected" : part.role;
      const seeThrough=part.role==="upper" && Boolean(solid.direction);
      object.material=seeThrough?topCarrier:solidMaterials[color];
      object.castShadow=!seeThrough;
      object.position.z=solid.presentation==="exploded" ? EXPLODED_HEIGHT[part.role] : 0;
      if (object.userData.part!==part) {
        const count=part.faces.length*3;
        const previous=object.geometry.getIndex();
        const oldPositions=object.geometry.getAttribute("position");
        if ((previous && previous.count!==count) || (oldPositions && oldPositions.count!==part.points.length)) {
          object.geometry.dispose();
          object.geometry=new THREE.BufferGeometry();
        }
        positions(object.geometry,part.points);
        const current=object.geometry.getIndex();
        const faces=part.faces.flatMap(face=>[...face]);
        if (current) {
          current.array.set(faces);
          current.needsUpdate=true;
        } else object.geometry.setIndex(faces);
        object.geometry.computeVertexNormals();
        object.userData.part=part;
      }

      if (!section) continue;
      const cut = sectionMesh(part,section.y);
      let cap = cutObjects.get(part.id);
      if (!cap) {
        cap = new THREE.Mesh(new THREE.BufferGeometry(),part.role==="rubber"?rubberCap:capMaterial);
        cap.receiveShadow=true;
        cap.name=part.id;
        cap.userData.pickable=part.role==="block";
        cutObjects.set(part.id,cap);
        scene.add(cap);
      }
      cap.visible=cut.faces.length>0;
      if (!cap.visible) continue;
      positions(cap.geometry,cut.points);
      cap.geometry.setIndex(cut.faces.flatMap(face=>[...face]));
      cap.geometry.computeVertexNormals();
    }
    trace.visible=Boolean(solid?.trace.length);
    if (trace.visible) positions(trace.geometry,solid!.trace);
    marker.visible=Boolean(solid?.point);
    if (solid?.point) marker.position.set(...solid.point);
    directionArrow.visible=Boolean(solid?.direction);
    if (solid?.direction) {
      const {from,to}=solid.direction;
      const direction=vector(to).sub(vector(from));
      directionArrow.position.copy(vector(from));
      directionArrow.setLength(direction.length(),4,3);
      directionArrow.setDirection(direction.normalize());
    }
  }

  function sheetLines(target: THREE.LineSegments, edges: Edge[], points: Point3[]) {
    target.visible = edges.length > 0;
    if (edges.length) positions(target.geometry,edges.flatMap(([a,b])=>[points[a],points[b]]));
  }

  function renderSheet(frame: RenderSheet | undefined) {
    surface.visible = selection.visible = Boolean(frame);
    if (!frame) {
      [boundary,ridges,mountain,valley,seam,overhang].forEach(line=>line.visible=false);
      return;
    }
    if (lastSheet !== frame.version) {
      surface.geometry.dispose();
      surface.geometry = new THREE.BufferGeometry();
      surface.geometry.setIndex(frame.faces.flatMap(face => [...face]));
      lastSheet = frame.version;
    }
    positions(surface.geometry,frame.points);
    if (lastSelection !== frame.selectedFaces) {
      selection.geometry.dispose();
      selection.geometry = new THREE.BufferGeometry();
      lastSelection = frame.selectedFaces;
    }
    selection.visible = frame.selectedFaces.length > 0;
    if (selection.visible) {
      positions(selection.geometry,frame.selectedFaces.flatMap(i=>frame.faces[i].map(p=>frame.points[p])));
    }
    sheetLines(boundary,frame.boundary,frame.points);
    sheetLines(ridges,lastFrame?.inspect?[]:[...frame.mountain,...frame.valley],frame.points);
    sheetLines(mountain,lastFrame?.inspect?frame.mountain:[],frame.points);
    sheetLines(valley,lastFrame?.inspect?frame.valley:[],frame.points);
    sheetLines(seam,frame.shared,frame.points);
    sheetLines(overhang,frame.outside,frame.points);
  }

  const objects = new Map<string, {
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    edges: THREE.LineSegments;
    mountains: THREE.LineSegments;
    valleys: THREE.LineSegments;
  }>();
  const lines = (count: number, lineMaterial: THREE.LineBasicMaterial) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", positionAttribute(count * 2));
    return new THREE.LineSegments(geometry, lineMaterial);
  };

  let width = 0, height = 0;
  let lastFrame: SceneFrame | null = null;
  let lastOutline: Point2[] | null = null;
  let view: CameraView = "oblique";
  let resetKey = "";
  let renderRequest = 0;
  const draw = () => {
    if (renderRequest || !width || !height) return;
    renderRequest = requestAnimationFrame(() => {
      renderRequest = 0;
      renderer.render(scene, camera);
    });
  };

  const measure = () => {
    if (!width) return;
    const pixelsPerMm = width * camera.zoom / (camera.right - camera.left);
    const distances = [1, 2, 5, 10, 25, 50, 100, 200];
    const millimetres = distances.reduce((best, value) =>
      Math.abs(value * pixelsPerMm - 92) < Math.abs(best * pixelsPerMm - 92) ? value : best);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    onMeasure({
      millimetres, pixels: millimetres * pixelsPerMm,
      axes: ["X", "Y", "Z"].map((name, i) => ({
        name, x: right.getComponent(i), y: up.getComponent(i),
      })),
    });
  };
  const onChange = () => {
    measure();
    draw();
  };
  controls.addEventListener("change", onChange);

  function frameCamera() {
    if (!lastFrame || !width || !height) return;
    const { outline, poses, sheet, solid, inspect, platen: pressHeight } = lastFrame;
    const visible = sheet ? (inspect && sheet.focus.length ? sheet.focus : sheet.points) : null;
    const points = solid ? solid.parts.flatMap(part => part.points.map(([x,y,z]) =>
      new THREE.Vector3(x,y,z+(solid.presentation==="exploded"?EXPLODED_HEIGHT[part.role]:0)))) :
      visible ? visible.map(vector) : poses.flatMap(pose => pose.vertices.map(vector));
    if (!inspect && !solid) {
      points.push(...outline.map(([x, y]) => new THREE.Vector3(x, y, -BASE_DEPTH)));
      if (pressHeight !== null) {
        const length = Math.max(...outline.map(p => p[0]));
        const halfWidth = Math.max(...outline.map(p => Math.abs(p[1])));
        for (const x of [-6, length + 6]) {
          for (const y of [-halfWidth - 6, halfWidth + 6]) points.push(new THREE.Vector3(x, y, pressHeight + 1.6));
        }
      }
    }
    const center = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
    if (solid?.fixture) {
      const { center, length, width, top, bottom }=solid.fixture;
      for (const x of [-length/2,length/2]) for (const y of [-width/2,width/2]) {
        points.push(new THREE.Vector3(center[0]+x,center[1]+y,top+1.2));
        points.push(new THREE.Vector3(center[0]+x,center[1]+y,bottom-1.2));
      }
    }
    const direction = new THREE.Vector3(...PRESETS[view]).normalize();
    if (solid && view==="oblique") direction.set(-.60,-1,solid.presentation==="exploded"?.43:.47).normalize();
    if (solid && inspect && view==="oblique") direction.set(-.48,-1,.48).normalize();
    if (!solid && inspect && view === "oblique") direction.set(-.9, -1, .92).normalize();
    if (solid?.cut && view==="side") direction.set(0,solid.cut.side==="medial"?1:-1,0);
    camera.position.copy(center).addScaledVector(direction, 460);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);

    let left=Infinity, rightEdge=-Infinity, bottom=Infinity, top=-Infinity;
    const relative = new THREE.Vector3();
    for (const point of points) {
      relative.copy(point).sub(center);
      const u=relative.dot(right), v=relative.dot(up);
      left=Math.min(left,u); rightEdge=Math.max(rightEdge,u);
      bottom=Math.min(bottom,v); top=Math.max(top,v);
    }
    center.addScaledVector(right, (left + rightEdge) / 2).addScaledVector(up, (bottom + top) / 2);
    const aspect = width / height;
    const span = Math.max(top - bottom, (rightEdge - left) / aspect) *
      (solid ? (inspect ? 1.48 : 1.15) : inspect ? 1.48 : 1.17);
    camera.left = -span * aspect / 2;
    camera.right = span * aspect / 2;
    camera.top = span / 2;
    camera.bottom = -span / 2;
    camera.zoom = 1;
    camera.position.copy(center).addScaledVector(direction, 460);
    controls.target.copy(center);
    controls.update();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    measure();
  }

  const resize = new ResizeObserver(() => {
    width = host.clientWidth;
    height = host.clientHeight;
    if (width && height) {
      renderer.setSize(width, height, false);
      frameCamera();
      draw();
    }
  });
  resize.observe(host);

  let origin: [number, number] | null = null;
  const canvas = renderer.domElement;
  const pointerDown = (event: PointerEvent) => {
    origin = event.button === 0 ? [event.clientX, event.clientY] : null;
  };
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const pick = (event: MouseEvent, open = false) => {
    if (lastFrame?.inspect && !lastFrame.sheet && !lastFrame.solid) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    ray.setFromCamera(pointer, camera);
    if (lastFrame?.solid) {
      const members=[...solidObjects.values(),...cutObjects.values()].filter(mesh=>
        mesh.visible && !(lastFrame?.solid?.direction && mesh.material===topCarrier));
      const hit=ray.intersectObjects(members,false).find(item=> !lastFrame?.solid?.cut || cutPlane.distanceToPoint(item.point)>=-.001);
      if (hit?.object.userData.pickable) onPick(hit.object.name,open);
      return;
    }
    if (lastFrame?.sheet) {
      const hit = ray.intersectObject(surface,false)[0];
      const id = hit?.faceIndex == null ? undefined : lastFrame.sheet.faceCells[hit.faceIndex];
      if (id) onPick(id,open);
      return;
    }
    const hit = ray.intersectObjects([...objects.values()].map(item => item.mesh), false)[0];
    if (hit) onPick(hit.object.name, open);
  };
  const pointerUp = (event: PointerEvent) => {
    if (origin && Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) < 5) pick(event);
    origin = null;
  };
  const doubleClick = (event: MouseEvent) => pick(event, true);
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointerup", pointerUp);
  canvas.addEventListener("dblclick", doubleClick);

  function update(frame: SceneFrame, nextView: CameraView, nextReset: string) {
    lastFrame = frame;
    board.visible = boardEdge.visible = !frame.inspect && !frame.solid;
    boardShadow.visible = !frame.inspect;
    smallGrid.visible = frame.inspect;
    grid.visible = !frame.inspect;
    const stageZ = !frame.solid ? -BASE_DEPTH : frame.solid.fixture ? frame.solid.fixture.bottom-1.2
      : frame.inspect ? frame.solid.parts[0].points.reduce((min,p)=>Math.min(min,p[2]),Infinity) : 0;
    floor.position.z = stageZ - .05;
    grid.position.z = smallGrid.position.z = stageZ + .015;
    boardShadow.position.z = stageZ - .02;
    if (frame.outline !== lastOutline) {
      const shape = new THREE.Shape(frame.outline.map(p => new THREE.Vector2(...p)));
      shape.closePath();
      board.geometry.dispose();
      board.geometry = new THREE.ExtrudeGeometry(shape, { depth: BASE_DEPTH, bevelEnabled: false }).translate(0, 0, -BASE_DEPTH);
      boardEdge.geometry.dispose();
      boardEdge.geometry = new THREE.BufferGeometry().setFromPoints(frame.outline.map(([x, y]) => new THREE.Vector3(x, y, .025)));
      const deckLength = Math.max(...frame.outline.map(p => p[0]));
      const deckWidth = 2 * Math.max(...frame.outline.map(p => Math.abs(p[1])));
      const mask = shadowTexture(frame.outline, deckLength, deckWidth);
      boardShadow.material.map?.dispose();
      boardShadow.material.map = mask.texture;
      boardShadow.material.needsUpdate = true;
      boardShadow.scale.set(mask.width, mask.height, 1);
      boardShadow.position.set(deckLength / 2, 0, stageZ - .020);
      lastOutline = frame.outline;
    }

    renderSheet(frame.sheet);
    renderSolids(frame);
    const ids = new Set(frame.poses.map(pose => pose.cell.id));
    for (const [id, object] of objects) {
      if (ids.has(id)) continue;
      object.mesh.removeFromParent();
      object.mesh.traverse(child => {
        if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) child.geometry.dispose();
      });
      objects.delete(id);
    }

    for (const pose of frame.poses) {
      const { id } = pose.cell;
      let object = objects.get(id);
      if (!object) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", positionAttribute(FACES.length * 3));
        const mesh = new THREE.Mesh(geometry, material.normal);
        mesh.name = id;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        object = {
          mesh,
          edges: lines(EDGES.length, material.boundary),
          mountains: lines(MOUNTAINS.length, material.mountain),
          valleys: lines(VALLEYS.length, material.valley),
        };
        mesh.add(object.edges, object.mountains, object.valleys);
        scene.add(mesh);
        objects.set(id, object);
      }
      const position = object.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      FACES.flat().forEach((index, i) => position.setXYZ(i, ...pose.vertices[index]));
      position.needsUpdate = true;
      object.mesh.geometry.computeVertexNormals();
      object.mesh.geometry.computeBoundingSphere();
      const limitMaterial = frame.highlightKind === "fold" ? material.foldLimit : material.contact;
      object.mesh.material = frame.highlighted.includes(id) ? limitMaterial
        : frame.selected === id && !frame.inspect ? material.selected : material.normal;
      setSegments(object.edges, EDGES, pose.vertices);
      if (frame.inspect) {
        setSegments(object.mountains, MOUNTAINS, pose.vertices);
        setSegments(object.valleys, VALLEYS, pose.vertices);
        object.edges.renderOrder = 1;
        object.mountains.renderOrder = object.valleys.renderOrder = 2;
      }
      object.mountains.visible = object.valleys.visible = frame.inspect;
    }

    const length = Math.max(...frame.outline.map(p => p[0]));
    const halfWidth = Math.max(...frame.outline.map(p => Math.abs(p[1])));
    platen.visible = frame.platen !== null;
    if (frame.platen !== null) {
      const footprint = frame.sheet?.plate;
      platen.scale.set(footprint?.length ?? length + 12, footprint?.width ?? 2 * halfWidth + 12, 1.6);
      const [x, y] = footprint?.center ?? [length / 2, 0];
      platen.position.set(x, y, frame.platen + .8);
    }
    lowerFixture.visible = Boolean(frame.solid?.fixture);
    if (frame.solid?.fixture) {
      const { center:[x,y], length, width, bottom, top }=frame.solid.fixture;
      platen.visible=true;
      platen.scale.set(length,width,1.2);
      platen.position.set(x,y,top+.60);
      lowerFixture.scale.copy(platen.scale);
      lowerFixture.position.set(x,y,bottom-.60);
    }
    const focus = frame.inspect ? frame.sheet?.focus[0] ?? frame.solid?.parts[0].points[0] : undefined;
    const lightCenterX = focus?.[0] ?? (frame.inspect ? 0 : length / 2);
    const lightCenterY = focus?.[1] ?? 0;
    ambient.intensity = frame.solid ? 1.57 : frame.sheet ? 1.35 : 2.05;
    key.intensity = frame.solid ? 3.1 : frame.sheet ? 3.15 : 2.7;
    fill.intensity = frame.solid ? .53 : frame.sheet ? .68 : .95;
    key.target.position.set(lightCenterX, lightCenterY, 0);
    key.position.set(lightCenterX - 94, lightCenterY + (frame.solid ? -68 : frame.sheet ? 104 : -122), 205);
    const lightSpan = frame.inspect ? 40 : length * .66;
    key.shadow.camera.left = key.shadow.camera.bottom = -lightSpan;
    key.shadow.camera.right = key.shadow.camera.top = lightSpan;
    key.shadow.normalBias = frame.solid ? .56 : .32;
    key.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
    if (view !== nextView || resetKey !== nextReset) {
      view = nextView;
      resetKey = nextReset;
      frameCamera();
    }
    draw();
  }

  function dispose() {
    resize.disconnect();
    cancelAnimationFrame(renderRequest);
    controls.dispose();
    canvas.removeEventListener("pointerdown", pointerDown);
    canvas.removeEventListener("pointerup", pointerUp);
    canvas.removeEventListener("dblclick", doubleClick);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>([
      ...Object.values(material),...Object.values(solidMaterials),capMaterial,rubberCap,topCarrier,
    ]);
    scene.traverse(object => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments || object instanceof THREE.LineLoop) {
        geometries.add(object.geometry);
        const assigned = Array.isArray(object.material) ? object.material : [object.material];
        assigned.forEach(m => materials.add(m));
      }
    });
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(m => m.dispose());
    boardShadow.material.map?.dispose();
    key.shadow.map?.dispose();
    directionArrow.dispose();
    renderer.dispose();
    canvas.remove();
  }
  return { update, dispose };
}
