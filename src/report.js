const reasons = {
  unknown: "Not given",
  unrecognized_order: "Order not recognized",
  changed_mind: "No longer wanted",
  unavailable: "Customer unavailable",
  missed_call: "Missed call",
  address_incomplete: "Incomplete address",
  cash_unavailable: "Cash unavailable",
  prefers_digital: "Prefers digital payment",
  late_delivery: "Delivery delay",
  price: "Price concern",
  duplicate: "Duplicate order",
  item_concern: "Product concern",
  relocated: "Relocated",
  visit_disputed: "Disputed courier visit",
  timing: "Timing conflict",
  trust: "Trust concern",
  other: "Other stated reason",
};
function redact(line) {
  const text = u.clean(line.text);
  if (
    line.masked ||
    (/[\p{N}]{5,}|(?:\p{N}[\s()+-]*){7}|https?:|www\.|@\S+|\botp\b|upi pin|card number|(?:^|[\s,])(?:flat|landmark|street|nagar|road|apartment|house no|plot|pincode|pin code|sector|lane|near|ke paas|gali)\b|गली|मकान|पिनकोड|के पास|பின்கோடு|அருகில்|தெரு/iu.test(
      text,
    ) &&
      line.side === "customer")
  )
    return "[Private details hidden]";
  if (
    line.side === "agent" &&
    /(update.*address to|yeh address update|क्या यह पता|இந்த முகவரியைப் பதிவு|[0-9]{6,})/i.test(
      text,
    )
  )
    return "[Address confirmation hidden]";
  return text
    .replace(/(?:\+?\d[\s().-]*){8,}/g, "[number hidden]")
    .replace(/\b[\w.+-]+@[\w.-]+/g, "[email hidden]")
    .replace(/(?:https?:\/\/|www\.)\S+/gi, "[link hidden]");
}
