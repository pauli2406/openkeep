const WAIT_LIMIT_MS = 30_000;
/** Outlives any ordinary request, so only a tab that was closed loses its lease. */
const LEASE_MS = 20_000;
/**
 * An unconfirmed claim expires sooner: a hidden tab may be too throttled to
 * confirm it, and the visible one should not have to wait for that.
 */
const CLAIM_MS = 3_000;
/**
 * Time for a claim written by one tab to become visible in the others. Chromium
 * was seen to take 150 ms to deliver a write to a hidden tab.
 */
const SETTLE_MS = 300;

type Lease = { owner: string; expiresAt: number };

/**
 * Runs `task` while no other tab of this origin runs one under the same name,
 * unless `isNeeded` turns false while waiting for the other tab. Rejects when the
 * lock stays taken for too long.
 *
 * Web Locks need a secure context. Archives on a home network are often served
 * over plain http, so there a lease in localStorage takes their place.
 */
export async function withCrossTabLock(
  name: string,
  isNeeded: () => boolean,
  task: () => Promise<void>,
): Promise<void> {
  if (navigator.locks) {
    await navigator.locks.request(
      name,
      { signal: AbortSignal.timeout(WAIT_LIMIT_MS) },
      async () => {
        if (isNeeded()) await task();
      },
    );
    return;
  }

  const owner = await acquireLease(name, isNeeded);
  if (!owner) return;
  try {
    await task();
  } finally {
    if (readLease(name)?.owner === owner) window.localStorage.removeItem(name);
  }
}

/**
 * localStorage has no compare-and-set. Every contender writes its claim, waits
 * for the claims of the others to arrive, and only the last writer goes ahead.
 */
async function acquireLease(
  key: string,
  isNeeded: () => boolean,
): Promise<string | null> {
  // crypto.randomUUID is missing outside a secure context.
  const owner = `${Date.now()}-${Math.random()}`;
  const deadline = Date.now() + WAIT_LIMIT_MS;

  while (Date.now() < deadline) {
    if (!isNeeded()) return null;
    const claimed = !isHeld(readLease(key));
    if (claimed) writeLease(key, owner, CLAIM_MS);
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

    const lease = readLease(key);
    if (claimed && lease?.owner === owner && isHeld(lease)) {
      writeLease(key, owner, LEASE_MS);
      return owner;
    }
  }
  throw new Error("Another tab is still holding the lock.");
}

function writeLease(key: string, owner: string, durationMs: number) {
  const lease: Lease = { owner, expiresAt: Date.now() + durationMs };
  window.localStorage.setItem(key, JSON.stringify(lease));
}

function readLease(key: string): Lease | null {
  const stored = window.localStorage.getItem(key);
  return stored ? (JSON.parse(stored) as Lease) : null;
}

function isHeld(lease: Lease | null) {
  if (!lease) return false;
  const remaining = lease.expiresAt - Date.now();
  // More than a full lease left means the clock was set back since.
  return remaining > 0 && remaining <= LEASE_MS;
}
