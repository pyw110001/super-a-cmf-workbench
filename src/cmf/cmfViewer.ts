import {
  AmbientLight, Box3, CanvasTexture, Color, DataTexture, DirectionalLight, LinearFilter,
  LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, NeutralToneMapping, NoColorSpace,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Raycaster, RepeatWrapping, Scene,
  SRGBColorSpace, Vector2, Vector3, WebGLRenderer, type Group,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { disposeAssetScene } from "./cmfAsset.ts";
import { traceFocus, type CmfFaceRange } from "./cmfFocus.ts";
import {
  FINISHES, MATERIALS, VARIANT_IDS, isKnitMaterial, shoeFold, variantTitle,
  type CmfAssignment, type CmfLayer, type CmfProject, type CmfView, type MaterialPreset, type VariantId,
} from "./cmfProject.ts";

const STACK_AT = 610;
const BACKDROP = "#ebe8e0";

function pattern(preset: MaterialPreset, kind: "height" | "color" | "woven" = "height"): DataTexture | null {
  if (preset === "film") return null;
  const size = 128;
  const bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = 2 * Math.PI * x / size, v = 2 * Math.PI * y / size;
      let height: number;
      if (preset === "openKnit") {
        const row = 3 * v / (2 * Math.PI);
        const warp = Math.cos(3 * u + 0.82 * Math.sin(3 * v));
        const weft = Math.cos(2 * Math.PI * row);
        height = 0.28 + 0.53 * Math.max(warp, weft, -0.16) + 0.09 * Math.cos(18 * u - 12 * v);
      } else if (preset === "fineKnit") {
        const loop = Math.cos(4 * u + 0.88 * Math.cos(4 * v));
        height = 0.55 + 0.23 * loop * Math.cos(4 * v) + 0.12 * Math.sin(8 * u + 3 * v);
      } else if (preset === "denseKnit") {
        height = 0.53 + 0.23 * Math.cos(6 * v + 0.31 * Math.cos(5 * u)) + 0.12 * Math.cos(11 * u + 6 * v);
      } else if (preset === "weave") {
        const warp = Math.cos(5 * u), weft = Math.cos(5 * v);
        const over = (1 + Math.cos(2 * u + 3 * v)) / 2;
        height = 0.5 + 0.28 * (over * warp + (1 - over) * weft) + 0.05 * Math.cos(22 * (u + v));
      } else if (preset === "rubber") {
        height = 0.52 + 0.2 * Math.cos(4 * u - 4 * v) + 0.13 * Math.cos(12 * (u + v));
      } else {
        height = 0.54 + 0.18 * Math.sin(6 * u + Math.sin(4 * v)) * Math.cos(7 * v - u) +
          0.13 * Math.cos(10 * u + 7 * v) * Math.sin(4 * u - 9 * v);
      }
      const index = (y * size + x) * 4;
      const channel = kind === "woven" ? 110 + 144 * height : kind === "color" ? 205 + 50 * height : 255 * height;
      bytes[index] = bytes[index + 1] = bytes[index + 2] = Math.round(Math.max(0, Math.min(255, channel)));
      bytes[index + 3] = 255;
    }
  }
  const texture = new DataTexture(bytes, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  if (kind !== "height") texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function contactShadow(length: number, width: number) {
  const surface = document.createElement("canvas");
  surface.width = surface.height = 256;
  const ctx = surface.getContext("2d")!;
  const gradient = ctx.createRadialGradient(128, 128, 12, 128, 128, 126);
  gradient.addColorStop(0, "#34302770");
  gradient.addColorStop(0.45, "#34302738");
  gradient.addColorStop(1, "#34302700");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new CanvasTexture(surface);
  texture.colorSpace = SRGBColorSpace;
  const plane = new Mesh(new PlaneGeometry(length * 1.4, width * 1.9),
    new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }));
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.0006;
  return plane;
}

interface Tile {
  x: number;
  y: number;
  width: number;
  height: number;
}

function tiles(width: number, height: number, stacked: boolean, count: number): Tile[] {
  const extent = stacked ? height : width;
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * extent / count);
    const end = Math.floor((index + 1) * extent / count);
    return stacked
      ? { x: 0, y: height - end, width, height: end - start }
      : { x: start, y: 0, width: end - start, height };
  });
}

type ViewerModels =
  | { kind: "cmf"; scene: Group; onPick: (variant: VariantId, region: string) => void }
  | { kind: "forms"; entries: readonly { scene: Group; label: string; revision: string }[];
      assignments: Record<string, CmfAssignment> }
  | { kind: "preview"; scene: Group; detail: boolean; ranges: readonly CmfFaceRange[]; variant: VariantId; highlighted: boolean };

export function createCmfViewer(host: HTMLDivElement, models: ViewerModels, initial: CmfProject) {
  const preview = models.kind === "preview" ? models : null;
  const renderer = new WebGLRenderer({ antialias: true, alpha: false });
  let focus;
  try {
    focus = preview ? traceFocus(preview.scene, preview.ranges) : null;
  } catch (error) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw error;
  }
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.setAttribute("aria-label", preview ? (preview.detail ? "GH 局部实体，高亮追踪部位" : "整鞋 CMF 预览") :
    models.kind === "forms" ? "三款折纸整鞋同色预览" :
    initial.asset.manifest.assembly ? "同步旋转的两套整鞋预览" : "同步旋转的两套鞋底预览");
  host.append(renderer.domElement);

  const foldMaterials = models.kind === "forms" || Boolean(shoeFold(initial.asset.manifest));
  const scene = new Scene();
  scene.background = new Color(BACKDROP);
  const room = new RoomEnvironment();
  const pmrem = new PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, 0.03);
  scene.environment = environment.texture;
  scene.environmentIntensity = foldMaterials ? 0.50 : 0.6;
  pmrem.dispose();
  room.dispose();
  scene.add(new AmbientLight(0xffffff, 0.12));
  const key = new DirectionalLight(0xfffcf8, 1.35);
  key.position.set(-0.36, 0.71, 0.42);
  const fill = new DirectionalLight(0xf3f5ff, 0.44);
  fill.position.set(0.38, 0.27, -0.42);
  scene.add(key, fill);

  const sources = models.kind === "forms" ? models.entries.map(entry => entry.scene) :
    models.kind === "preview" ? [models.scene] : VARIANT_IDS.map(() => models.scene);
  const count = sources.length;
  const bounds = sources.reduce((box, source) => box.union(new Box3().setFromObject(source)), new Box3());
  const span = bounds.getSize(new Vector3());
  const midpoint = bounds.getCenter(new Vector3());
  const offset = new Vector3(-midpoint.x, -bounds.min.y, -midpoint.z);
  const fitBounds = (preview?.detail && focus ? focus.bounds.clone().expandByVector(new Vector3(0.008, 0.010, 0.002))
    : bounds.clone()).translate(offset);
  const highlightMaterial = focus ? new MeshBasicMaterial({
    color: "#f38a46", opacity: preview?.detail ? 0.52 : 0.46, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false,
  }) : null;
  let previewVariant = preview?.variant ?? "A";
  const highlights: Mesh[] = [];
  const shadow = contactShadow(span.x, span.z);
  scene.add(shadow);

  interface RenderPart {
    region: string;
    layer: CmfLayer;
    mesh: Mesh;
    material: MeshPhysicalMaterial;
  }
  const frames = sources.map(source => {
    const parts: RenderPart[] = [];
    const root = source.clone(true);
    root.position.add(offset);
    root.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const region = String(node.userData.cmfRegion);
      const layer = node.userData.cmfLayer as CmfLayer;
      if (preview?.detail && region.startsWith("upper.")) {
        node.visible = false;
        return;
      }
      const mask = node.material instanceof MeshStandardMaterial ? node.material.map : null;
      const material = new MeshPhysicalMaterial({ metalness: 0, envMapIntensity: 0.8 });
      if (layer === "film" || layer === "print") {
        material.map = mask;
        material.polygonOffset = true;
        material.polygonOffsetFactor = -1;
        material.polygonOffsetUnits = -1;
      }
      if (layer === "film") {
        material.transparent = true;
        material.depthWrite = false;
        material.clearcoat = 0.58;
        node.renderOrder = 2;
      }
      if (layer === "print" && mask) {
        material.alphaTest = 0.25;
        material.alphaToCoverage = true;
        material.bumpMap = mask.clone();
        material.bumpMap.colorSpace = NoColorSpace;
        material.bumpMap.needsUpdate = true;
      }
      node.material = material;
      parts.push({ region, layer, mesh: node, material });
    });
    for (const overlay of focus?.overlays ?? []) {
      const mesh = new Mesh(overlay.geometry, highlightMaterial!);
      mesh.renderOrder = 4;
      mesh.visible = preview!.highlighted;
      root.getObjectByName(overlay.node)!.add(mesh);
      highlights.push(mesh);
    }
    scene.add(root);
    return { root, parts };
  });
  scene.updateMatrixWorld(true);

  const camera = new PerspectiveCamera(34, 1, 0.0005, Math.max(5, span.length() * 25));
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.enablePan = false;
  controls.minDistance = span.length() * 0.26;
  controls.maxDistance = span.length() * 4;
  controls.maxPolarAngle = Math.PI - 0.001;
  controls.rotateSpeed = 0.82;
  const ray = new Raycaster();
  let size = { width: 1, height: 1 };
  let stacked = false;
  let previousView: CmfView | undefined;
  let lastProject = initial;

  function render(width = size.width, height = size.height, stack = stacked) {
    if (width < 2 || height < 2) return;
    renderer.setScissorTest(true);
    tiles(width, height, stack, count).forEach((tile, index) => {
      frames.forEach(({ root }, i) => { root.visible = i === index; });
      camera.aspect = tile.width / tile.height;
      camera.updateProjectionMatrix();
      renderer.setViewport(tile.x, tile.y, tile.width, tile.height);
      renderer.setScissor(tile.x, tile.y, tile.width, tile.height);
      renderer.render(scene, camera);
    });
    renderer.setScissorTest(false);
  }

  function cameraDistance(direction: Vector3, target: Vector3, panel: Tile) {
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), direction).normalize();
    const up = new Vector3().crossVectors(direction, right);
    const halfX = Math.tan(camera.fov * Math.PI / 360) * panel.width / panel.height;
    const halfY = Math.tan(camera.fov * Math.PI / 360);
    let distance = 0;
    for (const x of [fitBounds.min.x, fitBounds.max.x]) {
      for (const y of [fitBounds.min.y, fitBounds.max.y]) {
        for (const z of [fitBounds.min.z, fitBounds.max.z]) {
          const corner = new Vector3(x, y, z).sub(target);
          const fit = Math.max(Math.abs(corner.dot(right)) / halfX, Math.abs(corner.dot(up)) / halfY);
          distance = Math.max(distance, corner.dot(direction) + fit);
        }
      }
    }
    return distance * 1.16;
  }

  function changeView(view: CmfView) {
    const direction = new Vector3(0.24, 0.34, 1);
    controls.target.set(0, span.y * 0.46, 0);
    if (view === "lateral") direction.set(0, models.kind === "forms" ? 0 : 0.08, 1);
    if (view === "medial") direction.set(0, 0.1, -1);
    if (view === "top") direction.set(0, 1, 0.001);
    if (view === "bottom") direction.set(0, -1, 0.001);
    if (view === "detail") {
      direction.set(-0.32, 0.32, 1);
      controls.target.x = -span.x * 0.25;
      controls.target.y = span.y * 0.53;
    }
    if (view === "upperDetail") {
      direction.set(0.3, 0.68, 1);
      controls.target.set(span.x * 0.24, span.y * 0.52, span.z * 0.13);
    }
    if (preview?.detail) {
      fitBounds.getCenter(controls.target);
      direction.set(-0.075, 0.13, 1);
    }
    direction.normalize();
    const panel = tiles(Math.max(2, size.width), Math.max(2, size.height), stacked, count)[0];
    const zoom = preview?.detail ? 0.94 : view === "detail" ? 0.60 : view === "upperDetail" ? 0.59 : 1;
    const distance = cameraDistance(direction, controls.target, panel) * zoom;
    camera.position.copy(controls.target).addScaledVector(direction, distance);
    camera.lookAt(controls.target);
    controls.update();
  }

  function applyMaterial(material: MeshPhysicalMaterial, assignment: CmfAssignment) {
    const finish = FINISHES[assignment.finish];
    material.color.set(assignment.color);
    material.roughness = finish.roughness;
    material.clearcoat = finish.clearcoat;
    material.clearcoatRoughness = Math.max(0.15, finish.roughness * 0.75);
    material.sheen = isKnitMaterial(assignment.material) ? (foldMaterials ? 0.36 : 0.62) : 0;
    material.sheenColor.set(assignment.color);
    material.sheenRoughness = 0.76;
    if (material.userData.materialPreset !== assignment.material) {
      material.bumpMap?.dispose();
      material.map?.dispose();
      material.bumpMap = pattern(assignment.material);
      material.map = assignment.knit ? pattern(assignment.material, foldMaterials ? "woven" : "color") : null;
      material.userData.materialPreset = assignment.material;
      material.needsUpdate = true;
    }
    const repeat = 1000 / assignment.repeatMm;
    const radians = (assignment.knit?.directionDeg ?? 0) * Math.PI / 180;
    for (const texture of [material.bumpMap, material.map]) {
      if (!texture) continue;
      texture.repeat.setScalar(repeat);
      texture.rotation = radians;
    }
    const fiberDepth = foldMaterials && assignment.knit ? 1.4 : 1;
    material.bumpScale = MATERIALS[assignment.material].bump * (assignment.knit?.relief ?? 1) * fiberDepth;
  }

  function applyProcess(part: RenderPart, assignment: CmfAssignment) {
    const { mesh, material, layer } = part;
    if (layer === "film") {
      const film = assignment.film;
      mesh.visible = Boolean(film?.enabled && film.strength > 0);
      if (!film) return;
      material.color.set(film.tint);
      material.opacity = film.strength;
      material.roughness = 0.86 - film.gloss * 0.68;
      material.clearcoatRoughness = 0.72 - film.gloss * 0.61;
    } else {
      const print = assignment.print;
      mesh.visible = Boolean(print?.enabled);
      if (!print) return;
      material.color.set(print.color);
      material.roughness = 0.86 - print.gloss * 0.71;
      material.bumpScale = (foldMaterials ? 0.00042 : 0.0032) * print.relief;
      material.specularIntensity = foldMaterials ? 0.28 + print.gloss * 0.45 : 0.48 + print.gloss * 0.52;
    }
  }

  function update(project: CmfProject) {
    lastProject = project;
    frames.forEach(({ parts }, index) => {
      const palette = models.kind === "forms" ? models.assignments :
        project.variants[preview ? previewVariant : VARIANT_IDS[index]].assignments;
      for (const part of parts) {
        if (preview?.detail) {
          part.material.color.set(part.region === "outsole.rubber" ? "#8b857a" : "#d7d3c8");
          part.material.roughness = 0.82;
          continue;
        }
        const assignment = palette[part.region];
        if (part.layer === "base") applyMaterial(part.material, assignment);
        else applyProcess(part, assignment);
      }
    });
    if (previousView !== project.view) {
      previousView = project.view;
      changeView(project.view);
    }
    render();
  }

  let pointer: { x: number; y: number } | null = null;
  function start(event: PointerEvent) {
    pointer = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  }
  function pick(event: PointerEvent) {
    if (models.kind !== "cmf" || !pointer || !event.isPrimary || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5) {
      pointer = null;
      return;
    }
    pointer = null;
    const bounds = renderer.domElement.getBoundingClientRect();
    const x = event.clientX - bounds.left, y = bounds.bottom - event.clientY;
    const panels = tiles(size.width, size.height, stacked, count);
    const variant = VARIANT_IDS[stacked ? (y >= panels[0].y ? 0 : 1) : (x < panels[1].x ? 0 : 1)];
    const index = VARIANT_IDS.indexOf(variant);
    const tile = panels[index];
    camera.aspect = tile.width / tile.height;
    camera.updateProjectionMatrix();
    ray.setFromCamera(new Vector2(2 * (x - tile.x) / tile.width - 1, 2 * (y - tile.y) / tile.height - 1), camera);
    const hit = ray.intersectObject(frames[index].root, true).find(item => item.object.userData.cmfLayer === "base");
    if (hit) models.onPick(variant, String(hit.object.userData.cmfRegion));
  }
  const redraw = () => render();
  renderer.domElement.addEventListener("pointerdown", start);
  renderer.domElement.addEventListener("pointerup", pick);
  controls.addEventListener("change", redraw);

  function resize() {
    const width = Math.max(2, Math.floor(host.clientWidth));
    const height = Math.max(2, Math.floor(host.clientHeight));
    if (width === size.width && height === size.height) return;
    const previousPanel = tiles(size.width, size.height, stacked, count)[0];
    const dir = camera.position.clone().sub(controls.target).normalize();
    const previousDistance = cameraDistance(dir, controls.target, previousPanel);
    size = { width, height };
    stacked = width <= STACK_AT;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    if (!previousView) return;
    const distance = cameraDistance(dir, controls.target, tiles(width, height, stacked, count)[0]);
    const factor = distance / previousDistance;
    if (Number.isFinite(factor) && factor > 0) {
      camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
      controls.update();
    }
    render();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  update(initial);

  async function comparisonPng(): Promise<Blob> {
    const project = lastProject;
    const { manifest } = project.asset;
    const page = document.createElement("canvas");
    const forms = models.kind === "forms" ? models.entries : undefined;
    page.width = forms ? 1920 : 1680;
    const margin = 44, sceneWidth = page.width - margin * 2, sceneHeight = forms ? 440 : 490, sceneTop = 156;
    const rowHeight = 44;
    page.height = sceneTop + sceneHeight + (forms ? 75 : 80 + manifest.regions.length * rowHeight);
    const ctx = page.getContext("2d");
    if (!ctx) throw new Error("无法生成对比图画布。");
    ctx.fillStyle = "#f8f6f0";
    ctx.fillRect(0, 0, page.width, page.height);
    ctx.fillStyle = "#26231f";
    ctx.font = '700 43px "Microsoft YaHei", sans-serif';
    ctx.fillText(forms ? "SUPER A · 三款形态对照" : manifest.assembly ? "SUPER A · 整鞋 CMF 对比" : "折纸鞋底 · CMF 对比", margin, 69);
    ctx.fillStyle = "#635d53";
    ctx.font = '22px "Microsoft YaHei", sans-serif';
    const { length, width, height } = manifest.dimensionsMm;
    const dimensions = [length, width, height].map(value => Number(value.toFixed(3))).join(" × ");
    const geometry = manifest.assembly
      ? manifest.assembly.upperRevision + "  /  " + manifest.assembly.soleRevision
      : manifest.revision;
    ctx.fillText(forms ? "共用鞋面   /   280 × 105 mm   /   海蓝配方与同步视角" :
      geometry + "   /   " + dimensions + " mm   /   同步视角与光照", margin, 107);

    const screenPosition = camera.position.clone();
    const direction = screenPosition.clone().sub(controls.target).normalize();
    const screenFit = cameraDistance(direction, controls.target, tiles(size.width, size.height, stacked, count)[0]);
    const exportFit = cameraDistance(direction, controls.target, tiles(sceneWidth, sceneHeight, false, count)[0]);
    camera.position.sub(controls.target).multiplyScalar(exportFit / screenFit).add(controls.target);
    renderer.setPixelRatio(1);
    renderer.setSize(sceneWidth, sceneHeight, false);
    try {
      render(sceneWidth, sceneHeight, false);
      ctx.drawImage(renderer.domElement, margin, sceneTop, sceneWidth, sceneHeight);
    } finally {
      camera.position.copy(screenPosition);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(size.width, size.height, false);
      render();
    }
    ctx.fillStyle = "#f8f6f0";
    for (let i = 1; i < count; i++) ctx.fillRect(margin + sceneWidth * i / count - 2, sceneTop, 4, sceneHeight);

    if (forms) {
      forms.forEach(({ label, revision }, index) => {
        const x = margin + sceneWidth * index / count + 17;
        ctx.fillStyle = "#26231f";
        ctx.font = '700 26px "Microsoft YaHei", sans-serif';
        ctx.fillText(label, x, sceneTop - 14);
        ctx.fillStyle = "#635d53";
        ctx.font = '20px "Microsoft YaHei", sans-serif';
        ctx.fillText(revision, x, sceneTop + sceneHeight + 35);
      });
    } else VARIANT_IDS.forEach((id, index) => {
      const x = margin + index * (sceneWidth / 2);
      ctx.fillStyle = index === 0 ? "#963d2d" : "#4a5d56";
      ctx.font = '700 26px "Microsoft YaHei", sans-serif';
      ctx.fillText(id + "  " + variantTitle(project, id), x + 17, sceneTop - 14, sceneWidth / 2 - 35);
      manifest.regions.forEach((region, row) => {
        const entry: CmfAssignment = project.variants[id].assignments[region.id];
        const y = sceneTop + sceneHeight + 36 + row * rowHeight;
        ctx.fillStyle = entry.color;
        ctx.fillRect(x + 17, y - 17, 28, 22);
        ctx.strokeStyle = "#756e61";
        ctx.strokeRect(x + 17.5, y - 16.5, 27, 21);
        ctx.fillStyle = "#33312a";
        ctx.font = '20px "Microsoft YaHei", sans-serif';
        const film = entry.film?.enabled ? "覆膜" : "";
        const print = entry.print?.enabled ? "胶印 " + entry.print.color.toUpperCase() : "";
        const details = [region.label, entry.color.toUpperCase(), MATERIALS[entry.material].label,
          film, print, entry.sampleId].filter(Boolean).join("  ·  ");
        ctx.fillText(details, x + 58, y, sceneWidth / 2 - 76);
      });
    });
    return new Promise((resolve, reject) => page.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("无法生成对比图。"));
    }, "image/png"));
  }

  return {
    update,
    setPreview: (variant: VariantId, highlighted: boolean) => {
      if (!preview) return;
      previewVariant = variant;
      for (const overlay of highlights) overlay.visible = highlighted;
      update(lastProject);
    },
    resetView: () => { changeView(lastProject.view); render(); },
    comparisonPng,
    dispose: () => {
      observer.disconnect();
      controls.removeEventListener("change", redraw);
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", start);
      renderer.domElement.removeEventListener("pointerup", pick);
      renderer.domElement.remove();
      for (const { parts } of frames) {
        for (const { material, layer } of parts) {
          material.bumpMap?.dispose();
          if (layer === "base") material.map?.dispose();
          material.dispose();
        }
      }
      shadow.material.map?.dispose();
      shadow.material.dispose();
      shadow.geometry.dispose();
      environment.dispose();
      for (const overlay of focus?.overlays ?? []) overlay.geometry.dispose();
      highlightMaterial?.dispose();
      if (!preview) new Set(sources).forEach(disposeAssetScene);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

export type CmfViewer = ReturnType<typeof createCmfViewer>;

