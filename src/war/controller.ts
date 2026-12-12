// The UI talks only to a GameController. Local hot-seat play (LocalController, UI package) and online play
// (OnlineController, online package) both implement it, so the same screens work for both.
import type { Order, PlayerView } from './types';

export type Phase =
  | 'lobby' // online: waiting for players to join
  | 'pass' // hot-seat: "Pass the device to NAME" screen
  | 'planning' // the seat is planning this round
  | 'waiting' // the seat pressed Ready, others still planning
  | 'resolving' // round is being resolved
  | 'report' // round report is ready to read
  | 'over'; // game finished

export type ControllerEvent =
  | { type: 'view' } // the view changed (new round, new orders accepted, someone pressed Ready)
  | { type: 'phase'; phase: Phase }
  | { type: 'error'; message: string }
  | { type: 'timer'; endsAt: number | null };

export interface SubmitFeedback {
  /** Orders the engine accepted (all of them unless some were invalid). */
  accepted: Order[];
  /** Rejected orders with a player-readable reason. */
  errors: { index: number; order: Order; error: string }[];
}

export interface GameController {
  /** Player id this controller is planning for right now (hot-seat: the current human), null when spectating. */
  readonly seat: string | null;
  readonly phase: Phase;
  /** Fog-filtered view for the current seat (engine viewFor), null before the game starts. */
  view(): PlayerView | null;
  /** Replace this seat's planned orders for the round. Orders are checked against projected stock. */
  submit(orders: Order[]): SubmitFeedback;
  /** This seat is done planning. The round resolves when every human is ready or the timer ends. */
  ready(): void;
  /** Player ids still planning (for the "waiting for" list). */
  waitingFor(): string[];
  /** Planning deadline as a Date.now() timestamp, or null for no timer. */
  timerEndsAt(): number | null;
  /** Listen for changes; returns an unsubscribe function. */
  subscribe(fn: (event: ControllerEvent) => void): () => void;
}
