import { parseBookFile, serializeBook } from "./bookfile.js";
import { deleteFair, deleteOrder, deleteProduct, loadBook, replaceBook, saveClient, saveFair, saveOrder, saveProduct } from "./db.js";
import {
  computeTotals,
  currentMonth,
  formatMoney,
  moneyInput,
  monthTitle,
  roundMoney,
  shiftMonth,
  showDate,
  todayISO,
  wholeQuantity,
  wholeStock,
} from "./money.js";

const app = document.querySelector("#app");

const state = {
  view: "orders",
  period: "month",
  month: currentMonth(),
  book: null,
  orderId: null,
  orderBack: "orders",
  orderDraft: null,
  restoreSheet: null,
  restoreDraft: false,
  productId: null,
  productOrigin: "products",
  prefillName: "",
  clientOrigin: "clients",
  clientId: null,
  fairId: null,
  flash: null,
  dialog: null,
  loadError: "",
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
  });
}

function clientName(clientId) {
  return state.book.clients.find((client) => client.id === clientId)?.name || "Без имени";
}

function productName(productId) {
  return state.book.products.find((product) => product.id === productId)?.name || "Товар удалён";
}

function ordersWord(count) {
  const ten = count % 10;
  const hundred = count % 100;
  if (ten === 1 && hundred !== 11) return "заказ";
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return "заказа";
  return "заказов";
}

function orderTitle(order) {
  return order.title || productName(order.productId);
}

function sortedOrders() {
  return [...state.book.orders].sort(
    (a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt),
  );
}

function monthOrders() {
  return sortedOrders().filter((order) => order.date.startsWith(state.month));
}

function flashHtml() {
  if (!state.flash) return "";
  return `<p class="banner ${state.flash.kind === "ok" ? "ok" : "err"}">${esc(state.flash.text)}</p>`;
}

function bookIcon() {
  return `<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 4.8h5.1A2.7 2.7 0 0 1 12.8 7.5V19a2.1 2.1 0 0 0-2.1-2.1H5V4.8Z"></path>
    <path d="M19 4.8h-5.1A2.7 2.7 0 0 0 11.2 7.5V19a2.1 2.1 0 0 1 2.1-2.1H19V4.8Z"></path>
  </svg>`;
}

function nav(current) {
  const item = (view, label) => {
    const here = current === view ? ' aria-current="page"' : "";
    return `<button type="button" data-action="nav" data-view="${view}"${here}>${label}</button>`;
  };
  const bookHere = current === "book" ? ' aria-current="page"' : "";
  return `<nav class="nav">${item("orders", "Заказы")}${item("products", "Товары")}${item("clients", "Клиенты")}${item("fair", "Ярмарка")}<button type="button" data-action="nav" data-view="book" aria-label="Книга"${bookHere}>${bookIcon()}</button></nav>`;
}

function dockStack(formId, back) {
  return `<div class="dock dock-stack">
    <button type="submit" form="${formId}" class="primary">Сохранить</button>
    ${back}
  </div>`;
}

function dock(current) {
  if (state.view === "order") {
    const label = state.orderBack === "client" ? "К клиенту" : "К заказам";
    const backView = state.orderBack === "client" ? "client" : "orders";
    return dockStack("order-form", `<button type="button" class="ghost" data-action="nav" data-view="${backView}">${label}</button>`);
  }
  if (state.view === "product" && state.productOrigin === "order") {
    return dockStack("product-form", `<button type="button" class="ghost" data-action="back-to-sheet" data-sheet="product">К выбору товара</button>`);
  }
  if (state.view === "product") {
    return dockStack("product-form", `<button type="button" class="ghost" data-action="nav" data-view="products">К товарам</button>`);
  }
  if (state.view === "new-client" && state.clientOrigin === "order") {
    return dockStack("client-form", `<button type="button" class="ghost" data-action="back-to-sheet" data-sheet="client">К выбору клиента</button>`);
  }
  if (state.view === "new-client") {
    return dockStack("client-form", `<button type="button" class="ghost" data-action="nav" data-view="clients">К клиентам</button>`);
  }
  if (state.view === "client") {
    return `<div class="dock"><button type="button" class="primary" data-action="nav" data-view="clients">К клиентам</button></div>`;
  }
  if (state.view === "fair-item") {
    return dockStack("fair-form", `<button type="button" class="ghost" data-action="nav" data-view="fair">К ярмарке</button>`);
  }
  const create = {
    orders: ["new-order", "Новый заказ"],
    products: ["new-product", "Новый товар"],
    clients: ["new-client", "Новый клиент"],
    fair: ["new-fair", "Новая запись"],
  }[state.view];
  if (create) {
    return `<div class="dock dock-stack">
      <button type="button" class="primary" data-action="${create[0]}">${create[1]}</button>
      ${nav(current)}
    </div>`;
  }
  return nav(current);
}

function dialogHtml() {
  if (!state.dialog) return "";
  return `<div class="dialog-back">
    <div class="dialog" role="dialog" aria-modal="true">
      <h2>${esc(state.dialog.title)}</h2>
      <p>${esc(state.dialog.text)}</p>
      <div class="dialog-actions">
        <button type="button" data-action="dialog-no">Отмена</button>
        <button type="button" class="primary" data-action="dialog-yes">${esc(state.dialog.confirm)}</button>
      </div>
    </div>
  </div>`;
}

function shell(title, body, current) {
  const tall = ["orders", "order", "products", "product", "clients", "new-client", "fair", "fair-item"].includes(state.view) ? " shell-tall" : "";
  const note = state.view === "fair" ? `<p class="fair-note">Для статистики внесите в заказы и очистите</p>` : "";
  app.innerHTML = `<div class="shell${tall}">
    <header class="top${note ? " fair-top" : ""}"><h1 class="brand">${esc(title)}</h1>${note}</header>
    ${flashHtml()}
    ${body}
    ${dock(current)}
    ${dialogHtml()}
  </div>`;
}

function periodOrders() {
  if (state.period === "year") {
    return sortedOrders().filter((order) => order.date.startsWith(state.month.slice(0, 4)));
  }
  return monthOrders();
}

function orderButton(order) {
  const sold = order.status === "sold";
  const result = sold
    ? `Прибыль ${formatMoney(order.profit)}`
    : `Если продать ${formatMoney(order.itemTotal - order.materialsCost)}`;
  return `<button type="button" class="list-btn" data-action="open-order" data-id="${esc(order.id)}">
    <b>${esc(clientName(order.clientId))}</b>
    <span class="badge ${sold ? "sold" : "work"}">${sold ? "Продано" : "В работе"}</span>
    <span class="sum">${esc(formatMoney(order.itemTotal))}</span>
    <span class="meta">${esc(showDate(order.date))} · ${esc(orderTitle(order))} · ${order.quantity} шт. · ${esc(result)}</span>
  </button>`;
}

function renderOrders() {
  const orders = periodOrders();
  let income = 0;
  let profit = 0;
  let pending = 0;
  for (const order of orders) {
    if (order.status === "sold") {
      income += order.income;
      profit += order.profit;
    } else {
      pending += order.itemTotal;
    }
  }
  const yearMode = state.period === "year";
  const step = yearMode ? 12 : 1;
  const title = yearMode ? state.month.slice(0, 4) : monthTitle(state.month);
  const rows = orders.length
    ? `<div class="list">${orders.map(orderButton).join("")}</div>`
    : `<p class="empty">${yearMode ? "В этом году записей ещё нет." : "В этом месяце записей ещё нет."}</p>`;

  shell(
    "Учёт",
    `<div class="period">
      <button type="button" data-action="period" data-period="month" aria-pressed="${!yearMode}">Месяц</button>
      <button type="button" data-action="period" data-period="year" aria-pressed="${yearMode}">Год</button>
    </div>
    <div class="month-row">
      <button type="button" class="icon-btn" data-action="month" data-delta="-${step}" aria-label="Назад">‹</button>
      <h2>${esc(title)}</h2>
      <button type="button" class="icon-btn" data-action="month" data-delta="${step}" aria-label="Вперёд">›</button>
    </div>
    <section class="ledger">
      <div class="figure"><span>Доход</span><strong>${esc(formatMoney(income))}</strong></div>
      <div class="figure"><span>Чистая прибыль</span><strong>${esc(formatMoney(profit))}</strong></div>
    </section>
    ${pending ? `<p class="aside">Ещё не продано на ${esc(formatMoney(pending))}</p>` : ""}
    ${rows}`,
    "orders",
  );
}

function choiceSheet({ kind, title, selectedName, empty, rows }) {
  const pickerLabel = selectedName || (kind === "client" ? "Выбрать клиента" : "Выбрать товар");
  return `<input type="hidden" name="${kind}Name" value="${esc(selectedName)}">
    <span class="field-label">${title}</span>
    <button type="button" class="picker" data-${kind}-picker data-action="open-${kind}-sheet">${esc(pickerLabel)}</button>
    <div class="sheet" data-${kind}-sheet hidden>
      <div class="sheet-head"><h2>${title}</h2></div>
      <input data-${kind}-search placeholder="Найти" autocomplete="off">
      <div class="list">${rows || `<p class="empty">${empty}</p>`}</div>
      <button type="button" class="primary" data-action="create-${kind}">Создать новый</button>
      <button type="button" class="ghost" data-action="close-${kind}-sheet">К заказу</button>
    </div>`;
}

function clientChoices(selectedName) {
  const clients = [...state.book.clients].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const rows = clients
    .map((client) => `<button type="button" class="list-btn" data-action="pick-client" data-name="${esc(client.name)}"><b>${esc(client.name)}</b></button>`)
    .join("");
  return choiceSheet({
    kind: "client",
    title: "Клиент",
    selectedName,
    empty: "Пока нет клиентов.",
    rows,
  });
}

function productChoices(selectedName) {
  const products = [...state.book.products].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const rows = products
    .map((product) => {
      const stock = product.trackStock ? `В наличии ${product.stock} шт.` : "Наличие не ведётся";
      return `<button type="button" class="product-row" data-action="pick-product" data-name="${esc(product.name)}">
        <b>${esc(product.name)}</b>
        <span class="sum">${esc(formatMoney(product.price))}</span>
        <span class="meta">${esc(stock)}</span>
      </button>`;
    })
    .join("");
  return choiceSheet({
    kind: "product",
    title: "Товар",
    selectedName,
    empty: "Пока нет товаров.",
    rows,
  });
}

function renderOrderForm() {
  const order = state.orderId ? state.book.orders.find((item) => item.id === state.orderId) : null;
  const status = order?.status || "work";
  const product = order ? state.book.products.find((item) => item.id === order.productId) : null;
  shell(
    order ? "Заказ" : "Новый заказ",
    `<form class="form" id="order-form" data-form="order" data-status="${status}" data-price-touched="${order ? "1" : "0"}">
      <label>Дата<input name="date" type="date" value="${esc(order?.date || todayISO())}" required></label>
      ${clientChoices(order ? clientName(order.clientId) : "")}
      <label>Заказ<input name="title" value="${esc(order?.title || "")}" placeholder="Платье на выпускной" autocomplete="off"></label>
      ${productChoices(product?.name || "")}
      <label>Количество в заказе<input name="quantity" inputmode="numeric" value="${order?.quantity ?? 1}" required></label>
      <label>Цена товара<input name="unitPrice" inputmode="decimal" value="${esc(moneyInput(order?.unitPrice ?? product?.price ?? 0))}" required></label>
      <label>Стоимость расходных материалов<input name="materialsCost" inputmode="decimal" value="${esc(moneyInput(order?.materialsCost ?? 0))}"></label>
      <div class="choice">
        <button type="button" data-action="status" data-status="work" aria-pressed="${status === "work"}">В работе</button>
        <button type="button" data-action="status" data-status="sold" aria-pressed="${status === "sold"}">Продано</button>
      </div>
      <p class="preview" data-preview></p>
      <label>Заметка<textarea name="note">${esc(order?.note || "")}</textarea></label>
      ${order ? `<button class="danger" type="button" data-action="delete-order" data-id="${esc(order.id)}">Удалить заказ</button>` : ""}
    </form>`,
    "orders",
  );
  const form = app.querySelector("[data-form=order]");
  updatePreview(form);
}

function updatePreview(form) {
  const preview = form.querySelector("[data-preview]");
  const totals = computeTotals({
    quantity: form.quantity.value,
    unitPrice: form.unitPrice.value,
    materialsCost: form.materialsCost.value,
    status: form.dataset.status,
  });
  if (!totals || !wholeQuantity(form.quantity.value)) {
    preview.textContent = "Укажите количество и цену, и здесь появится расчёт.";
    return;
  }
  if (form.dataset.status === "sold") {
    preview.textContent = `Стоимость изделия ${formatMoney(totals.itemTotal)}. Доход ${formatMoney(totals.income)}. Чистая прибыль ${formatMoney(totals.profit)}.`;
    return;
  }
  preview.textContent = `Стоимость изделия ${formatMoney(totals.itemTotal)}. Пока в работе: если продать, прибыль ${formatMoney(totals.expectedProfit)}.`;
}

function renderProducts() {
  const products = [...state.book.products].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const rows = products.length
    ? `<div class="list">${products
        .map((product) => {
          const stock = product.trackStock ? `В наличии ${product.stock} шт.` : "Наличие не ведётся";
          return `<button type="button" class="product-row" data-action="open-product" data-id="${esc(product.id)}">
            <b>${esc(product.name)}</b>
            <span class="sum">${esc(formatMoney(product.price))}</span>
            <span class="meta">${esc(stock)}</span>
          </button>`;
        })
        .join("")}</div>`
    : `<p class="empty">Товаров пока нет. Их можно завести здесь или прямо из заказа.</p>`;
  shell(
    "Товары",
    rows,
    "products",
  );
}

function renderProductForm() {
  const product = state.productId ? state.book.products.find((item) => item.id === state.productId) : null;
  const tracked = Boolean(product?.trackStock);
  shell(
    product ? "Товар" : "Новый товар",
    `<form class="form" id="product-form" data-form="product">
      <label>Название<input name="name" value="${esc(product?.name || state.prefillName)}" autocomplete="off" required></label>
      <label>Цена товара<input name="price" inputmode="decimal" value="${esc(moneyInput(product?.price ?? 0))}" required></label>
      <label class="check"><input name="trackStock" type="checkbox" ${tracked ? "checked" : ""}> Вести наличие</label>
      <label data-stock ${tracked ? "" : "hidden"}>Сколько есть<input name="stock" inputmode="numeric" value="${product?.stock ?? 0}"></label>
      ${product ? `<button class="danger" type="button" data-action="delete-product" data-id="${esc(product.id)}">Удалить товар</button>` : ""}
    </form>`,
    "products",
  );
}

function renderNewClient() {
  shell(
    "Новый клиент",
    `<form class="form" id="client-form" data-form="client">
      <label>Клиент<input name="name" value="${esc(state.prefillName)}" autocomplete="off" required></label>
    </form>`,
    "clients",
  );
}

function renderClients() {
  const clients = [...state.book.clients].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const rows = clients.length
    ? `<div class="list">${clients
        .map((client) => {
          const orders = state.book.orders.filter((order) => order.clientId === client.id);
          const profit = orders.reduce((sum, order) => sum + (order.status === "sold" ? order.profit : 0), 0);
          return `<button type="button" class="list-btn" data-action="open-client" data-id="${esc(client.id)}">
            <b>${esc(client.name)}</b>
            <span class="sum">${esc(formatMoney(profit))}</span>
            <span class="meta">${orders.length} ${ordersWord(orders.length)} · прибыль по проданным</span>
          </button>`;
        })
        .join("")}</div>`
    : `<p class="empty">Клиентов пока нет. Их можно завести здесь или прямо из заказа.</p>`;
  shell(
    "Клиенты",
    rows,
    "clients",
  );
}

function renderClient() {
  const client = state.book.clients.find((item) => item.id === state.clientId);
  const orders = sortedOrders().filter((order) => order.clientId === state.clientId);
  let income = 0;
  let profit = 0;
  for (const order of orders) {
    if (order.status === "sold") {
      income += order.income;
      profit += order.profit;
    }
  }
  const rows = orders.length
    ? `<div class="list">${orders.map(orderButton).join("")}</div>`
    : `<p class="empty">У этого клиента пока нет заказов.</p>`;
  shell(
    client?.name || "Клиент",
    `<section class="ledger">
      <div class="figure"><span>Доход</span><strong>${esc(formatMoney(income))}</strong></div>
      <div class="figure"><span>Чистая прибыль</span><strong>${esc(formatMoney(profit))}</strong></div>
    </section>
    ${rows}`,
    "clients",
  );
}

function fairTotal(items) {
  const kopecks = items.reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
  return kopecks / 100;
}

function renderFair() {
  const items = [...(state.book.fair || [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const rows = items.length
    ? `<div class="list">${items
        .map(
          (item) => `<button type="button" class="list-btn fair-row" data-action="open-fair" data-id="${esc(item.id)}">
            <b>${esc(item.name)}</b>
            ${item.quantity ? `<span class="meta">${item.quantity} шт.</span>` : ""}
            <span class="sum">${esc(formatMoney(item.amount))}</span>
          </button>`,
        )
        .join("")}</div>`
    : `<p class="empty">Пока ничего не записано.</p>`;
  shell(
    "Ярмарка",
    `<section class="ledger">
      <div class="figure fair-total"><span>Накоплено</span><strong>${esc(formatMoney(fairTotal(items)))}</strong></div>
    </section>
    ${rows}`,
    "fair",
  );
}

function renderFairForm() {
  const item = state.fairId ? (state.book.fair || []).find((entry) => entry.id === state.fairId) : null;
  shell(
    item ? "Запись" : "Новая запись",
    `<form class="form" id="fair-form" data-form="fair">
      <label>Товар<input name="name" value="${esc(item?.name || "")}" placeholder="Название с ярмарки" autocomplete="off" required></label>
      <label>Количество<input name="quantity" inputmode="numeric" value="${item?.quantity ?? ""}" placeholder="Необязательно" autocomplete="off"></label>
      <label>Сумма<input name="amount" inputmode="decimal" value="${item ? esc(moneyInput(item.amount)) : ""}" required></label>
      ${item ? `<button class="danger" type="button" data-action="delete-fair" data-id="${esc(item.id)}">Удалить запись</button>` : ""}
    </form>`,
    "fair",
  );
}

function renderBook() {
  shell(
    "Книга",
    `<section class="panel">
      <div class="counts">
        <div><strong>${state.book.clients.length}</strong><span>клиентов</span></div>
        <div><strong>${state.book.products.length}</strong><span>товаров</span></div>
        <div><strong>${state.book.orders.length}</strong><span>заказов</span></div>
        <div><strong>${(state.book.fair || []).length}</strong><span>ярмарка</span></div>
      </div>
      <p>Файл — это вся книга: клиенты, товары, заказы, ярмарка и уже посчитанные суммы. Отправьте его себе в сообщение. С нового телефона или после смены ссылки загрузите этот же файл обратно.</p>
      <button type="button" class="primary" data-action="export">Выгрузить файл</button>
      <button type="button" class="danger" data-action="pick-file">Загрузить файл</button>
      <input data-file type="file" accept="application/json,.json" hidden>
    </section>`,
    "book",
  );
}

function render() {
  if (state.loadError) {
    app.innerHTML = `<div class="shell"><h1 class="brand">Учёт</h1><p class="banner err">${esc(state.loadError)}</p></div>`;
    return;
  }
  if (!state.book) {
    app.innerHTML = `<div class="shell"><h1 class="brand">Учёт</h1><p class="quiet">Открываю книгу…</p></div>`;
    return;
  }
  if (state.view === "order") renderOrderForm();
  else if (state.view === "products") renderProducts();
  else if (state.view === "product") renderProductForm();
  else if (state.view === "clients") renderClients();
  else if (state.view === "client") renderClient();
  else if (state.view === "new-client") renderNewClient();
  else if (state.view === "fair") renderFair();
  else if (state.view === "fair-item") renderFairForm();
  else if (state.view === "book") renderBook();
  else renderOrders();
  if (state.view === "order" && (state.restoreSheet || state.restoreDraft)) {
    const sheet = state.restoreSheet;
    state.restoreSheet = null;
    state.restoreDraft = false;
    restoreOrderDraft(sheet);
  }
  window.scrollTo(0, 0);
}

function readOrderForm(form) {
  return {
    date: form.date.value,
    clientName: form.clientName.value,
    title: form.title.value,
    productName: form.productName.value,
    quantity: form.quantity.value,
    unitPrice: form.unitPrice.value,
    materialsCost: form.materialsCost.value,
    note: form.note.value,
    status: form.dataset.status,
    priceTouched: form.dataset.priceTouched,
  };
}

function restoreOrderDraft(sheet) {
  const draft = state.orderDraft;
  const form = app.querySelector("[data-form=order]");
  if (!draft || !form) return;
  form.date.value = draft.date;
  form.clientName.value = draft.clientName;
  form.querySelector("[data-client-picker]").textContent = draft.clientName || "Выбрать клиента";
  form.title.value = draft.title;
  form.productName.value = draft.productName;
  form.querySelector("[data-product-picker]").textContent = draft.productName || "Выбрать товар";
  form.quantity.value = draft.quantity;
  form.unitPrice.value = draft.unitPrice;
  form.materialsCost.value = draft.materialsCost;
  form.note.value = draft.note;
  form.dataset.status = draft.status;
  form.dataset.priceTouched = draft.priceTouched;
  for (const button of form.querySelectorAll("[data-action=status]")) {
    button.setAttribute("aria-pressed", String(button.dataset.status === draft.status));
  }
  if (sheet) form.querySelector(`[data-${sheet}-sheet]`).hidden = false;
  updatePreview(form);
}

function leaveOrderFor(form, nextView) {
  state.orderDraft = readOrderForm(form);
  state.prefillName = form.querySelector(`[data-${nextView === "product" ? "product" : "client"}-search]`).value.trim();
  state.view = nextView;
  state.flash = null;
  render();
}

function chooseClient(form, name) {
  form.clientName.value = name;
  form.querySelector("[data-client-picker]").textContent = name;
  form.querySelector("[data-client-sheet]").hidden = true;
}

function chooseProduct(form, name) {
  form.productName.value = name;
  form.querySelector("[data-product-picker]").textContent = name;
  const known = state.book.products.find((product) => product.name.toLowerCase() === name.toLowerCase());
  if (known && form.dataset.priceTouched !== "1") form.unitPrice.value = moneyInput(known.price);
  form.querySelector("[data-product-sheet]").hidden = true;
  updatePreview(form);
}

function showError(error) {
  state.flash = { kind: "err", text: error.message || "Не удалось сохранить" };
  render();
}

async function refresh(view) {
  state.book = await loadBook();
  state.view = view;
  state.dialog = null;
  render();
}

async function submitOrder(form) {
  state.orderDraft = readOrderForm(form);
  state.restoreDraft = true;
  await saveOrder({
    id: state.orderId,
    date: form.date.value,
    clientName: form.clientName.value,
    title: form.title.value,
    productName: form.productName.value,
    quantity: form.quantity.value,
    unitPrice: form.unitPrice.value,
    materialsCost: form.materialsCost.value,
    note: form.note.value,
    status: form.dataset.status,
  });
  state.orderDraft = null;
  state.restoreDraft = false;
  state.flash = { kind: "ok", text: "Заказ сохранён" };
  await refresh(state.orderBack === "client" ? "client" : "orders");
}

async function submitClient(form) {
  state.prefillName = form.name.value;
  await saveClient({ name: form.name.value });
  state.prefillName = "";
  state.flash = { kind: "ok", text: "Клиент сохранён" };
  if (state.clientOrigin === "order") {
    state.book = await loadBook();
    state.view = "order";
    state.restoreSheet = "client";
    state.clientOrigin = "clients";
    state.dialog = null;
    render();
    return;
  }
  await refresh("clients");
}

async function submitFair(form) {
  const amount = roundMoney(form.amount.value);
  if (amount == null) throw new Error("Проверьте сумму");
  const rawQuantity = form.quantity.value.trim();
  const quantity = rawQuantity ? wholeQuantity(rawQuantity) : null;
  if (rawQuantity && quantity == null) throw new Error("Проверьте количество");
  await saveFair({ id: state.fairId, name: form.name.value, amount, quantity });
  state.fairId = null;
  state.flash = { kind: "ok", text: "Запись сохранена" };
  await refresh("fair");
}

async function submitProduct(form) {
  const price = roundMoney(form.price.value);
  const trackStock = form.trackStock.checked;
  const stock = trackStock ? wholeStock(form.stock.value) : 0;
  state.prefillName = form.name.value;
  if (price == null) throw new Error("Проверьте цену товара");
  if (trackStock && stock == null) throw new Error("Укажите, сколько штук есть");
  await saveProduct({
    id: state.productId,
    name: form.name.value,
    price,
    trackStock,
    stock,
  });
  state.prefillName = "";
  state.flash = { kind: "ok", text: "Товар сохранён" };
  if (state.productOrigin === "order") {
    state.book = await loadBook();
    state.productId = null;
    state.productOrigin = "products";
    state.view = "order";
    state.restoreSheet = "product";
    state.dialog = null;
    render();
    return;
  }
  await refresh("products");
}

async function exportFile() {
  const json = serializeBook(state.book);
  const name = `uchet-${todayISO()}.json`;
  const file = new File([json], name, { type: "application/json" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Книга учёта" });
      return;
    }
  } catch (error) {
    if (error.name === "AbortError") return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
  state.flash = { kind: "ok", text: "Файл сохранён" };
  render();
}

app.addEventListener("pointerdown", (event) => {
  const sheet = event.target.closest(".sheet");
  if (!sheet || event.target.closest("button, input, textarea")) return;
  sheet.querySelector("[data-client-search], [data-product-search]")?.blur();
});

app.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  if (action === "nav") {
    state.view = target.dataset.view;
    if (state.view !== "order") {
      state.orderId = null;
      state.orderDraft = null;
    }
    if (state.view !== "product") state.productId = null;
    state.productOrigin = "products";
    state.clientOrigin = "clients";
    state.prefillName = "";
    if (state.view !== "client") state.clientId = null;
    if (state.view !== "fair-item") state.fairId = null;
    state.flash = null;
    render();
  } else if (action === "period") {
    state.period = target.dataset.period;
    render();
  } else if (action === "month") {
    state.month = shiftMonth(state.month, Number(target.dataset.delta));
    render();
  } else if (action === "new-order") {
    state.orderBack = "orders";
    state.view = "order";
    state.orderId = null;
    state.orderDraft = null;
    state.flash = null;
    render();
  } else if (action === "open-order") {
    state.orderBack = state.view === "client" ? "client" : "orders";
    state.view = "order";
    state.orderId = target.dataset.id;
    state.orderDraft = null;
    state.flash = null;
    render();
  } else if (action === "open-client") {
    state.view = "client";
    state.clientId = target.dataset.id;
    state.flash = null;
    render();
  } else if (action === "open-client-sheet" || action === "open-product-sheet") {
    const kind = action === "open-client-sheet" ? "client" : "product";
    const sheet = target.closest("form").querySelector(`[data-${kind}-sheet]`);
    sheet.hidden = false;
  } else if (action === "close-client-sheet" || action === "close-product-sheet") {
    const sheet = target.closest(".sheet");
    sheet.querySelector("input")?.blur();
    sheet.hidden = true;
  } else if (action === "pick-client") {
    chooseClient(target.closest("form"), target.dataset.name);
  } else if (action === "pick-product") {
    chooseProduct(target.closest("form"), target.dataset.name);
  } else if (action === "create-client") {
    state.clientOrigin = "order";
    leaveOrderFor(target.closest("form"), "new-client");
  } else if (action === "new-fair") {
    state.view = "fair-item";
    state.fairId = null;
    state.flash = null;
    render();
  } else if (action === "open-fair") {
    state.view = "fair-item";
    state.fairId = target.dataset.id;
    state.flash = null;
    render();
  } else if (action === "delete-fair") {
    state.dialog = {
      title: "Удалить запись",
      text: "Запись исчезнет из ярмарки. Заказы и товары не изменятся.",
      confirm: "Удалить",
      run: async () => {
        await deleteFair(target.dataset.id);
        state.fairId = null;
        state.flash = { kind: "ok", text: "Запись удалена" };
        await refresh("fair");
      },
    };
    render();
  } else if (action === "new-client") {
    state.view = "new-client";
    state.clientOrigin = "clients";
    state.prefillName = "";
    state.flash = null;
    render();
  } else if (action === "create-product") {
    state.productOrigin = "order";
    state.productId = null;
    leaveOrderFor(target.closest("form"), "product");
  } else if (action === "back-to-sheet") {
    state.prefillName = "";
    state.productId = null;
    state.productOrigin = "products";
    state.clientOrigin = "clients";
    state.view = "order";
    state.restoreSheet = target.dataset.sheet;
    state.flash = null;
    render();
  } else if (action === "new-product") {
    state.view = "product";
    state.productId = null;
    state.productOrigin = "products";
    state.prefillName = "";
    state.flash = null;
    render();
  } else if (action === "open-product") {
    state.view = "product";
    state.productId = target.dataset.id;
    state.productOrigin = "products";
    state.prefillName = "";
    state.flash = null;
    render();
  } else if (action === "status") {
    const form = target.closest("form");
    form.dataset.status = target.dataset.status;
    for (const button of form.querySelectorAll("[data-action=status]")) {
      button.setAttribute("aria-pressed", String(button === target));
    }
    updatePreview(form);
  } else if (action === "delete-order") {
    state.dialog = {
      title: "Удалить заказ",
      text: "Заказ исчезнет из книги. Если он был продан из наличия, штуки вернутся.",
      confirm: "Удалить",
      run: async () => {
        await deleteOrder(target.dataset.id);
        state.flash = { kind: "ok", text: "Заказ удалён" };
        await refresh(state.orderBack === "client" ? "client" : "orders");
      },
    };
    render();
  } else if (action === "delete-product") {
    state.dialog = {
      title: "Удалить товар",
      text: "Товар можно удалить, только если его нет в заказах.",
      confirm: "Удалить",
      run: async () => {
        await deleteProduct(target.dataset.id);
        state.flash = { kind: "ok", text: "Товар удалён" };
        await refresh("products");
      },
    };
    render();
  } else if (action === "dialog-no") {
    state.dialog = null;
    render();
  } else if (action === "dialog-yes") {
    const run = state.dialog?.run;
    state.dialog = null;
    Promise.resolve()
      .then(() => run?.())
      .catch(showError);
  } else if (action === "export") {
    exportFile().catch(showError);
  } else if (action === "pick-file") {
    app.querySelector("[data-file]").click();
  }
});

app.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches("[data-client-search], [data-product-search]")) {
    event.preventDefault();
  }
});

app.addEventListener("input", (event) => {
  if (event.target.matches("[data-client-search], [data-product-search]")) {
    const query = event.target.value.trim().toLowerCase();
    const actionName = event.target.matches("[data-client-search]") ? "pick-client" : "pick-product";
    for (const button of event.target.closest(".sheet").querySelectorAll(`[data-action=${actionName}]`)) {
      button.hidden = Boolean(query) && !button.dataset.name.toLowerCase().includes(query);
    }
    return;
  }
  const form = event.target.closest("[data-form=order]");
  if (!form) return;
  if (event.target.name === "unitPrice") form.dataset.priceTouched = "1";
  updatePreview(form);
});

app.addEventListener("change", (event) => {
  if (event.target.name === "trackStock") {
    const stock = app.querySelector("[data-stock]");
    stock.hidden = !event.target.checked;
  }
  if (event.target.matches("[data-file]")) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    file
      .text()
      .then((raw) => {
        const book = parseBookFile(raw);
        state.dialog = {
          title: "Заменить книгу",
          text: `В файле заказов: ${book.orders.length}. Текущие записи на этом телефоне будут стёрты.`,
          confirm: "Заменить",
          run: async () => {
            await replaceBook(book);
            state.flash = { kind: "ok", text: "Книга загружена из файла" };
            await refresh("orders");
          },
        };
        render();
      })
      .catch(showError);
  }
});

app.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  const tasks = { order: submitOrder, client: submitClient, fair: submitFair, product: submitProduct };
  const task = (tasks[form.dataset.form] || submitProduct)(form);
  task.catch(showError);
});

const APP_VERSION = "13";

function trackKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const update = () => {
    const covered = window.innerHeight - viewport.height - viewport.offsetTop;
    const keyboard = covered > 80 ? Math.round(covered) : 0;
    document.documentElement.style.setProperty("--keyboard", `${keyboard}px`);
  };
  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  update();
}

trackKeyboard();

if ("serviceWorker" in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then((registration) => {
    registration.update().catch(() => {});
  }).catch(() => {});
}

fetch("./version.txt", { cache: "no-store" })
  .then((response) => response.text())
  .then((raw) => {
    const remote = raw.trim();
    if (!remote || remote === APP_VERSION) return;
    if (sessionStorage.getItem("uchet-reload") === remote) return;
    sessionStorage.setItem("uchet-reload", remote);
    const next = new URL("./", window.location.href);
    next.searchParams.set("v", remote);
    window.location.replace(next.href);
  })
  .catch(() => {});

loadBook()
  .then((book) => {
    state.book = book;
    render();
  })
  .catch(() => {
    state.loadError = "Не удалось открыть книгу на этом устройстве.";
    render();
  });
