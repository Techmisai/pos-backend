export type GstSetting = {
  enabled: boolean;
  rate: number;
  rounding: "ROUND" | "FLOOR" | "CEIL";
  priceIncludesTax: boolean;
};

export function applyGst(
  subTotal: number,
  rate: number,
  rounding: "ROUND" | "FLOOR" | "CEIL"
) {
  const raw = (subTotal * rate) / 100;

  const gst =
    rounding === "FLOOR"
      ? Math.floor(raw)
      : rounding === "CEIL"
      ? Math.ceil(raw)
      : Math.round(raw);

  return {
    gstAmount: gst,
    total: subTotal + gst,
  };
}