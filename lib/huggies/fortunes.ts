export type FortuneId =
  | "hau_an"
  | "ngu_ngoan"
  | "nang_dong"
  | "may_man"
  | "dang_yeu";

export type FortuneCard = {
  id: FortuneId;
  label: string;
  blessing: string;
  imageUrl?: string | null;
};

export const FORTUNES: FortuneCard[] = [
  { id: "hau_an", label: "Quẻ BÉ HÁU ĂN", blessing: "Bé năm mới ăn ngoan, chóng lớn ạ!" },
  {
    id: "ngu_ngoan",
    label: "Quẻ BÉ NGỦ NGOAN",
    blessing: "Bé ngủ sâu giấc, ba mẹ cũng được nghỉ ngơi.",
  },
  {
    id: "nang_dong",
    label: "Quẻ BÉ NĂNG ĐỘNG",
    blessing: "Bé chân cứng đá mềm, khám phá mọi nơi!",
  },
  { id: "may_man", label: "Quẻ BÉ MAY MẮN", blessing: "Quẻ may mắn theo bé suốt năm mới." },
  { id: "dang_yeu", label: "Quẻ BÉ ĐÁNG YÊU", blessing: "Nụ cười bé làm ấm cả nhà." },
];

export const FORTUNE_IDS: FortuneId[] = FORTUNES.map((f) => f.id);

export function fortuneById(id: FortuneId): FortuneCard {
  return FORTUNES.find((f) => f.id === id) ?? FORTUNES[0];
}