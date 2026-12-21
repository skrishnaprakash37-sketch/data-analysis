const monthNames = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const cityColors = ["#42a88a","#6578b5","#efa85f","#75b1cf","#b17cb8","#d7786f","#95a66a"];
let dashboard = { rows:[], monthly:[], hourly:Array(24).fill(0), products:[], cities:[], revenue:0, units:0, orders:0, peakHour:0 };
let chartRange = 12;
let showAllProducts = false;

function formatMoney(value, compact = false, decimals = 0) {
  if (compact) {
    if (value >= 1000000) return `$${(value / 1000000).toFixed(2)}M`;
    if (value >= 1000) return `$${(value / 1000).toFixed(0)}K`;
  }
  return new Intl.NumberFormat("en-US", {
    style:"currency", currency:"USD", minimumFractionDigits:decimals, maximumFractionDigits:decimals
  }).format(value);
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(value => value.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some(value => value.trim() !== "")) rows.push(row);
  return rows;
}

function parseDate(value) {
  const input = value.trim();
  const usDate = input.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (usDate) {
    let year = Number(usDate[3]);
    if (year < 100) year += 2000;
    const month = Number(usDate[1]), day = Number(usDate[2]);
    const date = new Date(year, month - 1, day, Number(usDate[4] || 0), Number(usDate[5] || 0), Number(usDate[6] || 0));
    return Number.isNaN(date.getTime()) || date.getMonth() !== month - 1 || date.getDate() !== day ? null : date;
  }
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getColumn(headers, ...names) {
  for (const name of names) {
    const index = headers.indexOf(name.toLowerCase());
    if (index !== -1) return index;
  }
  return -1;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[character]);
}

function summarizeCsv(text) {
  const records = parseCsv(text.replace(/^\uFEFF/, ""));
  if (records.length < 2) throw new Error("The CSV is empty or has no data rows.");
  const headers = records[0].map(value => value.trim().toLowerCase());
  const orderIndex = getColumn(headers, "order id", "order_id", "order");
  const productIndex = getColumn(headers, "product", "product name");
  const quantityIndex = getColumn(headers, "quantity ordered", "quantity", "units");
  const priceIndex = getColumn(headers, "price each", "price", "unit price");
  const salesIndex = getColumn(headers, "sales", "revenue", "total");
  const dateIndex = getColumn(headers, "order date", "date", "datetime");
  const cityIndex = getColumn(headers, "city");
  const addressIndex = getColumn(headers, "purchase address", "address");

  if (productIndex === -1 || quantityIndex === -1 || (priceIndex === -1 && salesIndex === -1) || dateIndex === -1) {
    throw new Error("CSV needs Product, Quantity, Date, and either Price Each or Sales columns.");
  }

  let skipped = 0;
  const rows = [];
  for (const record of records.slice(1)) {
    const product = (record[productIndex] || "").trim();
    const quantity = Number((record[quantityIndex] || "").replace(/,/g, ""));
    const priceText = priceIndex === -1 ? "" : (record[priceIndex] || "").trim();
    const salesText = salesIndex === -1 ? "" : (record[salesIndex] || "").trim();
    const price = priceText ? Number(priceText.replace(/[$,]/g, "")) : NaN;
    const providedSales = salesText ? Number(salesText.replace(/[$,]/g, "")) : NaN;
    const date = parseDate(record[dateIndex] || "");
    const revenue = Number.isFinite(providedSales) ? providedSales : quantity * price;
    if (!product || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(revenue) || revenue < 0 || !date) {
      skipped++;
      continue;
    }
    const address = addressIndex === -1 ? "" : (record[addressIndex] || "").trim();
    const extractedCity = address.match(/,\s*([^,]+),\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?/i);
    const city = cityIndex !== -1 ? (record[cityIndex] || "").trim() : (extractedCity ? extractedCity[1].trim() : "");
    rows.push({
      orderId: orderIndex === -1 ? `row-${rows.length}` : (record[orderIndex] || "").trim() || `row-${rows.length}`,
      product, quantity, revenue, date, city
    });
  }
  if (!rows.length) throw new Error("No valid sales rows found. Check the date, quantity, and price/revenue values.");

  const monthly = new Map(), products = new Map(), cities = new Map();
  const hourly = Array(24).fill(0);
  const orderIds = new Set();
  let revenue = 0, units = 0;
  for (const row of rows) {
    const month = row.date.getMonth();
    monthly.set(month, (monthly.get(month) || 0) + row.revenue);
    const product = products.get(row.product) || { quantity:0, revenue:0 };
    product.quantity += row.quantity;
    product.revenue += row.revenue;
    products.set(row.product, product);
    if (row.city) cities.set(row.city, (cities.get(row.city) || 0) + row.revenue);
    hourly[row.date.getHours()] += row.revenue;
    orderIds.add(row.orderId);
    revenue += row.revenue;
    units += row.quantity;
  }

  const monthlyRows = [...monthly.entries()].sort(([a],[b]) => a - b).map(([month, value]) => ({
    label:monthNames[month], value
  }));
  const peakHour = hourly.indexOf(Math.max(...hourly));
  return {
    rows, skipped, revenue, units, orders:orderIds.size, hourly, peakHour,
    monthly:monthlyRows,
    products:[...products.entries()].map(([name, data]) => ({ name, ...data })).sort((a,b) => b.revenue - a.revenue),
    cities:[...cities.entries()].map(([name, value]) => ({ name, value })).sort((a,b) => b.value - a.value)
  };
}

function renderRevenueChart() {
  const data = dashboard.monthly.slice(-chartRange);
  const container = document.getElementById("revenueChart");
  if (!data.length) {
    document.getElementById("chartTotal").textContent = "$0";
    container.innerHTML = '<p class="empty-state">Upload a sales CSV to see monthly revenue.</p>';
    return;
  }
  const width = 680, height = 218, left = 38, right = 8, top = 18, bottom = 26;
  const maxValue = Math.max(...data.map(point => point.value));
  const max = Math.max(1000000, Math.ceil(maxValue / 1000000) * 1000000);
  const innerW = width - left - right, innerH = height - top - bottom;
  const x = i => data.length === 1 ? left + innerW / 2 : left + i * innerW / (data.length - 1);
  const y = value => top + (1 - value / max) * innerH;
  const points = data.map((point,i) => `${x(i)},${y(point.value)}`).join(" ");
  const area = `M ${x(0)} ${top + innerH} L ${data.map((point,i) => `${x(i)} ${y(point.value)}`).join(" L ")} L ${x(data.length-1)} ${top+innerH} Z`;
  let grid = "";
  for (let step = 0; step <= 4; step++) {
    const value = max * step / 4, gy = y(value);
    grid += `<line class="grid-line" x1="${left}" y1="${gy}" x2="${width-right}" y2="${gy}"/><text class="axis-label" x="0" y="${gy+3}">${formatMoney(value,true)}</text>`;
  }
  const labels = data.map((point,i) => `<text class="axis-label" text-anchor="middle" x="${x(i)}" y="${height-5}">${point.label}</text>`).join("");
  const last = data.length - 1, tooltipY = Math.max(top + 10, y(data[last].value) - 27);
  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Monthly revenue">
      <defs><linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#42a88a" stop-opacity=".16"/><stop offset="100%" stop-color="#42a88a" stop-opacity="0"/></linearGradient></defs>
      ${grid}<path class="chart-area" d="${area}"/><polyline class="chart-line" points="${points}"/>
      ${data.map((point,i) => `<circle class="chart-dot" cx="${x(i)}" cy="${y(point.value)}" r="${i === last ? 4 : 2.5}"/>`).join("")}
      <circle class="tooltip-dot" cx="${x(last)-2}" cy="${tooltipY}" r="20"/>
      <text class="tooltip-label" text-anchor="middle" x="${x(last)-2}" y="${tooltipY+3}">${formatMoney(data[last].value,true)}</text>
      ${labels}
    </svg>`;
  const total = data.reduce((sum, point) => sum + point.value, 0);
  document.getElementById("chartTotal").textContent = formatMoney(total, true);
}

function renderHourlyChart() {
  const max = Math.max(...dashboard.hourly, 1);
  const selected = [0,3,6,9,12,15,18,21,23].map(hour => ({ hour, value:dashboard.hourly[hour] }));
  document.getElementById("hourChart").innerHTML = selected.map(item => `
    <div class="bar-item ${item.hour === dashboard.peakHour ? "peak" : ""}" title="${String(item.hour).padStart(2,"0")}:00 · ${formatMoney(item.value)}">
      <div class="bar-track"><div class="bar-fill" style="height:${Math.max(3, item.value / max * 100)}%"></div></div>
      <span>${item.hour}</span>
    </div>`).join("");
  document.getElementById("peakHour").textContent = `${String(dashboard.peakHour).padStart(2,"0")}:00`;
  document.getElementById("peakRevenue").textContent = formatMoney(dashboard.hourly[dashboard.peakHour], true);
}

function renderProducts() {
  const visible = showAllProducts ? dashboard.products : dashboard.products.slice(0,5);
  document.getElementById("productList").innerHTML = visible.map((product,index) => `
    <div class="product-row">
      <span class="rank">${String(index+1).padStart(2,"0")}</span>
      <span class="product-name" title="${escapeHtml(product.name)}">${escapeHtml(product.name)}</span>
      <span class="units">${product.quantity.toLocaleString()} units</span>
      <span class="revenue">${formatMoney(product.revenue,true)}</span>
    </div>`).join("") || '<p class="empty-state">No product data available.</p>';
  const button = document.getElementById("viewProducts");
  button.hidden = dashboard.products.length <= 5;
  button.innerHTML = showAllProducts ? 'View top 5 <span>↑</span>' : 'View all <span>→</span>';
}

function renderCities() {
  const visible = dashboard.cities.slice(0,5);
  const total = dashboard.cities.reduce((sum, city) => sum + city.value, 0);
  let end = 0;
  const stops = visible.map((city,index) => {
    const start = end;
    end += total ? city.value / total * 100 : 0;
    return `${cityColors[index % cityColors.length]} ${start}% ${end}%`;
  });
  if (end < 100) stops.push(`#dde3e8 ${end}% 100%`);
  document.getElementById("cityDonut").style.background = stops.length ? `conic-gradient(${stops.join(",")})` : "#edf0f4";
  const topCity = dashboard.cities[0];
  document.getElementById("cityShare").textContent = topCity && total ? `${Math.round(topCity.value / total * 100)}%` : "—";
  document.querySelector("#cityDonut span").textContent = topCity ? topCity.name : "No city data";
  document.getElementById("cityList").innerHTML = visible.map((city,index) => `
    <div class="city-row">
      <span class="city-dot" style="background:${cityColors[index % cityColors.length]}"></span>
      <span class="city-name">${escapeHtml(city.name)}</span>
      <span class="city-value">${formatMoney(city.value,true)}</span>
    </div>`).join("") || '<p class="empty-state">No city/address column found.</p>';
}

function renderMetrics() {
  document.getElementById("totalRevenue").textContent = formatMoney(dashboard.revenue, true);
  document.getElementById("orderCount").textContent = dashboard.orders.toLocaleString();
  document.getElementById("unitsSold").textContent = dashboard.units.toLocaleString();
  document.getElementById("averageOrder").textContent = formatMoney(dashboard.orders ? dashboard.revenue / dashboard.orders : 0, false, 2);
  document.getElementById("datasetStatus").textContent = `${dashboard.rows.length.toLocaleString()} sales records`;
}

function renderDashboard() {
  renderMetrics();
  renderRevenueChart();
  renderHourlyChart();
  renderProducts();
  renderCities();
}

function showToast(message, isError = false) {
  const toast = document.getElementById("toast");
  document.getElementById("toastMessage").textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("show");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove("show"), 3200);
}

function loadDataset(text, name) {
  const summary = summarizeCsv(text);
  dashboard = summary;
  showAllProducts = false;
  renderDashboard();
  const skippedText = summary.skipped ? `; skipped ${summary.skipped} invalid rows` : "";
  document.getElementById("datasetStatus").textContent = `${name} · ${summary.rows.length.toLocaleString()} rows`;
  showToast(`Dataset loaded${skippedText}`);
}

document.querySelectorAll(".segmented button").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".segmented button").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    chartRange = Number(button.dataset.range);
    renderRevenueChart();
  });
});

document.getElementById("uploadButton").addEventListener("click", () => document.getElementById("datasetInput").click());
document.getElementById("datasetInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    loadDataset(await file.text(), file.name);
  } catch (error) {
    showToast(error.message || "Could not read the CSV file.", true);
  } finally {
    event.target.value = "";
  }
});

document.getElementById("viewProducts").addEventListener("click", () => {
  showAllProducts = !showAllProducts;
  renderProducts();
});

document.getElementById("exportButton").addEventListener("click", () => {
  const rows = [
    ["Metric","Value"],["Total revenue",dashboard.revenue.toFixed(2)],
    ["Units sold",dashboard.units],["Unique orders",dashboard.orders],
    ["Average order value",dashboard.orders ? (dashboard.revenue / dashboard.orders).toFixed(2) : "0"],
    ["Peak sales hour",`${String(dashboard.peakHour).padStart(2,"0")}:00`],
    ["Top product",dashboard.products[0] ? dashboard.products[0].name : ""],
    ["Top city",dashboard.cities[0] ? dashboard.cities[0].name : ""]
  ];
  const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"','""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type:"text/csv" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "northstar-sales-report.csv";
  anchor.click();
  URL.revokeObjectURL(url);
  showToast("Report exported successfully");
});

document.querySelectorAll(".nav-item").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach(item => item.classList.remove("active"));
    link.classList.add("active");
  });
});

renderDashboard();
fetch("output/cleaned_sales.csv")
  .then(response => {
    if (!response.ok) throw new Error(`Dataset request failed (${response.status}).`);
    return response.text();
  })
  .then(text => loadDataset(text, "2019 sales"))
  .catch(error => {
    document.getElementById("datasetStatus").textContent = "Upload a CSV dataset to begin";
    console.warn("Default sales dataset could not be loaded:", error.message);
  });
