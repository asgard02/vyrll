import type { PendingClipUpload } from "@/lib/pending-clip-url";

/** Reads the duration from the selected file on this device. */
export function readLocalVideoDuration(file: File, onDuration: (seconds: number | null) => void): () => void {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  let active = true;

  const cleanup = () => {
    if (!active) return;
    active = false;
    window.clearTimeout(timeout);
    video.removeEventListener("loadedmetadata", onMetadata);
    video.removeEventListener("error", onError);
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  };
  const finish = (seconds: number | null) => {
    if (!active) return;
    cleanup();
    onDuration(seconds);
  };
  const onMetadata = () => {
    const seconds = video.duration;
    finish(Number.isFinite(seconds) && seconds > 0 ? seconds : null);
  };
  const onError = () => finish(null);
  const timeout = window.setTimeout(onError, 5000);

  video.preload = "metadata";
  video.addEventListener("loadedmetadata", onMetadata);
  video.addEventListener("error", onError);
  video.src = url;
  return cleanup;
}

export class ClipUploadError extends Error {}

function putFileToR2(
  url: string,
  file: File,
  contentType: string,
  onProgress: (percent: number) => void
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(true);
      else reject(new ClipUploadError());
    };
    xhr.onerror = () => resolve(false); // CORS or network failure: fall back to the proxy.
    xhr.onabort = () => reject(new Error("Upload aborted"));
    xhr.send(file);
  });
}

async function readUploadResponse(response: Response, filename: string): Promise<PendingClipUpload> {
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.upload_id !== "string" || !data.upload_id ||
      typeof data.duration_seconds !== "number" || !Number.isFinite(data.duration_seconds) || data.duration_seconds <= 0) {
    throw new ClipUploadError(typeof data?.error === "string" ? data.error : undefined);
  }
  return { upload_id: data.upload_id, duration_seconds: data.duration_seconds, filename };
}

async function uploadViaProxy(file: File): Promise<PendingClipUpload> {
  const body = new FormData();
  body.append("video", file);
  const response = await fetch("/api/clips/upload", { method: "POST", body });
  return readUploadResponse(response, file.name);
}

export async function uploadClipFile(
  file: File,
  onProgress: (percent: number | null) => void
): Promise<PendingClipUpload> {
  const presignResponse = await fetch("/api/clips/upload/presign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size }),
  });
  const presign = await presignResponse.json().catch(() => null);
  if (!presignResponse.ok && presign?.direct === false) return uploadViaProxy(file);
  if (!presignResponse.ok || typeof presign?.upload_url !== "string" || !presign.upload_url ||
      typeof presign.upload_id !== "string" || !presign.upload_id) {
    throw new ClipUploadError(typeof presign?.error === "string" ? presign.error : undefined);
  }

  const sent = await putFileToR2(presign.upload_url, file, presign.content_type || file.type || "video/mp4", onProgress);
  if (!sent) {
    onProgress(null);
    return uploadViaProxy(file);
  }

  const completeResponse = await fetch("/api/clips/upload/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ upload_id: presign.upload_id }),
  });
  return readUploadResponse(completeResponse, file.name);
}
