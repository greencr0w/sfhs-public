import { useState } from 'react';
import type { View } from '../../engine';

interface Step {
  title: string;
  body: string;
  done(v: View, selected: string | null): boolean;
}

const byName = (v: View, name: string) => v.nodes.find((n) => n.name === name);
const open = (v: View, name: string) => !!byName(v, name)?.unlocked;

/** The tutorial's steps, matched to the nodes of the "Tutorial: Training Sim" template. */
const STEPS: Step[] = [
  {
    title: 'Pick a node',
    body: 'This is the GM screen. Click "Training Folder" on the map. Nodes with an amber icon can be hacked right now.',
    done: (v, sel) => sel === byName(v, 'Training Folder')?.id || open(v, 'Training Folder'),
  },
  {
    title: 'Hack it',
    body: 'On the right, press "Roll 1d20". The bonus is filled in from the hacker\'s Int and proficiency. Meet or beat the DC to get in. Failed? Roll again; each failure counts towards the limit at the top.',
    done: (v) => open(v, 'Training Folder'),
  },
  {
    title: 'Read a file',
    body: 'Opening the folder revealed what is inside. Hack "Sticky Note" and read it.',
    done: (v) => open(v, 'Sticky Note'),
  },
  {
    title: 'Use a password',
    body: 'The Vault is hard (DC 15 or more). Select it, type the password from the note into the password box and press Try. A password opens a node without a roll.',
    done: (v) => open(v, 'Vault'),
  },
  {
    title: 'Firewall and controls',
    body: 'Hack "Training Firewall", then select "Training Room Door" behind it, hack it, and press Operate.',
    done: (v) => v.log.some((l) => l.event === 'controlUsed'),
  },
  {
    title: 'Run it for players',
    body: 'Press "Player window" in the toolbar: it shows only what players have found. Put it on a second screen. To play from separate devices, sign in and use "Play online".',
    done: () => false,
  },
];

/** Step-by-step coach on the run screen for the tutorial network. */
export function Tutorial({ view, selected }: { view: View; selected: string | null }) {
  const [hidden, setHidden] = useState(false);
  const [manual, setManual] = useState(0);
  if (hidden) return null;
  const auto = STEPS.findIndex((s) => !s.done(view, selected));
  const idx = Math.max(manual, auto === -1 ? STEPS.length - 1 : auto);
  const step = STEPS[Math.min(idx, STEPS.length - 1)]!;
  const last = idx >= STEPS.length - 1;
  return (
    <div className="coach" role="region" aria-label="Tutorial">
      <div className="row">
        <strong>
          Tutorial {Math.min(idx, STEPS.length - 1) + 1}/{STEPS.length}: {step.title}
        </strong>
        <span className="spacer" />
        <button className="btn" onClick={() => setHidden(true)} title="Hide the tutorial">
          Hide
        </button>
      </div>
      <p>{step.body}</p>
      {last ? (
        <p className="hint">
          That's the basics. Press Reset to try again, read <a href="#/help">How to play</a>, or go back to the <a href="#/">library</a> and build your own.
        </p>
      ) : (
        <button className="btn" onClick={() => setManual(idx + 1)}>
          Skip this step
        </button>
      )}
    </div>
  );
}
