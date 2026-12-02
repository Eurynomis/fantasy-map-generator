/** Binary min-heap of integer ids keyed by a float priority. */
export class MinHeap {
  private ids: Int32Array;
  private pri: Float64Array;
  private n = 0;

  constructor(capacity = 1024) {
    this.ids = new Int32Array(capacity);
    this.pri = new Float64Array(capacity);
  }

  get size(): number {
    return this.n;
  }

  push(id: number, priority: number): void {
    if (this.n === this.ids.length) this.grow();
    let i = this.n++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.pri[parent] <= priority) break;
      this.ids[i] = this.ids[parent];
      this.pri[i] = this.pri[parent];
      i = parent;
    }
    this.ids[i] = id;
    this.pri[i] = priority;
  }

  clear(): void {
    this.n = 0;
  }

  /** Priority of the top element (undefined behaviour when empty). */
  peekPriority(): number {
    return this.pri[0];
  }

  pop(): number {
    const top = this.ids[0];
    const lastId = this.ids[--this.n];
    const lastPri = this.pri[this.n];
    let i = 0;
    const half = this.n >> 1;
    while (i < half) {
      let child = 2 * i + 1;
      const right = child + 1;
      if (right < this.n && this.pri[right] < this.pri[child]) child = right;
      if (this.pri[child] >= lastPri) break;
      this.ids[i] = this.ids[child];
      this.pri[i] = this.pri[child];
      i = child;
    }
    this.ids[i] = lastId;
    this.pri[i] = lastPri;
    return top;
  }

  private grow(): void {
    const ids = new Int32Array(this.ids.length * 2);
    ids.set(this.ids);
    const pri = new Float64Array(this.pri.length * 2);
    pri.set(this.pri);
    this.ids = ids;
    this.pri = pri;
  }
}
