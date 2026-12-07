"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { signWaiver, type WaiverState } from "@/app/(site)/waiver/actions";
import { ageOn } from "@/lib/waiver";
import { Check } from "./Icons";

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** Finger/mouse signature box. Keeps the drawing as a PNG data URL in a hidden input. */
function SignaturePad({ onChange }: { onChange: (png: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const strokes = useRef(0);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = canvas.current!;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111";
  }, []);

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    canvas.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = canvas.current!.getContext("2d")!;
    const [x, y] = pos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = canvas.current!.getContext("2d")!;
    const [x, y] = pos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    strokes.current++;
    setEmpty(false);
    onChange(canvas.current!.toDataURL("image/png"));
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    strokes.current = 0;
    setEmpty(true);
    onChange("");
  };

  return (
    <div className="sig-wrap">
      <canvas
        ref={canvas}
        className="sig-pad"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={up}
        aria-label="Signature box: sign with your finger or mouse"
      />
      {empty ? <span className="sig-hint">Sign here</span> : null}
      <button type="button" className="btn btn-sm btn-ghost sig-clear" onClick={clear} disabled={empty}>
        Clear
      </button>
    </div>
  );
}

export function WaiverForm() {
  const [state, action, pending] = useActionState<WaiverState, FormData>(signWaiver, { status: "idle" });
  const [sig, setSig] = useState("");
  const [dob, setDob] = useState("");
  const age = dob ? ageOn(dob) : null;
  const minor = age !== null && age < 18;
  const err = state.status === "error" ? state : null;
  const bad = (f: string) => (err?.field === f ? true : undefined);
  const msg = (f: string) => (err?.field === f ? <p className="field-error">{err.message}</p> : null);

  // Submit manually (not via the form's action prop) so React doesn't reset the
  // fields when the server sends back a validation error.
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  }

  useEffect(() => {
    if (state.status !== "idle") window.scrollTo({ top: state.status === "ok" ? 0 : window.scrollY, behavior: "smooth" });
  }, [state]);

  if (state.status === "ok") {
    return (
      <div className="form-card waiver-done" aria-live="polite">
        <div className="success">
          <div className="tick">
            <Check />
          </div>
          <h3>Waiver signed</h3>
          <p className="waiver-done-name">{state.name}</p>
          <p className="muted">{fmt(state.signedAt)}</p>
          {state.minor ? <p className="muted">Signed by a parent or guardian.</p> : null}
          <p>Show this screen to an organiser at the table. You only need to sign once.</p>
        </div>
      </div>
    );
  }

  return (
    <form method="post" onSubmit={submit} className="form-card waiver-form" noValidate>
      <div className="hp" aria-hidden>
        <label>
          Company <input name="company" type="text" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="field" data-invalid={bad("name")}>
        <label htmlFor="w-name">Full name</label>
        <input id="w-name" name="name" type="text" autoComplete="name" required />
        {msg("name")}
      </div>
      <div className="field" data-invalid={bad("phone")}>
        <label htmlFor="w-phone">Mobile</label>
        <input id="w-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0412 345 678" required />
        {msg("phone")}
      </div>
      <div className="field" data-invalid={bad("dob")}>
        <label htmlFor="w-dob">Date of birth</label>
        <input id="w-dob" name="dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} required />
        {msg("dob")}
      </div>
      {minor ? (
        <div className="field waiver-minor" data-invalid={bad("guardian_name")}>
          <label htmlFor="w-guardian">Parent or guardian&apos;s full name</label>
          <input id="w-guardian" name="guardian_name" type="text" required />
          <p className="field-hint">You&apos;re under 18, so a parent or guardian must read this and sign below on your behalf.</p>
          {msg("guardian_name")}
        </div>
      ) : null}
      <div className="waiver-row">
        <div className="field" data-invalid={bad("emergency_name")}>
          <label htmlFor="w-ename">Emergency contact</label>
          <input id="w-ename" name="emergency_name" type="text" placeholder="Name" required />
          {msg("emergency_name")}
        </div>
        <div className="field" data-invalid={bad("emergency_phone")}>
          <label htmlFor="w-ephone">Their phone</label>
          <input id="w-ephone" name="emergency_phone" type="tel" inputMode="tel" placeholder="0412 345 678" required />
          {msg("emergency_phone")}
        </div>
      </div>
      <div className="field">
        <label htmlFor="w-med">
          Injuries or medical conditions we should know about <em>optional</em>
        </label>
        <textarea id="w-med" name="medical" rows={2} maxLength={500} placeholder="e.g. old elbow injury, asthma" />
      </div>

      <label className="check">
        <input type="checkbox" name="agree" />
        <span>I have read this document and understand it. I understand that by signing this release, I voluntarily surrender certain legal rights.</span>
      </label>
      <label className="check">
        <input type="checkbox" name="health" />
        <span>I certify that I am in good health and understand that in arm wrestling, as in other sports, there is a risk of injury.</span>
      </label>
      {msg("agree")}

      <div className="field" data-invalid={bad("signature")}>
        <span className="label">{minor ? "Parent or guardian's signature" : "Signature"}</span>
        <SignaturePad onChange={setSig} />
        <input type="hidden" name="signature" value={sig} />
        {msg("signature")}
      </div>
      {err && !err.field ? <p className="field-error">{err.message}</p> : null}
      <button className="btn btn-primary submit" type="submit" disabled={pending}>
        {pending ? "Saving…" : "Sign waiver"}
      </button>
    </form>
  );
}
