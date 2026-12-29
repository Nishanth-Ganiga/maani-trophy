import { useCallback, useEffect, useState } from "react";
import Navbar from "../components/Navbar";
import { supabase } from "../lib/supabase";
import { PHOTO_BUCKET, PHOTO_TYPES, MAX_PHOTO_BYTES } from "../lib/options";
import { NotConfigured } from "./Shared";
import AuctionAdmin from "./AuctionAdmin";
import { resizeImage, CACHE_1Y } from "../lib/image";
import "./Pages.css";

const toCSV = (rows) => {
  if (!rows.length) return "";
  const keys = Object.keys(rows[0]);
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return "﻿" + [keys.join(","), ...rows.map((r) => keys.map((k) => esc(r[k])).join(","))].join("\n");
};
const download = (name, rows) => {
  const url = URL.createObjectURL(new Blob([toCSV(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
};
const ROLE_EN = { wicketkeeper: "Wicketkeeper", batsman: "Batsman", bowler: "Bowler", allrounder: "All-rounder" };
const roleEn = (v) => ROLE_EN[v] || v || "—";
const fmt = (d) => new Date(d).toLocaleString("en-IN");

function Login({ onDone }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!supabase) return setErr("ಡೇಟಾಬೇಸ್ ಸಂಪರ್ಕಗೊಂಡಿಲ್ಲ.");
    setBusy(true); setErr("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setErr("😂 ಏನ್ ಗುರು, ಪಾಸ್‌ವರ್ಡ್ ಊಹಿಸೋಕೆ ಬಂದ್ರಾ? ಇದು ಕ್ಯಾಚ್ ಹಿಡಿದಷ್ಟು ಸುಲಭ ಅಲ್ಲ — ಔಟ್! 🏏 ಈ ಬಾಗಿಲು ನಿಶಾಂತ್ ಗಾಣಿಗ ಅವರಿಗೆ ಮಾತ್ರ ತೆರೆಯುತ್ತೆ.");
    else onDone();
  };

  return (
    <form className="card" onSubmit={submit}>
      <div className="designer-note">
        <p className="dn-title">🧑‍💻 ಈ ವೆಬ್‌ಸೈಟ್ ಅನ್ನು ವಿನ್ಯಾಸಗೊಳಿಸಿದವರು <a href="https://www.instagram.com/weird.allegory/" target="_blank" rel="noopener noreferrer"><b>ನಿಶಾಂತ್ ಗಾಣಿಗ</b></a></p>
        <p>ಇಲ್ಲಿ ನೋಂದಣಿಯಾದ ವಿವರಗಳನ್ನು ನೋಡುವ ಅಧಿಕಾರ ಅವರಿಗೆ ಮಾತ್ರ ಇದೆ.</p>
        <p className="dn-fun">
          😄 ಪಾಸ್‌ವರ್ಡ್ ಊಹಿಸೋಕೆ ಟ್ರೈ ಮಾಡ್ಬೇಡಿ ಗುರು, ಇದು ಮಾಣಿ ಟ್ರೋಫಿ ಫೈನಲ್‌ಗಿಂತ ಕಷ್ಟ!
          ಕ್ಯಾಚ್ ಬಿಟ್ರೆ ಮ್ಯಾಚ್ ಹೋಗುತ್ತೆ, ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಿದ್ರೆ ಲಾಗಿನ್ ಹೋಗುತ್ತೆ! 🏏
        </p>
      </div>
      <h2>ನಿರ್ವಾಹಕ ಲಾಗಿನ್</h2>
      <p className="sub">ಈ ಪುಟ ಆಯೋಜಕರಿಗೆ ಮಾತ್ರ.</p>
      <NotConfigured />
      {err && <div className="msg err">{err}</div>}
      <div className="field">
        <label>ಇಮೇಲ್</label>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="field">
        <label>ಪಾಸ್‌ವರ್ಡ್</label>
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <button className="btn" disabled={busy}>{busy ? "ದಯವಿಟ್ಟು ನಿರೀಕ್ಷಿಸಿ…" : "ಲಾಗಿನ್"}</button>
    </form>
  );
}

const SLOTS = Array.from({ length: 16 }, (_, i) => i + 1);

// Admin-managed list of the 16 tournament teams (type a name, press Save; empty name + Save clears the slot)
function TeamSlots({ teams, reload }) {
  const slotted = teams.filter((t) => t.slot);
  const [names, setNames] = useState({});
  const [icons, setIcons] = useState({});   // slot -> icon player name
  const [iconFiles, setIconFiles] = useState({});   // slot -> new icon photo
  const [removeIcon, setRemoveIcon] = useState({});
  const [files, setFiles] = useState({});     // slot -> newly chosen File
  const [removeLogo, setRemoveLogo] = useState({}); // slot -> true
  const [busy, setBusy] = useState(0);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    const m = {};
    const ic = {};
    slotted.forEach((t) => { m[t.slot] = t.team_name; ic[t.slot] = t.icon_player || ""; });
    setNames(m); setIcons(ic); setFiles({}); setRemoveLogo({}); setIconFiles({}); setRemoveIcon({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teams]);

  const pick = (slot, file, icon) => {
    if (!file) return;
    const what = icon ? "icon player photo" : "logo";
    if (!PHOTO_TYPES.includes(file.type)) return setMsg({ ok: false, text: `Slot ${slot}: ${what} must be a PNG or JPEG image.` });
    if (file.size > MAX_PHOTO_BYTES) return setMsg({ ok: false, text: `Slot ${slot}: ${what} must be 2 MB or smaller.` });
    setMsg(null);
    (icon ? setIconFiles : setFiles)((f) => ({ ...f, [slot]: file }));
    (icon ? setRemoveIcon : setRemoveLogo)((r) => ({ ...r, [slot]: false }));
  };
  const upload = async (file, prefix, slot) => {
    // shrink before uploading: logos/icon photos are shown to every visitor of the auction page
    let small = file;
    try { small = await resizeImage(file, prefix === "icon" ? 640 : 480, { type: file.type, quality: 0.85 }); } catch { /* keep the original */ }
    const key = `${prefix}-${slot}-${Date.now()}.${small.type === "image/png" ? "png" : "jpg"}`;
    const up = await supabase.storage.from(PHOTO_BUCKET).upload(key, small, { contentType: small.type, cacheControl: CACHE_1Y });
    if (up.error) return { error: up.error };
    return { url: supabase.storage.from(PHOTO_BUCKET).getPublicUrl(key).data.publicUrl };
  };
  const dropFile = (url) => (url ? supabase.storage.from(PHOTO_BUCKET).remove([url.split("/").pop()]) : null);

  const saveOne = async (slot) => {
    const name = (names[slot] ?? "").trim();
    const existing = slotted.find((t) => t.slot === slot);
    const file = files[slot];
    if (!name) {
      if (!existing) return null;
      const { error } = await supabase.from("teams").delete().eq("id", existing.id);
      if (!error) { await dropFile(existing.logo_url); await dropFile(existing.icon_photo_url); }
      return error;
    }
    const patch = { team_name: name, icon_player: (icons[slot] ?? "").trim() || null };
    const uploaded = [];
    if (file) {
      const r = await upload(file, "team", slot);
      if (r.error) return r.error;
      uploaded.push(r.url); patch.logo_url = r.url;
    } else if (removeLogo[slot]) patch.logo_url = null;
    const iconFile = iconFiles[slot];
    if (iconFile) {
      const r = await upload(iconFile, "icon", slot);
      if (r.error) { await Promise.all(uploaded.map(dropFile)); return r.error; }
      uploaded.push(r.url); patch.icon_photo_url = r.url;
    } else if (removeIcon[slot]) patch.icon_photo_url = null;
    if (existing && existing.team_name === name && (existing.icon_player || null) === patch.icon_player && !("logo_url" in patch) && !("icon_photo_url" in patch)) return null;
    const { error } = existing
      ? await supabase.from("teams").update(patch).eq("id", existing.id)
      : await supabase.from("teams").insert({ slot, ...patch });
    if (error) { await Promise.all(uploaded.map(dropFile)); return error; }
    if (existing && "logo_url" in patch) await dropFile(existing.logo_url);
    if (existing && "icon_photo_url" in patch) await dropFile(existing.icon_photo_url);
    return null;
  };

  const run = async (slots) => {
    setBusy(slots.length === 1 ? slots[0] : -1);
    setMsg(null);
    for (const slot of slots) {
      const error = await saveOne(slot);
      if (error) {
        setBusy(0);
        return setMsg({ ok: false, text: `Slot ${slot}: ` + (error.code === "23505" ? "this team name is already used in another slot." : error.message) });
      }
    }
    setBusy(0);
    setMsg({ ok: true, text: slots.length === 1 ? `Slot ${slots[0]} saved.` : "All slots saved." });
    reload();
  };

  const filled = slotted.length;
  return (
    <div className="slots">
      <h3 className="slots-title">Tournament teams ({filled} / 16)</h3>
      <p className="sub" style={{ marginBottom: ".8rem" }}>Add or change the team name, logo, icon player name and icon player photo (PNG/JPEG, up to 2 MB each) for each slot, then press Save. You can edit any slot again at any time. Leave the name empty and press Save to clear a slot.</p>
      {msg && <div className={"msg " + (msg.ok ? "ok" : "err")}>{msg.text}</div>}
      <div className="slot-grid">
        {SLOTS.map((n) => {
          const t = slotted.find((x) => x.slot === n);
          const iconPreview = iconFiles[n] ? URL.createObjectURL(iconFiles[n]) : removeIcon[n] ? null : t?.icon_photo_url;
          const preview = files[n] ? URL.createObjectURL(files[n]) : removeLogo[n] ? null : t?.logo_url;
          return (
            <div className="slot-row" key={n}>
              <span className="slot-no">{n}</span>
              <label className="slot-logo" title="Click to choose a logo">
                {preview ? <img src={preview} alt="" /> : <span>+ Logo</span>}
                <input type="file" accept="image/png,image/jpeg" hidden
                  onChange={(e) => { pick(n, e.target.files[0]); e.target.value = ""; }} />
              </label>
              <input
                value={names[n] ?? ""} placeholder={"Team " + n + " name"} maxLength={60}
                onChange={(e) => setNames({ ...names, [n]: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && run([n])}
              />
              {preview && (
                <button className="btn small ghost" type="button" title="Remove logo"
                  onClick={() => { setFiles((f) => ({ ...f, [n]: undefined })); setRemoveLogo((r) => ({ ...r, [n]: true })); }}>✕</button>
              )}
              <button className="btn small" disabled={busy !== 0} onClick={() => run([n])}>{busy === n ? "…" : "Save"}</button>
              <div className="slot-icon">
                <label className="slot-logo slot-iconpic" title="Click to choose the icon player's photo">
                  {iconPreview ? <img src={iconPreview} alt="" /> : <span>+ Photo</span>}
                  <input type="file" accept="image/png,image/jpeg" hidden
                    onChange={(e) => { pick(n, e.target.files[0], true); e.target.value = ""; }} />
                </label>
                <input type="text" value={icons[n] ?? ""} placeholder="⭐ Icon player name" maxLength={60}
                  onChange={(e) => setIcons({ ...icons, [n]: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && run([n])} />
                {iconPreview && (
                  <button className="btn small ghost" type="button" title="Remove icon player photo"
                    onClick={() => { setIconFiles((f) => ({ ...f, [n]: undefined })); setRemoveIcon((r) => ({ ...r, [n]: true })); }}>✕</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <button className="btn small" style={{ marginTop: "1rem" }} disabled={busy !== 0} onClick={() => run(SLOTS)}>
        {busy === -1 ? "Saving…" : "Save all 16"}
      </button>
    </div>
  );
}

function Dashboard({ onLogout }) {
  const [tab, setTab] = useState("teams");
  const [teams, setTeams] = useState([]);
  const [players, setPlayers] = useState([]);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([
      supabase.from("teams").select("*").order("slot", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false }),
      supabase.from("players").select("*").order("created_at", { ascending: true }),
    ]);
    if (t.error || p.error) return setErr("Could not load data. Check that your user is added to the admins table.");
    setErr(""); setTeams(t.data); setPlayers(p.data.map((pl, i) => ({ ...pl, no: i + 1 })));
  }, []);
  useEffect(() => { load(); }, [load]);

  const remove = async (table, row) => {
    const label = row.full_name || row.team_name;
    if (!window.confirm(`Delete "${label}"? This cannot be undone.`)) return;
    const { error } = await supabase.from(table).delete().eq("id", row.id);
    if (error) return setErr("Delete failed: " + error.message);
    const files = [row.photo_url, row.thumb_url].filter(Boolean).map((u) => u.split("/").pop());
    if (files.length) await supabase.storage.from(PHOTO_BUCKET).remove(files);
    load(); // reloads the lists, so the Players PDF no longer contains this record
  };
  const phoneCount = {};
  players.forEach((pl) => { if (pl.phone) phoneCount[pl.phone] = (phoneCount[pl.phone] || 0) + 1; });
  const downloadPdf = async () => {
    if (!players.length) return window.alert("No players registered yet.");
    const imgs = [...document.querySelectorAll(".print-area img")];
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
    const old = document.title;
    document.title = "Maani-Trophy-Players";
    window.addEventListener("afterprint", () => { document.title = old; }, { once: true });
    window.print();
  };
  const match = (r) => JSON.stringify(Object.values(r)).toLowerCase().includes(q.toLowerCase());
  const rows = (tab === "teams" ? teams : players).filter(match);
  const legacyRows = teams.filter((t) => !t.slot).filter(match);

  return (
    <>
    <div className="card wide no-print">
      <h2>Admin Dashboard</h2>
      <p className="sub">Teams in the 16 slots: {teams.filter((t) => t.slot).length} · Total players: {players.length}</p>
      {err && <div className="msg err">{err}</div>}
      <div className="toolbar">
        <button className={"btn small tab " + (tab === "teams" ? "active" : "ghost")} onClick={() => setTab("teams")}>Teams</button>
        <button className={"btn small tab " + (tab === "players" ? "active" : "ghost")} onClick={() => setTab("players")}>Players</button>
        <button className={"btn small tab " + (tab === "auction" ? "active" : "ghost")} onClick={() => setTab("auction")}>🔴 Live Auction</button>
        <input
          placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)}
          style={{ padding: ".5rem 1rem", borderRadius: 20, border: "2px solid rgba(255,255,255,.3)", background: "rgba(255,255,255,.08)", color: "#fff", fontFamily: "inherit" }}
        />
        <button className="btn small" onClick={() => download(tab + ".csv", rows)}>Download CSV</button>
        <button className="btn small" onClick={downloadPdf}>Download Players PDF</button>
        <button className="btn small ghost" onClick={load}>Refresh</button>
        <button className="btn small danger" onClick={onLogout}>Log out</button>
      </div>

      <div className="table-wrap">
        {tab === "auction" && <AuctionAdmin />}
        {tab === "teams" && <TeamSlots teams={teams} reload={load} />}
        {tab === "teams" && legacyRows.length > 0 && <h3 className="slots-title" style={{ marginTop: "1.6rem" }}>Earlier team registrations (not in the 16 slots)</h3>}
        {tab === "teams" ? (
          legacyRows.length === 0 ? null : <table>
            <thead><tr><th>Team</th><th>Owner</th><th>Mobile</th><th>Place</th><th>Registered on</th><th className="sticky-col"></th></tr></thead>
            <tbody>
              {legacyRows.map((r) => (
                <tr key={r.id}>
                  <td>{r.team_name}</td><td>{r.owner_name}</td><td>{r.phone}</td><td>{r.place}</td>
                  <td>{fmt(r.created_at)}</td>
                  <td className="sticky-col"><button className="btn small danger" onClick={() => remove("teams", r)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : tab === "auction" ? null : (
          <table>
            <thead><tr><th>#</th><th>Photo</th><th>Name</th><th>Mobile</th><th>Role</th><th>Jersey name</th><th>Jersey size</th><th>Registered on</th><th className="sticky-col"></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.no}</td>
                  <td>{r.photo_url ? <a href={r.photo_url} target="_blank" rel="noreferrer"><img className="thumb" src={r.photo_url} alt="" /></a> : "—"}</td>
                  <td>{r.full_name}</td><td>{r.phone || "—"}{phoneCount[r.phone] > 1 && <span className="dup-badge">Duplicate</span>}</td><td>{roleEn(r.role)}</td><td>{r.jersey_name}</td><td>{r.jersey_size}</td>
                  <td>{fmt(r.created_at)}</td>
                  <td className="sticky-col"><button className="btn small danger" onClick={() => remove("players", r)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === "players" && !rows.length && <p className="sub" style={{ marginTop: "1rem" }}>No records found.</p>}
      </div>
    </div>

    <div className="print-area">
      {players.map((pl) => (
        <section className="print-page" key={pl.id}>
          <header className="pp-head">
            <img src="./images/darkast-colony-sm.webp" alt="" className="pp-logo" />
            <div>
              <div className="pp-event">ಮಾಣಿ ಟ್ರೋಫಿ 2027</div>
              <div className="pp-org">ದರ್ಖಾಸ್ತ್ ಕಾಲೋನಿ ಗೆಳೆಯರ ಬಳಗ</div>
            </div>
            <div className="pp-badge">Player<br /><b>{pl.no}</b></div>
          </header>

          <div className="pp-photo-wrap">
            {pl.photo_url ? <img src={pl.photo_url} alt="" className="pp-photo" /> : <div className="pp-nophoto">No photo</div>}
          </div>

          <h1 className="pp-name">{pl.full_name}</h1>
          <div className="pp-role">{roleEn(pl.role)}</div>

          <div className="pp-cards">
            <div><span>Mobile</span><b>{pl.phone || "—"}</b></div>
            <div><span>Jersey name</span><b>{pl.jersey_name}</b></div>
            <div><span>Jersey size</span><b>{pl.jersey_size}</b></div>
          </div>

          <footer>Registered on {fmt(pl.created_at)} · Player {pl.no} of {players.length}</footer>
        </section>
      ))}
    </div>
    </>
  );
}

export default function Admin() {
  const [session, setSession] = useState(undefined);

  useEffect(() => {
    if (!supabase) return setSession(null);
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const logout = () => supabase.auth.signOut();

  return (
    <>
      <Navbar />
      <div className="page">
        {session === undefined ? null : session ? (
          <Dashboard onLogout={logout} />
        ) : (
          <Login onDone={() => {}} />
        )}
      </div>
    </>
  );
}
