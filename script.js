// ─── Chart Setup ────────────────────────────────────────────────────────────
const ctx = document.getElementById("chart").getContext("2d");

let chart = new Chart(ctx, {
    type: "line",
    data: {
        labels: [],
        datasets: [
            {
                label: "Power (kW)",
                data: [],
                borderColor: "#38bdf8",
                backgroundColor: "rgba(56,189,248,0.15)",
                borderWidth: 3,
                tension: 0.4,
                pointRadius: 4,
                pointBackgroundColor: "#38bdf8"
            },
            {
                label: "Wind Speed (m/s)",
                data: [],
                borderColor: "#22c55e",
                backgroundColor: "rgba(34,197,94,0.1)",
                borderWidth: 2,
                tension: 0.4,
                pointRadius: 3,
                pointBackgroundColor: "#22c55e"
            }
        ]
    },
    options: {
        responsive: true,
        plugins: {
            legend: {
                labels: { color: "#94a3b8" }
            }
        },
        scales: {
            x: {
                title: { display: true, text: "Time (s)", color: "#94a3b8" },
                ticks: { color: "#94a3b8" },
                grid: { color: "rgba(255,255,255,0.08)" }
            },
            y: {
                beginAtZero: true,
                title: { display: true, text: "Value", color: "#94a3b8" },
                ticks: { color: "#94a3b8" },
                grid: { color: "rgba(255,255,255,0.08)" }
            }
        }
    }
});

// ─── Alarm State Tracker ─────────────────────────────────────────────────────
let alarmState = {
    highWind: false,
    lowBattery: false,
    running: false,
    stopped: false
};

let lastStatus = "";
let time = 0;

// ─── Fetch Data (called every 2s) ────────────────────────────────────────────
async function fetchData() {
    try {
        const res = await fetch("http://localhost:3000/data");
        const data = await res.json();

        // ── Update display cards ──
        document.getElementById("wind").innerText = Number(data.windSpeed).toFixed(2) + " m/s";
        document.getElementById("power").innerText = Number(data.power).toFixed(2) + " kW";
        document.getElementById("battery").innerText = Number(data.battery).toFixed(0) + " %";

        // ── Update status light + text ──
        // FIX: was split outside function causing crash; FIX: correct IDs used
        const statusLight = document.getElementById("statusLight");
        const statusText = document.getElementById("statusText");

        if (data.status === "RUNNING") {
            statusLight.style.background = "lime";
            statusLight.style.boxShadow = "0 0 15px lime";  // FIX: boxShadow not boxshadow
            statusText.innerText = "RUNNING";
            statusText.style.color = "lime";
        } else if (data.status === "STOPPED") {
            statusLight.style.background = "orange";
            statusLight.style.boxShadow = "0 0 10px orange"; // FIX: "00 10px" → "0 0 10px"
            statusText.innerText = "STOPPED";
            statusText.style.color = "orange";
        } else if (data.status === "FAULT") {
            statusLight.style.background = "red";
            statusLight.style.boxShadow = "0 0 20px red";
            statusText.innerText = "FAULT";
            statusText.style.color = "red";
        }

        // ── Update chart ──
        chart.data.labels.push(time++);
        chart.data.datasets[0].data.push(Number(data.power));
        chart.data.datasets[1].data.push(Number(data.windSpeed));

        // FIX: was only shifting dataset[0], now shifts both
        if (chart.data.labels.length > 20) {
            chart.data.labels.shift();
            chart.data.datasets[0].data.shift();
            chart.data.datasets[1].data.shift();
        }

        chart.update();

        // ── Check and log alarms ──
        checkAlarms(data);

    } catch (err) {
        console.error("fetchData error:", err);
        addAlarm("CONNECTION ERROR - server unreachable", "high");
    }
}

// ─── Alarm Logic ─────────────────────────────────────────────────────────────
function checkAlarms(data) {
    // Status change alarm
    if (data.status !== lastStatus) {
        addAlarm(`SYSTEM ${data.status}`, data.status === "RUNNING" ? "normal" : data.status === "FAULT" ? "high" : "idle");
        lastStatus = data.status;
    }

    // FIX: was data.WindSpeed (capital W) — fixed to data.windSpeed
    if (data.windSpeed > 12 && !alarmState.highWind) {
        addAlarm("HIGH WIND WARNING", "high");
        alarmState.highWind = true;
    }
    if (data.windSpeed <= 12 && alarmState.highWind) {
        addAlarm("WIND NORMAL", "normal");
        alarmState.highWind = false; // FIX: was alarmState.hihgWind (typo)
    }

    if (data.battery < 20 && !alarmState.lowBattery) {
        addAlarm("LOW BATTERY WARNING", "low");
        alarmState.lowBattery = true;
    }
    if (data.battery >= 20 && alarmState.lowBattery) {
        addAlarm("BATTERY RECOVERED", "normal");
        alarmState.lowBattery = false;
    }
}

function addAlarm(message, type = "normal") {
    const tbody = document.getElementById("alarmTable").getElementsByTagName("tbody")[0];
    const row = tbody.insertRow(0); // newest on top
    row.className = type;

    const timeCell = row.insertCell(0);
    const eventCell = row.insertCell(1);

    const now = new Date();
    timeCell.innerText = now.toLocaleTimeString();
    eventCell.innerText = message;

    if (tbody.rows.length > 25) {
        tbody.deleteRow(tbody.rows.length - 1);
    }
}

// ─── Control Buttons ─────────────────────────────────────────────────────────
function startTurbine() {
    fetch("http://localhost:3000/start", { method: "POST" })
        .then(() => addAlarm("START command sent", "normal"))
        .catch(() => addAlarm("START failed - server unreachable", "high"));
}

function stopTurbine() {
    fetch("http://localhost:3000/stop", { method: "POST" })
        .then(() => addAlarm("STOP command sent", "idle"))
        .catch(() => addAlarm("STOP failed - server unreachable", "high"));
}

function resetFault() {
    fetch("http://localhost:3000/reset", { method: "POST" })
        .then(() => addAlarm("FAULT RESET", "normal"))
        .catch(() => addAlarm("RESET failed - server unreachable", "high"));
}

// ─── Start Polling ────────────────────────────────────────────────────────────
setInterval(fetchData, 2000);
fetchData(); // run immediately on page load