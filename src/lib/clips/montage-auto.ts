/** Stored in clip_jobs.pipeline (JSONB). No schema migration is required. */
export const MONTAGE_AUTO_VERSION = 1 as const;

export type MontageAutoIntensity = "light" | "dynamic";

export type MontageAutoSettings = {
  enabled: boolean;
  intensity: MontageAutoIntensity;
  version: typeof MONTAGE_AUTO_VERSION;
};

export const DEFAULT_MONTAGE_AUTO: MontageAutoSettings = {
  enabled: false,
  intensity: "light",
  version: MONTAGE_AUTO_VERSION,
};

/** Reject unknown values rather than letting an untrusted choice enable effects. */
export function parseMontageAutoSettings(value: unknown): MontageAutoSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_MONTAGE_AUTO };
  }
  const raw = value as Record<string, unknown>;
  return {
    enabled: raw.enabled === true,
    intensity: raw.intensity === "dynamic" ? "dynamic" : "light",
    version: MONTAGE_AUTO_VERSION,
  };
}
