import type { MachineDeps } from "@/lib/sliverspoon/machine";

function read(name: string): string {
  return process.env[name] ?? "";
}

export function rekognitionSoft(): boolean {
  return read("SLIVERSPOON_REKOGNITION_SOFT") !== "0";
}

export function sliverSpoonDeps(): MachineDeps {
  const videoUrls = read("SLIVERSPOON_VIDEO_URLS")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  return {
    now: () => Date.now(),
    delayMs: Number(read("SLIVERSPOON_DELAY_MS") || 4000),
    videoUrls,
    pickVideo: (urls) => urls[Math.floor(Math.random() * urls.length)] ?? "",
    packshotChicken: read("SLIVERSPOON_PACKSHOT_CHICKEN") || null,
    packshotSalmon: read("SLIVERSPOON_PACKSHOT_SALMON") || null,
  };
}