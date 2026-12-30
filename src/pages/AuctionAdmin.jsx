import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../lib/supabase";
import { useAuction, teamStats, nextBid, photoOf, SQUAD, POINTS } from "../lib/auction";
import { makeThumb, CACHE_1Y } from "../lib/image";
import { PHOTO_BUCKET } from "../lib/options";

const ROLE_EN = { wicketkeeper: "Wicketkeeper", batsman: "Batsman", bowler: "Bowler", allrounder: "All-rounder" };

// Admin controls for the live auction (English). Every action runs on the server and only works for admins.
export default function AuctionAdmin() {
  const { state, players, teams, error, loaded, reload } = useAuction();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const teamById = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, t])), [teams]);
  const stats = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, teamStats(t, players)])), [teams, players]);
  const [breakMsg, setBreakMsg] = useState("ವಿರಾಮ — ಶೀಘ್ರದಲ್ಲೇ ಮುಂದುವರಿಯುತ್ತದೆ");
  const [announce, setAnnounce] = useState("");
  const [jumpTeam, setJumpTeam] = useState("");
  const [jumpPrice, setJumpPrice] = useState("");
  const [typed, setTyped] = useState("");
  const actions = useRef({});

  // keyboard shortcuts: D = draw, S = sold, U = unsold, C = clear bids, number keys = team slot bids
  useEffect(() => {
    let buf = "", timer = null;
    const reset = () => { buf = ""; setTyped(""); clearTimeout(timer); };
    const fire = (n) => { reset(); actions.current.bidSlot?.(n); };
    const digit = (d) => {
      if (buf === "1") {
        const n = 10 + d;
        if (n <= 16) return fire(n);
        fire(1);
      }
      if (d === 0) return;
      if (d >= 2) return fire(d);
      buf = "1"; setTyped("1");
      clearTimeout(timer);
      timer = setTimeout(() => fire(1), 700);
    };
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea" || e.target.isContentEditable) return;
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); return digit(Number(e.key)); }
      if (e.key === "Enter" && buf) { e.preventDefault(); return fire(Number(buf)); }
      const k = e.key.toLowerCase();
      const a = actions.current;
      if (k === "d") a.draw?.();
      else if (k === "s") a.sold?.();
      else if (k === "u") a.unsold?.();
      else if (k === "c") a.clear?.();
      else if (k === "b" || k === "z") a.undoBid?.();
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(timer); };
  }, []);

  if (!loaded) return <p className="sub">Loading auction…</p>;
  if (error || !state) {
    return (
      <div className="msg err">
        Auction is not set up yet ({error || "no data"}). Run <b>supabase/auction.sql</b> once in the Supabase SQL Editor, then press Refresh.
      </div>
    );
  }

  const current = state.current_player_id ? players.find((p) => p.id === state.current_player_id) : null;
  const holder = state.current_team_id ? teamById[state.current_team_id] : null;
  const count = (s) => players.filter((p) => p.auction_status === s).length;
  const pending = count("pending"), unsold = count("unsold"), sold = count("sold"), absent = count("absent"), final = count("unsold_final");

  const call = async (fn, args, ok) => {
    setBusy(true); setMsg(null);
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(false);
    if (e) { setMsg({ ok: false, text: e.message }); window.scrollTo({ top: 0, behavior: "smooth" }); window.alert("Failed: " + e.message); }
    else if (ok) setMsg({ ok: true, text: ok });
    reload();
  };

  const results = () => {
    const rows = players.filter((p) => p.auction_status === "sold").sort((a, b) => (teamById[a.sold_team_id]?.slot || 99) - (teamById[b.sold_team_id]?.slot || 99));
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = "﻿" + ["Team,Player,Role,Price", ...rows.map((p) => [teamById[p.sold_team_id]?.team_name, p.full_name, ROLE_EN[p.role], p.sold_price].map(esc).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "auction-results.csv"; a.click();
  };

  // full copy of everything (players incl. mobile numbers, teams, auction state and the activity log) to keep safe
  const backup = async () => {
    setBusy(true);
    const [p, t, a, l] = await Promise.all([
      supabase.from("players").select("*").order("created_at"),
      supabase.from("teams").select("*").order("slot"),
      supabase.from("auction_state").select("*"),
      supabase.from("auction_log").select("*").order("id"),
    ]);
    setBusy(false);
    const err = p.error || t.error || a.error || l.error;
    if (err) return window.alert("Backup failed: " + err.message);
    const data = { saved_at: new Date().toISOString(), players: p.data, teams: t.data, auction_state: a.data, activity_log: l.data };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    link.download = "maani-auction-backup-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".json";
    link.click();
    setMsg({ ok: true, text: `Backup saved: ${p.data.length} players, ${t.data.length} teams, ${l.data.length} log entries.` });
  };

  const reset = () => {
    if (window.prompt("This erases ALL auction results and sets every player back to waiting. Type RESET to continue.") !== "RESET") return;
    call("auction_reset", {}, "Auction was reset.");
  };

  const roundOver = state.round === 1 ? pending === 0 : unsold === 0;
  const st = state.status;

  // what the keyboard shortcuts do right now (read by the key listener above)
  actions.current = {
    draw: () => { if (st === "live" && !current && !roundOver && !busy) call("auction_draw", {}); },
    sold: () => { if (current && holder && !busy) call("auction_sold", {}, "Sold!"); },
    unsold: () => { if (current && !holder && !busy) call("auction_unsold", {}, "Marked unsold."); },
    clear: () => { if (current && holder && !busy) call("auction_clear_bid", {}); },
    undoBid: () => { if (current && holder && !busy) call("auction_undo_bid", {}, "Last bid undone."); },
    bidSlot: (n) => {
      const t = teams.find((x) => x.slot === n);
      if (!current || st !== "live" || !t || busy) return;
      const s = stats[t.id];
      if (s.need <= 0 || nextBid(state) > s.maxBid || state.current_team_id === t.id) {
        return setMsg({ ok: false, text: `Team ${n} (${t.team_name}) cannot bid now.` });
      }
      call("auction_bid", { team: t.id });
    },
  };

  return (
    <div className="aa">
      <h3 className="slots-title">Live Auction control</h3>
      {msg && <div className={"msg " + (msg.ok ? "ok" : "err")}>{msg.text}</div>}

      <div className="aa-bar">
        <span className={"aa-pill " + st}>{st === "live" ? "● LIVE" : st === "break" ? "☕ BREAK" : st === "ended" ? "ENDED" : "NOT STARTED"}</span>
        <span className="aa-pill">Round {state.round}</span>
        <span>Waiting: <b>{pending}</b></span>
        <span>Unsold (for round 2): <b>{unsold}</b></span>
        <span>Sold: <b>{sold}</b></span>
        <span>Final unsold: <b>{final}</b></span>
        <span>Absent: <b>{absent}</b></span>
      </div>
      <div className="aa-bar">
        {(st === "not_started" || st === "ended") && <button className="btn small" disabled={busy} onClick={() => call("auction_set_status", { new_status: "live" }, "Auction is LIVE for the public.")}>▶ Start / resume auction</button>}
        {st === "break" && <button className="btn small" disabled={busy} onClick={async () => { await call("auction_set_status", { new_status: "live" }, "Auction resumed."); await call("auction_set_note", { msg: "" }); }}>▶ End break - resume auction</button>}
        {st === "live" && (
          <>
            <input className="aa-text" value={breakMsg} onChange={(e) => setBreakMsg(e.target.value)} placeholder="Break message shown to everyone" />
            <button className="btn small ghost" disabled={busy} onClick={async () => { await call("auction_set_note", { msg: breakMsg }); await call("auction_set_status", { new_status: "break" }, "Break started - the public page shows your message."); }}>☕ Start break</button>
          </>
        )}
        {st === "live" && state.round === 1 && roundOver && !current && <button className="btn small" disabled={busy} onClick={() => call("auction_start_round2", {}, "Round 2 started.")}>➡ Start round 2 (unsold players)</button>}
        {st === "live" && !current && (roundOver || state.round === 2) && <button className="btn small" disabled={busy} onClick={() => { if (roundOver || window.confirm("Players are still waiting in the pool. End the auction anyway? (Start/resume brings it back.)")) call("auction_set_status", { new_status: "ended" }, "Auction ended."); }}>🏁 End auction</button>}
        <button className="btn small ghost" disabled={busy} onClick={() => call("auction_undo_last", {}, "Last decision undone - the player is current again.")}>↶ Undo last Sold/Unsold</button>
        <button className="btn small ghost" onClick={results}>Download results CSV</button>
        <button className="btn small ghost" disabled={busy} onClick={backup}>💾 Full backup (JSON)</button>
      </div>
      <div className="aa-bar">
        <input className="aa-text" value={announce} onChange={(e) => setAnnounce(e.target.value)} placeholder="Announcement for everyone (e.g. Lunch at 1:30 PM)" />
        <button className="btn small" disabled={busy || !announce.trim()} onClick={() => call("auction_set_note", { msg: announce }, "Announcement is on the public page.")}>📢 Post</button>
        <button className="btn small ghost" disabled={busy || !state.note} onClick={() => call("auction_set_note", { msg: "" }, "Message cleared.")}>Clear message</button>
        {state.note && <span className="sub" style={{ margin: 0 }}>Showing: “{state.note}”</span>}
      </div>
      <p className="aa-keys">⌨️ Keys: <b>D</b> draw · <b>S</b> sold · <b>U</b> unsold · <b>B</b> undo last bid · <b>C</b> clear all bids · team number = bid for that team (type <b>12</b> for team 12; <b>1</b> waits a moment){typed && <b className="aa-typed"> — typing team {typed}…</b>}</p>

      {(st === "live" || st === "break") && (
        <div className="aa-main">
          <div className="aa-cur">
            {current ? (
              <>
                <div className="aa-photo">{photoOf(current) && <img src={photoOf(current)} alt="" />}</div>
                <div>
                  <div className="aa-name">#{current.no} {current.full_name}</div>
                  <div className="sub" style={{ margin: 0 }}>{ROLE_EN[current.role]}</div>
                  <div className="aa-bid">Bid: <b>{holder ? state.current_bid : "—"}</b> {holder ? <>by <b>{holder.team_name}</b></> : "(base price 1, no bid yet)"}</div>
                  <div className="aa-actions">
                    <button className="btn small" disabled={busy || !holder} onClick={() => call("auction_sold", {}, "Sold!")}>✅ SOLD to {holder?.team_name || "…"} for {holder ? state.current_bid : "…"}</button>
                    <button className="btn small danger" disabled={busy || !!holder} onClick={() => call("auction_unsold", {}, "Marked unsold.")}>❌ Unsold</button>
                    <button className="btn small ghost" disabled={busy || !holder} onClick={() => call("auction_undo_bid", {}, "Last bid undone.")}>↶ Undo bid</button>
                    <button className="btn small ghost" disabled={busy || !holder} onClick={() => call("auction_clear_bid", {})}>Clear all bids</button>
                  </div>
                </div>
              </>
            ) : (
              <div>
                <button className="btn" disabled={busy || roundOver || st !== "live"} onClick={() => call("auction_draw", {})}>
                  {state.round === 1 ? "🎲 Draw next player (random)" : "➡ Next unsold player (list order)"}
                </button>
                {roundOver && <p className="sub" style={{ marginTop: ".6rem" }}>No players left in this round.</p>}
              </div>
            )}
          </div>

          {current && (
            <>
              <p className="sub" style={{ margin: ".6rem 0" }}>Tap the team that calls the next bid (+1). First bid = base price 1.</p>
              <div className="aa-teams">
                {teams.map((t) => {
                  const s = stats[t.id];
                  const nb = nextBid(state);
                  const full = s.need <= 0;
                  const tooHigh = nb > s.maxBid;
                  const same = state.current_team_id === t.id;
                  return (
                    <button key={t.id} className={"aa-team" + (same ? " hold" : "")} title={`Key: ${t.slot}`} disabled={busy || st !== "live" || full || tooHigh || same} onClick={() => call("auction_bid", { team: t.id })}>
                      <b>{t.slot}. {t.team_name}</b>
                      <span>{s.left} pts · {s.count}/{SQUAD} · max {Math.max(s.maxBid, 0)}</span>
                      <em>{same ? "highest" : full ? "squad full" : tooHigh ? "cannot afford" : `bid ${nb}`}</em>
                    </button>
                  );
                })}
              </div>
              <div className="aa-form" style={{ marginTop: ".8rem" }}>
                <select value={jumpTeam} onChange={(e) => setJumpTeam(e.target.value)}>
                  <option value="">— jump the bid: team —</option>
                  {teams.map((t) => <option key={t.id} value={t.id}>{teamLabel(t, stats)}</option>)}
                </select>
                <input type="number" min="1" value={jumpPrice} onChange={(e) => setJumpPrice(e.target.value)} placeholder="price" />
                <button className="btn small" disabled={busy || st !== "live" || !jumpTeam || !jumpPrice} onClick={async () => { await call("auction_set_bid", { team: jumpTeam, price: Number(jumpPrice) }, "Bid updated."); setJumpPrice(""); }}>Set bid</button>
              </div>
            </>
          )}
        </div>
      )}

      <details className="aa-sec" open>
        <summary>📊 Teams overview ({POINTS} points each)</summary>
      <div className="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Team</th><th>Icon player</th><th>Points left</th><th>Players</th><th>Bought</th></tr></thead>
          <tbody>
            {teams.map((t) => {
              const s = stats[t.id];
              return (
                <tr key={t.id}>
                  <td>{t.slot}</td><td>{t.team_name}</td><td>{t.icon_player || "—"}</td>
                  <td>{s.left}</td><td>{s.count}/{SQUAD}</td>
                  <td style={{ whiteSpace: "normal" }}>{s.bought.map((p) => `${p.full_name} (${p.sold_price})`).join(", ") || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </details>

      <details className="aa-sec">
        <summary>🛠 Fix a sale / fill a short squad</summary>
      <ManualAssign players={players} teams={teams} stats={stats} state={state} busy={busy} call={call} />
      <SalesEditor players={players} teams={teams} busy={busy} call={call} />
      </details>

      <details className="aa-sec">
        <summary>📄 Team squads PDF</summary>
      <p className="sub">One page per team: logo, icon player and the players bought, with prices. Works at any time, best after the auction.</p>
      <SquadsPdf teams={teams} stats={stats} />
      </details>

      <details className="aa-sec">
        <summary>🖼 Photo data saver</summary>
        <PhotoTools players={players} reload={reload} />
      </details>

      <details className="aa-sec">
        <summary>🙋 Mark players absent</summary>
      <p className="sub">Absent players are never drawn. Do this before the auction starts, for anyone who will not be there.</p>
      <div className="table-wrap" style={{ maxHeight: 360, overflowY: "auto" }}>
        <table>
          <thead><tr><th>#</th><th>Name</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.id}>
                <td>{p.no}</td><td>{p.full_name}</td><td>{p.auction_status}</td>
                <td>
                  {(p.auction_status === "pending" || p.auction_status === "unsold") && state.current_player_id !== p.id &&
                    <button className="btn small ghost" disabled={busy} onClick={() => call("auction_set_absent", { pid: p.id, absent: true })}>Mark absent</button>}
                  {p.auction_status === "absent" &&
                    <button className="btn small" disabled={busy} onClick={() => call("auction_set_absent", { pid: p.id, absent: false })}>Bring back</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </details>

      <div className="aa-danger"><span>Danger zone</span><button className="btn small danger" disabled={busy} onClick={reset}>Reset whole auction (practice only)</button></div>
    </div>
  );
}

const teamLabel = (t, stats) => `${t.slot}. ${t.team_name} (${stats?.[t.id]?.left ?? POINTS} pts, ${stats?.[t.id]?.count ?? 0}/${SQUAD})`;

// give a waiting / unsold player straight to a team
function ManualAssign({ players, teams, stats, state, busy, call }) {
  const [pid, setPid] = useState("");
  const [team, setTeam] = useState("");
  const [price, setPrice] = useState(1);
  const avail = players.filter((p) => ["pending", "unsold", "unsold_final"].includes(p.auction_status) && p.id !== state.current_player_id);
  const go = async () => {
    if (!pid || !team) return window.alert("Choose a player and a team.");
    await call("auction_assign", { pid, team, price: Number(price) }, "Player assigned.");
    setPid("");
  };
  return (
    <div className="aa-box">
      <b>Assign a player to a team</b>
      <div className="aa-form">
        <select value={pid} onChange={(e) => setPid(e.target.value)}>
          <option value="">— player —</option>
          {avail.map((p) => <option key={p.id} value={p.id}>{p.no}. {p.full_name} [{p.auction_status}]</option>)}
        </select>
        <select value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">— team —</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{teamLabel(t, stats)}</option>)}
        </select>
        <input type="number" min="1" value={price} onChange={(e) => setPrice(e.target.value)} title="Price in points" />
        <button className="btn small" disabled={busy} onClick={go}>Assign</button>
      </div>
    </div>
  );
}

// change the team / price of a sold player, or give the player back to the draw
function SalesEditor({ players, teams, busy, call }) {
  const sold = players.filter((p) => p.auction_status === "sold")
    .sort((a, b) => new Date(b.decided_at) - new Date(a.decided_at));
  if (!sold.length) return <p className="sub" style={{ marginTop: ".8rem" }}>No sold players yet.</p>;
  return (
    <div className="table-wrap" style={{ maxHeight: 380, overflowY: "auto", marginTop: ".8rem" }}>
      <table>
        <thead><tr><th>#</th><th>Player</th><th>Team</th><th>Price</th><th></th></tr></thead>
        <tbody>{sold.map((p) => <SaleRow key={p.id + p.sold_team_id + p.sold_price} p={p} teams={teams} busy={busy} call={call} />)}</tbody>
      </table>
    </div>
  );
}
function SaleRow({ p, teams, busy, call }) {
  const [team, setTeam] = useState(p.sold_team_id || "");
  const [price, setPrice] = useState(p.sold_price || 1);
  const changed = team !== p.sold_team_id || Number(price) !== p.sold_price;
  return (
    <tr>
      <td>{p.no}</td><td>{p.full_name}</td>
      <td><select value={team} onChange={(e) => setTeam(e.target.value)}>{teams.map((t) => <option key={t.id} value={t.id}>{t.team_name}</option>)}</select></td>
      <td><input type="number" min="1" value={price} onChange={(e) => setPrice(e.target.value)} style={{ width: 70 }} /></td>
      <td style={{ display: "flex", gap: ".4rem" }}>
        <button className="btn small" disabled={busy || !changed} onClick={() => call("auction_edit_sale", { pid: p.id, team, price: Number(price) }, "Sale updated.")}>Save</button>
        <button className="btn small danger" disabled={busy} onClick={() => window.confirm(`Cancel the sale of ${p.full_name} and give the player back to the draw?`) && call("auction_return_to_pool", { pid: p.id }, "Player returned to the draw.")}>Return to draw</button>
      </td>
    </tr>
  );
}

// one A4 page per team (uses the browser's Print -> Save as PDF, so Kannada text stays perfect)
function SquadsPdf({ teams, stats }) {
  const print = async () => {
    if (!teams.length) return window.alert("No teams yet.");
    const imgs = [...document.querySelectorAll(".sq-area img")];
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
    const old = document.title;
    document.title = "Maani-Trophy-Team-Squads";
    document.body.classList.add("print-teams");
    window.addEventListener("afterprint", () => { document.body.classList.remove("print-teams"); document.title = old; }, { once: true });
    window.print();
  };
  return (
    <>
      <button className="btn small" onClick={print}>Download Team Squads PDF</button>
      {createPortal(
        <div className="sq-area">
          {teams.map((t) => {
            const st = stats[t.id];
            return (
              <section className="sq-page" key={t.id}>
                <header className="sq-head">
                  {t.logo_url ? <img className="sq-logo" src={t.logo_url} alt="" /> : <div className="sq-logo sq-nologo">🏏</div>}
                  <div>
                    <div className="sq-event">ಮಾಣಿ ಟ್ರೋಫಿ 2027</div>
                    <h1 className="sq-team">{t.team_name}</h1>
                  </div>
                  <div className="sq-badge">ತಂಡ<br /><b>{t.slot}</b></div>
                </header>
                <div className="sq-icon">
                  <div className="sq-iconphoto">{t.icon_photo_url ? <img src={t.icon_photo_url} alt="" /> : <span>⭐</span>}</div>
                  <div><small>⭐ ಐಕಾನ್ ಆಟಗಾರ</small><b>{t.icon_player || "—"}</b></div>
                </div>
                <div className="sq-grid">
                  {Array.from({ length: SQUAD }, (_, i) => st.bought[i]).map((p, i) => (
                    <div className="sq-card" key={p ? p.id : "e" + i}>
                      <div className="sq-photo">{p && photoOf(p) && <img src={photoOf(p)} alt="" />}</div>
                      <b>{p ? p.full_name : "—"}</b>
                      <span>{p ? `${ROLE_EN[p.role] || ""} · ${p.sold_price} pts` : "ಆಟಗಾರ ಬಾಕಿ"}</span>
                    </div>
                  ))}
                </div>
                <footer className="sq-foot">
                  <span>ಆಟಗಾರರು: <b>{st.count + 1}/{SQUAD + 1}</b></span>
                  <span>ಖರ್ಚು: <b>{st.spent}</b></span>
                  <span>ಉಳಿದ ಪಾಯಿಂಟ್ಸ್: <b>{st.left}</b></span>
                </footer>
              </section>
            );
          })}
        </div>,
        document.body
      )}
    </>
  );
}

// make small copies of photos registered before this feature existed
function PhotoTools({ players, reload }) {
  const missing = players.filter((p) => !p.thumb_url && p.photo_url);
  const [run, setRun] = useState(null);
  const go = async () => {
    setRun({ done: 0, fail: 0, total: missing.length, err: "" });
    let done = 0, fail = 0, err = "";
    for (const p of missing) {
      try {
        let small;
        const res = await fetch(p.photo_url);
        if (!res.ok) throw new Error("download failed (" + res.status + ")");
        const blob = await res.blob();
        try { small = await makeThumb(blob); }
        catch (e1) {
          // second try: let the browser load the picture directly from its address
          try { small = await makeThumb(p.photo_url); }
          catch { throw new Error(`${e1.message} [file type: ${blob.type || "unknown"}, ${blob.size} bytes]`); }
        }
        const key = `thumb-${p.id}.jpg`;
        const up = await supabase.storage.from(PHOTO_BUCKET).upload(key, small, { contentType: "image/jpeg", cacheControl: CACHE_1Y, upsert: true });
        if (up.error) throw up.error;
        const url = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(key).data.publicUrl;
        const { error } = await supabase.from("players").update({ thumb_url: url }).eq("id", p.id);
        if (error) throw error;
        done++;
      } catch (e) { fail++; err = e.message || String(e); }
      setRun({ done, fail, total: missing.length, err });
    }
    reload();
  };
  return (
    <>
      <p className="sub">The public auction page uses a small copy (about 50 KB) of each photo, so visitors do not download 2 MB originals. New registrations get it automatically; the original stays for the PDF.</p>
      {missing.length === 0
        ? <div className="msg ok">All {players.length} players have a small photo. ✅</div>
        : <button className="btn small" disabled={run && run.done + run.fail < run.total} onClick={go}>Create small photos for {missing.length} players</button>}
      {run && <p className="sub" style={{ marginTop: ".6rem" }}>Done {run.done} / {run.total}{run.fail ? ` · failed ${run.fail} (${run.err})` : ""}</p>}
    </>
  );
}
