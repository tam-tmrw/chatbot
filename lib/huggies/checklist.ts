import { foldVn } from "@/lib/conversation/flow";
import type { Fields } from "@/lib/huggies/types";

export type TextFieldKey = "consent" | "babyName" | "phone" | "gender";

const GENDER_LABEL = { boy: "Bé trai", girl: "Bé gái", unspecified: "Không nêu" } as const;

export function consentPrompt(termsUrl: string): string {
  const url = termsUrl.trim() || "#";
  return [
    "📄 Trước khi bắt đầu, mình cần ba mẹ đồng ý Điều khoản sử dụng ảnh để tạo video nhé (ảnh chỉ dùng cho mục đích này). SĐT sẽ dùng để liên hệ gửi ưu đãi dùng thử theo điều khoản.",
    `🔗 Điều khoản: ${url}`,
    "✅ Ba mẹ trả lời “đồng ý” để tiếp tục, hoặc “không đồng ý” nếu muốn dừng ạ.",
  ].join("\n");
}

export function looksLikeTermsAsk(text: string): boolean {
  const t = foldVn(text);
  if (/\b(dong y|khong dong y)\b/.test(t) && !/dieu khoan|link|url|xem/.test(t)) {
    return false;
  }
  return /dieu khoan|link dieu khoan|xem dieu khoan|\blink\b|\burl\b|cho xem/.test(t);
}

/** Off-script clarification — re-explain current step instead of "chưa nghe rõ". */
export function looksLikeConfused(text: string): boolean {
  const t = foldVn(text).trim();
  if (!t) return false;
  if (/\b(dong y|khong dong y|bat dau|oke|ok)\b/.test(t) && t.length < 12) return false;
  return (
    /chua hieu|khong hieu|khong ro|la gi vay|la gi the|cai nay la gi|sao vay|the nao|giai thich|noi lai|lam sao|y gi|nghia la gi|\?\s*$/.test(
      t,
    ) || t === "?"
  );
}

/** Re-state what the guide still needs — never "chưa nghe rõ". */
export function guideReprompt(fields: Fields, termsUrl: string): string {
  return `😊 Không sao ạ, mình nhắc lại bước đang cần nhé:\n${firstMissingHint(fields, { termsUrl })}`;
}

export function confirmSummary(fields: Fields): string {
  return [
    "✨ Mình tóm tắt lại cho ba mẹ kiểm tra nhé:",
    `👶 Tên: ${fields.babyName ?? ""}`,
    `📱 SĐT: ${fields.phone ?? ""}`,
    `🚻 Giới tính: ${fields.gender ? GENDER_LABEL[fields.gender] : ""}`,
    `📷 Ảnh: ${fields.photoOk ? "đã nhận" : "chưa có"}`,
    "",
    "✅ Ổn rồi thì trả lời “xác nhận” (hoặc “ok”) để mình tạo video nhé!",
  ].join("\n");
}

export const PHOTO_ASK =
  "📷 Thông tin đủ rồi ạ! Ba mẹ bấm nút camera bên dưới để gửi 1 ảnh mặt bé rõ, nhìn thẳng, đủ sáng nhé.";

const HINTS: Record<Exclude<TextFieldKey, "consent">, string> = {
  babyName: "👶 Ba mẹ cho Huggies hỏi bé nhà mình tên gì ạ? Ví dụ: Bin, Minh Anh.",
  phone:
    "📱 Ba mẹ cho mình số điện thoại (SĐT) để liên hệ nhé — ví dụ 0901234567 hoặc +84901234567.",
  gender: "🚻 Bé nhà mình là bé trai hay bé gái ạ?",
};

export function missingTextKeys(fields: Fields): TextFieldKey[] {
  const missing: TextFieldKey[] = [];
  if (!fields.consent) missing.push("consent");
  if (!fields.babyName) missing.push("babyName");
  if (!fields.phone) missing.push("phone");
  if (!fields.gender) missing.push("gender");
  return missing;
}

export function textFieldsComplete(fields: Fields): boolean {
  return missingTextKeys(fields).length === 0;
}

export function firstMissingHint(
  fields: Fields,
  opts?: { termsUrl?: string },
): string {
  const key = missingTextKeys(fields)[0];
  if (!key) return fields.photoOk ? confirmSummary(fields) : PHOTO_ASK;
  if (key === "consent") return consentPrompt(opts?.termsUrl ?? "#");
  return HINTS[key];
}