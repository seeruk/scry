import { dyeColour, type NamedBanner } from '../map/banners';
import type { MapState, WorldMap } from '../map/map';
import type { WorldDetails } from '../map/worlds';
import { useMarkers } from './hooks';
import { Flag, Gps } from './icons';

// BannerMarkers show where the named banners on the shown map are, while banners are shown
export function BannerMarkers({ map, state }: { map: WorldMap; state: MapState }) {
  const { banners, layers, map: shown } = state;
  const markerRef = useMarkers(map);
  if (!banners || !shown || !layers.banners) return undefined;
  return <div className="markers" aria-hidden="true">
    {banners.filter(banner => banner.maps.includes(shown)).map(banner =>
      <div key={banner.id} className="marker" hidden ref={markerRef(banner.id)}>
        <BannerDot banner={banner} />
        <span className="name">{banner.name}</span>
      </div>)}
  </div>;
}

// BannersButton shows how many named banners there are in the shown world, and opens the list of
// them. There's none if the world has no banners.
export function BannersButton({ state, open, onClick }: { state: MapState; open: boolean; onClick: () => void }) {
  const { banners } = state;
  if (!banners?.length) return undefined;
  return <button className="panel markers-button" aria-expanded={open}
    aria-label={`${banners.length} ${banners.length === 1 ? 'banner' : 'banners'}: show where they are`}
    onClick={onClick}>
    <Flag aria-hidden="true" />
    <span className="name">Banners</span>
    <span className="count">{banners.length}</span>
  </button>;
}

// BannersList lists the named banners in the shown world, by the dimension they're in, to go to
export function BannersList({ map, state }: { map: WorldMap; state: MapState }) {
  const { world, banners } = state;
  if (!world || !banners) return undefined;
  if (banners.length === 0) return <p className="empty">There are no named banners.</p>;
  return <div className="marker-list">
    {groupsOf(world, banners).map(({ id, name, banners }) =>
      <section key={id} aria-label={name}>
        <h2>{name}</h2>
        {banners.map(banner => <BannerRow key={banner.id} map={map} banner={banner} />)}
      </section>)}
  </div>;
}

// BannerRow is one of the banners in the list
function BannerRow({ map, banner }: { map: WorldMap; banner: NamedBanner }) {
  const { name, x, y, z } = banner;
  return <div className="marker-row">
    <BannerDot banner={banner} />
    <div className="about">
      <span className="row-name">{name}</span>
      <span className="stat">{x}, {y}, {z}</span>
    </div>
    <div className="row-buttons">
      <button className="icon-button" aria-label={`Go to ${name}`} title="Go to it"
        onClick={() => map.goToBanner(banner)}>
        <Gps aria-hidden="true" />
      </button>
    </div>
  </div>;
}

// BannerGroup is the banners in a dimension, by its ID and name
interface BannerGroup {
  id: string;
  name: string;
  banners: NamedBanner[];
}

// groupsOf puts banners in groups by the dimensions they're in, in the order of the world's
// dimensions
function groupsOf(world: WorldDetails, banners: NamedBanner[]): BannerGroup[] {
  return world.dimensions
    .map(({ id, name }) => ({ id, name, banners: banners.filter(banner => banner.dimension === id) }))
    .filter(group => group.banners.length > 0);
}

// BannerDot is a dot in a banner's colour
function BannerDot({ banner }: { banner: NamedBanner }) {
  return <span className="banner-dot" style={{ backgroundColor: dyeColour(banner.colour) }} />;
}
