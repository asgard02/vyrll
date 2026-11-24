function compactException(error) {
  const raw = error instanceof Error ? error.message : String(error ?? "unknown error");
  return raw.replace(/\s+/g, " ").trim().slice(0, 500);
}

export function cameraRenderFallbackPayload({
  job,
  clip,
  error,
  requestedMode,
  hasFacePositions,
  fallback,
}) {
  return {
    stage: "server_render_fallback",
    job: job || null,
    clip: Number.isInteger(clip) ? clip : null,
    exception: compactException(error),
    requested_mode: requestedMode || "normal",
    face_positions: Boolean(hasFacePositions),
    fallback_used: fallback || "none",
  };
}

export function logCameraRenderFallback(fields, logger = console.warn) {
  const payload = cameraRenderFallbackPayload(fields);
  logger(`[CAMTRACE] ${JSON.stringify(payload)}`);
  return payload;
}
