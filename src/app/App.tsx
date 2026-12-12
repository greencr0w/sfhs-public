import { useEffect, useRef, useState } from 'react';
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
import { ErrorBoundary } from './components/ErrorBoundary';
import { GlitchLayer } from './components/GlitchLayer';
import { trigger } from './fx';
import type { GlitchLevel } from './fx';
import { play, setVolume } from './sound';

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
    setVolume(prefs.volume);
  }, [prefs]);

  // Soft clicks on buttons and links.
  const clicks = prefs.sound && prefs.uiSounds;
  useEffect(() => {
    if (!clicks) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (el?.closest?.('button, .btn, a, select, summary, input[type="checkbox"], input[type="radio"]')) play('click');
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [clicks]);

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
        <label className="check" title="Terminal beeps, alarms, static and trace pings">
          <input type="checkbox" checked={prefs.sound} onChange={(e) => setPref({ sound: e.target.checked })} /> Sound
        </label>
        <EffectsMenu prefs={prefs} setPref={setPref} />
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
      <main>
        <ErrorBoundary key={route.join('/')} backLabel="Back to networks">
          {body}
        </ErrorBoundary>
      </main>
      {!prefs.reduceMotion && (
        <GlitchLayer level={prefs.glitches} ambient={view !== 'edit'} sound={prefs.sound && !isPlayerWindow} />
      )}
    </div>
  );
}

const LEVELS: { id: GlitchLevel; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'subtle', label: 'Subtle' },
  { id: 'intense', label: 'Intense' },
];

/** Screen and sound settings, in a drop-down so the top bar stays short. */
function EffectsMenu({ prefs, setPref }: { prefs: Prefs; setPref: (p: Partial<Prefs>) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current) ref.current.open = false;
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, []);
  const glitchOff = prefs.reduceMotion;
  return (
    <details className="fxmenu" ref={ref}>
      <summary className="link" title="Screen effects, glitches and volume">
        Effects
      </summary>
      <div className="fxmenu__panel">
        <label className="check" title="Scanlines, screen glow, grain and flicker">
          <input type="checkbox" checked={prefs.scanlines} onChange={(e) => setPref({ scanlines: e.target.checked })} /> CRT screen
        </label>
        <div className="fxmenu__row fxmenu__row--stack">
          <span className={glitchOff ? 'hint' : ''}>Static &amp; glitches</span>
          <div className="seg seg--small" role="radiogroup" aria-label="Static and glitches">
            {LEVELS.map((l) => (
              <label key={l.id} className={prefs.glitches === l.id ? 'on' : ''}>
                <input type="radio" name="fx-glitches" checked={prefs.glitches === l.id} disabled={glitchOff} onChange={() => setPref({ glitches: l.id })} />
                {l.label}
              </label>
            ))}
          </div>
        </div>
        {glitchOff && <p className="hint fxmenu__note">Off while Reduce motion is on.</p>}
        <label className="check">
          <input type="checkbox" checked={prefs.reduceMotion} onChange={(e) => setPref({ reduceMotion: e.target.checked })} /> Reduce motion
        </label>
        <hr />
        <label className="fxmenu__row" title="Master volume">
          <span className={prefs.sound ? '' : 'hint'}>Volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={prefs.volume}
            disabled={!prefs.sound}
            onChange={(e) => setPref({ volume: Number(e.target.value) })}
            onPointerUp={() => play('success')}
            aria-label="Volume"
          />
          <span className="fxmenu__val">{Math.round(prefs.volume * 100)}%</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={prefs.uiSounds} disabled={!prefs.sound} onChange={(e) => setPref({ uiSounds: e.target.checked })} /> Button clicks
          and typing sounds
        </label>
        {!prefs.sound && <p className="hint fxmenu__note">Sound is off. Tick Sound in the top bar to hear effects.</p>}
        <div className="fxmenu__row">
          <span>Try it</span>
          <button type="button" className="btn btn--small" disabled={glitchOff || prefs.glitches === 'off'} onClick={() => trigger('static', 2, true)}>
            Static
          </button>
          <button type="button" className="btn btn--small" disabled={glitchOff || prefs.glitches === 'off'} onClick={() => trigger('glitch', 2, true)}>
            Glitch
          </button>
        </div>
      </div>
    </details>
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
