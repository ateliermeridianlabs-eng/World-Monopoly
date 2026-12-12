// Bot personalities and difficulties (spec 17). Every number lives in data/war/rules/bots.json.
import botsJson from '../../../data/war/rules/bots.json';
import type { Difficulty, LandmarkChoice, Personality } from '../types';

export interface PersonalityRules {
  /** Share of Command the bot fills with soldiers from Town on. */
  armyShare: number;
  /** Field army power needed versus the target's power before declaring war. */
  warRatio: number;
  /** Landmark pick for ages 2..5. */
  landmarks: LandmarkChoice[];
  /** Weight of spare workers on metal (sold for gold) versus other goods. */
  tradeBias: number;
  /** Most wars at once. */
  maxWars: number;
  /** First age the bot declares wars in. */
  warFromAge: number;
  /** Soldiers come before age-up savings. */
  armyFirst: boolean;
  /** Share of Command filled in the Village age (border raids). */
  villageArmy: number;
}

export interface DifficultyRules {
  /** Battle win chance needed before attacking. */
  attackOdds: number;
  /** Multiplier on warRatio (Easy waits longer before a war). */
  warRatioFactor: number;
  /** First round the bot may declare war (Standard pace; Easy attacks later). */
  warFrom: number;
}

export const BOTS = botsJson;
export const personalityRules = (p: Personality): PersonalityRules => (BOTS.personalities as Record<Personality, PersonalityRules>)[p];
export const difficultyRules = (d: Difficulty): DifficultyRules => (BOTS.difficulties as Record<Difficulty, DifficultyRules>)[d];
