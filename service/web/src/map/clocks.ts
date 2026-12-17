// ClockTime is the time on one of the server's clocks, as the service gives it
export interface ClockTime {
  // id is the clock's ID, e.g. `minecraft:overworld`
  id: string;
  ticks: number;
  // ticks_per_second is how fast it's going, which is 0 if it's stopped
  ticks_per_second: number;
}

// fetchClocks gets the times on the clocks of a world's server from the service
export async function fetchClocks(world: string): Promise<ClockTime[]> {
  const reply = await fetch(`/worlds/${world}/clocks`);
  if (!reply.ok) throw new Error(`the service replied with ${reply.status}`);
  return (await reply.json() as { clocks: ClockTime[] }).clocks;
}

// Clocks keeps the times on the server's clocks, and works out where they've got to since
export class Clocks {
  private readonly times = new Map<string, ClockTime & { at: number }>();

  // set replaces the times with those that were right at `now`, in milliseconds
  set(times: ClockTime[], now: number) {
    this.times.clear();
    for (const time of times) this.times.set(time.id, { ...time, at: now });
  }

  // ticks gives the time on a clock at `now`, in milliseconds, which is undefined if it's not known
  ticks(id: string, now: number): number | undefined {
    const time = this.times.get(id);
    if (!time) return undefined;
    return time.ticks + time.ticks_per_second * (now - time.at) / 1000;
  }
}
