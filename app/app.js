const CACHE_KEY = "qualiar-rio-preto-br-v1";
const CETESB_ROOT = "https://servicos.cetesb.sp.gov.br/arcgis/rest/services/QUALAR/CETESB_QUALAR/MapServer";
const OPEN_METEO_URL = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
const LOCATION_NAME = "São José do Rio Preto";
const TZ = "America/Sao_Paulo";
const HOUR_MS = 60 * 60 * 1000;
const MIN_OBSERVATION_HOURS = 12;

OPEN_METEO_URL.search = new URLSearchParams({
  latitude: "-20.8197",
  longitude: "-49.3794",
  hourly: "pm2_5,pm10,ozone,nitrogen_dioxide,carbon_monoxide,sulphur_dioxide",
  past_hours: "48",
  forecast_hours: "24",
  domains: "cams_global",
  timezone: TZ,
}).toString();

const POLLUTANTS = {
  pm25: { name: "PM₂.₅", label: "Partículas finas", unit: "µg/m³", layer: 2, period: "24h", breaks: [15, 50, 75, 125, 300], help: "Partículas minúsculas no ar, comuns na fumaça e na fuligem." },
  pm10: { name: "PM₁₀", label: "Poeira e outras partículas", unit: "µg/m³", layer: 1, period: "24h", breaks: [45, 100, 150, 250, 600], help: "Partículas maiores, como poeira. Também inclui as partículas finas PM₂.₅." },
  ozone: { name: "O₃", label: "Ozônio perto do chão", unit: "µg/m³", layer: 4, period: "8h", breaks: [100, 130, 160, 200, 800], help: "Gás que pode se formar em dias ensolarados. É diferente da camada de ozônio que protege a Terra." },
  no2: { name: "NO₂", label: "Dióxido de nitrogênio", unit: "µg/m³", layer: 3, period: "1h", breaks: [200, 240, 320, 1130, 3750], help: "Gás liberado principalmente na queima de combustíveis, como no trânsito." },
  co: { name: "CO", label: "Monóxido de carbono", unit: "ppm", layer: 0, period: "8h", breaks: [9, 11, 13, 15, 50], help: "Gás produzido quando combustíveis queimam. A unidade ppm significa partes por milhão." },
  so2: { name: "SO₂", label: "Dióxido de enxofre", unit: "µg/m³", layer: 5, period: "24h", breaks: [40, 50, 125, 800, 2620], help: "Gás que pode sair de indústrias e da queima de combustíveis com enxofre." },
};

const INDEX_BANDS = [
  { min: 0, max: 40, label: "Boa", color: "#42c99a", help: "Condições adequadas; em geral, a população não sente efeitos." },
  { min: 41, max: 80, label: "Moderada", color: "#d5d45d", help: "Crianças, idosos e quem tem doenças respiratórias ou cardíacas podem sentir tosse seca e cansaço." },
  { min: 81, max: 120, label: "Ruim", color: "#efa252", help: "Qualquer pessoa pode sentir tosse, cansaço ou irritação; pessoas mais sensíveis podem sentir mais." },
  { min: 121, max: 200, label: "Muito Ruim", color: "#e87570", help: "Os sintomas podem ser mais fortes, com falta de ar, e agravar doenças respiratórias ou do coração." },
  { min: 201, max: 400, label: "Péssima", color: "#8c566d", help: "Maior risco de problemas respiratórios e do coração, principalmente para pessoas mais sensíveis." },
];

const CETESB_LAYERS = Object.fromEntries(Object.entries(POLLUTANTS).map(([key, item]) => [key, item.layer]));
const refreshButton = document.querySelector("#refreshButton");
const statusMessage = document.querySelector("#statusMessage");

function roundHalfEven(value, digits = 0) {
  const factor = 10 ** digits;
  const scaled = value * factor;
  const lower = Math.floor(scaled);
  const fraction = scaled - lower;
  if (Math.abs(fraction - 0.5) < 1e-8) return (lower % 2 === 0 ? lower : lower + 1) / factor;
  return Math.round(scaled) / factor;
}

function numberText(value, decimals = 1) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return Number(value).toLocaleString("pt-BR", { maximumFractionDigits: decimals });
}

function indexBand(value) {
  return INDEX_BANDS.find((band) => value >= band.min && value <= band.max) || INDEX_BANDS[INDEX_BANDS.length - 1];
}

function subIndex(key, concentration) {
  if (concentration === null || concentration === undefined || concentration === "" || !Number.isFinite(Number(concentration))) return null;
  const pollutant = POLLUTANTS[key];
  const co = key === "co";
  const value = Math.max(0, roundHalfEven(Number(concentration), co ? 1 : 0));
  const [good, moderate, poor, veryPoor, terrible] = pollutant.breaks;
  const ranges = [
    { c0: 0, c1: good, i0: 0, i1: 40 },
    { c0: good + (co ? 0.1 : 1), c1: moderate, i0: 41, i1: 80 },
    { c0: moderate + (co ? 0.1 : 1), c1: poor, i0: 81, i1: 120 },
    { c0: poor + (co ? 0.1 : 1), c1: veryPoor, i0: 121, i1: 200 },
    { c0: veryPoor + (co ? 0.1 : 1), c1: terrible, i0: 201, i1: 400 },
  ];
  if (value > terrible) return 400;
  const range = ranges.find((item) => value <= item.c1);
  if (!range) return null;
  if (value < range.c0) return range.i0;
  const raw = range.i0 + ((range.i1 - range.i0) / (range.c1 - range.c0)) * (value - range.c0);
  return Math.max(0, Math.min(400, roundHalfEven(raw)));
}

function formatLocalTime(timestamp, withDate = false) {
  if (timestamp === null || timestamp === undefined || timestamp === "" || !Number.isFinite(Number(timestamp))) return "horário indisponível";
  return new Date(Number(timestamp)).toLocaleString("pt-BR", {
    timeZone: TZ,
    ...(withDate ? { dateStyle: "short" } : {}),
    timeStyle: "short",
  });
}

function isRecent(timestamp, maxHours = MIN_OBSERVATION_HOURS) {
  const age = Date.now() - timestamp;
  return age >= -2 * HOUR_MS && age <= maxHours * HOUR_MS;
}

function rowSeries(attributes) {
  if (!attributes) return [];
  const series = [];
  for (let slot = 1; slot <= 48; slot += 1) {
    const timestamp = Number(attributes[`TM${slot}`]);
    const raw = attributes[`M${slot}`];
    const value = raw === null || raw === undefined ? null : Number(raw);
    if (Number.isFinite(timestamp)) series.push({ time: timestamp, value: Number.isFinite(value) ? value : null });
  }
  return series.sort((a, b) => a.time - b.time);
}

function latestReading(series, maxHours = 24) {
  return [...series].reverse().find((item) => Number.isFinite(item.value) && isRecent(item.time, maxHours)) || null;
}

function averageForRows(series, endTime, windowHours, minimumCount) {
  const startTime = endTime - (windowHours - 1) * HOUR_MS;
  const values = series.filter((item) => item.time >= startTime - 30_000 && item.time <= endTime + 30_000 && Number.isFinite(item.value));
  if (values.length < minimumCount) return null;
  return values.reduce((total, item) => total + item.value, 0) / values.length;
}

function maximumRollingAverage(series, latestTime, windowHours, lookbackHours, minimumCount) {
  const possibleEnds = series.filter((item) => item.time >= latestTime - (lookbackHours - 1) * HOUR_MS && item.time <= latestTime && Number.isFinite(item.value));
  const averages = possibleEnds.map((item) => averageForRows(series, item.time, windowHours, minimumCount)).filter(Number.isFinite);
  return averages.length ? Math.max(...averages) : null;
}

function observedSnapshot(cetesb) {
  const concentrations = {};
  const readingTimes = {};
  const subindices = [];
  let newestTime = null;

  for (const [key, definition] of Object.entries(POLLUTANTS)) {
    const series = cetesb.series?.[key] || [];
    const latest = latestReading(series);
    concentrations[key] = latest?.value ?? null;
    readingTimes[key] = latest?.time ?? null;
    if (latest && (newestTime === null || latest.time > newestTime)) newestTime = latest.time;
    if (!series.length) continue;
    const reference = [...series].reverse().find((item) => Number.isFinite(item.value) && isRecent(item.time));
    if (!reference) continue;

    let concentration = null;
    if (definition.period === "24h") concentration = averageForRows(series, reference.time, 24, 16);
    if (definition.period === "1h") concentration = reference.value;
    if (definition.period === "8h") concentration = maximumRollingAverage(series, reference.time, 8, 24, 6);
    const value = subIndex(key, concentration);
    if (value !== null) subindices.push({ key, value, concentration, period: definition.period, time: reference.time });
  }

  if (!subindices.length) return null;
  subindices.sort((a, b) => b.value - a.value);
  return {
    value: subindices[0].value,
    dominant: subindices[0].key,
    subindices,
    concentrations,
    readingTimes,
    newestTime,
  };
}

function hourlyConcentration(hourly, key, index) {
  const names = { pm25: "pm2_5", pm10: "pm10", ozone: "ozone", no2: "nitrogen_dioxide", co: "carbon_monoxide", so2: "sulphur_dioxide" };
  const value = hourly?.[names[key]]?.[index];
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  // Converte µg/m³ para ppm a 25 °C e 1 atm (volume molar de 24,45 L/mol).
  if (key === "co") return Number(value) * 24.45 / (28.01 * 1000);
  return Number(value);
}

function averageForHours(hourly, key, endIndex, windowHours, minimumCount) {
  const startIndex = endIndex - windowHours + 1;
  if (startIndex < 0) return null;
  const values = [];
  for (let i = startIndex; i <= endIndex; i += 1) {
    const value = hourlyConcentration(hourly, key, i);
    if (Number.isFinite(value)) values.push(value);
  }
  if (values.length < minimumCount) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function maxAverageForHours(hourly, key, endIndex, windowHours, lookbackHours, minimumCount) {
  let best = null;
  const firstEnd = Math.max(windowHours - 1, endIndex - lookbackHours + 1);
  for (let i = firstEnd; i <= endIndex; i += 1) {
    const value = averageForHours(hourly, key, i, windowHours, minimumCount);
    if (Number.isFinite(value) && (best === null || value > best)) best = value;
  }
  return best;
}

function modeledIndexAt(hourly, endIndex) {
  const entries = [];
  for (const [key, definition] of Object.entries(POLLUTANTS)) {
    let concentration = null;
    if (definition.period === "24h") concentration = averageForHours(hourly, key, endIndex, 24, 16);
    if (definition.period === "1h") concentration = hourlyConcentration(hourly, key, endIndex);
    if (definition.period === "8h") concentration = maxAverageForHours(hourly, key, endIndex, 8, 24, 6);
    const value = subIndex(key, concentration);
    if (value !== null) entries.push({ key, value, concentration, period: definition.period });
  }
  if (!entries.length) return null;
  entries.sort((a, b) => b.value - a.value);
  return { value: entries[0].value, dominant: entries[0].key, subindices: entries };
}

function modeledCurrent(model) {
  const times = model.hourly?.time || [];
  if (!times.length) return null;
  let closest = 0;
  let delta = Infinity;
  times.forEach((time, index) => {
    const diff = Math.abs(new Date(time).getTime() - Date.now());
    if (Number.isFinite(diff) && diff < delta) { closest = index; delta = diff; }
  });
  if (delta > 8 * HOUR_MS) return null;
  const concentrations = {};
  const readingTimes = {};
  for (const key of Object.keys(POLLUTANTS)) {
    concentrations[key] = hourlyConcentration(model.hourly, key, closest);
    readingTimes[key] = new Date(times[closest]).getTime();
  }
  return { index: modeledIndexAt(model.hourly, closest), concentrations, readingTimes, indexTime: readingTimes.pm25 };
}

function modeledForecast(model) {
  const times = model.hourly?.time || [];
  if (!times.length) return [];
  let currentIndex = 0;
  times.forEach((time, index) => {
    if (new Date(time).getTime() <= Date.now()) currentIndex = index;
  });
  return Array.from({ length: 24 }, (_, offset) => {
    const index = currentIndex + offset;
    if (index >= times.length) return null;
    const result = modeledIndexAt(model.hourly, index);
    return result ? { time: times[index], ...result } : { time: times[index], value: null, dominant: null };
  }).filter(Boolean);
}

function setText(id, value) {
  document.getElementById(id).textContent = value;
}

function updateMeter(value) {
  const normalized = Math.min(100, Math.max(0, (Number(value) / 400) * 100));
  document.querySelector("#aqiMeterFill").style.left = `calc(${normalized}% - 6px)`;
}

function drawChart(forecast) {
  const svg = document.querySelector("#forecastChart");
  const points = forecast.filter((point) => Number.isFinite(point.value));
  if (!points.length) {
    svg.innerHTML = '<text x="20" y="90" class="chart-text">Previsão horária indisponível.</text>';
    document.querySelector("#forecastList").replaceChildren();
    return;
  }
  const width = 720;
  const height = 190;
  const left = 36;
  const right = 12;
  const top = 14;
  const bottom = 28;
  const x = (index) => left + (index / Math.max(1, forecast.length - 1)) * (width - left - right);
  const y = (value) => height - bottom - (value / 400) * (height - top - bottom);
  const coords = points.map((point) => `${x(forecast.indexOf(point))},${y(point.value)}`);
  const ticks = [400, 300, 200, 100, 0];
  const grid = ticks.map((value) => {
    const gridY = y(value);
    return `<line x1="${left}" y1="${gridY}" x2="${width - right}" y2="${gridY}" class="chart-grid"/><text x="29" y="${gridY + 4}" text-anchor="end" class="chart-text">${value}</text>`;
  }).join("");
  const labels = [0, Math.floor((forecast.length - 1) / 2), forecast.length - 1].map((index) => {
    const date = new Date(forecast[index].time);
    const label = date.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
    return `<text x="${x(index)}" y="${height - 5}" text-anchor="middle" class="chart-text">${label}</text>`;
  }).join("");
  const first = points[0];
  const last = points[points.length - 1];
  const area = points.length > 1
    ? `<path d="M ${x(forecast.indexOf(first))},${height - bottom} L ${coords.join(" L ")} L ${x(forecast.indexOf(last))},${height - bottom} Z" class="chart-area"/>`
    : "";
  const dots = points.map((point) => forecast.indexOf(point) % 4 === 0
    ? `<circle cx="${x(forecast.indexOf(point))}" cy="${y(point.value)}" r="4" class="chart-dot"/>` : "").join("");
  svg.innerHTML = `<defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#35c6a4" stop-opacity=".22"/><stop offset="1" stop-color="#35c6a4" stop-opacity="0"/></linearGradient></defs>${grid}${area}<path d="M ${coords.join(" L ")}" class="chart-line"/>${dots}${labels}`;

  const sampled = forecast.filter((point, index) => index % 3 === 0).slice(0, 8);
  document.querySelector("#forecastList").innerHTML = sampled.map((point) => {
    const date = new Date(point.time);
    const time = date.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
    const category = Number.isFinite(point.value) ? indexBand(point.value).label : "Sem dados suficientes";
    return `<div class="forecast-item"><time>${time}</time><b>${numberText(point.value, 0)}</b><small>${category}</small></div>`;
  }).join("");
}

function renderLegend() {
  const grid = document.querySelector("#aqiLegendGrid");
  grid.innerHTML = INDEX_BANDS.map((band) => `<div class="aqi-legend-item"><span class="legend-swatch" style="background:${band.color}" aria-hidden="true"></span><div><b>${band.min}–${band.max} · ${band.label}</b><small>${band.help}</small></div></div>`).join("");
}

function renderPollutants(concentrations, readingTimes, sourceType, indexEntries = []) {
  const grid = document.querySelector("#pollutantGrid");
  const usedInIndex = new Set(indexEntries.map((item) => item.key));
  grid.innerHTML = Object.entries(POLLUTANTS).map(([key, item]) => {
    const value = concentrations?.[key];
    const time = readingTimes?.[key];
    const hasTime = time !== null && time !== undefined && time !== "" && Number.isFinite(Number(time));
    const when = hasTime ? `Atualizado ${formatLocalTime(Number(time))}` : "Sem leitura disponível";
    const quality = value === null || value === undefined
      ? "Sem leitura"
      : sourceType === "measured"
        ? usedInIndex.has(key) ? "usada no índice" : "poucas medições para entrar no índice"
        : usedInIndex.has(key) ? "usada na estimativa" : "poucos dados para estimar";
    const status = value === null || value === undefined ? when : `${when} · ${quality}`;
    return `<article class="metric-card"><div class="metric-symbol ${key}">${item.name}</div><p class="metric-name">${item.label}</p><p class="metric-value"><span>${numberText(value, key === "co" ? 1 : 0)}</span><small>${item.unit}</small></p><p class="metric-help">${item.help}</p><p class="metric-time">${status}</p></article>`;
  }).join("");
}

function renderData(data, { stale = false } = {}) {
  const index = data.index;
  if (!index || !Number.isFinite(Number(index.value))) throw new Error("Não há dados suficientes para calcular o índice do ar.");
  const band = indexBand(Number(index.value));
  const measured = data.mode === "measured";
  setText("aqiValue", numberText(index.value, 0));
  setText("aqiLabel", band.label);
  setText("aqiBandCode", `Faixa ${INDEX_BANDS.indexOf(band) + 1} de ${INDEX_BANDS.length}`);
  const dominantPollutant = POLLUTANTS[index.dominant];
  const dominantPeriod = dominantPollutant?.period?.replace("h", " h") || "—";
  setText("aqiDominant", `O que mais influenciou: ${dominantPollutant?.name || "—"} · média de ${dominantPeriod}`);
  setText("aqiScale", measured ? "Índice calculado" : "Índice estimado");
  document.querySelector("#aqiValue").style.color = band.color;
  document.querySelector("#aqiMeterFill").style.borderColor = band.color;
  updateMeter(index.value);

  const time = measured ? index.newestTime : data.modelCurrent?.indexTime;
  setText("aqiTime", `${measured ? "Medições CETESB até" : "Estimativa para"} ${formatLocalTime(time, true)}`);
  const displayedIndex = measured ? data.observed : data.modelCurrent?.index;
  renderPollutants(measured ? data.observed?.concentrations : data.modelCurrent?.concentrations, measured ? data.observed?.readingTimes : data.modelCurrent?.readingTimes, measured ? "measured" : "modeled", displayedIndex?.subindices || []);
  setText("pollutantsHeading", measured ? "Leituras da estação" : "Concentrações estimadas");
  setText("unitExplainer", measured
    ? "Cada cartão mostra a leitura mais recente. Para calcular o índice, o app precisa de leituras de vários horários; o cartão diz se havia dados suficientes."
    : "Estes são valores calculados por um modelo para a hora atual, não medições da estação. O modelo cobre uma área de cerca de 45 km, por isso pode não mostrar diferenças entre bairros.");
  drawChart(data.forecast || []);

  if (stale || data.stale) {
    statusMessage.textContent = `Sem conexão agora. Mostrando a última consulta guardada (${measured ? "CETESB" : "estimativa"}), que pode estar desatualizada.`;
    statusMessage.classList.add("error-state");
  } else if (measured) {
    statusMessage.textContent = "Dados medidos na estação da CETESB. A linha do gráfico é uma previsão, não uma medição.";
    statusMessage.classList.remove("error-state");
  } else {
    statusMessage.textContent = data.observationUnavailable
      ? "A estação não tem dados suficientes agora. O painel mostra uma estimativa da Open-Meteo."
      : "Não foi possível obter dados da estação. O painel mostra uma estimativa da Open-Meteo.";
    statusMessage.classList.remove("error-state");
  }
  const dominant = POLLUTANTS[index.dominant]?.name || "—";
  setText("indexNote", `${measured ? "O app calculou o índice usando dados da estação" : "O app estimou o índice usando dados de um modelo"}. A faixa mostrada é definida pelo poluente que mais influenciou o resultado: ${dominant}.`);
  setText("dataNoteText", measured
    ? "Os dados medidos vêm da estação da CETESB. Eles representam o local da estação, não cada rua ou bairro. O gráfico abaixo é uma previsão da Open-Meteo."
    : "A estimativa vem de um modelo que cobre uma área ampla; ela pode não refletir diferenças entre bairros. O app a mostra quando faltam dados suficientes da estação.");
  setText("sourceMeta", measured
    ? "Dados do índice: estação CETESB/QUALAR · Previsão: Open-Meteo"
    : "Estimativa e previsão: Open-Meteo · Faixas brasileiras do IQAr");
  localStorage.setItem(CACHE_KEY, JSON.stringify(data));
}

async function fetchJson(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    const payload = await response.json();
    if (!response.ok || payload.error) throw new Error(payload.reason || payload.error || `HTTP ${response.status}`);
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

function queryUrl(layerId) {
  const params = new URLSearchParams({
    where: `STATNM='${LOCATION_NAME}'`,
    outFields: "*",
    returnGeometry: "false",
    f: "json",
  });
  return `${CETESB_ROOT}/${layerId}/query?${params.toString()}`;
}

async function fetchCetesbDirect() {
  const layerEntries = Object.entries(CETESB_LAYERS);
  const responses = await Promise.allSettled(layerEntries.map(([, layerId]) => fetchJson(queryUrl(layerId))));
  const series = {};
  let successfulLayers = 0;
  for (let i = 0; i < layerEntries.length; i += 1) {
    const [key] = layerEntries[i];
    const result = responses[i];
    if (result.status !== "fulfilled") continue;
    successfulLayers += 1;
    const attributes = result.value.features?.[0]?.attributes || null;
    series[key] = rowSeries(attributes);
  }
  if (!successfulLayers) throw new Error("A API da CETESB não respondeu no navegador.");
  return { provider: "CETESB / QUALAR", station: LOCATION_NAME, retrieved_at: new Date().toISOString(), series };
}

async function fetchCetesb(force = false) {
  try {
    const local = await fetchJson(`/api/cetesb${force ? "?refresh=1" : ""}`, 6500);
    if (local.series) return local;
  } catch (_) { /* A consulta direta abaixo permite demonstrar a aplicação mesmo sem proxy externo. */ }
  return fetchCetesbDirect();
}

async function fetchModelDirect() {
  const payload = await fetchJson(OPEN_METEO_URL.toString());
  if (!payload.hourly?.time) throw new Error("A Open-Meteo não retornou a série horária.");
  return payload;
}

async function fetchModel(force = false) {
  try {
    const local = await fetchJson(`/api/forecast${force ? "?refresh=1" : ""}`, 6500);
    if (local.hourly?.time) return local;
  } catch (_) { /* Consulta direta como alternativa ao servidor local. */ }
  return fetchModelDirect();
}

async function loadData(force = false) {
  refreshButton.disabled = true;
  statusMessage.classList.remove("error-state");
  statusMessage.textContent = force ? "Atualizando os dados do ar…" : "Buscando medições e previsão do ar…";
  try {
    const [observationResult, modelResult] = await Promise.allSettled([fetchCetesb(force), fetchModel(force)]);
    const cetesb = observationResult.status === "fulfilled" ? observationResult.value : null;
    const model = modelResult.status === "fulfilled" ? modelResult.value : null;
    const observed = cetesb ? observedSnapshot(cetesb) : null;
    const modelCurrent = model ? modeledCurrent(model) : null;
    const forecast = model ? modeledForecast(model) : [];
    const useMeasured = Boolean(observed?.value !== undefined);
    const index = useMeasured ? observed : modelCurrent?.index;
    if (!index) throw new Error("Não conseguimos carregar os dados do ar. Confira sua internet e tente novamente.");
    const snapshot = {
      mode: useMeasured ? "measured" : "modeled",
      index,
      observed,
      modelCurrent,
      forecast,
      retrieved_at: new Date().toISOString(),
      observationUnavailable: !observed,
      sources: {
        observed: cetesb ? "CETESB / QUALAR" : null,
        model: model ? "Open-Meteo / CAMS Global" : null,
      },
    };
    renderData(snapshot);
    return snapshot;
  } catch (error) {
    const saved = localStorage.getItem(CACHE_KEY);
    if (saved) {
      renderData(JSON.parse(saved), { stale: true });
    } else {
      statusMessage.textContent = `${error.message || "Não conseguimos buscar os dados."} Verifique a conexão e tente novamente.`;
      statusMessage.classList.add("error-state");
    }
  } finally {
    refreshButton.disabled = false;
  }
}

renderLegend();
refreshButton.addEventListener("click", () => loadData(true));
loadData();
setInterval(() => loadData(false), 15 * 60 * 1000);
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/service-worker.js?v=13").catch(() => {}));
}
