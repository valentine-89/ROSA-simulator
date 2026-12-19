(() => {
  "use strict";

  const title = document.getElementById("mixer-title-input");
  const defaultTitle = "Quản lý máy pha chế";
  let config;
  let context;

  window.DashboardSetupBridge.start({
    onInit(payload) {
      config = payload.config || {};
      context = payload.context || {};
      title.value = config.title || defaultTitle;
    },
    onCollect() {
      return {
        title: title.value.trim() || defaultTitle,
        databaseSessionId: context.sessionId || config.databaseSessionId || "<<sessionid>>",
        syncId: context.syncId || config.syncId || "<<syncid>>",
        defaultIoid: context.ioid || config.defaultIoid || "<<ioid>>"
      };
    }
  });
})();
