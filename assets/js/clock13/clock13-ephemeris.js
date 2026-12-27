/**
 * clock13-ephemeris.js
 * Where the sun, moon and planets are, worked out locally.
 * No DOM access and no network: a Date in, degrees out.
 *
 * The clock needs this for two things the astrology API can't give it:
 *   - how far north or south each body is, which decides when it rises and sets
 *   - positions to fall back on when the API is unavailable
 *
 * Planets: JPL's approximate elements (Standish, valid 1800 to 2050).
 * Moon: the largest terms of Meeus, "Astronomical Algorithms", chapter 47.
 * Against Astropy: sun and planets within 0.07°, moon within 0.05°.
 * (Pluto uses the same JPL elements but hasn't been checked.)
 */

var ClockEphemeris = (function () {
  'use strict';

  var RAD = Math.PI / 180;
  var MS_PER_DAY = 86400000;
  var J2000_DAYS = 10957.5; // days from the Unix epoch to 2000-01-01 12:00

  function sin(d) { return Math.sin(d * RAD); }
  function cos(d) { return Math.cos(d * RAD); }
  function posMod(n, m) { return ((n % m) + m) % m; }

  // Wrap an angle to -180..180
  function wrap180(d) { return posMod(d + 180, 360) - 180; }

  // Centuries since J2000 (0.0008 days = the clock-to-dynamical-time difference)
  function centuriesSinceJ2000(date) {
    return (date.getTime() / MS_PER_DAY - J2000_DAYS + 0.0008) / 36525;
  }

  // ─── Planets ──────────────────────────────────────────────────────
  // [semi-major axis, eccentricity, inclination, mean longitude, perihelion, node],
  // then how much each one changes per century.
  var ORBITS = {
    earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0,
            0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
    mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593,
              0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
    venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255,
            0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
    mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891,
           0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
    jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909,
              -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
    saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448,
             -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
    uranus: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503,
             -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
    neptune: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574,
              0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
    pluto: [39.48211675, 0.2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684,
            -0.00031596, 0.0000517, 0.00004818, 145.20780515, -0.04062942, -0.01183482]
  };

  function heliocentric(token, T) {
    var o = [];
    for (var k = 0; k < 6; k++) o.push(ORBITS[token][k] + ORBITS[token][k + 6] * T);
    var a = o[0], e = o[1], inc = o[2], node = o[5];
    var meanAnomaly = posMod(o[3] - o[4], 360);

    // Kepler's equation, by Newton's method
    var E = meanAnomaly;
    for (var n = 0; n < 8; n++) {
      E += (meanAnomaly - (E - e / RAD * sin(E))) / (1 - e * cos(E));
    }

    var x = a * (cos(E) - e);
    var y = a * Math.sqrt(1 - e * e) * sin(E);
    var argPerihelion = o[4] - node;
    var u = x * cos(argPerihelion) - y * sin(argPerihelion);
    var v = x * sin(argPerihelion) + y * cos(argPerihelion);
    return [
      u * cos(node) - v * sin(node) * cos(inc),
      u * sin(node) + v * cos(node) * cos(inc),
      v * sin(inc)
    ];
  }

  function toEcliptic(p, T) {
    return {
      lon: posMod(Math.atan2(p[1], p[0]) / RAD + 1.3969713 * T, 360), // precessed to the date
      lat: Math.atan2(p[2], Math.sqrt(p[0] * p[0] + p[1] * p[1])) / RAD
    };
  }

  function planetPosition(token, T) {
    var earth = heliocentric('earth', T);
    if (token === 'sun') return toEcliptic([-earth[0], -earth[1], -earth[2]], T);

    // Where the planet was when the light we see left it
    var p = heliocentric(token, T);
    for (var k = 0; k < 2; k++) {
      var dx = p[0] - earth[0], dy = p[1] - earth[1], dz = p[2] - earth[2];
      p = heliocentric(token, T - Math.sqrt(dx * dx + dy * dy + dz * dz) * 0.0057755 / 36525);
    }
    return toEcliptic([p[0] - earth[0], p[1] - earth[1], p[2] - earth[2]], T);
  }

  // ─── Moon ─────────────────────────────────────────────────────────
  function moonPosition(T) {
    var L = 218.3164477 + 481267.88123421 * T; // mean longitude
    var D = 297.8501921 + 445267.1114034 * T;  // elongation from the sun
    var M = 357.5291092 + 35999.0502909 * T;   // sun's mean anomaly
    var A = 134.9633964 + 477198.8675055 * T; // moon's mean anomaly
    var F = 93.272095 + 483202.0175233 * T;   // distance from its node
    return {
      lon: posMod(L + 6.288774 * sin(A) + 1.274027 * sin(2 * D - A) + 0.658314 * sin(2 * D)
        + 0.213618 * sin(2 * A) - 0.185116 * sin(M) - 0.114332 * sin(2 * F)
        + 0.058793 * sin(2 * D - 2 * A) + 0.057066 * sin(2 * D - M - A)
        + 0.053322 * sin(2 * D + A) + 0.045758 * sin(2 * D - M) - 0.040923 * sin(M - A)
        - 0.03472 * sin(D) - 0.030383 * sin(M + A) + 0.015327 * sin(2 * D - 2 * F)
        - 0.012528 * sin(A + 2 * F) + 0.01098 * sin(A - 2 * F) + 0.010675 * sin(4 * D - A)
        + 0.010034 * sin(3 * A), 360),
      lat: 5.128122 * sin(F) + 0.280602 * sin(A + F) + 0.277693 * sin(A - F)
        + 0.173237 * sin(2 * D - F) + 0.055413 * sin(2 * D - A + F)
        + 0.046271 * sin(2 * D - A - F) + 0.032573 * sin(2 * D + F) + 0.017198 * sin(2 * A + F)
    };
  }

  /**
   * Position of a body as seen from Earth.
   * Returns { lon, lat }: ecliptic longitude and latitude in degrees.
   */
  function position(token, date) {
    var T = centuriesSinceJ2000(date);
    return token === 'moon' ? moonPosition(T) : planetPosition(token, T);
  }

  function isRetrograde(token, date) {
    if (token === 'sun' || token === 'moon') return false;
    var tomorrow = new Date(date.getTime() + MS_PER_DAY);
    return wrap180(position(token, tomorrow).lon - position(token, date).lon) < 0;
  }

  // ─── From the zodiac to the local sky ─────────────────────────────
  /**
   * Hour angle and declination, in degrees, of a point on the sky.
   * Hour angle: 0 = at its highest, negative = still climbing, positive = sinking.
   */
  function localPosition(lon, lat, date, longitude) {
    var tilt = 23.43928 - 0.0130042 * centuriesSinceJ2000(date);
    var ra = Math.atan2(sin(lon) * cos(tilt) - Math.tan(lat * RAD) * sin(tilt), cos(lon)) / RAD;
    var dec = Math.asin(sin(lat) * cos(tilt) + cos(lat) * sin(tilt) * sin(lon)) / RAD;
    var siderealTime = 280.46061837 + 360.98564736629 * (date.getTime() / MS_PER_DAY - J2000_DAYS) + longitude;
    return { hourAngle: wrap180(siderealTime - ra), declination: dec };
  }

  /**
   * Hour angle at which something with this declination rises or sets.
   * 90 = up for 12 hours; more = up for longer.
   * altitude: where its centre is at that moment (see ClockConfig.RISE_ALTITUDE).
   */
  function halfArc(declination, altitude, latitude) {
    var c = (sin(altitude) - sin(latitude) * sin(declination)) / (cos(latitude) * cos(declination));
    return Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
  }

  return {
    position: position,
    isRetrograde: isRetrograde,
    localPosition: localPosition,
    halfArc: halfArc,
    wrap180: wrap180
  };
})();
