import assert from "node:assert/strict";
import { test } from "node:test";
import { SMS_FOOTER, sendTexts, smsConfigured } from "./sms.ts";

test("texts everyone once and reports each outcome", async () => {
  assert.equal(smsConfigured(), false);
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_FROM: "+61400000000" });
  assert.equal(smsConfigured(), true);
  console.error = () => {};

  const calls = [];
  globalThis.fetch = async (_url, { body }) => {
    calls.push(body);
    const to = body.get("To");
    if (to === "+2") return Response.json({ code: 21610, message: "unsubscribed" }, { status: 400 });
    if (to === "+3") return Response.json({ code: 21614, message: "not a mobile" }, { status: 400 });
    if (to === "+4") throw new Error("timeout");
    if (to === "+5") return new Response("oops", { status: 503 });
    return Response.json({ sid: "SM1" }, { status: 201 });
  };
  const people = Array.from({ length: 23 }, (_, i) => ({ id: i + 1, phone: `+${i + 1}` }));
  const out = await sendTexts(people, "Meet Sunday");

  assert.deepEqual(calls.map((c) => c.get("To")), people.map((p) => p.phone));
  assert.equal(calls[0].get("Body"), "Meet Sunday" + SMS_FOOTER);
  assert.equal(calls[0].get("From"), "+61400000000");
  assert.deepEqual(out.slice(0, 5).map((r) => r.status), ["sent", "stopped", "failed", "unsure", "unsure"]);
  assert.equal(out.filter((r) => r.status === "sent").length, 19);
});
