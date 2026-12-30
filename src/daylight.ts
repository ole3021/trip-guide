type Site = {
  latitude: number;
  longitude: number;
  utcOffsetMinutes: number;
  start: string;
  end?: string | undefined;
};

const degree = Math.PI / 180;
const dayMs = 86400000;
const epoch = Date.UTC(2000, 0, 1, 12);
// Apparent upper limb at the horizon and the geometric limit of civil twilight.
// https://aa.usno.navy.mil/faq/RST_defs
const thresholds = [
  { level: Math.sin((-50 / 60) * degree), up: "sunrise", down: "sunset" },
  { level: Math.sin(-6 * degree), up: "dawn", down: "dusk" },
] as const;
const events = ["dawn", "sunrise", "sunset", "dusk"] as const;
type SolarEvent = (typeof events)[number];
type MinuteRange = { earliest: number; latest: number };

function date(value: string) {
  const ms = Date.parse(value);
  if (
    !/^(?:18|19|20|21)\d\d-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(ms) ||
    new Date(ms).toISOString().slice(0, 10) !== value
  )
    throw new RangeError("Expected a valid local date YYYY-MM-DD in 1800–2199");
  return ms;
}

// Solar coordinates and equation of time from https://aa.usno.navy.mil/faq/sun_approx
// Hour angle and altitude from https://gml.noaa.gov/grad/solcalc/solareqns.PDF
function solarPosition(daysSinceJ2000: number, utcMinutes: number, lat: number, lon: number) {
  const d = daysSinceJ2000 + utcMinutes / 1440;
  const anomaly = (357.529 + 0.98560028 * d) * degree;
  const mean = (280.459 + 0.98564736 * d) * degree;
  const ecliptic = mean + (1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * degree;
  const tilt = (23.439 - 0.00000036 * d) * degree;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
  const angle = (utcMinutes / 4 - 180 + lon) * degree + (mean - ra);
  const sineAltitude =
    Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(angle);
  return { angle, sineAltitude };
}

/**
 * Outward-rounded minutes from local midnight over every date in [start, end].
 * East is positive. Split ranges at any UTC offset changes. A missing or
 * ambiguous crossing on any day (including grazing polar events or a dawn
 * or dusk from an adjacent solar day) gives null.
 * This estimates a level horizon at sea level. Weather, terrain, obstructions,
 * and access rules must be checked separately before planning an activity.
 */
export function daylight({ latitude, longitude, utcOffsetMinutes, start, end = start }: Site) {
  const first = date(start);
  const last = date(end);
  if (last < first || last - first >= 366 * dayMs)
    throw new RangeError("Expected a range of 1–366 consecutive dates");
  if (
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180 ||
    !Number.isInteger(utcOffsetMinutes) ||
    utcOffsetMinutes < -720 ||
    utcOffsetMinutes > 840
  )
    throw new RangeError("Invalid coordinates or fixed UTC offset");

  const initial = () => ({ earliest: 1440, latest: 0 });
  const ranges: Record<SolarEvent, MinuteRange | null> = {
    dawn: initial(),
    sunrise: initial(),
    sunset: initial(),
    dusk: initial(),
  };
  const lat = latitude * degree;
  for (let ms = first; ms <= last; ms += dayMs) {
    const found: Partial<Record<SolarEvent, number | null>> = {};
    const position = (minute: number) =>
      solarPosition((ms - epoch) / dayMs, minute - utcOffsetMinutes, lat, longitude);
    const altitude = (minute: number) => position(minute).sineAltitude;
    // The day's rising and setting events bracket its solar noon. A sunset
    // just after midnight belongs to the previous evening, and a dawn just
    // before midnight to the following morning. Unwrap the hour angle at
    // local noon, then refine the meridian crossing at 4 minutes per degree.
    let noon = 720;
    for (let i = 0; i < 2; i++) {
      const { angle } = position(noon);
      noon -= (Math.atan2(Math.sin(angle), Math.cos(angle)) / degree) * 4;
    }
    // Search the actual local day, including times on either side of UTC midnight.
    let previous = altitude(0);
    for (let minute = 15; minute <= 1440; minute += 15) {
      const current = altitude(minute);
      for (const { level: limit, up, down } of thresholds) {
        if (previous < limit === current < limit) continue;
        const rising = previous < limit;
        let low = minute - 15;
        let high = minute;
        while (high - low > 1) {
          const middle = Math.floor((low + high) / 2);
          if (altitude(middle) < limit === rising) low = middle;
          else high = middle;
        }
        const event = rising ? up : down;
        const sameDay = noon >= 0 && noon < 1440 && (rising ? high <= noon : low >= noon);
        found[event] = event in found || !sameDay ? null : low;
      }
      previous = current;
    }
    for (const event of events) {
      const minute = found[event];
      const window = ranges[event];
      if (minute == null) ranges[event] = null;
      else if (window) {
        window.earliest = Math.min(window.earliest, minute);
        window.latest = Math.max(window.latest, minute + 1);
      }
    }
  }
  return ranges;
}
