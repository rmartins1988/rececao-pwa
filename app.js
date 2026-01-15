
let token = localStorage.getItem("token") || "";
let lastQrText = "";

const loginCard = document.getElementById("loginCard");
const appCard = document.getElementById("appCard");
const loginBtn = document.getElementById("loginBtn");
const logoutBtn = document.getElementById("logoutBtn");
const loginErr = document.getElementById("loginErr");

const scanBtn = document.getElementById("scanBtn");
const scannerEl = document.getElementById("scanner");
const previewEl = document.getElementById("preview");
const createBtn = document.getElementById("createBtn");
const createErr = document.getElementById("createErr");
const receiptsEl = document.getElementById("receipts");

function showApp() {
  loginCard.classList.add("hidden");
  appCard.classList.remove("hidden");
}

function showLogin() {
  appCard.classList.add("hidden");
  loginCard.classList.remove("hidden");
}

async function api(path, options = {}) {
  const headers = options.headers || {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (options.json) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.json);
    delete options.json;
  }
  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) {
    const msg = (data && data.detail) ? data.detail : (typeof data === "string" ? data : "Erro");
    throw new Error(msg);
  }
  return data;
}

function parseATInvoiceQR(qrText) {
  const parts = qrText.split("*").filter(Boolean);
  const kv = {};
  for (const p of parts) {
    const idx = p.indexOf(":");
    if (idx === -1) continue;
    const k = p.slice(0, idx).trim();
    const v = p.slice(idx + 1).trim();
    kv[k] = v;
  }
  const parseMoney = (s) => (s ? Number(String(s).replace(",", ".")) : null);
  const parseDate = (s) => (s && s.length === 8) ? `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}` : null;

  return {
    supplier_vat: kv["A"] || null,
    buyer_vat: kv["B"] || null,
    doc_type: kv["D"] || null,
    doc_date: parseDate(kv["F"]),
    doc_id: kv["G"] || null,
    atcud: kv["H"] || null,
    total_taxes: parseMoney(kv["N"]),
    total_with_taxes: parseMoney(kv["O"]),
    raw: qrText
  };
}

async function refreshReceipts() {
  try {
    const list = await api("/receipts");
    if (!list.length) {
      receiptsEl.textContent = "—";
      return;
    }
    receiptsEl.innerHTML = list.map(r => `
      <div class="item">
        <div><b>#${r.id}</b> — ${r.supplier.name} (${r.supplier.nif})</div>
        <div class="small">${r.doc_type || "?"} • ${r.doc_id || "?"} • ${r.doc_date || "—"} ${r.atcud ? "• ATCUD " + r.atcud : ""}</div>
        <div class="small">Total: ${r.total_with_taxes ?? "—"} • Estado: ${r.status}</div>
      </div>
    `).join("");
  } catch (e) {
    receiptsEl.textContent = "Não foi possível carregar entradas (faz login).";
  }
}

loginBtn.addEventListener("click", async () => {
  loginErr.textContent = "";
  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;

  try {
    const form = new URLSearchParams();
    form.set("username", username);
    form.set("password", password);
    const res = await fetch("/auth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString()
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Erro no login");
    token = data.access_token;
    localStorage.setItem("token", token);
    showApp();
    await refreshReceipts();
  } catch (e) {
    loginErr.textContent = e.message;
  }
});

logoutBtn.addEventListener("click", () => {
  token = "";
  localStorage.removeItem("token");
  showLogin();
});

let html5Qr = null;

scanBtn.addEventListener("click", async () => {
  createErr.textContent = "";
  previewEl.textContent = "A abrir câmara…";
  createBtn.classList.add("hidden");
  scannerEl.classList.remove("hidden");

  if (!html5Qr) {
    html5Qr = new Html5Qrcode("scanner");
  }

  const config = { fps: 12, qrbox: { width: 250, height: 250 } };

  try {
    await html5Qr.start(
      { facingMode: "environment" },
      config,
      async (decodedText) => {
        lastQrText = decodedText;
        const parsed = parseATInvoiceQR(decodedText);
        previewEl.textContent = JSON.stringify(parsed, null, 2);
        createBtn.classList.remove("hidden");

        // parar scanner para não ler repetidamente
        try { await html5Qr.stop(); } catch {}
        scannerEl.classList.add("hidden");
      }
    );
  } catch (e) {
    previewEl.textContent = "Erro ao abrir câmara: " + (e.message || e);
  }
});

createBtn.addEventListener("click", async () => {
  createErr.textContent = "";
  if (!lastQrText) return;

  try {
    const res = await api("/receipts/from-invoice-qr", {
      method: "POST",
      json: { qr_text: lastQrText }
    });

    const created = res.created ? "✅ Entrada criada" : "ℹ️ Já existia";
    previewEl.textContent = created + "\n\n" + JSON.stringify(res.receipt, null, 2);

    await refreshReceipts();
  } catch (e) {
    createErr.textContent = e.message;
  }
});

// Service worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js").catch(() => {});
  });
}

// boot
if (token) {
  showApp();
  refreshReceipts();
} else {
  showLogin();
}
