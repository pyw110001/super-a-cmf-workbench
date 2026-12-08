import { FOLD_NAMES, readCmfManifest, type CmfAsset, type ShoeFold } from "./cmfProject.ts";
import waterbombUrl from "./assets/super-a-waterbomb-02.glb?url&inline";
import waterbombManifest from "./assets/super-a-waterbomb-02.json";
import wideWaterbombUrl from "./assets/super-a-waterbomb-02-h112.glb?url&inline";
import wideWaterbombManifest from "./assets/super-a-waterbomb-02-h112.json";
import miuraUrl from "./assets/super-a-miura-01.glb?url&inline";
import miuraManifest from "./assets/super-a-miura-01.json";
import yoshimuraUrl from "./assets/super-a-yoshimura-01.glb?url&inline";
import yoshimuraManifest from "./assets/super-a-yoshimura-01.json";
import previousWaterbombUrl from "./assets/super-a-waterbomb-01.glb?url&inline";
import previousWaterbombManifest from "./assets/super-a-waterbomb-01.json";
import oldAssemblyUrl from "./assets/super-a-whole-01.glb?url&inline";
import oldAssemblyManifest from "./assets/super-a-whole-01.json";

function loadAsset(manifest: unknown, url: string): CmfAsset {
  return { manifest: readCmfManifest(manifest), glbBase64: url.slice(url.indexOf(",") + 1) };
}

export interface FoldEntry {
  key: ShoeFold;
  label: string;
  asset: CmfAsset;
}

export const FOLD_ENTRIES: readonly FoldEntry[] = [
  { key: "waterbomb", label: FOLD_NAMES.waterbomb, asset: loadAsset(waterbombManifest, waterbombUrl) },
  { key: "miura", label: FOLD_NAMES.miura, asset: loadAsset(miuraManifest, miuraUrl) },
  { key: "yoshimura", label: FOLD_NAMES.yoshimura, asset: loadAsset(yoshimuraManifest, yoshimuraUrl) },
];

export const WIDE_WATERBOMB = loadAsset(wideWaterbombManifest, wideWaterbombUrl);

export const CMF_ASSEMBLIES = [
  ...FOLD_ENTRIES.map(entry => entry.asset),
  WIDE_WATERBOMB,
  loadAsset(previousWaterbombManifest, previousWaterbombUrl),
  loadAsset(oldAssemblyManifest, oldAssemblyUrl),
];
