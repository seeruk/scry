import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Marker, WorldMap } from '../map/map';

// useMediaQuery gives whether a media query matches, as it changes
export function useMediaQuery(query: string): boolean {
  // The same function each time, so it isn't subscribed again each time the component's drawn
  const subscribe = useCallback((listener: () => void) => {
    const list = matchMedia(query);
    list.addEventListener('change', listener);
    return () => list.removeEventListener('change', listener);
  }, [query]);
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}

// useEvery gives what a function gives, drawing the component again every `delay` milliseconds to
// read it again
export function useEvery<Value>(delay: number, read: () => Value): Value {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick(tick => tick + 1), delay);
    return () => clearInterval(timer);
  }, [delay]);
  return read();
}

// useMarkers moves the elements of markers as the map draws them, rather than as the state changes,
// so they keep up with every frame. It gives the ref for a marker's element, by the marker's ID.
export function useMarkers(map: WorldMap): (id: string) => (element: HTMLElement | null) => void {
  const elements = useRef(new Map<string, HTMLElement>());
  useEffect(() => map.subscribeToMoves(() => {
    const placed = new Map(map.markersOnMap().map(marker => [marker.id, marker]));
    for (const [id, element] of elements.current) moveMarker(element, placed.get(id));
  }), [map]);
  return useCallback(id => element => {
    if (!element) {
      elements.current.delete(id);
      return;
    }
    elements.current.set(id, element);
    // A new one goes where it is straight away, rather than on the next move
    moveMarker(element, map.markersOnMap().find(marker => marker.id === id));
  }, [map]);
}

// moveMarker moves a marker's element to where the marker is on the screen, or hides it if it isn't
// on the map
function moveMarker(element: HTMLElement, marker: Marker | undefined) {
  element.hidden = !marker;
  if (!marker) return;
  element.style.translate = `calc(${marker.at[0]}px - 50%) calc(${marker.at[1]}px - 50%)`;
  element.toggleAttribute('data-covered', marker.covered);
  element.toggleAttribute('data-named', marker.named);
}

// FOCUSABLE picks the controls that Tab stops at, unless they're in something that's `inert`
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), '
  + 'textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

// OpenPanel is which of the panels over the map is open, if any, and how to open and close them
export interface OpenPanel<Panel> {
  opened: Panel | undefined;
  toggle: (panel: Panel) => void;
  close: () => void;
}

// useOpenPanel keeps which of the panels over the map is open, and closes it when Escape's pressed,
// or the map's touched or clicked. A panel is the element with `role="dialog"`, and the button that
// opened it is the one with `aria-expanded` that had focus, or the first if none did.
//
// Tab goes from that button into the panel, and from the panel's last control back to the button,
// closing the panel. Shift+Tab goes from the panel's first control back to the button. When the
// panel's closed with focus in it, focus goes back to the button too.
export function useOpenPanel<Panel>(): OpenPanel<Panel> {
  const [opened, setOpened] = useState<Panel>();
  const opener = useRef<HTMLElement>(null);
  useEffect(() => {
    if (opened !== undefined) opener.current = openerOf();
  }, [opened]);
  const close = useCallback(() => {
    if (document.querySelector('[role="dialog"]')?.contains(document.activeElement)) opener.current?.focus();
    setOpened(undefined);
  }, []);
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const moveFocus = (event: KeyboardEvent) => moveFocusOnTab(event, opener.current, close);
    const canvas = document.getElementById('map');
    addEventListener('keydown', closeOnEscape);
    addEventListener('keydown', moveFocus);
    canvas?.addEventListener('pointerdown', close);
    return () => {
      removeEventListener('keydown', closeOnEscape);
      removeEventListener('keydown', moveFocus);
      canvas?.removeEventListener('pointerdown', close);
    };
  }, [close]);
  const toggle = (panel: Panel) => setOpened(opened === panel ? undefined : panel);
  return { opened, toggle, close };
}

// openerOf gives the button that opened the open panel: the focused one if it opens panels, as
// several can open the same one, or else the first
function openerOf(): HTMLElement | null {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused.getAttribute('aria-expanded') === 'true') return focused;
  return document.querySelector<HTMLElement>('[aria-expanded="true"]');
}

// moveFocusOnTab moves focus between the open panel and the button that opened it, if Tab's
// pressed where it crosses between them, calling `close` when it leaves the panel
function moveFocusOnTab(event: KeyboardEvent, opener: HTMLElement | null, close: () => void) {
  const panel = document.querySelector('[role="dialog"]');
  if (event.key !== 'Tab' || !panel || !opener) return;
  const stops = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(stop => !stop.closest('[inert]'));
  const focused = document.activeElement;
  const [first, last] = [stops[0], stops.at(-1)];
  if (!first || !last) return;
  if (!event.shiftKey && focused === opener) {
    event.preventDefault();
    first.focus();
    return;
  }
  if (!event.shiftKey && focused === last) {
    event.preventDefault();
    close();
    return;
  }
  if (event.shiftKey && focused === first) {
    event.preventDefault();
    opener.focus();
  }
}
