/* ==============================================================
   LEDGER — a small expense tracker
   Concepts on display: DOM selection & updates, event listeners,
   array methods (map/filter/reduce/sort), template literals,
   form validation, Date handling, and persistence with
   localStorage (data survives a page refresh).
   ============================================================== */

/* ---------- constants ---------- */

const STORAGE_KEY = "ledger.transactions.v1";
const THEME_KEY = "ledger.theme.v1";

const CATEGORIES = {
  expense: ["Food", "Transport", "Housing", "Utilities", "Shopping", "Entertainment", "Health", "Education", "Other"],
  income: ["Salary", "Freelance", "Allowance", "Gift", "Other"],
};

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
});

/* ---------- DOM references (grabbed once, reused everywhere) ---------- */

const form = document.getElementById("entryForm");
const dateInput = document.getElementById("date");
const descriptionInput = document.getElementById("description");
const categorySelect = document.getElementById("category");
const amountInput = document.getElementById("amount");
const typeButtons = document.querySelectorAll(".type-btn");
const formError = document.getElementById("formError");

const balanceAmountEl = document.getElementById("balanceAmount");
const asOfDateEl = document.getElementById("asOfDate");
const totalIncomeEl = document.getElementById("totalIncome");
const totalExpensesEl = document.getElementById("totalExpenses");
const netMonthEl = document.getElementById("netMonth");

const filterTabs = document.querySelectorAll(".filter-tab");
const searchInput = document.getElementById("searchInput");

const ledgerBody = document.getElementById("ledgerBody");
const emptyState = document.getElementById("emptyState");

const tallyList = document.getElementById("tallyList");
const tallyEmpty = document.getElementById("tallyEmpty");

const themeToggle = document.getElementById("themeToggle");
const clearAllBtn = document.getElementById("clearAllBtn");

/* ---------- app state ----------
   `transactions` is the single source of truth. Every user action
   updates this array, saves it to localStorage, then re-renders. */

let transactions = loadTransactions();
let activeType = "expense";     // which type the new-entry form is set to
let activeFilter = "all";       // all | income | expense
let searchTerm = "";
let previousBalance = null;     // used to know when to play the pulse animation
let lastAddedId = null;         // used to know which row should animate in

/* ---------- persistence helpers ---------- */

function loadTransactions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (err) {
    console.warn("Could not read saved entries, starting fresh.", err);
  }
  return seedData();
}

function saveTransactions() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
}

function seedData() {
  return [
    makeSeed(0, "Coffee with friends", "Food", 150, "expense"),
    makeSeed(2, "Bus pass top-up", "Transport", 450, "expense"),
    makeSeed(4, "Weekend tutoring gig", "Freelance", 2000, "income"),
    makeSeed(6, "Grocery run", "Food", 850, "expense"),
    makeSeed(9, "Movie night", "Entertainment", 300, "expense"),
    makeSeed(11, "Monthly allowance", "Allowance", 5000, "income"),
    makeSeed(14, "Electricity bill", "Utilities", 620, "expense"),
    makeSeed(18, "New notebook & pens", "Education", 220, "expense"),
  ];
}

function makeSeed(daysAgo, description, category, amount, type) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return {
    id: uid(),
    createdAt: Date.now() - daysAgo, // keeps a stable creation order for numbering
    date: toISODate(d),
    description,
    category,
    amount,
    type,
  };
}

/* ---------- small utilities ---------- */

function uid() {
  return (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function toISODate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(isoDate) {
  const d = new Date(`${isoDate}T00:00:00`);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function formatCurrency(amount) {
  return currencyFormatter.format(amount);
}

function isSameMonth(isoDate, reference) {
  const d = new Date(`${isoDate}T00:00:00`);
  return d.getFullYear() === reference.getFullYear() && d.getMonth() === reference.getMonth();
}

/* ==============================================================
   RENDERING
   Everything below reads from `transactions` + the current
   filter/search state and rewrites the relevant part of the page.
   ============================================================== */

function render() {
  renderStats();
  renderLedger();
  renderTally();
}

function renderStats() {
  const income = transactions.filter(t => t.type === "income").reduce((sum, t) => sum + t.amount, 0);
  const expenses = transactions.filter(t => t.type === "expense").reduce((sum, t) => sum + t.amount, 0);
  const balance = income - expenses;

  const today = new Date();
  const monthTx = transactions.filter(t => isSameMonth(t.date, today));
  const netMonth = monthTx.reduce((sum, t) => sum + (t.type === "income" ? t.amount : -t.amount), 0);

  totalIncomeEl.textContent = formatCurrency(income);
  totalExpensesEl.textContent = formatCurrency(expenses);
  netMonthEl.textContent = formatCurrency(netMonth);
  netMonthEl.classList.toggle("debit", netMonth < 0);
  netMonthEl.classList.toggle("credit", netMonth > 0);

  balanceAmountEl.textContent = formatCurrency(balance);
  balanceAmountEl.classList.toggle("is-negative", balance < 0);
  asOfDateEl.textContent = `as of ${today.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`;

  if (previousBalance !== null && previousBalance !== balance) {
    balanceAmountEl.classList.remove("pulse");
    // reflow so the animation can be re-triggered even if the class never left
    void balanceAmountEl.offsetWidth;
    balanceAmountEl.classList.add("pulse");
  }
  previousBalance = balance;
}

function renderLedger() {
  // Stable entry numbers: assigned by when a transaction was journaled
  // (oldest first), so numbers don't jump around when you filter or search.
  const chronological = [...transactions].sort((a, b) => a.createdAt - b.createdAt);
  const entryNumber = new Map(chronological.map((t, i) => [t.id, i + 1]));

  const term = searchTerm.trim().toLowerCase();
  const visible = transactions
    .filter(t => activeFilter === "all" || t.type === activeFilter)
    .filter(t => !term || t.description.toLowerCase().includes(term) || t.category.toLowerCase().includes(term))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));

  ledgerBody.innerHTML = visible.map(t => rowTemplate(t, entryNumber.get(t.id))).join("");

  // Play the entrance animation for a freshly-added row, once.
  if (lastAddedId) {
    const row = ledgerBody.querySelector(`[data-id="${lastAddedId}"]`);
    if (row) row.classList.add("row-enter");
    lastAddedId = null;
  }

  // Wire up each row's remove button.
  ledgerBody.querySelectorAll(".row-remove").forEach(btn => {
    btn.addEventListener("click", () => removeTransaction(btn.dataset.id));
  });

  const hasAny = transactions.length > 0;
  const hasVisible = visible.length > 0;
  emptyState.hidden = hasVisible;
  if (!hasVisible) {
    emptyState.textContent = hasAny
      ? "No entries match your filter."
      : "No entries yet. Add your first one above.";
  }
}

function rowTemplate(t, number) {
  const sign = t.type === "income" ? "+" : "\u2212";
  const amountClass = t.type === "income" ? "credit" : "debit";
  return `
    <div class="ledger-row" data-id="${t.id}">
      <span class="row-no">${String(number).padStart(2, "0")}</span>
      <span class="row-date">${formatDisplayDate(t.date)}</span>
      <span class="row-desc"><span class="row-desc-text">${escapeHtml(t.description)}</span></span>
      <span class="row-cat">${escapeHtml(t.category)}</span>
      <span class="row-amt ${amountClass}">${sign} ${formatCurrency(t.amount)}</span>
      <button type="button" class="row-remove" data-id="${t.id}" aria-label="Remove ${escapeHtml(t.description)}">Remove</button>
    </div>`;
}

function renderTally() {
  const expenseTx = transactions.filter(t => t.type === "expense");
  const total = expenseTx.reduce((sum, t) => sum + t.amount, 0);

  if (total === 0) {
    tallyList.innerHTML = "";
    tallyEmpty.hidden = false;
    return;
  }
  tallyEmpty.hidden = true;

  const byCategory = new Map();
  expenseTx.forEach(t => byCategory.set(t.category, (byCategory.get(t.category) || 0) + t.amount));

  const sorted = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);

  tallyList.innerHTML = sorted.map(([category, amount]) => {
    const pct = Math.round((amount / total) * 100);
    return `
      <div class="tally-item">
        <span class="tally-name">${escapeHtml(category)}</span>
        <span class="tally-track"><span class="tally-fill" style="width:${pct}%"></span></span>
        <span class="tally-amt">${formatCurrency(amount)}</span>
      </div>`;
  }).join("");
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

/* ==============================================================
   EVENT HANDLING
   ============================================================== */

// Type toggle (Expense / Income) — also swaps which categories are offered.
typeButtons.forEach(btn => {
  btn.addEventListener("click", () => {
    activeType = btn.dataset.type;
    typeButtons.forEach(b => {
      const isActive = b === btn;
      b.classList.toggle("is-active", isActive);
      b.setAttribute("aria-pressed", String(isActive));
    });
    populateCategoryOptions(activeType);
  });
});

function populateCategoryOptions(type) {
  const previous = categorySelect.value;
  categorySelect.innerHTML = CATEGORIES[type]
    .map(c => `<option value="${c}">${c}</option>`)
    .join("");
  if (CATEGORIES[type].includes(previous)) categorySelect.value = previous;
}

// Submitting the form adds a new transaction.
form.addEventListener("submit", (e) => {
  e.preventDefault();
  formError.textContent = "";

  const description = descriptionInput.value.trim();
  const amount = parseFloat(amountInput.value);

  if (!description) {
    formError.textContent = "Give the entry a short description.";
    descriptionInput.focus();
    return;
  }
  if (!dateInput.value) {
    formError.textContent = "Pick a date for this entry.";
    dateInput.focus();
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    formError.textContent = "Amount needs to be a number greater than zero.";
    amountInput.focus();
    return;
  }

  const entry = {
    id: uid(),
    createdAt: Date.now(),
    date: dateInput.value,
    description,
    category: categorySelect.value,
    amount: Math.round(amount * 100) / 100,
    type: activeType,
  };

  transactions.push(entry);
  saveTransactions();
  lastAddedId = entry.id;
  render();

  form.reset();
  dateInput.value = toISODate(new Date());
  populateCategoryOptions(activeType);
  descriptionInput.focus();
});

function removeTransaction(id) {
  const row = ledgerBody.querySelector(`[data-id="${id}"]`);
  const finish = () => {
    transactions = transactions.filter(t => t.id !== id);
    saveTransactions();
    render();
  };
  if (row && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    row.classList.add("row-leave");
    row.addEventListener("animationend", finish, { once: true });
  } else {
    finish();
  }
}

// Filter tabs (All / Income / Expenses).
filterTabs.forEach(tab => {
  tab.addEventListener("click", () => {
    activeFilter = tab.dataset.filter;
    filterTabs.forEach(t => {
      const isActive = t === tab;
      t.classList.toggle("is-active", isActive);
      t.setAttribute("aria-selected", String(isActive));
    });
    renderLedger();
  });
});

// Live search across description and category.
searchInput.addEventListener("input", () => {
  searchTerm = searchInput.value;
  renderLedger();
});

// Clear everything, with a confirmation since it can't be undone.
clearAllBtn.addEventListener("click", () => {
  if (transactions.length === 0) return;
  const sure = window.confirm("Clear every entry? This can't be undone.");
  if (!sure) return;
  transactions = [];
  saveTransactions();
  render();
});

// Theme toggle, remembered across visits.
function applyTheme(theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
  themeToggle.setAttribute("aria-label", theme === "dark" ? "Switch to light paper" : "Switch to dark paper");
}

themeToggle.addEventListener("click", () => {
  const next = document.documentElement.classList.contains("dark") ? "light" : "dark";
  applyTheme(next);
  localStorage.setItem(THEME_KEY, next);
});

/* ==============================================================
   INIT
   ============================================================== */

(function init() {
  const savedTheme = localStorage.getItem(THEME_KEY)
    || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  applyTheme(savedTheme);

  dateInput.value = toISODate(new Date());
  populateCategoryOptions(activeType);

  render();
})();
