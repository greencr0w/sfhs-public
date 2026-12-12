import { useEffect, useRef, useState } from 'react';
import { createEncounter, exportLibrary, newId, readEncounter } from '../../engine';
import type { Encounter } from '../../engine';
import { RULESETS, findRuleset } from '../../rulesets';
import { api } from '../api';
import type { SharedTemplate } from '../api';
import { go } from '../hooks';
import { TEMPLATES, buildTemplate, featureTags } from '../templates';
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
              You build a computer network; your players hack into it. Start with the <strong>Tutorial</strong> below: it walks you through your first hack
              in a couple of minutes. Or pick a ready-made network, or press <strong>New network</strong> to build your own.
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
        <Templates rulesetId={rulesetId} encounters={encounters} signedIn={!!auth.me} onError={(text) => setMsg({ kind: 'error', text })} />
      </div>
    </div>
  );
}

/** Starts a network from a template. The tutorial goes straight to the run screen; the rest open in the editor. */
function startFrom(enc: Encounter, tutorial = false) {
  saveEncounter(enc);
  go(`${tutorial ? 'run' : 'edit'}/${enc.id}`);
}

function Templates({ rulesetId, encounters, signedIn, onError }: { rulesetId: string; encounters: Encounter[]; signedIn: boolean; onError(t: string): void }) {
  const rs = findRuleset(rulesetId)!;
  const [shared, setShared] = useState<SharedTemplate[] | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!signedIn) return setShared(null);
    api.templates().then(setShared, () => setShared(null));
  }, [signedIn, tick]);
  const sharedHere = (shared ?? []).filter((t) => t.rulesetId === rulesetId);

  return (
    <section className="templates">
      <h2>Start from a template</h2>
      <p className="hint">Each makes a new copy you can change. Templates use the rules picked above ({rs.name}).</p>
      <ul className="list list--cards">
        {TEMPLATES.map((t) => (
          <li key={t.id}>
            <div className="templates__text">
              <strong>{t.name}</strong>
              {t.tutorial && <span className="chip chip--good"> START HERE</span>}
              <div className="hint">{t.description}</div>
              <div className="templates__tags">
                {featureTags(buildTemplate(rs, t)).map((tag) => (
                  <span key={tag} className="feature-tag">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
            <button
              className={`btn ${t.tutorial ? 'btn--primary' : ''}`}
              onClick={() => {
                // Reopen an existing tutorial copy rather than piling them up.
                const existing = t.tutorial ? encounters.find((e) => e.tutorial && e.ruleset.id === rulesetId) : undefined;
                if (existing) return go(`run/${existing.id}`);
                startFrom(buildTemplate(rs, t), t.tutorial);
              }}
            >
              {t.tutorial ? 'Start tutorial' : 'Use'}
            </button>
          </li>
        ))}
        <li>
          <div>
            <strong>{DEMO_NAME}</strong>
            <div className="hint">A big showcase network that uses every node type.</div>
          </div>
          <button
            className="btn"
            onClick={() => {
              const existing = encounters.find((e) => e.name === DEMO_NAME && e.ruleset.id === rulesetId);
              if (existing) return go(`edit/${existing.id}`);
              startFrom(demoEncounter(rs));
            }}
          >
            Use
          </button>
        </li>
      </ul>
      {signedIn && (
        <>
          <h2>Shared on this server</h2>
          {shared === null ? (
            <p className="hint">Loading…</p>
          ) : sharedHere.length === 0 ? (
            <p className="hint">Nothing shared yet for {rs.name}. Share one of your networks from the editor with "Share as template".</p>
          ) : (
            <ul className="list list--cards">
              {sharedHere.map((t) => (
                <li key={t.id}>
                  <div>
                    <strong>{t.name}</strong>
                    <div className="hint">
                      by {t.author} · {t.nodeCount} nodes{t.description ? ` · ${t.description}` : ''}
                    </div>
                  </div>
                  <div className="btn-row">
                    <button
                      className="btn"
                      onClick={async () => {
                        try {
                          const enc = readEncounter(await api.template(t.id));
                          const now = new Date().toISOString();
                          startFrom({ ...enc, id: newId('enc'), createdAt: now, updatedAt: now });
                        } catch (e) {
                          onError(`Could not use that template: ${(e as Error).message}`);
                        }
                      }}
                    >
                      Use
                    </button>
                    {t.mine && (
                      <button
                        className="btn btn--danger"
                        onClick={async () => {
                          if (!window.confirm(`Stop sharing "${t.name}"? Copies people already made are kept.`)) return;
                          await api.deleteTemplate(t.id).catch((e: Error) => onError(e.message));
                          setTick((x) => x + 1);
                        }}
                      >
                        Unshare
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
