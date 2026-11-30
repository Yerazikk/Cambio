/**
 * Teams.
 *
 * A table may play as sides, and the only thing that changes is the counting:
 * at the end the hands are totalled per side instead of per player. Everything
 * in a round is unaltered - you hold your own cards, you slap for yourself,
 * and you call Cambio for yourself. Who is with whom is settled in the lobby,
 * by each player for themselves: joining somebody's team is tapping the letter
 * they are already on.
 */

/**
 * A side's name. Four of them, which is as many as an eight-player table can
 * fill with a partner each, and they are letters rather than colours so they
 * can be said out loud.
 */
export type TeamId = "A" | "B" | "C" | "D";

export const TEAMS: readonly TeamId[] = ["A", "B", "C", "D"];

export function isTeamId(id: string): id is TeamId {
  return (TEAMS as readonly string[]).includes(id);
}

/** A side the round is totalled over: a team and its players, or one player alone. */
export type Side<T> = { team: TeamId | null; members: T[] };

/**
 * Split a table into the sides its score is totalled over.
 *
 * A team of one is not a team - it would score exactly as that player does
 * alone - so it comes back as a solo side, and a table where nobody has
 * picked a partner comes back as one side per player, which is the ordinary
 * game with no special case anywhere behind it.
 *
 * Sides come back in seat order, each team sitting where its first member
 * does, so a scoreboard built from them reads in the order the lobby did.
 */
export function sidesOf<T extends { team: TeamId | null }>(players: readonly T[]): Side<T>[] {
  const shared = new Set(TEAMS.filter((team) => players.filter((p) => p.team === team).length > 1));

  const sides: Side<T>[] = [];
  const byTeam = new Map<TeamId, Side<T>>();

  for (const player of players) {
    const team = player.team;
    if (team === null || !shared.has(team)) {
      sides.push({ team: null, members: [player] });
      continue;
    }
    const existing = byTeam.get(team);
    if (existing !== undefined) {
      existing.members.push(player);
      continue;
    }
    const side: Side<T> = { team, members: [player] };
    byTeam.set(team, side);
    sides.push(side);
  }

  return sides;
}

/** Whether this table is playing teams at all: has anyone picked a partner? */
export function teamsInPlay(players: readonly { team: TeamId | null }[]): boolean {
  return sidesOf(players).some((side) => side.team !== null);
}
