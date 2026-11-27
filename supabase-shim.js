/* Connects the Maintenance Log to Supabase (shared data, login, photos). */
(() => {
  const C = window.APP_CONFIG, sb = supabase.createClient(C.url, C.key), mem = new Map();
  let subs = [];
  const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
  const ok = r => { if (r.error) throw r.error; return r; };
  const snap = p => { const v = mem.get(p); return { id: p.split("/").pop(), exists: v !== undefined, data: () => clone(v) }; };
  const notify = () => subs.forEach(f => f());
  const listen = f => { subs.push(f); f(); return () => { subs = subs.filter(x => x !== f); }; };
  const docRef = p => ({
    id: p.split("/").pop(),
    get: async () => snap(p),
    set: async d => { ok(await sb.from("docs").upsert({ path: p, data: clone(d) })); mem.set(p, clone(d)); notify(); },
    update: async d => { const n = { ...mem.get(p), ...clone(d) }; ok(await sb.from("docs").upsert({ path: p, data: n })); mem.set(p, n); notify(); },
    delete: async () => { ok(await sb.from("docs").delete().eq("path", p)); mem.delete(p); notify(); },
    onSnapshot: next => listen(() => next(snap(p)))
  });
  const colRef = c => ({
    doc: id => docRef(c + "/" + (id || crypto.randomUUID())),
    add: async d => { const r = docRef(c + "/" + crypto.randomUUID()); await r.set(d); return r; },
    onSnapshot: next => listen(() => next({ docs: [...mem.keys()].filter(k => k.startsWith(c + "/") && k.split("/").length === 2).map(snap) }))
  });
  const db = { doc: docRef, collection: colRef };

  const assets = { upload: f => new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => {
      const k = Math.min(1, 1400 / Math.max(i.width, i.height)), c = document.createElement("canvas");
      c.width = Math.round(i.width * k); c.height = Math.round(i.height * k);
      c.getContext("2d").drawImage(i, 0, 0, c.width, c.height);
      c.toBlob(async b => {
        const n = crypto.randomUUID() + ".jpg", r = await sb.storage.from("evidence").upload(n, b, { contentType: "image/jpeg" });
        if (r.error) return rej(r.error);
        const u = sb.storage.from("evidence").getPublicUrl(n).data.publicUrl; res({ id: u, url: u });
      }, "image/jpeg", 0.75);
    };
    i.onerror = rej; i.src = URL.createObjectURL(f);
  }) };

  const downloads = { save: async ({ filename, data }) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "text/csv" })); a.download = filename; a.click(); return "saved";
  } };

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const dictation = SR ? (() => {
    let r, fin = () => {}, st = () => {};
    return {
      onFinal: f => { fin = f; }, onState: f => { st = f; },
      start: async () => { r = new SR(); r.continuous = true; r.interimResults = false;
        r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) fin({ text: e.results[i][0].transcript.trim() }); };
        r.onstart = () => st({ state: "listening" }); r.onend = () => st({ state: "idle" }); r.start(); },
      stop: async () => r && r.stop()
    };
  })() : null;

  function login() {
    return new Promise(async res => {
      const s = (await sb.auth.getSession()).data.session;
      if (s) return res(s.user);
      const o = document.createElement("div");
      o.style.cssText = "position:fixed;inset:0;z-index:99;background:#f5f6f8;display:flex;align-items:center;justify-content:center;font:14px Arial,sans-serif;color:#18212c";
      const f = "padding:10px;border:1px solid #cfd6df;border-radius:8px;font:inherit";
      o.innerHTML = `<form style="background:#fff;padding:28px;border-radius:14px;border:1px solid #e3e7ed;width:min(340px,92vw);display:grid;gap:10px"><h2 style="margin:0">Maintenance Log</h2><div style="color:#667385">Sign in to continue</div><input name="e" type="email" placeholder="Email" required style="${f}"><input name="p" type="password" placeholder="Password" required minlength="6" style="${f}"><button style="${f};background:#1f4e8c;color:#fff;border-color:#1f4e8c;cursor:pointer">Sign in</button>${C.signup ? `<button type="button" id="su" style="${f};background:#fff;cursor:pointer">Create account</button>` : ""}<div id="m" style="color:#b3261e"></div></form>`;
      document.body.appendChild(o);
      const form = o.querySelector("form"), m = o.querySelector("#m");
      const go = async up => {
        m.textContent = ""; const cred = { email: form.e.value, password: form.p.value };
        const r = up ? await sb.auth.signUp(cred) : await sb.auth.signInWithPassword(cred);
        if (r.error) return (m.textContent = r.error.message);
        if (!r.data.session) return (m.textContent = "Check your email to confirm, then sign in.");
        o.remove(); res(r.data.session.user);
      };
      form.onsubmit = e => { e.preventDefault(); go(false); };
      if (C.signup) o.querySelector("#su").onclick = () => go(true);
    });
  }

  const ready = (async () => {
    const user = await login();
    ok(await sb.from("docs").select("path,data")).data.forEach(x => mem.set(x.path, x.data));
    sb.channel("docs").on("postgres_changes", { event: "*", schema: "public", table: "docs" }, e => {
      if (e.eventType === "DELETE") mem.delete(e.old.path); else mem.set(e.new.path, e.new.data);
      notify();
    }).subscribe();
    const b = document.createElement("button");
    b.textContent = user.email + " · Sign out";
    b.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:5;font:12px Arial,sans-serif;padding:6px 10px;border-radius:99px;border:1px solid #cfd6df;background:#fff;color:#18212c;cursor:pointer";
    b.onclick = async () => { await sb.auth.signOut(); location.reload(); };
    document.body.appendChild(b);
    const st = document.createElement("style"); st.textContent = "@media print{button[style*='fixed']{display:none}}"; document.head.appendChild(st);
  })();
  const caps = { db, assets, downloads, dictation };
  window.claude = { use: async n => { await ready; return caps[n] || null; } };
})();
