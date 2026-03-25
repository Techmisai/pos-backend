import { prisma } from "../db/prisma";
import { applyGst } from "../utils/gstCalculate";
import { getSetting, GstSetting } from "./settings.service";

type CalcInput = {
  order: any;
  items: { qty: number; price: number; isParcelOrigin?: boolean }[];
  taxableAddonTotal?: number;
  nonTaxableAddonTotal?: number;
};

export async function calculateBillAmounts({
  order,
  items,
  taxableAddonTotal = 0,
  nonTaxableAddonTotal = 0,
}: CalcInput) {

  let itemsSubtotal = 0;
  let parcelSubtotal = 0;

  for (const i of items as any[]) {
    const line = i.qty * i.price;
    itemsSubtotal += line;
    if (i.isParcelOrigin) parcelSubtotal += line;
  }

  const subtotal = itemsSubtotal + taxableAddonTotal + nonTaxableAddonTotal;

  const standardParcel = await getSetting<{
    enabled: boolean;
    percent: number;
    minimum: number;
  }>("standardParcel", { enabled: false, percent: 0, minimum: 0 });

  let parcelCharge = 0;

  if ((standardParcel.enabled && items.some(i => i.isParcelOrigin)) && parcelSubtotal > 0) {
    const percentAmount = (parcelSubtotal * standardParcel.percent) / 100;

    parcelCharge =
      standardParcel.minimum === 0
        ? percentAmount
        : percentAmount <= standardParcel.minimum
        ? standardParcel.minimum
        : Math.round(percentAmount);
  }

  const standardServiceCharge = await getSetting<{
    enabled: boolean;
    percent: number;
    minimum: number;
  }>("standardServiceCharge", { enabled: false, percent: 0, minimum: 0 });

  let serviceCharge = 0;

  if (
    standardServiceCharge.enabled &&
    (
      (order.orderType === "DINE_IN" && order.tableNo) ||
      order.qoPriceMode === "PREMIUM"
    )
  ) {
    let isPremium = false;

    if (order.orderType === "DINE_IN") {
      const table = await prisma.table.findFirst({
        where: { name: order.tableNo },
      });

      isPremium = table?.isPremium ?? false;
    }

    if (order.qoPriceMode === "PREMIUM") {
      isPremium = true;
    }

    if (isPremium) {
      const percentAmount =
        (subtotal * standardServiceCharge.percent) / 100;

      serviceCharge =
        standardServiceCharge.minimum === 0
          ? percentAmount
          : percentAmount <= standardServiceCharge.minimum
          ? standardServiceCharge.minimum
          : Math.round(percentAmount);
    }
  }

  const gst = await getSetting<GstSetting>("gst", {
    enabled: false,
    rate: 0,
    rounding: "ROUND",
    priceIncludesTax: false,
  });

  const gstBase = itemsSubtotal + taxableAddonTotal + parcelCharge;
  const payableBase = gstBase + serviceCharge + nonTaxableAddonTotal;

  let gstRate = 0;
  let gstAmount = 0;
  let total = payableBase;

  if (gst.enabled) {
    gstRate = gst.rate;

    const result = applyGst(
      gstBase,
      gstRate,
      gst.rounding,
      gst.priceIncludesTax ? "INCLUSIVE" : "EXCLUSIVE"
    );

    gstAmount = result.gstAmount;
    total = result.total + serviceCharge + nonTaxableAddonTotal;
  }

  return {
    subtotal,
    parcelCharge,
    serviceCharge,
    gstRate,
    gstAmount,
    total,
  };
}