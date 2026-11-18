import type { Button, Fields, QcReason, Q1, Q2, Q3, Session } from "@/lib/sliverspoon/types";

const PERSONALITY: Record<Q1, string> = {
  easy: "Easygoing Diner",
  selective: "Selective Foodie",
  picky: "Ultimate Food Critic",
};

const DISH: Record<Q2, string> = {
  chicken: "Freeze-Dried Chicken",
  salmon: "Freeze-Dried Salmon",
};

const DESCRIPTION: Record<Q3, string> = {
  hungry: "Finishes in seconds",
  grazer: "Little bites all day",
  slow: "Takes time with every bite",
};

const SETTING: Record<Q1, string> = {
  easy: "Cozy countryside",
  selective: "Chic French bistro",
  picky: "Luxury fine dining",
};

const QC_LINE: Record<QcReason, string> = {
  bad_type: "Please send a JPG or PNG.",
  too_large: "That photo is too large. Please send one under 5 MB.",
  no_cat: "I need a clear photo of one cat.",
  multi_cat: "Please send a photo with just one cat.",
  human_face: "Please send a photo with no person's face.",
  nsfw: "Please send a different photo.",
  cat_too_small: "The cat needs to be larger in the frame.",
  blurry: "That photo is too blurry for a video frame.",
  too_dark: "That photo is too dark. Try a brighter one.",
  aws_error: "I couldn't check that photo. Please try another.",
};

export function qcLine(reason: QcReason): string {
  return QC_LINE[reason];
}

export function dishLabel(q2: Q2): string {
  return DISH[q2];
}

export function cardText(fields: Fields): string {
  if (!fields.catName || !fields.q1 || !fields.q2 || !fields.q3) return "";
  return [
    `Tonight's guest: ${fields.catName}`,
    `Personality: ${PERSONALITY[fields.q1]}`,
    `Signature dish: ${DISH[fields.q2]}`,
    DESCRIPTION[fields.q3],
    `Setting: ${SETTING[fields.q1]}`,
  ].join("\n");
}

const BACK: Button = { id: "back", label: "Back" };

export function promptFor(session: Session): { text: string; buttons: Button[] } {
  switch (session.step) {
    case "welcome":
      return {
        text: "AI Chef's Table\nA personal menu for your cat.",
        buttons: [{ id: "start", label: "Start" }],
      };
    case "name":
      return { text: "What is your cat's name?", buttons: [] };
    case "consent":
      return {
        text: "May we use this photo on the menu card?",
        buttons: [
          { id: "consent_yes", label: "I agree" },
          { id: "consent_no", label: "No thanks" },
        ],
      };
    case "photo":
      return { text: "Upload a clear photo of one cat. JPG or PNG.", buttons: [] };
    case "q1":
      return {
        text: "How picky is your cat?",
        buttons: [
          { id: "q1_easy", label: "Easy to please" },
          { id: "q1_selective", label: "A little selective" },
          { id: "q1_picky", label: "Very picky" },
          BACK,
        ],
      };
    case "q2":
      return {
        text: "Favourite protein?",
        buttons: [
          { id: "q2_chicken", label: "Chicken" },
          { id: "q2_salmon", label: "Salmon" },
          BACK,
        ],
      };
    case "q3":
      return {
        text: "How does your cat eat?",
        buttons: [
          { id: "q3_hungry", label: "The Hungry One" },
          { id: "q3_grazer", label: "Casual Grazer" },
          { id: "q3_slow", label: "Slow Diner" },
          BACK,
        ],
      };
    case "voucher":
      return {
        text: "Leave a phone number or email, then tap I agree, to see a trial-pack code. We do not save it.",
        buttons: [
          { id: "voucher_yes", label: "I agree" },
          { id: "restart", label: "Try another cat" },
        ],
      };
    case "end":
      return { text: "No problem. We won't use a photo.", buttons: [] };
    case "done":
      return { text: "Here's a demo trial code: DEMO-CHEF", buttons: [{ id: "restart", label: "Try another cat" }] };
    default:
      return { text: cardText(session.fields), buttons: [] };
  }
}