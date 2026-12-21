import type { ReactNode } from 'react';
import { MAX_RELIEF_ZOOM, MIN_RELIEF_ZOOM } from '../map/camera';
import type { MapState, WorldMap } from '../map/map';
import { type Crosshair, crosshairOn, type FrameRate, type Resolution, type Settings } from '../map/settings';

const CROSSHAIRS: Record<Exclude<Crosshair, 'auto'>, string> = {
  turning: 'Turning',
  always: 'Always',
  never: 'Never',
};

const CROSSHAIR_OPTIONS = Object.entries(CROSSHAIRS) as [Exclude<Crosshair, 'auto'>, string][];

const RESOLUTION_OPTIONS: [Resolution, string][] = [['full', 'Full'], ['half', 'Half']];

// frameRateOptions gives each frame rate's option, named for how many frames a second it draws once
// that's known, as it may not be the frame rate it aims for
function frameRateOptions(drawn: Record<FrameRate, number> | undefined): [FrameRate, string][] {
  if (!drawn) return [[60, '60'], [30, '30'], ['screen', 'Screen']];
  return [[60, `${drawn[60]}`], [30, `${drawn[30]}`], ['screen', `Screen (${drawn.screen})`]];
}

// SettingsPanel lets visitors change how maps are drawn on their device. Settings that are found
// for the device say what was found.
export function SettingsPanel({ map, state }: { map: WorldMap; state: MapState }) {
  const { settings, reliefZoom, drawnFrameRates } = state;
  const set = (changes: Partial<Settings>) => map.setSettings(changes);
  return <div className="settings">
    <section className="controls" aria-label="Graphics">
      <h2>Graphics</h2>
      <Choice label="Frame rate" value={settings.frameRate} onChange={frameRate => set({ frameRate })}
        options={frameRateOptions(drawnFrameRates)} />
      <fieldset>
        <legend>Resolution</legend>
        <Toggle label="Automatic" checked={settings.resolution === 'auto'}
          onChange={auto => set({ resolution: auto ? 'auto' : state.resolution })} />
        <Options label="Resolution" value={state.resolution} options={RESOLUTION_OPTIONS}
          disabled={settings.resolution === 'auto'} onChange={resolution => set({ resolution })} />
      </fieldset>
      <Toggle label="Anti-aliasing (loads the page again)" checked={settings.antialiasing}
        onChange={antialiasing => set({ antialiasing })} />
      <Toggle label="Smooth edges on leaves and the like" checked={settings.smoothEdges && settings.antialiasing}
        disabled={!settings.antialiasing} onChange={smoothEdges => set({ smoothEdges })} />
      <Toggle label="Smooth lighting" checked={settings.smoothLighting}
        onChange={smoothLighting => set({ smoothLighting })} />
    </section>
    <section className="controls" aria-label="Map behaviour">
      <h2>Map behaviour</h2>
      <fieldset>
        <legend>Switch to the flat map</legend>
        <Toggle label="Automatically" checked={settings.reliefZoom === 'auto'}
          onChange={auto => set({ reliefZoom: auto ? 'auto' : reliefZoom })} />
        {/* Sooner is further in, so the slider goes the other way to the zoom */}
        <label className="slider">
          <span>Sooner</span>
          <input type="range" aria-label="How far out blocks are drawn" disabled={settings.reliefZoom === 'auto'}
            min={-Math.log2(MAX_RELIEF_ZOOM)} max={-Math.log2(MIN_RELIEF_ZOOM)} step={0.01}
            value={-Math.log2(reliefZoom)}
            onChange={event => set({ reliefZoom: 2 ** -Number(event.target.value) })} />
          <span>Later</span>
        </label>
      </fieldset>
      <Choice label="Switching maps goes to" value={settings.switchMapsTo}
        onChange={switchMapsTo => set({ switchMapsTo })}
        options={[['last-place', 'Where I was'], ['same-place', 'The same place']]} />
      <fieldset>
        <legend>Crosshair</legend>
        <Toggle label="Automatic" checked={settings.crosshair === 'auto'}
          onChange={auto => set({ crosshair: auto ? 'auto' : crosshairOn('auto') })} />
        <Options label="Crosshair" value={crosshairOn(settings.crosshair)} options={CROSSHAIR_OPTIONS}
          disabled={settings.crosshair === 'auto'} onChange={crosshair => set({ crosshair })} />
      </fieldset>
    </section>
    <section className="controls" aria-label="Advanced">
      <h2>Advanced</h2>
      <Toggle label="Show the frame rate" checked={settings.showFrameRate}
        onChange={showFrameRate => set({ showFrameRate })} />
    </section>
  </div>;
}

// Choice is a setting with a button for each of its options
function Choice<Value extends string | number>({ label, value, options, onChange }: {
  label: string;
  value: Value;
  options: [Value, string][];
  onChange: (value: Value) => void;
}) {
  return <fieldset>
    <legend>{label}</legend>
    <Options label={label} value={value} options={options} onChange={onChange} />
  </fieldset>;
}

// Options has a button for each of a setting's options, with the one for its value pressed
function Options<Value extends string | number>({ label, value, options, disabled = false, onChange }: {
  label: string;
  value: Value;
  options: [Value, string][];
  disabled?: boolean;
  onChange: (value: Value) => void;
}) {
  return <div className="segmented" role="group" aria-label={label}>
    {options.map(([option, name]) =>
      <button key={option} aria-pressed={option === value} disabled={disabled} onClick={() => onChange(option)}>
        {name}
      </button>)}
  </div>;
}

// Toggle is a checkbox with its label, which can be clicked anywhere on its row
export function Toggle({ label, checked, disabled = false, onChange }: {
  label: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <label className="toggle">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    {label}
  </label>;
}
