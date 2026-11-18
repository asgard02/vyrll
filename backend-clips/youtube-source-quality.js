/** YouTube source quality is independent of the plan's export dimensions. */
export function youtubeSourceQualityPolicy(planTier) {
  return {
    paid: String(planTier).toLowerCase() === "paid",
    requestedHeight: 1080,
    floor: 720,
    label: "youtube-720p-min-1080p-preferred",
  };
}

export function sourceResolutionMeetsPolicy(height, policy) {
  return Number.isFinite(Number(height)) && Number(height) >= policy.floor;
}

/** Try 1080p first, including separate video/audio, before any 720p format. */
export function buildYoutubeFormatSelector() {
  return [1000, 720].flatMap((min) => {
    const band = `[height<=1080][height>=${min}]`;
    return [
      `bestvideo${band}[vcodec^=avc1]+bestaudio[ext=m4a]`,
      `bestvideo${band}+bestaudio`,
      `best${band}[ext=mp4]`,
      `best${band}`,
    ];
  }).join("/");
}
