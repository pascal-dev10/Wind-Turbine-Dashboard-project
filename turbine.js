
// --- Turbine Factory ---

const RAMP_TICKS = 15;

/* Victron SmartShunt ±0.4% measurement noise */
function shuntNoise(v) {
  return parseFloat((v * (1 + (Math.random() - 0.5) * 0.008)).toFixed(2));
}

/* Munster coastal ambient temperature — 18°C overnight, peaks ~26°C at 2pm */
function ambientTemp() {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  return parseFloat((18 + 8 * Math.max(0, Math.sin((h - 6) / 24 * 2 * Math.PI))).toFixed(1));
}

/* Shared 48V battery bank — 420 Ah × 53V actual = 22.26 kWh (48V nominal).
   Starts at actual reading of 67.5%.
   Charges from combined turbine output only — no EV drain assumption. */
const sharedBattery = {
  pct: 67.5,
  capacityKwh: 22.26,
  update(combinedPowerKw) {
    const delta = combinedPowerKw / 22.26 / 3600 * 100;
    this.pct = parseFloat(Math.min(100, Math.max(0, this.pct + delta)).toFixed(3));
  }
};

function createTurbine(id, name, spec) {
  const state = {
    id,
    name,
    running: false,
    fault: false,
    windSpeed: 0,
    power: 0,
    battery: sharedBattery.pct,
    rpm: 0,
    temperature: 22,
    voltage: 48.0,
    status: "STOPPED",
    windDirection: parseFloat((Math.random() * 360).toFixed(1)),
    vibration: 0,
    efficiency: 0,
    faultCount: 0,
    uptime: 0,
    rampTicks: 0,
  };

  let realWindSpeed = 5.0;
  let gustActive    = false;
  let gustRemaining = 0;
  let gustMagnitude = 0;

  function setRealWind(speed) {
    realWindSpeed = speed;
    if (!state.running && !state.fault) {
      state.windSpeed = parseFloat((speed + (Math.random() - 0.5) * 0.3).toFixed(2));
    }
  }

  function calcPower(ws) {
    if (ws < spec.cutIn) return 0;
    if (ws <= spec.rated) {
      return parseFloat(
        (Math.pow((ws - spec.cutIn) / (spec.rated - spec.cutIn), 3) * spec.ratedPower).toFixed(4)
      );
    }
    if (ws <= spec.cutOut) return spec.maxPower;
    return -1; // over cutout — trigger fault
  }

  function update() {
    if (state.fault) return;

    if (state.running) {

      /* --- Gust events --- */
      if (!gustActive && Math.random() < 0.002) {
        gustActive    = true;
        gustRemaining = Math.floor(Math.random() * 20) + 5;
        gustMagnitude = Math.random() * 3 + 1;
      }
      if (gustActive) {
        gustRemaining--;
        if (gustRemaining <= 0) { gustActive = false; gustMagnitude = 0; }
      }

      /* Ornstein-Uhlenbeck wind model */
      const turbulence = (Math.random() - 0.5) * 0.7;
      const meanRevert = (realWindSpeed - state.windSpeed) * 0.35;
      const gustBoost  = gustActive ? gustMagnitude * 0.1 : 0;
      state.windSpeed = Math.max(
        0,
        Math.min(
          spec.cutOut * 0.92,
          parseFloat((state.windSpeed + meanRevert + turbulence + gustBoost).toFixed(2))
        )
      );

      const p = calcPower(state.windSpeed);
      if (p === -1) {
        state.fault   = true;
        state.status  = "FAULT";
        state.power   = 0;
        state.rpm     = 0;
        state.faultCount++;
        return;
      }

      /* Cut-in ramp-up — 15 ticks from rest to full power */
      state.rampTicks = Math.min(RAMP_TICKS, state.rampTicks + 1);
      const rampFactor = state.rampTicks / RAMP_TICKS;

      state.power = parseFloat((p * rampFactor).toFixed(4));

      state.rpm = parseFloat(
        (Math.min(spec.maxRPM, spec.maxRPM * (state.windSpeed / spec.rated) + Math.random() * 5) * rampFactor).toFixed(1)
      );

      state.temperature = parseFloat(
        (ambientTemp() + state.power * 10 + Math.random() * 2).toFixed(1)
      );

      const rawVoltage = 48.0 + state.power * 0.35 + (Math.random() - 0.5) * 0.3;
      state.voltage = shuntNoise(rawVoltage);

      state.battery = sharedBattery.pct;

      state.vibration = parseFloat(
        (state.rpm * 0.009 + Math.random() * 0.15).toFixed(2)
      );

      state.efficiency = state.power > 0
        ? parseFloat(((state.power / spec.maxPower) * 100).toFixed(1))
        : 0;

      state.windDirection = parseFloat(
        ((state.windDirection + (Math.random() - 0.5) * 3 + 360) % 360).toFixed(1)
      );

      state.uptime++;
      state.status = "RUNNING";

    } else {
      /* Stopped state — slower mean reversion, ambient readings */
      const turbulence = (Math.random() - 0.5) * 0.5;
      const meanRevert = (realWindSpeed - state.windSpeed) * 0.08;
      state.windSpeed = Math.max(
        0,
        parseFloat((state.windSpeed + meanRevert + turbulence).toFixed(2))
      );

      state.power       = 0;
      state.rpm         = 0;
      state.rampTicks   = 0;
      state.temperature = parseFloat((ambientTemp() + Math.random()).toFixed(1));
      state.voltage     = shuntNoise(48.0);
      state.vibration   = 0;
      state.efficiency  = 0;

      state.battery = sharedBattery.pct;

      state.status = "STOPPED";
    }
  }

  setInterval(update, 1000);

  return {
    id,
    name,
    spec,
    getData: () => ({ ...state }),
    setRealWind,
    start: () => {
      if (!state.fault) {
        state.running   = true;
        state.rampTicks = 0;
        state.windSpeed = realWindSpeed;
      }
    },
    stop: () => {
      state.running   = false;
      state.rampTicks = 0;
    },
    resetFault: () => {
      state.fault      = false;
      state.running    = false;
      state.power      = 0;
      state.rpm        = 0;
      state.vibration  = 0;
      state.efficiency = 0;
      state.windSpeed  = 0;
      state.rampTicks  = 0;
      state.status     = "STOPPED";
    }
  };
}

// --- Create Both Turbines With Real Specs --- //

/*
T1 - Nature Power 2000W Horizontal Axis Wind Turbine
- Rated power: 1kW at 12.5m/s
- Max power: 2kW at 20m/s
- Cut-in: 3m/s
- Cut-out: 20m/s
- Voltage: 48V DC
*/
const T1 = createTurbine("T1", "Nature Power - Horizontal Axis", {
  cutIn: 3.0,
  rated: 12.5,
  cutOut: 20.0,
  ratedPower: 1.0,
  maxPower: 2.0,
  maxRPM: 1000,
});

/*
  T2 — Vertical Axis Wind Turbine (manufacturer TBC per design brief)
  Source: Design brief section 5.1
  - Rated power: 2kW at 10 m/s
  - Max power:   2kW
  - Cut-in:      3 m/s (start wind 2 m/s)
  - Cut-out:     40 m/s (max safe)
  - Voltage:     48V DC
  - Controller:  External MPPT (Meteor brand)

  Wake effect: when T1 is upwind (wind direction 180-270°), T2 sees 15% less wind.
*/
const T2raw = createTurbine("T2", "Vertical Axis - Meteor MPPT", {
  cutIn: 3.0,
  rated: 10.0,
  cutOut: 40.0,
  ratedPower: 2.0,
  maxPower: 2.0,
  maxRPM: 500,
});

const T2 = Object.assign({}, T2raw, {
  setRealWind: (speed) => {
    const t1Data = T1.getData();
    const wd = t1Data.windDirection;
    const inWakeSector = wd >= 180 && wd <= 270;
    const wakeReduction = inWakeSector ? 0.85 : 1.0;
    T2raw.setRealWind(speed * wakeReduction);
  }
});

module.exports = { T1, T2, sharedBattery };
