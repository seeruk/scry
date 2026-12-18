import { MAX_RELIEF_ZOOM, MIN_RELIEF_ZOOM } from '../map/camera';
import type { MapState, WorldMap } from '../map/map';
import { type Crosshair, crosshairOn, type Settings } from '../map/settings';

const CROSSHAIRS: Record<Exclude<Crosshair, 'auto'>, string> = {
  turning: 'Turning',
  always: 'Always',
  never: 'Never',
};

const CROSSHAIR_OPTIONS = Object.entries(CROSSHAIRS) as [Crosshair, string][];

// SettingsPanel lets visitors change how maps are drawn on their device. Settings that are found
// for the device say what was found.
export function SettingsPanel({ map, state }: { map: WorldMap; state: MapState }) {
  const { settings, reliefZoom, screenFrameRate } = state;
  const set = (changes: Partial<Settings>) => map.setSettings(changes);
  const resolution = state.resolution === 'full' ? 'Full' : 'Half';
  return <div className="settings">
    <section aria-label="Graphics">
      <h2>Graphics</h2>
      <Choice label="Frame rate" value={settings.frameRate} onChange={frameRate => set({ frameRate })}
        options={[[60, '60'], [30, '30'], ['screen', screenFrameRate ? `Screen (${screenFrameRate})` : 'Screen']]} />
      <Choice label="Resolution" value={settings.resolution} onChange={resolution => set({ resolution })}
        options={[['auto', `Auto (${resolution})`], ['full', 'Full'], ['half', 'Half']]} />
      <Toggle label="Anti-aliasing (loads the page again)" checked={settings.antialiasing}
        onChange={antialiasing => set({ antialiasing })} />
      <Toggle label="Smooth edges on leaves and the like" checked={settings.smoothEdges && settings.antialiasing}
        disabled={!settings.antialiasing} onChange={smoothEdges => set({ smoothEdges })} />
      <Toggle label="Smooth lighting" checked={settings.smoothLighting}
        onChange={smoothLighting => set({ smoothLighting })} />
    </section>
    <section aria-label="Map behaviour">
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
      <Choice label="Crosshair" value={settings.crosshair} onChange={crosshair => set({ crosshair })}
        options={[['auto', `Auto (${CROSSHAIRS[crosshairOn('auto')]})`], ...CROSSHAIR_OPTIONS]} />
    </section>
    <section aria-label="Advanced">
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
  return <div className="choice">
    <span>{label}</span>
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([option, name]) =>
        <button key={option} aria-pressed={option === value} onClick={() => onChange(option)}>{name}</button>)}
    </div>
  </div>;
}

// Toggle is a checkbox with its label, which can be clicked anywhere on its row
export function Toggle({ label, checked, disabled = false, onChange }: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <label className="toggle">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    {label}
  </label>;
}
