export default async function main(input, rosa) {
  if (rosa.context?.source !== "iot-page") throw new Error("MIXER_PAGE_REQUIRED");
  if (!/^[A-Za-z0-9._:-]{1,96}$/.test(input.menu_id) || !/^[a-f0-9]{32}$/.test(input.client_request_id)) {
    return { code: "UNAVAILABLE" };
  }

  const [order] = await rosa.db.macro("mixer-link-create-order", {
    page_id: rosa.context.pageId,
    menu_id: input.menu_id,
    client_request_id: input.client_request_id
  });
  if (order?.code !== "OK") return { code: "UNAVAILABLE" };

  if (order.dispatch_order) {
    // Keep arbitrary recipe text out of the Vlogic command grammar.
    function commandText(value) {
      return String(value).replace(/["'‘’“”\\;\r\n]/g, " ").trim();
    }

    try {
      await rosa.page.command("mixer-dispatch", "mixer-start-order", {
        order_no: Number(order.dispatch_order),
        staff_number: order.staff_number,
        ingredient_count: Number(order.step_total),
        stage_ids: order.stage_ids,
        quantities: order.quantities,
        menu_name: commandText(order.dispatch_name),
        units: commandText(order.units)
      });
    } catch {
      // The device callback confirms receipt. A transport error can occur after receipt.
      // The ticket remains queued and the same ticket can be submitted again after its dispatch interval.
    }
  }

  return { code: order.code, order_no: order.order_no, menu_name: order.menu_name, status: order.status };
}
