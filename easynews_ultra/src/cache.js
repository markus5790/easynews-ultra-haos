/** Small LRU cache with TTL and de-duplication of identical in-flight work. */
export class Cache {
  constructor({ max = 500, ttl = 3_600_000 } = {}) {
    this.max = max;
    this.ttl = ttl;
    this.map = new Map();
    this.pending = new Map();
  }

  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires < Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key); // re-insert so the Map order is least-recently-used first
    this.map.set(key, hit);
    return hit.value;
  }

  set(key, value, ttl = this.ttl) {
    this.map.delete(key);
    this.map.set(key, { value, expires: Date.now() + ttl });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }

  /** `ttlOf(value)` may shorten the lifetime, e.g. for empty results. */
  async wrap(key, load, ttlOf = () => this.ttl) {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    if (this.pending.has(key)) return this.pending.get(key);
    const job = (async () => {
      const value = await load();
      const ttl = ttlOf(value);
      if (ttl > 0) this.set(key, value, ttl);
      return value;
    })().finally(() => this.pending.delete(key));
    this.pending.set(key, job);
    return job;
  }
}

/** Runs at most `size` jobs at once; a lower `priority` number goes first. */
export function limiter(size) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= size || !queue.length) return;
    let best = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].priority < queue[best].priority) best = i;
    const [{ job, resolve, reject }] = queue.splice(best, 1);
    active++;
    job().then(resolve, reject).finally(() => {
      active--;
      next();
    });
  };
  return (job, priority = 0) => new Promise((resolve, reject) => {
    queue.push({ job, resolve, reject, priority });
    next();
  });
}
