/** Keeps the first and last halves of a stream in fixed memory. */
export class OutputCapture {
  readonly #head: Buffer;
  readonly #tail: Buffer;
  #total = 0;

  constructor(limit: number) {
    this.#head = Buffer.alloc(Math.ceil(limit / 2));
    this.#tail = Buffer.alloc(Math.max(1, Math.floor(limit / 2)));
  }

  write(chunk: Buffer): void {
    const headSpace = Math.max(0, this.#head.length - this.#total);
    chunk.copy(this.#head, this.#head.length - headSpace, 0, headSpace);
    const size = this.#tail.length;
    // Only the last `size` bytes can survive, at the position they hold in the ring.
    const from = Math.max(headSpace, chunk.length - size);
    const rest = chunk.subarray(from);
    if (rest.length > 0) {
      const at = (this.#total + from - this.#head.length) % size;
      const copied = rest.copy(this.#tail, at);
      rest.copy(this.#tail, 0, copied);
    }
    this.#total += chunk.length;
  }

  get truncated(): boolean {
    return this.#total > this.#head.length + this.#tail.length;
  }

  text(): string {
    const head = this.#head.subarray(0, this.#total);
    const inTail = Math.max(0, this.#total - this.#head.length);
    const size = this.#tail.length;
    if (inTail <= size) return Buffer.concat([head, this.#tail.subarray(0, inTail)]).toString();
    const start = inTail % size;
    const tail = Buffer.concat([this.#tail.subarray(start), this.#tail.subarray(0, start)]);
    return `${head}\n[... ${inTail - size} bytes omitted ...]\n${tail}`;
  }
}
