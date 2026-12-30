import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

export const POINTS = 100;        // points per team
export const SQUAD = 8;           // players bought in the auction (+1 icon player = 9)
export const BASE_PRICE = 1;
// the players list is shown to the public only from this moment (also enforced in the database)
export const PLAYERS_VISIBLE = new Date("2027-01-03T07:00:00+05:30");
export const AUCTION_START = new Date("2027-01-03T09:30:00+05:30");

export function useNow(ms = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

// Loads the public auction data and keeps it live (realtime + a light poll as a safety net).
export function useAuction() {
  const [state, setState] = useState(null);
  const [players, setPlayers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (!supabase || busy.current) return;
    busy.current = true;
    const [s, p, t] = await Promise.all([
      supabase.from("auction_state").select("*").eq("id", 1).maybeSingle(),
      supabase.from("auction_players").select("*").order("no", { ascending: true }),
      supabase.from("auction_teams").select("*").order("slot", { ascending: true }),
    ]);
    busy.current = false;
    if (s.error || p.error || t.error) {
      const e = s.error || p.error || t.error;
      console.error("auction load failed", e);
      setError(e.message);
    } else {
      setError("");
      setState(s.data); setPlayers(p.data); setTeams(t.data);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!supabase) { setLoaded(true); return; }
    load();
    const ch = supabase.channel("auction-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "auction_state" }, load)
      .subscribe();
    const poll = setInterval(() => { if (!document.hidden) load(); }, 5000);
    const onVis = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { supabase.removeChannel(ch); clearInterval(poll); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);

  return { state, players, teams, error, loaded, reload: load };
}

// points left, players bought and the highest bid a team may place right now
export function teamStats(team, players) {
  const bought = players.filter((p) => p.sold_team_id === team.id && p.auction_status === "sold");
  const spent = bought.reduce((a, p) => a + (p.sold_price || 0), 0);
  const need = SQUAD - bought.length;
  const left = POINTS - spent;
  return { bought, spent, left, need, count: bought.length, maxBid: need <= 0 ? 0 : left - (need - 1) * BASE_PRICE };
}

// the bid this team would make next (first bid = base price, then +1)
export const nextBid = (state) => (state.current_team_id ? state.current_bid + 1 : BASE_PRICE);

export const ROLE_KN = { wicketkeeper: "ವಿಕೆಟ್‌ಕೀಪರ್", batsman: "ಬ್ಯಾಟ್ಸ್‌ಮನ್", bowler: "ಬೌಲರ್", allrounder: "ಆಲ್‌ರೌಂಡರ್" };

// the small copy if there is one (saves a lot of data), otherwise the original
export const photoOf = (p) => p?.thumb_url || p?.photo_url;

// Fun end-of-auction facts (all derived from the sold players)
export function computeHighlights(teams, players) {
  const sold = players.filter((p) => p.auction_status === "sold" && p.sold_price);
  if (!sold.length) return null;
  const max = Math.max(...sold.map((p) => p.sold_price));
  const min = Math.min(...sold.map((p) => p.sold_price));
  const st = teams.map((t) => ({ t, ...teamStats(t, players) }));
  const spentMax = Math.max(...st.map((x) => x.spent));
  const leftMax = Math.max(...st.map((x) => x.left));
  const total = sold.reduce((a, p) => a + p.sold_price, 0);
  return {
    priciest: { price: max, players: sold.filter((p) => p.sold_price === max) },
    cheapest: { price: min, players: sold.filter((p) => p.sold_price === min) },
    spender: { spent: spentMax, teams: st.filter((x) => x.spent === spentMax).map((x) => x.t) },
    saver: { left: leftMax, teams: st.filter((x) => x.left === leftMax).map((x) => x.t) },
    totals: {
      sold: sold.length, spent: total, avg: Math.round((total / sold.length) * 10) / 10,
      unsold: players.filter((p) => p.auction_status === "unsold_final" || p.auction_status === "unsold").length,
    },
  };
}
