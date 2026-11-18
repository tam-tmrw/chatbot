import {
  DetectFacesCommand,
  DetectLabelsCommand,
  DetectModerationLabelsCommand,
  RekognitionClient,
} from "@aws-sdk/client-rekognition";
import type { CatFacts } from "@/lib/sliverspoon/types";

type Sender = Pick<RekognitionClient, "send">;

export function defaultRekognitionClient(): RekognitionClient {
  return new RekognitionClient({ region: process.env.AWS_REGION });
}

type Label = {
  Name?: string;
  Confidence?: number;
  Instances?: Array<{ BoundingBox?: { Width?: number; Height?: number } }>;
};

export async function detectCatFacts(
  bytes: Uint8Array,
  client: Sender = defaultRekognitionClient(),
): Promise<CatFacts> {
  const labels = (await client.send(
    new DetectLabelsCommand({ Image: { Bytes: bytes }, MaxLabels: 20 }),
  )) as { Labels?: Label[] };
  const faces = (await client.send(
    new DetectFacesCommand({ Image: { Bytes: bytes } }),
  )) as { FaceDetails?: unknown[] };
  const mod = (await client.send(
    new DetectModerationLabelsCommand({ Image: { Bytes: bytes } }),
  )) as { ModerationLabels?: Array<{ Confidence?: number }> };
  const cat = (labels.Labels ?? []).find((label) => label.Name === "Cat");
  const instances = cat?.Instances ?? [];
  // ponytail: a Cat label with no instance box counts as one cat filling the frame. Upgrade path is requiring a box.
  const catCount = cat ? (instances.length > 0 ? instances.length : 1) : 0;
  let boxArea = cat && instances.length === 0 ? 1 : 0;
  for (const inst of instances) {
    const w = inst.BoundingBox?.Width ?? 0;
    const h = inst.BoundingBox?.Height ?? 0;
    boxArea = Math.max(boxArea, w * h);
  }
  return {
    catCount,
    catConfidence: cat?.Confidence ?? 0,
    boxArea,
    faceCount: faces.FaceDetails?.length ?? 0,
    nsfw: (mod.ModerationLabels ?? []).some((label) => (label.Confidence ?? 0) >= 50),
    sharpness: 0,
    brightness: 0,
  };
}