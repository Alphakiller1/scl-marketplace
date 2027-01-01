import { pickTeam } from "@/lib/pick-team";
import { matchupLabel, teamIdentityFromSide } from "@/lib/pick-identity";
import {
  isTeamTotalMarket,
  parseTeamTotalSelection,
} from "@/lib/team-total-markets";

/** Only look up provider assets for a side matched to the fixture or a known team. */
export function receiptTeam(leg: {
  sport: string;
  side: string | null;
  market: string;
  selection: string;
  eventLabel?: string | null;
  homeTeam?: string | null;
  awayTeam?: string | null;
}) {
  const club = isTeamTotalMarket(leg.market)
    ? parseTeamTotalSelection(leg.selection)?.team
    : leg.side;
  const onBoard =
    club &&
    [
      leg.awayTeam,
      leg.homeTeam,
      ...(matchupLabel(leg)?.split(" @ ") ?? []),
    ].includes(club);
  return onBoard
    ? pickTeam(club, leg.sport)
    : teamIdentityFromSide(club, leg.sport);
}
