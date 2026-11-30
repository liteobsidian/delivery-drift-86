import { expect, it } from "vitest";
import { createPuzzle, grantGarageReward, isPuzzleSolved, readRewardProgress, recordRewardRace, swapTiles } from "./reward-puzzle";

it("offers one reward after three results and keeps the opportunity across later races", () => {
  const progress = readRewardProgress(undefined);
  expect(recordRewardRace(progress)).toBe(false);
  expect(recordRewardRace(progress)).toBe(false);
  expect(grantGarageReward(progress)).toBeUndefined();
  expect(recordRewardRace(progress)).toBe(true);
  expect(recordRewardRace(progress)).toBe(false);
  expect(grantGarageReward(progress)?.unlocked).toBe(true);
  expect(grantGarageReward(progress)).toBeUndefined();
  expect(progress).toMatchObject({ races: 1, available: false, fragments: 1 });
});

it("sanitizes old saves and keeps locked color selections out of the garage", () => {
  expect(readRewardProgress(undefined)).toEqual({ races: 0, available: false, fragments: 0, paint: 0 });
  expect(readRewardProgress({ races: 9, available: true, fragments: 2, paint: 2 })).toEqual({ races: 2, available: true, fragments: 2, paint: 0 });
  expect(readRewardProgress({ races: 2, available: true, fragments: 50, paint: 3 })).toEqual({ races: 2, available: false, fragments: 5, paint: 3 });
});

it("only accepts a complete picture and starts with three solvable swaps", () => {
  const board = createPuzzle(2);
  expect(isPuzzleSolved(board)).toBe(false);
  let moves = 0;
  for (let i = 0; i < board.length; i++) {
    if (board[i] === i) continue;
    swapTiles(board, i, board.indexOf(i));
    moves++;
  }
  expect(moves).toBe(3);
  expect(isPuzzleSolved(board)).toBe(true);
  expect(isPuzzleSolved([])).toBe(false);
});
