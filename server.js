process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const { WebSocketServer } = require('ws');
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const turbines = require("./turbine");

const app = express();
const PORT = 3000;
const WS_PORT = 3001;
const LOG_FILE = path.join(__dirname, "scada_log.csv");

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// --- Init CSV log file ---
if (!fs.existsSync(LOG_FILE)) {
  fs.writeFileSync(LOG_FILE, "timestamp,turbine_id,turbine_name,wind_speed,power_kw,battery_pct,rpm,temperature,voltage,status,wind_dir\n");
}

let currentRealWindSpeed = 5.0;
let lastWindFetch = null;


// Accept real wind posted from browser
app.post("/wind/update", (req, res) => {
  const { windSpeed } = req.body;
  if (typeof windSpeed === 'number' && windSpeed >= 0) {
    currentRealWindSpeed = windSpeed;
    lastWindFetch = new Date().toISOString();
    turbines.T1.setRealWind(windSpeed);
    turbines.T2.setRealWind(windSpeed);
    console.log(`🌬️ Real wind updated: ${windSpeed.toFixed(1)} m/s (from browser fetch)`);
  }
  res.json({ok: true });
});


// --- Data logging (every 10s) ---
setInterval(() => {
  const now = new Date().toISOString();
  ["T1", "T2"].forEach(id => {
    const d = turbines[id].getData();
    const row = `${now},${d.id},${d.name},${d.windSpeed},${d.power},${d.battery},${d.rpm},${d.temperature},${d.voltage},${d.status},${d.windDirection}\n`;
    fs.appendFileSync(LOG_FILE, row);
  });
}, 10000);

// Routes //
app.get("/", (req, res) => res.send("✅ Blue Horizon SCADA - Munster WA"));


// Shared data payload builder -used by  /data route and WebSocket broadcast
function buildDataPayload() {
  const T1 = turbines.T1.getData();
  const T2 = turbines.T2.getData();
  return {
    T1,
    T2,
    system: {
      totalPower: parseFloat((T1.power + T2.power).toFixed(3)),
      avgBattery: parseFloat(turbines.sharedBattery.pct.toFixed(1)),
      batteryKwh: parseFloat((turbines.sharedBattery.pct / 100 * turbines.sharedBattery.capacityKwh).toFixed(2)),
      anyFault: T1.status === "FAULT" || T2.status === "FAULT",
      timestamp: new Date().toISOString(),
      realWindSpeed: currentRealWindSpeed,
      lastWindFetch: lastWindFetch,
      location: "Munster WA (-32.13, 115.78)",
    }
  };
}

// Get all turbines data
app.get("/data", (req, res) => {
  res.json(buildDataPayload());
});

// Get single turbine data
app.get("/data/:id", (req, res) => {
  const t = turbines[req.params.id.toUpperCase()];
  if (!t) return res.status(404).json({ error: "Turbine not found" });
  res.json(t.getData());
});

// wind - current real wind data only //
app.get("/wind", (req, res) => {
  res.json({
    windSpeed: currentRealWindSpeed,
    lastFetch: lastWindFetch,
    location: "Munster WA",
    coordinates: { lat: -32.13, lon: 115.78 }
  });
});

// Start
app.post("/start/:id", (req, res) => {
  const t = turbines[req.params.id.toUpperCase()];
  if(!t) return res.status(404).json({ error: "Turbine not found" });
  t.start();
  res.json({ message: `${req.params.id} started` });
});


app.post("/start", (req, res) => {
  turbines.T1.start();
  turbines.T2.start();
  res.json({ message: "All turbines started"});
});

// Stop
app.post("/stop/:id", (req, res) => {
  const t = turbines[req.params.id.toUpperCase()];
  if (!t) return res.status(404).json({ error: "Turbine not found" });
  t.stop();
  res.json({ message: `${req.params.id} stopped` });
});

app.post("/stop", (req, res) => {
  turbines.T1.stop();
  turbines.T2.stop();
  res.json({ message: "All turbines stopped" });
});

// Reset fault
app.post("/reset/:id", (req, res) => {
  const t = turbines[req.params.id.toUpperCase()];
  if (!t) return res.status(404).json({ error: "Turbine not found" });
  t.resetFault();
  res.json({ message: `${req.params.id} fault reset` });
});

app.post("/reset", (req, res) => {
  turbines.T1.resetFault();
  turbines.T2.resetFault();
  res.json({ message: "All faults reset" });
});

// Download CSV log
app.get("/log", (req, res) => {
  if (!fs.existsSync(LOG_FILE)) return res.status(404).json({ error: "No log yet" });
  res.download(LOG_FILE, "scada_log.csv");
});

app.get("/report", (req, res) =>  {
  const T1 = turbines.T1.getData();
  const T2 = turbines.T2.getData();
  const now = new Date();
  const report = [
    "=== BLUE HORIZON SCADA SESSION REPORT ===",
    `Generated: ${now.toLocaleString('en-AU')}`,
    `Site: South Metro TAFE Munster WA`,
    `Client: GridlessEVs`,
    "",
    "--- TURBINE T1 (Nature Power HAWT) ---",
    `Status: ${T1.status}`,
    `Wind Speed: ${T1.windSpeed} m/s`,
    `Power Output: ${T1.power} kW`,
    `RPM: ${T1.rpm}`,
    `Efficiency: ${T1.efficiency}%`,
    `Voltage: ${T1.voltage} V`,
    `Temperature: ${T1.temperature} °C`,
    `Fault Count: ${T1.faultCount}`,
    `Uptime: ${(T1.uptime / 3600).toFixed(2)} hrs`,
    "",
    "--- TURBINE T2 (VAWT - Meteor MPPT) ---",
    `Status: ${T2.status}`,
    `Wind Speed: ${T2.windSpeed} m/s`,
    `Power Output: ${T2.power} kW`,
    `RPM: ${T2.rpm}`,
    `Efficiency: ${T2.efficiency}%`,
    `Voltage: ${T2.voltage} V`,
    `Temperature: ${T2.temperature} °C`,
    `Fault Count: ${T2.faultCount}`,
    `Uptime: ${(T2.uptime / 3600).toFixed(2)} hrs`,
    "",
    "--- SYSTEM ---",
    `Total Power: ${(T1.power + T2.power).toFixed(3)} kW`,
    `Avg Battery: ${((T1.battery + T2.battery) / 2).toFixed(1)}%`,
    `Real Wind: ${currentRealWindSpeed} m/s (Munster WA)`,
    "======================================",
  ].join("\n");
  res.setHeader('Content-Type', 'text/plain');
  res.setHeader('Content-Disposition', 'attachment; filename="scada_report.txt');
  res.send(report);
});

app.get("/history", (req, res) => {
  if (!fs.existsSync(LOG_FILE)) {
    return res.json({ T1: [], T2: [], message: "No log data yet - run turbine for a while first" });
  }
  try {
    const raw = fs.readFileSync(LOG_FILE, "utf8");
    const lines = raw.trim().split("\n").slice(1);
    const targetDate = req.query.date || new Date().toLocaleDateString("en-CA");
    const windowStart = new Date(targetDate + "T15:00:00+08:00");
    const nextDay = new Date(targetDate);
    nextDay.setDate(nextDay.getDate() + 1);
    const windowEnd = new Date(nextDay.toISOString().slice(0, 10) + "T10:00:00+08:00");
    const result = { T1: [], T2: [] };
    lines.forEach(line => {
      if (!line.trim()) return;
      const [timestamp, id, name, windSpeed, power, battery, rpm, temp, voltage, status, wind_dir] = line.split(",");
      const t = new Date(timestamp);
      if (t < windowStart || t > windowEnd) return;
      const point = {
        time: timestamp, windSpeed: parseFloat(windSpeed) || 0, power: parseFloat(power) || 0,
        battery: parseFloat(battery) || 0, rpm: parseFloat(rpm) || 0,
        temp: parseFloat(temp) || 0, voltage: parseFloat(voltage) || 0, status: (status || "").trim(),
        windDir: parseFloat(wind_dir) || 0,
      };
      if (id === "T1") result.T1.push(point);
      if (id === "T2") result.T2.push(point);
    });
    res.json({
      window: { start: windowStart.toISOString(), end: windowEnd.toISOString() },
      date: targetDate, T1: result.T1, T2: result.T2,
      totalPoints: result.T1.length + result.T2.length,
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to read log", detail:err.message });
  }
});

/* Daily CSV backup at midnight */
function scheduleDailyBackup() {
  const now = new Date();
  const msUntilMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now;
  setTimeout(() => {
    const date = new Date().toLocaleDateString("en-CA");
    const backupPath = path.join(__dirname, `scada_log_${date}.csv`);
    if (fs.existsSync(LOG_FILE)) {
      fs.copyFileSync(LOG_FILE, backupPath);
      console.log(`📁 Daily backup saved: ${backupPath}`);
    }
    scheduleDailyBackup(); // reschedule for next midnight
  }, msUntilMidnight);
}
scheduleDailyBackup();

app.listen(PORT, () => {
  console.log(`✅ SCADA Server on http://localhost:${PORT}`);
  console.log(`📍 Monitoring Munster WA - fetching real wind every 60s`);
  console.log(`📊 Data logging to ${LOG_FILE} every 10s`);
});

const wss = new WebSocketServer({ port: WS_PORT });
wss.on('connection', ws => {
  console.log('📡 Dashboard connected via WebSocket');
  ws.send(JSON.stringify(buildDataPayload()));
  ws.on('close', () => console.log('📡 Dashboard disconnected'));
});

function broadcastData() {
  /* update shared battery from combined live power every 2s */
  const T1d = turbines.T1.getData();
  const T2d = turbines.T2.getData();
  turbines.sharedBattery.update(T1d.power + T2d.power);

  const payload = JSON.stringify(buildDataPayload());
  wss.clients.forEach(c => { if (c.readyState === 1) c.send(payload); });
}
setInterval(broadcastData, 2000);



