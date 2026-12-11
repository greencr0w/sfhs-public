import { useState } from 'react';
import type { Encounter, Ruleset, Session } from '../../engine';
import { useLocalController } from '../controller';
import { go } from '../hooks';
import type { Prefs } from '../storage';
import { Tutorial } from '../components/Tutorial';
import { Console } from './Console';
import { GoOnline } from './Online';

/** GM screen for running a session at the table. */
export function Run({ encounter, ruleset, session, prefs }: { encounter: Encounter; ruleset: Ruleset; session: Session | null; prefs: Prefs }) {
  const ctl = useLocalController(encounter, ruleset, session, true);
  return (
    <Console
      ctl={ctl}
      ruleset={ruleset}
      prefs={prefs}
      coach={encounter.tutorial ? (view, selected) => <Tutorial view={view} selected={selected} /> : undefined}
      toolbarExtra={
        <>
          <PlayerWindowButton encounterId={encounter.id} />
          <GoOnline encounter={encounter} />
          <button className="btn" onClick={() => go(`edit/${encounter.id}`)}>
            Edit
          </button>
        </>
      }
    />
  );
}

/**
 * Opens (or brings back) the table-mode player view in its own window.
 * A second press used to reload the old window behind the GM screen, which looked like nothing
 * happened, and a blocked popup failed without a word. Now the window is focused, and if the
 * browser refuses to open it the GM gets a plain link instead.
 */
function PlayerWindowButton({ encounterId }: { encounterId: string }) {
  const [blocked, setBlocked] = useState(false);
  const href = `#/play/${encounterId}`;
  const open = () => {
    let win: Window | null = null;
    try {
      win = window.open(href, `eghs-play-${encounterId}`, 'popup,width=1100,height=800');
    } catch {
      win = null;
    }
    if (!win) {
      setBlocked(true);
      return;
    }
    setBlocked(false);
    try {
      win.focus();
    } catch {
      /* some browsers refuse focus(); the window is still open */
    }
  };
  return (
    <>
      <button className="btn" onClick={open} title="Show players only what they have found, on a second screen">
        Player window
      </button>
      {blocked && (
        <span className="hint" role="status">
          The browser blocked the window.{' '}
          <a href={href} target="_blank">
            Open the player view in a new tab
          </a>{' '}
          or allow popups for this site.
        </span>
      )}
    </>
  );
}
