import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { audio } from '../game/audio';
import { buyMeta, buyUnlock, commitRunResult, loadSave, optionsOf, writeSave, type RunResult, type SaveData } from '../game/persistence';
import { grimoireSetup, playableHeat, startMaps, type UnlockId } from '../game/grimoire';
import { dailyDate, dailySetup } from '../game/daily';
import { MAP_ORDER } from '../game/maps';
import type { MapId } from '../game/maps/types';
import type { CurseId } from '../game/curses';
import { bindingMap } from '../game/keys';
import type { GameOptions } from '../game/options';
import type { MetaId } from '../game/progression';
import { playableWizard, unlockedWizards, type WizardId } from '../game/wizards';
import type { RunSetup } from '../game/world';
import { pixelFloorUrl } from './art';
import { Jukebox } from './Jukebox';
import { HowToPlay, RecordsScreen, SetupScreen, ShopScreen, TitleScreen } from './Menus';
import { BindingsContext, OptionsScreen } from './Options';
import { askToKeep } from './keep';
import { SaveScreen } from './SaveScreen';
import { dayOf } from '../game/saveCode';
import { desktop } from '../desktop';

type Screen = 'title' | 'howto' | 'shop' | 'setup' | 'options' | 'save' | 'practice' | 'records' | 'game';

// The run and the practice room load on demand, so the title shows sooner on a phone. Both are
// fetched as soon as the title is up, so Play is still instant.
const loadGame = () => import('./GameView');
const loadPractice = () => import('./Practice');
const GameView = lazy(() => loadGame().then((m) => ({ default: m.GameView })));
const PracticeScreen = lazy(() => loadPractice().then((m) => ({ default: m.PracticeScreen })));

/** The development jukebox, shown with ?jukebox in the address. */
const JUKEBOX = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('jukebox');

export function App() {
  const [save, setSave] = useState<SaveData>(() => loadSave());
  const [screen, setScreen] = useState<Screen>('title');
  const [gameKey, setGameKey] = useState(0);
  /** The run being played is today's daily (its own seed, wizard and curse). */
  const [dailyRun, setDailyRun] = useState(false);
  const saveRef = useRef(save);
  /** The last write to storage worked (false in a private window, or with storage turned off). */
  const [stored, setStored] = useState(true);

  useEffect(() => {
    saveRef.current = save;
    setStored(writeSave(save));
  }, [save]);

  // The desktop program: Steam's achievements follow the save's, those earned before Steam (or
  // brought over in a backup) included.
  useEffect(() => {
    desktop()?.steam.unlock(save.achievements);
  }, [save.achievements]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadGame();
      void loadPractice();
    }, 400);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    audio.setMuted(save.settings.muted);
    audio.setVolume(save.settings.volume);
    audio.setMusicVolume(save.settings.musicVolume);
  }, [save.settings.muted, save.settings.volume, save.settings.musicVolume]);

  // Browsers only allow audio after a user gesture.
  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const toggleMute = useCallback(() => {
    setSave((s) => ({ ...s, settings: { ...s.settings, muted: !s.settings.muted } }));
  }, []);

  const setMusicVolume = useCallback((v: number) => {
    setSave((s) => ({ ...s, settings: { ...s.settings, musicVolume: v } }));
  }, []);

  // A short blip while dragging the Effects slider lets you hear the new level.
  const lastBlip = useRef(0);
  const setEffectsVolume = useCallback((v: number) => {
    audio.setVolume(v);
    const now = performance.now();
    if (v > 0 && now - lastBlip.current > 120) {
      lastBlip.current = now;
      audio.play('select');
    }
    setSave((s) => ({ ...s, settings: { ...s.settings, volume: v } }));
  }, []);

  const volume = {
    music: save.settings.musicVolume,
    effects: save.settings.volume,
    muted: save.settings.muted,
    onMusic: setMusicVolume,
    onEffects: setEffectsVolume,
    onUnmute: toggleMute,
  };

  const options = useMemo(() => optionsOf(save.settings), [save.settings]);
  const setOptions = useCallback((patch: Partial<GameOptions>) => {
    setSave((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  }, []);

  // The mute key works on menu screens too (the game handles them while playing).
  const bindings = save.settings.bindings;
  useEffect(() => {
    if (screen === 'game') return;
    const keys = bindingMap(bindings);
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      // Typing in a text box (a pasted backup code) isn't a key command.
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const action = keys.get(e.code);
      if (action === 'mute') toggleMute();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, bindings, toggleMute]);

  /** Called once per finished run by the engine; idempotent per run id. */
  const commitRun = useCallback((result: RunResult) => {
    const outcome = commitRunResult(saveRef.current, result);
    saveRef.current = outcome.save;
    setSave(outcome.save);
    // Now there's progress to keep, the browser is asked to keep it for good.
    void askToKeep();
    return outcome;
  }, []);

  /** A restored backup, or the save it replaced put back. */
  const restore = useCallback((next: SaveData) => {
    saveRef.current = next;
    setSave(next);
    audio.play('select');
  }, []);

  const backedUp = useCallback(() => {
    setSave((s) => ({ ...s, backup: { ...s.backup, last: dayOf(new Date()) } }));
  }, []);

  /** Opening Backup & Restore once ends its reminder. */
  const openSave = useCallback(() => {
    setSave((s) => (s.backup.seen ? s : { ...s, backup: { ...s.backup, seen: true } }));
    setScreen('save');
  }, []);

  const buy = useCallback((id: MetaId) => {
    const next = buyMeta(saveRef.current, id);
    if (next) {
      saveRef.current = next;
      setSave(next);
      audio.play('select');
    }
  }, []);

  const buyGrimoire = useCallback((id: UnlockId) => {
    const next = buyUnlock(saveRef.current, id);
    if (next) {
      saveRef.current = next;
      setSave(next);
      audio.play('evolve');
    }
  }, []);

  const setHeat = useCallback((heat: number) => {
    setSave((s) => ({ ...s, settings: { ...s.settings, heat } }));
    audio.play('select');
  }, []);

  const pickStart = useCallback((startMap: MapId) => {
    setSave((s) => ({ ...s, settings: { ...s.settings, startMap } }));
    audio.play('select');
  }, []);

  const pickWizard = useCallback((wizard: WizardId) => {
    setSave((s) => ({ ...s, settings: { ...s.settings, wizard } }));
    audio.play('select');
  }, []);

  const toggleCurse = useCallback((id: CurseId) => {
    setSave((s) => {
      const on = s.settings.curses.includes(id);
      const curses = on ? s.settings.curses.filter((c) => c !== id) : [...s.settings.curses, id];
      return { ...s, settings: { ...s.settings, curses } };
    });
    audio.play('select');
  }, []);

  // A locked wizard (say, from an edited save) quietly falls back to the Arcanist; likewise heat
  // above what's unlocked, and a start map without its waystone.
  const startMap = startMaps(save.grimoire).includes(save.settings.startMap) ? save.settings.startMap : MAP_ORDER[0];
  const startDepth = MAP_ORDER.indexOf(startMap) + 1;
  const daily = dailySetup(dailyDate());
  const setup: RunSetup = dailyRun
    ? {
        wizard: daily.wizard,
        curses: [daily.curse],
        unlocked: unlockedWizards(save.records),
        grimoire: grimoireSetup(save.grimoire),
        heat: 0,
        seed: daily.seed,
        daily: daily.date,
      }
    : {
        wizard: playableWizard(save.settings.wizard, save.records),
        curses: save.settings.curses,
        unlocked: unlockedWizards(save.records),
        grimoire: grimoireSetup(save.grimoire),
        heat: playableHeat(save.settings.heat, save.records.heatUnlocked),
        ...(startDepth > 1 ? { startDepth, waystone: true } : {}),
      };

  // A map being listened to in the atlas, on the setup screen.
  const [listening, setListening] = useState<MapId | null>(null);
  useEffect(() => {
    if (screen !== 'setup') setListening(null);
  }, [screen]);

  // Menus get the calm arrangement of the map the next run starts on (or the full band of one
  // being listened to); during a run the game picks the music.
  useEffect(() => {
    if (screen === 'game') return;
    audio.setMusic(listening ? { map: listening, loop: 0, scene: 'run2' } : { map: startMap, loop: 0, scene: 'calm' });
  }, [screen, startMap, listening]);

  const play = useCallback(() => {
    setDailyRun(false);
    setGameKey((k) => k + 1);
    setScreen('game');
  }, []);

  const playDaily = useCallback(() => {
    setDailyRun(true);
    setGameKey((k) => k + 1);
    setScreen('game');
  }, []);

  const toTitle = useCallback(() => setScreen('title'), []);

  return (
    <BindingsContext.Provider value={bindings}>
    <div
      className={`app pixel${options.reduceFlashing ? ' reduce-flash' : ''}`}
      style={{ '--pixel-floor': `url(${pixelFloorUrl()})` } as CSSProperties}
    >
      {screen === 'title' && (
        <TitleScreen
          save={save}
          onPlay={play}
          onDaily={playDaily}
          daily={daily}
          onRecords={() => setScreen('records')}
          onSetup={() => setScreen('setup')}
          onHowTo={() => setScreen('howto')}
          onShop={() => setScreen('shop')}
          onOptions={() => setScreen('options')}
          onPractice={() => setScreen('practice')}
          onToggleMute={toggleMute}
          volume={volume}
        />
      )}
      {screen === 'howto' && <HowToPlay onBack={toTitle} onPlay={play} onPractice={() => setScreen('practice')} safeWarnings={options.safeWarnings} steerRight={options.steerRight} autoAim={options.autoAim} />}
      {screen === 'options' && <OptionsScreen options={options} onChange={setOptions} onBack={toTitle} save={save} onSave={openSave} />}
      {screen === 'save' && <SaveScreen save={save} stored={stored} onRestore={restore} onBackedUp={backedUp} onBack={() => setScreen('options')} />}
      {screen === 'records' && <RecordsScreen save={save} onBack={toTitle} />}
      {screen === 'practice' && (
        <Suspense fallback={null}>
          <PracticeScreen onBack={toTitle} onPlay={play} />
        </Suspense>
      )}
      {screen === 'shop' && <ShopScreen save={save} onBuy={buy} onBuyUnlock={buyGrimoire} onBack={() => setScreen('title')} onPlay={play} />}
      {screen === 'setup' && (
        <SetupScreen
          save={save}
          onPickWizard={pickWizard}
          onToggleCurse={toggleCurse}
          onSetHeat={setHeat}
          onPickStart={pickStart}
          listening={listening}
          onListen={setListening}
          onBack={() => setScreen('title')}
          onPlay={play}
        />
      )}
      {screen === 'game' && (
        <Suspense fallback={null}>
          <GameView
            key={gameKey}
            meta={save.meta}
            setup={setup}
            muted={save.settings.muted}
            options={options}
            onOptions={setOptions}
            volume={volume}
            totalCurrency={save.currency}
            onCommitRun={commitRun}
            onToggleMute={toggleMute}
            onExit={setScreen}
          />
        </Suspense>
      )}
      {JUKEBOX && <Jukebox />}
    </div>
    </BindingsContext.Provider>
  );
}
