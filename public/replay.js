// Calendar playback and event lookup adapted from the Boise Fire Archive timeline.
export const dayMillis = 86_400_000;
const date = iso => new Date(iso + 'T00:00:00Z');

export const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const fullDay = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const displayDay = iso => shortDay.format(date(iso));
export const displayFullDay = iso => fullDay.format(date(iso));
export const datesBetween = (a, b) => Array.from({ length: (date(b) - date(a)) / dayMillis + 1 },
  (_, index) => new Date(date(a).getTime() + index * dayMillis).toISOString().slice(0, 10));

export function prefix(records, value, key) {
  let a = 0;
  let b = records.length;
  while (a < b) {
    const middle = Math.floor((a + b) / 2);
    if (key(records[middle]) <= value) a = middle + 1;
    else b = middle;
  }
  return a;
}

export const mean = values => values.length && values.every(Number.isFinite) ?
  values.reduce((total, value) => total + value, 0) / values.length : null;

export function rolling(values, window = 7) {
  return values.map((_, index) => index < window - 1 ? null : mean(values.slice(index - window + 1, index + 1)));
}

export function playback({ finalDay, initialDay, onDay, onPlaying, onPosition }) {
  let position = initialDay;
  let selected = initialDay;
  let previousFrame;
  let animation;
  let playing = false;
  let rate = 2;
  let seasonStarted = false;

  function stop() {
    if (animation !== undefined) cancelAnimationFrame(animation);
    animation = undefined;
    previousFrame = undefined;
    if (playing) {
      playing = false;
      onPlaying(false);
    }
  }
  function setDay(day) {
    position = Math.max(0, Math.min(finalDay, day));
    const next = Math.floor(position);
    if (next !== selected) {
      selected = next;
      onDay(next);
    }
    onPosition?.(position);
  }
  function advanceReplay(frame) {
    const elapsed = previousFrame === undefined ? 0 : (frame - previousFrame) / 1000;
    previousFrame = frame;
    setDay(position + elapsed * (rate === 'season' ? finalDay / 90 : rate));
    if (position >= finalDay) stop();
    else animation = requestAnimationFrame(advanceReplay);
  }
  return {
    stop,
    seek(day) { stop(); setDay(day); },
    speed(value) {
      if (value === 'season') {
        stop();
        seasonStarted = false;
        rate = value;
      } else rate = Number(value);
      previousFrame = undefined;
    },
    toggleReplay() {
      if (playing) return stop();
      if (position >= finalDay || (rate === 'season' && !seasonStarted)) setDay(0);
      if (rate === 'season') seasonStarted = true;
      playing = true;
      onPlaying(true);
      animation = requestAnimationFrame(advanceReplay);
    }
  };
}
