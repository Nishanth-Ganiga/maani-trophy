import { useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuction, teamStats, nextBid, SQUAD, POINTS } from "../lib/auction";

const ROLE_EN = { wicketkeeper: "Wicketkeeper", batsman: "Batsman", bowler: "Bowler", allrounder: "All-rounder" };

// Admin controls for the live auction (English). Every action runs on the server and only works for admins.
export default function AuctionAdmin() {
  const { state, players, teams, error, loaded, reload } = useAuction();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const teamById = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, t])), [teams]);
  const stats = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, teamStats(t, players)])), [teams, players]);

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

  const reset = () => {
    if (window.prompt("This erases ALL auction results and sets every player back to waiting. Type RESET to continue.") !== "RESET") return;
    call("auction_reset", {}, "Auction was reset.");
  };

  const roundOver = state.round === 1 ? pending === 0 : unsold === 0;
  const st = state.status;

  return (
    <div className="aa">
      <h3 className="slots-title">Live Auction control</h3>
      {msg && <div className={"msg " + (msg.ok ? "ok" : "err")}>{msg.text}</div>}

      <div className="aa-bar">
        <span className={"aa-pill " + st}>{st === "live" ? "● LIVE" : st === "ended" ? "ENDED" : "NOT STARTED"}</span>
        <span className="aa-pill">Round {state.round}</span>
        <span>Waiting: <b>{pending}</b></span>
        <span>Unsold (for round 2): <b>{unsold}</b></span>
        <span>Sold: <b>{sold}</b></span>
        <span>Final unsold: <b>{final}</b></span>
        <span>Absent: <b>{absent}</b></span>
      </div>
      <div className="aa-bar">
        {st !== "live" && <button className="btn small" disabled={busy} onClick={() => call("auction_set_status", { new_status: "live" }, "Auction is LIVE for the public.")}>▶ Start / resume auction</button>}
        {st === "live" && <button className="btn small ghost" disabled={busy} onClick={() => call("auction_set_status", { new_status: "not_started" }, "Public page now shows 'not started'.")}>⏸ Pause (hide live view)</button>}
        {st === "live" && state.round === 1 && roundOver && !current && <button className="btn small" disabled={busy} onClick={() => call("auction_start_round2", {}, "Round 2 started.")}>➡ Start round 2 (unsold players)</button>}
        {st === "live" && !current && roundOver && state.round === 2 && <button className="btn small" disabled={busy} onClick={() => call("auction_set_status", { new_status: "ended" }, "Auction ended.")}>🏁 End auction</button>}
        <button className="btn small ghost" disabled={busy} onClick={() => call("auction_undo_last", {}, "Last decision undone - the player is current again.")}>↶ Undo last Sold/Unsold</button>
        <button className="btn small ghost" onClick={results}>Download results CSV</button>
      </div>

      {st === "live" && (
        <div className="aa-main">
          <div className="aa-cur">
            {current ? (
              <>
                <div className="aa-photo">{current.photo_url && <img src={current.photo_url} alt="" />}</div>
                <div>
                  <div className="aa-name">#{current.no} {current.full_name}</div>
                  <div className="sub" style={{ margin: 0 }}>{ROLE_EN[current.role]}</div>
                  <div className="aa-bid">Bid: <b>{holder ? state.current_bid : "—"}</b> {holder ? <>by <b>{holder.team_name}</b></> : "(base price 1, no bid yet)"}</div>
                  <div className="aa-actions">
                    <button className="btn small" disabled={busy || !holder} onClick={() => call("auction_sold", {}, "Sold!")}>✅ SOLD to {holder?.team_name || "…"} for {holder ? state.current_bid : "…"}</button>
                    <button className="btn small danger" disabled={busy || !!holder} onClick={() => call("auction_unsold", {}, "Marked unsold.")}>❌ Unsold</button>
                    <button className="btn small ghost" disabled={busy || !holder} onClick={() => call("auction_clear_bid", {})}>Clear bids</button>
                  </div>
                </div>
              </>
            ) : (
              <div>
                <button className="btn" disabled={busy || roundOver} onClick={() => call("auction_draw", {})}>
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
                    <button key={t.id} className={"aa-team" + (same ? " hold" : "")} disabled={busy || full || tooHigh || same} onClick={() => call("auction_bid", { team: t.id })}>
                      <b>{t.team_name}</b>
                      <span>{s.left} pts · {s.count}/{SQUAD} · max {Math.max(s.maxBid, 0)}</span>
                      <em>{same ? "highest" : full ? "squad full" : tooHigh ? "cannot afford" : `bid ${nb}`}</em>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      <h3 className="slots-title" style={{ marginTop: "1.6rem" }}>Teams ({POINTS} points each)</h3>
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

      <h3 className="slots-title" style={{ marginTop: "1.6rem" }}>Mark players absent</h3>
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

      <button className="btn small danger" style={{ marginTop: "1.4rem" }} disabled={busy} onClick={reset}>Reset whole auction (practice only)</button>
    </div>
  );
}
