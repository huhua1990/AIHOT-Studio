export type DiffLevel = "none" | "L1" | "L2" | "L3";

export type SidecarPhase =
  | "downloading"
  | "building"
  | "migrating"
  | "syncing_sources"
  | "api_applied"
  | "worker_draining"
  | "applied"
  | "stopped"
  | "failed";

export interface ReleaseTarget {
  releaseId: string;
  version: number;
  manifestHash: string;
  /** Optional SHA-256 hex digest of the downloaded tarball (if distinct from manifestHash). */
  bundleSha256?: string;
  engineVersion: string;
  domain: string;
  diffLevel: DiffLevel;
  changedFiles: string[];
  requiresNameplates: boolean;
  requiresMigrate: boolean;
  hasSourceChanges: boolean;
  bundleUrl: string;
  isRollback?: boolean;
}

export interface TargetResponse {
  sceneId: string;
  target: ReleaseTarget | null;
}

export interface SidecarStatusReport {
  releaseId: string;
  version: number;
  manifestHash: string;
  phase: SidecarPhase;
  level?: DiffLevel;
  message?: string;
  logExcerpt?: string;
  runtimeMode?: "docker" | "local" | "multitenant";
  siteUrl?: string;
  apiPort?: number;
  workerEnabled?: boolean;
  sceneDir?: string;
  hostname?: string;
  timestamp: string;
}

export interface SidecarEvent {
  type: "release.published" | "release.rollback" | "scene.restart";
  sceneId: string;
  target?: ReleaseTarget;
  timestamp: string;
}

export interface ReleaseSnapshotMeta {
  engineVersion: string;
  domain: string;
  enabledModules: string[];
  files: Record<string, string>;
}

export interface DiffResult {
  level: DiffLevel;
  changedFiles: string[];
  requiresNameplates: boolean;
  requiresMigrate: boolean;
  hasSourceChanges: boolean;
  domainChanged: boolean;
}
