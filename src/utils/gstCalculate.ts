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

export function parseGstSetting(
  value: any
): GstSetting {
  return {
    enabled: value?.enabled === true,
    rate:
      typeof value?.percentage === "number"
        ? value.percentage
        : 0,
    rounding:
      value?.rounding === "FLOOR" || value?.rounding === "CEIL"
        ? value.rounding
        : "ROUND",
    priceIncludesTax: value?.priceIncludesTax === true,
  };
}