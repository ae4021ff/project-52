// MapLibre style for Protomaps basemap tiles (v4 schema). Street names, town names, water, parks, buildings.
// P52_MAP_STYLE(tilesUrl, maxzoom, dark) → style object.
function P52_MAP_STYLE(url, maxzoom, dark) {
  const c = dark ? {
    bg: '#1b1f24', earth: '#23282e', water: '#1f3a4f', waterLine: '#2a4a63', park: '#243a2c', farm: '#2a2e26', wood: '#223328', urban: '#262b31', industrial: '#2b2a2f',
    building: '#2f353c', buildingLine: '#3a414a', path: '#4a5159', minor: '#4f575f', minorCase: '#2a2f35', medium: '#6a7380', mediumCase: '#2a2f35', major: '#8c96a3', majorCase: '#2a2f35',
    highway: '#b08a4a', highwayCase: '#3a2f1c', rail: '#5a616a', bound: '#8f8ab0', text: '#d8dee6', halo: '#1b1f24', roadText: '#cfd6de', waterText: '#8fb4d6', poi: '#9fb0c2'
  } : {
    bg: '#eef0ec', earth: '#f3f2ec', water: '#aacbe3', waterLine: '#8fb4d6', park: '#d9e8cf', farm: '#eeeadb', wood: '#cfe0c4', urban: '#e8e6e0', industrial: '#e6e2e9',
    building: '#dcd8d0', buildingLine: '#cbc6bc', path: '#a79f91', minor: '#ffffff', minorCase: '#cfcac0', medium: '#fff6d6', mediumCase: '#d4c58f', major: '#ffe7a3', majorCase: '#d1b35a',
    highway: '#f3b56a', highwayCase: '#c98a3a', rail: '#9a948a', bound: '#7a6a9a', text: '#2b2f33', halo: '#ffffff', roadText: '#3a3f45', waterText: '#2f6b9a', poi: '#4a5560'
  };
  const F = ['Noto Sans Regular'];
  const roadWidth = (z6, z10, z14, z18) => ['interpolate', ['exponential', 1.6], ['zoom'], 6, z6, 10, z10, 14, z14, 18, z18];
  const kind = (...k) => ['in', ['get', 'kind'], ['literal', k]];
  const hasName = ['has', 'name'];
  return {
    version: 8, glyphs: '/static/vendor/fonts/{fontstack}/{range}.pbf',
    sources: { p: { type: 'vector', url, maxzoom } },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
      { id: 'earth', type: 'fill', source: 'p', 'source-layer': 'earth', paint: { 'fill-color': c.earth } },
      { id: 'landuse-urban', type: 'fill', source: 'p', 'source-layer': 'landuse', filter: kind('residential', 'commercial', 'retail', 'urban_area', 'neighbourhood'), paint: { 'fill-color': c.urban } },
      { id: 'landuse-industrial', type: 'fill', source: 'p', 'source-layer': 'landuse', filter: kind('industrial', 'military', 'quarry', 'railway'), paint: { 'fill-color': c.industrial } },
      { id: 'landuse-farm', type: 'fill', source: 'p', 'source-layer': 'landuse', filter: kind('farmland', 'farmyard', 'orchard', 'allotments', 'grass', 'meadow'), paint: { 'fill-color': c.farm } },
      { id: 'landuse-park', type: 'fill', source: 'p', 'source-layer': 'landuse', filter: kind('park', 'national_park', 'nature_reserve', 'protected_area', 'golf_course', 'cemetery', 'garden', 'pitch', 'recreation_ground', 'playground', 'village_green'), paint: { 'fill-color': c.park } },
      { id: 'landcover-wood', type: 'fill', source: 'p', 'source-layer': 'landcover', filter: kind('forest', 'wood', 'scrub'), paint: { 'fill-color': c.wood, 'fill-opacity': .7 } },
      { id: 'landuse-wood', type: 'fill', source: 'p', 'source-layer': 'landuse', filter: kind('forest', 'wood', 'scrub', 'wetland'), paint: { 'fill-color': c.wood, 'fill-opacity': .7 } },
      { id: 'landuse-hospital', type: 'fill', source: 'p', 'source-layer': 'landuse', filter: kind('hospital'), paint: { 'fill-color': dark ? '#3a2a2e' : '#f6dfe0' } },
      { id: 'water', type: 'fill', source: 'p', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': c.water } },
      { id: 'water-line', type: 'line', source: 'p', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': c.waterLine, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, .5, 14, 1.5, 18, 4] } },
      { id: 'buildings', type: 'fill', source: 'p', 'source-layer': 'buildings', minzoom: 13, paint: { 'fill-color': c.building, 'fill-outline-color': c.buildingLine, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, .4, 15, 1] } },
      // roads: casing then fill, by class. kind ∈ highway, major_road, medium_road, minor_road, path, rail, ferry, aerialway, other
      { id: 'roads-path', type: 'line', source: 'p', 'source-layer': 'roads', minzoom: 13, filter: kind('path'), paint: { 'line-color': c.path, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, .6, 18, 2.5], 'line-dasharray': [3, 2] } },
      { id: 'roads-rail', type: 'line', source: 'p', 'source-layer': 'roads', minzoom: 9, filter: kind('rail'), paint: { 'line-color': c.rail, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 14, 1.5, 18, 3], 'line-dasharray': [4, 2] } },
      { id: 'roads-minor-case', type: 'line', source: 'p', 'source-layer': 'roads', minzoom: 12, filter: kind('minor_road', 'other'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.minorCase, 'line-width': roadWidth(0, .5, 3, 14), 'line-gap-width': 0 } },
      { id: 'roads-minor', type: 'line', source: 'p', 'source-layer': 'roads', minzoom: 12, filter: kind('minor_road', 'other'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.minor, 'line-width': roadWidth(0, .3, 1.8, 11) } },
      { id: 'roads-medium-case', type: 'line', source: 'p', 'source-layer': 'roads', minzoom: 9, filter: kind('medium_road'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.mediumCase, 'line-width': roadWidth(.4, 1.2, 4.5, 18) } },
      { id: 'roads-medium', type: 'line', source: 'p', 'source-layer': 'roads', minzoom: 9, filter: kind('medium_road'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.medium, 'line-width': roadWidth(.3, .8, 3, 14) } },
      { id: 'roads-major-case', type: 'line', source: 'p', 'source-layer': 'roads', minzoom: 7, filter: kind('major_road'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.majorCase, 'line-width': roadWidth(.6, 1.8, 6, 22) } },
      { id: 'roads-major', type: 'line', source: 'p', 'source-layer': 'roads', minzoom: 7, filter: kind('major_road'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.major, 'line-width': roadWidth(.4, 1.2, 4.2, 17) } },
      { id: 'roads-highway-case', type: 'line', source: 'p', 'source-layer': 'roads', filter: kind('highway'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.highwayCase, 'line-width': roadWidth(1, 2.6, 8, 26) } },
      { id: 'roads-highway', type: 'line', source: 'p', 'source-layer': 'roads', filter: kind('highway'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.highway, 'line-width': roadWidth(.7, 1.8, 6, 20) } },
      { id: 'boundaries', type: 'line', source: 'p', 'source-layer': 'boundaries', paint: { 'line-color': c.bound, 'line-dasharray': [3, 2], 'line-width': ['match', ['get', 'kind'], 'country', 2, 'region', 1.2, .6] } },
      // labels
      { id: 'water-label', type: 'symbol', source: 'p', 'source-layer': 'water', minzoom: 8, filter: ['all', hasName, ['==', ['geometry-type'], 'Polygon'], kind('lake', 'reservoir', 'ocean', 'sea', 'bay', 'water')],
        layout: { 'text-field': ['get', 'name'], 'text-font': F, 'text-size': ['interpolate', ['linear'], ['zoom'], 8, 10, 14, 13], 'text-max-width': 6 },
        paint: { 'text-color': c.waterText, 'text-halo-color': c.halo, 'text-halo-width': 1 } },
      { id: 'water-line-label', type: 'symbol', source: 'p', 'source-layer': 'water', minzoom: 11, filter: ['all', hasName, ['==', ['geometry-type'], 'LineString']],
        layout: { 'text-field': ['get', 'name'], 'text-font': F, 'text-size': 11, 'symbol-placement': 'line', 'symbol-spacing': 400 },
        paint: { 'text-color': c.waterText, 'text-halo-color': c.halo, 'text-halo-width': 1 } },
      { id: 'roads-label', type: 'symbol', source: 'p', 'source-layer': 'roads', minzoom: 10, filter: ['all', hasName, ['!', kind('rail', 'ferry', 'aerialway')]],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': F, 'text-letter-spacing': .02, 'symbol-spacing': 350,
          'text-size': ['interpolate', ['linear'], ['zoom'], 10, ['match', ['get', 'kind'], 'highway', 11, 'major_road', 10, 0], 13, ['match', ['get', 'kind'], 'highway', 12, 'major_road', 12, 'medium_road', 11, 0], 14, ['match', ['get', 'kind'], 'highway', 13, 'major_road', 12, 'medium_road', 12, 11], 17, 14] },
        paint: { 'text-color': c.roadText, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      { id: 'pois', type: 'symbol', source: 'p', 'source-layer': 'pois', minzoom: 14, filter: ['all', hasName, kind('hospital', 'clinic', 'doctors', 'pharmacy', 'fire_station', 'police', 'school', 'university', 'college', 'library', 'townhall', 'place_of_worship', 'supermarket', 'fuel', 'airport', 'aerodrome', 'station', 'water_tower', 'spring', 'drinking_water', 'shelter', 'camp_site', 'marina', 'park', 'cemetery', 'post_office', 'community_centre', 'hardware', 'farm')],
        layout: { 'text-field': ['get', 'name'], 'text-font': F, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, .3], 'text-max-width': 8 },
        paint: { 'text-color': c.poi, 'text-halo-color': c.halo, 'text-halo-width': 1.2 } },
      { id: 'places-minor', type: 'symbol', source: 'p', 'source-layer': 'places', minzoom: 10, filter: ['all', hasName, kind('neighbourhood', 'hamlet', 'village', 'suburb', 'quarter', 'isolated_dwelling')],
        layout: { 'text-field': ['get', 'name'], 'text-font': F, 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 13], 'text-transform': ['match', ['get', 'kind'], 'neighbourhood', 'uppercase', 'suburb', 'uppercase', 'none'], 'text-letter-spacing': .05, 'text-max-width': 7 },
        paint: { 'text-color': c.poi, 'text-halo-color': c.halo, 'text-halo-width': 1.2 } },
      { id: 'places', type: 'symbol', source: 'p', 'source-layer': 'places', filter: ['all', hasName, kind('locality', 'town', 'city', 'region', 'country')],
        layout: { 'text-field': ['get', 'name'], 'text-font': F, 'text-max-width': 8,
          'text-size': ['interpolate', ['linear'], ['zoom'], 4, ['match', ['get', 'kind'], 'country', 13, 'region', 11, 9], 9, ['match', ['get', 'kind'], 'country', 16, 'region', 13, ['case', ['has', 'capital'], 14, 12]], 14, 18],
          'text-transform': ['match', ['get', 'kind'], 'region', 'uppercase', 'none'], 'text-letter-spacing': ['match', ['get', 'kind'], 'region', .1, 0],
          'symbol-sort-key': ['coalesce', ['get', 'min_zoom'], 10] },
        paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5, 'text-opacity': ['interpolate', ['linear'], ['zoom'], 11, 1, 14, ['match', ['get', 'kind'], 'locality', .5, 1]] } },
    ],
  };
}
