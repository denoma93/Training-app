import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import {
  clearLocalData,
  copyBackupText,
  ensurePersistent,
  importBackup,
  listSnapshots,
  parseBackup,
  restoreSnapshot,
  saveBackupFile,
  useBackupFile,
  BACKUP_FILENAME,
  type BackupData,
} from '../lib/backup';
import { Sheet } from '../components/Sheet';
import { formatDate, relativeDays } from '../lib/format';
import { setSetting, THEMES, useSettings, type ThemeName } from '../lib/settings';
import { Icon } from '../components/Icon';
import { isIOS, isStandalone } from '../lib/device';
import { searchYouTubeShorts } from '../lib/video';
import { generateDemoData } from '../lib/demo';
import { Seg } from '../components/Seg';
import { Help } from '../components/Help';
import { Collapse } from '../components/Collapse';

const themeLabel = (key: string) => THEMES.find((t) => t.key === key)?.label ?? key;

/** Main colours (background, surface, text) and accent colour of a theme as two flat chips. */
function Palette({ theme }: { theme: ThemeName }) {
  const t = THEMES.find((x) => x.key === theme) ?? THEMES[0];
  const accent = t.accent[0];
  return (
    <span className="palette" aria-hidden>
      <span className="pal-chip">
        {t.main.map((c) => (
          <i key={c} style={{ background: c }} />
        ))}
      </span>
      <span className="pal-chip accent" style={{ background: accent }} />
    </span>
  );
}

/** A row showing the current theme that expands into every theme with its main and accent colours. */
function ThemePicker({ value }: { value: ThemeName }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      Theme
      <button className={`theme-row theme-current ${open ? 'open' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`theme-tile sw-${value}`} />
        <strong>{themeLabel(value)}</strong>
        <Palette theme={value} />
        <Icon name="down" size={18} />
      </button>
      <Collapse open={open}>
        <div className="theme-list" role="radiogroup" aria-label="Theme">
          <div className="theme-row theme-legend" aria-hidden>
            <span />
            <span />
            <span className="palette">
              <span className="pal-chip">Main</span>
              <span className="pal-chip accent">Accent</span>
            </span>
            <span />
          </div>
          {THEMES.map((o) => {
            const on = value === o.key;
            return (
              <button key={o.key} className={`theme-row ${on ? 'on' : ''}`} role="radio" aria-checked={on} onClick={() => setSetting('theme', o.key)}>
                <span className={`theme-tile sw-${o.key}`} />
                <strong>{o.label}</strong>
                <Palette theme={o.key} />
                <span className="theme-check">{on && <Icon name="check" size={18} />}</span>
              </button>
            );
          })}
        </div>
      </Collapse>
    </div>
  );
}

export default function SettingsPage() {
  const s = useSettings();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const [keyStatus, setKeyStatus] = useState('');

  async function testKey() {
    setKeyStatus('Testing…');
    try {
      const r = await searchYouTubeShorts('bench press', s.youtubeApiKey);
      setKeyStatus(`API key works. Found ${r.length} videos. Exercises without a video will now get one automatically.`);
    } catch (e) {
      setKeyStatus((e as Error).message);
    }
  }

  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    ensurePersistent().then(setPersisted);
  }, []);
  const snapshots = useLiveQuery(() => listSnapshots(), [msg]);

  // Prepared ahead of time: iOS only opens the share sheet if it's called straight from the tap.
  const file = useBackupFile();
  const [pending, setPending] = useState<{ data: BackupData; name: string } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');

  function doExport() {
    if (!file) return;
    setMsg('');
    void saveBackupFile(file).then((r) => {
      if (r === 'saved') setMsg('Backup saved');
      if (r === 'failed') setMsg("The share sheet didn't open. Try again, or tap “Copy as text” and paste it into Notes.");
    });
  }

  async function doCopy() {
    if (!file) return;
    try {
      await copyBackupText(file);
      setMsg('Backup copied. Paste it into a note or message to keep it safe.');
    } catch {
      setMsg("Couldn't access the clipboard.");
    }
  }

  function choose(text: string, name: string) {
    try {
      setPending({ data: parseBackup(text), name });
      setMsg('');
      return true;
    } catch (e) {
      setMsg((e as Error).message);
      return false;
    }
  }

  async function doRestore(id: number, when: number) {
    if (!confirm(`Restore everything to how it was ${formatDate(when, { withTime: true })}? Your current data is snapshotted first, so this can be undone.`)) return;
    try {
      const r = await restoreSnapshot(id);
      setMsg(`Restored ${r.workouts} workouts.`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function doImport(mode: 'merge' | 'replace') {
    if (!pending) return;
    if (mode === 'replace' && !confirm('Replace all exercises and workouts on this phone with the backup? A snapshot of the current data is kept, so this can be undone.'))
      return;
    try {
      const r = await importBackup(pending.data, mode);
      setMsg(
        `Restored ${r.workouts} workouts and ${r.sets} sets.` +
          (r.skipped ? ` (skipped ${r.skipped} unfinished workout because one is in progress here)` : ''),
      );
    } catch (e) {
      setMsg(`Restore failed: ${(e as Error).message}`);
    }
    setPending(null);
  }

  return (
    <div className="page">
      <h1>Settings</h1>

      {isIOS && !isStandalone && (
        <section className="card install-hint">
          <strong>Install on your iPhone</strong>
          <p className="small">
            Tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>. It then opens full-screen like a normal
            app, works offline, and Safari won't clear your workout data.
          </p>
        </section>
      )}

      <section className="card form">
        <ThemePicker value={s.theme} />
        <label>
          Weight unit
          <Seg>
            {(['kg', 'lb'] as const).map((u) => (
              <button key={u} className={s.unit === u ? 'on' : ''} onClick={() => setSetting('unit', u)}>
                {u}
              </button>
            ))}
          </Seg>
        </label>
        <label>
          Rest timer after each set
          <select value={s.restSeconds} onChange={(e) => setSetting('restSeconds', Number(e.target.value))}>
            <option value={0}>Off</option>
            {[30, 45, 60, 90, 120, 150, 180, 240, 300].map((v) => (
              <option key={v} value={v}>
                {Math.floor(v / 60)}:{String(v % 60).padStart(2, '0')}
              </option>
            ))}
          </select>
        </label>
        <label>
          Haptic feedback
          <Seg>
            {[true, false].map((on) => (
              <button key={String(on)} className={s.haptics === on ? 'on' : ''} onClick={() => setSetting('haptics', on)}>
                {on ? 'On' : 'Off'}
              </button>
            ))}
          </Seg>
        </label>
      </section>

      <section className="card form">
        <Link className="season-option" to="/season">
          <div>
            <h2>Choose your season</h2>
            <p className="muted small">On prep, Reverse or Off season</p>
          </div>
          <Icon name="chevronRight" />
        </Link>
      </section>

      <section className="card form">
        <Link className="season-option" to="/exercises">
          <div>
            <h2>Exercise list</h2>
            <p className="muted small">Browse and manage your exercises</p>
          </div>
          <Icon name="chevronRight" />
        </Link>
      </section>

      <section className="card form">
        <h2 className="section-title flush">
          YouTube search{' '}
          <Help>
            Optional. A free YouTube Data API v3 key finds a form video for each exercise and lets you search without
            leaving the app. Create one in the{' '}
            <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">
              Google Cloud console
            </a>{' '}
            (enable “YouTube Data API v3”, then Credentials → Create API key). It's stored only on this device.
          </Help>
        </h2>
        <input
          type="password"
          autoComplete="off"
          placeholder="AIza…"
          value={s.youtubeApiKey}
          onChange={(e) => {
            setKeyStatus('');
            setSetting('youtubeApiKey', e.target.value.trim());
          }}
        />
        {s.youtubeApiKey && (
          <button className="btn" onClick={testKey}>
            Test key
          </button>
        )}
        {keyStatus && <p className="small">{keyStatus}</p>}
      </section>

      {import.meta.env.DEV && (
        <section className="card form">
          <h2 className="section-title flush">Demo data (dev only)</h2>
          <p className="muted small">
            Fills this browser with 2 weeks of history: 10 sessions that follow the suggested workouts and progression.
            Replaces the data here (a snapshot is taken first). The live app on your phone isn't affected.
          </p>
          <button
            className="btn btn-ghost"
            onClick={async () => {
              if (!confirm('Replace the data in this browser with demo data?')) return;
              const d = generateDemoData();
              await importBackup({ app: 'training-app', version: 1, exportedAt: new Date().toISOString(), settings: [], ...d }, 'replace');
              setMsg('Demo data loaded');
            }}
          >
            Load demo data
          </button>
        </section>
      )}

      <section className="card form" id="backup">
        <h2 className="section-title flush">
          Backup & storage{' '}
          <Help>
            {persisted ? "Data is stored permanently on this phone. The browser won't clear it." : 'Data is stored on this phone.'}{' '}
            Removing the app from your home screen deletes its data. A backup saved in <b>Files</b> survives that. Use{' '}
            <b>Save backup → Save to Files</b> and the same folder each time to replace <code>{BACKUP_FILENAME}</code>.
          </Help>
        </h2>
        {/* Stays visible: it asks the user to act before data can be lost. */}
        {persisted === false && (
          <div className="storage-status">
            <span className="dot-status warn" />
            <span className="small">
              Data is on this phone, but not yet marked permanent. Open the app from the home-screen icon (not Safari) to protect it.
            </span>
          </div>
        )}
        <div className="muted small">
          Last backup: <strong>{s.lastBackupAt ? `${relativeDays(s.lastBackupAt)} (${formatDate(s.lastBackupAt, { withTime: true })})` : 'never'}</strong>
        </div>
        <div className="btn-row">
          <button className="btn btn-accent" onClick={doExport} disabled={!file}>
            Save backup
          </button>
          <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}>
            Restore from file
          </button>
        </div>
        <div className="btn-row">
          <button className="btn btn-small btn-text" onClick={doCopy} disabled={!file}>
            Copy as text
          </button>
          <button className="btn btn-small btn-text" onClick={() => setPasting(true)}>
            Paste backup text
          </button>
        </div>
        <label>
          Remind me to back up
          <Seg>
            {(
              [
                ['workout', 'After workouts'],
                ['week', 'Weekly'],
                ['off', 'Never'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} className={s.backupEvery === k ? 'on' : ''} onClick={() => setSetting('backupEvery', k)}>
                {label}
              </button>
            ))}
          </Seg>
        </label>
        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={async (e) => {
            // No `accept` filter: iOS greys out backup files in the Files picker when it's set.
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) choose(await f.text(), f.name);
          }}
        />
        {msg && <p className="small">{msg}</p>}

        <h3 className="section-title flush">
          Automatic snapshots{' '}
          <Help>
            Copies kept inside the app (daily, after each workout and before any restore) to undo mistakes like a deleted
            workout. They don't replace a Files backup.
          </Help>
        </h3>
        {snapshots?.length ? (
          <ul className="list snapshots">
            {snapshots.map((sn) => (
              <li key={sn.id} className="snap-row">
                <div className="row-main">
                  <div className="row-title">{formatDate(sn.createdAt, { withTime: true })}</div>
                  <div className="row-sub">
                    {sn.reason} · {sn.workouts} workouts
                  </div>
                </div>
                <button className="chip" onClick={() => doRestore(sn.id!, sn.createdAt)}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No snapshots yet. The first one is made after your first workout.</p>
        )}

        <button
          className="btn btn-ghost danger"
          onClick={async () => {
            if (!confirm('Delete all workouts, exercises, settings and snapshots on this device? This cannot be undone. Save a backup first if you want to keep anything.')) return;
            await clearLocalData();
            location.reload();
          }}
        >
          Clear local data
        </button>
      </section>

      <Sheet open={!!pending} onClose={() => setPending(null)} title="Restore backup">
        {pending && (
          <>
            <p className="small muted">
              {pending.name}
              {pending.data.exportedAt && ` · saved ${formatDate(new Date(pending.data.exportedAt).getTime(), { withTime: true })}`}
            </p>
            <div className="kpis three">
              <div className="kpi">
                <div className="kpi-val">{pending.data.workouts.filter((w) => w.endedAt).length}</div>
                <div className="kpi-label">workouts</div>
              </div>
              <div className="kpi">
                <div className="kpi-val">{pending.data.sets.length}</div>
                <div className="kpi-label">sets</div>
              </div>
              <div className="kpi">
                <div className="kpi-val">{pending.data.exercises.length}</div>
                <div className="kpi-label">exercises</div>
              </div>
            </div>
            <button className="btn btn-accent btn-block" onClick={() => doImport('merge')}>
              Merge with this phone
            </button>
            <p className="small muted">
              Keeps everything already here and adds the backup's history. Exercises with the same name are combined.
            </p>
            <button className="btn btn-block btn-ghost danger" onClick={() => doImport('replace')}>
              Replace everything
            </button>
            <p className="small muted">Makes this phone exactly like the backup. A snapshot is kept, so it can be undone.</p>
          </>
        )}
      </Sheet>

      <Sheet open={pasting} onClose={() => setPasting(false)} title="Paste backup text">
        <textarea
          className="paste-box"
          placeholder='{"app":"training-app", …}'
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
        />
        <button
          className="btn btn-accent btn-block"
          disabled={!pasted.trim()}
          onClick={() => {
            if (choose(pasted, 'Pasted backup')) {
              setPasting(false);
              setPasted('');
            }
          }}
        >
          Continue
        </button>
      </Sheet>
    </div>
  );
}
