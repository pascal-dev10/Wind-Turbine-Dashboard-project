
// --- Turbine Factory ---

function createTurbine(id,name) {
  const state = {
    id,
    name,
    running: false,
    fault: false,
    windSpeed: 0,
    power: 0,
    battery: parseFloat((50 +(Math.random() * 20). toFixed(1))),
    rpm: 0,
    temperature: 22,
    voltage: 48.0,
    status: "STOPPED"
  };

  function update() {
    if(state.fault) return;

    if (state.running) {
      const delta = (Math.random() - 0.48) * 1.2;
      state.windSpeed =Math.max(2, Math.min(18, parseFloat(((state.windSpeed || 7) + delta).toFixed(2))));

      // Realistic power curve for 48V -1.2kW turbine

      const cutIn = 3.0, rated = 12.0, cutOut = 16.0;
      if (state.windSpeed < cutIn) {
        state.power = 0;
      } else if (state.windSpeed <= rated) {
        state.power = parseFloat((Math.pow((state.windSpeed - cutIn) / (rated - cutIn), 3) * 1.2).toFixed(3));
      } else if (state.windSpeed <= cutOut) {
        state.power = 1.2;
      } else {
        state.fault = true;
        state.status = "FAULT";
        state.power = 0;
        return;
      }

      state.rpm = parseFloat((state.windSpeed * 11.5 + Math.random() * 5).toFixed(1));
      state.temperature = parseFloat((22 + state.power * 15 + Math.random() * 2).toFixed(1));
      state.voltage = parseFloat((48.0 + state.power*0.4 + Math.random() - 0.5 * 0.3).toFixed(2));
      state.battery = Math.min(100, parseFloat((state.battery + state.power * 0.05).toFixed(1)));
      state.status = "RUNNING";

      if (Math.random() < 0.015) {
        state.fault = true;
        state.status = "FAULT";
        state.power = 0;
        state.rpm = 0;
      }
      } else {
        state.windSpeed = parseFloat((Math.random() * 3 + 1).toFixed(2));
        state.power = 0;
        state.rpm = 0;
        state.temperature = parseFloat((22 + Math.random()).toFixed(1));
        state.voltage = 48.0;
        state.status = "STOPPED";
      }
    }

    setInterval(update, 1000);

    return {
      id,
      name,
      getData: () => ({ ...state }),
      start: () => { if (!state.fault) { state.running = true; state.windSpeed = state.windSpeed || 6; } },
      stop: () => { state.running = false; },
      resetFault: () => {
        state.fault = false;
        state.power =0;
        state.rpm = 0;
        state.status = state.running ? "RUNNING" : "STOPPED";
      }
    };
  }

  module.exports = {
    T1: createTurbine("T1", "Turbine Alpha"),
    T2: createTurbine("T2", "Turbine Beta")
  };
