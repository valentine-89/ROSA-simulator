(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const configNode = $("mixer-config");
  const form = $("edit-form");
  const dialog = $("editor");
  if (!configNode || !form || !dialog || !$("catalog-view")) return;
  const config = JSON.parse(configNode.textContent);
  const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
  const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 4 });
  const date = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
  const order = new Intl.Collator("vi", { sensitivity: "base", numeric: true });
  const titles = { machine: "máy", stage: "nguyên liệu", menu: "món", staff: "nhân viên", link: "liên kết", distributor: "cơ sở", position: "ngăn" };
  const keys = { machine: "machine_id", menu: "menu_id", staff: "staff_id", link: "link_id", distributor: "distributor_id" };
  const endpoint = "/api/" + encodeURIComponent(config.databaseSessionId) + "/" + encodeURIComponent(config.syncId) + "/data";
  let records = {};
  let site = "";
  let view = "catalog";
  let selectedMachine = "";
  let editor;
  let busy = false;
  let pending = false;
  let historyPage = 0;
  let historyRequest = 0;

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const normalized = (value) => String(value ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d").trim();
  const byName = (a, b) => order.compare(a.name, b.name);
  const all = (type) => records[type] || [];
  const atSite = (type) => all(type).filter((row) => row.distributor_id === site);
  const find = (type, id) => all(type).find((row) => row[keys[type]] === id);
  const stage = (id, distributor = site) => all("stage").find((row) => row.distributor_id === distributor && Number(row.stage_id) === Number(id));
  const recipe = (id) => all("ingredient").filter((row) => row.menu_id === id).sort((a, b) => a.sort_order - b.sort_order);
  const positions = (id) => all("position").filter((row) => row.machine_id === id).sort((a, b) => a.sort_order - b.sort_order || a.position_number - b.position_number);
  const active = (row) => Number(row.enabled) === 1;
  const token = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, "0")).join("");
  const empty = (message) => '<p class="empty">' + esc(message) + "</p>";
  const option = (value, label) => '<option value="' + esc(value) + '">' + esc(label) + "</option>";
  const button = (label, attrs, style = "quiet") => '<button type="button" class="' + style + '" ' + attrs + ">" + esc(label) + "</button>";
  const edit = (type, row) => button("Sửa", 'data-edit="' + type + '" data-row="' + all(type).indexOf(row) + '"');
  const price = (value) => Number(value) > 0 ? money.format(value) : "—";

  async function post(macro, fields = {}) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ macro, ...fields })
    });
    const data = await response.json();
    if (!response.ok || !Array.isArray(data)) {
      const messages = {
        MIXER_INVALID_INPUT: "Hãy kiểm tra mã nguyên liệu, tên và định lượng.",
        MIXER_DUPLICATE_NAME: "Tên này đã có trong danh mục.",
        MIXER_RECORD_CHANGED: "Mục này vừa thay đổi. Hãy tải lại rồi mở để sửa tiếp.",
        "UNIQUE constraint failed: mixer_stages.distributor_id, mixer_stages.stage_id": "Mã nguyên liệu này đã được dùng.",
        MIXER_ACTIVE_ORDERS: "Còn đơn đang dùng mã này. Hãy đổi mã sau khi các đơn đó hoàn tất."
      };
      const code = Object.keys(messages).find((key) => String(data?.error || "").includes(key));
      throw new Error(code ? messages[code] : "Không thể kết nối hoặc lưu dữ liệu. Vui lòng thử lại.");
    }
    return data;
  }

  function notify(message, error = false) {
    $("notice").textContent = message;
    $("notice").hidden = !message;
    $("notice").toggleAttribute("data-error", error);
  }

  function populate(select, content, value) {
    select.innerHTML = content;
    if ([...select.options].some((item) => item.value === String(value ?? ""))) select.value = value;
  }

  function table(headers, rows, message) {
    if (!rows.length) return empty(message);
    const head = headers.map(([label, css]) => '<th scope="col" class="' + (css || "") + '">' + esc(label) + "</th>").join("");
    return '<table class="table"><thead><tr>' + head + "</tr></thead><tbody>" +
      rows.map((cells) => "<tr>" + cells.map(([html, css]) => '<td class="' + (css || "") + '">' + html + "</td>").join("") + "</tr>").join("") +
      "</tbody></table>";
  }

  function match(row, input, ...fields) {
    return normalized(fields.map((field) => row[field] ?? "").join(" ")).includes(normalized($(input).value));
  }

  function renderMachines() {
    const machines = atSite("machine").sort(byName);
    if (!machines.some((row) => row.machine_id === selectedMachine)) {
      selectedMachine = machines.find(active)?.machine_id || machines[0]?.machine_id || "";
    }
    const rows = machines.filter((row) => match(row, "machine-search", "name"));
    $("machine-count").textContent = rows.length;
    $("machine-list").innerHTML = rows.map((row) => {
      const selected = row.machine_id === selectedMachine;
      return '<article class="machine-entry' + (selected ? ' selected' : '') + '"><header>' +
        button(row.name, 'data-select-machine="' + all("machine").indexOf(row) + '" aria-pressed="' + selected + '"', "quiet machine-name") +
        edit("machine", row) + '</header>' +
        '<p class="machine-meta"><span class="dot ' + (active(row) ? 'enabled' : '') + '" aria-hidden="true"></span>' +
        (active(row) ? "Đang sử dụng" : "Đã tắt") + " · " + number.format(row.position_count) + " ngăn</p></article>";
    }).join("") || empty("Không có máy nào.");
    $("machine-bins").hidden = !selectedMachine;
    $("bin-list").innerHTML = table([["Ngăn"], ["Nguyên liệu"]], positions(selectedMachine).map((row, index) =>
      [[number.format(index + 1)], [esc(row.stage_name || "—")]]), "Chưa có ngăn nguyên liệu.");
  }

  function renderStages() {
    const showActive = $("stage-status").value === "active";
    const rows = atSite("stage").filter((row) => active(row) === showActive && match(row, "stage-search", "stage_id", "name", "unit")).sort(byName);
    $("stage-count").textContent = rows.length;
    $("stage-list").innerHTML = table([["Mã"], ["Tên nguyên liệu"], ["Đơn vị"], ["", "row-action"]],
      rows.map((row) => [[esc(row.stage_id), "stage-code"], [esc(row.name), "name"],
        [esc(row.unit || "—")], [edit("stage", row), "row-action"]]), "Không có nguyên liệu.");
  }

  function renderMenus() {
    const category = $("menu-category");
    const current = category.value;
    const categories = [...new Set(atSite("menu").map((row) => row.catalog).filter(Boolean))].sort(order.compare);
    populate(category, option("", "Tất cả nhóm") + categories.map((name) => option(name, name)).join(""), current);
    const showActive = $("menu-status").value === "active";
    const rows = atSite("menu").filter((row) => active(row) === showActive && (!category.value || row.catalog === category.value) &&
      match(row, "menu-search", "name", "catalog")).sort((a, b) => a.menu_index - b.menu_index || byName(a, b));
    $("menu-count").textContent = rows.length;
    const hasPrices = atSite("menu").some((row) => Number(row.price) > 0);
    $("menu-list").innerHTML = table([["Tên món"], ["Nhóm"], ["Thành phần", "number"],
      ...(hasPrices ? [["Giá", "number"]] : []), ["", "row-action"]],
      rows.map((row) => [
        [esc(row.name), "name"], [esc(row.catalog || "—"), "menu-group"],
        [number.format(row.ingredient_count), "number"], ...(hasPrices ? [[esc(price(row.price)), "number"]] : []),
        [edit("menu", row), "row-action"]
      ]), "Không có món nào.");
  }

  function renderTeam() {
    const staff = atSite("staff").sort(byName);
    const links = atSite("link").sort((a, b) => order.compare(a.title, b.title));
    $("staff-count").textContent = staff.length;
    $("link-count").textContent = links.length;
    $("staff-list").innerHTML = table([["Tên"], ["Điện thoại"], ["Số dư", "number"], ["Trạng thái"], ["", "row-action"]],
      staff.map((row) => [[esc(row.name), "name"], [esc(row.phone)], [esc(money.format(row.balance)), "number"],
        [active(row) ? "Đang dùng" : "Đã tắt"], [edit("staff", row), "row-action"]]), "Chưa có nhân viên.");
    $("link-list").innerHTML = table([["Tên liên kết"], ["Máy"], ["Nhân viên"], ["", "row-action"]],
      links.map((row) => {
        const open = active(row) ? '<a target="_blank" rel="noopener" href="/iot-page/' +
          encodeURIComponent(config.databaseSessionId.split("@")[0]) + "/" + encodeURIComponent(row.page_id) + '">Mở</a> ' : "";
        return [[esc(row.title) + (active(row) ? "" : '<span class="sub">Đã tắt</span>'), "name"],
          [esc(find("machine", row.machine_id)?.name || "—")], [esc(find("staff", row.staff_id)?.name || "—")],
          [open + edit("link", row), "row-action"]];
      }), "Chưa có liên kết đặt món.");
    document.querySelector('[data-add="link"]').disabled = !staff.some(active) || !atSite("machine").some(active);
  }

  async function renderHistory() {
    const id = ++historyRequest;
    const chosenSite = site;
    const dataset = $("history-type").value;
    const machine = $("history-machine");
    const machines = atSite("machine").sort(byName);
    populate(machine, option("", "Tất cả máy") + machines.map((row) => option(row.machine_id, row.name)).join(""), machine.value);
    const pageSize = 30;
    $("history-list").innerHTML = empty("Đang tải…");
    $("history-prev").disabled = true;
    $("history-next").disabled = true;
    try {
      const rows = machines.length ? await post("mixer-admin-event-list", {
        dataset, machine_id: machine.value, distributor_id: chosenSite,
        limit: pageSize + 1, offset: historyPage * pageSize
      }) : [];
      if (id !== historyRequest) return;
      const states = { done: "Hoàn thành", cancel: "Đã hủy", create_order: "Đã tạo đơn", done_noorder: "Hoàn thành tại máy", update_consume: "Đã cập nhật tiêu hao" };
      $("history-list").innerHTML = table([["Thời gian"], ["Máy"], ["Đơn"], ["Món"], ["Nhân viên"], [dataset === "transactions" ? "Giao dịch" : "Trạng thái"]],
        rows.slice(0, pageSize).map((row) => [
          [row.ts > 0 ? esc(date.format(Number(row.ts))) : "—"], [esc(find("machine", row.machine_id)?.name || "—")],
          [row.order_no > 0 ? esc(row.order_no) : "—"], [esc(row.menu_name || row.content || "—")], [esc(row.staff_name || "—")],
          [esc(dataset === "transactions" ? money.format(row.balance_change) : states[row.event_type] || row.event_type || "—")]
        ]), "Chưa có hoạt động.");
      $("history-prev").disabled = historyPage === 0;
      $("history-next").disabled = rows.length <= pageSize;
      $("history-page").textContent = "Trang " + (historyPage + 1);
    } catch (error) {
      if (id === historyRequest) $("history-list").innerHTML = empty(error.message);
    }
  }

  function render() {
    const sites = all("distributor").slice().sort(byName);
    if (!sites.some((row) => row.distributor_id === site)) site = sites[0]?.distributor_id || "";
    populate($("site"), sites.map((row) => option(row.distributor_id, row.name)).join(""), site);
    $("site").hidden = sites.length < 2;
    document.querySelectorAll("[data-add]").forEach((item) => { item.disabled = !site; });
    renderMachines();
    renderStages();
    renderMenus();
    renderTeam();
    if (view === "history") renderHistory();
  }

  async function reload() {
    if (pending) return;
    pending = true;
    $("refresh").disabled = true;
    try {
      if (config.databaseSessionId.startsWith("<<") || config.syncId.startsWith("<<")) {
        notify("Hãy nạp cơ sở dữ liệu mẫu để bắt đầu.", true);
        return;
      }
      const rows = await post("mixer-admin-state");
      records = Object.groupBy(rows, (row) => row.row_type);
      render();
      notify("");
    } catch (error) {
      notify(error.message, true);
    } finally {
      pending = false;
      $("refresh").disabled = false;
    }
  }

  function input(name, label, row, attrs = 'required maxlength="100"', wide = false) {
    return '<label' + (wide ? ' class="wide"' : "") + ">" + esc(label) + '<input name="' + name +
      '" value="' + esc(row[name]) + '" ' + attrs + "></label>";
  }

  function selectField(name, label, rows, value, key, labelKey = "name") {
    return "<label>" + esc(label) + '<select name="' + name + '" data-selected="' + esc(value) + '" required>' +
      option("", "Chọn " + label.toLowerCase()) + rows.map((row) => option(row[key], row[labelKey])).join("") + "</select></label>";
  }

  function recipeLine(id = "", qty = "") {
    const choices = atSite("stage").filter((row) => active(row) || Number(row.stage_id) === Number(id)).sort(byName);
    return '<div class="recipe-line"><select aria-label="Nguyên liệu" name="recipe-stage" data-selected="' + esc(id) + '" required>' +
      option("", "Chọn nguyên liệu") + choices.map((row) => option(row.stage_id, row.stage_id + " · " + row.name + (active(row) ? "" : " (đã bỏ)"))).join("") +
      '</select><input aria-label="Định lượng" name="recipe-qty" type="number" min="0.0001" max="99999" step="any" required value="' + esc(qty) +
      '"><span class="unit">' + esc(stage(id)?.unit || "—") + '</span>' + button("×", 'data-recipe-remove aria-label="Bỏ dòng nguyên liệu"') + "</div>";
  }

  function editFields(type, row) {
    const name = input("name", "Tên " + titles[type], row, 'required maxlength="80"', true);
    if (type === "distributor") return name;
    if (type === "stage") {
      const used = new Set(atSite("stage").map((item) => Number(item.stage_id)));
      const suggested = Array.from({ length: 100 }, (_, i) => i + 1).find((code) => !used.has(code));
      return name + input("stage_id", "Mã nguyên liệu", { stage_id: suggested, ...row }, 'type="number" min="1" max="100" step="1" required') +
        input("unit", "Đơn vị", row, 'required maxlength="24" placeholder="ml, g, phần…"') +
        '<p id="stage-code-note" class="wide field-note" hidden>Cần rà lại công thức lưu riêng trên máy sau khi đổi mã.</p>';
    }
    if (type === "machine") return name + input("ioid", "Mã thiết bị", row, 'required maxlength="32" pattern="IO[A-Za-z0-9]+"');
    if (type === "staff") return name + input("phone", "Điện thoại", row, 'type="tel" required maxlength="24" pattern="[0-9+(). \\-]+"') +
      input("balance", "Số dư (đ)", { balance: 0, ...row }, 'type="number" required step="1"');
    if (type === "position") return input("position_number", "Vị trí cơ cấu", row,
      'type="number" min="1" max="65535" required' + (row.position_number ? " readonly" : "")) +
      selectField("stage_id", "Nguyên liệu", atSite("stage").filter(active).sort(byName), row.stage_id, "stage_id");
    if (type === "link") return input("title", "Tên liên kết", row, 'required maxlength="80"', true) +
      selectField("machine_id", "Máy", atSite("machine").filter(active).sort(byName), row.machine_id, "machine_id") +
      selectField("staff_id", "Nhân viên", atSite("staff").filter(active).sort(byName), row.staff_id, "staff_id");
    const ingredients = row.menu_id ? recipe(row.menu_id) : [];
    const categories = [...new Set(atSite("menu").map((item) => item.catalog).filter(Boolean))].sort(order.compare);
    return name + input("catalog", "Nhóm món", row, 'maxlength="60" list="categories"') +
      '<datalist id="categories">' + categories.map((item) => option(item, item)).join("") + "</datalist>" +
      input("price", "Giá bán (đ)", { price: 0, ...row }, 'type="number" min="0" max="999999999" step="1"') +
      input("image_url", "Đường dẫn ảnh", row, 'type="url" maxlength="700" placeholder="https://…"', true) +
      '<section class="recipe"><h3>Công thức</h3><div class="recipe-rows" id="recipe-rows">' +
      (ingredients.length ? ingredients.map((item) => recipeLine(item.stage_id, item.quantity)).join("") : recipeLine()) +
      "</div>" + button("+ Thêm nguyên liệu", "data-recipe-add", "") + "</section>";
  }

  function setEditor(title, content, actions) {
    $("editor-title").textContent = title;
    $("editor-body").innerHTML = content;
    $("editor-footer").innerHTML = actions;
    $("editor-error").hidden = true;
    dialog.querySelectorAll("select[data-selected]").forEach((select) => { select.value = select.dataset.selected; });
    if (!dialog.open) dialog.showModal();
  }

  function openEditor(type, row, machine) {
    editor = { type, row, machine };
    const action = !row ? (type === "link" ? "Tạo liên kết" : "Thêm") : row.enabled !== null && row.enabled !== undefined && !active(row) ? "Khôi phục" : "Lưu";
    const remove = row && type !== "distributor" && (type === "position" || active(row))
      ? button(type === "stage" ? "Bỏ nguyên liệu" : type === "menu" ? "Bỏ món" : type === "position" ? "Xóa ngăn" : "Tắt", "data-remove", "danger") : "";
    setEditor((row ? "Sửa " : "Thêm ") + titles[type], '<div class="fields">' + editFields(type, row || {}) + "</div>",
      remove + button("Hủy", "data-close", "") + '<button type="submit" class="primary">' + action + "</button>");
  }

  function openPositions(machine) {
    editor = { type: "positions", machine };
    const rows = positions(machine.machine_id);
    setEditor("Ngăn nguyên liệu · " + machine.name, '<div class="line-actions">' +
      button("+ Thêm ngăn", "data-position-add", "primary") + "</div>" +
      table([["Ngăn"], ["Nguyên liệu"], ["", "row-action"]], rows.map((row, index) =>
        [[number.format(index + 1)], [esc(row.stage_name || "—"), "name"], [edit("position", row), "row-action"]]), "Chưa có ngăn nguyên liệu."),
      button("Đóng", "data-close", ""));
  }

  function showSites() {
    editor = { type: "sites" };
    setEditor("Cơ sở", table([["Tên cơ sở"], ["", "row-action"]], all("distributor").slice().sort(byName).map((row) => [
      [esc(row.name), "name"], [edit("distributor", row), "row-action"]
    ]), "Chưa có cơ sở."), button("+ Thêm cơ sở", 'data-add="distributor"', "primary"));
  }

  function nextNumber(rows, key) {
    return Math.max(0, ...rows.map((row) => Number(row[key]) || 0)) + 1;
  }

  function formData(type, row, machine) {
    const fields = Object.fromEntries([...new FormData(form)].filter(([key]) => !key.startsWith("recipe-")).map(([key, value]) => [key, value.trim()]));
    if (Object.values(fields).some((value) => value.includes("\0"))) throw new Error("Dữ liệu có ký tự không hợp lệ.");
    if (["machine", "stage", "menu", "staff", "distributor"].includes(type) && !fields.name) throw new Error("Hãy nhập tên.");
    if (type === "stage" && !fields.unit) throw new Error("Hãy nhập đơn vị.");
    if (type === "link" && !fields.title) throw new Error("Hãy nhập tên liên kết.");
    const data = { ...fields, distributor_id: row?.distributor_id || site, enabled: 1 };
    if (keys[type]) data[keys[type]] = row?.[keys[type]] || type.toUpperCase() + "-" + token();
    if (type === "machine") {
      if (all("machine").some((item) => item !== row && item.ioid === fields.ioid)) {
        throw new Error("Thiết bị này đã được gắn với một máy.");
      }
    }
    if (type === "stage") {
      if (atSite("stage").some((item) => item !== row && active(item) && normalized(item.name) === normalized(fields.name))) {
        throw new Error("Tên nguyên liệu này đã có trong danh sách.");
      }
      const code = Number(fields.stage_id);
      if (atSite("stage").some((item) => item !== row && Number(item.stage_id) === code)) {
        throw new Error("Mã nguyên liệu này đã được dùng.");
      }
      data.stage_id = String(code);
      data.previous_code = row?.stage_id ?? "";
      data.expected_name = row?.name;
      data.expected_unit = row?.unit;
      data.expected_enabled = row?.enabled;
    }
    if (type === "menu") {
      const lines = [...$("recipe-rows").querySelectorAll(".recipe-line")];
      const items = lines.map((line) => [
        Number(line.querySelector("select").value), Number(line.querySelector("input").value)
      ]);
      if (!items.length || items.length > 32 || new Set(items.map(([id]) => id)).size !== items.length ||
        items.some(([id, qty]) => !active(stage(id) || {}) || qty <= 0)) {
        throw new Error("Hãy chọn từ 1 đến 32 nguyên liệu đang dùng, mỗi loại một dòng.");
      }
      if (fields.image_url && !fields.image_url.startsWith("https://")) throw new Error("Hãy dùng đường dẫn ảnh HTTPS.");
      data.recipe_json = JSON.stringify(items);
      data.expected = row ? row.updated_at : "";
      data.price = fields.price || "0";
    }
    if (type === "position") {
      data.machine_id = machine.machine_id;
      const rows = positions(machine.machine_id);
      if (!row && rows.some((item) => Number(item.position_number) === Number(fields.position_number))) {
        throw new Error("Vị trí này đã có nguyên liệu. Hãy mở ngăn đó để sửa.");
      }
      data.sort_order = row?.sort_order ?? nextNumber(rows, "sort_order");
    }
    if (type === "link") {
      data.page_id = row?.page_id || "mixer-" + token();
      data.sync_id = config.syncId;
    }
    return data;
  }

  async function mutate(macro, data, after) {
    if (busy) return;
    busy = true;
    form.querySelectorAll("button, input, select").forEach((item) => { item.disabled = true; });
    $("editor-error").hidden = true;
    try {
      const [result] = await post(macro, data);
      if (result?.c1 === "IN_USE") throw new Error("Nguyên liệu còn dùng trong công thức hoặc ngăn máy. Hãy gỡ khỏi các mục đó trước.");
      if (result?.c1 !== "OK") throw new Error("Thao tác chưa được lưu. Hãy kiểm tra lại dữ liệu.");
      const machineId = editor.machine?.machine_id;
      await reload();
      if (after === "position") openPositions(find("machine", machineId));
      else if (after === "distributor") showSites();
      else dialog.close();
      if (!$("notice").hasAttribute("data-error")) notify("Đã lưu thay đổi.");
    } catch (error) {
      $("editor-error").textContent = error.message;
      $("editor-error").hidden = false;
    } finally {
      busy = false;
      form.querySelectorAll("button, input, select").forEach((item) => { item.disabled = false; });
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;
    const { type, row, machine } = editor;
    if (!titles[type]) return;
    try {
      const macro = { menu: "mixer-admin-save-recipe", stage: "mixer-admin-save-catalog-stage" }[type] || "mixer-admin-save-" + type;
      mutate(macro, formData(type, row, machine), type);
    } catch (error) {
      $("editor-error").textContent = error.message;
      $("editor-error").hidden = false;
    }
  });

  document.addEventListener("click", (event) => {
    const item = event.target.closest("button");
    if (!item || busy) return;
    const { add, edit: type, row, view: next, selectMachine: machineIndex } = item.dataset;
    if (next) {
      view = next;
      for (const name of ["catalog", "team", "history"]) {
        $(name + "-view").hidden = name !== view;
        const tab = document.querySelector('[data-view="' + name + '"]');
        if (name === view) tab.setAttribute("aria-current", "page");
        else tab.removeAttribute("aria-current");
      }
      if (view === "history") renderHistory();
    } else if (add) openEditor(add);
    else if (type) {
      const entry = all(type)[Number(row)];
      openEditor(type, entry, type === "position" ? find("machine", entry.machine_id) : undefined);
    } else if (machineIndex !== undefined) {
      selectedMachine = all("machine")[Number(machineIndex)].machine_id;
      renderMachines();
      document.querySelector('[data-select-machine="' + machineIndex + '"]')?.focus();
    } else if (item.hasAttribute("data-manage-bins")) openPositions(find("machine", selectedMachine));
    else if (item.dataset.action === "site") showSites();
    else if (item.hasAttribute("data-close")) dialog.close();
    else if (item.hasAttribute("data-position-add")) openEditor("position", null, editor.machine);
    else if (item.hasAttribute("data-recipe-add")) {
      if ($("recipe-rows").children.length >= 32) return;
      $("recipe-rows").insertAdjacentHTML("beforeend", recipeLine());
      $("recipe-rows").lastElementChild.querySelector("select").focus();
    } else if (item.hasAttribute("data-recipe-remove")) item.closest(".recipe-line").remove();
    else if (item.hasAttribute("data-remove")) {
      const { type: entity, row: entry } = editor;
      const name = entry.name || entry.title || entry.stage_name;
      const label = entity === "stage" || entity === "menu" ? "Bỏ" : entity === "position" ? "Xóa ngăn" : "Tắt";
      setEditor(label + " " + titles[entity],
        "<p>" + esc(label + " “" + (name || titles[entity]) + "”?") + "</p>",
        button("Quay lại", "data-remove-back", "") + button(label, "data-remove-confirm", "primary"));
    } else if (item.hasAttribute("data-remove-back")) openEditor(editor.type, editor.row, editor.machine);
    else if (item.hasAttribute("data-remove-confirm")) {
      const { type: entity, row: entry } = editor;
      const data = keys[entity] ? { [keys[entity]]: entry[keys[entity]] } :
        { distributor_id: entry.distributor_id, stage_id: entry.stage_id, machine_id: entry.machine_id, position_number: entry.position_number };
      if (entity === "link") data.page_id = entry.page_id;
      mutate("mixer-admin-delete-" + entity, data, entity);
    }
  });

  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener("change", (event) => {
    if (event.target.name === "recipe-stage") event.target.closest(".recipe-line").querySelector(".unit").textContent = stage(event.target.value)?.unit || "—";
  });
  dialog.addEventListener("input", (event) => {
    if (event.target.name === "stage_id" && editor.type === "stage" && editor.row) {
      $("stage-code-note").hidden = Number(event.target.value) === Number(editor.row.stage_id);
    }
  });
  $("site").addEventListener("change", () => { site = $("site").value; historyPage = 0; render(); });
  $("machine-search").addEventListener("input", renderMachines);
  $("stage-search").addEventListener("input", renderStages);
  $("stage-status").addEventListener("change", renderStages);
  $("menu-search").addEventListener("input", renderMenus);
  $("menu-status").addEventListener("change", renderMenus);
  $("menu-category").addEventListener("change", renderMenus);
  $("history-machine").addEventListener("change", () => { historyPage = 0; renderHistory(); });
  $("history-type").addEventListener("change", () => { historyPage = 0; renderHistory(); });
  $("history-prev").addEventListener("click", () => { historyPage -= 1; renderHistory(); });
  $("history-next").addEventListener("click", () => { historyPage += 1; renderHistory(); });
  $("refresh").addEventListener("click", reload);
  document.title = $("mixer-title").textContent = config.title || "Quản lý máy pha chế";
  reload();
})();
