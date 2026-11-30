import { displayDay } from './replay.js';

const font = '12px ui-monospace, SFMono-Regular, Consolas, monospace';
const labels = { grid: '#294052', muted: '#9ab1ba', cursor: '#f1c26f', baseline: '#b8cad0' };

function step(maximum) {
  const raw = Math.max(1, maximum / 4);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find(tick => tick * magnitude >= raw) || 10) * magnitude;
}

export function makeChart(canvas, onSeek) {
  const ctx = canvas.getContext('2d');
  let state;
  let bounds;
  let hover = null;
  let frame;
  const tooltip = document.getElementById('chartTooltip');

  function requestDraw() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }

  function draw() {
    if (!state) return;
    const { days, start, end, selected, series, baseline, markers, suffix } = state;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bounds = { left: w < 500 && !suffix ? 37 : 48, right: w - 18, top: 16, bottom: h - 29 };
    const { left, right, top, bottom } = bounds;
    const max = Math.max(1, ...(Number.isFinite(baseline) ? [baseline] : []),
      ...series.flatMap(line => line.values.slice(start, end + 1).filter(Number.isFinite)));
    const stride = step(max);
    const ceiling = Math.ceil(max / stride) * stride;
    const x = index => left + (index - start) / Math.max(1, end - start) * (right - left);
    const y = n => bottom - (bottom - top) * n / ceiling;
    ctx.font = font;
    ctx.textBaseline = 'middle';

    for (let tick = 0; tick <= ceiling; tick += stride) {
      ctx.strokeStyle = labels.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y(tick));
      ctx.lineTo(right, y(tick));
      ctx.stroke();
      ctx.fillStyle = labels.muted;
      ctx.textAlign = 'right';
      ctx.fillText(tick.toLocaleString('en-US', { maximumFractionDigits: 1 }) + suffix, left - 9, y(tick));
    }
    ctx.textAlign = 'center';
    const ticks = w < 520 ? 4 : 8;
    for (let i = 0; i <= ticks; i++) {
      const day = Math.round(start + i * (end - start) / ticks);
      ctx.fillText(displayDay(days[day]).toUpperCase(), Math.max(left + 7, Math.min(right - 12, x(day))), bottom + 16);
    }
    if (Number.isFinite(baseline)) {
      ctx.strokeStyle = labels.baseline;
      ctx.globalAlpha = .64;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(left, y(baseline));
      ctx.lineTo(right, y(baseline));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    for (const marker of markers) {
      if (marker.index < start || marker.index > end) continue;
      ctx.strokeStyle = '#654f33';
      ctx.beginPath();
      ctx.moveTo(x(marker.index), bottom);
      ctx.lineTo(x(marker.index), top);
      ctx.stroke();
      ctx.fillStyle = '#b88a4e';
      ctx.fillRect(x(marker.index) - 1, top, 3, 6);
    }

    for (const line of series) {
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let connected = false;
      for (let i = start; i <= end; i++) {
        const value = line.values[i];
        if (!Number.isFinite(value)) {
          connected = false;
          continue;
        }
        if (connected) ctx.lineTo(x(i), y(value));
        else ctx.moveTo(x(i), y(value));
        connected = true;
      }
      ctx.stroke();
      if (line.dots) {
        ctx.fillStyle = line.color;
        ctx.beginPath();
        for (let i = start; i <= end; i++) {
          if (!Number.isFinite(line.values[i])) continue;
          const px = x(i), py = y(line.values[i]);
          ctx.moveTo(px + 1.65, py);
          ctx.arc(px, py, 1.65, 0, 2 * Math.PI);
        }
        ctx.fill();
      }
    }

    function cursor(day, color) {
      if (!Number.isFinite(day) || day < start || day > end) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x(day), top);
      ctx.lineTo(x(day), bottom);
      ctx.stroke();
      for (const line of series) {
        const value = line.values[day];
        if (!Number.isFinite(value)) continue;
        ctx.fillStyle = line.color;
        ctx.beginPath();
        ctx.arc(x(day), y(value), 3.2, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    cursor(selected, labels.cursor);
    if (hover !== selected) cursor(hover, labels.muted);

    if (hover !== null && hover >= start && hover <= end) {
      tooltip.textContent = displayDay(days[hover]) + ' · ' + series.map(line =>
        line.label + ' ' + (Number.isFinite(line.values[hover]) ?
          line.values[hover].toLocaleString('en-US', { maximumFractionDigits: 1 }) + suffix : 'no observation')).join(' · ');
      tooltip.hidden = false;
      tooltip.style.left = Math.max(0, Math.min(w - tooltip.offsetWidth - 6, x(hover) + 10)) + 'px';
    } else {
      tooltip.hidden = true;
    }
  }

  function hit(event) {
    if (!state || !bounds) return null;
    const rect = canvas.getBoundingClientRect();
    const ratio = (event.clientX - rect.left - bounds.left) / (bounds.right - bounds.left);
    return Math.round(state.start + Math.max(0, Math.min(1, ratio)) * (state.end - state.start));
  }

  canvas.addEventListener('pointermove', event => {
    const next = hit(event);
    if (hover === next) return;
    hover = next;
    requestDraw();
  });
  canvas.addEventListener('pointerleave', () => { hover = null; requestDraw(); });
  canvas.addEventListener('click', event => { const day = hit(event); if (day !== null) onSeek(day); });
  canvas.addEventListener('keydown', event => {
    if (!state || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const target = event.key === 'Home' ? state.start : event.key === 'End' ? state.end :
      state.selected + (event.key === 'ArrowLeft' ? -1 : 1);
    onSeek(Math.max(0, Math.min(state.days.length - 1, target)));
  });
  new ResizeObserver(requestDraw).observe(canvas);
  return { set(next) { state = next; requestDraw(); } };
}
