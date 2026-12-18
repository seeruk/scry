// How many minutes there are in a day, and the minute of it that a day starts at, which is 6:00 in
// the game
const MINUTES_PER_DAY = 24 * 60;
const DAY_START = 6 * 60;

// ClockTime is the time on one of the server's clocks, as the service gives it
export interface ClockTime {
  // id is the clock's ID, e.g. `minecraft:overworld`
  id: string;
  ticks: number;
  // ticks_per_second is how fast it's going, which is 0 if it's stopped
  ticks_per_second: number;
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

  // isStopped gives whether a clock's stopped, e.g. as time's been stopped on the server, or it's
  // paused. A clock that isn't known isn't stopped.
  isStopped(id: string): boolean {
    return this.times.get(id)?.ticks_per_second === 0;
  }
}

// DayTime is a moment as the game shows it: which day it is, from day 0, and the time on a 24-hour
// clock
export interface DayTime {
  day: number;
  hours: number;
  minutes: number;
}

// dayTimeOf gives the day and time it is after some ticks of a clock with days `ticksPerDay` long.
// The first day starts at 6:00, as in the game.
export function dayTimeOf(ticks: number, ticksPerDay: number): DayTime {
  const days = ticks / ticksPerDay;
  const day = Math.floor(days);
  const minutes = (Math.floor((days - day) * MINUTES_PER_DAY) + DAY_START) % MINUTES_PER_DAY;
  return { day, hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
