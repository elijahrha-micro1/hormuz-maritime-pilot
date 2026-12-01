// The Boise replay's inspector, layer groups, source popups, and date controls are reused here.
import { datesBetween, displayDay, displayFullDay, mean, playback, prefix, rolling } from './replay.js';
import { makeChart } from './chart.js';

const E = id => document.getElementById(id);
const L = window.L;
const color = { traffic: '#78e1d7', tanker: '#f0ba6a', oil: '#f5cf8a' };
const portColors = ['#78e1d7', '#f0ba6a', '#c4a9f3', '#9cc8fd'];
const mapLabels = [
  ['IRAN', [28.85, 55.5], 'country'], ['IRAQ', [30.85, 47.2], 'country'],
  ['KUWAIT', [29.48, 47.75], 'country'], ['SAUDI ARABIA', [24.1, 47.5], 'country'],
  ['BAHRAIN', [26.16, 50.18], 'small'], ['QATAR', [25.78, 51.22], 'small'],
  ['UAE', [23.98, 54.55], 'country'], ['OMAN', [22.88, 57.45], 'country'],
  ['PERSIAN GULF', [27.21, 51.57], 'water'], ['GULF OF OMAN', [24.1, 59.14], 'water']
];
const zones = { Gulf: [27.63, 50.9], Strait: [26.72, 56.55], Oman: [24.68, 59.1] };
const portLabelPositions = {
  port362: { direction: 'right', offset: [8, -9] },
  port744: { direction: 'left', offset: [-8, 13] },
  port988: { direction: 'right', offset: [8, 13] },
  port2026: { direction: 'left', offset: [-8, -12] }
};
const regionBounds = [[22.6, 46.8], [30.8, 61.3]];
const straitBounds = [[24.9, 54.5], [27.35, 58.0]];
// A schematic transit animation. No vessel observations are used to place sprites.
const shipRoute = [[26.85, 52.6], [26.2, 54.1], [26.32, 55.1], [26.62, 56.02],
  [26.46, 56.64], [25.88, 56.94], [25.38, 57.38], [24.91, 58.6], [24.5, 60.15]];
const transitsPerSprite = 8;
const shipArt = {
  tanker: {
    width: 30,
    colors: ['#182a32', '#f6be6e', '#cc763e', '#fff0c9'],
    rows: [
      '....00................',
      '...0330...00000000....',
      '..00330000222222200...',
      '.01111111111111111100.',
      '.011111111111111111110',
      '..0222222222222222200.',
      '...0000000000000000...'
    ]
  },
  commercial: {
    width: 26,
    colors: ['#182a32', '#84e5d7', '#4e98ac', '#e5ffef', '#e3ac68'],
    rows: [
      '...00.................',
      '..0330.00.00.00.00....',
      '..03300220440220440...',
      '.01111111111111111100.',
      '.011111111111111111110',
      '..0222222222222222200.',
      '...0000000000000000...'
    ]
  }
};
const counts = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthName = date => new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'));
const number = value => Number.isFinite(value) ? counts.format(value) : '—';
const money = value => Number.isFinite(value) ? '$' + price.format(value) : '—';

let archive, days, series, portSeries, chart, controller, map, countryLayer, mapTips;
let incidentLayer, portLayer, shipTraffic, legendPhase, mappedMonth;
const portMarkers = new Map();
const portRows = new Map();
const state = { day: 0, port: null, chart: 'traffic' };
const layerToggles = Array.from(document.querySelectorAll('[data-layer]'));

function paragraph(text, className = '') {
  const el = document.createElement('p');
  el.className = className;
  el.textContent = text;
  return el;
}
function sourceLink(text, url) {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = text + ' ↗';
  return link;
}
function popup(title, ...lines) {
  const el = document.createElement('div');
  const heading = document.createElement('strong');
  heading.textContent = title;
  el.append(heading);
  for (const line of lines) el.append(typeof line === 'string' ? paragraph(line) : line);
  return el;
}
async function load(url) {
  const embedded = document.getElementById(url);
  if (embedded) return JSON.parse(embedded.textContent);
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ' returned ' + response.status);
  return response.json();
}
function portData(port) {
  return portSeries.get(port.id);
}
function stateDay() {
  return days[state.day];
}
function percentChange(value, baseline) {
  if (!Number.isFinite(value) || !Number.isFinite(baseline) || baseline <= 0) return null;
  return Math.round((value / baseline - 1) * 100);
}
function comparison(value, baseline, label = 'Jan–Feb baseline') {
  const pct = percentChange(value, baseline);
  if (pct === null) return 'Seven complete days needed';
  if (pct === 0) return 'Near ' + label + ' (' + number(baseline) + '/day)';
  return Math.abs(pct) + '% ' + (pct < 0 ? 'below' : 'above') + ' ' + label + ' (' + number(baseline) + '/day)';
}
function view(name, animate = true) {
  E('regionView').ariaPressed = String(name === 'region');
  E('straitView').ariaPressed = String(name === 'strait');
  E('mapHeading').textContent = name === 'strait' ? 'Strait detail' : 'Gulf overview';
  map.fitBounds(name === 'strait' ? straitBounds : regionBounds, { padding: [24, 17], animate });
}
function mapLabel(title, point, className, pane = 'geography') {
  const node = document.createElement('span');
  node.textContent = title;
  return L.marker(point, {
    pane, interactive: false, keyboard: false,
    icon: L.divIcon({ className: 'geo-label ' + className, html: node, iconSize: [1, 1], iconAnchor: [0, 0] })
  });
}
function countryStyle(feature) {
  const advised = E('map').classList.contains('aviation-active') && archive.advisory.countries.includes(feature.properties.id);
  return {
    color: advised ? '#c3a8eb' : '#718186', weight: advised ? 1.35 : .95,
    fillColor: advised ? '#786e8c' : '#495857', fillOpacity: 1, opacity: 1
  };
}
function paintShip(kind) {
  const { rows, colors } = shipArt[kind];
  const sprite = document.createElement('canvas');
  sprite.width = rows[0].length;
  sprite.height = rows.length;
  sprite.setAttribute('aria-hidden', 'true');
  const ctx = sprite.getContext('2d');
  for (const [y, row] of rows.entries()) for (const [x, pixel] of [...row].entries()) {
    if (pixel === '.') continue;
    ctx.fillStyle = colors[Number(pixel)];
    ctx.fillRect(x, y, 1, 1);
  }
  return sprite;
}
function shipKey(kind, label) {
  const key = document.createElement('span');
  key.className = 'ship-key';
  key.append(paintShip(kind), document.createTextNode(label));
  return key;
}
function makeShipTraffic() {
  const layer = L.layerGroup().addTo(map);
  const ships = { tanker: [], commercial: [] };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let playbackDay = state.day;
  let visible = false;
  const course = shipRoute.slice(1).map(([endLat, endLon], index) => {
    const [lat, lon] = shipRoute[index];
    const dy = endLat - lat, dx = endLon - lon;
    const east = dx * Math.cos(lat * Math.PI / 180);
    return { lat, lon, dy, dx, length: Math.hypot(dy, east), angle: Math.atan2(-dy, east) * 180 / Math.PI };
  });
  const length = course.reduce((sum, segment) => sum + segment.length, 0);

  function draw() {
    const elapsed = reducedMotion.matches ? 0 : playbackDay * .11;
    for (const ship of [...ships.tanker, ...ships.commercial]) {
      if (!layer.hasLayer(ship.marker)) continue;
      const phase = ((ship.offset + ship.direction * elapsed) % 1 + 1) % 1;
      ship.marker.setOpacity(Math.min(1, phase * 24, (1 - phase) * 24));
      let remaining = phase * length;
      for (const segment of course) {
        if (remaining > segment.length) {
          remaining -= segment.length;
          continue;
        }
        const progress = remaining / segment.length;
        ship.marker.setLatLng([segment.lat + progress * segment.dy + ship.direction * .075, segment.lon + progress * segment.dx]);
        ship.sprite.style.transform = 'rotate(' + (segment.angle + (ship.direction < 0 ? 180 : 0)) + 'deg)';
        break;
      }
    }
  }
  function show(kind, count) {
    const fleet = ships[kind];
    while (fleet.length < count) {
      const index = fleet.length;
      const sprite = paintShip(kind);
      sprite.style.width = shipArt[kind].width + 'px';
      const marker = L.marker(shipRoute[0], { pane: 'shipping', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'ship-sprite', html: sprite, iconSize: [shipArt[kind].width, 11] }) });
      fleet.push({ marker, sprite, offset: (index * .618033 + (kind === 'tanker' ? .08 : .37)) % 1,
        direction: (index + (kind === 'tanker' ? 0 : 1)) % 2 ? -1 : 1 });
    }
    for (const [index, { marker }] of fleet.entries()) {
      if (index < count) {
        if (!layer.hasLayer(marker)) marker.addTo(layer);
      } else layer.removeLayer(marker);
    }
  }
  return {
    update(record, enabled) {
      visible = enabled && Boolean(record);
      const summary = E('shipTrafficSummary');
      summary.hidden = !enabled;
      if (!visible) {
        layer.clearLayers();
        summary.textContent = 'No daily traffic observation';
        return;
      }
      const [total, tankers] = record;
      show('tanker', Math.ceil(tankers / transitsPerSprite));
      show('commercial', Math.ceil((total - tankers) / transitsPerSprite));
      summary.textContent = number(total) + ' daily transits · ' + number(tankers) + ' tanker transits · Illustrated positions';
      draw();
    },
    seek(day) {
      playbackDay = day;
      if (visible) draw();
    }
  };
}
function initMap(geography) {
  map = L.map('map', { minZoom: 4, maxZoom: 10, zoomSnap: .25, preferCanvas: true, attributionControl: true });
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('<a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noopener">Natural Earth</a>');
  map.setMaxBounds([[17.5, 41.5], [36, 67]]);
  map.createPane('geography').style.zIndex = 420;
  map.createPane('tradeEyes').style.zIndex = 430;
  map.createPane('shipping').style.zIndex = 465;
  map.createPane('ports').style.zIndex = 490;
  countryLayer = L.geoJSON(geography, { interactive: false, style: countryStyle }).addTo(map);
  for (const [title, point, className] of mapLabels) mapLabel(title, point, className).addTo(map);
  mapLabel('STRAIT OF HORMUZ', [26.09, 56.7], 'strait').addTo(map);
  incidentLayer = L.layerGroup().addTo(map);
  portLayer = L.layerGroup().addTo(map);
  shipTraffic = makeShipTraffic();
  for (const port of archive.ports) {
    const marker = L.circleMarker(port.point, { pane: 'ports', radius: 6 });
    marker.on('click', () => selectPort(port.id));
    marker.bindTooltip(port.name, { permanent: true, className: 'port-label', ...portLabelPositions[port.id] });
    marker.bindPopup('');
    portMarkers.set(port.id, marker);
  }
  mapTips = L.circleMarker([26.17, 56.44], {
    pane: 'tradeEyes', radius: 7, color: '#87f0df', weight: 2, fillColor: '#305c61', fillOpacity: .9
  }).bindPopup('').addTo(map);
  L.control.scale({ position: 'bottomright', metric: true, imperial: false, maxWidth: 74 }).addTo(map);
  view('region', false);
  map.on('zoomend', () => E('map').classList.toggle('map-close', map.getZoom() > 6.85));
}
function layerOn(id) {
  return layerToggles.find(input => input.dataset.layer === id).checked;
}
function renderMap(month) {
  const aviation = layerOn('aviation') && stateDay() >= archive.advisory.introduced;
  const shipping = layerOn('shipping');
  shipTraffic.update(archive.transits[stateDay()], shipping);
  const mapRoot = E('map');
  if (mapRoot.classList.contains('aviation-active') !== aviation) {
    mapRoot.classList.toggle('aviation-active', aviation);
    countryLayer.setStyle(countryStyle);
  }
  for (const port of archive.ports) {
    const marker = portMarkers.get(port.id);
    if (!layerOn('ports')) {
      portLayer.removeLayer(marker);
      continue;
    }
    const data = portData(port);
    const value = data.average[state.day];
    marker.setRadius(Number.isFinite(value) ? 4.5 + Math.sqrt(value) * 1.6 : 4);
    marker.setStyle({
      color: port.id === state.port ? '#8ef2de' : '#c5d5d7',
      weight: port.id === state.port ? 2.5 : 1.5, fillColor: '#102a38', fillOpacity: .96,
      dashArray: Number.isFinite(value) ? undefined : '2 3'
    });
    marker.setPopupContent(popup(port.name, port.country,
      number(value) + ' calls per day · trailing seven days', comparison(value, data.baseline),
      sourceLink('IMF port data', 'https://portwatch.imf.org/maps/83b1bbc7b3354c5fb1f40673bb8f852e_0')));
    if (!portLayer.hasLayer(marker)) marker.addTo(portLayer);
  }
  const monthKey = layerOn('incident') ? stateDay().slice(0, 7) : '';
  if (mappedMonth !== monthKey) {
    mappedMonth = monthKey;
    incidentLayer.clearLayers();
    if (monthKey && month) for (const [key, point] of Object.entries(zones)) {
      const tally = month[key];
      if (!tally) continue;
      const label = archive.incidentRegions[key];
      const bubble = L.circleMarker(point, {
        pane: 'tradeEyes', radius: 8 + Math.sqrt(tally) * 2.6,
        color: '#ffc47f', weight: 1.4, fillColor: '#eb9e56', fillOpacity: .32
      });
      bubble.bindTooltip(tally + '', { permanent: true, direction: 'center', className: 'incident-label' });
      bubble.bindPopup(popup(label, tally + ' IMO highlights in ' + monthName(stateDay()) + ' 2026',
        'Grouped by waterway for the full calendar month.',
        sourceLink('IMO source list', archive.sources.imo.url)));
      bubble.addTo(incidentLayer);
    }
  }
  const transit = series.totalAvg[state.day];
  mapTips.setPopupContent(popup('Strait of Hormuz', number(transit) + ' transit calls per day · trailing seven days',
    comparison(transit, series.totalBase), sourceLink('IMF chokepoint data', archive.sources.portwatch.url)));
  const key = [shipping, layerOn('ports'), layerOn('incident'), aviation].join(':');
  if (key !== legendPhase) {
    legendPhase = key;
    const legend = E('mapLegend');
    legend.replaceChildren(keyLabel('Transit reference', 'transit-key'));
    if (shipping) legend.append(shipKey('tanker', 'Tanker'), shipKey('commercial', 'Other commercial'));
    if (layerOn('ports')) legend.append(keyLabel('Port calls', 'port-key'));
    if (layerOn('incident')) legend.append(keyLabel('Monthly IMO highlights', 'incident-key'));
    if (aviation) legend.append(keyLabel('EASA bulletin context', 'aviation-key'));
  }
}
function keyLabel(label, className, swatch) {
  const row = document.createElement('span');
  const dot = document.createElement('i');
  dot.className = className;
  if (swatch) dot.style.background = swatch;
  row.append(dot, document.createTextNode(label));
  return row;
}
function selectPort(id) {
  state.port = id;
  E('portCompare').checked = false;
  setChart('ports');
  renderPortList();
  renderMap(archive.incidents[stateDay().slice(0, 7)]);
}
function renderMetrics(month) {
  const day = stateDay();
  const transit = series.totalAvg[state.day], tanker = series.tankerAvg[state.day];
  E('transitValue').textContent = number(transit);
  E('transitDelta').textContent = comparison(transit, series.totalBase);
  E('tankerValue').textContent = number(tanker);
  E('tankerDelta').textContent = comparison(tanker, series.tankerBase);
  E('brentValue').textContent = money(archive.brent[day]);
  E('brentNote').textContent = day in archive.brent ? 'EIA · selected observation day' : 'No published price for this date';
  E('incidentValue').textContent = month ? number(Object.values(month).reduce((sum, n) => sum + n, 0)) : '—';
  E('incidentUnit').textContent = month ? ' / ' + monthName(day) : '';
}
function renderContext() {
  const date = stateDay();
  const lastEvent = archive.events[prefix(archive.events, date, item => item.day) - 1];
  E('phaseLabel').textContent = date <= archive.baselineEnd ? 'Baseline' : date < '2026-06-23' ?
    'Initial disruption' : date < '2026-07-08' ? 'Evacuation period' : 'Prolonged disruption';
  const shownDate = E('inspectorDate');
  shownDate.dateTime = date;
  shownDate.textContent = displayFullDay(date);
  const host = E('dayContext');
  host.replaceChildren();
  if (!lastEvent) {
    host.append(paragraph('The 58 days through February 27 set the comparison baseline.', 'note'));
    return;
  }
  const title = document.createElement('strong');
  title.textContent = lastEvent.title;
  const when = paragraph(displayDay(lastEvent.day).toUpperCase() + ' · ' + archive.sources[lastEvent.source].name, 'event-date');
  host.append(when, title, paragraph(lastEvent.summary, 'note'), sourceLink('Source', lastEvent.url));
  const { evacuation, report } = archive;
  if (date >= evacuation.start && date < '2026-07-08') {
    const tallyThrough = date < evacuation.end ? date : evacuation.end;
    const tally = evacuation.daily.slice(0, datesBetween(evacuation.start, tallyThrough).length)
      .reduce((sum, count) => sum + count, 0);
    const people = date >= evacuation.end ? ' · about ' + number(evacuation.estimatedPeople) + ' seafarers' : '';
    host.append(paragraph(number(tally) + ' vessels assisted through ' + displayDay(tallyThrough) + people, 'response-stat'),
      sourceLink('IMO evacuation tally', evacuation.url));
  }
  if (date >= evacuation.end && date < '2026-07-08') {
    host.append(paragraph('IMO’s archive also describes mine risk and degraded navigation during the evacuation period.', 'note'));
  }
  if (date >= report.issued) {
    host.append(paragraph(number(report.vesselDamage) + ' reports of vessel damage · ' +
      number(report.nearMiss) + ' near misses through ' + displayDay(report.through), 'response-stat'));
  }
}
function makePortList() {
  const host = E('portList');
  for (const port of archive.ports) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'port-row';
    button.dataset.port = port.id;
    const title = document.createElement('span');
    title.textContent = port.name;
    const tally = document.createElement('strong');
    const track = document.createElement('span');
    track.className = 'port-track';
    const bar = document.createElement('i');
    track.append(bar);
    button.append(title, tally, track);
    portRows.set(port.id, { button, tally, bar });
    host.append(button);
  }
}
function renderPortList() {
  const selected = archive.ports.find(port => port.id === state.port);
  const maximum = Math.max(1, ...archive.ports.map(port => portData(port).baseline || 0));
  for (const port of archive.ports) {
    const value = portData(port).average[state.day];
    const { button, tally, bar } = portRows.get(port.id);
    button.ariaPressed = String(state.port === port.id);
    tally.textContent = number(value);
    bar.style.width = (Number.isFinite(value) ? Math.min(1, value / (maximum * 1.2)) * 100 : 0) + '%';
  }
  E('portComparison').textContent = selected.name + ' · ' + comparison(portData(selected).average[state.day], portData(selected).baseline);
}
function renderZoneSummary(month) {
  const host = E('zoneSummary');
  host.replaceChildren();
  if (!month) {
    host.append(paragraph('No IMO highlighted record for this month in the snapshot.', 'note'));
    return;
  }
  const rows = document.createElement('dl');
  for (const [key, label] of Object.entries(archive.incidentRegions)) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = month[key];
    rows.append(dt, dd);
  }
  host.append(rows, paragraph('Full calendar month · selected highlights', 'note'));
}
function setChart(kind) {
  state.chart = kind;
  for (const button of document.querySelectorAll('[data-chart]')) button.ariaPressed = String(button.dataset.chart === kind);
  renderChart();
}
function renderChart() {
  const useAverage = E('rolling').checked;
  const selected = archive.ports.find(port => port.id === state.port);
  const { chart: kind, day } = state;
  let lines, baseline, title, summary, suffix = '';
  if (kind === 'traffic') {
    lines = [
      { label: 'All transits', values: useAverage ? series.totalAvg : series.total, color: color.traffic },
      { label: 'Tankers', values: useAverage ? series.tankerAvg : series.tanker, color: color.tanker }
    ];
    title = 'Traffic through the Strait';
    baseline = series.totalBase;
    summary = 'PortWatch observations · ' + (useAverage ? '7-day mean' : 'daily calls') + ' · baseline before February 28';
  } else if (kind === 'ports' && E('portCompare').checked) {
    lines = archive.ports.map((port, index) => {
      const data = portData(port);
      return { label: port.name, values: useAverage ? data.relativeAverage : data.relativeDaily, color: portColors[index] };
    });
    title = 'Port traffic compared';
    baseline = 100;
    suffix = '%';
    summary = (useAverage ? '7-day mean' : 'Daily calls') + ' as a percentage of each port’s Jan–Feb average';
  } else if (kind === 'ports') {
    const data = portData(selected);
    lines = [
      { label: 'All calls', values: useAverage ? data.average : data.total, color: color.traffic },
      { label: 'Tanker calls', values: useAverage ? data.tankerAvg : data.tanker, color: color.tanker }
    ];
    title = selected.name + ' port calls';
    baseline = data.baseline;
    summary = 'Commercial calls · ' + (useAverage ? '7-day mean' : 'daily counts') + ' · IMF PortWatch';
  } else {
    lines = [{ label: 'Brent', values: series.oil, color: color.oil, dots: true }];
    title = 'Brent spot price';
    summary = 'USD per barrel · published observation days · EIA';
  }
  E('portCompareOption').hidden = kind !== 'ports';
  E('rollingOption').hidden = kind === 'oil';
  E('chartHeading').textContent = title;
  E('chartSummary').textContent = summary;
  E('chartKey').replaceChildren(...lines.map(line => {
    const value = line.values[day];
    const shown = kind === 'oil' ? money(value) : number(value) + (Number.isFinite(value) ? suffix : '');
    return keyLabel(line.label + ' ' + shown, 'series-key', line.color);
  }));
  if (Number.isFinite(baseline)) E('chartKey').append(keyLabel('Baseline', 'baseline-key'));
  const totalDays = days.length - 1;
  const restricted = E('chartWindow').value === 'focus';
  const start = restricted ? Math.max(0, Math.min(totalDays - 59, day - 29)) : 0;
  const end = restricted ? Math.min(totalDays, start + 59) : totalDays;
  chart.set({ days, selected: day, start, end, series: lines, baseline, suffix,
    markers: archive.events.map(record => ({ index: days.indexOf(record.day) })) });
}
function renderDay() {
  const date = stateDay();
  const month = archive.incidents[date.slice(0, 7)];
  E('dayInput').value = state.day;
  E('dayInput').setAttribute('aria-valuetext', displayFullDay(date));
  E('dateReadout').textContent = displayFullDay(date);
  renderMetrics(month);
  renderContext();
  renderPortList();
  renderZoneSummary(month);
  renderMap(month);
  renderChart();
}
function prepareSeries() {
  const baselineDays = days.filter(day => day <= archive.baselineEnd).length;
  const total = days.map(day => archive.transits[day]?.[0] ?? null);
  const tanker = days.map(day => archive.transits[day]?.[1] ?? null);
  series = {
    total, tanker, totalAvg: rolling(total), tankerAvg: rolling(tanker),
    totalBase: mean(total.slice(0, baselineDays)), tankerBase: mean(tanker.slice(0, baselineDays)),
    oil: days.map(day => archive.brent[day] ?? null)
  };
  portSeries = new Map(archive.ports.map(port => {
    const totals = days.map(day => port.activity[day]?.[0] ?? null);
    const tankers = days.map(day => port.activity[day]?.[1] ?? null);
    const baseline = mean(totals.slice(0, baselineDays));
    const average = rolling(totals);
    const relative = values => values.map(value => Number.isFinite(value) && baseline > 0 ? value / baseline * 100 : null);
    return [port.id, { total: totals, tanker: tankers, average, tankerAvg: rolling(tankers), baseline,
      relativeAverage: relative(average), relativeDaily: relative(totals) }];
  }));
}
function renderSources() {
  for (const record of Object.values(archive.sources)) {
    const block = document.createElement('section');
    const title = document.createElement('h3');
    title.append(sourceLink(record.name, record.url));
    const meta = paragraph(record.type, 'source-type');
    block.append(meta, title, paragraph(record.limit), paragraph(record.reuse, 'note'));
    if (record.method) block.append(sourceLink('Methodology', record.method));
    if (record.terms) block.append(sourceLink('Reuse terms', record.terms));
    E('sourceList').append(block);
  }
  E('snapshotDate').textContent = 'Data retrieved ' + displayFullDay(archive.retrieved.slice(0, 10)) + ' UTC.';
}
function renderEvents() {
  for (const record of archive.events) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.eventDay = record.day;
    const stamp = document.createElement('time');
    stamp.dateTime = record.day;
    stamp.textContent = displayDay(record.day);
    const title = document.createElement('span');
    title.textContent = record.title;
    button.append(stamp, title);
    li.append(button);
    E('eventList').append(li);
  }
}
function wireControls() {
  E('sourcesButton').addEventListener('click', () => E('sourceDialog').showModal());
  E('playButton').addEventListener('click', controller.toggleReplay);
  E('dayInput').addEventListener('input', event => controller.seek(Number(event.target.value)));
  E('replaySpeed').addEventListener('change', event => controller.speed(event.target.value));
  E('regionView').addEventListener('click', () => view('region'));
  E('straitView').addEventListener('click', () => view('strait'));
  E('chartWindow').addEventListener('change', renderChart);
  E('rolling').addEventListener('change', renderChart);
  E('portCompare').addEventListener('change', renderChart);
  for (const input of layerToggles) input.addEventListener('change', () => renderMap(archive.incidents[stateDay().slice(0, 7)]));
  for (const button of document.querySelectorAll('[data-chart]')) button.addEventListener('click', () => setChart(button.dataset.chart));
  E('portList').addEventListener('click', event => {
    const row = event.target.closest('[data-port]');
    if (row) selectPort(row.dataset.port);
  });
  E('eventList').addEventListener('click', event => {
    const choice = event.target.closest('[data-event-day]');
    if (choice) {
      controller.seek(days.indexOf(choice.dataset.eventDay));
      E('dayInput').focus({ preventScroll: true });
      E('timeline').scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) controller.stop(); });
}
async function main() {
  const [data, geography] = await Promise.all([load('/data/snapshot.json'), load('/data/gulf.geojson')]);
  archive = data;
  days = datesBetween(data.start, data.end);
  state.day = days.indexOf(data.defaultDay);
  state.port = data.ports[0].id;
  prepareSeries();
  initMap(geography);
  chart = makeChart(E('trendChart'), day => controller.seek(day));
  controller = playback({
    finalDay: days.length - 1, initialDay: state.day,
    onDay: index => { state.day = index; renderDay(); },
    onPosition: day => shipTraffic.seek(day),
    onPlaying: playing => {
      const play = E('playButton');
      play.ariaPressed = String(playing);
      play.ariaLabel = playing ? 'Pause replay' : 'Play replay';
      play.title = play.ariaLabel;
      play.firstElementChild.textContent = playing ? 'Ⅱ' : '▶';
      E('dateReadout').setAttribute('aria-live', playing ? 'off' : 'polite');
    }
  });
  E('dayInput').max = days.length - 1;
  E('dayInput').disabled = false;
  E('playButton').disabled = false;
  renderSources();
  renderEvents();
  makePortList();
  wireControls();
  renderDay();
}
main().catch(error => {
  console.error(error);
  E('loadError').textContent = 'The historical archive could not load. Reload this page to try again.';
  E('loadError').hidden = false;
});
