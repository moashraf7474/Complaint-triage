const CATEGORY_LABELS = {
  delivery: "توصيل",
  payment: "دفع وفواتير",
  product: "المنتج",
  account: "الحساب",
};

const SOURCE_LABELS = {
  ml: "نموذج التصنيف",
  llm: "الذكاء الاصطناعي",
  human: "مراجعة بشرية",
};

const state = {
  tickets: [],
  selectedId: null,
  refreshTimer: null,
  retrainTimer: null,
  retrainJobId: null,
  toastTimer: null,
};

const elements = {
  body: document.querySelector("#tickets-body"),
  total: document.querySelector("#stat-total"),
  high: document.querySelector("#stat-high"),
  pending: document.querySelector("#stat-pending"),
  failed: document.querySelector("#stat-failed"),
  count: document.querySelector("#ticket-count"),
  detailId: document.querySelector("#detail-id"),
  details: document.querySelector("#details-content"),
  form: document.querySelector("#complaint-form"),
  text: document.querySelector("#complaint-text"),
  characterCount: document.querySelector("#character-count"),
  submitButton: document.querySelector("#submit-button"),
  refreshButton: document.querySelector("#refresh-button"),
  themeToggle: document.querySelector("#theme-toggle"),
  toastRegion: document.querySelector("#toast-region"),
  retrainStatus: document.querySelector("#retrain-status"),
};

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    let message = `حصل خطأ (${response.status})`;
    try {
      const error = await response.json();
      if (typeof error.detail === "string") message = error.detail;
    } catch {
      message = `حصل خطأ (${response.status})`;
    }
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

function showToast(message, type = "success") {
  const toast = node("div", `toast ${type}`, message);
  elements.toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 3800);
}

function categoryName(category) {
  return CATEGORY_LABELS[category] || category || "غير محدد";
}

function statusName(status) {
  if (status === "pending") return "قيد المعالجة";
  if (status === "done") return "مكتملة";
  if (status === "llm_failed") return "تعذّر التحليل";
  return status || "غير معروف";
}

function makeBadge(label, className) {
  return node("span", `badge ${className}`, label);
}

function makeSvgIcon(pathData) {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathData);
  icon.append(path);
  return icon;
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-EG", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function setTableMessage(message, loading = false) {
  elements.body.replaceChildren();
  const row = node("tr");
  const cell = node("td", "table-state");
  cell.colSpan = 6;
  if (loading) cell.append(node("span", "loading-spinner"));
  cell.append(document.createTextNode(message));
  row.append(cell);
  elements.body.append(row);
}

function renderStats() {
  const tickets = state.tickets;
  elements.total.textContent = new Intl.NumberFormat("ar-EG").format(tickets.length);
  elements.high.textContent = new Intl.NumberFormat("ar-EG").format(tickets.filter((ticket) => ticket.priority === "high").length);
  elements.pending.textContent = new Intl.NumberFormat("ar-EG").format(tickets.filter((ticket) => ticket.status === "pending").length);
  elements.failed.textContent = new Intl.NumberFormat("ar-EG").format(tickets.filter((ticket) => ticket.status === "llm_failed").length);
  elements.count.textContent = `${new Intl.NumberFormat("ar-EG").format(tickets.length)} شكوى`;
}

function renderTickets() {
  elements.body.replaceChildren();
  if (!state.tickets.length) {
    setTableMessage("لسه مفيش شكاوى مسجلة. ابدأ بإضافة شكوى جديدة.");
    return;
  }

  for (const ticket of state.tickets) {
    const row = node("tr", `ticket-row${ticket.id === state.selectedId ? " selected" : ""}`);
    row.dataset.ticketId = String(ticket.id);
    row.tabIndex = 0;
    row.setAttribute("aria-label", `عرض الشكوى رقم ${ticket.id}`);

    const idCell = node("td");
    const idText = node("span", "ticket-number", `#${ticket.id}`);
    const preview = node("span", "ticket-preview", ticket.text);
    idCell.append(idText, preview);

    const categoryCell = node("td");
    categoryCell.append(makeBadge(categoryName(ticket.category), `category-${ticket.category}`));
    const priorityCell = node("td");
    priorityCell.append(makeBadge(ticket.priority === "high" ? "عالية" : "عادية", ticket.priority === "high" ? "priority-high" : "priority-normal"));
    const statusCell = node("td");
    const statusClass = ticket.status === "pending" ? "status-pending" : ticket.status === "done" ? "status-done" : "status-failed";
    statusCell.append(makeBadge(statusName(ticket.status), statusClass));
    const dateCell = node("td", "", formatDate(ticket.created_at));
    const actionCell = node("td");
    const rowActions = node("div", "row-actions");
    const openButton = node("button", "row-open");
    openButton.type = "button";
    openButton.setAttribute("aria-label", `عرض الشكوى رقم ${ticket.id}`);
    openButton.append(makeSvgIcon("m9 18 6-6-6-6"));
    openButton.addEventListener("click", (event) => {
      event.stopPropagation();
      selectTicket(ticket.id);
    });
    const deleteButton = node("button", "row-delete");
    deleteButton.type = "button";
    deleteButton.setAttribute("aria-label", `حذف الشكوى رقم ${ticket.id}`);
    deleteButton.title = "حذف الشكوى";
    deleteButton.append(makeSvgIcon("M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"));
    deleteButton.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteTicket(ticket, deleteButton);
    });
    rowActions.append(openButton, deleteButton);
    actionCell.append(rowActions);
    row.append(idCell, categoryCell, priorityCell, statusCell, dateCell, actionCell);
    row.addEventListener("click", () => selectTicket(ticket.id));
    row.addEventListener("keydown", (event) => {
      if (event.target.closest("button")) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectTicket(ticket.id);
      }
    });
    elements.body.append(row);
  }
}

function detailSection(label, value, options = {}) {
  const section = node("section", "detail-section");
  const heading = node("div", "detail-label");
  heading.append(node("span", "", label));
  if (options.copy) {
    const copy = node("button", "copy-button", "نسخ الرد");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(value);
        showToast("اتنسخ الرد المقترح.");
      } catch {
        showToast("مش قادرين ننسخ النص. جرّب تحديده ونسخه يدويًا.", "error");
      }
    });
    heading.append(copy);
  }
  section.append(heading, node("p", "detail-text", value || "لسه مفيش بيانات"));
  return section;
}

function renderDetails(ticket) {
  if (!ticket) {
    elements.detailId.textContent = "—";
    elements.details.replaceChildren();
    const placeholder = node("div", "detail-placeholder");
    placeholder.append(
      node("span", "placeholder-icon", "☷"),
      node("strong", "", "اختار شكوى من القائمة"),
      node("p", "", "كل التفاصيل والتحليل هتظهر هنا."),
    );
    elements.details.append(placeholder);
    return;
  }

  elements.detailId.textContent = `#${ticket.id}`;
  elements.details.replaceChildren();
  elements.details.append(detailSection("نص الشكوى", ticket.text));

  const metadataSection = node("section", "detail-section");
  metadataSection.append(node("div", "detail-label", "التصنيف والأولوية"));
  const metadata = node("div", "detail-metadata");
  metadata.append(
    makeBadge(categoryName(ticket.category), `category-${ticket.category}`),
    makeBadge(ticket.priority === "high" ? "أولوية عالية" : "أولوية عادية", ticket.priority === "high" ? "priority-high" : "priority-normal"),
    makeBadge(statusName(ticket.status), ticket.status === "pending" ? "status-pending" : ticket.status === "done" ? "status-done" : "status-failed"),
  );
  metadataSection.append(metadata);
  elements.details.append(metadataSection);

  const confidence = Number.isFinite(Number(ticket.confidence))
    ? new Intl.NumberFormat("ar-EG", { style: "percent", maximumFractionDigits: 1 }).format(ticket.confidence)
    : "—";
  const source = SOURCE_LABELS[ticket.source] || ticket.source || "غير محدد";
  const infoSection = node("section", "detail-section");
  infoSection.append(node("div", "detail-label", "معلومات التحليل"));
  const info = node("div", "detail-metadata");
  info.append(node("span", "source-value", `الثقة: ${confidence}`), node("span", "source-value", `المصدر: ${source}`));
  infoSection.append(info);
  elements.details.append(infoSection);

  elements.details.append(detailSection("ملخص الشكوى", ticket.summary));
  if (ticket.suggested_reply) {
    elements.details.append(detailSection("الرد المقترح", ticket.suggested_reply, { copy: true }));
  } else {
    elements.details.append(detailSection("الرد المقترح", ticket.status === "pending" ? "الرد بيتجهز..." : "لا يوجد رد مقترح."));
  }

  const actions = node("div", "detail-actions");
  const categoryControl = node("div", "category-control");
  const select = document.createElement("select");
  select.setAttribute("aria-label", "اختار التصنيف الجديد");
  for (const [value, label] of Object.entries(CATEGORY_LABELS)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    option.selected = ticket.category === value;
    select.append(option);
  }
  const saveCategory = node("button", "button button-secondary", "تغيير التصنيف");
  saveCategory.type = "button";
  saveCategory.addEventListener("click", () => updateCategory(ticket.id, select.value, saveCategory));
  categoryControl.append(select, saveCategory);

  const actionButtons = node("div", "detail-action-buttons");
  const retryButton = node("button", "button button-secondary", "إعادة تحليل الشكوى");
  retryButton.type = "button";
  retryButton.append(makeActionIcon("↻"));
  retryButton.addEventListener("click", () => retryTicket(ticket.id, retryButton));
  const retrainButton = node("button", "button button-danger", "إعادة تدريب النموذج");
  retrainButton.type = "button";
  retrainButton.append(makeActionIcon("⚙"));
  retrainButton.addEventListener("click", () => retrainModel(retrainButton));
  actionButtons.append(retryButton, retrainButton);
  const deleteButton = node("button", "button button-danger detail-delete", "حذف الشكوى");
  deleteButton.type = "button";
  deleteButton.append(makeSvgIcon("M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"));
  deleteButton.addEventListener("click", () => deleteTicket(ticket, deleteButton));
  actions.append(
    categoryControl,
    actionButtons,
    node("p", "retrain-note", "التدريب بيضيف التصحيحات البشرية لبياناته. تأثير النموذج بيكون على الشكاوى الجديدة فقط؛ الشكاوى القديمة مش بتتغير."),
    deleteButton,
  );
  elements.details.append(actions);
}

function makeActionIcon(glyph) {
  return node("span", "", glyph);
}

async function loadTickets(focusId = null, quiet = false) {
  if (!quiet) setTableMessage("بنحمّل الشكاوى...", true);
  try {
    state.tickets = await request("/tickets?limit=100");
    if (focusId !== null) state.selectedId = focusId;
    if (!state.tickets.some((ticket) => ticket.id === state.selectedId)) {
      state.selectedId = state.tickets.length ? state.tickets[0].id : null;
    }
    renderStats();
    renderTickets();
    renderDetails(state.tickets.find((ticket) => ticket.id === state.selectedId));
    scheduleRefresh();
    return true;
  } catch (error) {
    if (!quiet || state.tickets.length === 0) setTableMessage("مقدرناش نحمّل الشكاوى. راجع اتصالك وحاول تاني.");
    scheduleRefresh();
    if (!quiet) showToast(error.message || "حصل خطأ أثناء تحميل الشكاوى.", "error");
    return false;
  }
}

async function selectTicket(ticketId) {
  state.selectedId = ticketId;
  renderTickets();
  const existing = state.tickets.find((ticket) => ticket.id === ticketId);
  renderDetails(existing);
  try {
    const ticket = await request(`/tickets/${ticketId}`);
    const index = state.tickets.findIndex((item) => item.id === ticketId);
    if (index >= 0) state.tickets[index] = ticket;
    renderDetails(ticket);
    renderTickets();
  } catch (error) {
    showToast(error.message || "مقدرناش نحمّل تفاصيل الشكوى.", "error");
  }
}

function scheduleRefresh() {
  window.clearTimeout(state.refreshTimer);
  if (state.tickets.some((ticket) => ticket.status === "pending")) {
    state.refreshTimer = window.setTimeout(() => loadTickets(null, true), 4000);
  }
}

async function updateCategory(ticketId, category, button) {
  button.disabled = true;
  try {
    const ticket = await request(`/tickets/${ticketId}`, {
      method: "PATCH",
      body: JSON.stringify({ category }),
    });
    const index = state.tickets.findIndex((item) => item.id === ticketId);
    if (index >= 0) state.tickets[index] = ticket;
    renderStats();
    renderTickets();
    renderDetails(ticket);
    showToast("اتحدّث تصنيف الشكوى.");
  } catch (error) {
    showToast(error.message || "مقدرناش نغيّر التصنيف.", "error");
  } finally {
    button.disabled = false;
  }
}

async function retryTicket(ticketId, button) {
  button.disabled = true;
  try {
    await request(`/tickets/${ticketId}/retry`, { method: "POST" });
    showToast("بدأنا تحليل الشكوى من جديد.");
    await loadTickets(ticketId, true);
  } catch (error) {
    showToast(error.message || "مقدرناش نعيد تحليل الشكوى.", "error");
  } finally {
    button.disabled = false;
  }
}

async function retrainModel(button) {
  const confirmed = window.confirm("هتبدأ إعادة تدريب النموذج باستخدام التصحيحات البشرية. النتيجة هتأثر على الشكاوى الجديدة فقط، والشكاوى القديمة مش هتتغير. متأكد؟");
  if (!confirmed) return;
  button.disabled = true;
  try {
    window.clearTimeout(state.retrainTimer);
    const job = await request("/retrain", { method: "POST" });
    state.retrainJobId = job.job_id;
    renderRetrainStatus({ status: "running" });
    showToast("طلب إعادة التدريب اتضاف لقائمة المهام.");
    await pollRetrain(job.job_id);
  } catch (error) {
    renderRetrainStatus({ status: "failed", reason: error.message || "مقدرناش نبدأ إعادة التدريب." });
    showToast(error.message || "مقدرناش نبدأ إعادة التدريب.", "error");
  } finally {
    button.disabled = false;
  }
}

function renderRetrainStatus(jobStatus) {
  const panel = elements.retrainStatus;
  panel.hidden = false;
  panel.className = `retrain-progress retrain-${jobStatus.status}`;
  panel.replaceChildren();

  const heading = node("div", "retrain-status-heading");
  const title = jobStatus.status === "running" ? "إعادة التدريب جارية" : jobStatus.status === "succeeded" ? "اكتمل التدريب بنجاح" : "فشل التدريب";
  heading.append(node("strong", "", title));
  panel.append(heading);

  if (jobStatus.status === "succeeded" && jobStatus.result) {
    const metrics = node("div", "retrain-metrics");
    metrics.append(
      node("span", "", `عدد الصفوف: ${new Intl.NumberFormat("ar-EG").format(jobStatus.result.rows)}`),
      node("span", "", `التصحيحات البشرية: ${new Intl.NumberFormat("ar-EG").format(jobStatus.result.corrections)}`),
      node("span", "", `دقة التحقق: ${new Intl.NumberFormat("ar-EG", { style: "percent", maximumFractionDigits: 1 }).format(jobStatus.result.cv_accuracy)}`),
    );
    panel.append(metrics);
  } else if (jobStatus.status === "failed") {
    panel.append(node("p", "retrain-reason", jobStatus.reason || "تعذّر إكمال مهمة التدريب."));
  } else {
    panel.append(node("p", "retrain-reason", "بنحدّث حالة المهمة تلقائيًا. التدريب لا يغيّر الشكاوى القديمة."));
  }
}

async function pollRetrain(jobId) {
  if (state.retrainJobId !== jobId) return;
  try {
    const jobStatus = await request(`/retrain/${encodeURIComponent(jobId)}`);
    renderRetrainStatus(jobStatus);
    if (jobStatus.status === "running") {
      state.retrainTimer = window.setTimeout(() => pollRetrain(jobId), 1200);
    } else {
      state.retrainJobId = null;
      if (jobStatus.status === "succeeded") {
        showToast("اكتمل تدريب النموذج.");
      } else {
        showToast(jobStatus.reason || "فشل تدريب النموذج.", "error");
      }
    }
  } catch (error) {
    state.retrainJobId = null;
    renderRetrainStatus({ status: "failed", reason: error.message || "مقدرناش نجيب نتيجة التدريب." });
    showToast(error.message || "مقدرناش نجيب نتيجة التدريب.", "error");
  }
}

async function deleteTicket(ticket, button) {
  const humanWarning = ticket.source === "human"
    ? "\n\nتنبيه: دي شكوى متصححة يدويًا، وحذفها هيشيلها من بيانات التدريب المستقبلية."
    : "";
  if (!window.confirm(`متأكد إنك عايز تحذف الشكوى رقم ${ticket.id}؟${humanWarning}`)) return;

  button.disabled = true;
  try {
    await request(`/tickets/${ticket.id}`, { method: "DELETE" });
    state.tickets = state.tickets.filter((item) => item.id !== ticket.id);
    if (state.selectedId === ticket.id) state.selectedId = null;
    renderStats();
    renderTickets();
    renderDetails(state.tickets.find((item) => item.id === state.selectedId));
    await loadTickets(null, true);
    showToast("اتحذفت الشكوى واتحدّثت الإحصائيات.");
  } catch (error) {
    showToast(error.message || "مقدرناش نحذف الشكوى.", "error");
  } finally {
    button.disabled = false;
  }
}

elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = elements.text.value.trim();
  if (text.length < 3) {
    showToast("اكتب تفاصيل الشكوى (٣ أحرف على الأقل).", "error");
    elements.text.focus();
    return;
  }
  elements.submitButton.disabled = true;
  try {
    const ticket = await request("/tickets", {
      method: "POST",
      body: JSON.stringify({ text }),
    });
    elements.form.reset();
    elements.characterCount.textContent = "٠ / ٢٠٠٠";
    showToast("اتسجلت الشكوى بنجاح.");
    await loadTickets(ticket.id, true);
  } catch (error) {
    showToast(error.message || "مقدرناش نسجل الشكوى.", "error");
  } finally {
    elements.submitButton.disabled = false;
  }
});

elements.text.addEventListener("input", () => {
  elements.characterCount.textContent = `${new Intl.NumberFormat("ar-EG").format(elements.text.value.length)} / ٢٠٠٠`;
});
elements.refreshButton.addEventListener("click", () => loadTickets());
elements.themeToggle.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = nextTheme;
  window.localStorage.setItem("complaint-dashboard-theme", nextTheme);
});

try {
  const savedTheme = window.localStorage.getItem("complaint-dashboard-theme");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = savedTheme || (prefersDark ? "dark" : "light");
} catch {
  document.documentElement.dataset.theme = "light";
}

loadTickets();
