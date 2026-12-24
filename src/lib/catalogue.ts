/**
 * Public music catalogues read straight from the browser, with no server of ours in between.
 * iTunes and Deezer do not let other sites read their answers with fetch, but both offer
 * JSONP: the answer arrives as a small script that calls the function we name.
 */
let counter = 0;

export function jsonp(url: string, timeout = 10_000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const name = `ondaCatalogue${++counter}`;
    const target = window as unknown as Record<string, unknown>;
    const script = document.createElement("script");
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      script.remove();
      // A late answer must still find a function to call.
      target[name] = () => undefined;
      settle();
    };
    const timer = setTimeout(() => finish(() => reject(new Error("lookup timeout"))), timeout);
    target[name] = (value: unknown) => finish(() => resolve(value));
    script.onerror = () => finish(() => reject(new Error("lookup failed")));
    script.referrerPolicy = "no-referrer";
    script.src = `${url}${url.includes("?") ? "&" : "?"}callback=${name}`;
    document.head.append(script);
  });
}

export async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`lookup ${res.status}`);
  return res.json();
}

/** The catalogue answered, but with a no: asking the same again would not help. */
export class RefusedError extends Error {}

/** Deezer allows 50 requests every 5 seconds: one at a time, a little apart, stays well below. */
let turn: Promise<unknown> = Promise.resolve();
export function deezer(path: string): Promise<unknown> {
  const run = async () => {
    const url = `https://api.deezer.com/${path}${path.includes("?") ? "&" : "?"}output=jsonp`;
    const answer = await jsonp(url);
    await new Promise((done) => setTimeout(done, 130));
    if (typeof answer === "object" && answer !== null && "error" in answer) {
      // Too many questions, or busy: this one is worth asking again later.
      const { code } = answer.error as { code?: number };
      if (code === 4 || code === 700) throw new Error("deezer busy");
      throw new RefusedError("deezer refused");
    }
    return answer;
  };
  const result = turn.then(run, run);
  turn = result.catch(() => undefined);
  return result;
}
