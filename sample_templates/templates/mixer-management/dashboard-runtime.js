(() => {
  "use strict";

  const root = document.getElementById("mixer-root");
  if (!root) return;

  let config;
  try {
    config = JSON.parse(document.getElementById("mixer-config")?.textContent || "{}");
  } catch {
    return;
  }

  const box = document.createElement("section");
  box.setAttribute("role", "status");
  box.style.cssText = "margin:12px;padding:14px;border:1px solid #d7e3dc;border-radius:8px;background:#fff;color:#19302b;font:14px/1.5 system-ui,sans-serif";

  const message = document.createElement("p");
  message.textContent = "Trang máy pha chế đã được cập nhật.";
  box.append(message);

  if (config.defaultIoid === "IO262W5Bf" && String(config.databaseSessionId).startsWith("IO262W5Bf@")) {
    const open = document.createElement("a");
    open.href = "/?loadSettings=1&dashboardVersion=1794995016298";
    open.target = "_blank";
    open.rel = "noopener";
    open.textContent = "Mở Máy pha chế mẫu";
    box.append(open);
  } else {
    const hint = document.createElement("p");
    hint.textContent = "Mở lại trang từ bản lưu mới nhất hoặc bộ chọn trang mẫu.";
    box.append(hint);
  }

  root.replaceChildren(box);
})();
