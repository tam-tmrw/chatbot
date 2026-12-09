import type { LlmProvider } from "@/lib/llm";
import type { Extracted, Session, StepId } from "@/lib/huggies/types";
import { parseBabyName, parsePhoneVn } from "@/lib/huggies/validate";

export type ExtractContext = {
  babyName?: string | null;
};

function systemFor(step: StepId, ctx: ExtractContext): string {
  return `Bạn là trợ lý Huggies, tiếng Việt thân thiện như chăm sóc khách trên chat.
Chỉ trả về ĐÚNG MỘT object JSON (không markdown).
Keys: babyName, phone, gender (boy|girl|null), confirm boolean, reply string|null.

Quy tắc chung:
- "reply" chỉ tiếng Việt, ngắn, ấm. CẤM tiếng Anh.
- Không suy giới tính từ ảnh.
- Chỉ điền field liên quan bước hiện tại (trừ khi user nêu rõ nhiều field trong một câu).
- Không lấy filler/từ chối ("không", "thôi", "sao", "test") làm tên.

Bước hiện tại: ${step}
Tên bé đã có: ${ctx.babyName ?? "(chưa có)"}

Riêng bước confirm:
- Đồng ý / ok / tạo đi → confirm=true.
- Muốn sửa → confirm=false, reply hỏi muốn sửa gì.

Nếu chưa rõ: để field null và reply gợi ý nhẹ kèm ví dụ.`;
}

/** Drop English LLM replies so the UI never shows them. */
export function sanitizeReply(reply: string | null | undefined): string | null {
  if (!reply?.trim()) return null;
  if (
    /please|provide|baby'?s?\s+name|can you|could you|i need|sorry,?\s+i|what is the/i.test(
      reply,
    )
  ) {
    return null;
  }
  return reply.trim();
}

export async function extractFields(
  llm: LlmProvider,
  step: StepId,
  text: string,
  timeoutMs = Number(process.env.HUGGIES_LLM_TIMEOUT_MS ?? 8000),
  ctx: ExtractContext = {},
): Promise<Extracted> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("LLM timeout")), timeoutMs);
  });
  try {
    const raw = await Promise.race([
      llm.chat([
        { role: "system", content: systemFor(step, ctx) },
        { role: "user", content: text },
      ]),
      timeout,
    ]);
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start === -1 || end === -1) throw new Error("invalid json");
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const out: Extracted = {};
    if (typeof parsed.babyName === "string") {
      const name = parseBabyName(parsed.babyName);
      if (name) out.babyName = name;
    }
    if (typeof parsed.phone === "string") {
      const phone = parsePhoneVn(parsed.phone);
      if (phone) out.phone = phone;
    }
    if (parsed.gender === "boy" || parsed.gender === "girl") {
      out.gender = parsed.gender;
    }
    if (parsed.confirm === true) out.confirm = true;
    if (typeof parsed.reply === "string") {
      const reply = sanitizeReply(parsed.reply);
      if (reply) out.reply = reply;
    }
    return out;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function extractContextFrom(session: Session): ExtractContext {
  return {
    babyName: session.fields.babyName,
  };
}