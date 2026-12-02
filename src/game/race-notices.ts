interface RaceNotice { text: string; urgent: boolean; channel?: string }

export class RaceNotices {
  current?: RaceNotice;
  private waiting: RaceNotice[] = [];
  private remaining = 0;

  show(text: string, urgent = false, channel?: string): void {
    if (this.current?.text === text || this.waiting.some(notice => notice.text === text)) return;
    const notice = { text, urgent, channel };
    if (channel && this.current?.channel === channel) {
      this.display(notice);
      return;
    }
    const queued = channel ? this.waiting.findIndex(item => item.channel === channel) : -1;
    if (queued >= 0) {
      this.waiting[queued] = notice;
      return;
    }
    if (!this.current || urgent && !this.current.urgent) {
      this.display(notice);
      return;
    }
    const position = urgent ? this.waiting.findIndex(item => !item.urgent) : -1;
    this.waiting.splice(position < 0 ? this.waiting.length : position, 0, notice);
    if (this.waiting.length > 3) this.waiting.pop();
  }

  update(dt: number): void {
    if (this.current && (this.remaining -= dt) <= 0) this.display(this.waiting.shift());
  }

  reset(): void {
    this.waiting.length = 0;
    this.display();
  }

  private display(notice?: RaceNotice): void {
    this.current = notice;
    this.remaining = 2.4;
  }
}
