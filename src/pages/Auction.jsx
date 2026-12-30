import { useEffect, useMemo, useRef, useState } from "react";
import Navbar from "../components/Navbar";
import { supabaseReady } from "../lib/supabase";
import { useAuction, teamStats, ROLE_KN, POINTS, SQUAD, AUCTION_START, PLAYERS_VISIBLE, useNow, photoOf } from "../lib/auction";
import { NotConfigured } from "./Shared";
import { Highlights, FinalSquads } from "./AuctionFinal";
import { unlockAudio, playSold } from "../lib/sound";
import "./Pages.css";
import "./Auction.css";

const DAY = 86400000;

const Logo = ({ t, size = 44 }) =>
  t?.logo_url ? <img className="au-logo" src={t.logo_url} alt="" style={{ width: size, height: size }} />
              : <span className="au-logo au-logo-empty" style={{ width: size, height: size }}>🏏</span>;

function Countdown() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const diff = AUCTION_START.getTime() - now;
  if (diff <= 0) return <p className="au-sub">ಹರಾಜು ಆರಂಭವಾಗಲಿದೆ… ದಯವಿಟ್ಟು ಕಾಯಿರಿ 🙏</p>;
  const d = Math.floor(diff / DAY), h = Math.floor((diff % DAY) / 3600000), m = Math.floor((diff % 3600000) / 60000), s = Math.floor((diff % 60000) / 1000);
  return (
    <div className="au-count">
      {[[d, "ದಿನ"], [h, "ಗಂಟೆ"], [m, "ನಿಮಿಷ"], [s, "ಸೆಕೆಂಡ್"]].map(([n, l]) => (
        <div key={l}><b>{String(n).padStart(2, "0")}</b><span>{l}</span></div>
      ))}
    </div>
  );
}

function PlayerCard({ p, children, shuffling, landed }) {
  return (
    <div className={"au-player" + (shuffling ? " shuffling" : "") + (landed ? " landed" : "")}>
      <div className="au-photo">{photoOf(p) && <img src={photoOf(p)} alt="" decoding="async" />}</div>
      <div className="au-pname">{p?.full_name}</div>
      <div className="au-prole">{ROLE_KN[p?.role] || ""}{p ? ` · #${p.no}` : ""}</div>
      {children}
    </div>
  );
}

export default function Auction() {
  const { state, players, teams, error, loaded } = useAuction();
  const now = useNow();
  const listsOpen = now >= PLAYERS_VISIBLE.getTime() || (!!state && state.status !== "not_started"); // opens at 7 AM on 3 Jan, or as soon as the auction is started
  const teamById = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, t])), [teams]);
  const current = state?.current_player_id ? players.find((p) => p.id === state.current_player_id) : null;
  const ended = listsOpen && state?.status === "ended" && players.some((p) => p.auction_status === "sold");
  const holder = state?.current_team_id ? teamById[state.current_team_id] : null;
  const live = (state?.status || "not_started") === "live";
  const onBreak = state?.status === "break";
  const note = state?.note;

  const pool = useMemo(() => players.filter((p) => p.auction_status === "pending"), [players]);
  const unsoldR1 = useMemo(() => players.filter((p) => p.auction_status === "unsold"), [players]);
  const unsoldFinal = useMemo(() => players.filter((p) => p.auction_status === "unsold_final"), [players]);
  const decided = useMemo(
    () => players.filter((p) => p.decided_at).sort((a, b) => new Date(b.decided_at) - new Date(a.decided_at)),
    [players]
  );
  const last = decided[0];

  // --- "SOLD" sound (only when the visitor has switched it on) ---
  const [soundOn, setSoundOn] = useState(() => { try { return localStorage.getItem("au-sound") === "1"; } catch { return false; } });
  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    try { localStorage.setItem("au-sound", next ? "1" : "0"); } catch { /* ignore */ }
    if (next) { unlockAudio(); playSold(); }
  };
  useEffect(() => {
    if (!soundOn) return;
    const unlock = () => unlockAudio();   // a remembered "on" still needs one tap after the page opens
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, [soundOn]);
  const soldKey = last && last.auction_status === "sold" ? last.id + "|" + last.decided_at : null;
  const prevSold = useRef(undefined);
  useEffect(() => {
    if (!loaded) return;
    if (prevSold.current === undefined) { prevSold.current = soldKey; return; } // do not play for old sales when the page opens
    if (soldKey && soldKey !== prevSold.current && soundOn) playSold();
    prevSold.current = soldKey;
  }, [soldKey, loaded, soundOn]);
  const soundBtn = (
    <button className={"au-fsbtn au-soundbtn" + (soundOn ? " on" : "")} onClick={toggleSound} aria-pressed={soundOn}>
      {soundOn ? "🔊 ಧ್ವನಿ ಆನ್" : "🔇 ಧ್ವನಿ ಆಫ್"}
    </button>
  );

  // --- random draw reveal ---
  // The server picks the player instantly, but the page never shows that player until the reveal is over:
  // while `pending` is true we only show a spinning reel of OTHER players, then land on the picked one.
  const [revealed, setRevealed] = useState(null); // last draw number whose reveal has finished (null = page just opened)
  const [phase, setPhase] = useState(null);       // "spin" | "land" | null
  const [spinId, setSpinId] = useState(null);
  const pending = !!state && revealed !== null && state.draw_no !== revealed && state.round === 1 && !!state.current_player_id;
  const candRef = useRef([]);
  candRef.current = (() => {
    const others = pool.filter((p) => p.id !== state?.current_player_id);
    return others.length >= 3 ? others : players.filter((p) => p.id !== state?.current_player_id && p.auction_status !== "absent");
  })();
  const deckRef = useRef([]); // a small fixed set of faces for the spinning reel (keeps data use low: they stay cached)
  const currentId = state?.current_player_id;
  const drawNo = state?.draw_no;
  useEffect(() => {
    if (drawNo === undefined) return;
    if (revealed === null) { setRevealed(drawNo); return; }   // opened mid-auction: no replay
    if (drawNo === revealed) return;
    if (state.round !== 1 || !currentId) { setRevealed(drawNo); return; } // round 2 is list order - nothing to shuffle
    let alive = true, t = null, delay = 70, lastId = null;
    if (deckRef.current.length < 6) {
      deckRef.current = [...candRef.current].sort(() => Math.random() - 0.5).slice(0, 10);
    }
    setPhase("spin"); setSpinId(null);
    const tick = () => {
      if (!alive) return;
      const list = deckRef.current.filter((p) => p.id !== lastId && p.id !== currentId);
      if (list.length) { lastId = list[Math.floor(Math.random() * list.length)].id; setSpinId(lastId); }
      delay *= 1.1;
      if (delay < 540) t = setTimeout(tick, delay);
      else {
        setSpinId(currentId); setPhase("land");
        t = setTimeout(() => { if (!alive) return; setPhase(null); setSpinId(null); setRevealed(drawNo); }, 2600);
      }
    };
    tick();
    return () => { alive = false; clearTimeout(t); };
  }, [drawNo, revealed]); // eslint-disable-line react-hooks/exhaustive-deps
  const spinPlayer = pending && spinId ? players.find((p) => p.id === spinId) : null;
  const burst = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ a: (360 / 26) * i + (i % 2) * 7, d: 38 + (i % 5) * 9, c: ["#FFBC0D", "#fff", "#ff7a1a", "#ffd25a"][i % 4] })), []);

  const stats = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, teamStats(t, players)])), [teams, players]);
  const soldCount = players.filter((p) => p.auction_status === "sold").length;

  // --- full screen "live only" view ---
  const [full, setFull] = useState(false);
  const fsRef = useRef(null);
  useEffect(() => {
    if (!full) return;
    const el = fsRef.current;
    const req = el?.requestFullscreen || el?.webkitRequestFullscreen;
    if (req) { try { Promise.resolve(req.call(el)).catch(() => {}); } catch { /* falls back to the overlay */ } }
    const onFs = () => { if (!document.fullscreenElement && !document.webkitFullscreenElement) setFull(false); };
    const onKey = (e) => { if (e.key === "Escape") setFull(false); };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      const ex = document.exitFullscreen || document.webkitExitFullscreen;
      if ((document.fullscreenElement || document.webkitFullscreenElement) && ex) { try { Promise.resolve(ex.call(document)).catch(() => {}); } catch { /* ignore */ } }
    };
  }, [full]);
  useEffect(() => { if (!live && !onBreak) setFull(false); }, [live, onBreak]);

  const renderStage = (big) => (
    <>
      <div className="au-round">{state.round === 1 ? "ಸುತ್ತು 1 · ಯಾದೃಚ್ಛಿಕ ಡ್ರಾ 🎲" : "ಸುತ್ತು 2 · ಮಾರಾಟವಾಗದ ಆಟಗಾರರು (ಪಟ್ಟಿಯ ಕ್ರಮದಲ್ಲಿ)"}</div>
            {pending ? (
              <div className={"au-reel " + phase}>
                <div className="au-reel-head">{phase === "land" ? "🎉 ಆಯ್ಕೆಯಾದ ಆಟಗಾರ!" : "🎲 ಡ್ರಾ ನಡೆಯುತ್ತಿದೆ…"}</div>
                <PlayerCard key={(spinPlayer?.id || "x") + phase} p={spinPlayer} shuffling={phase === "spin"} landed={phase === "land"}>
                  {phase === "land" && <div className="au-burst">{burst.map((b, i) => <i key={i} style={{ "--a": b.a + "deg", "--d": b.d + "vmin", background: b.c }} />)}</div>}
                </PlayerCard>
              </div>
            ) : current ? (
              <PlayerCard p={current}>
                <div className="au-bid">
                  <span>ಪ್ರಸ್ತುತ ಬಿಡ್</span>
                  <b key={state.current_bid} className="au-bidnum">{holder ? state.current_bid : "—"}</b>
                  <small>ಮೂಲ ಬೆಲೆ 1</small>
                </div>
                <div className="au-holder">
                  {holder ? (<><Logo t={holder} size={big ? 64 : 36} /> <span>{holder.team_name}</span></>) : <span>ಇನ್ನೂ ಯಾರೂ ಬಿಡ್ ಮಾಡಿಲ್ಲ</span>}
                </div>
              </PlayerCard>
            ) : (
              <div className="au-wait">
                {last && (
                  <div className="au-last">
                    <small>ಕೊನೆಯ ಫಲಿತಾಂಶ</small>
                    <PlayerCard p={last}>
                      {last.auction_status === "sold" ? (
                        <div className="au-sold"><span>✅ ಮಾರಾಟವಾಯಿತು</span><b><Logo t={teamById[last.sold_team_id]} size={26} /> {teamById[last.sold_team_id]?.team_name} · {last.sold_price} ಪಾಯಿಂಟ್ಸ್</b></div>
                      ) : <div className="au-unsold">❌ ಮಾರಾಟವಾಗಿಲ್ಲ</div>}
                    </PlayerCard>
                  </div>
                )}
                <p className="au-sub">ಮುಂದಿನ ಆಟಗಾರನಿಗಾಗಿ ಕಾಯಲಾಗುತ್ತಿದೆ…</p>
              </div>
            )}
    </>
  );

  // when the live card scrolls out of view (e.g. someone browsing the teams), keep a small live bar at the bottom
  const stageRef = useRef(null);
  const [stageSeen, setStageSeen] = useState(true);
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setStageSeen(e.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [live]);
  const barPlayer = !pending && current ? current : null;

  return (
    <div className="page au-page">
      <Navbar />
      <div className="au-wrap">
        <div className="au-head">
          <h1>ಲೈವ್ ಹರಾಜು {live && <span className="au-live">● LIVE</span>}</h1>
          <p><b>ಮಾಣಿ ಟ್ರೋಫಿ 2027</b><br />ದರ್ಖಾಸ್ತ್ ಕಾಲೋನಿ ಗೆಳೆಯರ ಬಳಗ</p>
        </div>

        <NotConfigured />
        {!loaded && <div className="au-skel" aria-hidden="true"><i /><i /><i /></div>}
        {supabaseReady && error && (
          <div className="msg err">ಹರಾಜಿನ ಮಾಹಿತಿ ಲೋಡ್ ಆಗಲಿಲ್ಲ. ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.<br /><small style={{ opacity: .7 }}>{error}</small></div>
        )}

        <div className="au-rules">
          <span>🎯 ಪ್ರತಿ ತಂಡಕ್ಕೆ <b>{POINTS}</b> ಪಾಯಿಂಟ್ಸ್</span>
          <span>👥 ಹರಾಜಿನಲ್ಲಿ <b>{SQUAD}</b> ಆಟಗಾರರು + 1 ಐಕಾನ್ = 9</span>
          <span>💰 ಮೂಲ ಬೆಲೆ <b>1</b> · ಪ್ರತಿ ಬಿಡ್ <b>+1</b></span>
        </div>

        {note && !onBreak && <div className="au-announce">📢 {note}</div>}

        {onBreak && (
          <div className="au-banner au-break">
            <h2>☕ ವಿರಾಮ</h2>
            <p className="au-sub">{note || "ಹರಾಜು ಶೀಘ್ರದಲ್ಲೇ ಮುಂದುವರಿಯುತ್ತದೆ."}</p>
            <button className="au-fsbtn" style={{ marginTop: ".8rem" }} onClick={() => setFull(true)}>⛶ ಪೂರ್ಣ ಪರದೆಯಲ್ಲಿ ನೋಡಿ</button>
          </div>
        )}

        {loaded && !live && !onBreak && (state?.status === "ended" ? (
          <div className="au-banner">🏆 ಹರಾಜು ಮುಕ್ತಾಯವಾಗಿದೆ! ಕೆಳಗೆ ತಂಡಗಳ ಅಂತಿಮ ಆಟಗಾರರ ಪಟ್ಟಿ ನೋಡಿ.</div>
        ) : (
          <div className="au-banner">
            <h2>ಹರಾಜು ದಿನಾಂಕ: 3 ಜನವರಿ 2027 · ಬೆಳಿಗ್ಗೆ 9:30</h2>
            <p className="au-sub">ಬೆಳಿಗ್ಗೆ 9:30 ನಿಗದಿತ ಸಮಯ.</p>
            <Countdown />
          </div>
        ))}

        {live && (
          <section className="au-stage" ref={stageRef}>
            <div className="au-tools">
              {soundBtn}
              <button className="au-fsbtn" onClick={() => setFull(true)} aria-label="ಪೂರ್ಣ ಪರದೆ">⛶ ಪೂರ್ಣ ಪರದೆಯಲ್ಲಿ ನೋಡಿ</button>
            </div>
            {renderStage(false)}
          </section>
        )}

        {listsOpen && players.length > 0 && state?.status !== "not_started" && (
          <section className="au-stats">
            <div><b>{soldCount}</b><span>ಮಾರಾಟವಾದವರು</span></div>
            <div><b>{pool.length + (state?.round === 2 ? unsoldR1.length : 0)}</b><span>ಉಳಿದಿರುವವರು</span></div>
            <div><b>{unsoldR1.length + unsoldFinal.length}</b><span>ಮಾರಾಟವಾಗದವರು</span></div>
            <div className="au-progress" aria-hidden="true"><i style={{ width: Math.round(((soldCount + unsoldFinal.length) / Math.max(1, players.filter((p) => p.auction_status !== "absent").length)) * 100) + "%" }} /></div>
          </section>
        )}

        {ended && (<><Highlights teams={teams} players={players} /><FinalSquads teams={teams} players={players} /></>)}

        {!ended && (
        <section className="au-card">
          <h2>🏏 ತಂಡಗಳು</h2>
          {teams.length === 0 && <p className="au-sub">ತಂಡಗಳ ಮಾಹಿತಿ ಶೀಘ್ರದಲ್ಲೇ…</p>}
          <div className="au-teams">
            {teams.map((t) => {
              const st = stats[t.id];
              return (
                <details className={"au-team" + (holder?.id === t.id ? " hold" : "")} key={t.id}>
                  <summary>
                    <Logo t={t} />
                    <div className="au-tinfo">
                      <b>{t.team_name}{holder?.id === t.id && <em className="au-hot">🔥 ಅತ್ಯಧಿಕ ಬಿಡ್</em>}</b>
                      <small>{st.count}/{SQUAD} ಆಟಗಾರರು</small>
                      <small className="au-max">{st.need <= 0 ? "ತಂಡ ಪೂರ್ಣ ✅" : `ಗರಿಷ್ಠ ಬಿಡ್: ${st.maxBid}`}</small>
                    </div>
                    <div className="au-pts"><b>{st.left}</b><small>ಪಾಯಿಂಟ್ಸ್</small></div>
                  </summary>
                  <ul className="au-squad">
                    <li className="icon">
                      <span className="au-mini">{t.icon_photo_url ? <img src={t.icon_photo_url} alt="" /> : "⭐"}</span>
                      <span>{t.icon_player || "ಐಕಾನ್ ಆಟಗಾರ"}</span><em>⭐ ಐಕಾನ್</em>
                    </li>
                    {st.bought.map((p) => (
                      <li key={p.id}>
                        <span className="au-mini">{photoOf(p) && <img src={photoOf(p)} alt="" loading="lazy" decoding="async" />}</span>
                        <span>{p.full_name}</span><em>{p.sold_price}</em>
                      </li>
                    ))}
                    {st.bought.length === 0 && <li className="none">ಇನ್ನೂ ಆಟಗಾರರಿಲ್ಲ</li>}
                  </ul>
                </details>
              );
            })}
          </div>
        </section>
        )}

        {listsOpen ? (
          <>
        <section className="au-card">
          <h2>📜 ಮಾರಾಟದ ಪಟ್ಟಿ ({soldCount})</h2>
          {decided.length === 0 && <p className="au-sub">ಇನ್ನೂ ಯಾವುದೇ ಮಾರಾಟ ನಡೆದಿಲ್ಲ.</p>}
          <ul className="au-log">
            {decided.map((p, i) => (
              <li key={p.id} className={(p.auction_status === "sold" ? "" : "no ") + (i === 0 ? "first" : "")}>
                <span className="au-mini">{photoOf(p) && <img src={photoOf(p)} alt="" loading="lazy" decoding="async" />}</span>
                <div className="au-lmain">
                  <b>{p.full_name}</b>
                  {p.auction_status === "sold"
                    ? <small><Logo t={teamById[p.sold_team_id]} size={18} /> {teamById[p.sold_team_id]?.team_name}</small>
                    : <small>{p.auction_status === "unsold" ? "ಮಾರಾಟವಾಗಿಲ್ಲ · 2ನೇ ಸುತ್ತಿಗೆ" : "ಮಾರಾಟವಾಗಿಲ್ಲ"}</small>}
                </div>
                {p.auction_status === "sold" ? <span className="au-price">{p.sold_price}</span> : <span className="au-price none">—</span>}
              </li>
            ))}
          </ul>
        </section>

        <section className="au-card">
          <details>
            <summary className="au-sum">🎟️ ಡ್ರಾದಲ್ಲಿ ಉಳಿದಿರುವ ಆಟಗಾರರು: <b>{pool.length}</b></summary>
            <ul className="au-pool">
              {pool.map((p) => <li key={p.id} className={!pending && p.id === state?.current_player_id ? "now" : ""}>#{p.no} {p.full_name}</li>)}
            </ul>
          </details>
          {unsoldR1.length > 0 && (
            <details>
              <summary className="au-sum">🔁 2ನೇ ಸುತ್ತಿಗಾಗಿ (ಮಾರಾಟವಾಗದವರು): <b>{unsoldR1.length}</b></summary>
              <ul className="au-pool">{unsoldR1.map((p) => <li key={p.id}>#{p.no} {p.full_name}</li>)}</ul>
            </details>
          )}
          {unsoldFinal.length > 0 && (
            <details>
              <summary className="au-sum">❌ ಅಂತಿಮವಾಗಿ ಮಾರಾಟವಾಗದವರು: <b>{unsoldFinal.length}</b></summary>
              <ul className="au-pool">{unsoldFinal.map((p) => <li key={p.id}>#{p.no} {p.full_name}</li>)}</ul>
            </details>
          )}
        </section>
          </>
        ) : (
          <section className="au-card au-locked">
            <h2>🔒 ಆಟಗಾರರ ಪಟ್ಟಿ</h2>
            <p className="au-sub">ಹರಾಜಿನ ಆಟಗಾರರ ಪಟ್ಟಿ ಮತ್ತು ಫೋಟೋಗಳು <b>3 ಜನವರಿ 2027 ರಂದು ಬೆಳಿಗ್ಗೆ 7:00 ಗಂಟೆಯಿಂದ</b> ಈ ಪುಟದಲ್ಲಿ ಕಾಣಿಸಲಿವೆ.</p>
          </section>
        )}

        <section className="au-card">
          <details>
            <summary className="au-sum">🎲 ಡ್ರಾ ಹೇಗೆ ನಡೆಯುತ್ತದೆ?</summary>
          <ol className="au-how">
            <li>ಡ್ರಾದಲ್ಲಿ ಉಳಿದಿರುವ ಎಲ್ಲಾ ಆಟಗಾರರ ಹೆಸರುಗಳು ಈ ಪುಟದಲ್ಲಿ ಎಲ್ಲರಿಗೂ ಕಾಣುತ್ತವೆ.</li>
            <li>ನಿರ್ವಾಹಕರು ಒಂದು ಬಟನ್ ಒತ್ತಿದಾಗ ಸಿಸ್ಟಮ್ ತಾನಾಗಿಯೇ ಒಬ್ಬ ಆಟಗಾರನನ್ನು ಯಾದೃಚ್ಛಿಕವಾಗಿ ಆರಿಸುತ್ತದೆ — ಯಾರನ್ನು ಆರಿಸಬೇಕೆಂದು ಯಾರೂ ನಿರ್ಧರಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.</li>
            <li>ಆಟಗಾರರ ಫೋಟೋಗಳು ವೇಗವಾಗಿ ಬದಲಾಗಿ, ನಿಧಾನವಾಗಿ ನಿಂತಾಗ ಆರಿಸಿದ ಆಟಗಾರ ಕಾಣುತ್ತಾರೆ.</li>
            <li>ಆರಿಸಿದ ಆಟಗಾರ ಡ್ರಾ ಪಟ್ಟಿಯಿಂದ ಹೊರಹೋಗುತ್ತಾರೆ. ಎಲ್ಲರಿಗೂ ಸಮಾನ ಅವಕಾಶ.</li>
            <li>ಮಾರಾಟವಾಗದ ಆಟಗಾರರು 2ನೇ ಸುತ್ತಿನಲ್ಲಿ ಪಟ್ಟಿಯ ಕ್ರಮದಲ್ಲಿ ಮತ್ತೆ ಮೂಲ ಬೆಲೆ 1 ರಿಂದ ಬರುತ್ತಾರೆ.</li>
          </ol>
          </details>
        </section>

      </div>
      {live && barPlayer && !stageSeen && !full && (
        <button className="au-livebar" onClick={() => stageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>
          <span className="au-mini">{photoOf(barPlayer) && <img src={photoOf(barPlayer)} alt="" />}</span>
          <span className="au-lb-name"><small>ಈಗ ಹರಾಜಿನಲ್ಲಿ</small><b>{barPlayer.full_name}</b></span>
          <span className="au-lb-bid"><b>{holder ? state.current_bid : "—"}</b><small>{holder ? holder.team_name : "ಬಿಡ್ ಇಲ್ಲ"}</small></span>
        </button>
      )}
      {full && (live || onBreak) && (
        <div className="au-full" ref={fsRef}>
          <div className="au-full-top">
            <b>ಲೈವ್ ಹರಾಜು <span className="au-live">● LIVE</span></b>
            <span>ಮಾಣಿ ಟ್ರೋಫಿ 2027</span>
            <div className="au-full-btns">
              <button onClick={toggleSound}>{soundOn ? "🔊" : "🔇"}</button>
              <button onClick={() => setFull(false)}>✕ ಮುಚ್ಚಿ</button>
            </div>
          </div>
          {note && !onBreak && <div className="au-full-note">📢 {note}</div>}
          <div className="au-full-body">
            {live ? renderStage(true) : (
              <div className="au-fullbreak"><b>☕ ವಿರಾಮ</b><p>{note || "ಹರಾಜು ಶೀಘ್ರದಲ್ಲೇ ಮುಂದುವರಿಯುತ್ತದೆ."}</p></div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
