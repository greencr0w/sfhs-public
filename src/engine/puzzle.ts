import type { Puzzle, PuzzleKind, PuzzleMode } from './types';

/**
 * Node puzzles: ICE minigames that bar a node as well as (or instead of) the
 * hack check. Ported from the 5e Lockpicking Sim's arcane lock puzzles, with the
 * same three modes. Pure helpers: checking an answer, what a player may see
 * (never the answer, only the parts their hints have revealed), and making a
 * random puzzle for the editor.
 */

export const PUZZLE_KINDS: { id: PuzzleKind; label: string; help: string }[] = [
  { id: 'portknock', label: 'Port knock', help: 'Knock on the right ports in the right order.' },
  { id: 'rotors', label: 'Cipher rotors', help: 'Turn the rotors until their bytes line up.' },
  { id: 'passphrase', label: 'Passphrase', help: 'Crack the passphrase from a riddle or an intercepted cipher.' },
  { id: 'routing', label: 'Packet routing', help: 'Route the packet from relay to neighbouring relay, visiting each once. A bad route makes the ICE lash back (CP damage).' },
  { id: 'firewall', label: 'Firewall rules', help: 'Set the right protocol in each firewall rule slot.' },
  { id: 'sweep', label: 'Signal sweep', help: 'Tune the carrier to each channel in turn and lock it. The handshake only completes on the right hops.' },
  { id: 'packet', label: 'Packet crafting', help: 'Set every flag field in the packet header so it slips past the filter.' },
  { id: 'ids', label: 'IDS thresholds', help: 'Set each sensor to exactly its threshold. Get one wrong and the intrusion detector trips loudly.' },
];

export const PUZZLE_MODES: { id: PuzzleMode; label: string; help: string }[] = [
  { id: 'and', label: 'Check and puzzle', help: 'The hack check and the puzzle are both needed.' },
  { id: 'or', label: 'Check or puzzle', help: 'The hack check or the puzzle: either one opens the node.' },
  { id: 'hints', label: 'Puzzle; checks give hints', help: 'Only the puzzle opens it. Each successful check reveals part of the answer.' },
];

/** The twelve ports a port knock offers, in the order they are shown. */
export const PORTS = [21, 22, 23, 25, 53, 80, 110, 143, 443, 3306, 8080, 31337] as const;
/** The eight bytes on each cipher rotor. */
export const ROTOR_BYTES = ['00', '1F', '3C', '5A', '7E', '9B', 'C4', 'FF'] as const;
export const ROUTING_RELAYS = 9;
export const PROTOCOLS = ['SSH', 'TLS', 'TCP', 'UDP', 'ICMP', 'DNS', 'HTTP', 'FTP'] as const;
export const SWEEP_CHANNELS = 40;
/** Two-bit flag values for packet crafting, as shown. */
export const PACKET_FLAGS = ['00', '01', '10', '11'] as const;
export const PACKET_FIELDS = ['SYN', 'ACK', 'PSH', 'URG', 'ECN', 'TOS', 'OPT'] as const;
export const IDS_LEVELS = 5;
export const IDS_SENSORS = ['Rate', 'Size', 'Entropy', 'Origin', 'Timing', 'Payload', 'Session'] as const;

/** What a player may know about a puzzle. */
export interface PuzzleView {
  kind: PuzzleKind;
  mode: PuzzleMode;
  clue: string;
  /** Ports to knock, rotors, relays in the route, or rule slots. Letters for a passphrase. */
  length: number;
  /** Per position: revealed by hints, or null. For a passphrase, revealed letters (null for hidden ones, spaces shown). */
  revealed: (number | string | null)[];
  solved: boolean;
  checkPassed: boolean;
  hints: number;
  maxHints: number;
  tries: number;
}

export function normalizeWord(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function partsOf(p: Puzzle): (number | string)[] {
  if (p.kind === 'passphrase') return [...(p.answer ?? '')];
  if (p.kind === 'firewall') return p.rules ?? [];
  return p.sequence ?? [];
}

/** How many hints a puzzle can give: never the whole answer. */
export function maxHints(p: Puzzle): number {
  if (p.kind === 'passphrase') return Math.floor(normalizeWord(p.answer ?? '').length / 2);
  return Math.max(0, partsOf(p).length - 1);
}

/** Letters a passphrase reveals after `hints` hints: spread along the word. */
function passphraseRevealed(answer: string, hints: number): (string | null)[] {
  const chars = [...answer];
  const letterIdx = chars.map((c, i) => (/[a-z0-9]/i.test(c) ? i : -1)).filter((i) => i >= 0);
  const show = new Set<number>();
  for (let k = 0; k < hints && k < letterIdx.length; k++) {
    show.add(letterIdx[Math.floor((k * letterIdx.length) / Math.max(1, hints))]!);
  }
  // Spread can collide; top up from the left.
  for (const i of letterIdx) {
    if (show.size >= Math.min(hints, letterIdx.length)) break;
    show.add(i);
  }
  return chars.map((c, i) => (/[a-z0-9]/i.test(c) ? (show.has(i) ? c.toUpperCase() : null) : c));
}

export function puzzleView(p: Puzzle, state: { puzzleSolved?: boolean; checkPassed?: boolean; hints?: number; puzzleTries?: number }): PuzzleView {
  const hints = Math.min(state.hints ?? 0, maxHints(p));
  const parts = partsOf(p);
  const solved = !!state.puzzleSolved;
  const revealed =
    p.kind === 'passphrase'
      ? passphraseRevealed(p.answer ?? '', solved ? 999 : hints)
      : parts.map((v, i) => (solved || i < hints ? v : null));
  return {
    kind: p.kind,
    mode: p.mode,
    clue: p.clue,
    length: parts.length,
    revealed,
    solved,
    checkPassed: !!state.checkPassed,
    hints,
    maxHints: maxHints(p),
    tries: state.puzzleTries ?? 0,
  };
}

/** True if the answer solves the puzzle. Answers are index lists (ports, rotors, relays), protocol names, or a word. */
export function checkAnswer(p: Puzzle, answer: unknown): boolean {
  if (p.kind === 'passphrase') {
    if (typeof answer !== 'string' || answer.length > 200) return false;
    const want = normalizeWord(p.answer ?? '');
    return want !== '' && normalizeWord(answer) === want;
  }
  if (!Array.isArray(answer)) return false;
  const want = partsOf(p);
  if (answer.length !== want.length || want.length === 0) return false;
  if (p.kind === 'firewall') return want.every((w, i) => typeof answer[i] === 'string' && answer[i].toUpperCase() === String(w).toUpperCase());
  return want.every((w, i) => typeof answer[i] === 'number' && answer[i] === w);
}

/** True if two relays are next to each other on the 3 x 3 grid (including diagonals). */
export function relayAdjacent(a: number, b: number): boolean {
  if (a === b) return false;
  const [ax, ay, bx, by] = [a % 3, Math.floor(a / 3), b % 3, Math.floor(b / 3)];
  return Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1;
}

/** Problems with a puzzle as designed, for the editor and import. */
export function puzzleProblems(p: Puzzle): string[] {
  const out: string[] = [];
  const seq = p.sequence ?? [];
  switch (p.kind) {
    case 'portknock':
      if (seq.length < 2 || seq.length > 8) out.push('A port knock needs 2 to 8 ports.');
      if (seq.some((n) => !Number.isInteger(n) || n < 0 || n >= PORTS.length)) out.push(`Pick ports from the list of ${PORTS.length}.`);
      if (new Set(seq).size !== seq.length) out.push('Each port can be knocked only once.');
      break;
    case 'rotors':
      if (seq.length < 2 || seq.length > 4) out.push('Use 2 to 4 rotors.');
      if (seq.some((n) => !Number.isInteger(n) || n < 0 || n >= ROTOR_BYTES.length)) out.push(`Each rotor has ${ROTOR_BYTES.length} positions.`);
      break;
    case 'routing':
      if (seq.length < 3 || seq.length > ROUTING_RELAYS) out.push('A route needs 3 to 9 relays.');
      if (seq.some((n) => !Number.isInteger(n) || n < 0 || n >= ROUTING_RELAYS)) out.push('Relays are numbered 1 to 9.');
      if (new Set(seq).size !== seq.length) out.push('A route visits each relay once.');
      if (seq.some((n, i) => i > 0 && !relayAdjacent(seq[i - 1]!, n))) out.push('Each hop must go to a neighbouring relay.');
      break;
    case 'sweep':
      if (seq.length < 2 || seq.length > 5) out.push('A sweep needs 2 to 5 channels.');
      if (seq.some((n) => !Number.isInteger(n) || n < 0 || n >= SWEEP_CHANNELS)) out.push('Channels run 0 to 39.');
      if (seq.some((n, i) => i > 0 && seq[i - 1] === n)) out.push('Two hops in a row cannot use the same channel.');
      break;
    case 'packet':
      if (seq.length < 3 || seq.length > PACKET_FIELDS.length) out.push(`A header has 3 to ${PACKET_FIELDS.length} fields.`);
      if (seq.some((n) => !Number.isInteger(n) || n < 0 || n >= PACKET_FLAGS.length)) out.push('Flag values run 00 to 11.');
      if (seq.length && seq.every((n) => n === 0)) out.push('At least one flag must be set.');
      break;
    case 'ids':
      if (seq.length < 2 || seq.length > IDS_SENSORS.length) out.push(`Use 2 to ${IDS_SENSORS.length} sensors.`);
      if (seq.some((n) => !Number.isInteger(n) || n < 1 || n > IDS_LEVELS)) out.push('Thresholds run 1 to 5.');
      break;
    case 'passphrase':
      if (!normalizeWord(p.answer ?? '')) out.push('The passphrase needs an answer.');
      break;
    case 'firewall':
      if (!p.rules?.length || p.rules.length > 6) out.push('Use 1 to 6 rule slots.');
      if ((p.rules ?? []).some((e) => !(PROTOCOLS as readonly string[]).includes(e))) out.push('Unknown protocol.');
      break;
  }
  return out;
}

/** Caesar shift (letters only), used to make intercepted-cipher clues. */
export function caesar(text: string, shift: number): string {
  const k = ((shift % 26) + 26) % 26;
  return text.replace(/[a-z]/gi, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + k) % 26) + base);
  });
}

/** A clue that shows the passphrase encrypted with a Caesar shift. */
export function cipherClue(answer: string, shift: number): string {
  return `Intercepted packet: ${caesar(answer.toUpperCase(), shift)}. The sysadmin rotates the alphabet.`;
}

const PASSPHRASES = ['nebula', 'quasar', 'firewall', 'overclock', 'singularity', 'starlight', 'blackout', 'esper'];

/** A fresh random puzzle of a kind, for the editor. */
export function randomPuzzle(kind: PuzzleKind, mode: PuzzleMode = 'and', rnd = Math.random): Puzzle {
  const pick = (n: number) => Math.floor(rnd() * n);
  switch (kind) {
    case 'portknock': {
      const pool = PORTS.map((_, i) => i);
      const seq: number[] = [];
      for (let i = 0; i < 4; i++) seq.push(pool.splice(pick(pool.length), 1)[0]!);
      return { kind, mode, clue: 'The daemon only listens after the right knock. A sticky note on the console reads "mail, then web, then the old ways".', sequence: seq };
    }
    case 'rotors':
      return { kind, mode, clue: 'Three cipher rotors guard the key exchange. Align them to the session key.', sequence: [pick(8), pick(8), pick(8)] };
    case 'routing': {
      const seq = [pick(9)];
      while (seq.length < 5) {
        const next = Array.from({ length: 9 }, (_, i) => i).filter((r) => !seq.includes(r) && relayAdjacent(seq.at(-1)!, r));
        if (!next.length) break;
        seq.push(next[pick(next.length)]!);
      }
      return { kind, mode, clue: 'The packet must reach the core through the relay mesh. Half the routing table is corrupted.', sequence: seq };
    }
    case 'firewall': {
      const rules = Array.from({ length: 3 }, () => PROTOCOLS[pick(PROTOCOLS.length)]!);
      return { kind, mode, clue: 'Three firewall rules stand open. Only the right handshake passes.', rules };
    }
    case 'sweep': {
      const seq = [pick(SWEEP_CHANNELS)];
      while (seq.length < 3) {
        const n = pick(SWEEP_CHANNELS);
        if (n !== seq.at(-1)) seq.push(n);
      }
      return { kind, mode, clue: 'A frequency-hopping uplink. Somewhere in the noise, the carrier hops between three channels.', sequence: seq };
    }
    case 'packet': {
      const seq: number[] = Array.from({ length: 5 }, () => pick(PACKET_FLAGS.length));
      if (!seq.some((n) => n !== 0)) seq[2] = 2;
      return { kind, mode, clue: 'A deep packet filter drops anything with the wrong header flags. Craft one it lets through.', sequence: seq };
    }
    case 'ids':
      return { kind, mode, clue: 'Five intrusion sensors watch the link. Tune each to its threshold before you move.', sequence: Array.from({ length: 5 }, () => 1 + pick(IDS_LEVELS)) };
    case 'passphrase': {
      const answer = PASSPHRASES[pick(PASSPHRASES.length)]!;
      return { kind, mode, clue: cipherClue(answer, 1 + pick(25)), answer };
    }
  }
}

/** Reads a puzzle from untrusted JSON, or undefined if there isn't a usable one. */
export function readPuzzle(raw: unknown): Puzzle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const kind = PUZZLE_KINDS.find((k) => k.id === r.kind)?.id;
  if (!kind) return undefined;
  const mode = PUZZLE_MODES.find((m) => m.id === r.mode)?.id ?? 'and';
  const p: Puzzle = { kind, mode, clue: typeof r.clue === 'string' ? r.clue.slice(0, 1000) : '' };
  if (Array.isArray(r.sequence)) p.sequence = r.sequence.slice(0, 12).map((n) => Math.trunc(Number(n)) || 0);
  if (typeof r.answer === 'string') p.answer = r.answer.slice(0, 80);
  if (Array.isArray(r.rules)) p.rules = r.rules.slice(0, 6).map((e) => String(e).toUpperCase());
  return p;
}
