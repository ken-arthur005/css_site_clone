"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BulkOptions, BulkPreview, BulkResult, NotificationRow, PrintRun } from "@/types/admin";
import { adminApi, can, downloadCsv, today, when, type Page, type StaffUser } from "./admin-api";

/** Starting points for the usual messages (the old store's situations); staff edit them before sending. */
export const TEMPLATES: { name: string; audience: string; group: string; text: string }[] = [
  { name: "Receipt: Executives (paid)", audience: "paid", group: "exec", text: "CSS Merch receipt. Hi {name}, order {code}: {items}. {paid} Your tee comes first; your exec polo and ID card follow. We will text you when your order is ready for pickup. Details: {link}" },
  { name: "Receipt: Everyone else (paid)", audience: "paid", group: "public", text: "CSS Merch receipt. Hi {name}, order {code}: {items}. {paid} Thank you! We will text you when your order is ready for pickup. Details: {link}" },
  { name: "Receipt with what’s collected so far", audience: "confirmed", group: "", text: "CSS Merch receipt. Hi {name}, order {code}: {items}. {paid} Collected so far: {collected}. Details: {link}" },
  { name: "Executives: tee ready now, polo and ID later", audience: "owed_exec", group: "exec", text: "CSS Merch: Hi {name}, your CSS tee is ready to collect. Your exec polo and ID card are still being made; we'll text you as soon as they're ready. {pickup} Order {code}: {link}" },
  { name: "Executives: polo and ID card are ready", audience: "owed_exec", group: "exec", text: "CSS Merch: Hi {name}, your exec polo and ID card are ready! Still to collect: {owed}. {pickup} Bring your student ID and scan the QR at the desk." },
  { name: "Ready now: what’s back from the printer", audience: "ready_now", group: "", text: "CSS Merch: Hi {name}, your {ready} is ready to collect. {pickup} Bring your ID and scan the QR at the desk. Order {code}: {link}" },
  { name: "Being printed: everyone in a print batch", audience: "in_run", group: "", text: "CSS Merch: Hi {name}, your order {code} is being printed now. We'll text you as soon as it's ready to collect. Details: {link}" },
  { name: "Order ready: come and collect", audience: "owed", group: "public", text: "CSS Merch: Hi {name}, your order {code} is ready! To collect: {owed}. {pickup} Bring your student ID and scan the QR at the desk." },
  { name: "Reminder: still to collect", audience: "owed", group: "", text: "CSS Merch: Hi {name}, reminder: you still have {owed} to collect (order {code}). {pickup} Details: {link}" },
  { name: "Cash still due", audience: "cash_due", group: "exec", text: "CSS Merch: Hi {name}, order {code}: please bring {total} cash when you collect. {pickup}" },
  { name: "Write your own", audience: "confirmed", group: "", text: "CSS Merch: Hi {name}, " },
];

const newBatch = () => Math.random().toString(36).slice(2, 12);

function BulkTexts() {
  const [options, setOptions] = useState<BulkOptions | null>(null);
  const [runs, setRuns] = useState<PrintRun[]>([]);
  const [audience, setAudience] = useState(TEMPLATES[0].audience);
  const [group, setGroup] = useState(TEMPLATES[0].group);
  const [run, setRun] = useState("");
  const [template, setTemplate] = useState(TEMPLATES[0].text);
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [progress, setProgress] = useState<{ sent: number; failed: number; left: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // One batch id per message: a retry or double click never texts anyone twice.
  const batch = useRef(newBatch());

  useEffect(() => {
    adminApi<BulkOptions>("sms/bulk/").then(setOptions).catch((failure) => setError(failure.message));
    adminApi<PrintRun[]>("print-runs/").then(setRuns).catch(() => {});
  }, []);

  const body = useCallback(() => ({ audience, template, group, run: audience === "in_run" && run ? Number(run) : null }), [audience, template, group, run]);
  const changed = () => { setPreview(null); setProgress(null); batch.current = newBatch(); };

  async function check() {
    setBusy(true); setError("");
    try { setPreview(await adminApi<BulkPreview>("sms/bulk/", { method: "POST", body: { ...body(), preview: true } })); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Couldn’t preview."); }
    finally { setBusy(false); }
  }

  async function send() {
    if (!preview || !confirm(`Text ${preview.count} ${preview.count === 1 ? "person" : "people"}? About ${preview.total_parts} SMS parts.`)) return;
    setBusy(true); setError("");
    let total = { sent: 0, failed: 0, left: preview.count };
    try {
      for (let round = 0; round < 200; round++) {
        const result = await adminApi<BulkResult>("sms/bulk/", { method: "POST", body: { ...body(), batch: batch.current } });
        total = { sent: total.sent + result.sent, failed: total.failed + result.failed, left: result.left };
        setProgress(total);
        if (!result.left || (!result.sent && !result.failed && !result.skipped)) break;
      }
    } catch (failure) { setError(`${failure instanceof Error ? failure.message : "Sending stopped."} Press Send again to carry on: nobody gets it twice.`); }
    finally { setBusy(false); }
  }

  const placeholders = options ? Object.entries(options.placeholders) : [];
  return <section className="admin-card">
    <h3>Text a group of buyers</h3>
    {options && !options.enabled && <p className="admin-flag admin-flag--bad">Texts are switched off on the server (SMS_ENABLED). You can preview, but not send.</p>}
    <div className="admin-toolbar">
      <select value={audience} onChange={(event) => { setAudience(event.target.value); changed(); }} aria-label="Who">{options?.audiences.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
      <select value={group} onChange={(event) => { setGroup(event.target.value); changed(); }} aria-label="Group"><option value="">Everyone</option><option value="public">Everyone else</option><option value="exec">Executives</option></select>
      {audience === "in_run" && <select value={run} onChange={(event) => { setRun(event.target.value); changed(); }} aria-label="Print batch"><option value="">Pick a print batch</option>{runs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>}
    </div>
    <div className="admin-actions">{TEMPLATES.map((t) => <button key={t.name} type="button" className="admin-button admin-button--ghost" onClick={() => { setTemplate(t.text); setAudience(t.audience); setGroup(t.group); changed(); }}>{t.name}</button>)}</div>
    <label className="admin-form">Message<textarea rows={4} maxLength={options?.max_template ?? 480} value={template} onChange={(event) => { setTemplate(event.target.value); changed(); }} /></label>
    <p className="admin-muted">{template.length}/{options?.max_template ?? 480}. Fill-ins: {placeholders.map(([key, help], index) => <span key={key}>{index ? ", " : ""}<code title={help}>{`{${key}}`}</code></span>)}. Plain letters only: a cedi sign or emoji makes each text cost three times as much, so they’re removed.</p>
    <div className="admin-actions">
      <button type="button" className="admin-button admin-button--ghost" disabled={busy || !template.trim()} onClick={() => void check()}>Preview</button>
      <button type="button" className="admin-button" disabled={busy || !preview?.count || !options?.enabled || (progress?.left === 0)} onClick={() => void send()}>{busy && progress ? `Sending… ${progress.sent} sent` : "Send"}</button>
    </div>
    {preview && <div className="admin-stack">
      <div className="admin-totals"><div><span>People</span><strong>{preview.count}</strong></div><div><span>SMS parts each</span><strong>{preview.parts}{preview.max_parts > preview.parts ? `–${preview.max_parts}` : ""}</strong></div><div><span>SMS parts in all</span><strong>{preview.total_parts}</strong></div></div>
      {preview.sample && <p className="admin-flag">{preview.sample}<small className="admin-muted"> ({preview.chars} characters)</small></p>}
      {preview.count > 0 && <details><summary className="admin-link">Who gets it ({preview.count})</summary>
        <table className="admin-table"><thead><tr><th>Name</th><th>Phone</th><th>Order</th><th>Still to collect</th><th>Text</th></tr></thead>
          <tbody>{preview.people.map((p) => <tr key={p.code}><td>{p.name}<small>{p.group}</small></td><td><a href={`tel:${p.phone}`}>{p.phone}</a></td><td>{p.code}</td><td>{p.owed}</td><td><small>{p.text}</small></td></tr>)}</tbody></table>
        <button type="button" className="admin-button admin-button--ghost" onClick={() => downloadCsv(`css-texts-${today()}.csv`, ["Name", "Phone", "Order", "Group", "Still to collect", "Text"], preview.people.map((p) => [p.name, p.phone, p.code, p.group, p.owed, p.text]))}>Download list (CSV)</button>
      </details>}
    </div>}
    {progress && <p className={progress.failed ? "admin-error" : "admin-ok"} role="status">{progress.left ? `Sent ${progress.sent} so far; ${progress.left} left.` : `Done: ${progress.sent} sent${progress.failed ? `, ${progress.failed} failed (see the log below)` : ""}.`}</p>}
    <p className="admin-error" role="alert">{error}</p>
  </section>;
}

function MessageLog() {
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [failedOnly, setFailedOnly] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    adminApi<Page<NotificationRow>>(`notifications/?page_size=100${failedOnly ? "&ok=0" : ""}`).then((page) => { setRows(page.results); setError(""); }).catch((failure) => setError(failure.message));
  }, [failedOnly]);
  useEffect(() => { queueMicrotask(load); }, [load]);
  return <section className="admin-card">
    <h3>Message log</h3>
    <p className="admin-muted">Every text, email and push notification the shop tried to send, newest first.</p>
    <div className="admin-toolbar"><label className="admin-inline"><input type="checkbox" checked={failedOnly} onChange={(event) => setFailedOnly(event.target.checked)} /> Failed only</label><button type="button" className="admin-button admin-button--ghost" onClick={load}>Refresh</button></div>
    <table className="admin-table"><thead><tr><th>When</th><th>Order</th><th>What</th><th>To</th><th>Result</th></tr></thead>
      <tbody>{rows.length ? rows.map((r) => <tr key={r.id}><td>{when(r.created_at)}</td><td>{r.order ?? "—"}</td><td>{r.channel} · {r.kind}</td><td>{r.recipient}</td><td>{r.ok ? "Sent" : <span className="admin-error">{r.info || "Failed"}</span>}</td></tr>) : <tr><td colSpan={5} className="admin-muted">Nothing here.</td></tr>}</tbody></table>
    <p className="admin-error" role="alert">{error}</p>
  </section>;
}

type Overview = { enabled: boolean; sender: string; sent: number; failed: number; last_backup_at: string | null };

/** Is texting on, how many went out or failed, and a test text. */
function TextStatus({ user }: { user: StaffUser }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { adminApi<Overview>("sms/overview/").then(setOverview).catch((failure) => setNote(failure.message)); }, []);
  async function test() {
    setNote("Sending…");
    try { const r = await adminApi<{ ok: boolean; outcome: string }>("sms/test/", { method: "POST", body: { phone } }); setNote(r.ok ? "Sent. Check your phone." : `Not sent (${r.outcome.replace("_", " ")}).`); }
    catch (failure) { setNote(failure instanceof Error ? failure.message : "Couldn’t send."); }
  }
  return <section className="admin-card">
    <h3>Texts (SMS)</h3>
    {overview && <div className="admin-totals">
      <div data-tone={overview.enabled ? "good" : "bad"}><strong>{overview.enabled ? "On" : "Off"}</strong><span>Texting{overview.sender ? ` as ${overview.sender}` : ""}</span></div>
      <div><strong>{overview.sent}</strong><span>Sent</span></div>
      <div data-tone={overview.failed ? "bad" : undefined}><strong>{overview.failed}</strong><span>Failed</span></div>
    </div>}
    {can(user, "sales.bulk_sms_order") && <div className="admin-toolbar">
      <input type="tel" inputMode="tel" maxLength={16} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Your phone number" aria-label="Phone for a test text" />
      <button type="button" className="admin-button admin-button--ghost" disabled={!phone.trim()} onClick={() => void test()}>Send a test text</button>
    </div>}
    <p className="admin-muted" role="status">{note}</p>
  </section>;
}

export function TextsTab({ user }: { user: StaffUser }) {
  return <div className="admin-stack">
    {can(user, "sales.view_notificationlog") && <TextStatus user={user} />}
    {can(user, "sales.bulk_sms_order") && <BulkTexts />}
    {can(user, "sales.view_notificationlog") && <MessageLog />}
  </div>;
}
