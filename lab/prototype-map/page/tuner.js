// Finds how far out blocks can be drawn smoothly, from real frames. `near` is the narrowest a block
// gets, in CSS pixels, before the map switches to the image.
class Tuner {
  constructor(near = 2.5) { this.near = near; this.next = near; this.failed = 0; this.target = 60; this.refresh = 60; this.blocks = []; }
  frame(px, drawn, ms) { if (ms < 250 && drawn === 'blocks') this.blocks.push([px, ms]); }
  rest(px) {
    const budget = 1000 / Math.min(this.target, this.refresh), late = f => f.filter(x => x[1] > budget * 1.4).length / f.length;
    const low = this.blocks.filter(f => f[0] < this.near * 1.6), high = this.blocks.filter(f => f[0] >= this.near * 1.6);
    if (low.length >= 20) {
      if (late(low) > .2) { this.failed = this.near; this.next = Math.min(8, this.near * 1.2); }
      else if (late(low) < .05 && this.near / 1.1 > this.failed * 1.02) this.next = Math.max(1, this.near / 1.1);
      this.blocks = [];
    } else if (high.length >= 20 && late(high) > .2) { this.failed = this.near; this.next = Math.min(8, this.near * 1.4); this.blocks = []; }
    this.apply(px);
  }
  // only moves the switch while the camera isn't tipping over, so the view never shifts by itself
  apply(px) { const a = Math.min(this.near, this.next), b = Math.max(this.near, this.next) * 2.4; if (px < a || px > b) this.near = this.next; }
  reset() { this.failed = 0; this.blocks = []; }
}
if (typeof module !== 'undefined') module.exports = Tuner;
