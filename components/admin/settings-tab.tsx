"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { PromoCode } from "@/types/admin";
import { adminApi, can, today, when, type Page, type StaffUser } from "./admin-api";

export function SettingsTab({ user }: { user: StaffUser }) {
  const [pickupInfo, setPickupInfo] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const editable = can(user, "sales.change_shopsettings");

  const viewable = can(user, "sales.view_shopsettings");
  useEffect(() => {
    if (!viewable) return;
    adminApi<{ pickup_info: string }>("settings/").then((data) => { setPickupInfo(data.pickup_info); setLoaded(true); }).catch((failure) => setError(failure.message));
  }, [viewable]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage(""); setError("");
    try { await adminApi("settings/", { method: "PATCH", body: { pickup_info: pickupInfo } }); setMessage("Saved. New texts and emails use it straight away."); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Couldn’t save."); }
  }

  return <div className="admin-stack">
    {viewable && <form className="admin-card admin-form" onSubmit={save}>
      <h3>Pickup details</h3>
      <p className="admin-muted">Where and when buyers collect. It goes into the “ready for pickup” text and the confirmation email. Keep it short: texts allow about 300 characters in total.</p>
      <label>Pickup details<textarea rows={3} maxLength={220} value={pickupInfo} disabled={!loaded || !editable} onChange={(event) => setPickupInfo(event.target.value)} placeholder="e.g. CSS office, Science block, Mon–Fri 2–5pm" /></label>
      <p className="admin-muted">{pickupInfo.length}/220</p>
      {editable && <button type="submit" className="admin-button" disabled={!loaded}>Save</button>}
      <p className="admin-ok" role="status">{message}</p>
      <p className="admin-error" role="alert">{error}</p>
    </form>}
    <Codes user={user} />
    {can(user, "sales.export_order") && <Backup />}
    <section className="admin-card">
      <h3>More settings</h3>
      <p className="admin-muted">Products, prices, sizes, colourways, back designs and bundles are managed in the Django admin. The desk QR code is on the Pickup desk tab.</p>
    </section>
  </div>;
}

/** The codes the old store kept in Settings, and where each one lives now. */
function Codes({ user }: { user: StaffUser }) {
  const [codes, setCodes] = useState<PromoCode[] | null>(null);
  useEffect(() => {
    if (!can(user, "sales.view_promocode")) return;
    adminApi<Page<PromoCode>>("promo-codes/?page_size=200").then((page) => setCodes(page.results)).catch(() => setCodes([]));
  }, [user]);
  const bundle = codes?.filter((code) => code.kind === "BUNDLE") ?? [];
  return <section className="admin-card">
    <h3>Codes</h3>
    <dl className="admin-defs">
      <dt>Bundle code</dt>
      <dd>{codes === null ? "—" : bundle.length ? bundle.map((code) => <span key={code.id}><strong>{code.code}</strong> {code.is_active ? "(on)" : "(switched off)"} </span>) : "None yet."} <small>Lowers bundles to their promo price at checkout and at the desk. Create or switch codes off in Books → Promo codes.</small></dd>
      <dt>Exec pack code</dt>
      <dd>Not needed any more. <small>Exec packs (Root Access, Full Stack) aren’t sold on the website: they’re recorded at the desk on the New sale tab, so no secret shop link is handed out.</small></dd>
      <dt>Desk-helper code</dt>
      <dd>Replaced by accounts. <small>Helpers sign in with their own account with the Sales Desk role (set up in the Django admin), so every sale and hand-over shows who did it. Take the role away to stop someone’s access.</small></dd>
      <dt>Pickup desk code</dt>
      <dd>Made fresh every day. <small>See the Pickup desk tab (QR, full screen, print, new code).</small></dd>
    </dl>
  </section>;
}

type BackupInfo = { last_backup_at: string | null };

/** Everything (orders, books, codes, settings) as one JSON file, as the old store's backup. */
function Backup() {
  const [last, setLast] = useState<string | null | undefined>(undefined);
  const [now] = useState(() => new Date().getTime());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { adminApi<BackupInfo>("backup/?info=1").then((r) => setLast(r.last_backup_at)).catch(() => setLast(null)); }, []);
  async function download() {
    setBusy(true); setError("");
    try {
      const data = await adminApi("backup/");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
      const link = Object.assign(document.createElement("a"), { href: url, download: `css-merch-backup-${today()}.json` });
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setLast(new Date().toISOString());
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Couldn’t make the backup."); }
    finally { setBusy(false); }
  }
  const stale = last === null || (last && now - Date.parse(last) > 24 * 3600 * 1000);
  return <section className="admin-card">
    <h3>Backup</h3>
    <p className="admin-muted">Every order with its pieces, the books, promo codes and settings in one file (ID photos are left out). Keep a copy somewhere safe.</p>
    {last !== undefined && <p className={stale ? "admin-flag admin-flag--bad" : "admin-muted"}>{last ? `Last backup: ${when(last)}.` : "No backup downloaded yet."}{stale ? " It’s been more than a day: download one now." : ""}</p>}
    <div className="admin-actions"><button type="button" className="admin-button" disabled={busy} onClick={() => void download()}>{busy ? "Preparing…" : "Download full backup (JSON)"}</button></div>
    <p className="admin-error" role="alert">{error}</p>
  </section>;
}
