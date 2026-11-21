/* Copied from the css-merch store (idcard.js) for the staff ID cards tab. Asset paths point at /admin-id/. */
/*
 * CSS exec ID card — the official design, personalised.
 *
 * tools/build_id_card.py rebuilds the card front as clean print artwork
 * (1568 x 2316) in two layers: everything behind the person (front-base) and
 * the name panel in front of them (front-over). Here we add:
 *   - the holder, cut out of their photo's background and placed so their
 *     eyes land exactly where the designer's model's eyes are;
 *   - name, committee and role set like the design (both name lines run to
 *     the same width, sizes capped at the design's);
 *   - the social row (icons + @handle) as crisp vectors.
 *
 * Background removal runs in the browser: MODNet portrait matting in a web
 * worker (so the page never freezes), MediaPipe's selfie segmenter as a
 * fallback, and MediaPipe's face detector for placement. Nothing is uploaded
 * until the order is placed; the order stores the photo, the matte and the
 * eye positions, so the admin re-renders exactly the card the buyer saw.
 */
(function () {
  "use strict";

  const L = window.ID_LAYER;
  const W = L.cardW, H = L.cardH, T = L.text;
  const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
  const FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite";
  const SELFIE_MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";
  const TRANSFORMERS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1";
  // where the face detector finds the eyes of the designer's model (card px)
  const EYES = { l: [706, 942], r: [954, 932] };
  const NAME_BLUE = "#2590ee", WHITE = "#f6fbff";
  // the design's own lines, for calibrating size and tracking per line
  const SAMPLE = { name1: ["Nathaniel", 817], name2: ["Owusu Sarfo", 823], committee: ["Editorial committee", 752], role: ["committee member", 645] };
  // the role line, worded like the polo chest (members keep the design's "Committee member")
  const ROLE_LINE = { "Committee head": "Head", "Deputy committee head": "Deputy head" };
  const FONT = (w, px) => `${w} ${px}px Poppins, "Segoe UI", system-ui, sans-serif`;

  const img = {};
  const load = (key, src) => new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => { img[key] = i; res(); };
    i.onerror = rej;
    i.src = src;
  });
  const fontsReady = document.fonts
    ? Promise.all([300, 400, 500, 600, 700].map((w) => document.fonts.load(`${w} 80px "Poppins"`))).catch(() => {})
    : Promise.resolve();
  const ready = Promise.all([load("base", "/admin-id/front-base.webp"), load("over", "/admin-id/front-over.webp"), fontsReady])
    .then(calibrate);

  /* ---------- type, calibrated against the design ---------- */
  // The design's lettering is tighter than Poppins. Per line, match its width by
  // (1) slightly tighter tracking, (2) at most a 10% condense, (3) a smaller size for the rest.
  const CAL = {}, TRACK = -0.03;
  function calibrate() {
    const ctx = document.createElement("canvas").getContext("2d");
    const canTrack = "letterSpacing" in ctx;
    for (const [key, [sample, width]] of Object.entries(SAMPLE)) {
      const spec = T[key];
      ctx.font = FONT(spec.weight, 100);
      const asc = ctx.measureText("hlbdf").actualBoundingBoxAscent || 74;
      const size = (spec.ascent / asc) * 100;      // px so the ascenders match the design
      ctx.font = FONT(spec.weight, size);
      const ls = canTrack ? TRACK * size : 0;
      if (canTrack) ctx.letterSpacing = `${ls}px`;
      const r = width / ctx.measureText(sample).width;
      if (canTrack) ctx.letterSpacing = "0px";
      const sx = Math.min(1.05, Math.max(0.9, r)), shrink = Math.min(1, r / sx);
      CAL[key] = { size: size * shrink, ls: ls * shrink, sx };
    }
  }

  function line(ctx, key, text, color, maxW = T.maxW) {
    if (!text) return;
    const { size, sx, ls } = CAL[key], spec = T[key];
    let px = size, track = ls;
    ctx.save();
    ctx.font = FONT(spec.weight, px);
    if (track) ctx.letterSpacing = `${track}px`;
    const w = ctx.measureText(text).width * sx;
    if (w > maxW) { px *= maxW / w; track *= maxW / w; ctx.font = FONT(spec.weight, px); if (track) ctx.letterSpacing = `${track}px`; }
    ctx.fillStyle = color;
    ctx.translate(T.x, spec.baseline);
    ctx.scale(sx, 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  /* ---------- social row (vectors) ---------- */
  const ICON = {
    tiktok: new Path2D("M12.53.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"),
    x: new Path2D("M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.41l-5.8-7.58-6.64 7.58H.47l8.6-9.83L0 1.15h7.59l5.24 6.93zM17.61 20.64h2.04L6.49 3.24H4.3z"),
    linkedin: new Path2D("M20.45 20.45h-3.56v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.23 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"),
  };
  function socialRow(ctx) {
    const S = L.social, k = S.iconSize / 24;
    ctx.save();
    ctx.fillStyle = WHITE; ctx.strokeStyle = WHITE;
    S.icons.forEach(([cx, cy], i) => {
      ctx.save();
      ctx.translate(cx - 12 * k, cy - 12 * k);
      ctx.scale(k, k);
      if (i === 0) ctx.fill(ICON.tiktok);
      else if (i === 1) ctx.fill(ICON.x);
      else if (i === 2) { // instagram
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(2.2, 2.2, 19.6, 19.6, 5.5); else ctx.rect(2.2, 2.2, 19.6, 19.6);
        ctx.stroke();
        ctx.beginPath(); ctx.arc(12, 12, 4.6, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(17.6, 6.4, 1.35, 0, Math.PI * 2); ctx.fill();
      } else ctx.fill(ICON.linkedin, "evenodd");
      ctx.restore();
    });
    const [x0, y0, x1, y1] = S.handle.box, pad = 38;
    ctx.fillStyle = S.handle.color;
    let px = 60;
    ctx.font = FONT(500, px);
    const w = ctx.measureText(S.handle.text).width;
    if (w > x1 - x0 - pad * 2) { px *= (x1 - x0 - pad * 2) / w; ctx.font = FONT(500, px); }
    ctx.textBaseline = "middle";
    ctx.fillText(S.handle.text, x0 + pad, (y0 + y1) / 2 + px * 0.04);
    ctx.restore();
  }

  /* ---------- the holder ---------- */
  // Eyes on the design's eyes; scaled up a little if that keeps the body running off the bottom.
  function drawPerson(ctx, cut) {
    const { canvas: c, fit } = cut, w = c.width, h = c.height;
    const el = [fit.eyeL[0] * w, fit.eyeL[1] * h], er = [fit.eyeR[0] * w, fit.eyeR[1] * h];
    const mid = [(el[0] + er[0]) / 2, (el[1] + er[1]) / 2];
    const tmid = [(EYES.l[0] + EYES.r[0]) / 2, (EYES.l[1] + EYES.r[1]) / 2];
    let s = Math.hypot(EYES.r[0] - EYES.l[0], EYES.r[1] - EYES.l[1]) / Math.max(8, Math.hypot(er[0] - el[0], er[1] - el[1]));
    const reach = (H - tmid[1]) / Math.max(1, h - mid[1]); // scale at which the photo's bottom meets the card's
    if (reach > s) s = Math.min(reach, s * 1.3);
    const dx = tmid[0] - mid[0] * s, dy = tmid[1] - mid[1] * s, bottom = dy + h * s;
    if (bottom >= H - 2) { ctx.drawImage(c, dx, dy, w * s, h * s); return; }
    // photo ends above the card's bottom: fade the cut edge instead of a hard line
    const tmp = document.createElement("canvas");
    tmp.width = W; tmp.height = H;
    const t = tmp.getContext("2d");
    t.drawImage(c, dx, dy, w * s, h * s);
    t.globalCompositeOperation = "destination-out";
    const g = t.createLinearGradient(0, bottom - 140, 0, bottom);
    g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,1)");
    t.fillStyle = g; t.fillRect(0, bottom - 140, W, 140);
    ctx.drawImage(tmp, 0, 0);
  }

  /**
   * The personalised card front at print size (1568 x 2316, transparent corners).
   * @param {{name?:string, committee?:string, role?:string, cut?:{canvas,fit}|null}} o
   */
  function flatFront(o = {}) {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    ctx.drawImage(img.base, 0, 0);
    if (o.cut) {
      // keep the person inside the card's rounded shape
      ctx.save();
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(0, 0, W, H, L.radius); else ctx.rect(0, 0, W, H);
      ctx.clip();
      drawPerson(ctx, o.cut);
      ctx.restore();
    }
    ctx.drawImage(img.over, 0, 0);
    socialRow(ctx);
    const parts = (o.name || "Your Name").trim().split(/\s+/);
    const first = parts.shift() || "", rest = parts.join(" ");
    line(ctx, "name1", first, NAME_BLUE);
    line(ctx, "name2", rest, NAME_BLUE);
    line(ctx, "committee", (o.committee || "Your committee").trim(), WHITE);
    ctx.globalAlpha = 0.92;
    line(ctx, "role", ROLE_LINE[(o.role || "").trim()] || (o.role || "Committee member").trim(), WHITE);
    ctx.globalAlpha = 1;
    return c;
  }

  /* ---------- mockup: the card laid onto the lanyard photo in true perspective ---------- */
  const ro = "ResizeObserver" in window ? new ResizeObserver((entries) => entries.forEach((e) => {
    const stage = e.target.querySelector(".id-stage");
    if (stage && e.contentRect.width) {
      stage.style.transform = `scale(${e.contentRect.width / L.mockupW})`;
      stage.style.visibility = "visible"; // only once it's sized onto the photo
    }
  })) : null;

  function mockup(side, o = {}) {
    const wrap = document.createElement("div");
    wrap.className = "id-mock";
    wrap.style.aspectRatio = `${L.mockupW} / ${L.mockupH}`;
    const photo = new Image();
    photo.src = side === "back" ? "assets/design/id-back-mockup.jpg" : "assets/design/id-front-blank.jpg";
    photo.alt = side === "back" ? "Exec ID card, back" : "Exec ID card on lanyard";
    wrap.append(photo);
    if (side !== "back") {
      const stage = document.createElement("div");
      stage.className = "id-stage";
      Object.assign(stage.style, { width: `${L.mockupW}px`, height: `${L.mockupH}px` });
      const card = flatFront(o);
      card.className = "id-card-layer";
      Object.assign(card.style, { width: `${L.cardCssW}px`, height: `${L.cardCssH}px`, transform: `matrix3d(${L.matrix3d.join(",")})` });
      stage.append(card);
      wrap.append(stage);
      if (ro) ro.observe(wrap);
    }
    return wrap;
  }

  function thumbnail(o = {}, width = 140) {
    const f = flatFront(o);
    const c = document.createElement("canvas");
    c.width = width; c.height = Math.round((H / W) * width);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(f, 0, 0, c.width, c.height);
    return c.toDataURL("image/png");
  }

  /* ---------- background removal ---------- */
  // MODNet portrait matting in a module worker: hair-accurate edges, page stays smooth.
  const WORKER_SRC = `
    let ready = null;
    const load = () => ready || (ready = (async () => {
      const T = await import("${TRANSFORMERS}");
      const model = await T.AutoModel.from_pretrained("Xenova/modnet", { dtype: "q8" });
      const proc = await T.AutoProcessor.from_pretrained("Xenova/modnet");
      return { T, model, proc };
    })());
    self.onmessage = async (e) => {
      const { id, warm, data, width, height } = e.data;
      try {
        const { T, model, proc } = await load();
        if (warm) return self.postMessage({ id, ok: true });
        const image = new T.RawImage(new Uint8ClampedArray(data), width, height, 4).rgb();
        const { pixel_values } = await proc(image);
        const { output } = await model({ input: pixel_values });
        const mask = await T.RawImage.fromTensor(output[0].mul(255).to("uint8")).resize(width, height);
        self.postMessage({ id, mask: mask.data }, [mask.data.buffer]);
      } catch (err) { self.postMessage({ id, error: String((err && err.message) || err) }); }
    };`;
  let worker = null, jobs = 0;
  const pending = new Map();
  function matteWorker() {
    if (worker !== null) return worker;
    try {
      worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" })), { type: "module" });
      worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); p(e.data); } };
      worker.onerror = () => { pending.forEach((p) => p({ error: "worker failed" })); pending.clear(); worker = false; };
    } catch { worker = false; }
    return worker;
  }
  const ask = (msg, transfer = []) => new Promise((res) => {
    const w = matteWorker();
    if (!w) return res({ error: "no worker" });
    const id = ++jobs;
    pending.set(id, res);
    w.postMessage({ ...msg, id }, transfer);
  });

  let visionP = null;
  const vision = () => visionP || (visionP = (async () => {
    const mod = await import(`${MP}/vision_bundle.mjs`);
    return { mod, files: await mod.FilesetResolver.forVisionTasks(`${MP}/wasm`) };
  })());
  let faceP = null;
  const faceDetector = () => faceP || (faceP = vision().then(({ mod, files }) =>
    mod.FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: FACE_MODEL }, runningMode: "IMAGE" })));
  let selfieP = null;
  const selfie = () => selfieP || (selfieP = vision().then(({ mod, files }) =>
    mod.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: SELFIE_MODEL }, runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false })));

  /** Start downloading the models (call when the buyer reaches the ID step). */
  function prepare() {
    ask({ warm: true });
    faceDetector().catch(() => {});
  }

  async function matte(canvas) {
    const { width: w, height: h } = canvas;
    const data = canvas.getContext("2d").getImageData(0, 0, w, h).data;
    // slow connection: don't keep the buyer waiting on the big model, use the light one
    const r = await Promise.race([ask({ data: data.buffer, width: w, height: h }, [data.buffer]),
      new Promise((res) => setTimeout(() => res({ error: "timeout" }), 60000))]);
    if (r.mask) return r.mask;
    // fallback: MediaPipe selfie segmentation (rougher edges, but works everywhere)
    const seg = await selfie();
    const res = seg.segment(canvas);
    const f = res.confidenceMasks[res.confidenceMasks.length - 1].getAsFloat32Array();
    const m = new Uint8Array(w * h);
    for (let i = 0; i < m.length; i++) { const t = Math.min(1, Math.max(0, (f[i] - 0.35) / 0.3)); m[i] = t * t * (3 - 2 * t) * 255; }
    res.close?.();
    return m;
  }

  // Eye positions (0..1 of the photo). Face detector first; else estimate from the silhouette.
  async function eyes(canvas, mask) {
    try {
      const fd = await faceDetector();
      const d = fd.detect(canvas).detections.sort((a, b) => b.categories[0].score - a.categories[0].score)[0];
      if (d && d.keypoints && d.keypoints.length >= 2) {
        const [a, b] = d.keypoints;
        const [l, r] = a.x < b.x ? [a, b] : [b, a];
        return { eyeL: [l.x, l.y], eyeR: [r.x, r.y], face: true };
      }
    } catch { /* fall through */ }
    const { width: w, height: h } = canvas;
    let y0 = -1;
    for (let y = 0; y < h && y0 < 0; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 128) { y0 = y; break; }
    if (y0 < 0) return null;
    let x0 = w, x1 = 0;
    const band = Math.min(h - 1, y0 + Math.round(h * 0.18));
    for (let y = y0; y <= band; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
    const headW = Math.max(10, x1 - x0), cx = (x0 + x1) / 2, ey = y0 + headW * 0.55;
    return { eyeL: [(cx - headW * 0.2) / w, ey / h], eyeR: [(cx + headW * 0.2) / w, ey / h], face: false };
  }

  /**
   * Remove the background from the buyer's photo.
   * @returns {Promise<{mask:string, fit:{eyeL:number[], eyeR:number[], face:boolean}}>} mask = PNG data URL, matte in alpha
   */
  async function removeBackground(photo) {
    const w = photo.naturalWidth || photo.width, h = photo.naturalHeight || photo.height;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d").drawImage(photo, 0, 0, w, h);
    const m = await matte(c);
    let on = 0;
    for (let i = 0; i < m.length; i += 7) if (m[i] > 128) on++;
    if (on < (m.length / 7) * 0.03) throw new Error("We couldn't find a person in that photo. Try a clear, front-facing one.");
    const fit = await eyes(c, m);
    if (!fit) throw new Error("We couldn't find a person in that photo. Try a clear, front-facing one.");
    const mc = document.createElement("canvas");
    mc.width = w; mc.height = h;
    const mx = mc.getContext("2d"), id = mx.createImageData(w, h);
    // matte in the alpha channel only (RGB stays 0) with near-solid values snapped: compresses ~3x smaller
    for (let i = 0; i < m.length; i++) { const v = m[i]; id.data[i * 4 + 3] = v < 6 ? 0 : v > 249 ? 255 : v; }
    mx.putImageData(id, 0, 0);
    // a soft matte scales up cleanly: keep the upload small
    const k = Math.min(1, 800 / Math.max(w, h));
    let out = mc;
    if (k < 1) {
      out = document.createElement("canvas");
      out.width = Math.round(w * k); out.height = Math.round(h * k);
      const ox = out.getContext("2d");
      ox.imageSmoothingQuality = "high";
      ox.drawImage(mc, 0, 0, out.width, out.height);
    }
    const round = (v) => Math.round(v * 10000) / 10000;
    return { mask: out.toDataURL("image/png"), fit: { eyeL: fit.eyeL.map(round), eyeR: fit.eyeR.map(round), face: fit.face } };
  }

  /** Photo + matte -> the cut-out the card uses (fast; also used by the admin page). */
  function makeCut(photo, maskImg, fit) {
    const w = photo.naturalWidth || photo.width, h = photo.naturalHeight || photo.height;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(maskImg, 0, 0, w, h);
    const m = ctx.getImageData(0, 0, w, h).data;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(photo, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h);
    for (let i = 3; i < px.data.length; i += 4) px.data[i] = m[i];
    ctx.putImageData(px, 0, 0);
    return { canvas: c, fit };
  }

  /** The cut-out cropped to the person, as a transparent PNG blob (for the printer). */
  function cutoutBlob(cut) {
    const { canvas: c } = cut, w = c.width, h = c.height;
    const d = c.getContext("2d").getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const o = document.createElement("canvas");
    o.width = Math.max(1, x1 - x0 + 1); o.height = Math.max(1, y1 - y0 + 1);
    o.getContext("2d").drawImage(c, -x0, -y0);
    return new Promise((res) => o.toBlob(res, "image/png"));
  }

  window.CSSID = { ready, prepare, removeBackground, makeCut, cutoutBlob, mockup, flatFront, thumbnail, size: { w: W, h: H } };
})();
