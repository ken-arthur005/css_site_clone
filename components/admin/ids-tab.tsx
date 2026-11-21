"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { adminApi, can, downloadCsv, today, type StaffUser } from "./admin-api";
import { type Row, STATUS_LABEL, committeeName } from "./board";
import { BoardHeader, useBoard, useFiltered } from "./board-context";

/* The exec ID cards, drawn exactly as the old store drew them (its idcard.js,
   copied to /admin-id/), from the photo and cut-out kept with the order. */

type Cut = { canvas: HTMLCanvasElement; fit: unknown };
type CssId = {
  ready: Promise<unknown>;
  flatFront: (o: { name?: string; committee?: string; role?: string; cut?: Cut | null }) => HTMLCanvasElement;
  makeCut: (photo: HTMLImageElement, mask: HTMLImageElement, fit: unknown) => Cut;
  cutoutBlob: (cut: Cut) => Promise<Blob>;
  removeBackground: (photo: HTMLImageElement) => Promise<{ mask: string; fit: unknown }>;
};
type Files = { card: Blob; cutout: Blob | null; photo: Blob | null; url: string };
declare global { interface Window { CSSID?: CssId; JSZip?: new () => { folder: (n: string) => { file: (n: string, b: Blob) => void }; file: (n: string, b: string) => void; generateAsync: (o: { type: "blob" }) => Promise<Blob> } } }

function loadScript(src: string): Promise<void> {
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
  if (existing?.dataset.loaded) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = existing ?? Object.assign(document.createElement("script"), { src, async: false });
    script.addEventListener("load", () => { script.dataset.loaded = "1"; resolve(); });
    script.addEventListener("error", () => reject(new Error(`Couldn’t load ${src}`)));
    if (!existing) document.head.appendChild(script);
  });
}
let toolsReady: Promise<CssId> | null = null;
function idTools(): Promise<CssId> {
  if (!toolsReady) {
    if (!document.querySelector("link[data-id-font]")) {
      const font = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap" });
      font.dataset.idFont = "1"; document.head.appendChild(font);
    }
    toolsReady = loadScript("/admin-id/id-layer.js").then(() => loadScript("/admin-id/idcard.js")).then(async () => { await window.CSSID!.ready; return window.CSSID!; });
    toolsReady.catch(() => { toolsReady = null; });
  }
  return toolsReady;
}

const blobImg = (blob: Blob) => new Promise<HTMLImageElement>((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = URL.createObjectURL(blob); });
const canvasBlob = (c: HTMLCanvasElement) => new Promise<Blob>((resolve) => c.toBlob((b) => resolve(b!), "image/png"));
const slug = (s: string) => s.trim().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "card";
const baseName = (r: Row) => `${r.o.code}_${slug(r.l.exec?.person_name ?? "")}`;
async function image(line: number, which: "photo" | "mask"): Promise<Blob> {
  const response = await fetch(`/api/admin/id-cards/${line}/${which}/`, { cache: "no-store" });
  if (!response.ok) throw new Error("That image couldn’t be loaded.");
  return response.blob();
}
function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function resizePhoto(file: File, max = 1100): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), i = new Image();
    i.onload = () => {
      const s = Math.min(1, max / Math.max(i.width, i.height)), c = document.createElement("canvas");
      c.width = Math.round(i.width * s); c.height = Math.round(i.height * s);
      c.getContext("2d")!.drawImage(i, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let jpeg = c.toDataURL("image/jpeg", 0.86);
      if (jpeg.length > 560000) jpeg = c.toDataURL("image/jpeg", 0.72);
      resolve(jpeg);
    };
    i.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file isn’t an image this browser can read.")); };
    i.src = url;
  });
}

export function IdsTab({ user }: { user: StaffUser }) {
  const { refresh } = useBoard();
  const { rows } = useFiltered();
  const cards = useMemo(() => rows.filter((r) => r.kind === "id"), [rows]);
  const cache = useRef(new Map<string, Files>());
  const [shots, setShots] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [zipping, setZipping] = useState("");
  const mayChange = can(user, "sales.change_execidcard");
  const mayVerify = can(user, "sales.verify_execidcard");
  const keyOf = (r: Row) => `${r.l.id}:${r.l.card?.photo_at ?? ""}:${r.l.exec?.person_name}:${r.l.exec?.committee}:${r.l.exec?.role}`;

  async function files(r: Row): Promise<Files> {
    const key = keyOf(r);
    const hit = cache.current.get(key);
    if (hit) return hit;
    const tools = await idTools();
    const card = r.l.card;
    const photo = card?.has_photo ? await image(r.l.id, "photo") : null;
    let cut: Cut | null = null, cutout: Blob | null = null;
    if (photo && card?.has_mask && card.fit) {
      cut = tools.makeCut(await blobImg(photo), await blobImg(await image(r.l.id, "mask")), card.fit);
      cutout = await tools.cutoutBlob(cut);
    }
    const drawn = await canvasBlob(tools.flatFront({ name: r.l.exec?.person_name, committee: committeeName(r.l.exec?.committee), role: r.l.exec?.role, cut }));
    const out = { card: drawn, cutout, photo, url: URL.createObjectURL(drawn) };
    cache.current.set(key, out);
    return out;
  }

  // Previews, one after another (each is a full-resolution card).
  useEffect(() => {
    let stop = false;
    (async () => {
      for (const r of cards) {
        if (stop) return;
        try { const f = await files(r); if (!stop) setShots((s) => ({ ...s, [r.l.id]: f.url })); }
        catch { if (!stop) setShots((s) => ({ ...s, [r.l.id]: "" })); }
      }
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redraw when the cards change
  }, [cards]);

  const say = (line: number, text: string) => setNotes((n) => ({ ...n, [line]: text }));
  async function act(line: number, work: () => Promise<void>) {
    setBusy(line); say(line, "");
    try { await work(); await refresh(); }
    catch (failure) { say(line, failure instanceof Error ? failure.message : "That didn’t work."); }
    finally { setBusy(null); }
  }
  const verify = (r: Row) => act(r.l.id, async () => { await adminApi(`id-cards/${r.l.id}/verify/`, { method: "POST", body: { on: !r.l.card?.approved } }); });
  const upload = (r: Row, file: File) => act(r.l.id, async () => {
    const tools = await idTools();
    say(r.l.id, "Removing the background… (the first one takes a little longer)");
    const photo = await resizePhoto(file);
    const { mask, fit } = await tools.removeBackground(await blobImg(await (await fetch(photo)).blob()));
    say(r.l.id, "Saving…");
    await adminApi(`id-cards/${r.l.id}/`, { method: "POST", body: { photo, mask, fit } });
    say(r.l.id, "Saved.");
  });
  const remove = (r: Row) => { if (confirm("The card goes back to having no photo. You can add a new one after.")) void act(r.l.id, async () => { await adminApi(`id-cards/${r.l.id}/`, { method: "POST", body: { remove: true } }); }); };
  async function download(r: Row, which: "card" | "cutout" | "photo") {
    try {
      const f = await files(r);
      if (which === "card") save(f.card, `${baseName(r)}_ID-card.png`);
      else if (which === "cutout" && f.cutout) save(f.cutout, `${baseName(r)}_photo-no-background.png`);
      else if (which === "photo" && f.photo) save(f.photo, `${baseName(r)}_photo-original.jpg`);
    } catch { say(r.l.id, "Couldn’t prepare that file. Refresh and try again."); }
  }

  const verified = cards.filter((r) => r.l.card?.approved);
  async function zip() {
    try {
      setZipping("Loading…");
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js");
      const z = new window.JSZip!();
      const rowsCsv = [["order", "old ref", "status", "name", "committee", "role", "copies", "phone", "email", "folder"]];
      for (const [n, r] of verified.entries()) {
        setZipping(`Preparing ${n + 1} / ${verified.length}…`);
        const f = await files(r).catch(() => null);
        const folder = z.folder(baseName(r));
        if (f) { folder.file("ID-card.png", f.card); if (f.cutout) folder.file("photo-no-background.png", f.cutout); if (f.photo) folder.file("photo-original.jpg", f.photo); }
        rowsCsv.push([r.o.code, r.o.legacy_ref ?? "", STATUS_LABEL[r.o.status], r.l.exec?.person_name ?? "", committeeName(r.l.exec?.committee), r.l.exec?.role || "Committee member", String(r.qty), r.o.buyer.phone, r.o.buyer.email, f ? baseName(r) : "COULDN'T DRAW CARD"]);
      }
      z.file("id-cards.csv", "﻿" + rowsCsv.map((row) => row.map((c) => `"${c.replace(/"/g, "\"\"")}"`).join(",")).join("\r\n"));
      setZipping("Zipping…");
      save(await z.generateAsync({ type: "blob" }), `css-id-cards-${today()}.zip`);
    } catch { setMessage("Couldn’t build the ZIP. Try again, or use the per-card buttons."); }
    setZipping("");
  }
  async function purge() {
    if (!confirm("Delete the ID photos of every order that has been collected? Their cards can’t be re-made after this.")) return;
    try { const r = await adminApi<{ deleted: number }>("id-cards/purge/", { method: "POST" }); setMessage(`Deleted ${r.deleted} photo${r.deleted === 1 ? "" : "s"}.`); await refresh(); }
    catch (failure) { setMessage(failure instanceof Error ? failure.message : "Couldn’t delete the photos."); }
  }

  const withPhoto = cards.filter((r) => r.l.card?.has_photo).length;
  return <div className="admin-stack">
    <BoardHeader />
    <div className="admin-toolbar">
      <p className="admin-muted">Each card exactly as it prints: PNG (1568 × 2316), the photo with the background removed, and the original photo.</p>
      <button type="button" className="admin-button" disabled={!verified.length || !!zipping} onClick={() => void zip()}>{zipping || "Download verified ID cards (ZIP)"}</button>
      <button type="button" className="admin-button admin-button--ghost" disabled={!cards.length} onClick={() => downloadCsv(`css-id-cards-${today()}.csv`, ["Order", "Old ref", "Status", "Name", "Committee", "Role", "Copies", "Phone", "Verified", "Verified by", "Photo"],
        cards.map((r) => [r.o.code, r.o.legacy_ref, STATUS_LABEL[r.o.status], r.l.exec?.person_name, committeeName(r.l.exec?.committee), r.l.exec?.role || "Committee member", r.qty, r.o.buyer.phone, r.l.card?.approved ? "yes" : "no", r.l.card?.approved_by, r.l.card?.has_photo ? "yes" : "no"]))}>List (CSV)</button>
      {mayChange && <button type="button" className="admin-button admin-button--ghost" onClick={() => void purge()}>Delete photos of collected orders</button>}
    </div>
    {cards.length > 0 && <p>{verified.length} of {cards.length} verified against the exec list (only verified cards go in the ZIP). {withPhoto} of {cards.length} have a photo.</p>}
    <p className="admin-ok" role="status">{message}</p>
    <div className="admin-id-grid">{cards.map((r) => {
      const card = r.l.card;
      return <article key={r.id} className="admin-id" data-unverified={!card?.approved || undefined}>
        <div className="admin-id__shot">{/* eslint-disable-next-line @next/next/no-img-element -- a card drawn in the browser (blob URL) */}
          {shots[r.l.id] ? <img src={shots[r.l.id]} alt={`ID card for ${r.l.exec?.person_name ?? "exec"}`} /> : <span>{r.l.id in shots ? "couldn’t draw this card" : "drawing…"}</span>}</div>
        <h4>{r.l.exec?.person_name || "No name"}{r.qty > 1 && <small> × {r.qty} copies</small>}</h4>
        <p className="admin-muted">{committeeName(r.l.exec?.committee)} · {r.l.exec?.role || "Committee member"}<br />{r.o.code}{r.o.legacy_ref && ` · ${r.o.legacy_ref}`} · {r.o.buyer.phone} · {STATUS_LABEL[r.o.status]}</p>
        <div className="admin-actions">
          <button type="button" className="admin-button admin-button--ghost" onClick={() => void download(r, "card")}>Card PNG</button>
          <button type="button" className="admin-button admin-button--ghost" disabled={!card?.has_mask} onClick={() => void download(r, "cutout")}>Photo, no bg</button>
          <button type="button" className="admin-button admin-button--ghost" disabled={!card?.has_photo} onClick={() => void download(r, "photo")}>Original</button>
        </div>
        {mayChange && <div className="admin-actions">
          <label className={`admin-button${card?.has_photo ? " admin-button--ghost" : ""}`}>{card?.has_photo ? "Change photo" : "Add photo"}<input type="file" accept="image/*" hidden disabled={busy === r.l.id} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(r, f); }} /></label>
          {card?.has_photo ? <button type="button" className="admin-link" disabled={busy === r.l.id} onClick={() => remove(r)}>remove photo</button> : <small className="admin-muted">No photo yet</small>}
        </div>}
        {notes[r.l.id] && <small className="admin-muted">{notes[r.l.id]}</small>}
        {mayVerify && <button type="button" className={`admin-button${card?.approved ? " admin-button--ghost" : ""}`} disabled={busy === r.l.id} onClick={() => void verify(r)}>{card?.approved ? `Verified exec${card.approved_by ? ` (${card.approved_by})` : ""} · undo` : "Verify: real exec, right committee"}</button>}
      </article>;
    })}</div>
    {!cards.length && <p className="admin-empty">No ID cards match these filters.</p>}
  </div>;
}
