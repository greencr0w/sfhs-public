import { useState } from 'react';
import { getSetting, isCountermeasure, NODE_CATEGORY } from '../../engine';
import { api } from '../api';
import { useAuth } from '../session-store';
import type { Encounter, NetNode, NodePatch, Ruleset, TrapTrigger } from '../../engine';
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

export function NodeInspector({
  node,
  encounter,
  ruleset,
  onChange,
  onDelete,
}: {
  node: NetNode;
  encounter: Encounter;
  ruleset: Ruleset;
  onChange(patch: NodePatch): void;
  onDelete(): void;
}) {
  const isEntry = node.type === 'entry';
  const cm = isCountermeasure(node.type);
  const dc = ruleset.nodeDc(node, { encounter });
  const variants = VARIANTS[node.type];
  const others = encounter.nodes.filter((n) => n.id !== node.id && !isCountermeasure(n.type));
  const skillIcon = (id: string) => ruleset.skills.find((s) => s.id === id)?.icon ?? ruleset.tools.find((t) => t.id === id)?.icon;
  const threat = node.type === 'threat' ? ruleset.threatStats(node.tier) : null;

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
      <p className="hint">Select a node to edit it. Drag from a node's bottom dot to another node's top dot to make it that node's parent.</p>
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
