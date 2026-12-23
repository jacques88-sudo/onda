/** Tells when a player that should be heard has stopped moving. */
export class Watch {
  private place = "";
  private since = 0;
  private looks = 0;

  constructor(private readonly patience = 10_000) {}

  /** `place` is where the player is, or null when nothing is expected from it. */
  stuck(place: string | null, now: number): boolean {
    if (place === null || place !== this.place) {
      this.place = place ?? "";
      this.since = now;
      this.looks = 0;
      return false;
    }
    // The phone may have slept in between: time alone proves nothing.
    this.looks++;
    if (this.looks < 3 || now - this.since < this.patience) return false;
    this.since = now;
    this.looks = 0;
    return true;
  }
}
