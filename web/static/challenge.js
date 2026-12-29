// Rules of the challenge: act out each emotion before its time runs out. Pure functions, no DOM.

export const ROUND_MS = 7000;
export const PAUSE_MS = 1500;
const HOLD = 3; // answers in a row, under half a second: one lucky frame is not enough

export function newChallenge(order) {
  return { order, results: [], startsAt: null, streak: 0 };
}

export const target = ({ order, results }) => order[results.length] ?? null;

export const score = ({ results }) => results.filter(Boolean).length;

/** Share of the round's time left, from 1 to 0. Full during the pause before a round. */
export function timeLeft({ startsAt }, now) {
  return startsAt === null ? 1 : Math.min(1, Math.max(0, 1 - (now - startsAt) / ROUND_MS));
}

/** The challenge after one answer of the model; `said` is null when it saw no face. */
export function answer(challenge, said, now) {
  if (target(challenge) === null) return challenge;
  if (challenge.startsAt === null) return { ...challenge, startsAt: now };
  if (now < challenge.startsAt) return challenge;
  const streak = said === target(challenge) ? challenge.streak + 1 : 0;
  const won = streak >= HOLD;
  if (!won && now - challenge.startsAt < ROUND_MS) return { ...challenge, streak };
  return { ...challenge, results: [...challenge.results, won], startsAt: now + PAUSE_MS, streak: 0 };
}

/** The last screen: score, what was missed, and how often the model itself fails on it. */
export function scoreMessage(challenge, accuracy) {
  const missed = challenge.order.filter((_, i) => !challenge.results[i]);
  const hardest = accuracy?.emotions.filter((e) => missed.includes(e.emotion)).at(-1);
  const list = new Intl.ListFormat("en").format(missed);
  const text = missed.length === 0
    ? "It recognised all seven. Try to beat that with a friend."
    : `It missed your ${list}.${hardest ? ` Maybe not your fault: it gets ${hardest.emotion} right only ${hardest.right}% of the time.` : ""}`;
  return { heading: `${score(challenge)} out of ${challenge.order.length}`, text, button: "Play again" };
}

export function shuffled(list, random = Math.random) {
  return list.map((item) => [random(), item]).sort(([a], [b]) => a - b).map(([, item]) => item);
}
