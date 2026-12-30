import { useState } from "react";
import { computeHighlights, teamStats, photoOf, ROLE_KN, SQUAD } from "../lib/auction";
import { squadImageBlob, highlightsImageBlob, shareOrSave, saveBlob, canShareFiles } from "../lib/shareImage";

const Logo = ({ t, size = 40 }) =>
  t?.logo_url ? <img className="au-logo" src={t.logo_url} alt="" style={{ width: size, height: size }} />
              : <span className="au-logo au-logo-empty" style={{ width: size, height: size }}>🏏</span>;

const list = (arr, f) => arr.slice(0, 2).map(f).join(", ") + (arr.length > 2 ? ` +${arr.length - 2}` : "");

function ShareButtons({ make, filename, title }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const run = async (share) => {
    setBusy(true); setMsg("");
    try {
      const blob = await make();
      if (!blob) throw new Error("no image");
      if (share) await shareOrSave(blob, filename, title); else saveBlob(blob, filename);
    } catch {
      setMsg("ಚಿತ್ರ ತಯಾರಿಸಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.");
    }
    setBusy(false);
  };
  return (
    <div className="au-sharebtns">
      {canShareFiles() && <button className="au-sbtn" disabled={busy} onClick={() => run(true)}>📲 ಹಂಚಿಕೊಳ್ಳಿ</button>}
      <button className="au-sbtn alt" disabled={busy} onClick={() => run(false)}>{busy ? "⏳ ತಯಾರಾಗುತ್ತಿದೆ…" : "📥 ಡೌನ್‌ಲೋಡ್"}</button>
      {msg && <small className="au-serr">{msg}</small>}
    </div>
  );
}

export function Highlights({ teams, players }) {
  const h = computeHighlights(teams, players);
  if (!h) return null;
  const top = h.priciest.players[0];
  return (
    <section className="au-card au-hl">
      <h2>✨ ಹರಾಜಿನ ಮುಖ್ಯಾಂಶಗಳು</h2>
      <div className="au-hlgrid">
        <div className="au-hlc">
          <span>💎 ಅತ್ಯಂತ ದುಬಾರಿ ಆಟಗಾರ</span>
          <div className="au-hlrow">
            <span className="au-mini big">{photoOf(top) && <img src={photoOf(top)} alt="" />}</span>
            <div><b>{list(h.priciest.players, (p) => p.full_name)}</b><em>{h.priciest.price} ಪಾಯಿಂಟ್ಸ್</em></div>
          </div>
        </div>
        <div className="au-hlc">
          <span>💸 ಅತಿ ಹೆಚ್ಚು ಖರ್ಚು ಮಾಡಿದ ತಂಡ</span>
          <div className="au-hlrow"><Logo t={h.spender.teams[0]} size={56} /><div><b>{list(h.spender.teams, (t) => t.team_name)}</b><em>{h.spender.spent} ಪಾಯಿಂಟ್ಸ್ ಖರ್ಚು</em></div></div>
        </div>
        <div className="au-hlc">
          <span>💰 ಹೆಚ್ಚು ಪಾಯಿಂಟ್ಸ್ ಉಳಿಸಿದ ತಂಡ</span>
          <div className="au-hlrow"><Logo t={h.saver.teams[0]} size={56} /><div><b>{list(h.saver.teams, (t) => t.team_name)}</b><em>{h.saver.left} ಪಾಯಿಂಟ್ಸ್ ಉಳಿದಿದೆ</em></div></div>
        </div>
        <div className="au-hlc">
          <span>🎯 ಅತ್ಯಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಖರೀದಿ</span>
          <div className="au-hlrow"><span className="au-mini big">🎯</span><div><b>{h.cheapest.price} ಪಾಯಿಂಟ್ಸ್</b><em>{h.cheapest.players.length} ಆಟಗಾರರು</em></div></div>
        </div>
      </div>
      <div className="au-hltot">
        <div><b>{h.totals.sold}</b><span>ಮಾರಾಟವಾದವರು</span></div>
        <div><b>{h.totals.spent}</b><span>ಒಟ್ಟು ಖರ್ಚು</span></div>
        <div><b>{h.totals.avg}</b><span>ಸರಾಸರಿ ಬೆಲೆ</span></div>
      </div>
      <ShareButtons make={() => highlightsImageBlob(h)} filename="maani-trophy-highlights.png" title="ಮಾಣಿ ಟ್ರೋಫಿ - ಹರಾಜಿನ ಮುಖ್ಯಾಂಶಗಳು" />
    </section>
  );
}

export function FinalSquads({ teams, players }) {
  return (
    <section className="au-card">
      <h2>🏆 ಅಂತಿಮ ತಂಡಗಳು</h2>
      <p className="au-sub">ಪ್ರತಿ ತಂಡದ ಚಿತ್ರವನ್ನು ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ WhatsApp ನಲ್ಲಿ ಹಂಚಿಕೊಳ್ಳಬಹುದು.</p>
      <div className="au-final">
        {teams.map((t) => {
          const st = teamStats(t, players);
          return (
            <article className="au-fteam" key={t.id}>
              <header><Logo t={t} size={48} /><div><b>{t.team_name}</b><small>{st.count + 1}/{SQUAD + 1} ಆಟಗಾರರು · ಉಳಿದ ಪಾಯಿಂಟ್ಸ್ {st.left}</small></div></header>
              <ul className="au-squad">
                <li className="icon">
                  <span className="au-mini">{t.icon_photo_url ? <img src={t.icon_photo_url} alt="" loading="lazy" /> : "⭐"}</span>
                  <span>{t.icon_player || "ಐಕಾನ್ ಆಟಗಾರ"}</span><em>⭐ ಐಕಾನ್</em>
                </li>
                {st.bought.map((p) => (
                  <li key={p.id}>
                    <span className="au-mini">{photoOf(p) && <img src={photoOf(p)} alt="" loading="lazy" decoding="async" />}</span>
                    <span>{p.full_name}<small> {ROLE_KN[p.role] || ""}</small></span><em>{p.sold_price}</em>
                  </li>
                ))}
              </ul>
              <ShareButtons make={() => squadImageBlob(t, st)} filename={`maani-trophy-team-${t.slot}.png`} title={t.team_name} />
            </article>
          );
        })}
      </div>
    </section>
  );
}
