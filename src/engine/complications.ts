/**
 * The complications deck: random twists the GM draws during a run (or that
 * come up every few rounds). The same layout as the 5e Lockpicking Sim's deck,
 * with hacking cards. Effects live in session.ts (drawComplication).
 */
export interface ComplicationCard {
  id: string;
  title: string;
  /** What everyone reads when it is drawn. */
  text: string;
  /** Only in the deck when the network has a rival hacker. */
  needsRival?: boolean;
}

export const COMPLICATIONS: ComplicationCard[] = [
  { id: 'shift-change', title: 'Shift change', text: 'A new admin logs in. The sysadmin sweep comes a round sooner (no sweep coming: +1 heat).' },
  { id: 'power-flicker', title: 'Power flicker', text: 'The rig browns out. The next hack check has disadvantage.' },
  { id: 'hot-patch', title: 'Hot patch', text: 'A security patch rolls out. A locked node you can see gets DC +2.' },
  { id: 'sloppy-admin', title: 'Sloppy admin', text: 'Someone left a debug port open. A locked node you can see gets DC −2.' },
  { id: 'backup-window', title: 'Backup window', text: 'The nightly backup hogs the network. The next hack check gets +2.' },
  { id: 'log-rotation', title: 'Log rotation', text: 'The logs roll over and your errors go with them. Heat −2.' },
  { id: 'honeypot', title: 'Honeypot ping', text: 'You brush a honeypot. Heat +2.' },
  { id: 'rearm', title: 'Watchdog restart', text: 'A watchdog restarts a countermeasure you had disarmed. It is armed again.' },
  { id: 'ice-shuffle', title: 'ICE reshuffle', text: 'The ICE rotates its keys. Every unsolved puzzle loses one hint.' },
  { id: 'lucky-break', title: 'Lucky break', text: 'A forgotten backdoor. The next hack check has advantage.' },
  { id: 'rival-surge', title: 'Rival surge', text: 'The rival hacker finds a shortcut and moves one node closer.', needsRival: true },
];
