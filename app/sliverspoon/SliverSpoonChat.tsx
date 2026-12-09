"use client";

import { useEffect, useRef, useState } from "react";

type Button = { id: string; label: string; href?: string };
type Bubble = {
  role: "assistant" | "user";
  text?: string;
  imageUrl?: string;
  videoUrl?: string;
};
type TurnBody = {
  sessionId: string;
  step: string;
  messages: string[];
  buttons: Button[];
  photoUrl: string | null;
  packshotUrl: string | null;
  videoUrl: string | null;
  restart: boolean;
};

export function SliverSpoonChat() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [step, setStep] = useState("welcome");
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [buttons, setButtons] = useState<Button[]>([]);
  const [text, setText] = useState("");
  const threadRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function pushAssistant(body: TurnBody) {
    setStep(body.step);
    setButtons(body.buttons ?? []);
    setBubbles((prev) => [
      ...prev,
      ...body.messages.filter(Boolean).map((line) => ({ role: "assistant" as const, text: line })),
      ...(body.packshotUrl ? [{ role: "assistant" as const, imageUrl: body.packshotUrl }] : []),
      ...(body.photoUrl ? [{ role: "assistant" as const, imageUrl: body.photoUrl }] : []),
      ...(body.videoUrl ? [{ role: "assistant" as const, videoUrl: body.videoUrl }] : []),
    ]);
  }

  async function post(payload: Record<string, unknown>) {
    const res = await fetch("/api/sliverspoon/message", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, ...payload }),
    });
    const body = (await res.json()) as TurnBody;
    if (body.restart) {
      setBubbles([]);
      setSessionId(body.sessionId);
    }
    pushAssistant(body);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/sliverspoon/session", { method: "POST", body: "{}" });
      const body = (await res.json()) as TurnBody;
      if (cancelled) return;
      setSessionId(body.sessionId);
      pushAssistant(body);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (step !== "rendering" || !sessionId) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/sliverspoon/job?sessionId=${sessionId}`);
      if (!res.ok) return;
      const body = (await res.json()) as TurnBody;
      if (body.messages.length === 0 && !body.videoUrl) return;
      pushAssistant(body);
    }, 1000);
    return () => clearInterval(timer);
  }, [step, sessionId]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [bubbles]);

  async function onFile(file: File) {
    const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
    const dataUrl = await fileToDataUrl(file);
    const imageBase64 = dataUrl.split(",")[1] ?? "";
    const sample = await sampleGrid(file);
    setBubbles((prev) => [...prev, { role: "user", imageUrl: dataUrl }]);
    await post({
      type: "image",
      mime,
      imageBase64,
      sampleBase64: sample.sampleBase64,
      sampleWidth: sample.sampleWidth,
      sampleHeight: sample.sampleHeight,
    });
  }

  return (
    <div className="chat-shell">
      <header className="chat-header">
        <h1>AI Chef&apos;s Table</h1>
      </header>
      <div className="chat-thread" ref={threadRef}>
        {bubbles.map((bubble, i) => (
          <div key={i} className={`bubble ${bubble.role}`}>
            {bubble.text ? <p style={{ whiteSpace: "pre-wrap" }}>{bubble.text}</p> : null}
            {bubble.imageUrl ? <img className="hg-thumb" alt="" src={bubble.imageUrl} /> : null}
            {bubble.videoUrl ? (
              <video className="hg-result-video" src={bubble.videoUrl} muted autoPlay playsInline controls />
            ) : null}
          </div>
        ))}
      </div>
      <div className="chat-composer">
        {buttons.map((button) =>
          button.href ? (
            <a key={button.id} className="hg-chip" href={button.href}>
              {button.label}
            </a>
          ) : (
            <button
              key={button.id}
              type="button"
              className="hg-chip"
              onClick={() => {
                setBubbles((prev) => [...prev, { role: "user", text: button.label }]);
                void post({ type: "button", buttonId: button.id });
              }}
            >
              {button.label}
            </button>
          ),
        )}
        {step === "photo" ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png"
              capture="environment"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onFile(file);
                e.target.value = "";
              }}
            />
            <button type="button" className="hg-chip hg-chip-primary" onClick={() => fileRef.current?.click()}>
              Upload photo
            </button>
          </>
        ) : null}
        {step === "name" || step === "voucher" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = text.trim();
              if (!value) return;
              setBubbles((prev) => [...prev, { role: "user", text: value }]);
              setText("");
              void post({ type: "text", text: value });
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} aria-label="Message" />
            <button type="submit">Send</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function sampleGrid(file: File): Promise<{
  sampleBase64: string;
  sampleWidth: number;
  sampleHeight: number;
}> {
  const bitmap = await createImageBitmap(file);
  const width = 32;
  const height = 32;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { sampleBase64: "", sampleWidth: 0, sampleHeight: 0 };
  ctx.drawImage(bitmap, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  let binary = "";
  for (let i = 0; i < data.length; i++) binary += String.fromCharCode(data[i]);
  return { sampleBase64: btoa(binary), sampleWidth: width, sampleHeight: height };
}