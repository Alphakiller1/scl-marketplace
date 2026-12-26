import { LeagueMark } from "@/components/scl/league-mark";
import { TeamMark } from "@/components/scl/team-mark";
import { pickTeam } from "@/lib/pick-team";
import { cn } from "@/lib/utils";

export function PickMarks({
  sport,
  eventLabel,
  large = false,
  teamsOnly = false,
}: {
  sport: string;
  eventLabel?: string | null;
  large?: boolean;
  teamsOnly?: boolean;
}) {
  const teams = eventLabel?.split(" @ ") ?? [];
  return (
    <span className="inline-flex shrink-0 items-center gap-1" aria-hidden>
      {!teamsOnly && <LeagueMark key={sport} leagueKey={sport} size="sm" />}
      {teams.length === 2 && sport !== "MMA" && sport !== "TENNIS" && (
        <span className={cn("flex items-center", large ? "gap-0.5" : "gap-px")}>
          {teams.map((name) => (
            <TeamMark
              key={name}
              team={pickTeam(name, sport)}
              size={large ? "md" : "sm"}
              className="rounded-none dark:drop-shadow-[0_0_1px_var(--foreground)]"
            />
          ))}
        </span>
      )}
    </span>
  );
}
