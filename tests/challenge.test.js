import assert from "node:assert/strict";
import { test } from "node:test";

import { PAUSE_MS, ROUND_MS, answer, newChallenge, score, scoreMessage, shuffled, target, timeLeft } from "../web/static/challenge.js";

const play = (challenge, answers) => answers.reduce((c, [said, now]) => answer(c, said, now), challenge);

test("three right answers in a row win the round, after the first answer starts the clock", () => {
  const start = newChallenge(["happy", "sad"]);
  const almost = play(start, [["happy", 0], ["happy", 100], ["happy", 200]]);
  assert.equal(target(almost), "happy");
  const won = answer(almost, "happy", 300);
  assert.deepEqual([target(won), won.results], ["sad", [true]]);
});

test("a different answer or no face breaks the row", () => {
  const c = play(newChallenge(["happy"]), [[null, 0], ["happy", 1], ["happy", 2], [null, 3], ["happy", 4], ["happy", 5]]);
  assert.equal(target(c), "happy");
});

test("a round is missed when its time is over", () => {
  const c = play(newChallenge(["fear", "sad"]), [["sad", 0], ["sad", ROUND_MS - 1]]);
  assert.equal(target(c), "fear");
  assert.deepEqual(answer(c, "sad", ROUND_MS).results, [false]);
});

test("nothing counts during the pause, and the clock is full until the round starts", () => {
  const next = play(newChallenge(["fear", "sad"]), [["sad", 0], ["sad", ROUND_MS]]);
  const during = play(next, [1, 2, 3, 4].map((n) => ["sad", ROUND_MS + n]));
  assert.equal(target(during), "sad");
  assert.equal(timeLeft(during, ROUND_MS + 5), 1);
  assert.equal(timeLeft(during, ROUND_MS + PAUSE_MS + ROUND_MS / 2), 0.5);
});

test("after the last round nothing changes", () => {
  const done = play(newChallenge(["fear"]), [["sad", 0], ["sad", ROUND_MS]]);
  assert.equal(target(done), null);
  assert.equal(answer(done, "fear", ROUND_MS * 9), done);
});

test("the score names what was missed and how often the model fails on it", () => {
  const challenge = { ...newChallenge(["happy", "fear", "sad"]), results: [true, false, false] };
  const accuracy = { emotions: [{ emotion: "happy", right: 85 }, { emotion: "sad", right: 53 }, { emotion: "fear", right: 46 }] };
  assert.equal(score(challenge), 1);
  const message = scoreMessage(challenge, accuracy);
  assert.equal(message.heading, "1 out of 3");
  assert.match(message.text, /missed your fear and sad\..*fear right only 46%/);
  assert.doesNotMatch(scoreMessage(challenge, null).text, /%/);
  assert.match(scoreMessage({ ...challenge, results: [true, true, true] }, accuracy).text, /all seven/);
});

test("shuffling keeps every emotion", () => {
  assert.deepEqual(shuffled(["a", "b", "c"], () => 0.5).sort(), ["a", "b", "c"]);
});
