export type GstSetting = {
  enabled: boolean;
  rate: number;
  rounding: "ROUND" | "FLOOR" | "CEIL";
  priceIncludesTax: boolean;
};

export type GstMode = "EXCLUSIVE" | "INCLUSIVE";

export function applyGst(
  amount: number,
  rate: number,
  rounding: "ROUND" | "FLOOR" | "CEIL",
  mode: GstMode
) {
  const round = (val: number) =>
    rounding === "FLOOR"
      ? Math.floor(val)
      : rounding === "CEIL"
      ? Math.ceil(val)
      : Math.round(val);

  if (mode === "EXCLUSIVE") {
    const rawGst = (amount * rate) / 100;
    const gst = round(rawGst);

    return {
      taxableAmount: amount,
      gstAmount: gst,
      total: amount + gst,
    };
  }

  const baseRaw = (amount * 100) / (100 + rate);
  const base = round(baseRaw);
  const gst = amount - base;

  return {
    taxableAmount: base,
    gstAmount: gst,
    total: amount,
  };
}