import { ExtrasSettings } from './ExtrasSettings';
import { useState } from 'react';
import { CONTROL_EFFECT_KINDS, getNode, getSetting, isAncestor, isCountermeasure, newId, NODE_CATEGORY, objectiveLabel, parentsOf } from '../../engine';
import { api } from '../api';
import { useAuth } from '../session-store';
import type { ControlEffect, ControlEffectKind, Encounter, NetNode, NodePatch, Objective, ObjectiveKind, Reward, RewardKind, Ruleset, TrapTrigger } from '../../engine';
import { Icon, iconFor } from '../icons';
import { TYPE_LABEL } from '../labels';
import { PuzzleEditor } from './PuzzleEditor';
import { WardEditor } from './WardEditor';

const TYPE_HELP: Record<string, string> = {
  entry: 'Where the hacker starts. Always open.',
  directory: 'Holds other nodes. Opening it reveals what is inside.',
  firewall: 'Guards what is behind it. Its DC is the tier DC plus the firewall bonus.',
  root: 'Root access: once hacked, modules and countermeasures open without checks. DC = tier DC + root threshold.',
  data: 'A file the players can read once it is open.',
  control: 'Operates something. Write what happens when the hacker uses it.',
  security: 'Security Daemon: raises every other DC while it is active (see the network settings). Hacking it removes the bonus and grants member rank. Failing against it by 5 or more sets off every Alarm.',
  skill: 'A check with another skill or a tool, at the tier DC.',
  threat: 'An attack program. It goes hostile when triggered, then fights the hacker: integrity and damage come from its tier.',
  alarm: 'Silent alert (GM only), siren, or a security drone.',
  feedback: "Infects the hacker's rig: Computers checks are harder (disadvantage in 5e games) until cleansed against the base DC.",
  shockgrid: 'Discharges electricity around the terminal: saves against stun and rolled damage by tier.',
  lockout: 'Freezes the terminal. Bypass needs physical tampering.',
  wipe: 'Purge Protocol: after a warning, erases every Data node. The hacker gets one try to copy files out.',
  'fake-shell': 'A narrow success (beat by less than 5) on a guarded node drops the hacker into a decoy showing the text below. Spotting it: Investigation at DC +3.',
  trace: 'Counts down, then fires its final effect. The hacker can fight it or disconnect.',
  reveal: 'Once open, shows every concealed node.',
  diagnose: 'Once open, players see every DC.',
  search: 'Once open, the hacker can search the network by name or text.',
};

const TRIGGER_LABEL: Record<TrapTrigger, string> = {
  fail: 'A failed check on a guarded node',
  fail5: 'Failing a guarded node by 5 or more',
  threshold: 'Failure threshold reached (anywhere)',
  manual: 'Only when the GM fires it',
};

const VARIANTS: Partial<Record<NetNode['type'], { label: string; options: [string, string][] }>> = {
  control: {
    label: 'Controls',
    options: [
      ['generic', 'Generic system'],
      ['door', 'Door or lock'],
      ['camera', 'Camera'],
      ['turret', 'Turret'],
      ['robot', 'Drone or robot'],
      ['ship', 'Ship system'],
    ],
  },
  alarm: {
    label: 'Alarm kind',
    options: [
      ['silent', 'Silent alert (only the GM sees it)'],
      ['siren', 'Audible siren'],
      ['drone', 'Automated security drone'],
    ],
  },
  trace: {
    label: 'When the trace completes',
    options: [
      ['located', 'Located: position revealed, security sent'],
      ['crash', 'Dive crash'],
      ['lockout', 'Lockout for 1 hour'],
      ['custom', 'Custom text (below)'],
    ],
  },
};

function contentLabel(node: NetNode): string {
  switch (node.type) {
    case 'data':
      return 'File contents (shown when open)';
    case 'control':
      return 'Effect when operated';
    case 'fake-shell':
      return 'Decoy contents the hacker sees';
    case 'trace':
      return 'Custom final effect text';
    default:
      return 'Description (shown when open)';
  }
}

/** Two keys: nodes that must be open before this one can be tried. */
function RequiresField({ node, encounter, onChange }: { node: NetNode; encounter: Encounter; onChange(patch: NodePatch): void }) {
  const cur = node.requires ?? [];
  const options = encounter.nodes.filter((n) => n.id !== node.id && n.type !== 'entry' && !isCountermeasure(n.type));
  return (
    <details className="field" open={cur.length > 0}>
      <summary>
        Needs these open first <span className="hint">({cur.length ? `${cur.length} ticked` : 'none'}; for a node that takes two keys)</span>
      </summary>
      <div className="guards">
        {options.map((o) => (
          <label key={o.id} className="check">
            <input
              type="checkbox"
              checked={cur.includes(o.id)}
              onChange={(e) => {
                const next = e.target.checked ? [...cur, o.id] : cur.filter((g) => g !== o.id);
                onChange({ requires: next.length ? next : undefined });
              }}
            />
            {o.name}
          </label>
        ))}
      </div>
    </details>
  );
}

const EFFECT_LABEL: Record<ControlEffectKind, string> = { open: 'Opens', disarm: 'Switches off', reveal: 'Reveals', lock: 'Locks' };

/** What operating a control does to other nodes. */
function EffectsField({ node, encounter, onChange }: { node: NetNode; encounter: Encounter; onChange(patch: NodePatch): void }) {
  const list = node.effects ?? [];
  const targets = encounter.nodes.filter((n) => n.id !== node.id && n.type !== 'entry');
  const set = (next: ControlEffect[]) => onChange({ effects: next.length ? next : undefined });
  return (
    <div className="field">
      Effects on other nodes <span className="hint">(when operated, as well as its own text)</span>
      <ul className="list routes">
        {list.map((e, i) => (
          <li key={i}>
            <select aria-label="Effect" value={e.kind} onChange={(ev) => set(list.map((x, j) => (j === i ? { ...x, kind: ev.target.value as ControlEffectKind } : x)))}>
              {CONTROL_EFFECT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {EFFECT_LABEL[k]}
                </option>
              ))}
            </select>
            <select aria-label="Target node" value={e.nodeId} onChange={(ev) => set(list.map((x, j) => (j === i ? { ...x, nodeId: ev.target.value } : x)))}>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button className="btn" onClick={() => set(list.filter((_, j) => j !== i))}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {targets.length > 0 && (
        <button className="btn" onClick={() => set([...list, { kind: 'open', nodeId: targets[0]!.id }])}>
          Add an effect
        </button>
      )}
      <span className="hint">Opens: no check. Switches off: a countermeasure. Reveals: shows a node and any secret route into it. Locks: closes it again.</span>
    </div>
  );
}

export type RouteOp = 'add' | 'remove' | 'main' | 'secret' | 'unsecret';

/** Routes into a node: its parents. More than one makes converging routes; any one open route reaches it. */
function RoutesIn({ node, encounter, onRoute }: { node: NetNode; encounter: Encounter; onRoute(op: RouteOp, parentId: string): void }) {
  const parents = parentsOf(node);
  const name = (id: string) => getNode(encounter, id)?.name ?? '(missing)';
  const candidates = encounter.nodes.filter((n) => n.id !== node.id && !parents.includes(n.id) && !isAncestor(encounter, node.id, n.id));
  return (
    <div className="field">
      Routes in{' '}
      <span className="hint">(any one open route reaches this node; Shift-drag on the map also adds one)</span>
      <ul className="list routes">
        {parents.map((p, i) => (
          <li key={p}>
            {name(p)} {i === 0 && parents.length > 1 && <span className="tag">MAIN</span>}
            {parents.length > 1 && (
              <span className="routes__actions">
                {i > 0 && (
                  <label className="check" title="A secret back door: it doesn't count, and players don't see it, until Reveal, Search or the GM finds it">
                    <input type="checkbox" checked={!!node.hiddenRoutes?.includes(p)} onChange={(e) => onRoute(e.target.checked ? 'secret' : 'unsecret', p)} />
                    Secret
                  </label>
                )}
                {i > 0 && (
                  <button className="btn" onClick={() => onRoute('main', p)} title="Make this the main parent">
                    Make main
                  </button>
                )}
                <button className="btn" onClick={() => onRoute('remove', p)} title={`Remove the route from ${name(p)}`}>
                  Remove
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {candidates.length > 0 && (
        <select
          aria-label="Add a route in from"
          value=""
          onChange={(e) => e.target.value && onRoute('add', e.target.value)}
        >
          <option value="">Add a route in from...</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export function NodeInspector({
  node,
  encounter,
  ruleset,
  onChange,
  onEncounterChange,
  onDelete,
  onRoute,
}: {
  node: NetNode;
  encounter: Encounter;
  ruleset: Ruleset;
  onChange(patch: NodePatch): void;
  /** Converging routes: add another parent, drop one, or make one the main parent. */
  onRoute?(op: RouteOp, parentId: string): void;
  /** For settings kept on the network, such as this node's victory goal. */
  onEncounterChange?(patch: Partial<Encounter>): void;
  onDelete(): void;
}) {
  const isEntry = node.type === 'entry';
  const cm = isCountermeasure(node.type);
  const dc = ruleset.nodeDc(node, { encounter });
  const variants = VARIANTS[node.type];
  const others = encounter.nodes.filter((n) => n.id !== node.id && !isCountermeasure(n.type));
  const skillIcon = (id: string) => ruleset.skills.find((s) => s.id === id)?.icon ?? ruleset.tools.find((t) => t.id === id)?.icon;
  const threat = node.type === 'threat' ? ruleset.threatStats(node.tier) : null;
  const pw = node.password?.trim().toLowerCase();
  const sharedWith = pw ? encounter.nodes.filter((n) => n.id !== node.id && n.password?.trim().toLowerCase() === pw).map((n) => n.name) : [];

  return (
    <div className="inspector">
      <h2>
        <Icon name={iconFor(node, skillIcon)} /> {TYPE_LABEL[node.type] ?? node.type}
      </h2>
      <p className="hint">{TYPE_HELP[node.type]}</p>
      <label className="field">
        Name
        <input value={node.name} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      {!isEntry && (
        <>
          <label className="field">
            Type
            <select value={node.type} onChange={(e) => onChange({ type: e.target.value as NetNode['type'] })}>
              {(['network', 'module', 'countermeasure', 'special'] as const).map((cat) => (
                <optgroup key={cat} label={cat[0]!.toUpperCase() + cat.slice(1) + 's'}>
                  {ruleset.nodeTypes
                    .filter((t) => t !== 'entry' && NODE_CATEGORY[t] === cat)
                    .map((t) => (
                      <option key={t} value={t}>
                        {TYPE_LABEL[t] ?? t}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          {variants && (
            <label className="field">
              {variants.label}
              <select value={node.variant ?? variants.options[0]![0]} onChange={(e) => onChange({ variant: e.target.value })}>
                {variants.options.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          )}
          {node.type === 'skill' && (
            <label className="field">
              Skill or tool
              <select value={node.skill ?? ''} onChange={(e) => onChange({ skill: e.target.value || null })}>
                <option value="">{ruleset.defaultCheck}</option>
                <optgroup label="Skills">
                  {ruleset.skills.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.ability})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Tools">
                  {ruleset.tools.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          )}
          <label className="field">
            Tier
            <select value={node.tier} onChange={(e) => onChange({ tier: Number(e.target.value) })}>
              {ruleset.tiers.map((t) => (
                <option key={t.tier} value={t.tier}>
                  {t.label}: DC {t.dc} ({t.example})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Custom DC <span className="hint">(blank = from tier)</span>
            <input
              type="number"
              value={node.customDc ?? ''}
              placeholder={String(dc)}
              onChange={(e) => onChange({ customDc: e.target.value === '' ? null : Number(e.target.value) })}
            />
          </label>
          <p className="readout">
            DC <strong>{dc}</strong>
            {encounter.nodes.some((n) => n.type === 'security') && node.type !== 'security' ? ' (includes the Security Daemon bonus while it is active)' : ''}
          </p>
          {threat && (
            <p className="readout">
              Integrity {threat.integrity} · hits for {threat.damageDice}d6 CP
            </p>
          )}
          {cm && (
            <>
              <label className="check">
                <input type="checkbox" checked={node.armed} onChange={(e) => onChange({ armed: e.target.checked })} />
                Armed
              </label>
              {node.type !== 'fake-shell' && (
                <label className="field">
                  Fires on
                  <select value={node.trigger ?? ''} onChange={(e) => onChange({ trigger: (e.target.value || null) as TrapTrigger | null })}>
                    <option value="">Default: {TRIGGER_LABEL[ruleset.defaultTrigger[node.type] ?? 'fail']}</option>
                    {(Object.keys(TRIGGER_LABEL) as TrapTrigger[]).map((t) => (
                      <option key={t} value={t}>
                        {TRIGGER_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="field">
                Guards <span className="hint">(none ticked = its parent and the nodes beside it)</span>
                <div className="guards">
                  {others.map((o) => (
                    <label key={o.id} className="check">
                      <input
                        type="checkbox"
                        checked={node.guards.includes(o.id)}
                        onChange={(e) => onChange({ guards: e.target.checked ? [...node.guards, o.id] : node.guards.filter((g) => g !== o.id) })}
                      />
                      {o.name}
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}
          {!isEntry && onRoute && <RoutesIn node={node} encounter={encounter} onRoute={onRoute} />}
          {!isEntry && !cm && <RequiresField node={node} encounter={encounter} onChange={onChange} />}
          {node.type === 'lockout' && (
            <label className="check">
              <input type="checkbox" checked={node.lockoutScope === 'section'} onChange={(e) => onChange({ lockoutScope: e.target.checked ? 'section' : undefined })} />
              Only freezes its own section (the nodes below its parent), not the whole terminal
            </label>
          )}
          {node.type === 'control' && <EffectsField node={node} encounter={encounter} onChange={onChange} />}
          <label className="check">
            <input type="checkbox" checked={node.locked} onChange={(e) => onChange({ locked: e.target.checked })} />
            Locked (needs a check to open)
          </label>
          <label className="check">
            <input type="checkbox" checked={node.visibleAtStart} onChange={(e) => onChange({ visibleAtStart: e.target.checked })} />
            Visible at start
          </label>
          <label className="check">
            <input type="checkbox" checked={node.hidden} onChange={(e) => onChange({ hidden: e.target.checked })} />
            Concealed (found only by Reveal, Search or the GM)
          </label>
          <label className="check">
            <input type="checkbox" checked={node.membersOnly} onChange={(e) => onChange({ membersOnly: e.target.checked })} />
            Members only (found after a Security Daemon is hacked)
          </label>
          {node.type !== 'threat' && (
            <label className="field">
              Password <span className="hint">(optional; opens it without a check)</span>
              <input value={node.password ?? ''} autoComplete="off" onChange={(e) => onChange({ password: e.target.value || null })} />
              {sharedWith.length > 0 && <span className="hint">Shared password: also opens {sharedWith.join(', ')}. Players who find it can try it on each.</span>}
            </label>
          )}
          {node.type !== 'threat' && node.type !== 'entry' && <WardEditor ward={node.ward} ruleset={ruleset} onChange={(ward) => onChange({ ward })} />}
          {!isCountermeasure(node.type) && (
            <PuzzleEditor puzzle={node.puzzle} onChange={(puzzle) => onChange(puzzle ? { puzzle, locked: true } : { puzzle: undefined })} />
          )}
        </>
      )}
      <label className="field">
        {contentLabel(node)}
        <textarea rows={node.type === 'data' || node.type === 'fake-shell' ? 8 : 3} value={node.content} onChange={(e) => onChange({ content: e.target.value })} />
        <span className="hint">Paste https:// links to pictures (.png, .jpg, .gif, .webp), audio (.mp3, .ogg) or video (.mp4, .webm) to show them in the file.</span>
      </label>
      {!isEntry && onEncounterChange && <VictoryGoal node={node} encounter={encounter} onChange={onEncounterChange} />}
      {!isEntry && (
        <button className="btn btn--danger" onClick={onDelete}>
          Delete node (children move to Entry)
        </button>
      )}
    </div>
  );
}

export function EncounterSettings({
  encounter,
  ruleset,
  onChange,
}: {
  encounter: Encounter;
  ruleset: Ruleset;
  onChange(patch: Partial<Encounter>): void;
}) {
  return (
    <div className="inspector">
      <h2>Network settings</h2>
      <label className="field">
        Name
        <input value={encounter.name} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      <label className="field">
        Description <span className="hint">(optional; shown when you share it as a template)</span>
        <textarea rows={2} value={encounter.description ?? ''} onChange={(e) => onChange({ description: e.target.value })} />
      </label>
      <p className="readout">
        Rules: {ruleset.name} (v{ruleset.version})
      </p>
      <label className="field">
        Failures before {ruleset.terminology.countermeasure}s respond
        <input
          type="number"
          min={1}
          value={encounter.failureThreshold}
          onChange={(e) => onChange({ failureThreshold: Math.max(1, Number(e.target.value) || 1) })}
        />
        <span className="hint">After this many failed checks, countermeasures set to "Failure threshold" go off.</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={encounter.showDcsToPlayers} onChange={(e) => onChange({ showDcsToPlayers: e.target.checked })} />
        Players see DCs
      </label>
      <p className="hint">Off is the usual 5e way: players roll without knowing the target. A Diagnose node shows them anyway.</p>
      <GoalSettings encounter={encounter} onChange={onChange} />
      <PressureSettings encounter={encounter} onChange={onChange} />
      <ExtrasSettings encounter={encounter} onChange={onChange} />
      {ruleset.settings.map((s) => {
        const v = getSetting(ruleset, encounter, s.key);
        const set = (val: number | boolean | string) => onChange({ settings: { ...encounter.settings, [s.key]: val } });
        if (s.type === 'boolean')
          return (
            <label key={s.key} className="check" title={s.help}>
              <input type="checkbox" checked={Boolean(v)} onChange={(e) => set(e.target.checked)} />
              {s.label}
              {s.help && <span className="hint check__help">{s.help}</span>}
            </label>
          );
        return (
          <label key={s.key} className="field" title={s.help}>
            {s.label}
            {s.options ? (
              <select value={String(v)} onChange={(e) => set(e.target.value)}>
                {s.options.map((o) => (
                  <option key={o} value={o}>
                    {s.optionLabels?.[o] ?? o}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={s.type === 'number' ? 'number' : 'text'}
                value={String(v)}
                onChange={(e) => set(s.type === 'number' ? Number(e.target.value) || 0 : e.target.value)}
              />
            )}
            {s.help && <span className="hint">{s.help}</span>}
          </label>
        );
      })}
      <p className="hint">Select a node to edit it. Drag from a node's bottom dot to another node's top dot to make it that node's parent. Hold Shift while you drag to add a second route in instead.</p>
      <ShareTemplate encounter={encounter} />
    </div>
  );
}

/** Publishes a copy of this network to the server's shared template library. */
function ShareTemplate({ encounter }: { encounter: Encounter }) {
  const auth = useAuth();
  const [state, setState] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  if (!auth.me) return null;
  return (
    <div className="stack">
      <h3>Share as a template</h3>
      <p className="hint">
        Everyone with an account on this server can then start a copy from the library. Remove passwords or secrets you don't want other GMs to see.
      </p>
      <button
        className="btn"
        onClick={async () => {
          try {
            await api.shareTemplate(encounter, encounter.name, encounter.description ?? '');
            setState({ kind: 'ok', text: `Shared "${encounter.name}". Later edits here are not shared; share again to publish a new version.` });
          } catch (e) {
            setState({ kind: 'error', text: (e as Error).message });
          }
        }}
      >
        Share "{encounter.name}"
      </button>
      {state && <p className={state.kind === 'error' ? 'banner banner--error' : 'hint'}>{state.text}</p>}
    </div>
  );
}

const OBJECTIVE_KIND_LABEL: Record<ObjectiveKind, string> = {
  root: 'Gain root access',
  open: 'Break into a node',
  control: 'Operate a control',
  gm: 'Something you tick by hand',
};

/** What the run is for: objectives, all or any, jacking out, and the payload players get at the end. */
function GoalSettings({ encounter, onChange }: { encounter: Encounter; onChange(patch: Partial<Encounter>): void }) {
  const list = encounter.objectives ?? [];
  const set = (objectives: Objective[]) => onChange({ objectives: objectives.length ? objectives : undefined });
  const patch = (id: string, p: Partial<Objective>) => set(list.map((o) => (o.id === id ? { ...o, ...p } : o)));
  const targets = (kind: ObjectiveKind) => encounter.nodes.filter((n) => (kind === 'control' ? n.type === 'control' : n.type !== 'entry'));
  return (
    <details className="panel goal-settings" open>
      <summary>Objectives and payload</summary>
      <p className="hint">
        What the hackers came to do. When it's done, everyone sees OBJECTIVE COMPLETE and the payload. With no objectives, gaining root access
        is the goal.
      </p>
      {list.map((o, i) => (
        <div key={o.id} className="objective-edit">
          <label className="field">
            Objective {i + 1}
            <select
              value={o.kind}
              onChange={(e) => {
                const kind = e.target.value as ObjectiveKind;
                const needsNode = kind === 'open' || kind === 'control';
                const keep = o.nodeId && targets(kind).some((n) => n.id === o.nodeId);
                patch(o.id, { kind, nodeId: needsNode ? (keep ? o.nodeId : targets(kind)[0]?.id) : undefined });
              }}
            >
              {(Object.keys(OBJECTIVE_KIND_LABEL) as ObjectiveKind[]).map((k) => (
                <option key={k} value={k}>
                  {OBJECTIVE_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          {(o.kind === 'open' || o.kind === 'control') && (
            <label className="field">
              Node
              <select value={o.nodeId ?? ''} onChange={(e) => patch(o.id, { nodeId: e.target.value || undefined })}>
                {!o.nodeId && <option value="">Pick a node</option>}
                {targets(o.kind).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
              {o.kind === 'control' && targets('control').length === 0 && <span className="hint">Add a Control node first.</span>}
            </label>
          )}
          <label className="field">
            What players read <span className="hint">(optional)</span>
            <input
              value={o.label ?? ''}
              placeholder={o.kind === 'gm' ? 'Plant the worm, get the guard to log off...' : objectiveLabel(encounter, o)}
              maxLength={200}
              onChange={(e) => patch(o.id, { label: e.target.value || undefined })}
            />
          </label>
          <RewardsEditor rewards={o.rewards ?? []} onChange={(rewards) => patch(o.id, { rewards: rewards.length ? rewards : undefined })} />
          <div className="btn-row">
            <label className="check">
              <input type="checkbox" checked={!!o.hidden} onChange={(e) => patch(o.id, { hidden: e.target.checked || undefined })} />
              Hidden from players until done
            </label>
            <button className="btn btn--danger" onClick={() => set(list.filter((x) => x.id !== o.id))}>
              Remove
            </button>
          </div>
        </div>
      ))}
      <button className="btn" onClick={() => set([...list, { id: newId('o'), kind: list.length ? 'open' : 'root', ...(list.length ? { nodeId: targets('open')[0]?.id } : {}) }])}>
        Add objective
      </button>
      {list.length > 1 && (
        <label className="field">
          Players need
          <select value={encounter.objectiveMode ?? 'all'} onChange={(e) => onChange({ objectiveMode: e.target.value === 'any' ? 'any' : undefined })}>
            <option value="all">All of them</option>
            <option value="any">Any one of them</option>
          </select>
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={!!encounter.requireJackOut} onChange={(e) => onChange({ requireJackOut: e.target.checked || undefined })} />
        They must jack out to finish
      </label>
      <p className="hint">The run only counts once every hacker has disconnected, so a trace can still catch them on the way out.</p>
      <label className="field">
        Payload <span className="hint">(optional; players see it when the run is complete: the data, the door opening, a message from the client)</span>
        <textarea rows={3} value={encounter.payload ?? ''} onChange={(e) => onChange({ payload: e.target.value || undefined })} />
      </label>
    </details>
  );
}

/** Heat and the sysadmin sweep: pressure that builds before the hard failure count runs out. */
function PressureSettings({ encounter, onChange }: { encounter: Encounter; onChange(patch: Partial<Encounter>): void }) {
  const num = (v: string, max: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(max, n) : undefined;
  };
  return (
    <details className="panel" open={!!(encounter.heatLimit || encounter.sweepRounds)}>
      <summary>Heat and sysadmin sweep</summary>
      <label className="field">
        Heat limit <span className="hint">(0 = off)</span>
        <input type="number" min={0} max={99} value={encounter.heatLimit ?? 0} onChange={(e) => onChange({ heatLimit: num(e.target.value, 99) })} />
        <span className="hint">
          Each failed check adds 1 heat (2 if it misses by 5 or more, or for a bad route or a tripped IDS puzzle). At the limit the network goes
          on alert: every armed alarm and trace goes off. 6 is a good start.
        </span>
      </label>
      <label className="field">
        Sysadmin sweep in rounds <span className="hint">(0 = off)</span>
        <input type="number" min={0} max={99} value={encounter.sweepRounds ?? 0} onChange={(e) => onChange({ sweepRounds: num(e.target.value, 99) })} />
        <span className="hint">
          Counts down from the start of the run. When it runs out, the admin finds the intrusion and the network goes on alert. Anyone in the
          party can distract the admin (Deception or Persuasion) to buy 2 rounds.
        </span>
      </label>
      {!!encounter.sweepRounds && (
        <label className="field">
          DC to distract the admin
          <input type="number" min={1} max={40} value={encounter.sweepDc ?? 12} onChange={(e) => onChange({ sweepDc: num(e.target.value, 40) })} />
          <span className="hint">Goes up by 1 after each successful distraction.</span>
        </label>
      )}
      {!!(encounter.heatLimit || encounter.sweepRounds) && (
        <label className="check">
          <input type="checkbox" checked={!!encounter.resecure} onChange={(e) => onChange({ resecure: e.target.checked || undefined })} />
          Re-secure on alert: the sysadmin locks the last node the hackers opened (preferring one with nodes behind it), closing that route
        </label>
      )}
    </details>
  );
}

export const REWARD_LABEL: Record<RewardKind, string> = { loot: 'Loot', lore: 'Lore', intel: 'Intel', note: 'Note' };
const REWARD_HINT: Record<RewardKind, string> = {
  loot: 'Credits, gear, a keycard, a ship code...',
  lore: 'The history, the secret, the truth behind the job...',
  intel: 'Names, codes, guard rotations, where to go next...',
  note: 'Anything else players should read.',
};

/** Loot, lore and other entries revealed when a goal is done. */
function RewardsEditor({ rewards, onChange }: { rewards: Reward[]; onChange(rewards: Reward[]): void }) {
  const patch = (i: number, p: Partial<Reward>) => onChange(rewards.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="rewards-edit">
      {rewards.map((r, i) => (
        <div key={i} className="reward-edit">
          <div className="field field--inline">
            <select aria-label="Kind of entry" value={r.kind} onChange={(e) => patch(i, { kind: e.target.value as RewardKind })}>
              {(Object.keys(REWARD_LABEL) as RewardKind[]).map((k) => (
                <option key={k} value={k}>
                  {REWARD_LABEL[k]}
                </option>
              ))}
            </select>
            <input aria-label="Title" placeholder="Title (optional)" value={r.title ?? ''} maxLength={120} onChange={(e) => patch(i, { title: e.target.value || undefined })} />
            <button className="btn btn--danger" onClick={() => onChange(rewards.filter((_, j) => j !== i))} aria-label="Remove entry">
              ×
            </button>
          </div>
          <textarea rows={3} aria-label={`${REWARD_LABEL[r.kind]} text`} placeholder={REWARD_HINT[r.kind]} value={r.text} onChange={(e) => patch(i, { text: e.target.value })} />
        </div>
      ))}
      <div className="btn-row">
        {(Object.keys(REWARD_LABEL) as RewardKind[]).map((k) => (
          <button key={k} className="btn" onClick={() => onChange([...rewards, { kind: k, text: '' }])}>
            + {REWARD_LABEL[k]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "This node is a victory goal": a tick box on the node, with what players get when it's done. */
function VictoryGoal({ node, encounter, onChange }: { node: NetNode; encounter: Encounter; onChange(patch: Partial<Encounter>): void }) {
  const list = encounter.objectives ?? [];
  const goal = list.find((o) => o.nodeId === node.id);
  const set = (objectives: Objective[]) => onChange({ objectives: objectives.length ? objectives : undefined });
  const patch = (p: Partial<Objective>) => set(list.map((o) => (o.id === goal!.id ? { ...o, ...p } : o)));
  const isControl = node.type === 'control';
  return (
    <div className={`panel victory-goal ${goal ? 'is-on' : ''}`}>
      <label className="check">
        <input
          type="checkbox"
          checked={!!goal}
          onChange={(e) =>
            set(e.target.checked ? [...list, { id: newId('o'), kind: isControl ? 'control' : 'open', nodeId: node.id }] : list.filter((o) => o.nodeId !== node.id))
          }
        />
        <strong>Victory goal</strong>
      </label>
      {!goal ? (
        <p className="hint">Tick to make this node something the hackers came for. When every goal is done, the run is complete.</p>
      ) : (
        <>
          {isControl && (
            <label className="field">
              Done when players
              <select value={goal.kind} onChange={(e) => patch({ kind: e.target.value as ObjectiveKind })}>
                <option value="control">operate it</option>
                <option value="open">break into it</option>
              </select>
            </label>
          )}
          <label className="field">
            What players read <span className="hint">(optional)</span>
            <input value={goal.label ?? ''} placeholder={objectiveLabel(encounter, goal)} maxLength={200} onChange={(e) => patch({ label: e.target.value || undefined })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={!!goal.hidden} onChange={(e) => patch({ hidden: e.target.checked || undefined })} />
            Hidden from players until done
          </label>
          <p className="hint">Revealed to players when this goal is done:</p>
          <RewardsEditor rewards={goal.rewards ?? []} onChange={(rewards) => patch({ rewards: rewards.length ? rewards : undefined })} />
          <p className="hint">All goals, all-or-any and the final payload are in Network settings (click empty space on the map).</p>
        </>
      )}
    </div>
  );
}
