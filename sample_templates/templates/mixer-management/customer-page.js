(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const parts = location.pathname.split("/").filter(Boolean);
  const start = parts.indexOf("iot-page");
  const endpoint = "/api/iot-page-macro/" + parts.slice(start + 1, start + 3).join("/");
  const storageKey = "rosa-mixer-order:" + endpoint;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const words = (text) => String(text || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
  const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
  const dialog = $("confirm");
  const labels = { "chờ": "Đang chờ", "đang pha chế": "Máy đã nhận đơn", "xong": "Đã hoàn thành", "hủy": "Đã hủy" };
  let menus = [];
  let group = "";
  let selected;
  let available = false;
  let sending = false;
  let order;
  let tracking = false;

  try { order = JSON.parse(localStorage.getItem(storageKey) || "null"); } catch {}
  function store(value) {
    order = value;
    try { localStorage.setItem(storageKey, JSON.stringify(value)); } catch {}
  }

  async function post(macro, params = {}) {
    const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ macro, params }), signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("Mất kết nối. Vui lòng thử lại.");
    const data = await response.json();
    if (!data.ok || !Array.isArray(data.rows)) throw new Error("Không thể tải dữ liệu.");
    return data.rows;
  }

  function submitOrder(id, menu) {
    return window.rosa.backend.run("mixer-order", {
      menu_id: menu, client_request_id: id
    }, { requestId: crypto.randomUUID(), signal: AbortSignal.timeout(30000) });
  }

  const photos = {
    "Iced_cold_brew_coffee.jpg": ["Roland Tanglao", "CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/"],
    "Viet-coffee.jpg": ["Mike Verdone", "Phạm vi công cộng", ""],
    "Peach_iced_tea_with_orange_slices.jpg": ["Baoothersks", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"]
  };
  function imageUrl(value) {
    try { return new URL(value).protocol === "https:" ? value : ""; } catch { return ""; }
  }

  function renderCredits() {
    const filenames = new Set(menus.map((dish) => Object.keys(photos).find((name) =>
      imageUrl(dish.image_url).startsWith("https://thumb.wikimedia.org/") && dish.image_url.includes("/" + name))));
    filenames.delete(undefined);
    $("credits").hidden = !filenames.size;
    $("photo-list").innerHTML = [...filenames].map((name) => {
      const [author, label, license] = photos[name];
      const source = "https://commons.wikimedia.org/wiki/File:" + name;
      return '<li><a href="' + source + '" target="_blank" rel="noopener">' + esc(author) + '</a> · ' +
        (license ? '<a href="' + license + '" target="_blank" rel="noopener">' + label + '</a>' : label) + '</li>';
    }).join("");
  }

  function renderMenu() {
    const query = words($("search").value.trim());
    const shown = menus.filter((dish) => (!group || group === dish.catalog) &&
      words(dish.menu_name + " " + (dish.catalog || "")).includes(query));
    $("menu").innerHTML = shown.map((dish) => {
      const img = imageUrl(dish.image_url);
      return '<button type="button" class="dish" data-dish="' + menus.indexOf(dish) + '"' + (available ? "" : " disabled") + ">" +
        (img ? '<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(img) + '">' : "") +
        '<span class="dish-info"><span class="dish-name">' + esc(dish.menu_name) + '</span>' +
        '<span class="dish-meta"><span>' + esc(Number(dish.price) > 0 ? money.format(dish.price) : dish.catalog || "") +
        '</span><span class="dish-action">Chọn</span></span></span></button>';
    }).join("") || '<p class="empty">Không có món phù hợp.</p>';
  }

  function notice(message) {
    $("notice").textContent = message;
    $("notice").hidden = !message;
  }

  async function loadMenu() {
    try {
      const [link, ...items] = await post("mixer-link-state");
      if (!link) throw new Error("Liên kết đặt món hiện không khả dụng.");
      $("title").textContent = link.title || "Chọn món";
      $("machine").textContent = link.machine_name || "";
      available = Number(link.available) === 1;
      menus = items;
      $("groups").innerHTML = ["", ...new Set(menus.map((dish) => dish.catalog).filter(Boolean))].map((name) =>
        '<button type="button" data-group="' + esc(name) + '" aria-pressed="' + (name === group) + '">' + esc(name || "Tất cả") + "</button>").join("");
      renderMenu();
      renderCredits();
      notice(available ? "" : "Máy tạm ngừng nhận đơn.");
    } catch (error) {
      notice(error.message);
    }
  }

  function showOrder(row) {
    const step = Number(row.step) || 0;
    const total = Number(row.step_total) || 0;
    const ahead = Number(row.ahead) || 0;
    const status = step && row.status === "đang pha chế" ? "Đang pha chế" : labels[row.status] || "Đang chờ";
    $("order-state").textContent = status;
    $("ticket").textContent = "#" + row.order_no;
    let extra = "";
    if (row.status === "chờ") extra = ahead ? ahead + " đơn trước bạn" : "Bạn là người tiếp theo";
    if (row.status === "đang pha chế" && !step) extra = "Đặt ly và nhấn Bắt đầu trên máy";
    if (row.status === "đang pha chế" && step && total) extra = "Bước " + step + "/" + total;
    $("order-detail").textContent = [row.menu_name, extra].filter(Boolean).join(" · ");
    $("progress").hidden = row.status !== "đang pha chế" || !step || !total;
    $("progress").max = total || 1;
    $("progress").value = step;
    $("resend").hidden = Number(row.can_retry) !== 1 || !order?.menu;
    $("tracking").hidden = false;
    $("track-button").hidden = false;
  }

  async function refreshOrder() {
    if (!order?.id || tracking) return;
    const current = order.id;
    tracking = true;
    try {
      const [row] = await post("mixer-link-order-status", { client_request_id: current });
      if (order?.id !== current || !row) return;
      store({ ...order, pending: false, last: row });
      showOrder(row);
    } catch {
      if (order?.id === current && order.last) $("order-detail").textContent = order.last.menu_name + " · Đang kết nối lại";
    } finally {
      tracking = false;
    }
  }

  $("menu").addEventListener("error", (event) => { if (event.target.tagName === "IMG") event.target.remove(); }, true);
  $("menu").addEventListener("click", (event) => {
    const button = event.target.closest("[data-dish]");
    if (!button) return;
    if (order?.last && !["xong", "hủy"].includes(order.last.status)) {
      $("tracking").scrollIntoView({ block: "nearest", behavior: "smooth" });
      return;
    }
    selected = order?.pending ? menus.find((dish) => dish.menu_id === order.menu) : menus[Number(button.dataset.dish)];
    if (!selected) {
      notice("Đơn trước đang được xác nhận. Vui lòng tải lại trang.");
      return;
    }
    $("dish-title").textContent = selected.menu_name;
    $("dish-info").textContent = [Number(selected.price) > 0 ? money.format(selected.price) : "", selected.description].filter(Boolean).join(" · ");
    $("dish-info").hidden = !$("dish-info").textContent;
    $("submit-error").hidden = true;
    dialog.showModal();
  });
  $("groups").addEventListener("click", (event) => {
    const option = event.target.closest("[data-group]");
    if (!option) return;
    group = option.dataset.group;
    $("groups").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button === option)));
    renderMenu();
  });
  $("search").addEventListener("input", renderMenu);
  $("track-button").addEventListener("click", () => {
    $("tracking").scrollIntoView({ behavior: "smooth", block: "start" });
    refreshOrder();
  });
  $("resend").addEventListener("click", async () => {
    if (!$("resend").disabled && order?.id && order.menu) {
      $("resend").disabled = true;
      try {
        await submitOrder(order.id, order.menu);
      } catch {
        notice("Chưa kết nối được với máy. Vui lòng thử lại sau.");
      } finally {
        await refreshOrder();
        $("resend").disabled = false;
      }
    }
  });
  $("close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (sending) event.preventDefault(); });
  $("confirm-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sending || !selected) return;
    const id = order?.pending ? order.id : Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
    if (!order?.pending) store({ id, menu: selected.menu_id, pending: true });
    sending = $("submit").disabled = $("close").disabled = true;
    $("submit-error").hidden = true;
    try {
      const row = await submitOrder(id, order.menu);
      if (!row || row.code !== "OK") {
        store(null);
        throw new Error("Chưa nhận được đơn. Vui lòng kiểm tra thực đơn hoặc thử lại sau.");
      }
      store({ id, menu: order.menu, last: row });
      dialog.close();
      showOrder(row);
      refreshOrder();
      $("tracking").scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (error) {
      $("submit-error").textContent = error.message;
      $("submit-error").hidden = false;
    } finally {
      sending = $("submit").disabled = $("close").disabled = false;
    }
  });

  if (order?.last) showOrder(order.last);
  loadMenu();
  refreshOrder();
  setInterval(() => { if (!document.hidden && !available) loadMenu(); }, 30000);
  setInterval(() => {
    if (!document.hidden && order && !["xong", "hủy"].includes(order.last?.status)) refreshOrder();
  }, 6000);
})();
