import { useRef, useState } from 'react';
import { createEncounter, exportLibrary } from '../../engine';
import type { Encounter } from '../../engine';
import { RULESETS, findRuleset } from '../../rulesets';
import { go } from '../hooks';
import { DEMO_NAME, demoEncounter } from '../sample';
import { deleteRemote, useAuth } from '../session-store';
import { deleteEncounter, download, importEncounters, lastExport, markExported, saveEncounter } from '../storage';

const REMIND_AFTER_DAYS = 7;

export function Library({ encounters }: { encounters: Encounter[] }) {
  const [rulesetId, setRulesetId] = useState(RULESETS[0]!.id);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const auth = useAuth();
  const synced = !!auth.me;
  const last = lastExport();
  const newest = encounters[0]?.updatedAt;
  const oldest = encounters.reduce<string | undefined>((a, e) => (!a || e.createdAt < a ? e.createdAt : a), undefined);
  const daysOld = (iso: string) => (Date.now() - Date.parse(iso)) / 864e5;
  // Don't nag on the first day; after that, remind about backups (gently if the server also keeps a copy).
  const stale = !!newest && !!last && last < newest && daysOld(last) > REMIND_AFTER_DAYS;
  const neverExported = encounters.length > 0 && !last && !!oldest && daysOld(oldest) > 1;

  const create = () => {
    const rs = findRuleset(rulesetId)!;
    const enc = createEncounter(rs);
    saveEncounter(enc);
    go(`edit/${enc.id}`);
  };

  const exportAll = () => {
    download(`genesis-terminal-library-${new Date().toISOString().slice(0, 10)}.json`, exportLibrary(encounters));
    markExported();
  };

  return (
    <div className="screen screen--library">
      <div className="library">
        <h1 className="glow">Networks</h1>
        {(stale || neverExported) && (
          <div className="banner banner--warn">
            {neverExported ? 'You have not exported a backup yet.' : `Your last backup is older than your latest changes (${new Date(last!).toLocaleDateString()}).`}{' '}
            {synced ? 'Your networks are also saved on the server, but a file of your own is a good second copy.' : 'Networks are saved only in this browser.'}{' '}
            <button className="btn" onClick={exportAll}>
              Export everything
            </button>
          </div>
        )}
        {msg && <div className={`banner ${msg.kind === 'error' ? 'banner--error' : 'banner--ok'}`}>{msg.text}</div>}
        <div className="toolbar toolbar--plain">
          <label className="field field--inline">
            Rules
            <select value={rulesetId} onChange={(e) => setRulesetId(e.target.value)}>
              {RULESETS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn--primary" onClick={create}>
            New network
          </button>
          <button
            className="btn"
            title="A ready-made network that uses every node type"
            onClick={() => {
              // Open the existing demo rather than piling up copies. Delete it to get a fresh one.
              const existing = encounters.find((e) => e.name === DEMO_NAME && e.ruleset.id === rulesetId);
              if (existing) return go(`edit/${existing.id}`);
              const enc = demoEncounter(findRuleset(rulesetId)!);
              saveEncounter(enc);
              go(`edit/${enc.id}`);
            }}
          >
            Demo network
          </button>
          <button className="btn" onClick={() => file.current?.click()}>
            Import
          </button>
          <button className="btn" onClick={exportAll} disabled={encounters.length === 0}>
            Export all
          </button>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const added = importEncounters(await f.text());
                setMsg({ kind: 'ok', text: `Imported ${added.map((a) => a.name).join(', ')}.` });
              } catch (err) {
                setMsg({ kind: 'error', text: `Import failed: ${(err as Error).message}` });
              }
            }}
          />
        </div>
        {encounters.length === 0 ? (
          <div className="panel welcome">
            <h2>New here?</h2>
            <p>
              You build a computer network; your players hack into it. Press <strong>Demo network</strong> to open a ready-made one, then <strong>Run ▶</strong>{' '}
              to play it. Or press <strong>New network</strong> to build your own.
            </p>
            <p>
              Joining someone else's game? {auth.server ? <>Choose <a href="#/join">Join</a> and enter the room code from your GM.</> : 'Ask your GM for the link to their copy of the app.'}{' '}
              New to all of it? Read <a href="#/help">How to play</a>.
            </p>
          </div>
        ) : (
          <ul className="list list--cards">
            {encounters.map((e) => {
              const rs = findRuleset(e.ruleset.id, e.ruleset.version);
              return (
                <li key={e.id}>
                  <div>
                    <strong>{e.name}</strong>
                    <div className="hint">
                      {rs ? rs.name : `${e.ruleset.id} v${e.ruleset.version} (not installed)`} · {e.nodes.length} {e.nodes.length === 1 ? "node" : "nodes"} · edited{' '}
                      {new Date(e.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="btn-row">
                    <button className="btn" onClick={() => go(`edit/${e.id}`)} disabled={!rs}>
                      Edit
                    </button>
                    <button className="btn btn--primary" onClick={() => go(`run/${e.id}`)} disabled={!rs}>
                      Run
                    </button>
                    <button
                      className="btn btn--danger"
                      onClick={() => {
                        if (window.confirm(`Delete "${e.name}" from this device? Export it first if you want a copy.`)) { deleteEncounter(e.id); deleteRemote(e.id); }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
