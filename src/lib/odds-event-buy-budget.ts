/**
 * How many times one event's expanded board may be bought in a day.
 *
 * Cadence alone never enforced this. The scheduled runs are one source of
 * expanded buys; a capper opening a matchup is another, and pick submission a
 * third, so "how often the cron fires" and "how often we pay for this event"
 * are different numbers. Measured on 2026-08-30, a fifteen-game MLB slate was
 * being bought 87–130 times a day — six to eight times per game — at roughly 50
 * credits a call, which was 83% of the entire provider bill.
 *
 * A price that has moved between two buys four hours apart has not moved enough
 * to justify re-buying fifty markets, so the ceiling is a COUNT, not an age. An
 * age threshold cannot bound spend: every path that asks outside the window
 * pays again, and there is no limit on how many paths ask.
 *
 * The allowance is per league and per event: ONE a day by default, four at the
 * absolute most for a league deliberately raised.
 *
 * One is an owner decision, and it only works because a buy is recorded when
 * the provider actually returns selections — see `refreshEventBoard`, which
 * calls `recordEventBuy` inside `if (selections.length > 0)`. A pass over an
 * event whose props no book has opened yet reads the market catalog, gets
 * nothing, and costs a single credit WITHOUT spending the allowance. So the
 * schedule may sweep an event repeatedly while it waits for the market to open
 * and still buy the deep board exactly once, when there is finally something
 * to buy. See `expandedBuyWindow` for the timing that depends on this.
 */

const EASTERN_ZONE = "America/New_York";

/**
 * The ceiling no league may exceed, whatever it is configured for.
 *
 * A league can be given its own allowance, but not one above this — the cap
 * exists to bound the bill, and an override that could raise it without limit
 * would only move the problem behind one more setting.
 */
export const HARD_MAX_EVENT_BUYS_PER_DAY = 4;

/** The allowance a league gets unless it has been given its own. */
export const DEFAULT_EVENT_BUYS_PER_DAY = 1;

/**
 * Same-day expanded passes the schedule plans for.
 *
 * These are PASSES, not buys. With the allowance at one, the extra passes exist
 * to find the moment a book opens the deep market — each costs a catalog credit
 * and stops there until there is a board worth buying.
 */
export const SAME_DAY_EXPANDED_RUNS = 2;

/**
 * A league's allowance, clamped into range.
 *
 * Anything absent, unparseable or out of bounds falls back to the default
 * rather than to "unlimited" — a bad value must never be the thing that lifts
 * the cap.
 */
export function resolveEventBuyLimit(configured?: number | null): number {
  if (configured == null || !Number.isFinite(configured)) {
    return DEFAULT_EVENT_BUYS_PER_DAY;
  }
  return Math.max(
    1,
    Math.min(HARD_MAX_EVENT_BUYS_PER_DAY, Math.floor(configured)),
  );
}

/**
 * The buy day starts at 08:00 ET, not midnight.
 *
 * Anchoring at midnight would hand the overnight run its own fresh allowance:
 * a 23:00 ET build plus two daytime buys is three, and then the next overnight
 * run starts a new day and buys again — four in twenty-four hours, which is the
 * behaviour being removed. Starting the day at 08:00 puts the overnight build
 * and the following day's two buys in the same budget, so twenty-four hours
 * never contains more than the league's allowance.
 */
export const EVENT_BUY_DAY_START_HOUR_ET = 8;

function easternParts(at: number): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: EASTERN_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(at));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
  };
}

/**
 * The buy day a timestamp falls in, as an ET calendar date.
 *
 * Date arithmetic goes through midday UTC so that stepping back one day is
 * never bent by a daylight-saving transition.
 */
export function buyDayKey(at: number): string {
  const { date, hour } = easternParts(at);
  if (hour >= EVENT_BUY_DAY_START_HOUR_ET) return date;
  const previous = new Date(`${date}T12:00:00.000Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  return previous.toISOString().slice(0, 10);
}

/**
 * The moment the buy day containing `at` began: 08:00 ET on {@link buyDayKey}.
 *
 * 08:00 Eastern is 12:00Z in daylight time and 13:00Z in standard time, and no
 * DST transition falls near 08:00, so trying the daylight answer first and
 * checking it is exact.
 */
export function buyDayStartAt(at: number): number {
  const day = buyDayKey(at);
  const daylight = Date.parse(`${day}T12:00:00.000Z`);
  return easternParts(daylight).hour === EVENT_BUY_DAY_START_HOUR_ET
    ? daylight
    : daylight + 3_600_000;
}

/** The buys on this event that count against the current day's allowance. */
export function buysInBuyDay(
  buys: readonly number[] | undefined,
  now: number = Date.now(),
): number[] {
  if (!buys?.length) return [];
  const today = buyDayKey(now);
  return buys.filter(
    (at) => Number.isFinite(at) && at <= now && buyDayKey(at) === today,
  );
}

/** True when this event has already spent its allowance for the day. */
export function eventBuyBudgetExhausted(
  buys: readonly number[] | undefined,
  now: number = Date.now(),
  limit?: number | null,
): boolean {
  return buysInBuyDay(buys, now).length >= resolveEventBuyLimit(limit);
}

/** Buys left before this event stops being re-priced today. */
export function remainingEventBuys(
  buys: readonly number[] | undefined,
  now: number = Date.now(),
  limit?: number | null,
): number {
  return Math.max(
    0,
    resolveEventBuyLimit(limit) - buysInBuyDay(buys, now).length,
  );
}

/**
 * The buy log after paying for one refresh.
 *
 * Buys from earlier days are dropped rather than accumulated — the log rides
 * inside a cached snapshot and only ever has to answer for today.
 */
export function recordEventBuy(
  buys: readonly number[] | undefined,
  now: number = Date.now(),
): number[] {
  return [...buysInBuyDay(buys, now), now];
}

/**
 * The shortest gap between two team-total top-ups of one game.
 *
 * A top-up asks for a ladder a book has not posted yet, so asking again minutes
 * later buys nothing. An hour is long enough for the book to move and short
 * enough that a ladder posted mid-morning reaches the board well before first
 * pitch.
 */
export const TOPUP_MIN_INTERVAL_MINUTES = 60;

/**
 * Top-ups one game may take in a buy day.
 *
 * The ceiling is for the game whose ladder never comes: without one it is asked
 * every hour until first pitch. Eight hourly asks span a full morning. At two
 * credits at most per ask, a fifteen-game slate's worst case is under 250
 * credits — about five full boards — against a board that otherwise stays thin
 * all day.
 */
export const MAX_TOPUPS_PER_BUY_DAY = 8;

/**
 * Top-ups held back for the hours just before first pitch.
 *
 * Books post late ladders late. On 2026-09-25 four games spent all eight
 * top-ups hourly from 23:25 ET the night before, so by the pre-game window —
 * when DraftKings is likeliest to have hung its alt run lines — there was
 * nothing left to ask with, and every DK alternate chip stayed greyed until
 * first pitch. These are counted apart from the day's ceiling, only against
 * asks made inside the window.
 */
export const LAST_CALL_TOPUPS = 3;

/** How long before first pitch the reserved top-ups open. */
export const TOPUP_LAST_CALL_HOURS = 3;

/**
 * When this game may next be topped up: now, a later moment, or null once
 * nothing is left to ask with. Counted in buy days, like the buy allowance.
 * With a kickoff, the last {@link TOPUP_LAST_CALL_HOURS} before it carry their
 * own {@link LAST_CALL_TOPUPS}, and a game out of daytime asks waits for them.
 */
export function nextTopUpAt(
  topUps: readonly number[] | undefined,
  now: number = Date.now(),
  commenceTime?: string | null,
): number | null {
  const today = buysInBuyDay(topUps, now);
  const spaced = () =>
    today.length === 0
      ? now
      : Math.max(now, Math.max(...today) + TOPUP_MIN_INTERVAL_MINUTES * 60_000);
  const kickoff = commenceTime ? Date.parse(commenceTime) : Number.NaN;
  if (Number.isFinite(kickoff) && now < kickoff) {
    const windowStart = kickoff - TOPUP_LAST_CALL_HOURS * 3_600_000;
    if (now >= windowStart) {
      const inWindow = today.filter((at) => at >= windowStart).length;
      if (inWindow < LAST_CALL_TOPUPS) return spaced();
    } else if (today.length >= MAX_TOPUPS_PER_BUY_DAY) {
      return windowStart;
    }
  }
  if (today.length >= MAX_TOPUPS_PER_BUY_DAY) return null;
  return spaced();
}

/** The top-up log after one more attempt; earlier buy days drop off. */
export function recordTopUp(
  topUps: readonly number[] | undefined,
  now: number = Date.now(),
): number[] {
  return [...buysInBuyDay(topUps, now), now];
}

/**
 * Sports whose player-prop card is re-asked once before kickoff.
 *
 * A football board is bought once, hours before a night kickoff, and books
 * fill the card in late: on 2026-10-19 the MNF board was bought at 11:30 ET
 * with Receptions for eight receivers, and Austin Ekeler's receptions line —
 * posted that afternoon — never reached the board. Market coverage cannot see
 * that gap: Receptions was already "covered", just not for him. So the gap is
 * closed by asking for the prop keys once more inside the last-call window and
 * adding whatever players and books arrived, without repricing a line the
 * board already holds.
 *
 * Basketball has the same shape: on 2026-10-21 the Mavericks–Rockets board
 * was bought at 00:50 ET with fourteen players, and Marcus Smart's points,
 * assists, combo and milestone lines — priced at DraftKings by that afternoon —
 * never reached it. Role-player lines follow the injury report, so they post
 * after any morning buy can see them.
 *
 * NHL boards can have alternate game lines hours before player props post.
 * The pregame follow-up checks for those props once books have had more time.
 *
 * One ask is ~19 credits an NFL game and at most 22 (the eleven-key card plus
 * alternates) an NBA game. MLB's prop card is wider still across more games,
 * so it is not opted in here.
 */
export const LATE_PROP_TOP_UP_SPORTS: ReadonlySet<string> = new Set([
  "NFL",
  "NBA",
  "WNBA",
  "NHL",
]);

/**
 * When this game's late prop top-up is due: the moment the last-call window
 * opens, now if it is already open and unasked, or null once it has been asked
 * inside the window, the game has started, or the kickoff is unknown.
 */
export function latePropTopUpAt(
  propTopUps: readonly number[] | undefined,
  now: number = Date.now(),
  commenceTime?: string | null,
): number | null {
  const kickoff = commenceTime ? Date.parse(commenceTime) : Number.NaN;
  if (!Number.isFinite(kickoff) || now >= kickoff) return null;
  const windowStart = kickoff - TOPUP_LAST_CALL_HOURS * 3_600_000;
  if ((propTopUps ?? []).some((at) => at >= windowStart && at < kickoff)) {
    return null;
  }
  return Math.max(now, windowStart);
}

/**
 * Sports whose prop-less boards are re-asked for props hourly, not once.
 *
 * NHL books hang alternate puck lines and totals overnight, hours before any
 * player prop. On 2026-11-11 every expanded pass (01:15 and 05:30 ET) bought
 * all six of that night's boards with alt lines only — zero props — and each
 * of those buys spent the game's daily allowance. Coverage saw "player props"
 * missing, but a capped board cannot be rebought, and the single late-prop
 * ask did not open until three hours before puck drop. So the prop card sat
 * empty from the morning through the afternoon on every NHL slate.
 */
export const PROPLESS_PROP_RETRY_SPORTS: ReadonlySet<string> = new Set(["NHL"]);

/**
 * How far ahead of puck drop a prop-less board is chased hourly. Tomorrow's
 * slate is left to the regular cadence: its card has not opened anywhere.
 */
export const PROPLESS_PROP_RETRY_HORIZON_HOURS = 18;

/**
 * When this game's next player-prop ask is due.
 *
 * A board that already carries props gets the single last-call ask from
 * {@link latePropTopUpAt}. A board with NO props, in a sport listed in
 * {@link PROPLESS_PROP_RETRY_SPORTS} and inside the retry horizon, is asked on
 * the hourly top-up spacing (see {@link nextTopUpAt}) until props land — each
 * ask reads the market catalog first, so an unopened card costs one credit.
 */
export function propTopUpDueAt(
  sport: string,
  propTopUps: readonly number[] | undefined,
  hasProps: boolean,
  now: number = Date.now(),
  commenceTime?: string | null,
): number | null {
  const late = latePropTopUpAt(propTopUps, now, commenceTime);
  if (hasProps || !PROPLESS_PROP_RETRY_SPORTS.has(sport.trim().toUpperCase())) {
    return late;
  }
  const kickoff = commenceTime ? Date.parse(commenceTime) : Number.NaN;
  if (!Number.isFinite(kickoff) || now >= kickoff) return null;
  const horizonStart = kickoff - PROPLESS_PROP_RETRY_HORIZON_HOURS * 3_600_000;
  if (now < horizonStart)
    return late == null ? null : Math.min(late, horizonStart);
  const hourly = nextTopUpAt(propTopUps, now, commenceTime);
  if (hourly == null) return late;
  return late == null ? hourly : Math.min(hourly, late);
}

/**
 * How soon after a prop ask an owner's manual run may ask the same game again.
 * Long enough that a double press, or a press just after the automatic ask,
 * does not bill the slate twice.
 */
export const MANUAL_PROP_ASK_INTERVAL_MINUTES = 15;

/**
 * Whether an owner pressing "run now" on expanded markets re-asks this game's
 * props straight away.
 *
 * On 2026-12-21 Tobias Harris's rebound ladder posted after the morning buy.
 * The owner re-ran expanded markets at 16:47 ET, but the automatic ask for the
 * 20:10 tip did not open until 17:10, so the run skipped every complete board
 * and spent nothing. A manual run is someone saying a line is missing, so it
 * does not wait for the last-call window. An ask made before that window does
 * not use up the automatic one inside it. Tomorrow's games are left alone,
 * except in a weekly sport (`weekly`), whose boards are bought days out.
 */
export function manualPropAskDue(
  propTopUps: readonly number[] | undefined,
  now: number = Date.now(),
  commenceTime?: string | null,
  /** A weekly sport's card is on sale days out, so no same-day horizon. */
  weekly = false,
): boolean {
  const kickoff = commenceTime ? Date.parse(commenceTime) : Number.NaN;
  if (!Number.isFinite(kickoff) || now >= kickoff) return false;
  if (
    !weekly &&
    now < kickoff - PROPLESS_PROP_RETRY_HORIZON_HOURS * 3_600_000
  ) {
    return false;
  }
  return !(propTopUps ?? []).some(
    (at) => now - at < MANUAL_PROP_ASK_INTERVAL_MINUTES * 60_000,
  );
}
