import { useEffect, useRef, useState } from 'react';
import { isCountermeasure } from '../../engine';
import { APPROACHES } from '../../engine';
import type { Action, Approach, CheckInput, ConnectionType, HackerState, Ruleset, ThreatAction, View, ViewCountdown, ViewNode } from '../../engine';
import { ActingHacker, CheckForm, SecretRolls } from '../components/HackPanel';
import { NetworkMap } from '../components/NetworkMap';
import type { MapItem } from '../components/NetworkMap';
import { FileText } from '../components/FileText';
import { TerminalLog } from '../components/TerminalLog';
import type { Controller } from '../controller';
import { Icon, iconFor } from '../icons';
import { TYPE_LABEL } from '../labels';
import { play, playFor } from '../sound';
import { PuzzlePanel } from '../components/PuzzlePanel';
import { WardPanel } from '../components/WardPanel';
import { NO_BLACK_HAT, arcanaOf } from '../../engine';
import type { WardActions } from '../components/WardPanel';
import { glitchFor, trigger } from '../fx';
import { ObjectivesPanel, PressureAlerts, VictoryBanner } from '../components/Objectives';
import { TraceCloser } from '../components/TraceCloser';
import { DeckPanel, PlanningPanel, RivalPanel } from '../components/Extras';
import type { Prefs } from '../storage';

const ABILITY: Record<string, string> = { Str: 'Strength', Dex: 'Dexterity', Con: 'Constitution', Int: 'Intelligence', Wis: 'Wisdom', Cha: 'Charisma' };


const BLOCK_TEXT: Record<string, string> = {
  'not-discovered': 'Players have not found this node yet.',
  'parent-locked': 'Something above this node is still locked. Open any one route in to reach it.',
  puzzle: 'Solve the puzzle to get in.',
  'locked-out': 'The terminal is locked out.',
  'locked-out-section': 'A lockout has frozen this part of the network.',
  'requires-open': 'This node needs other nodes open first.',
  disconnected: 'This hacker is not connected.',
  planning: 'The run has not started: the crew is still planning.',
  warded: 'An esper seal bars this node. Suppress it, unravel it, or send its password (see Techno-arcana below).',
};

const EFFECT_VERB: Record<string, string> = { open: 'opens', disarm: 'switches off', reveal: 'reveals', lock: 'locks' };

/** A node's own edge plus a complication waiting for the next hack check. */
function nodeBoost(view: View, node: ViewNode) {
  const a = node.edge;
  const b = view.nextCheck;
  if (!a && !b) return null;
  if (!a || !b) return { ...(a ?? b)! };
  const bonus = (a.bonus ?? 0) + (b.bonus ?? 0);
  return { from: `${a.from}, ${b.from}`, ...(a.advantage || b.advantage ? { advantage: true } : {}), ...(a.disadvantage || b.disadvantage ? { disadvantage: true } : {}), ...(bonus ? { bonus } : {}) };
}

function clockText(c: ViewCountdown, now: number): string {
  if (c.unit === 'rounds') return `${c.remaining} round${c.remaining === 1 ? '' : 's'}`;
  const secs = c.endsAt !== null && !c.paused ? Math.max(0, Math.ceil((c.endsAt - now) / 1000)) : c.remaining;
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

function checkLabel(rs: Ruleset, node: { type: string }, skill: string | null): string {
  if (node.type !== 'skill' || !skill) return rs.checks.hack;
  const sk = rs.skills.find((s) => s.id === skill);
  if (sk) return `${ABILITY[sk.ability] ?? sk.ability} (${sk.name})`;
  const tool = rs.tools.find((t) => t.id === skill);
  return tool ? `${tool.name}` : rs.checks.hack;
}

/**
 * The play screen. The GM and the players render from a View (buildView); a
 * player's never contains secrets. Every change goes through ctl.dispatch, which
 * runs the rules locally (table mode) or on the server (online play).
 */
export function Console({
  ctl,
  ruleset,
  prefs,
  toolbarExtra,
  sideExtra,
  coach,
}: {
  ctl: Controller;
  ruleset: Ruleset;
  prefs: Prefs;
  toolbarExtra?: React.ReactNode;
  sideExtra?: React.ReactNode;
  /** Tutorial panel, given what is selected. */
  coach?: (view: View, selected: string | null) => React.ReactNode;
}) {
  const { view, gm, dispatch } = ctl;
  const [selected, setSelected] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; kind: 'success' | 'failure' } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const hacker: HackerState | undefined = view.hackers.find((h) => h.id === ctl.actor) ?? (ctl.fixedActor ? undefined : view.hackers[0]);
  const actorId = hacker?.id;

  // Flash a node when its hack result arrives (locally or from the server).
  const lastLogId = useRef(view.log.at(-1)?.id ?? 0);
  useEffect(() => {
    const fresh = view.log.filter((l) => l.id > lastLogId.current);
    lastLogId.current = view.log.at(-1)?.id ?? lastLogId.current;
    const events = fresh.map((l) => l.event);
    if (prefs.sound && fresh.length) playFor(events, { keys: prefs.uiSounds });
    const g = glitchFor(events);
    if (g) trigger(g.kind, g.strength);
    const hit = [...fresh].reverse().find((l) => (l.event === 'hack-success' || l.event === 'hack-failure') && l.nodeId);
    if (!hit) return;
    setFlash({ id: hit.nodeId!, kind: hit.event === 'hack-success' ? 'success' : 'failure' });
    const t = setTimeout(() => setFlash(null), 900);
    return () => clearTimeout(t);
  }, [view.log]);

  // Power-on sound and a crackle when a fresh run opens.
  useEffect(() => {
    if (view.log.length !== 1 || view.log[0]?.event !== 'session-start') return;
    if (prefs.sound) play('boot');
    trigger('static', 1);
  }, []);

  // Redraw real-time clocks.
  const running = [view.trace, view.purge, view.sweep].some((c) => c && c.unit === 'seconds' && !c.paused);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);

  const act = (a: Action) => dispatch(a);
  const check = (fn: (c: CheckInput) => Action) => (c: CheckInput) => dispatch(fn({ ...c, actor: actorId }));

  const skillIcon = (id: string) => ruleset.skills.find((s) => s.id === id)?.icon ?? ruleset.tools.find((t) => t.id === id)?.icon;
  const items: MapItem[] = view.nodes.map((n) => {
    const tags: string[] = [];
    let tone: MapItem['tone'] = isCountermeasure(n.type) ? 'countermeasure' : undefined;
    if (n.threat?.hostile) {
      tags.push(`HOSTILE ${n.threat.integrity}/${n.threat.maxIntegrity}`);
      tone = 'danger';
    }
    if (n.destroyed) (tags.push('DELETED'), (tone = 'dead'));
    if (n.erased) (tags.push('ERASED'), (tone = 'dead'));
    if (n.gm?.decoyOf) (tags.push('DECOY'), (tone = 'warn'));
    if (n.gm?.fired && !n.threat?.hostile) tags.push('FIRED');
    if (n.gm && isCountermeasure(n.type) && (n.gm.disarmed || !n.gm.armed)) tags.push('OFF');
    if (n.gm?.membersOnly) tags.push('MEMBERS');
    if (!n.unlocked && n.requires?.some((r) => !view.nodes.find((x) => x.id === r)?.unlocked)) tags.push('NEEDS KEYS');
    if (view.lockout?.section?.includes(n.id) && !n.unlocked) (tags.push('FROZEN'), (tone ??= 'warn'));
    if (n.ward && !n.ward.ended) tags.push(n.ward.suppressed ? 'WARD QUIET' : n.ward.kind === 'glyph' ? 'TRIGGER' : n.ward.kind ? n.ward.kind.toUpperCase() : 'AURA');
    const goal = view.objectives.find((o) => o.nodeId === n.id);
    if (goal) tags.push(goal.done ? 'GOAL DONE' : 'GOAL');
    if (n.edge && !n.unlocked) tags.push('EDGE');
    if (n.dcMod && !n.unlocked) tags.push(`DC ${n.dcMod > 0 ? '+' : ''}${n.dcMod}`);
    if (view.rival?.at === n.id) (tags.push(view.rival.won ? 'RIVAL GOT IT' : 'RIVAL'), (tone ??= 'warn'));
    return {
      id: n.id,
      type: n.type,
      name: n.name,
      tier: n.tier,
      parentId: n.parentId,
      extraParentIds: n.extraParentIds,
      secretRouteIds: n.gm?.secretRoutes?.filter((r) => !r.found).map((r) => r.parentId),
      position: n.position,
      dc: n.type === 'entry' ? undefined : n.dc,
      open: n.unlocked,
      hiddenFromPlayers: gm ? !n.gm?.discovered : false,
      hackable: n.hackable || n.rootOpenable || (!!n.puzzle?.workable && !n.puzzle.solved),
      flash: flash?.id === n.id ? flash.kind : undefined,
      icon: iconFor({ type: n.type, variant: n.variant, skill: n.skill }, skillIcon),
      tags,
      tone,
    };
  });

  const node = view.nodes.find((n) => n.id === selected);
  const modifiers = view.modifiers;
  const hostile = view.nodes.filter((n) => n.threat?.hostile && !n.destroyed);
  const anyErased = view.nodes.some((n) => n.erased);
  const canAct = gm || !!hacker;

  return (
    <SecretRolls.Provider value={view.secretRolls && !gm}>
    <ActingHacker.Provider value={hacker ? { intMod: hacker.intMod, proficiency: hacker.proficiency } : null}>
    <div className={`screen ${gm ? 'screen--run' : 'screen--play'}`}>
      <div className="toolbar">
        {!gm && <strong>{view.encounterName}</strong>}
        {view.planning?.active ? <span className="chip chip--warn">PLANNING</span> : <span className="chip">Round {view.round}</span>}
        {gm &&
          (view.planning?.active ? (
            <button className="btn btn--primary" onClick={() => act({ type: 'gmStartRun' })}>
              Start the run
            </button>
          ) : (
            <button className="btn" onClick={() => act({ type: 'nextRound' })}>
              Next round
            </button>
          ))}
        <span className={`chip ${view.failures >= view.failureThreshold ? 'chip--danger' : ''}`}>
          Failures {view.failures}/{view.failureThreshold}
        </span>
        {view.complete && <span className="chip chip--good chip--win">OBJECTIVE COMPLETE</span>}
        {view.alert && !view.complete && <span className="chip chip--danger">ALERT</span>}
        {view.root && <span className="chip chip--good">ROOT</span>}
        {view.dynamic && <span className="chip" title="Dynamic Hacking: the lead makes checks, supports assist">DYNAMIC</span>}
        {view.dynamic && view.assist > 0 && <span className="chip chip--good">ASSIST DC −{view.assist}</span>}
        {view.rank === 'member' && <span className="chip chip--good">MEMBER</span>}
        {view.daemonActive && (gm || view.nodes.some((n) => n.type === 'security')) && <span className="chip chip--warn">DAEMON ACTIVE</span>}
        {gm ? (
          <select
            aria-label="Connection type"
            value={view.connection}
            onChange={(e) => act({ type: 'gmConnection', connection: e.target.value as ConnectionType })}
          >
            {(Object.keys(ruleset.connections) as ConnectionType[]).map((c) => (
              <option key={c} value={c}>
                {ruleset.connections[c].label}
              </option>
            ))}
          </select>
        ) : (
          <span className="chip">{ruleset.connections[view.connection].label}</span>
        )}
        {canAct && (
          <button className="btn" title="Senses esper wards on every node you have found: triggers are located and illusions seen through" onClick={() => act({ type: 'detectMagic' })}>
            <Icon name="special/search" /> {arcanaOf(ruleset).detect}
          </button>
        )}
        <span className="spacer" />
        {gm && (
          <>
            <button className="btn" disabled={!ctl.canUndo} onClick={ctl.undo}>
              Undo
            </button>
            <button
              className="btn"
              onClick={() => {
                if (window.confirm('Reset this session? Progress and the log are cleared. The network itself is not changed.')) act({ type: 'reset' });
              }}
            >
              Reset
            </button>
          </>
        )}
        {toolbarExtra}
      </div>

      <VictoryBanner view={view} />
      {view.trace && !view.complete && <TraceCloser clock={view.trace} now={now} />}
      <Alerts
        extra={
          <PressureAlerts
            view={view}
            gm={gm}
            now={now}
            ruleset={ruleset}
            canDistract
            jackOutAs={canAct && hacker?.status === 'connected' ? hacker.name : undefined}
            act={{
              jackOut: () => act({ type: 'disconnect' }),
              distract: (c, by) => dispatch({ type: 'distract', check: { ...c, actor: actorId }, ...(by ? { by } : {}) }),
              heat: (n) => act({ type: 'gmHeat', heat: n }),
              alert: (on) => act({ type: 'gmAlert', on }),
              pauseSweep: (paused) => act({ type: 'pause', which: 'sweep', paused }),
            }}
          />
        }
        view={view}
        gm={gm}
        now={now}
        ruleset={ruleset}
        modifiers={modifiers}
        hacker={hacker}
        hostile={hostile}
        onSelect={setSelected}
        canAct={canAct}
        act={{
          lockoutBypass: check((c) => ({ type: 'lockoutBypass', check: c })),
          engineerBypass: () => act({ type: 'engineerBypass' }),
          clearLockout: () => act({ type: 'gmClearLockout' }),
          traceFight: check((c) => ({ type: 'traceFight', check: c })),
          disconnect: () => act({ type: 'disconnect' }),
          pause: (which, paused) => act({ type: 'pause', which, paused }),
          stopTrace: () => act({ type: 'gmStopTrace' }),
          purgeCopy: (ids) => check((c) => ({ type: 'purgeCopy', nodeIds: ids, check: c })),
          executePurge: () => act({ type: 'gmExecutePurge' }),
          cancelPurge: () => act({ type: 'gmCancelPurge' }),
          cleanse: check((c) => ({ type: 'cleanse', check: c })),
          reconnect: (id) => act({ type: 'gmReconnect', hackerId: id }),
        }}
      />
      {ctl.error && (
        <div className="banner banner--error" role="alert">
          {ctl.error} <button onClick={ctl.clearError}>×</button>
        </div>
      )}

      <div className="split">
        <NetworkMap items={items} selectedId={selected} onSelect={setSelected} />
        <aside className="side">
          <div className="inspector">
            {coach?.(view, selected)}
            <ObjectivesPanel
              view={view}
              gm={gm}
              onTick={(id, done) => act({ type: 'gmObjective', id, done })}
              onComplete={(complete) => act({ type: 'gmComplete', complete })}
            />
            <PlanningPanel
              view={view}
              gm={gm}
              ruleset={ruleset}
              selected={node}
              canScout
              onScout={(c, by) => dispatch({ type: 'scout', check: { ...c, actor: actorId }, ...(by || hacker ? { by: by || hacker!.name } : {}) })}
              onSpend={(use, nodeId) => act({ type: 'spendIntel', use, ...(nodeId ? { nodeId } : {}) })}
              onStart={() => act({ type: 'gmStartRun' })}
            />
            <DeckPanel view={view} gm={gm} onDraw={() => act({ type: 'gmDrawComplication' })} />
            <RivalPanel view={view} ruleset={ruleset} canAct={canAct} onCounter={check((c) => ({ type: 'counterRival', check: c }))} onSelect={setSelected} />
            {!ctl.fixedActor && view.hackers.length > 1 && (
              <label className="field field--inline">
                Acting as
                <select value={actorId} onChange={(e) => ctl.setActor?.(e.target.value)}>
                  {view.hackers.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!gm && !hacker && <p className="hint">You are watching. The GM can make you a hacker.</p>}
            {view.canSearch && canAct && (
              <form
                className="inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const term = new FormData(e.currentTarget).get('term') as string;
                  act({ type: 'search', term });
                  e.currentTarget.reset();
                }}
              >
                <Icon name="special/search" /> <input name="term" placeholder="Search the network" aria-label="Search term" />
                <button className="btn">Search</button>
              </form>
            )}
            {node ? (
              <NodePanel
                key={node.id}
                node={node}
                view={view}
                ruleset={ruleset}
                gm={gm}
                canAct={canAct}
                hacker={hacker}
                modifiers={modifiers}
                sound={prefs.sound}
                act={{
                  hack: check((c) => ({ type: 'hack', nodeId: node.id, check: c })),
                  assist: check((c) => ({ type: 'assist', check: c })),
                  password: (text) => act({ type: 'password', nodeId: node.id, text }),
                  gmRoute: (parentId, found) => act({ type: 'gmRoute', nodeId: node.id, parentId, found }),
                  solve: (answer) => act({ type: 'solvePuzzle', nodeId: node.id, answer }),
                  rootOpen: () => act({ type: 'rootOpen', nodeId: node.id }),
                  spot: check((c) => ({ type: 'spotDecoy', nodeId: node.id, check: c })),
                  use: () => act({ type: 'useControl', nodeId: node.id }),
                  threat: (a) => check((c) => ({ type: 'threat', nodeId: node.id, act: a, check: c })),
                  help: () => act({ type: 'threatHelp', nodeId: node.id }),
                  ward: {
                    check: (purpose) => check((c) => ({ type: 'wardCheck', nodeId: node.id, purpose, check: c })),
                    word: (text) => act({ type: 'wardWord', nodeId: node.id, text }),
                    open: () => act({ type: 'knock', nodeId: node.id }),
                    dispel: (slot, c) => act({ type: 'dispel', nodeId: node.id, slot, ...(c ? { check: c } : {}) }),
                    gm: (patch) => act({ type: 'gmWard', nodeId: node.id, patch }),
                  },
                  gmUnlock: (unlocked) => act({ type: 'gmUnlock', nodeId: node.id, unlocked }),
                  gmDiscover: (discovered) => act({ type: 'gmDiscover', nodeId: node.id, discovered }),
                  gmFire: () => act({ type: 'gmFire', nodeId: node.id }),
                  gmArm: (armed) => act({ type: 'gmArm', nodeId: node.id, armed }),
                  gmThreat: (patch) => act({ type: 'gmThreat', nodeId: node.id, patch }),
                }}
              />
            ) : (
              <p className="hint">
                {gm
                  ? 'Select a node to hack it, open it or reveal it. Dim nodes with the crossed eye are hidden from players. Set each hacker\'s Int and proficiency below. Use "Next round" in combat to run round-based timers. Players can follow along in a Player window on a second screen, or join from their own devices with Play online.'
                  : hacker
                    ? 'Select a node with an amber icon to hack it, or an open node to read it. Results appear in the log.'
                    : 'Select a node to see it.'}
              </p>
            )}
            {view.copied.length > 0 && (
              <details className="panel">
                <summary>Copied files ({view.copied.length})</summary>
                {view.copied.map((c) => (
                  <div key={c.id}>
                    <h3>{c.name}</h3>
                    <FileText text={c.content} />
                  </div>
                ))}
              </details>
            )}
            <Hackers
              view={view}
              gm={gm}
              ruleset={ruleset}
              onAdd={() => act({ type: 'gmAddHacker', name: `Hacker ${view.hackers.length + 1}` })}
              onUpdate={(id, patch) => act({ type: 'gmUpdateHacker', hackerId: id, patch })}
              onRemove={(id) => act({ type: 'gmRemoveHacker', hackerId: id })}
              onReconnect={(id) => act({ type: 'gmReconnect', hackerId: id })}
              actorId={actorId}
              onRestore={(id) => act({ type: 'talentRestore', hackerId: id })}
            />
            {gm && (
              <details className="panel">
                <summary>GM tools</summary>
                <div className="btn-row">
                  <button className="btn" onClick={() => act({ type: 'gmSetRoot', root: !view.root })}>
                    {view.root ? 'Remove root access' : 'Grant root access'}
                  </button>
                  {anyErased && (
                    <button className="btn" onClick={() => act({ type: 'gmRestoreData' })}>
                      Restore erased data
                    </button>
                  )}
                </div>
              </details>
            )}
            {sideExtra}
          </div>
          <TerminalLog entries={view.log} reduceMotion={prefs.reduceMotion} showGmOnly={gm} />
        </aside>
      </div>
    </div>
    </ActingHacker.Provider>
    </SecretRolls.Provider>
  );
}

interface AlertActions {
  engineerBypass(): void;
  lockoutBypass(c: CheckInput): void;
  clearLockout(): void;
  traceFight(c: CheckInput): void;
  disconnect(): void;
  pause(which: 'trace' | 'purge', paused: boolean): void;
  stopTrace(): void;
  purgeCopy(ids: string[]): (c: CheckInput) => void;
  executePurge(): void;
  cancelPurge(): void;
  cleanse(c: CheckInput): void;
  reconnect(id: string): void;
}

function Alerts({
  extra,
  view,
  gm,
  now,
  ruleset,
  modifiers,
  hacker,
  hostile,
  onSelect,
  act,
  canAct,
}: {
  extra?: React.ReactNode;
  view: View;
  gm: boolean;
  canAct: boolean;
  now: number;
  ruleset: Ruleset;
  modifiers: View['modifiers'];
  hacker?: HackerState;
  hostile: ViewNode[];
  onSelect(id: string): void;
  act: AlertActions;
}) {
  const [copyIds, setCopyIds] = useState<string[]>([]);
  const copyable = view.nodes.filter((n) => n.type === 'data' && n.unlocked && !n.erased && n.content !== undefined && !view.copied.some((c) => c.id === n.id));
  const turnUsed = !gm && view.oneCheckPerRound && view.timeMode === 'rounds' && hacker?.lastCheck?.round === view.round;
  const pressure = view.complete || view.awaitingJackOut || view.heat || view.sweep || view.alert;
  const any = pressure || view.lockout || view.trace || view.purge || hostile.length || hacker?.feedback || (hacker && hacker.status !== 'connected') || turnUsed;
  if (!any) return null;
  return (
    <div className="alerts">
      {extra}
      {turnUsed && (
        <div className="alert alert--warn" role="status">
          <strong>CHECK USED</strong> {hacker!.name} has made their check this round. Wait for the GM to start the next round.
        </div>
      )}
      {hacker && hacker.status !== 'connected' && (
        <div className="alert alert--danger" role="alert">
          <strong>{hacker.status === 'crashed' ? 'DIVE CRASH' : 'LOCKED OUT'}</strong> {hacker.name} is disconnected from the network.
          {gm && (
            <button className="btn" onClick={() => act.reconnect(hacker.id)}>
              Reconnect {hacker.name}
            </button>
          )}
        </div>
      )}
      {view.lockout && (
        <div className="alert alert--danger" role="alert">
          <strong>LOCKOUT</strong> {view.lockout.nodeName} has frozen {view.lockout.section ? 'its section of the network. Nodes elsewhere can still be hacked' : 'the terminal'}.
          {canAct && <details>
            <summary>Bypass by hand</summary>
            <CheckForm ruleset={ruleset} title="Bypass lockout" check={ruleset.checks.lockoutBypass} dc={view.lockout.dc} onSubmit={act.lockoutBypass} />
          </details>}
          {canAct && view.classOptions && hacker?.cls === 'engineer' && (
            <button className="btn" onClick={act.engineerBypass} title="Bypass the hardware lockout by hand">
              {(ruleset.classNames ?? { engineer: 'Engineer' }).engineer}: bypass by hand
            </button>
          )}
          {gm && (
            <button className="btn" onClick={act.clearLockout}>
              Lift lockout
            </button>
          )}
        </div>
      )}
      {view.trace && (
        <div className="alert alert--danger" role="alert">
          <strong>TRACE</strong> <span className="clock">{clockText(view.trace, now)}</span>
          {view.trace.paused && <span>(paused)</span>}
          {canAct && <><details>
            <summary>Fight the trace</summary>
            <CheckForm ruleset={ruleset} title="Bounce the trace" check={ruleset.checks.traceEvade} dc={view.trace.dc} onSubmit={act.traceFight} modifiers={modifiers} feedback={hacker?.feedback} />
          </details>
          <button className="btn" onClick={act.disconnect}>
            Disconnect
          </button></>}
          {gm && (
            <>
              <button className="btn" onClick={() => act.pause('trace', !view.trace!.paused)}>
                {view.trace.paused ? 'Resume' : 'Pause'}
              </button>
              <button className="btn" onClick={act.stopTrace}>
                Stop
              </button>
            </>
          )}
        </div>
      )}
      {view.purge && (
        <div className="alert alert--danger" role="alert">
          <strong>PURGE PROTOCOL</strong> erases all data in <span className="clock">{clockText(view.purge, now)}</span>
          {view.purge.paused && <span>(paused)</span>}
          {canAct && !view.purge.copyUsed && copyable.length > 0 && (
            <details>
              <summary>Copy files out (one attempt)</summary>
              <div className="mods">
                {copyable.map((n) => (
                  <label key={n.id} className="check">
                    <input
                      type="checkbox"
                      checked={copyIds.includes(n.id)}
                      onChange={(e) => setCopyIds((ids) => (e.target.checked ? [...ids, n.id] : ids.filter((x) => x !== n.id)))}
                    />
                    {n.name}
                  </label>
                ))}
              </div>
              <p className="hint">Pick up to 2 in order. Success copies the first; beating the DC by 5 copies two.</p>
              <CheckForm ruleset={ruleset} title="Copy files" check={ruleset.checks.purgeCopy} dc={view.purge.dc} onSubmit={act.purgeCopy(copyIds)} />
            </details>
          )}
          {gm && (
            <>
              <button className="btn" onClick={() => act.pause('purge', !view.purge!.paused)}>
                {view.purge.paused ? 'Resume' : 'Pause'}
              </button>
              <button className="btn" onClick={act.executePurge}>
                Erase now
              </button>
              <button className="btn" onClick={act.cancelPurge}>
                Cancel
              </button>
            </>
          )}
        </div>
      )}
      {hostile.map((t) => (
        <div key={t.id} className="alert alert--danger" role="alert">
          <strong>THREAT</strong> {t.name}: integrity {t.threat!.integrity}/{t.threat!.maxIntegrity}
          {t.threat!.gmHp !== null && <span> · HP {t.threat!.gmHp}</span>}
          <button className="btn" onClick={() => onSelect(t.id)}>
            Engage
          </button>
        </div>
      ))}
      {canAct && hacker?.feedback && (
        <div className="alert alert--warn">
          <strong>FEEDBACK</strong> {hacker.name}'s Computers checks are harder until the feedback is cleansed.
          <details>
            <summary>Cleanse (one action)</summary>
            <CheckForm ruleset={ruleset} title="Cleanse feedback" check={ruleset.checks.cleanse} dc={view.showDcs ? hacker.feedbackDc : undefined} onSubmit={act.cleanse} />
          </details>
        </div>
      )}
    </div>
  );
}

function PasswordForm({ onTry, known }: { onTry(pw: string): void; known?: string[] }) {
  return (
    <>
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        const pw = new FormData(e.currentTarget).get('pw') as string;
        onTry(pw);
        e.currentTarget.reset();
      }}
    >
      <input name="pw" placeholder="Enter password" aria-label="Password" autoComplete="off" />
      <button className="btn">Try</button>
    </form>
    {!!known?.length && (
      <div className="btn-row known-passwords">
        <span className="hint">Known passwords:</span>
        {known.map((k) => (
          <button key={k} type="button" className="btn" onClick={() => onTry(k)} title={`Try "${k}" here`}>
            {k}
          </button>
        ))}
      </div>
    )}
    </>
  );
}

const APPROACH_HELP: Record<Approach, string> = {
  hack: 'Hack: brute force. Opens the node; a big win can grant root.',
  deceive: 'Deceive: spoof credentials. Opens the node, and a failure only sets off countermeasures if it misses by 5 or more. No root by overkill.',
  process: "Process: scan instead of opening. Success shows what guards the node and restores a little CP; failure counts but sets nothing off.",
};

interface NodeActions {
  assist(c: CheckInput): void;
  hack(c: CheckInput): void;
  password(pw: string): void;
  solve(answer: unknown): void;
  rootOpen(): void;
  spot(c: CheckInput): void;
  use(): void;
  threat(a: ThreatAction): (c: CheckInput) => void;
  help(): void;
  ward: WardActions;
  gmUnlock(u: boolean): void;
  gmDiscover(d: boolean): void;
  gmRoute(parentId: string, found: boolean): void;
  gmFire(): void;
  gmArm(a: boolean): void;
  gmThreat(p: { hostile?: boolean; gmHp?: number | null; integrity?: number }): void;
}

function NodePanel({
  node,
  view,
  ruleset,
  gm,
  canAct,
  hacker,
  modifiers,
  sound,
  act,
}: {
  node: ViewNode;
  view: View;
  ruleset: Ruleset;
  gm: boolean;
  canAct: boolean;
  hacker?: HackerState;
  modifiers: View['modifiers'];
  sound: boolean;
  act: NodeActions;
}) {
  const [threatAct, setThreatAct] = useState<ThreatAction>('attack');
  const [approach, setApproach] = useState<Approach>('hack');
  const support = view.dynamic && !!hacker && hacker.id !== view.leadId;
  const leadName = view.hackers.find((h) => h.id === view.leadId)?.name ?? 'the lead';
  const lowCp = view.dynamic && !!hacker && hacker.maxCp > 0 && hacker.cp * 2 <= hacker.maxCp;
  const skill = node.skill;
  const atTable = view.threatsAtTable;
  const t = node.threat;
  const threatCheck = threatAct === 'attack' ? ruleset.checks.threatAttack : threatAct === 'evade' ? ruleset.checks.threatEvade : ruleset.checks.threatProcess;
  const nameOf = (id: string) => view.nodes.find((n) => n.id === id)?.name ?? '?';

  return (
    <div className="stack">
      <h2>
        <Icon name={iconFor({ type: node.type, variant: node.variant, skill })} /> {node.name}
      </h2>
      <p className="readout">
        {TYPE_LABEL[node.type]}
        {node.variant && node.type === 'control' ? ` (${node.variant})` : ''} · Tier {node.tier}
        {node.dc !== undefined && node.type !== 'entry' ? ` · DC ${node.dc}` : ''}
        {node.dcMod ? ` (${node.dcMod > 0 ? '+' : ''}${node.dcMod} from intel or a complication)` : ''} · {node.erased ? 'erased' : node.destroyed ? 'deleted' : node.unlocked ? 'open' : 'locked'}
      </p>

      {node.erased && <p className="hint">Erased by the purge.</p>}

      {node.unlocked && !node.erased && (
        <>
          {node.content !== undefined && <FileText text={node.content} />}
          {canAct && node.type === 'control' && (
            <button className="btn btn--primary" onClick={act.use}>
              Operate {node.name}
            </button>
          )}
          {canAct && node.type !== 'entry' && (
            <details>
              <summary className="hint">Something feels off? Check for a decoy</summary>
              <CheckForm ruleset={ruleset} title="Scan for a decoy" check={ruleset.checks.spotDecoy} onSubmit={act.spot} />
            </details>
          )}
        </>
      )}

      {canAct && node.rootOpenable && (
        <button className="btn btn--primary" onClick={act.rootOpen}>
          Open with root access
        </button>
      )}

      {node.puzzle && !node.puzzle.solved && !node.unlocked && !node.erased && !node.puzzle.burned && (
        <PuzzlePanel puzzle={node.puzzle} answer={node.gm?.puzzle} canAct={canAct && node.puzzle.workable && !support} sound={sound} onSolve={act.solve} startedAt={view.startedAt} />
      )}
      {node.puzzle?.burned && !node.unlocked && <p className="hint">Too many wrong answers: the edge on this node is burned. Hack it the hard way.</p>}
      {node.puzzle?.solved && !node.unlocked && <p className="hint">{node.puzzle.mode === 'edge' ? 'Puzzle cracked: the edge is ready for the next check.' : 'Puzzle cracked. Now hack the node itself.'}</p>}

      {canAct && node.hackable && support && (
        <div className="stack">
          <p className="hint">
            Dynamic Hacking: {hacker?.name} is a support hacker. Help {leadName} instead: a success makes their next check 2 easier.
          </p>
          <CheckForm ruleset={ruleset} title={`Assist ${leadName}`} check={ruleset.checks.assist} onSubmit={act.assist} />
        </div>
      )}
      {canAct && node.hackable && !support && (
        <>
          {view.dynamic && node.type !== 'skill' && (
            <fieldset className="seg" aria-label="Approach">
              {APPROACHES.map((a) => (
                <label key={a} className={approach === a ? 'on' : ''} title={APPROACH_HELP[a]}>
                  <input type="radio" checked={approach === a} onChange={() => setApproach(a)} />
                  {a[0]!.toUpperCase() + a.slice(1)}
                </label>
              ))}
            </fieldset>
          )}
          {view.dynamic && node.type !== 'skill' && <p className="hint">{APPROACH_HELP[approach]}</p>}
          {view.dynamic && (view.assist > 0 || lowCp) && (
            <p className="hint">
              {view.assist > 0 ? `Support assist: DC −${view.assist} on this check. ` : ''}
              {lowCp ? 'Low CP: DC +2.' : ''}
            </p>
          )}
          <CheckForm
            key={approach}
            ruleset={ruleset}
            title={
              node.puzzle?.mode === 'hints' && !node.puzzle.solved
                ? `Probe ${node.name} for hints`
                : node.type === 'skill'
                ? `Check: ${node.name}`
                : view.dynamic && approach !== 'hack'
                  ? `${approach === 'deceive' ? 'Deceive' : 'Scan'} ${node.name}`
                  : isCountermeasure(node.type)
                    ? `Disable ${node.name}`
                    : `Hack ${node.name}`
            }
            check={view.dynamic && node.type !== 'skill' && approach !== 'hack' ? ruleset.checks[approach] : checkLabel(ruleset, node, skill)}
            dc={node.dc !== undefined && view.dynamic ? node.dc - view.assist + (lowCp ? 2 : 0) : node.dc}
            onSubmit={(c) => act.hack(view.dynamic && node.type !== 'skill' ? { ...c, approach } : c)}
            modifiers={node.type === 'skill' ? undefined : modifiers}
            feedback={hacker?.feedback}
            boost={nodeBoost(view, node)}
            timing={view.timingBar ? { dc: node.dc } : null}
          />
          <PasswordForm onTry={act.password} known={view.knownPasswords} />
        </>
      )}
      {canAct && !node.hackable && !support && node.puzzle?.workable && !node.puzzle.solved && <PasswordForm onTry={act.password} known={view.knownPasswords} />}

      {!node.unlocked && !node.hackable && !node.rootOpenable && !node.erased && !node.destroyed && node.type !== 'threat' && !node.puzzle?.workable && (
        <p className="hint">
          {view.lockout && (!view.lockout.section || view.lockout.section.includes(node.id))
            ? BLOCK_TEXT[view.lockout.section ? 'locked-out-section' : 'locked-out']
            : hacker && hacker.status !== 'connected'
              ? BLOCK_TEXT.disconnected
              : gm && !node.gm?.discovered
                ? BLOCK_TEXT['not-discovered']
                : node.warded
                  ? BLOCK_TEXT.warded
                  : node.requires?.some((r) => !view.nodes.find((x) => x.id === r)?.unlocked)
                    ? `${BLOCK_TEXT['requires-open']} Still locked: ${node.requires.filter((r) => !view.nodes.find((x) => x.id === r)?.unlocked).map(nameOf).join(', ')}.`
                    : BLOCK_TEXT['parent-locked']}
        </p>
      )}

      {node.type !== 'threat' && !node.erased && !node.destroyed && (canAct || node.ward) && (
        <WardPanel
          ward={node.ward}
          ruleset={ruleset}
          canAct={canAct && !support}
          gm={gm}
          nodeName={node.name}
          unravelModifiers={view.wardHack === 'kit' ? undefined : [{ id: NO_BLACK_HAT, label: 'Without Black Hat running (hacker\'s kit only)', dc: 0, mode: 'disadvantage' }]}
          unravelPreset={view.wardHack === 'kit' ? undefined : [NO_BLACK_HAT]}
          act={act.ward}
        />
      )}

      {t && t.hostile && !node.destroyed && (
        <div className="stack">
          <h3>
            Threat: integrity {t.integrity}/{t.maxIntegrity}
          </h3>
          {!canAct && !gm ? (
            <p className="hint">The hackers are fighting it.</p>
          ) : atTable ? (
            gm ? (
              <label className="field">
                HP (full matrix combat at the table)
                <input type="number" value={t.gmHp ?? ''} onChange={(e) => act.gmThreat({ gmHp: e.target.value === '' ? null : Number(e.target.value) })} />
              </label>
            ) : (
              <p className="hint">Your GM runs this fight at the table{t.gmHp !== null ? ` (HP ${t.gmHp})` : ''}.</p>
            )
          ) : (
            <>
              <fieldset className="seg" aria-label="Threat action">
                {(['attack', 'evade', 'process'] as const).map((a) => (
                  <label key={a} className={threatAct === a ? 'on' : ''}>
                    <input type="radio" checked={threatAct === a} onChange={() => setThreatAct(a)} />
                    {a[0]!.toUpperCase() + a.slice(1)}
                  </label>
                ))}
              </fieldset>
              <p className="hint">
                {threatAct === 'attack'
                  ? 'Success removes 1 integrity (2 if you beat the DC by 5). Failure costs CP.'
                  : threatAct === 'evade'
                    ? 'Success: no damage this round, but no progress.'
                    : 'Support: success restores 1d6 + Int modifier CP.'}
              </p>
              <CheckForm key={threatAct} ruleset={ruleset} title={`${threatAct[0]!.toUpperCase()}${threatAct.slice(1)}`} check={threatCheck} dc={node.dc} onSubmit={act.threat(threatAct)} feedback={hacker?.feedback && threatAct === 'attack'} modifiers={threatAct === 'attack' ? modifiers.filter((m) => m.id === 'feedback') : undefined} />
              <button className="btn" onClick={act.help}>
                Help (next attack has advantage)
              </button>
            </>
          )}
        </div>
      )}

      {gm && node.gm && (
        <div className="stack">
          <h3 className="badge-gm">GM</h3>
          <p className="hint">
            {node.gm.discovered ? 'Visible to players' : 'Hidden from players'}
            {node.gm.hidden ? ' · concealed' : ''}
            {node.gm.membersOnly ? ' · members only' : ''}
            {node.gm.password ? ` · password "${node.gm.password}"` : ''}
            {node.gm.decoyOf ? ` · DECOY from ${node.gm.decoyOf}` : ''}
          </p>
          {node.gm.effects?.length ? (
            <p className="hint">Operating it: {node.gm.effects.map((e) => `${EFFECT_VERB[e.kind]} ${nameOf(e.nodeId)}`).join(', ')}</p>
          ) : null}
          {node.gm.secretRoutes?.map((r) => (
            <div key={r.parentId} className="btn-row">
              <span className="hint">
                Secret route from {nameOf(r.parentId)}: {r.found ? 'found' : 'not found yet'}
              </span>
              <button className="btn" onClick={() => act.gmRoute(r.parentId, !r.found)}>
                {r.found ? 'Hide it again' : 'Reveal it'}
              </button>
            </div>
          ))}
          {isCountermeasure(node.type) && (
            <p className="hint">
              Trigger: {node.gm.trigger} · guards {node.gm.guards.map(nameOf).join(', ') || 'nothing'} ·{' '}
              {node.gm.disarmed || !node.gm.armed ? 'off' : 'armed'}
              {node.gm.fired ? ' · has fired' : ''}
            </p>
          )}
          {node.gm.decoyOf && node.gm.content && (
            <>
              <p className="hint">Real content:</p>
              <FileText text={node.gm.content} />
            </>
          )}
          {!node.unlocked && node.gm.content && !node.gm.decoyOf && <FileText text={node.gm.content} />}
          <div className="btn-row">
            {node.type !== 'entry' && (
              <>
                <button className="btn" onClick={() => act.gmUnlock(!node.unlocked)}>
                  {node.unlocked ? 'Lock' : 'Open without a check'}
                </button>
                <button className="btn" onClick={() => act.gmDiscover(!node.gm!.discovered)}>
                  {node.gm.discovered ? 'Hide from players' : 'Reveal to players'}
                </button>
              </>
            )}
            {isCountermeasure(node.type) && node.type !== 'fake-shell' && (
              <button className="btn" onClick={act.gmFire}>
                Fire now
              </button>
            )}
            {isCountermeasure(node.type) && (
              <button className="btn" onClick={() => act.gmArm(!!(node.gm!.disarmed || !node.gm!.armed))}>
                {node.gm.disarmed || !node.gm.armed ? 'Arm' : 'Switch off'}
              </button>
            )}
            {t && (
              <button className="btn" onClick={() => act.gmThreat({ hostile: !t.hostile })}>
                {t.hostile ? 'Stand down' : 'Make hostile'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Hackers({
  view,
  gm,
  ruleset,
  onAdd,
  onUpdate,
  onRemove,
  onReconnect,
  actorId,
  onRestore,
}: {
  view: View;
  gm: boolean;
  ruleset: Ruleset;
  onAdd(): void;
  onUpdate(id: string, p: Partial<Pick<HackerState, 'name' | 'intMod' | 'proficiency' | 'cp' | 'feedback' | 'role' | 'cls'>>): void;
  onRemove(id: string): void;
  onReconnect(id: string): void;
  actorId?: string;
  onRestore(id: string): void;
}) {
  const classNames = ruleset.classNames ?? { cybermancer: 'Cybermancer', engineer: 'Engineer' };
  return (
    <details className="panel" open>
      <summary>
        {ruleset.terminology.hacker[0]!.toUpperCase() + ruleset.terminology.hacker.slice(1)}s ({view.hackers.length})
      </summary>
      <div className="hackers">
        {view.hackers.map((h) => {
          const pct = h.maxCp ? (h.cp / h.maxCp) * 100 : 0;
          return (
            <div key={h.id} className="hacker">
              <div className="row">
                {gm ? (
                  <input aria-label="Name" value={h.name} onChange={(e) => onUpdate(h.id, { name: e.target.value })} />
                ) : (
                  <strong>{h.name}</strong>
                )}
                <span className={h.status === 'connected' ? 'hint' : 'chip chip--danger'}>{h.status}</span>
                {h.feedback && <span className="chip chip--warn">FEEDBACK</span>}
                {view.dynamic && <span className={`chip ${h.id === view.leadId ? 'chip--good' : ''}`}>{h.id === view.leadId ? 'LEAD' : 'SUPPORT'}</span>}
                {view.classOptions && h.cls && <span className="chip">{classNames[h.cls]}</span>}
              </div>
              {view.classOptions && h.cls === 'cybermancer' && h.status === 'connected' && (gm || h.id === actorId) && (
                <button className="btn" onClick={() => onRestore(h.id)} title="Spend a talent or spell slot: restore 1d8 + Int CP">
                  {classNames.cybermancer}: restore CP
                </button>
              )}
              <div className={`cpbar ${h.cp === 0 ? 'zero' : pct <= 50 ? 'low' : ''}`} title={`CP ${h.cp}/${h.maxCp}`}>
                <div style={{ width: `${pct}%` }} />
              </div>
              <div className="row hint">
                CP {h.cp}/{h.maxCp} · failures {h.failures}
              </div>
              {gm && (
                <div className="row">
                  <label>
                    Int <input type="number" value={h.intMod} onChange={(e) => onUpdate(h.id, { intMod: Number(e.target.value) || 0 })} />
                  </label>
                  <label>
                    {ruleset.proficiencyLabel ?? 'Prof'} <input type="number" value={h.proficiency} onChange={(e) => onUpdate(h.id, { proficiency: Number(e.target.value) || 0 })} />
                  </label>
                  <label>
                    CP <input type="number" value={h.cp} onChange={(e) => onUpdate(h.id, { cp: Number(e.target.value) || 0 })} />
                  </label>
                  {h.feedback && (
                    <button className="btn" onClick={() => onUpdate(h.id, { feedback: false })}>
                      Clear feedback
                    </button>
                  )}
                  {h.status !== 'connected' && (
                    <button className="btn" onClick={() => onReconnect(h.id)}>
                      Reconnect
                    </button>
                  )}
                  {view.dynamic && h.id !== view.leadId && (
                    <button className="btn" onClick={() => onUpdate(h.id, { role: 'lead' })}>
                      Make lead
                    </button>
                  )}
                  {view.classOptions && (
                    <select aria-label={`Class for ${h.name}`} value={h.cls ?? ''} onChange={(e) => onUpdate(h.id, { cls: (e.target.value || null) as HackerState['cls'] })}>
                      <option value="">No class option</option>
                      <option value="cybermancer">{classNames.cybermancer}</option>
                      <option value="engineer">{classNames.engineer}</option>
                    </select>
                  )}
                  {view.hackers.length > 1 && (
                    <button className="btn btn--danger" onClick={() => onRemove(h.id)}>
                      Remove
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {gm && (
          <button className="btn" onClick={onAdd}>
            Add hacker
          </button>
        )}
      </div>
    </details>
  );
}
