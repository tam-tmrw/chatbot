import { describe, expect, it } from "vitest";
import { FORTUNE_IDS, FORTUNES, fortuneById } from "@/lib/huggies/fortunes";

describe("fortunes catalog", () => {
  it("has exactly five locked labels", () => {
    expect(FORTUNE_IDS).toHaveLength(5);
    expect(FORTUNES.map((f) => f.label)).toEqual([
      "Quẻ BÉ HÁU ĂN",
      "Quẻ BÉ NGỦ NGOAN",
      "Quẻ BÉ NĂNG ĐỘNG",
      "Quẻ BÉ MAY MẮN",
      "Quẻ BÉ ĐÁNG YÊU",
    ]);
    expect(fortuneById("may_man").id).toBe("may_man");
  });
});