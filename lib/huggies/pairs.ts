/**
 * Demo photo ↔ result video. One row is one pair.
 * The camera step picks a row for the chosen gender; settle plays that row's video.
 * To add a pair: add a row here. Nothing else to wire.
 */
const CDN = "https://cdn.tmrw.com.sg/tmrw-vn/demo/chat";
export type DemoPair = {
  id: string;
  photo: string;
  video: string;
};

export const DEMO_PAIRS: Record<"boy" | "girl", DemoPair[]> = {
  boy: [
    { id: "boy-1", photo: `${CDN}/1y-blue-bear.jpg`, video: `${CDN}/1y-blue-bear.mp4` },
    { id: "boy-2", photo: `${CDN}/1y-blue-cola.jpg`, video: `${CDN}/1y-blue-cola.mp4` },
  ],
  girl: [
    { id: "girl-1", photo: `${CDN}/1y-red-balloon.jpg`, video: `${CDN}/1y-red-balloon.mp4` },
    { id: "girl-2", photo: `${CDN}/1y-red-lion.jpg`, video: `${CDN}/1y-red-lion.mp4` },
    { id: "girl-3", photo: `${CDN}/8th-yellow-girl.jpg`, video: `${CDN}/8th-yellow-girl.mp4` },
  ],
};

export function pairById(
  id: string,
): (DemoPair & { gender: "boy" | "girl" }) | null {
  for (const gender of ["boy", "girl"] as const) {
    const hit = DEMO_PAIRS[gender].find((pair) => pair.id === id);
    if (hit) return { ...hit, gender };
  }
  return null;
}

/** `roll` is 0..1 so tests can pin the row. */
export function pickDemoPair(gender: "boy" | "girl", roll = Math.random()): DemoPair {
  const list = DEMO_PAIRS[gender];
  const index = Math.min(list.length - 1, Math.max(0, Math.floor(roll * list.length)));
  return list[index];
}
