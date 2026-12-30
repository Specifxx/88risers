"use client";

import { useState, useTransition } from "react";
import type { TextReport } from "@/lib/sms";
import { textRegistrations } from "./actions";

export interface SmsPerson {
  id: number;
  name: string;
  phone: string;
  tag: string;
}

/** Pick people, write a text, send it from the club number. */
export function SmsComposer({ k, people, initial, footer, max, ready }: { k: string; people: SmsPerson[]; initial: number[]; footer: string; max: number; ready: boolean }) {
  const [picked, setPicked] = useState(() => new Set(initial));
  const [text, setText] = useState("");
  const [report, setReport] = useState<TextReport | null>(null);
  const [pending, start] = useTransition();
  const ids = people.filter((p) => picked.has(p.id)).map((p) => p.id);

  const send = () => {
    if (!confirm(`Send this text to ${ids.length} ${ids.length === 1 ? "person" : "people"}?\n\n${text.trim()}${footer}`)) return;
    start(async () => {
      let r: TextReport;
      try {
        r = await textRegistrations(k, ids, text);
      } catch {
        r = { sent: 0, problems: [], retry: [], error: "Lost contact with the site, so some texts may have gone out. Refresh the page and check the history below. Sending the same message again skips anyone it may have reached." };
      }
      start(() => {
        setReport(r);
        // leave only the people who definitely weren't texted, with the message still there
        setPicked(new Set(r.retry));
        if (!r.retry.length && !r.error) setText("");
      });
    });
  };

  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div role="status">
        {report?.error ? <div className="flash bad">{report.error}</div> : null}
        {report?.sent ? <div className="flash ok">Handed {report.sent} {report.sent === 1 ? "text" : "texts"} to Twilio for delivery.</div> : null}
        {report?.problems.length ? (
          <div className="flash bad">
            <b>Not confirmed for {report.problems.length}:</b>
            <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13 }}>
              {report.problems.map((p) => (
                <li key={p.id}>{p.name}: {p.error}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="sms-text">
          Message <em>{text.trim().length + footer.length} characters</em>
        </label>
        <textarea id="sms-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={max} required disabled={pending} placeholder="Next meet is Sunday 2pm at Rhodes. See you there!" />
        <p className="field-hint">
          Ends with “{footer.trim()}”. Over 160 characters, or 70 with emoji, each text is charged as more than one.
        </p>
      </div>
      <div className="btn-row" style={{ marginBottom: 14 }}>
        <button type="button" className="btn btn-sm" disabled={pending} onClick={() => setPicked(new Set(people.map((p) => p.id)))}>
          Select all {people.length}
        </button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => setPicked(new Set())}>
          Clear
        </button>
      </div>
      <fieldset className="sms-people" disabled={pending}>
        <legend className="sr-only">Who to text</legend>
        {people.map((p) => (
          <label className="check" key={p.id}>
            <input
              type="checkbox"
              checked={picked.has(p.id)}
              onChange={(e) => {
                const next = new Set(picked);
                if (e.target.checked) next.add(p.id);
                else next.delete(p.id);
                setPicked(next);
              }}
            />
            <span>
              <b>{p.name}</b> · {p.tag}
              <br />
              {p.phone}
            </span>
          </label>
        ))}
      </fieldset>
      <button className="btn btn-primary" disabled={!ready || pending || !ids.length || !text.trim()}>
        {pending ? "Sending…" : `Send to ${ids.length}`}
      </button>
    </form>
  );
}
