export type StepId =
  | "welcome"
  | "name"
  | "consent"
  | "photo"
  | "q1"
  | "q2"
  | "q3"
  | "rendering"
  | "video"
  | "voucher"
  | "done"
  | "end";

export type Q1 = "easy" | "selective" | "picky";
export type Q2 = "chicken" | "salmon";
export type Q3 = "hungry" | "grazer" | "slow";

export type Fields = {
  catName: string | null;
  photoBase64: string | null;
  photoMime: string | null;
  q1: Q1 | null;
  q2: Q2 | null;
  q3: Q3 | null;
  contact: string | null;
  videoUrl: string | null;
};

export type Session = {
  id: string;
  step: StepId;
  readyAt: number | null;
  fields: Fields;
};

export type Button = { id: string; label: string; href?: string };

export type QcReason =
  | "bad_type"
  | "too_large"
  | "no_cat"
  | "multi_cat"
  | "human_face"
  | "nsfw"
  | "cat_too_small"
  | "blurry"
  | "too_dark"
  | "aws_error";

export type QcOutcome =
  | { ok: true }
  | { ok: false; reason: QcReason }
  | { awsError: true };

export type TurnInput = {
  type: "text" | "button" | "image";
  text?: string;
  buttonId?: string;
  qc?: QcOutcome;
  imageBase64?: string;
  mime?: string;
};

export type TurnResult = {
  session: Session;
  messages: string[];
  buttons: Button[];
  photoUrl: string | null;
  packshotUrl: string | null;
  videoUrl: string | null;
  restart: boolean;
};

export type CatFacts = {
  catCount: number;
  catConfidence: number;
  boxArea: number;
  faceCount: number;
  nsfw: boolean;
  sharpness: number;
  brightness: number;
};