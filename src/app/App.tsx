import { useEffect, useState } from 'react';
import { findRuleset } from '../rulesets';
import { go, useHashRoute, useStorageTick } from './hooks';
import { APP_NAME, APP_SUBTITLE } from './meta';
import { Credits } from './screens/Credits';
import { Editor } from './screens/Editor';
import { Help } from './screens/Help';
import { Library } from './screens/Library';
import { Account, Invite, Join, Login, Room } from './screens/Online';
import { refreshAuth, useAuth } from './session-store';
import { Play } from './screens/Play';
import { Run } from './screens/Run';
import { loadAll, loadEncounter, loadPrefs, loadSession, savePrefs } from './storage';
import type { Prefs } from './storage';

export function App() {
  useStorageTick();
  const route = useHashRoute();
  const [view, id] = route;
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const setPref = (p: Partial<Prefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    savePrefs(next);
  };

  const auth = useAuth();
  useEffect(() => {
    void refreshAuth();
  }, []);

  useEffect(() => {
    document.body.classList.toggle('scanlines', prefs.scanlines && !prefs.reduceMotion);
    document.body.classList.toggle('reduce-motion', prefs.reduceMotion);
  }, [prefs]);

  const isPlayerWindow = view === 'play';
  let body: React.ReactNode;
  const encounter = id ? loadEncounter(id) : null;
  const ruleset = encounter ? findRuleset(encounter.ruleset.id, encounter.ruleset.version) : undefined;

  if (view === 'credits') body = <Credits />;
  else if (view === 'help') body = <Help />;
  else if (view === 'login') body = <Login next={route.slice(1).join('/') || undefined} />;
  else if (view === 'invite' && id) body = <Invite token={id} />;
  else if (view === 'join') body = <Join />;
  else if (view === 'account') body = <Account />;
  else if (view === 'room' && id) body = <Room code={id.toUpperCase()} prefs={prefs} />;
  else if (!view || !id) body = <Library encounters={loadAll()} />;
  else if (!encounter) body = <Missing text="That network is not on this device." />;
  else if (!ruleset)
    body = <Missing text={`This network needs the ${encounter.ruleset.id} rules (version ${encounter.ruleset.version}), which this version of the app does not have.`} />;
  else if (view === 'edit') body = <Editor encounter={encounter} ruleset={ruleset} />;
  else if (view === 'run') body = <Run encounter={encounter} ruleset={ruleset} session={loadSession(encounter)} prefs={prefs} />;
  else if (view === 'play') body = <Play encounter={encounter} ruleset={ruleset} session={loadSession(encounter)} prefs={prefs} />;
  else body = <Missing text="Page not found." />;

  return (
    <div className="app">
      <header className="topbar">
        {isPlayerWindow ? (
          <span className="brand">
            <BrandMark />
            <span className="brand__name">{APP_NAME}</span> <small>{ruleset?.terminology.relay ?? ''} link</small>
          </span>
        ) : (
          <a className="brand" href="#/" onClick={() => go('')}>
            <BrandMark />
            <span className="brand__name">{APP_NAME}</span> <small>{APP_SUBTITLE}</small>
          </a>
        )}
        <span className="spacer" />
        <StatusReadout online={!!auth.server} />
        <label className="check" title="Scanlines, screen glow, grain and flicker">
          <input type="checkbox" checked={prefs.scanlines} onChange={(e) => setPref({ scanlines: e.target.checked })} /> CRT
        </label>
        <label className="check" title="Terminal beeps, alarms and trace ticks">
          <input type="checkbox" checked={prefs.sound} onChange={(e) => setPref({ sound: e.target.checked })} /> Sound
        </label>
        <label className="check">
          <input type="checkbox" checked={prefs.reduceMotion} onChange={(e) => setPref({ reduceMotion: e.target.checked })} /> Reduce motion
        </label>
        {!isPlayerWindow && auth.server && (
          <>
            <a className="link" href="#/join">
              Join
            </a>
            {auth.me ? (
              <a className="link" href="#/account">
                {auth.me.username}
              </a>
            ) : (
              <a className="link" href="#/login">
                Sign in
              </a>
            )}
          </>
        )}
        {!isPlayerWindow && (
          <a className="link" href="#/help">
            Help
          </a>
        )}
        {!isPlayerWindow && (
          <a className="link" href="#/credits">
            Credits
          </a>
        )}
      </header>
      <main>{body}</main>
    </div>
  );
}

function BrandMark() {
  return (
    <svg className="brand__mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 2h20v20H2z" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6 8l4 4-4 4M12 16h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}

/** Decorative status lights and a local clock in the title bar. */
function StatusReadout({ online }: { online: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="status" aria-hidden="true">
      <span className="status__item">
        <span className="led led--on" /> SYS
      </span>
      <span className="status__item">
        <span className={`led ${online ? 'led--on' : 'led--idle'}`} /> {online ? 'NET' : 'LOCAL'}
      </span>
      <span className="status__clock">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}</span>
    </span>
  );
}

function Missing({ text }: { text: string }) {
  return (
    <div className="screen screen--library">
      <div className="library">
        <p className="banner banner--error">{text}</p>
        <a className="btn" href="#/">
          Back to networks
        </a>
      </div>
    </div>
  );
}
